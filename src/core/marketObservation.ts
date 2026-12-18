import {calculatePriceLimits,parseAShareSymbol} from './ashareRules.ts';
import {baskets} from './strategyThemes.ts';

export type ObservationRow={
  symbol:string;close:number;preClose:number;high:number;amountCny:number;
  upper:number|null;lower:number|null;pctChg?:number;
};
export type Listing={name:string;industry:string;listed:string};
export type Directory=Map<string,Listing>;
export const boards=['主板','创业板','科创板','北交所'] as const;
export const cutoffs=[10,20,50,100];
export const round=(x:number)=>Math.round(x*100)/100;
const sum=(xs:number[])=>xs.reduce((a,b)=>a+b,0);
const mean=(xs:number[])=>xs.length?round(sum(xs)/xs.length):null;
export const ratio=(x:number,n:number)=>n>0?round(100*x/n):null;
const change=(row:ObservationRow)=>row.pctChg??(row.close/row.preClose-1)*100;
function quantile(sorted:number[],p:number){
  const index=(sorted.length-1)*p,i=Math.floor(index);
  return sorted.length?round(sorted[i]+(sorted[Math.ceil(index)]-sorted[i])*(index-i)):null;
}
function stats(values:number[]){
  const sorted=values.slice().sort((a,b)=>a-b);
  return {n:values.length,mean:mean(values),median:quantile(sorted,.5),p05:quantile(sorted,.05),
    positive:values.filter(x=>x>0).length,negative:values.filter(x=>x<0).length,tail:values.filter(x=>x<=-5).length};
}
function regime(symbol:string){
  const board=parseAShareSymbol(symbol).board;
  return board==='BSE'?3:board==='STAR'?2:board==='CHINEXT'?1:0;
}
// Never use today's ST labels to infer old price limits. Estimates are opt-in for live batches only.
function limits(r:ObservationRow,meta:Listing|undefined,day:string,estimate:boolean){
  let {upper,lower}=r;
  if(estimate&&upper==null&&lower==null&&meta?.listed&&meta.listed<day&&
    Date.parse(day)-Date.parse(meta.listed)>14*86400000&&!/^(?:S?\*?ST|[NC退])/i.test(meta.name)){
    const bands=calculatePriceLimits(r.preClose,parseAShareSymbol(r.symbol).board,'NORMAL',day);
    upper=bands.upperLimitPrice;lower=bands.lowerLimitPrice;
  }
  if(!upper||!lower||upper<=lower||r.high>upper+.001||r.close<lower-.001)return;
  return {up:Math.abs(r.close-upper)<.001,down:Math.abs(r.close-lower)<.001,touch:Math.abs(r.high-upper)<.001};
}
const empty=()=>({covered:0,up:0,down:0,touch:0});
const basketByIndustry=new Map(baskets.flatMap(b=>b.sectors.map(s=>[s,b.name] as const)));
function summarizeGroups(groups:Map<string,ObservationRow[]>){
  return Object.fromEntries([...groups].filter(([,rows])=>rows.length>=3).map(([key,rows])=>{
    const values=rows.map(change),best=Math.max(...values);
    return [key,{...stats(values),amount:Math.round(sum(rows.map(r=>r.amountCny))),
      spread:round(best-(sum(values)-best)/(rows.length-1))}];
  }));
}
export function observe(day:string,rows:ObservationRow[],directory:Directory,estimate=false){
  const markets=boards.map(empty),industry=new Map<string,ObservationRow[]>(),theme=new Map<string,ObservationRow[]>();
  const append=(map:Map<string,ObservationRow[]>,key:string,r:ObservationRow)=>{
    if(!map.has(key))map.set(key,[]);
    map.get(key)!.push(r);
  };
  for(const r of rows){
    const meta=directory.get(r.symbol);
    const state=limits(r,meta,day,estimate);
    if(state){
      const m=markets[regime(r.symbol)];
      m.covered++;m.up+=+state.up;m.down+=+state.down;m.touch+=+state.touch;
    }
    if(!meta||meta.listed>day||!meta.industry||meta.industry==='未分类')continue;
    append(industry,meta.industry,r);
    const group=basketByIndustry.get(meta.industry);
    if(group)append(theme,group,r);
  }
  const amounts=rows.map(r=>r.amountCny).sort((a,b)=>b-a),amount=sum(amounts);
  return {day,...stats(rows.map(change)),amount:Math.round(amount),markets,estimate,
    concentration:cutoffs.map(n=>amounts.length>=n?ratio(sum(amounts.slice(0,n)),amount):null),
    industry:summarizeGroups(industry),theme:summarizeGroups(theme)};
}
export type Point=ReturnType<typeof observe>;
export type Group=Point['industry'][string];
export type Slice={day:string;rows:ObservationRow[]};

