import type {DailyBar} from '../domain/types.ts';
import {emaSeries} from './stockPredictiveEngine.ts';
import {readPricePath} from './marketReading.ts';

export const studyNames=['关闭','MACD','RSI','KDJ','ATR','ROC','CCI','OBV','波动率','ADX','相对量','回撤','价格位置','前高','前低'] as const;
export type Study=typeof studyNames[number];
export type Bar=Pick<DailyBar,'date'|'open'|'high'|'low'|'close'|'volumeLots'|'amountCny'>;
export type Curve={name:string;values:(number|null)[];hist?:boolean};
const sum=(a:number[])=>a.reduce((n,v)=>n+v,0);
const mean=(a:number[])=>sum(a)/a.length;
const std=(a:number[])=>{const avg=mean(a);return Math.sqrt(mean(a.map(v=>(v-avg)**2)))};
const returns=(p:number[])=>p.slice(1).map((v,i)=>100*(v/p[i]-1));
export function studies(bars:Bar[],study:Study,n:number,params:{fast?:number;slow?:number;signal?:number}={}):Curve[]{
  if(study==='关闭'||!Number.isInteger(n)||n<2||n>250)return [];
  const c=bars.map(b=>b.close);
  if(study==='MACD'){
    const fast=params.fast??12,long=params.slow??26,signal=params.signal??9;
    if(![fast,long,signal].every(v=>Number.isInteger(v)&&v>=2&&v<=250)||fast>=long)return [];
    const slow=emaSeries(c,long),dif=emaSeries(c,fast).map((v,i)=>v-slow[i]),dea=emaSeries(dif,signal);
    const warm=(v:number[])=>v.map((d,i)=>i<long-1?null:d);
    return [{name:'DIF',values:warm(dif)},{name:'DEA',values:warm(dea)},
      {name:'MACD',hist:true,values:warm(dif.map((v,i)=>2*(v-dea[i])))}];
  }
  if(study==='KDJ'){
    let k=50,d=50;
    const values=bars.map((b,i)=>{
      if(i+1<n)return null;
      const scope=bars.slice(i-n+1,i+1),lo=Math.min(...scope.map(p=>p.low)),hi=Math.max(...scope.map(p=>p.high));
      k=(2*k+(hi>lo?100*(b.close-lo)/(hi-lo):50))/3;
      d=(2*d+k)/3;
      return [k,d,3*k-2*d];
    });
    return ['K','D','J'].map((name,j)=>({name,values:values.map(v=>v?.[j]??null)}));
  }
  let obv=0;
  const dx:number[]=[];
  let smooth:number[]=[];
  const values=bars.map((b,i)=>{
    if(study==='OBV')return obv+=i?Math.sign(c[i]-c[i-1])*b.volumeLots:0;
    if(study==='CCI'){
      if(i<n-1)return null;
      const prices=bars.slice(i-n+1,i+1).map(p=>(p.high+p.low+p.close)/3),avg=mean(prices);
      const dev=mean(prices.map(v=>Math.abs(v-avg)));
      return dev?(prices.at(-1)!-avg)/(.015*dev):null;
    }
    if(study==='ADX'){
      if(!i)return null;
      const prev=bars[i-1],up=b.high-prev.high,down=prev.low-b.low;
      smooth=[up>down?Math.max(0,up):0,down>up?Math.max(0,down):0].map((v,j)=>(smooth[j]||0)*(i>n?1-1/n:1)+v);
      if(i<n)return null;
      const [p,m]=smooth;
      const x=p+m?100*Math.abs(p-m)/(p+m):0;
      dx.push(x);
      if(dx.length<n)return null;
      return dx[i-n]=dx.length===n?mean(dx):(dx[i-n-1]*(n-1)+x)/n;
    }
    if(i<n)return null;
    if(['相对量','回撤','价格位置','前高','前低'].includes(study)){
      const prior=bars.slice(i-n,i);
      if(study==='相对量'){
        const avg=mean(prior.map(v=>v.volumeLots));
        return avg>0?b.volumeLots/avg:null;
      }
      if(study==='回撤')return 100*(b.close/Math.max(b.close,...prior.map(v=>v.close))-1);
      const high=Math.max(...prior.map(v=>v.high)),low=Math.min(...prior.map(v=>v.low));
      if(study==='前高')return high;
      if(study==='前低')return low;
      return high>low?100*(b.close-low)/(high-low):null;
    }
    if(study==='ROC')return (b.close/c[i-n]-1)*100;
    if(study==='ATR')return mean(bars.slice(i-n+1,i+1).map((p,j)=>Math.max(p.high,c[i-n+j])-Math.min(p.low,c[i-n+j])));
    const changes=c.slice(i-n+1,i+1).map((v,j)=>v-c[i-n+j]);
    if(study==='波动率')return std(changes.map((v,j)=>100*Math.log(1+v/c[i-n+j])));
    const total=sum(changes.map(Math.abs));
    return total?100*sum(changes.map(v=>Math.max(v,0)))/total:null;
  });
  return [{name:study==='OBV'?'OBV(手)':study+n,values}];
}

