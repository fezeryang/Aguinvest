import React, {useState} from 'react';
import type {MarketSectorStructureSnapshot as Snapshot} from '../../domain/types';

import {ChevronDown} from 'lucide-react';

export const pct=(n?:number|null)=> n==null?'—':(n>0?'+':'')+n.toFixed(2)+'%';
export const color=(n?:number|null)=> n?'var(--'+(n>0?'up':'down')+')':'var(--muted)';
export const money=(n:number)=> n>0&&n<1e5?'<0.001':(n/1e8).toFixed(n<1e7?3:n<1e9?2:1);
export const time=(iso:string)=>new Date(iso).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});

export function Fold({id,title,note,children,closed=false}:{id:string;title:string;note?:string;children:React.ReactNode;closed?:boolean}){
  const key='strategy.fold.'+id;
  const [open,set]=useState(()=>localStorage.getItem(key)==null?!closed:localStorage.getItem(key)==='1');
  if(!closed)return <section className="st-box"><header className="op-heading"><strong>{title}</strong><small>{note}</small></header><div className="st-body">{children}</div></section>;
  return <section className="st-box">
    <button className="st-h" aria-expanded={open} onClick={()=>{localStorage.setItem(key,open?'0':'1');set(!open)}}>
      <ChevronDown size={15}/><strong>{title}</strong><small>{note}</small>
    </button>
    <div hidden={!open} className="st-body">{children}</div>
  </section>
}
export function Heat({n}:{n?:number|null}){
  return <span style={{color:color(n),background:n?'color-mix(in srgb, '+color(n)+' '+Math.min(26,5+Math.abs(n)*2.6)+'%, transparent)':''}}>{pct(n)}</span>
}
export function Bar({n,max=100}:{n:number;max?:number}){
  return <i className="st-track"><i style={{width:Math.min(100,100*Math.abs(n)/(max||1))+'%',background:color(n)}}/></i>
}

export type StockActions={open:(id:string)=>void; watch:string[]; toggle:(id:string)=>void};
export function Benchmarks({snap}:{snap:Snapshot}){
  return <Fold id="index" title="宽基指数" note="当日及近 20 个收盘" closed>
    <div className="st-indices">{snap.indices.map(x=>{
      const a=x.sparklineCloses??[],lo=Math.min(...a),hi=Math.max(...a);
      return <div key={x.symbol}>{x.name}　<b style={{color:color(x.changePct)}}>{pct(x.changePct)}</b>
        {a.length>1&&<svg viewBox="0 0 160 40"><polyline strokeWidth="2" fill="none" stroke={color(a.at(-1)!-a[0])} points={a.map((n,i)=>i*158/(a.length-1)+','+(38-(n-lo)*35/(hi-lo||1))).join(' ')}/></svg>}
        <small>5 日 {pct(x.fiveDayPctChg)}　20 日 {pct(x.twentyDayPctChg)}</small></div>
    })}</div>
  </Fold>
}
