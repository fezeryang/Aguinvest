import {relativePath,type Benchmarks,type BenchmarkKey} from '../../core/terminalResearch';
import {request} from './TerminalSides';
import {useState,useMemo,useRef,useEffect,type ReactNode} from 'react';
import {CalendarRange,ZoomIn,ZoomOut,History,RotateCcw,Maximize2,Minimize2,Trash2,Eye,EyeOff,Lock,Unlock,
  Type,MoveUpRight,Minus,Square,Layers,Ruler,ChartNoAxesGantt,MousePointer2,ChevronsUpDown} from 'lucide-react';
import type {DailyBar,MarketTerminalBundle,MarketSnapshot,TerminalWorkspacePreset,Timeframe,AdjustmentType} from '../../domain/types';
import {computeBollingerBands} from '../../core/marketTerminalMath';
import {emaSeries} from '../../core/stockPredictiveEngine';
import {studies,type Bar} from '../../core/terminalStudies';
import {selectBars,terminalSma,type TerminalRange} from '../../core/terminalChart';
import {projectEvents,Timeline,useTimeline} from './Timeline';
import {ChartSurface,type ChartAPI,type Overlay} from './ChartSurface';
import {ChartGrid,Replay,type Grid} from './ChartGrid';
import {useSaved,type Style,type ChartEvent,type Sketch,type LinkBus} from './chartPrefs';
import {Stages,StudyTools,type Stage} from './StudyTools';
import {compact,percent,tone} from './TerminalChart';
import {PathPanel} from './MarketReading';
import {readPricePath} from '../../core/marketReading';

const tools={'':MousePointer2,趋势线:MoveUpRight,水平线:Minus,通道:ChevronsUpDown,矩形:Square,斐波那契:ChartNoAxesGantt,测量:Ruler,文字:Type};
type Indicators=TerminalWorkspacePreset['indicators'];
export type DeskProps={
  symbol:string;tf:Timeframe;adj:AdjustmentType;dark:boolean;reverse?:boolean;
  grid:Grid;changeGrid:(g:Grid)=>void;style:Style;change:(s:Style)=>void;
  indicators:Indicators;setIndicators:(s:Indicators)=>void;bundle?:MarketTerminalBundle|null;
  onPrice?:(n:number)=>void;reopen?:(s:Stage)=>void;portfolio?:string;onDisclosure?:(id:string)=>void;onEvidence?:(id:string)=>void;deep?:(q:string)=>void;
  scope:string;live?:MarketSnapshot|null;blocked?:boolean;onHistory?:()=>void;
  range?:TerminalRange;onRange?:(r?:TerminalRange)=>void;onMinute?:(date:string)=>void;scene:string;
};
type Props=DeskProps&{bars:Bar[];mode?:string;intraday?:boolean;base?:number;gaps?:string[];issues?:string[];
  benchmark?:{name:string;values:(number|null)[]};vwap?:(number|null)[];readout?:(i:number)=>ReactNode;aggregate?:boolean};