export function aggregateMonths(bars:DailyBar[],size:number){
  const out:DailyBar[]=[];
  const key=(d:string)=>Math.floor((Number(d.slice(0,4))*12+Number(d.slice(5,7))-1)/size);
  for(const b of bars){
    const last=out.at(-1);
    if(!last||key(last.date)!==key(b.date)){out.push({...b});continue}
    last.date=b.date;last.high=Math.max(last.high,b.high);last.low=Math.min(last.low,b.low);
    last.close=b.close;last.volumeLots+=b.volumeLots;
    last.amountCny=last.amountCny!=null&&b.amountCny!=null?last.amountCny+b.amountCny:undefined;
    last.rawPreClose=b.rawPreClose;
  }
  return out;
}

// Incomplete prefixes cannot provide a full-session VWAP or a cumulative-volume baseline.
export function sessionStats(bars:Bar[],missing:string[]){
  let amount=0,lots=0,valid=true;
  const gap=missing.slice().sort()[0];
  return bars.map(b=>{
    if(gap && b.date.slice(11)>=gap)return {lots:null,vwap:null};
    lots+=b.volumeLots;
    const cash=b.amountCny,shares=b.volumeLots*100;
    if(cash==null||!Number.isFinite(cash)||cash<shares*b.low*.998||cash>shares*b.high*1.002)valid=false;
    else amount+=cash;
    return {lots,vwap:valid&&lots>0?amount/(lots*100):null};
  });
}

function correlation(a:number[],b:number[]){
  if(a.length<3||a.length!==b.length)return null;
  const x=mean(a),y=mean(b),scale=std(a)*std(b);
  return scale?mean(a.map((v,i)=>(v-x)*(b[i]-y)))/scale:null;
}
export function compareStats(reference:number[],target:number[]){
  const a=returns(reference),b=returns(target);
  return {volatility:b.length>1?std(b):null,price:correlation(reference,target),returns:correlation(a,b),
    before:correlation(a.slice(1),b.slice(0,-1)),after:correlation(a.slice(0,-1),b.slice(1))};
}

export function similarWindows(bars:Bar[],from:string,to:string){
  const left=bars.findIndex(b=>b.date===from),right=bars.findIndex(b=>b.date===to),n=right-left+1;
  if(n<5||left<n||right<0)return [];
  const target=returns(bars.slice(left,right+1).map(b=>b.close));
  const matches=[];
  for(let end=n;end<=left;end++){
    const block=bars.slice(end-n,end);
    const value=correlation(target,returns(block.map(b=>b.close)));
    if(value!=null)matches.push({from:block[0].date,to:block.at(-1)!.date,value});
  }
  return matches.sort((a,b)=>b.value-a.value).slice(0,4);
}
export function summarizeStage(bars:Bar[]){
  const r=readPricePath(bars);
  return {from:r.from,to:r.to,count:r.count,change:r.change,drawdown:r.drawdown,volume:r.total,
    amplitude:100*(r.high-r.low)/bars[0].close,position:r.position,
    amount:bars.every(b=>b.amountCny!=null)?sum(bars.map(b=>b.amountCny!)):null};
}
export function disclosedAt(published:string,received:string,cutoff:number){
  const p=Date.parse(published),r=Date.parse(received);
  return p<r&&r<=cutoff;
}