// Price relatives use each day's own reference close to avoid interpreting an ex-date as a new low.
export function participation(days:Slice[]){
  const last=days.slice(-20);
  if(last.length<20)return null;
  let paths=new Map<string,{level:number;minimum:number;sum:number}>();
  for(const [i,d] of last.entries()){
    const next=new Map<string,{level:number;minimum:number;sum:number}>();
    for(const row of d.rows){
      const prev=paths.get(row.symbol);
      if(i&&!prev)continue;
      const level=(prev?.level??1)*row.close/row.preClose;
      next.set(row.symbol,{level,sum:level+(prev?.sum??0),
        minimum:i===19?prev!.minimum:Math.min(prev?.minimum??Infinity,level)});
    }
    paths=next;
  }
  const rows=[...paths.values()];
  return {n:rows.length,newLows:rows.filter(x=>x.level<x.minimum-1e-9).length,
    above:ratio(rows.filter(x=>x.level>x.sum/20+1e-9).length,rows.length)};
}

// Use consecutive exchange sessions only. Missing observations censor a streak, including at the left edge.
export function feedback(days:Slice[]){
  if(!days.length)return [];
  const maps=days.map(d=>new Map(d.rows.map(r=>[r.symbol,r])));
  function streak(symbol:string,i:number){
    for(let n=0;n<=i;n++){
      const row=maps[i-n]?.get(symbol);
      if(!row)return null;
      const state=limits(row,undefined,'',false);
      if(!state)return null;
      if(!state.up)return n;
    }
    return i>=4?i+1:null;
  }
  const end=days.length-1;
  return boards.map((name,index)=>{
    const current=days[end].rows.filter(r=>regime(r.symbol)===index);
    const yesterday=(days[end-1]?.rows??[]).filter(r=>regime(r.symbol)===index).sort((a,b)=>change(b)-change(a));
    const heights=current.map(r=>streak(r.symbol,end));
    const prior=yesterday.map(r=>({r,h:streak(r.symbol,end-1),state:limits(r,undefined,'',false)}));
    const sample=(pool:ObservationRow[])=>{
      const valid=pool.flatMap(r=>maps[end].get(r.symbol)??[]);
      const comparable=valid.flatMap(r=>limits(r,undefined,'',false)??[]);
      return {...stats(valid.map(change)),base:pool.length,eligible:comparable.length,promoted:comparable.filter(r=>r.up).length};
    };
    const levels=Array.from({length:5},(_,i)=>{
      const matches=(h:number|null)=>h!=null&&(i===4?h>=5:h===i+1);
      return {level:i+1,n:heights.filter(matches).length,prior:sample(prior.filter(r=>matches(r.h)).map(v=>v.r))};
    });
    const cohorts=[
      ['昨日首板',prior.filter(v=>v.h===1).map(v=>v.r)],
      ['昨日连板',prior.filter(v=>v.h!=null&&v.h>=2).map(v=>v.r)],
      ['昨日高位 ≥ 4 板',prior.filter(v=>v.h!=null&&v.h>=4).map(v=>v.r)],
      ['昨日炸板',prior.filter(v=>v.state?.touch&&!v.state.up).map(v=>v.r)],
      ['昨日涨幅前 20',yesterday.slice(0,20)],['昨日跌幅前 20',yesterday.slice(-20)],
      ['昨日跌停',prior.filter(v=>v.state?.down).map(v=>v.r)],
    ] as const;
    const height=Math.max(0,...heights.map(n=>n??0));
    return {name,levels,height,censored:height===days.length,previous:days.length>1,
      unresolved:current.filter((r,i)=>heights[i]===null&&limits(r,undefined,'',false)?.up).length,
      cohorts:cohorts.map(([label,rows])=>({label,...sample(rows)}))};
  });
}

export function rotation(points:Point[],kind:'industry'|'theme',period:number,intraday=false){
  // A period is a daily rebalanced equal-weight basket. A minute is cumulative from today's open.
  const frames=points.map((point,i)=>{
    const window=points.slice(Math.max(0,i+1-period),i+1);
    if(window.length!==period)return [];
    const previous=points.slice(Math.max(0,i+1-2*period),i+1-period);
    const compound=(values:number[])=>round(100*(values.reduce((v,x)=>v*(1+x/100),1)-1));
    const market=compound(window.map(p=>p.mean!)),total=sum(window.map(p=>p.amount));
    return Object.entries(point[kind]).flatMap(([name,group])=>{
      const series=window.map(p=>p[kind][name]);
      if(series.some(g=>g?.mean==null))return [];
      const pct=compound(series.map(g=>g.mean!)),amount=sum(series.map(g=>g.amount));
      const prior=previous.map(p=>p[kind][name]?.amount);
      const base=previous.length===period&&prior.every(Number.isFinite)?sum(prior):0;
      return [{name,group,pct,amount,relative:round(pct-market),share:ratio(amount,total),
        delta:!intraday&&base?round(100*(amount/base-1)):null,rank:0}];
    }).sort((a,b)=>b.pct-a.pct||b.amount-a.amount).map((r,j)=>({...r,rank:j+1}));
  });
  return frames.map(rows=>new Map(rows.map(row=>[row.name,row])));
}
