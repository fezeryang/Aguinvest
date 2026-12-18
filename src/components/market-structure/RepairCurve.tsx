import React,{useState} from 'react';
import type {Equity,Opportunity} from '../../core/opportunity';
import {repairSeries,type RepairArchive} from '../../core/repairHistory';
import {pct} from './StrategyCharts';

export function RepairCurve({archive,x,data}:{archive:RepairArchive;x:Equity;data:Opportunity}){
  const [size,change]=useState(20),[pos,pick]=useState(-1);
  const result=repairSeries(archive,x,data.dates,size);
  const points=result?.points??[],end=points.length-1;
  const point=points[pos]??points[end],max=Math.max(1,-(result?.worst.drawdown??0));
  const px=(i:number)=>48+480*i/end,py=(v:number)=>10-85*v/max;
  const line=points.map((p,i)=>px(i)+','+py(p.drawdown)).join(' ');
  return <div className="op-flow">
    <div className="st-tools"><b>收盘距滚动高点</b>
      {[20,60].map(n=><button key={n} aria-pressed={n===size} onClick={()=>{change(n);pick(-1)}}>{n} 日</button>)}
      <small>本机历史日线 · 以每日参考昨收衔接</small>
    </div>
    {result&&point?<><svg className="op-curve" viewBox="0 0 536 119" aria-label={size+'日回撤路径'} onMouseLeave={()=>pick(-1)}>
      {[0,max/2,max].map(n=><g key={n}><path d={'M48 '+py(-n)+'H530'} stroke="var(--line)"/>
        <text x="44" y={py(-n)+4} textAnchor="end">{-Number(n.toFixed(1))}%</text></g>)}
      <polygon points={'48,10 '+line+' 528,10'} fill="var(--down)" opacity=".12"/>
      <polyline points={line} fill="none" stroke="var(--down)" strokeWidth="2"/>
      {points.map((p,i)=><g key={p.date}>{(i===0||i===end||i===Math.floor(end/2))&&<text x={px(i)} textAnchor={i===end?'end':'middle'} y="114">{p.date.slice(5)}</text>}
        {point===p&&<circle cx={px(i)} cy={py(p.drawdown)} r={4} fill="var(--accent)"/>}
        <rect x={px(i)-240/end} width={480/end} height="100" fill="transparent" tabIndex={0} onFocus={()=>pick(i)} onMouseEnter={()=>pick(i)}/></g>)}
    </svg>
    <small>{point.date} 距此前及当日最高 {pct(point.drawdown)} · 窗口最深 {pct(result.worst.drawdown)}（{result.worst.date.slice(5)}） · 期末 {pct(points[end].drawdown)}</small></>:
      <small className="st-warn">历史缺日或与本批五日日线不一致，未计算 {size} 日回撤。</small>}
  </div>
}
