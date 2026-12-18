import {useEffect,useState,useMemo} from 'react';
import type {StockImpact} from '../../server/radarService';
import type {MarketTerminalBundle} from '../../domain/types';
import type {Bar} from '../../core/terminalStudies';
import {disclosedAt} from '../../core/terminalStudies';
import {eventBar,knownAt,type TimelineItem} from '../../core/terminalResearch';
import {percent} from './TerminalChart';
import {request} from './TerminalSides';

export type ChartEvent={date:string;title:string;kind:string;item?:TimelineItem};
export function useTimeline(symbol:string,portfolio:string|undefined,bundle:MarketTerminalBundle|null|undefined,enabled:boolean){
  const [extra,set]=useState<{key:string;rows:TimelineItem[];info:string}>();
  const key=symbol+'|'+portfolio;
  useEffect(()=>{
    if(!enabled)return;
    const controller=new AbortController(),signal=controller.signal;
    Promise.allSettled([
      request<{items:TimelineItem[];real:boolean}>('/api/terminal/events?'+new URLSearchParams({symbol,portfolio:portfolio||''}),{signal}),
      request<StockImpact>('/api/discovery/radar/stock?symbol='+symbol,{signal})
    ]).then(([a,b])=>{
      if(signal.aborted)return;
      const rows=a.status==='fulfilled'?a.value.items:[];
      if(b.status==='fulfilled'&&b.value.symbol===symbol)for(const v of b.value.items){
        if(!v.published||v.provider==='cninfo')continue;
        rows.push({kind:v.group==='公司'?'新闻':v.group==='行业新闻'?'行业':'政策',title:v.title,
          source:v.source+' · '+v.basis,hash:v.hash,published:v.published,received:v.first,available:v.available,dayOnly:v.published.length===10});
      }
      set({key,rows,info:[a.status!=='fulfilled'?'本机事件不可用':!a.value.real?'未选真实账簿':'',b.status!=='fulfilled'?'情报雷达不可用':''].filter(Boolean).join(' · ')});
    });
    return ()=>controller.abort();
  },[enabled,key,bundle?.syncedAt]);
  return useMemo(()=>{
  const same=extra?.key===key;
  const rows:TimelineItem[]=[...same?extra.rows:[]];
  for(const v of bundle?.announcements??[]){
    if(v.secCode!==symbol.slice(0,6)||!['REAL_PUBLIC_PROBE','REAL_AUTHORIZED'].includes(v.origin)||!disclosedAt(v.disclosedTime,v.receivedTime,Date.now()))continue;
    rows.push({kind:'公告',title:v.title,source:'巨潮资讯',published:v.disclosedTime,received:v.receivedTime,available:v.receivedTime,disclosure:v.announcementId});
  }
  return {rows,info:same?extra.info:enabled?'正在核对事件档案…':''};
  },[extra,key,bundle,enabled]);
}
export function projectEvents(items:TimelineItem[],bars:Bar[]){
  return items.flatMap(item=>{
    if(!knownAt(item,Date.now())&&!(item.dayOnly&&knownAt({...item,dayOnly:false},Date.now())))return [];
    const date=eventBar(item,bars);
    return [{date:date??'',kind:item.kind,title:item.title,item}];
  });
}
const clock=(s:string)=>s.length===10?s:new Date(s).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'});
export function Timeline({events,bars,filter,change,select,disclosure,evidence,info,daily}:{
  events:ChartEvent[];bars:Bar[];filter:string;change:(v:string)=>void;select:(from:string,to:string)=>void;
  disclosure?:(id:string)=>void;evidence?:(id:string)=>void;info:string;daily:boolean;
}){
  const [window,size]=useState(3),[q,search]=useState('');
  const results=events.filter(e=>e.title.includes(q)).sort((a,b)=>(b.item?.published??b.date).localeCompare(a.item?.published??a.date));
  return <div className="m02-settings">
    <div className="tc-tools">
      {['全部',...daily?['公告','财报','情报','新闻','政策','行业','成交','预测','AI','监控','复核']:[],'突破','放量','隐藏'].map(v=>
        <button key={v} aria-pressed={filter===v} onClick={()=>change(v)}>{v}</button>)}
      <input value={q} placeholder="搜索事件" onChange={e=>search(e.target.value)}/>
      <select aria-label="事件窗口" value={window} onChange={e=>size(+e.target.value)}>{[1,3,5,10,20].map(n=><option key={n} value={n}>前后 {n} 根</option>)}</select>
    </div>
    <small>{daily?'按发布日定位，盘后顺延至下一可见交易日。日期级记录按原日标记。':'外部事件请在日线查看。'} 涨跌按窗口两端收盘计算，缺边界不计算。{info}</small>
    {!results.length&&<p>当前筛选无可用事件</p>}
    {results.map(({date,title,kind,item},k)=>{
      const j=bars.findIndex(b=>b.date===date),a=bars[j-window],b=bars[j+window];
      return <section key={k} className="m02-event">
        <div className="tc-tools"><button disabled={j<0} onClick={()=>select((a??bars[0]).date,(b??bars.at(-1)!).date)}>{date||'超出图域'} · {kind}</button>
          <b>{title}</b>{a&&b&&<span>{percent(100*(b.close/a.close-1))}</span>}
          {item?.disclosure&&disclosure&&<button onClick={()=>disclosure(item.disclosure!)}>公告原文 ↗</button>}
          {item?.hash&&evidence&&<button onClick={()=>evidence(item.hash!)}>证据 ↗</button>}</div>
        {item&&<small>{item.source}　发布 / 发生 {clock(item.published)}　采集 / 录入 {clock(item.received)}　可用 {clock(item.available)}</small>}
      </section>;
    })}
  </div>;
}
