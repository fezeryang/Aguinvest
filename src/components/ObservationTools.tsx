import {useEffect,useState,type ReactNode} from 'react';
import {ArrowUpRight} from 'lucide-react';
import type {Minutes,Observations} from '../server/marketObservations';
import {ratio,type Point} from '../core/marketObservation';
import {amount,pct,tone} from '../core/boardView';
import type {Go} from './MarketBoard';

export type {Minutes,Observations,Point};
export type Scope={info:Observations;now?:Point;minutes?:Minutes;live:boolean;go:Go};
export function useArchive<T>(path:string,revision:string,refresh=0):{data?:T;error?:string}{
  const [state,set]=useState<{key:string;data?:T;error?:string}>();
  useEffect(()=>{
    if(!path)return;
    const controller=new AbortController();
    let running=false;
    const read=async()=>{
      if(running||document.hidden)return;
      running=true;
      try{
        const res=await fetch('/api/market/'+path,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});
        if(!res.ok||!res.headers.get('content-type')?.includes('json'))throw Error();
        const data=await res.json();
        if(!controller.signal.aborted)set({key:path,data});
      }catch{if(!controller.signal.aborted)set({key:path,error:'档案不可用'})}
      finally{running=false}
    };
    void read();
    const id=refresh?window.setInterval(read,refresh):undefined;
    document.addEventListener('visibilitychange',read);
    return ()=>{window.clearInterval(id);controller.abort();document.removeEventListener('visibilitychange',read)};
  },[path,revision,refresh]);
  return path&&state?.key===path?state:{};
}
export const percent=(x?:number|null)=>x==null?'—':x.toFixed(2)+'%';
export const pp=(x?:number|null)=>x==null?'—':(x>0?'+':'')+x.toFixed(2)+' pp';
export const diff=(x?:number|null,y?:number|null)=>x==null||y==null?null:x-y;
export const delta=(x?:number|null,y?:number|null)=>x==null||!y?null:100*(x/y-1);
export const advanceRate=(p?:Pick<Point,'n'|'positive'>)=>p?ratio(p.positive,p.n):null;
export const short=(x:string)=>x.length===10?x.slice(5):x;
export function Value({v,unit='pct'}:{v?:number|null;unit?:'pct'|'pp'}){
  return <b style={{color:tone(v)}}>{unit==='pp'?pp(v):pct(v)}</b>
}
export function Frame({title,extra,children,cls=''}:{title:string;extra?:ReactNode;children:ReactNode;cls?:string}){
  return <section className={'mb-box mc-panel '+cls}><header><h2>{title}</h2><div className="mb-push"/>{extra}</header>{children}</section>
}
export function Link({children,action}:{children:ReactNode;action:()=>void}){
  return <button className="mb-link" onClick={action}>{children}<ArrowUpRight size={14}/></button>
}
export function Switch({options,value,select}:{options:string[];value:string;select:(v:string)=>void}){
  return <div className="mb-tabs">{options.map(v=><button key={v} aria-pressed={value===v} onClick={()=>select(v)}>{v}</button>)}</div>
}

import {Plot} from './MarketPlot';
export {Plot,Spark,TrendButton} from './MarketPlot';

export function Series({info,minutes,metric}:{info:Observations;minutes?:Minutes;metric:'breadth'|'amount'}){
  const [mode,set]=useState('');
  const intra=minutes?.series??[],daily=info.series.slice(-21);
  const value=mode||(intra.length?'日内':'跨日');
  const intraday=value==='日内';
  const points=intraday?intra:daily;
  const labels=intraday?intra.map(p=>p.minute):daily.map(p=>p.day);
  const names=['昨日','5 日均','20 日均'];
  const money=metric==='amount';
  const lines=money?[{name:intraday?'累计':'日成交',values:points.map(p=>p.amount)},
    ...(intraday?names.map((name,i)=>({name,values:intra.map(p=>p.baseline[i])})):[])]:
    [{name:'上涨占比',values:points.map(advanceRate)},{name:'下跌占比',values:points.map(p=>ratio(p.negative,p.n)),color:'var(--mc-blue)'}];
  return <Frame title={money?'成交量能 · 亿元':'动态市场宽度'} extra={<Switch options={['日内','跨日']} value={value} select={set}/>}>
    <Plot labels={labels} lines={lines} format={money?amount:percent} empty="当日暂无有效分钟批次，切换跨日可查看收盘序列"/>
    <div className="mc-note">{intraday?<>
      {intra.length>0&&<>{intra.length} 个有效分钟 · 末批 {intra.at(-1)?.n} 只　</>}
      {money?'同期样本不足时留空，覆盖变化会影响合计。':'覆盖不足九成的批次不入图。'}
    </>:'截至 '+info.day+' · 最近 '+daily.length+' 个连续收盘'}</div>
  </Frame>
}
