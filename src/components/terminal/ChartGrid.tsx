import {useState,useEffect,useMemo,useRef,useLayoutEffect,type ReactNode} from 'react';
import type {DailyBar,Timeframe,AdjustmentType,MarketTerminalBundle} from '../../domain/types';
import {tryNormalizeAShareSymbol} from '../../core/ashareRules';
import {validateBars} from '../../core/terminalChart';
import {studies,studyNames,type Study,type Bar} from '../../core/terminalStudies';
import {knownAt,type TimelineItem} from '../../core/terminalResearch';
import {validMinutes} from './minuteValidation';
import {shanghaiDay} from '../../core/dockResearch';
import {ChartSurface} from './ChartSurface';
import {useSaved,type LinkBus,type Style} from './chartPrefs';

const frames={day:'日线',week:'周线',month:'月线'};
export type Slot={symbol:string;tf:Timeframe;study:Study};
export const gridDefault={count:1,linkSymbol:true,linkFrame:false,cursor:true,range:true,
  slots:(['week','month','day'] as const).map(tf=>({symbol:'',tf,study:'关闭'} as Slot))};
export type Grid=typeof gridDefault;
type Common={symbol:string;tf:Timeframe;adj:AdjustmentType;dark:boolean;reverse?:boolean;style:Style};
export async function history(symbol:string,timeframe:Timeframe,adjustment:AdjustmentType,signal:AbortSignal,limit=120):Promise<DailyBar[]>{
  const res=await fetch('/api/terminal/history?'+new URLSearchParams({symbol,timeframe,adjustment,limit:String(limit)}),{signal});
  const data=await res.json();
  if(!res.ok||data.symbol!==symbol||data.timeframe!==timeframe||data.adjustment!==adjustment||!data.bars?.length)throw Error('历史行情或复权不可用');
  return validateBars(data);
}
function Pane({symbol,tf,adj,dark,reverse,style,bus,slot,change,grid,id}:Common&{
  bus:LinkBus;slot:Slot;change:(slot:Slot)=>void;grid:Grid;id:string;
}){
  const [nonce,retry]=useState(0);
  const [bars,set]=useState<DailyBar[]>([]),[error,fail]=useState(''),[date,hover]=useState('');
  useEffect(()=>{
    const abort=new AbortController();fail('');
    history(symbol,tf,adj,abort.signal).then(b=>{if(!abort.signal.aborted)set(b)}).catch(()=>{if(!abort.signal.aborted)fail('不可用 · 请核对数据源')});
    return ()=>abort.abort();
  },[symbol,tf,adj,nonce]);
  const lines=useMemo(()=>studies(bars,slot.study,style.n),[bars,slot.study,style.n]);
  const b=date?bars.find(b=>b.date===date):bars.at(-1);
  return <div className="m02-pane">
    <div className="tc-tools m02-subhead">
      {grid.linkSymbol?<b>{symbol}</b>:<form onSubmit={e=>{
        e.preventDefault();
        const next=tryNormalizeAShareSymbol(String(new FormData(e.currentTarget).get('code')));
        if(next)change({...slot,symbol:next});else fail('证券代码无效');
      }}><input name="code" defaultValue={symbol} aria-label={'证券 '+id} size={10} title="输入代码后回车"/></form>}
      <select aria-label={'周期 '+id} value={tf} disabled={grid.linkFrame} onChange={e=>change({...slot,tf:e.target.value as Timeframe})}>
        {Object.entries(frames).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
      <select aria-label={'副图 '+id} value={slot.study} onChange={e=>change({...slot,study:e.target.value as Study})}>
        {studyNames.map(v=><option key={v}>{v}</option>)}</select>
      <span>{b?.date}　{b?.close}</span>
    </div>
    {bars.length?<ChartSurface {...{id,dark,reverse,bars,bus,style}} persist={'pane.'+id+symbol+tf+adj} onHover={hover} studies={lines}/>:
      <p className="tc-empty">{error||'读取 Tushare 历史…'}{error&&<button onClick={()=>retry(v=>v+1)}> · 重试</button>}</p>}
  </div>;
}
export function ChartGrid({grid,change,bus,children,...props}:Common&{grid:Grid;change:(g:Grid)=>void;bus:LinkBus;children:ReactNode}){
  return <div className="m02-grid" data-count={grid.count}>
    <div className="m02-pane">{children}</div>
    {grid.slots.slice(0,grid.count-1).map((slot,i)=>{
      const symbol=grid.linkSymbol?props.symbol:slot.symbol||props.symbol,tf=grid.linkFrame?props.tf:slot.tf;
      return <Pane key={i+symbol+tf+props.adj} {...props} {...{slot,symbol,tf,bus,grid}} id={String(i+2)}
        change={next=>change({...grid,slots:grid.slots.map((s,j)=>i===j?next:s)})}/>;
    })}
  </div>;
}

function MinutePair({symbol,mode,day,date,dark,reverse,style}:{symbol:string;mode:string;day:string;date:string;dark:boolean;reverse?:boolean;style:Style}){
  const [data,set]=useState<Bar[]>(),[error,fail]=useState(''),[retry,again]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    fail('');
    fetch('/api/terminal/minutes?'+new URLSearchParams({symbol,mode,date:day}),{signal:controller.signal}).then(async res=>{
      const d=await res.json();
      if(!res.ok||d.symbol!==symbol||d.mode!==mode||d.tradeDate!==day||d.origin!=='REAL_AUTHORIZED'||d.adjustment!=='NONE'||
        !['Tushare stk_mins','Tushare rt_min'].includes(d.source)||!validMinutes(d))throw Error();
      if(!controller.signal.aborted)set(d.bars);
    }).catch(()=>{if(!controller.signal.aborted)fail('分钟对照不可用')});
    return ()=>controller.abort();
  },[symbol,day,mode,retry]);
  const prefix=data?.filter(b=>b.date<=date),last=prefix?.at(-1);
  return <div className="m02-pane"><b>{symbol} · 当日同步　{last?.date}　{last?.close} {last&&last.date!==date?'缺当前帧，保留此前记录':''}</b>
    {last?<ChartSurface id="minute-pair" bars={prefix!} {...{style,dark,reverse}} minute intraday={mode==='intraday'}/>:
      <p>{error||(!data?'核验分钟行情…':'该时点暂无记录')}{error&&<button onClick={()=>again(retry+1)}> · 重试</button>}</p>}</div>;
}