export function PriceDesk(p:Props){
  const {bars,scope,mode,style,change,grid,symbol,tf,adj,dark,reverse,bundle,indicators,setIndicators,live,base,intraday}=p;
  const multi=!mode&&!p.aggregate&&grid.count>1;
  const [custom,setRange]=useState<TerminalRange>();
  const range=p.onRange?p.range:custom;
  const [visible,show]=useState<TerminalRange>();
  const [hover,focus]=useState(''),[tool,choose]=useState(''),[hint,message]=useState(''),[tab,open]=useState('');
  const [objects,save]=useSaved<Sketch[]>('sketch.'+scope+p.scene,[]);
  const [stages,store]=useSaved<Stage[]>('stages',[]);
  const [active,select]=useState(''),[replay,play]=useState(false),[full,expand]=useState(false);
  const [from,setFrom]=useState(''),[to,setTo]=useState('');
  const chart=useRef<ChartAPI>(null);
  const bus=useMemo<LinkBus>(()=>({listeners:new Set(),cursor:true,range:true}),[]);
  bus.cursor=grid.cursor;bus.range=grid.range;
  const first=bars[0],last=bars.at(-1)!;
  const [bench,setBench]=useState<Benchmarks>(),[basis,baseOn]=useState<BenchmarkKey>('index');
  const [threshold,limit]=useState(3),[failure,fail]=useState('');
  const end=range?.to??last.date;
  const study=tab==='相对强度';
  useEffect(()=>{
    if(!study)return;
    const controller=new AbortController();
    setBench(undefined);fail('');
    request<Benchmarks>('/api/terminal/benchmarks?'+new URLSearchParams({symbol,end}),{signal:controller.signal})
      .then(d=>{if(d.symbol===symbol&&!controller.signal.aborted)setBench(d)})
      .catch(()=>{if(!controller.signal.aborted)fail('基准档案不可用')});
    return ()=>controller.abort();
  },[symbol,end,study]);
  const relative=useMemo(()=>{
    if(!study||!bench)return;
    const from=range?.from??bars.at(-60)?.date??first.date;
    const rows=bars.filter(b=>b.date>=from&&b.date<=end);
    if(!rows.length||rows[0].date!==from||rows.at(-1)?.date!==end)return;
    const path=relativePath(rows,bench,basis);
    if(!path)return;
    const map=new Map(path.map(v=>[v.date,v.level]));
    return {path,values:bars.map(b=>map.get(b.date)??null)};
  },[study,bench,basis,bars,range?.from,end]);
  const names={index:'沪深300',industry:bench?.industry||'行业',theme:bench?.theme||'无对应主题'};
  const refName=names[basis];
  const preview=useMemo(()=>{
    if(!live||mode||tf!=='day'||live.symbol!==symbol||live.eventTime.slice(0,10)<=last.date||!live.lastPrice||
        !live.openPrice||!live.highPrice||!live.lowPrice||!live.volumeLots||
        !(adj==='NONE'||adj==='QFQ'&&live.prevClose&&Math.abs(last.close-live.prevClose)<.005))return;
    return {date:live.eventTime.slice(0,10),open:live.openPrice,high:live.highPrice,low:live.lowPrice,close:live.lastPrice,
      volumeLots:live.volumeLots,amountCny:live.turnoverCny??undefined};
  },[live,mode,tf,adj,last,symbol]);
  const curves=useMemo(()=>{
    const list:Overlay[]=[];
    if(intraday&&p.vwap)for(const day of new Set(bars.map(v=>v.date.slice(0,10)))){
      list.push({name:'均价 '+day,color:dark?'#f5bc50':'#c27c09',values:p.vwap.map((v,i)=>bars[i].date.startsWith(day)?v:null)});
    }
    if(intraday&&p.benchmark)list.push({...p.benchmark,color:'#a779df',samples:true});
    if(!intraday){
      for(const [i,period] of (style.periods??[5,20,60]).entries()){
        const points=terminalSma(bars as DailyBar[],period);
        list.push({name:'MA'+period,color:(dark?['#ffc763','#6ab1ff','#d69aff']:['#b57500','#1873c9','#914dcc'])[i],
          values:bars.map((_,i)=>points[i-period+1]?.value??null)});
      }
      const bands=computeBollingerBands(bars as DailyBar[],style.bands??20,style.deviation??2);
      for(const k of ['upper','middle','lower'] as const)list.push({name:'BOLL '+k,color:dark?'#9eb4c9':'#557792',values:bars.map((_,i)=>bands[i-(style.bands??20)+1]?.[k]??null)});
    }
    if(style.ema>0)list.push({name:'EMA'+style.ema,color:'#18a493',values:emaSeries(bars.map(q=>q.close),style.ema).map((v,i)=>i<style.ema-1?null:v)});
    if(relative)list.push({name:'对照 '+refName,color:'#16aba2',values:relative.values});
    return list;
  },[relative,refName,bars,p.vwap,p.benchmark,intraday,dark,style.ema,style.periods,style.bands,style.deviation]);
  const enabled=useMemo(()=>curves.filter((s,i)=>s.name.startsWith('BOLL')?indicators.boll:s.name.startsWith('MA')?indicators[(['ma5','ma20','ma60'] as const)[i]]:true),[curves,indicators]);
  const sub=useMemo(()=>studies(bars,style.study,style.n,style),[bars,style.study,style.n,style.fast,style.slow,style.signal]);
  const daily=tf==='day'&&!mode&&!p.aggregate;
  const timeline=useTimeline(symbol,p.portfolio,bundle,replay||daily&&(tab==='事件'||!['公告','突破','放量','隐藏'].includes(style.events)));
  const events=useMemo(()=>{
    const all:ChartEvent[]=daily?projectEvents(timeline.rows,bars):[];
    bars.forEach((v,i)=>{
      if(i<20)return;
      const prior=bars.slice(i-20,i);
      if(v.close>Math.max(...prior.map(b=>b.high)))all.push({date:v.date,kind:'突破',title:'收盘突破此前 20 根最高价'});
      const avg=prior.reduce((n,v)=>n+v.volumeLots,0)/20;
      if(avg>0&&v.volumeLots>=2*avg)all.push({date:v.date,kind:'放量',title:'成交量达到前 20 根均量的两倍'});
    });
    return all.filter(e=>style.events==='全部'||style.events===e.kind);
  },[bars,bundle,style.events,daily,symbol,timeline.rows]);
  useEffect(()=>{
    const cb=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!replay){choose('');message('');open('');expand(false)}};
    window.addEventListener('keydown',cb);return ()=>window.removeEventListener('keydown',cb);
  },[replay]);
  const selected=range&&selectBars(bars as DailyBar[],range);
  const date=hover||selected?.to||preview?.date||last.date;
  const i=bars.findIndex(q=>q.date===date);
  const cursor=preview&&date===preview.date?preview:bars[i]??last;
  const forming=cursor===preview;
  const toggle=(name:string)=>open(tab===name?'':name);
  const update=(v:Partial<Style>)=>change({...style,...v});
  function pick(r?:TerminalRange){
    if(p.onRange)p.onRange(r);else setRange(r);
    choose('');message('');
  }
  function commit(v:Sketch){
    save([...objects.filter(o=>o.id!==v.id),v]);select(v.id);choose('');
  }
  function locate(){
    const d=from.replace('T',' '),end=to.replace('T',' ');
    const j=bars.findIndex(b=>b.date===d);
    if(j<0||end&&(end<=d||!bars.some(b=>b.date===end)))return message('日期未覆盖或顺序错误，请检查周期及历史范围');
    if(end){pick({from:d,to:end});chart.current?.focus({from:d,to:end})}
    else{chart.current?.focus({from:bars[Math.max(0,j-24)].date,to:bars[Math.min(bars.length-1,j+24)].date});message('')}
    open('');
  }
  const values=(s:Overlay)=>s.values[i]?.toFixed(2)??'—';
  // A saved range can be outside a remembered viewport. Bring it into view once, without re-zooming on refresh.
  const located=useRef('');
  useEffect(()=>{
    if(!range){located.current='';return}
    const key=range.from+range.to;
    if(!selected||!visible||located.current===key)return;
    located.current=key;
    if(visible.from>range.from||visible.to<range.to)chart.current?.focus(range);
  },[selected,range,visible]);
  const statusText=events.filter(e=>e.date===date).map(e=>e.title).join(' · ');
  const common={symbol,tf,adj,dark,reverse,style};
  const segment=range?bars.filter(b=>b.date>=range.from&&b.date<=range.to):bars;
  const local=!!mode||p.aggregate;
  const current=objects.find(o=>o.id===active);
  return <div className="m02-desk" data-full={full}>
    <div className="tc-tools m02-actions">
      {!intraday&&<><select aria-label="图表类型" value={style.kind} onChange={e=>update({kind:e.target.value})}>{['K 线','折线','面积'].map(v=><option key={v}>{v}</option>)}</select>
        <select aria-label="价格坐标" value={style.axis} onChange={e=>update({axis:e.target.value})}>{['普通','百分比','对数'].map(v=><option key={v}>{v}</option>)}</select></>}
      <select aria-label="成交面板" value={style.flow} onChange={e=>update({flow:e.target.value})}>{['成交量','成交额','隐藏'].map(v=><option key={v}>{v}</option>)}</select>
      <button aria-pressed={tab==='指标'} onClick={()=>toggle('指标')}>指标</button>
      <button aria-pressed={tab==='事件'} onClick={()=>toggle('事件')}>事件</button>
      <button aria-pressed={tab==='阶段'} onClick={()=>toggle('阶段')}>阶段</button>
      {daily&&<button aria-pressed={study} onClick={()=>toggle('相对强度')}>相对强度</button>}
      <button disabled={p.aggregate} title={p.aggregate?'请在月线或日线回放':'不复权历史回放'} onClick={()=>play(true)}>回放</button>
      <span className="tc-spacer"/>
      {!local&&<><select aria-label="图表布局" value={grid.count} onChange={e=>p.changeGrid({...grid,count:+e.target.value})}>
        <option value="1">单图</option><option value="2">双图</option><option value="4">四图</option></select>
        {multi&&<button onClick={()=>toggle('联动')}>联动</button>}</>}
      <button aria-label={full?'退出全屏':'全屏图表'} onClick={()=>expand(!full)}>{full?<Minimize2 size={15}/>:<Maximize2 size={15}/>}</button>
    </div>
    {tab==='联动'&&multi&&<div className="tc-tools m02-settings">{(['linkSymbol','linkFrame','cursor','range'] as const).map((k,i)=>
      <button key={k} aria-pressed={grid[k]} onClick={()=>p.changeGrid({...grid,[k]:!grid[k]})}>{['同证券','同周期','十字光标','时间范围'][i]}</button>)}
      <small>副图仅收盘数据 · 光标按相同日期对齐</small></div>}
    {tab==='指标'&&<StudyTools {...{style,change,indicators}} set={setIndicators}/>}
    {tab==='阶段'&&<Stages reopen={p.reopen} deep={p.deep} play={p.aggregate?undefined:()=>play(true)} rows={bars} range={range} scope={scope} stages={stages} save={store} select={r=>{pick(r);chart.current?.focus(r)}} blocked={!!p.blocked}/>}
    {study&&<div className="m02-settings">
      <div className="tc-tools">{(Object.keys(names) as BenchmarkKey[]).map(k=><button key={k} disabled={k==='theme'&&!bench?.theme} aria-pressed={basis===k} onClick={()=>baseOn(k)}>{names[k]}</button>)}
        <span>单日分化 ≥</span><input type="number" min={0} step={0.5} aria-label="分化阈值" value={threshold} onChange={e=>limit(Math.max(0,+e.target.value))}/> 个百分点
      </div>
      <small>Tushare 归档 · {range?'选区':'最近 60 根'} · 与个股同起点，最多 250 个交易日。行业和主题按当前目录对当日有数据样本等权回看，含本股。{adj==='NONE'?'不复权除息可能影响比较。':''}</small>
      {!relative?<p>{failure||(!bench?'读取策略档案…':'日期、成分或基准覆盖不足，请缩短选区')}</p>:<>
        <p>{relative.path[0].date} 至 {end}　{refName} {percent(relative.path.at(-1)?.gain)}　个股超额 {relative.path.at(-1)?.spread.toFixed(2)} 个百分点　RS {relative.path.at(-1)?.rs.toFixed(2)}（起点 100）</p>
        <div className="tc-tools">分化日 {relative.path.filter(v=>v.delta!=null&&Math.abs(v.delta)>=threshold).map(v=><button key={v.date} onClick={()=>{
          const j=bars.findIndex(b=>b.date===v.date);
          chart.current?.focus({from:bars[Math.max(0,j-6)].date,to:bars[Math.min(bars.length-1,j+6)].date});
        }}>{v.date}　{v.delta!.toFixed(2)}</button>)}</div></>}
    </div>}
    {tab==='事件'&&<Timeline {...{events,bars,daily}} filter={style.events} change={events=>update({events})} info={timeline.info}
      disclosure={p.onDisclosure} evidence={p.onEvidence} select={(from,to)=>{pick({from,to});chart.current?.focus({from,to});open('')}}/>}
    {tab==='对象'&&<div className="m02-settings tc-tools">{!objects.length?'用左侧工具在图上绘制':objects.map(o=><div className="tc-tools" key={o.id}>
      <button aria-pressed={active===o.id} onClick={()=>select(o.id)}>{o.kind}　{o.label||o.a.date}</button>
      {p.onPrice&&o.kind==='水平线'&&<button title="仅支持不复权图表的原始价格" disabled={(!mode&&adj!=='NONE')||!(o.a.price>0)}
        onClick={()=>p.onPrice!(Number(o.a.price.toFixed(2)))}>设价格提醒</button>}
      <button onClick={()=>commit({...o,locked:!o.locked})}>{o.locked?<Lock size={14}/>:<Unlock size={14}/>}</button>
      <button onClick={()=>commit({...o,hidden:!o.hidden})}>{o.hidden?<EyeOff size={14}/>:<Eye size={14}/>}</button>
      <button disabled={o.locked} onClick={()=>commit({...o,label:prompt('标注',o.label)??o.label})}>编辑</button>
      <button disabled={o.locked} onClick={()=>save(objects.filter(s=>s.id!==o.id))}><Trash2 size={13}/></button></div>)}</div>}
    {tab==='定位'&&<div className="tc-tools m02-settings">
      <input aria-label="定位日期" type={mode?'datetime-local':'date'} value={from} onChange={e=>setFrom(e.target.value)}/>至
      <input aria-label="区间结束" type={mode?'datetime-local':'date'} value={to} onChange={e=>setTo(e.target.value)}/>
      <button onClick={locate}>{to?'选择区间':'定位'}</button>
      {p.onMinute&&<button disabled={!bars.some(v=>v.date===from)} onClick={()=>p.onMinute!(from)}>查看当日分时</button>}
    </div>}
    <div className="tc-horizontal tc-ohlc" data-testid="terminal-ohlc">
      <b>{cursor.date}{forming?' 盘中':''}</b>{(['open','high','low','close'] as const).map((k,j)=><span key={k}>{(forming?'开高低现':'开高低收')[j]} <b style={{color:tone(cursor.close-cursor.open)}}>{cursor[k].toFixed(2)}</b></span>)}
      <span>量 {compact(cursor.volumeLots,'手')}</span><span>额 {compact(cursor.amountCny,'元')}</span>
      {base&&<span style={{color:tone(cursor.close-base)}}>{percent(100*(cursor.close/base-1))}</span>}
    </div>
    <div className="tc-horizontal tc-indicators">
      {!intraday&&(['ma5','ma20','ma60','boll'] as const).map((k,j)=><button key={k} aria-pressed={indicators[k]} style={{color:indicators[k]?curves[j].color:undefined}}
        onClick={()=>setIndicators({...indicators,[k]:!indicators[k]})}>{j===3?'BOLL':curves[j].name}{j===3?'('+(style.bands??20)+','+(style.deviation??2)+')':indicators[k]?' '+values(curves[j]):''}</button>)}
      {!intraday&&indicators.boll&&<span className="tc-bands">{curves.slice(3,6).map(s=>values(s)).join(' / ')}</span>}
      {curves.filter(s=>s.name==='均价 '+date.slice(0,10)||s.name.startsWith('EMA')).map(s=><b key={s.name} style={{color:s.color}}>{s.name.split(' ')[0]} {values(s)}</b>)}
      {sub.map(s=><b key={s.name}>{s.name} {s.values[i]?.toFixed(3)??'—'}</b>)}
      {relative&&relative.values[i]!=null&&<b style={{color:'#16aba2'}}>{refName} · RS {(100*bars[i].close/relative.values[i]!).toFixed(2)}</b>}
      {p.readout?.(i)}
      {statusText&&<span title={statusText}>{statusText.slice(0,26)}</span>}
      {forming&&<span>未收盘 · 不参与计算</span>}
      {!mode&&tf==='day'&&!forming&&<span>{last.date} 收盘{live&&!preview&&live.eventTime.slice(0,10)>last.date?' · 盘中复权基准待核':''}</span>}
    </div>
    <div className="m02-plot">
      <div className="tc-tools m02-draw">{Object.entries(tools).map(([k,Icon])=>
        <button key={k} title={k||'光标'} aria-label={k||'光标'} aria-pressed={tool===k} onClick={()=>{choose(k===tool?'':k);message('');select('')}}><Icon size={16}/></button>)}
        <button title="绘图管理" aria-label="绘图管理" aria-pressed={tab==='对象'} onClick={()=>toggle('对象')}><Layers size={16}/></button>
        {current&&<button aria-label="删除选中绘图" disabled={current.locked} onClick={()=>save(objects.filter(o=>o.id!==active))}><Trash2 size={14}/></button>}
      </div>
      <ChartGrid {...common} grid={multi?grid:{...grid,count:1}} change={p.changeGrid} bus={bus}>
        <ChartSurface {...{bars,dark,reverse,base,intraday,preview,events,bus}} minute={!!mode} id="1" persist={'view.'+scope+p.scene}
          style={style} ref={chart} studies={sub} overlays={enabled} onVisible={show} onHover={focus} onHistory={p.onHistory}
          onMinute={d=>{if(d<=last.date)p.onMinute?.(d)}}
          drawing={{tool,active,select,objects,range,commit,onRange:pick,hint:message,gaps:p.gaps,
            stages:stages.filter(s=>s.scope===scope).map(s=>({from:s.from,to:s.to}))}}/>
      </ChartGrid>
    </div>
    <div className="tc-tools tc-ranges">
      <button disabled={bars.length<2} aria-pressed={tool==='区间'} onClick={()=>{choose(tool==='区间'?'':'区间');message('')}}><CalendarRange size={14}/>{tool==='区间'?'取消':'选区间'}</button>
      {[20,60,120,Infinity].map(n=><button key={n} disabled={bars.length<2||n!==Infinity&&bars.length<n} onClick={()=>{
        const r={from:bars.at(-n)?.date??first.date,to:last.date};pick(r);chart.current?.focus(r);
      }}>{n===Infinity?'全部':n+' 根'}</button>)}
      <button onClick={()=>toggle('定位')}>定位</button>
      {p.onHistory&&<button onClick={p.onHistory}><History size={13}/>更早历史</button>}
      <span className="tc-spacer"/>
      <button aria-label="放大图表" onClick={()=>chart.current?.zoom(.72)}><ZoomIn size={15}/></button>
      <button aria-label="缩小图表" onClick={()=>chart.current?.zoom(1.4)}><ZoomOut size={15}/></button>
      <button onClick={()=>{chart.current?.reset();choose('');message('')}}><RotateCcw size={13}/>恢复</button>
    </div>
    <div className="tc-tools tc-status" role="status">
      {hint||tool?<strong>{hint||tool+' · 在图上点击或拖动，Esc 取消'}</strong>:
        selected?<><strong>{selected.from} → {selected.to} · {selected.count} 根</strong>首尾收盘 {percent(selected.change)}</>:
        range?'所选区间未完整载入':<span>{visible?.from} → {visible?.to}　已载入 {bars.length} 根</span>}
      <span title={last.date}>Tushare · {style.flow}{style.flow==='成交额'&&bars.some(b=>b.amountCny==null)?'有缺失':''}</span>
      {range&&<button onClick={()=>pick()}>清除选区</button>}
      {visible&&visible.from<visible.to&&<button onClick={()=>pick(visible)}>选取可视区间</button>}
    </div>
    {local&&segment.length>1&&<PathPanel label={mode?(mode==='intraday'?'分时':mode+' 分钟'):scope.split(' ')[1].slice(7)+' 月合成'} issues={p.issues} r={readPricePath(segment,!p.issues?.length&&!p.aggregate)}/>}
    {replay&&<Replay {...common} bars={bars} minute={!!mode} minuteMode={mode} timeline={timeline.rows} close={()=>play(false)} start={range?.from} grid={multi?grid:{...grid,count:1}}/>}
  </div>;
}
