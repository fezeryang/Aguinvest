import type {MarketSnapshot} from '../domain/types.ts';
import type {Bar} from './terminalStudies.ts';

export const ruleLabels={
  lastPrice:'最新价',changePct:'涨跌幅 %',volumeLots:'成交量 手',turnoverCny:'成交额 元',
  rangePct:'振幅 %',pullback:'距日高 %',ma5:'距前 5 日均收 %',ma20:'距前 20 日均收 %',
  breakout:'距前 20 日最高 %',volumeRatio:'累计量 / 前 5 日均量',
};
export type Rule={symbol:string;field:keyof typeof ruleLabels;above:boolean;level:number;note:string};
export type Trigger=Rule&{id:string;armed:string;automatic?:boolean;ai?:{status:string;at:string;runId?:string;summary?:string};state:'armed'|'hit'|'paused'|'reviewed';hit?:Observation;review?:string;reviewedAt?:string};
export type Observation={value:number;quote:MarketSnapshot;basis?:{from:string;to:string;value:number};checked:string};
export type FollowUp={n:number;date:string;change:number|null};
export type MonitorView={rows:Trigger[];follow?:Record<string,FollowUp[]>;checked?:string;error?:string;waiting:Record<string,string>};
export function observeRule(rule:Rule,q:MarketSnapshot,now:number,prior:Bar[]=[]):Observation|undefined{
  if(q.symbol!==rule.symbol||q.source!=='Tushare rt_k'||q.origin!=='REAL_AUTHORIZED'||!(q.lastPrice!>0))return;
  const t=Date.parse(q.eventTime),r=Date.parse(q.receivedTime);
  if(!(t<=now&&t>=now-90000&&r>=t&&r<=now))return;
  const key=rule.field;
  let basis:Observation['basis'],value:number|null=null;
  if(key==='rangePct'){
    if(q.highPrice&&q.lowPrice&&q.prevClose)value=100*(q.highPrice-q.lowPrice)/q.prevClose;
  }else if(key==='pullback'){
    if(q.highPrice)value=100*(q.lastPrice!/q.highPrice-1);
  }else if(key==='ma5'||key==='ma20'||key==='breakout'||key==='volumeRatio'){
    const n=key==='ma5'||key==='volumeRatio'?5:20;
    if(prior.length<n)return;
    const rows=prior.slice(-n);
    if(rows.some((b,i)=>b.date>=q.eventTime.slice(0,10)||i>0&&b.date<=rows[i-1].date))return;
    const vol=key==='volumeRatio';
    const base=key==='breakout'?Math.max(...rows.map(b=>b.high)):rows.reduce((s,b)=>s+(vol?b.volumeLots:b.close),0)/n;
    if(!(base>0)||vol&&q.volumeLots==null||!vol&&(!q.prevClose||Math.abs(q.prevClose-rows.at(-1)!.close)>.005))return;
    basis={from:rows[0].date,to:rows.at(-1)!.date,value:base};
    value=vol?q.volumeLots!/base:100*(q.lastPrice!/base-1);
  }else value=q[key];
  if(value==null||!Number.isFinite(value))return;
  return {value,quote:q,basis,checked:new Date(now).toISOString()};
}
export type TimelineItem={
  kind:string;title:string;source:string;published:string;received:string;available:string;
  disclosure?:string;hash?:string;dayOnly?:boolean;
};
export function knownAt(item:TimelineItem,cutoff:number){
  const pub=Date.parse(item.published+(item.dayOnly?'T23:59:59.999+08:00':''));
  return pub<=cutoff&&Date.parse(item.received)<=cutoff&&Date.parse(item.available)<=cutoff;
}
export function eventBar(item:TimelineItem,rows:Bar[]){
  const time=new Date(Date.parse(item.published)+28800000).toISOString();
  const date=time.slice(0,10);
  if(!rows.length||date<rows[0].date.slice(0,10))return;
  return rows.find(b=>b.date>date||b.date===date&&(item.dayOnly||time.slice(11,19)<='15:00:00'))?.date;
}

export const minuteModes=['intraday','1','2','3','4','5','6','8','10','12','15','20','24','30','40','60','120'];
export function minuteMode(view:string){return view.startsWith('m-')&&minuteModes.includes(view.slice(2))?view.slice(2):''}


export type BenchmarkKey='index'|'industry'|'theme';
export type Benchmarks={symbol:string;industry:string;theme?:string;rows:({date:string}&Record<BenchmarkKey,number|null>)[]};
export function relativePath(bars:Bar[],data:Benchmarks,key:BenchmarkKey){
  const slice=data.rows.filter(v=>v.date>=bars[0].date&&v.date<=bars.at(-1)!.date);
  if(bars.length<2||bars.length!==slice.length||bars.some((v,i)=>slice[i].date!==v.date))return;
  let level=bars[0].close;
  const result=[];
  for(let i=0;i<bars.length;i++){
    const r=slice[i][key];
    if(i&&!(r!=null&&Number.isFinite(r)&&r> -1))return;
    if(i)level*=1+r!;
    const gain=100*(level/bars[0].close-1);
    const spread=100*(bars[i].close-level)/bars[0].close;
    const delta=i?100*(bars[i].close/bars[i-1].close-1-r!):null;
    result.push({date:bars[i].date,level,gain,spread,delta,rs:100*bars[i].close/level});
  }
  return result;
}