export function Replay({symbol,tf,dark,reverse,style,bars,minute,minuteMode,timeline,close,start,grid}:Common&{
  bars:Bar[];minute:boolean;minuteMode?:string;timeline:TimelineItem[];close:()=>void;start?:string;grid:Grid;
}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [rows,set]=useState<{symbol:string;tf:Timeframe;bars:Bar[]}[]>([]);
  const [error,fail]=useState(''),[idx,seek]=useState(0),[play,run]=useState(false),[speed,rate]=useState(1);
  const [notes,save]=useSaved<{symbol:string;at:string;tf:string;price:number;text:string;created:string}[]>('judgements',[]);
  const [text,write]=useState('');
  const [pair,compare]=useState(''),[invalid,flag]=useState(false);
  useLayoutEffect(()=>{const el=dialog.current!;el.showModal();return ()=>el.close()},[]);
  useEffect(()=>{
    const controller=new AbortController();
    const slots=minute?[]:grid.slots.slice(0,grid.count-1).map(s=>({
      symbol:grid.linkSymbol?symbol:s.symbol||symbol,tf:grid.linkFrame?tf:s.tf}));
    Promise.all([{symbol,tf},...slots].map(async s=>({...s,bars:minute?bars:await history(s.symbol,s.tf,'NONE',controller.signal,
      s.tf==='day'&&bars.length>480?1200:bars.length>120?480:120)}))).then(data=>{
      if(controller.signal.aborted)return;
      const list=data[0].bars;
      const index=list.findIndex(b=>b.date===start);
      if(start&&index<0)fail('选区起点未覆盖，已定位至可用历史');
      seek(index>=0?index:Math.max(0,Math.floor(list.length*.35)-1));set(data);
    }).catch(()=>{if(!controller.signal.aborted)fail('无法取得不复权历史，已停止回放')});
    return ()=>controller.abort();
  },[]);
  const series=rows[0]?.bars??[],current=series[idx],date=current?.date;
  useEffect(()=>{
    if(!play)return;
    if(idx>=series.length-1){run(false);return}
    const timer=setTimeout(()=>seek(idx+1),1000/speed);
    return ()=>clearTimeout(timer);
  },[play,speed,idx,series]);
  const step=(i:number)=>{run(false);seek(i);write('')};
  const available=Date.parse((minute?date?.replace(' ','T')+':00':date+'T15:00:00')+'+08:00');
  const visible=timeline.filter(v=>knownAt(v,available)).sort((a,b)=>Date.parse(b.available)-Date.parse(a.available));
  const period=minute?'m-'+minuteMode:tf;
  return <dialog className="m02-replay" ref={dialog} onCancel={close} aria-label="历史回放">
    <div className="tc-tools"><b>{symbol}　历史回放</b><span>不复权 · 按行情时点截取 · 未还原历史数据修订</span><span className="tc-spacer"/>
      {minute&&<form className="tc-tools" onSubmit={e=>{
        e.preventDefault();run(false);const id=tryNormalizeAShareSymbol(String(new FormData(e.currentTarget).get('code')));
        if(!id||id===symbol)return flag(true);
        flag(false);compare(id);
      }}>
        <input name="code" size={11} placeholder="对照股票代码" aria-label="分钟回放对照代码"/>
        <button>同步回放</button>{pair&&<button type="button" onClick={()=>{compare('');flag(false)}}>移除对照</button>}{invalid&&<small>请填写另一只股票</small>}
      </form>}
      <button onClick={close}>退出回放</button></div>
    {!current?<p className="tc-empty">{error||'核验不复权序列…'}</p>:<>
      {error&&<p role="alert">{error}</p>}
      <div className="tc-tools m02-clock"><b>{date}　{current.close.toFixed(2)}</b>
        <button disabled={!idx} onClick={()=>step(idx-1)}>后退</button>
        <button disabled={idx===series.length-1} onClick={()=>run(!play)}>{play?'暂停':'播放'}</button>
        <button disabled={idx===series.length-1} onClick={()=>step(idx+1)}>前进</button>
        <select aria-label="回放速度" value={speed} onChange={e=>rate(+e.target.value)}>{[.5,1,2,4,8].map(n=><option key={n} value={n}>{n}×</option>)}</select>
        <input aria-label="回放时点" type="range" min={0} max={series.length-1} value={idx} onChange={e=>step(+e.target.value)}/>
        <input aria-label="跳至时点" type={minute?'datetime-local':'date'} value={date.replace(' ','T')} onChange={e=>{
          const i=series.filter(b=>b.date<=e.target.value.replace('T',' ')).length-1;if(i>=0)step(i);
        }}/>
      </div>
      <div className="m02-grid" data-count={rows.length+Number(!!pair)}>{rows.map((row,i)=>{
        const prefix=row.bars.filter(b=>b.date<=date&&(!pair||b.date.slice(0,10)===date.slice(0,10)));
        const lines=studies(prefix,i?grid.slots[i-1].study:style.study,style.n,i?{}:style);
        return <div className="m02-pane" key={i}><b>{row.symbol} · {minute?'分钟':frames[row.tf]}　{prefix.at(-1)?.date}　{prefix.at(-1)?.close}　{lines.map(v=>v.name+' '+(v.values.at(-1)?.toFixed(2)??'—')).join('　')}</b>
          {prefix.length?<ChartSurface id={'replay'+i} bars={prefix} intraday={minuteMode==='intraday'} studies={lines} {...{style,dark,reverse,minute}}/>:<div>该时点无可用记录</div>}</div>;
      })}{pair&&minuteMode&&<MinutePair key={pair+date.slice(0,10)} symbol={pair} mode={minuteMode} day={date.slice(0,10)} {...{date,dark,reverse,style}}/>}</div>
      <div className="m02-log">{visible.map((a,i)=><p key={i}>{a.dayOnly?a.published:shanghaiDay(a.published)} · {a.kind} · {a.title}</p>)}
        {notes.filter(n=>n.symbol===symbol&&(n.tf===period||minute&&n.tf==='分钟')&&n.at<=date).map(n=><p key={n.created}>{n.at} · 回放笔记　{n.text}
         　截至当前帧 {((current.close/n.price-1)*100).toFixed(2)}%</p>)}</div>
      <form className="tc-tools" onSubmit={e=>{e.preventDefault();if(!text.trim())return;
        save([{symbol,at:date,tf:period,price:current.close,text,created:new Date().toISOString()},...notes]);write('')}}>
        <input value={text} maxLength={300} placeholder="记录该时点的判断，前进后核对变化" onFocus={()=>run(false)} onChange={e=>write(e.target.value)}/><button>保存判断</button></form>
    </>}
  </dialog>;
}