export const scans={上涨:3,下跌:3,回撤:5,跳空:2,放量:2,缩量:.5,波动扩张:2,波动收缩:.5,突破:0,破位:0};
export type Scan=keyof typeof scans;
export function scanBars(bars:Bar[],kind:Scan,n:number,level:number){
  if(!Number.isInteger(n)||n<2||n>250||!Number.isFinite(level)||level<0)return [];
  const matches:{from:string;to:string;value:number;unit:string}[]=[];
  for(let i=n;i<bars.length;i++){
    const b=bars[i],prev=bars[i-1],prior=bars.slice(i-n,i);
    const change=100*(b.close/prev.close-1);
    const amplitude=(v:Bar)=>100*(v.high-v.low)/v.open;
    const avg=mean(prior.map(v=>v.volumeLots)),avgAmp=mean(prior.map(amplitude));
    const value=kind==='上涨'||kind==='下跌'?change:
      kind==='跳空'?100*(b.open/prev.close-1):
      kind==='回撤'?100*(b.close/Math.max(...prior.map(v=>v.close))-1):
      kind==='突破'?100*(b.close/Math.max(...prior.map(v=>v.high))-1):
      kind==='破位'?100*(b.close/Math.min(...prior.map(v=>v.low))-1):
      kind==='放量'||kind==='缩量'?b.volumeLots/avg:amplitude(b)/avgAmp;
    if(!Number.isFinite(value))continue;
    const hit=kind==='缩量'||kind==='波动收缩'?value<=level:
      kind==='破位'||kind==='下跌'||kind==='回撤'?value<0&&value<=-level:
      kind==='跳空'?Math.abs(value)>=level:value>0&&value>=level;
    if(hit)matches.push({from:prior[0].date,to:b.date,value,unit:['放量','缩量','波动收缩','波动扩张'].includes(kind)?'×':'%'});
  }
  return matches.reverse();
}
export function stageProfile(rows:Bar[]){
  const r=readPricePath(rows);
  const last=rows.at(-1)!,first=rows[0];
  const half=Math.floor(rows.length/2);
  const early=(rows[half].close/first.close-1)/half;
  const late=(last.close/rows[half].close-1)/(rows.length-half-1);
  const speed=rows.length<4?'样本不足':early*late<0?'方向反转':Math.abs(late)>Math.abs(early)?'加速':Math.abs(late)<Math.abs(early)?'减速':'持平';
  const distance=sum(rows.slice(1).map((b,i)=>Math.abs(b.close-rows[i].close)));
  const efficiency=distance?100*Math.abs(last.close-first.close)/distance:null;
  const trend=efficiency==null||efficiency<25?'震荡':r.change>0?'上涨':'下跌';
  const peak=rows.find(v=>v.date===r.peakAt);
  const recovery=peak?rows.find(v=>v.date>r.troughAt&&v.close>=peak.close)?.date??'尚未修复':'无回撤';
  const move=100*(last.close/rows.at(-2)!.close-1);
  const relation=r.volume==null?'量能样本不足':(r.volume>=1.5?'放量':r.volume<=.7?'缩量':'平量')+
    (Math.abs(move)<.5?'横盘':move>0?'上涨':'下跌');
  return {speed,trend,efficiency,recovery,relation};
}
export function afterBars(rows:Bar[],to:string,cutoff?:string){
  const pos=rows.findIndex(b=>b.date===to);
  return [1,3,5].map(n=>{
    const b=rows[pos+n];
    return pos<0||!b||cutoff&&b.date>=cutoff?null:100*(b.close/rows[pos].close-1);
  });
}
export function volumeLead(ref:(number|undefined)[],target:(number|undefined)[]){
  if(ref.length!==target.length||[...ref,...target].some(v=>v==null||!Number.isFinite(v)||v<=0))return null;
  const {before,after}=compareStats(ref as number[],target as number[]);
  return {before,after};
}

export function archiveMatches<T extends {scope:string;bars:Bar[]}>(picked:Bar[],scope:string,stages:T[]){
  const [symbol,period,adj]=scope.split(' ');
  if(picked.length<5)return [];
  const target=returns(picked.map(b=>b.close));
  return stages.flatMap(stage=>{
    const [other,tf,adjustment]=stage.scope.split(' ');
    if(other===symbol||period!==tf||adj!==adjustment||stage.bars.length<picked.length)return [];
    const prior=stage.bars.filter(b=>b.date<picked[0].date);
    let best:{stage:T;value:number;from:string;to:string}|undefined;
    for(let i=picked.length;i<=prior.length;i++){
      const sample=prior.slice(i-picked.length,i);
      const value=correlation(target,returns(sample.map(b=>b.close)));
      if(value!=null&&(!best||value>best.value))best={stage,value,from:sample[0].date,to:sample.at(-1)!.date};
    }
    return best?[best]:[];
  }).sort((a,b)=>b.value-a.value).slice(0,5);
}
