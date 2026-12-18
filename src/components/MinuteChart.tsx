import {validMinutes} from './terminal/minuteValidation';
import {useEffect,useMemo,useState} from 'react';
import {PriceDesk,type DeskProps} from './terminal/PriceDesk';
import {sessionStats} from '../core/terminalStudies';
import {compact,percent} from './terminal/TerminalChart';
import {localTime} from './terminal/TerminalSides';
import {shanghaiDay} from '../core/dockResearch';

import type {MinuteSeries} from '../server/minuteMarket';

export {minuteModes as modes} from '../core/terminalResearch';
export const modeLabel=(v:string)=>v==='intraday'?'分时':v+' 分';
type Props=DeskProps&{refresh:number;mode:string;dark:boolean;reverse?:boolean;date?:string;lastClose?:string;onDate?:(date?:string)=>void};
export function MinuteChart(props:Props){
  const {date,lastClose,onDate}=props;
  const today=shanghaiDay(new Date().toISOString());
  const [draft,setDraft]=useState(date??'');
  return <>
    <form className="tc-tools tc-horizontal tr-date" onSubmit={e=>{e.preventDefault();if(draft)onDate?.(draft)}}>
      <b>{date?'指定日回看':'默认交易日'}</b>
      <input type="date" aria-label="分钟回看日期" min="1990-01-01" max={today} value={draft} onChange={e=>setDraft(e.target.value)}/>
      <button disabled={!draft || draft===date}>查看</button>
      {lastClose && lastClose!==date && <button type="button" onClick={()=>onDate?.(lastClose)}>回看最近收盘 {lastClose}</button>}
      {date && <button type="button" onClick={()=>onDate?.()}>返回默认交易日</button>}
    </form>
    <MinuteResult {...props}/>
  </>;
}
function MinuteResult(props:Props){
  const {symbol,mode,date,refresh}=props;

  const [series,setSeries]=useState<MinuteSeries>();
  const [error,setError]=useState('');
  const [elapsed,setElapsed]=useState(0);
  const [attempt,retry]=useState(0);

  useEffect(()=>{
    const abort=new AbortController();
    let timer:number|undefined;
    const load=async()=>{
      const start=performance.now();
      try{
      const res=await fetch('/api/terminal/minutes?'+new URLSearchParams(date?{symbol,mode,date}:{symbol,mode}),{
        signal:AbortSignal.any([abort.signal,AbortSignal.timeout(150000)])});
      const data=await res.json();
      if(!res.ok)throw Error(data.error||'分钟数据请求失败');
      if(!validMinutes(data)||(date && data.tradeDate!==date)||data.symbol!==symbol||data.mode!==mode||!['Tushare stk_mins','Tushare rt_min'].includes(data.source)||data.adjustment!=='NONE'||
         data.origin!=='REAL_AUTHORIZED'||!data.bars?.length)throw Error('无法核对分钟行情的来源或口径');
      if(!abort.signal.aborted){setError('');setElapsed(Math.round(performance.now()-start));
        setSeries(prev=>prev&&prev.tradeDate===data.tradeDate&&prev.bars.at(-1)?.date===data.bars.at(-1)?.date&&
          JSON.stringify(prev.bars)===JSON.stringify(data.bars)&&prev.expectedMinutes===data.expectedMinutes&&prev.syncedAt===data.syncedAt?prev:data)}
      }catch(e){if(!abort.signal.aborted)setError(e instanceof Error?e.message:'无法载入分钟行情')}
    };
    let pending=false;
    async function check(){
      if(pending||document.hidden||abort.signal.aborted)return;
      window.clearTimeout(timer);
      pending=true;
      try{await load()}finally{pending=false}
      const now=new Date(Date.now()+8*3600000);
      const today=now.toISOString().slice(0,10);
      const minutes=now.getUTCHours()*60+now.getUTCMinutes();
      if(!abort.signal.aborted&&(!date||date===today)){
        const trading=(minutes>=570&&minutes<693)||(minutes>=780&&minutes<905);
        timer=window.setTimeout(check,trading?20000:60000);
      }
    }
    void check();
    document.addEventListener('visibilitychange',check);
    return ()=>{abort.abort();window.clearTimeout(timer);document.removeEventListener('visibilitychange',check)};
  },[symbol,mode,attempt,date,refresh]);
  if(error&&!series)return <div className="tc-empty tc-missing" role="alert">Tushare · {date||'默认交易日'} · UNAVAILABLE · {error}<button onClick={()=>retry(n=>n+1)}>重试</button></div>;
  if(!series)return <div className="tc-empty" role="status">Tushare · 正在读取 {symbol} · {modeLabel(mode)}…</div>;
  return <MinuteDesk key={series.tradeDate} {...props} series={series} error={error} elapsed={elapsed}/>;
}
function MinuteDesk(props:Props&{series:MinuteSeries;error:string;elapsed:number}){
  const {series:s,mode,bundle,live,error,elapsed}=props;
  const [history,set]=useState<MinuteSeries[]>([]),[warning,warn]=useState(''),[days,compare]=useState(1);
  const [indices,catalog]=useState<{symbol:string;name:string}[]>([]),[index,choose]=useState('');
  const [samples,update]=useState<{minute:string;indices:Record<string,number>}[]>([]);
  const intraday=mode==='intraday';
  const [attempt,again]=useState(0);
  useEffect(()=>{
    if(!intraday)return;
    const controller=new AbortController();
    fetch('/api/terminal/index-catalog',{signal:controller.signal}).then(r=>r.json()).then(d=>{if(Array.isArray(d))catalog(d)}).catch(()=>{});
    return ()=>controller.abort();
  },[intraday]);
  useEffect(()=>{
    if(!index||!intraday)return;
    const controller=new AbortController();
    fetch('/api/market/minutes?date='+s.tradeDate,{signal:controller.signal}).then(r=>r.json()).then(d=>{
      if(!controller.signal.aborted)update(d.day===s.tradeDate&&Array.isArray(d.series)?d.series:[]);
    }).catch(()=>{if(!controller.signal.aborted)update([])});
    return ()=>controller.abort();
  },[s.tradeDate,s.syncedAt,index,intraday]);
  useEffect(()=>{
    if(!intraday||history.length>=Math.max(1,days-1))return;
    const controller=new AbortController();
    const date=(history.at(-1)??s).previousDay;
    if(!date||date>=(history.at(-1)??s).tradeDate){warn('交易日历不足');return}
    warn('');
    fetch('/api/terminal/minutes?'+new URLSearchParams({symbol:s.symbol,date,mode}),{signal:controller.signal}).then(r=>r.json()).then(data=>{
      if(!validMinutes(data)||data.symbol!==s.symbol||data.tradeDate!==date||data.adjustment!=='NONE'||data.mode!==mode||
          data.origin!=='REAL_AUTHORIZED'||data.source!=='Tushare stk_mins')throw Error();
      if(!controller.signal.aborted)set([...history,data]);
    }).catch(()=>{if(!controller.signal.aborted)warn(date+' 不可用')});
    return ()=>controller.abort();
  },[s.previousDay,mode,s.symbol,days,history,attempt]);
  const group=useMemo(()=>{
    const sessions=[...history.slice(0,days-1).reverse(),s];
    const stats=sessions.flatMap(day=>sessionStats(day.bars,day.missing));
    const previous=history.slice(0,Math.max(1,days-1)).map(day=>new Map(sessionStats(day.bars,day.missing).map((v,i)=>[day.bars[i].date.slice(11),v.lots])));
    const gaps=sessions.flatMap(d=>d.missing.map(t=>d.bars.find(b=>b.date>d.tradeDate+' '+t)?.date).filter((v):v is string=>!!v));
    const bars=sessions.flatMap(day=>day.bars);
    return {sessions,bars,stats,previous,gaps:Array.from(new Set(gaps)),vwap:stats.map(v=>v.vwap)};
  },[s,history,days]);
  const benchmark=useMemo(()=>{
    if(!index||days>1)return;
    const levels=new Map(samples.map(v=>[v.minute,v.indices?.[index]]));
    const matches=s.bars.map(b=>levels.get(b.date.slice(11)));
    const start=matches.findIndex(p=>p!=null&&p>0);
    if(start<0)return;
    const first=s.bars[start],initial=matches[start]!;
    return {first,values:matches.map(v=>v&&v>0?first.close*v/initial:null),name:indices.find(v=>v.symbol===index)?.name??index};
  },[s,index,samples,indices,days]);
  const base=[live,bundle?.snapshot].find(q=>q?.eventTime.slice(0,10)===s.tradeDate)?.prevClose??
    (bundle?.timeframe==='day'?bundle.bars.find(b=>b.date===s.tradeDate)?.rawPreClose:undefined);
  const issues=[...(error?[error]:[]),...(s.missing.length?['缺 '+s.missing.length+' 分钟 · 仅展示完整分组，缺口后暂停累计']:[]),
    ...group.sessions.slice(0,-1).filter(d=>d.missing.length).map(d=>d.tradeDate+' 缺 '+d.missing.length+' 分钟')];
  return <>
    {issues.length>0&&<div className="tc-warning" role="alert">{error&&'STALE · 保留上次分钟行情 · '}{issues.join(' · ')}</div>}
    <div className="tr-minute tc-tools" title={'采集 '+localTime(s.syncedAt)+' · 响应 '+elapsed+' ms · 排除 '+s.excluded+' 行 · '+s.delivery}>
      {s.tradeDate} · {s.source==='Tushare rt_min'?'当日已闭合':'历史回看'}至 {s.bars.at(-1)?.date.slice(11)} · {s.source} · {s.coveredMinutes}/{s.expectedMinutes} 分钟
      {group.stats.some(v=>v.lots&&v.vwap==null)&&<span title="累计成交额与价格区间未通过核验，停止展示对应时段的均价">部分均价待核</span>}
      {s.partialMinutes>0&&<span>未闭合 {s.partialMinutes} 分钟</span>}
      {intraday&&<><button disabled={!history.length} aria-pressed={days===2} onClick={()=>compare(days===2?1:2)}>双日分时</button>
        <select aria-label="分时天数" value={days} onChange={e=>compare(+e.target.value)}>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n} 日</option>)}</select>
        {days>group.sessions.length&&<span>已载入 {group.sessions.length} 日 {warning?'':'· 读取中'}</span>}
        {days===1&&<><select aria-label="分时指数对照" value={index} onChange={e=>choose(e.target.value)}>
          <option value="">指数对照</option>{indices.map(v=><option key={v.symbol} value={v.symbol}>{v.name}</option>)}</select>
          {index&&(benchmark?'采样点 · '+benchmark.first.date.slice(11)+' 归一':'暂无同分钟指数样本')}</>}
        {days===1&&(base?'昨收 '+base.toFixed(2):'昨收待核')} {warning&&<button onClick={()=>again(v=>v+1)}>{warning} · 重试</button>}</>}
    </div>
    <PriceDesk {...props} scope={props.scope+' '+s.tradeDate+' '+group.sessions.length} key={group.sessions.length} benchmark={benchmark} bars={group.bars} intraday={intraday} base={days===1&&base&&base>0?base:undefined}
      issues={issues} gaps={group.gaps} blocked={!!issues.length||days!==group.sessions.length} vwap={group.vwap} readout={i=>{
        const lots=group.stats[i]?.lots,bar=group.bars[i];
        const values=bar?.date.startsWith(s.tradeDate)?group.previous.map(m=>m.get(bar.date.slice(11))):[];
        const prev=values.length&&values.every(v=>v!=null)?values.reduce<number>((a,b)=>a+b!,0)/values.length:null;
        const ref=benchmark?.values[i];
        return <>累计 {compact(lots,'手')}{intraday&&<>　{values.length>1?'前 '+values.length+' 日均':'前日'}同时刻 {compact(prev,'手')}　{prev&&lots!=null?(lots/prev).toFixed(2)+'×':'—'}
          {benchmark&&ref&&bar&&<>　{benchmark.name} {percent(100*(ref/benchmark.first.close-1))}　超额 {((bar.close-ref)*100/benchmark.first.close).toFixed(2)} 点</>}</>}</>;
      }}/>
  </>;
}
