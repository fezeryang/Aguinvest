import {useEffect,useRef,useState} from 'react';
import {ArrowUpRight,ChevronRight,RefreshCw,ShieldCheck,CalendarClock,Radio,Radar,PanelsTopLeft,TriangleAlert} from 'lucide-react';
import type {MarketSectorStructureSnapshot as Snapshot,IntelligenceEvent,WatchlistInstrument} from '../domain/types';
import {getShanghaiParts} from '../core/calendar';
import {closeWarning} from '../core/marketClose';
import {byNumber,pct,sectorChange,tone,type Period,type Sector} from '../core/boardView';
import type {WorkspaceContext} from '../core/workspace';
import type {WithMarketStatus} from '../server/marketDailyTables';
import type {SystemStatusPayload} from './OverviewPanel';
import {useLiveMarket} from './useLiveMarket';
import {useMarketFeed} from './MarketFeedStatus';
import {ForwardWatch} from './ForwardWatch';
import {BoardIndices} from './BoardIndices';
import {HeatMap,Breadth,BoardDialog} from './BoardCharts';
import {BoardTables} from './BoardTables';
import {useArchive,type Observations,type Minutes} from './ObservationTools';
import {Pulse,Rotation,Liquidity,indexMove} from './MarketStructure';
import {History,Risk,Sentiment} from './MarketContext';
import './board.css';
import './observations.css';

const areas=[['','市场总览'],['liquidity','成交与资金'],['rotation','板块与轮动'],['sentiment','情绪与反馈'],['risk','风险与前瞻'],['history','历史与研究']];

export {pct};
export type Go=(next:Partial<WorkspaceContext>,replace?:boolean)=>void;
type BoardSnapshot=Snapshot & Partial<Pick<WithMarketStatus<Snapshot>,'dataStatus'|'dataIssues'>>;
type Props={ctx:WorkspaceContext;go:Go;snapshot?:BoardSnapshot;busy:boolean;error:string;refresh:()=>void;research:(v:string)=>void;
  status?:SystemStatusPayload;watch:WatchlistInstrument[];toggle:(symbol:string)=>void;events:IntelligenceEvent[]|null;openAI:()=>void};

export function MarketBoard({ctx,go,snapshot:s,busy,error,refresh,status,watch,toggle,events,openAI,research}:Props){
  const [view,change]=useState<0|Period>(0),[zoom,focus]=useState<'map'|'tables'>();
  const [drawer,open]=useState(false),[revision,check]=useState(0);
  const [hovered,hover]=useState<string>();
  const [selection,locate]=useState(0);
  const board=useRef<HTMLDivElement>(null);
  const {marketDate,view:area}=ctx;
  const historical=!!marketDate;
  const {packet,error:liveError,pending}=useLiveMarket(historical?'':'board',revision);
  const version=[revision,s?.snapshotId].join('/');
  const latest=useArchive<Observations>('observations',version);
  const archive=useArchive<Observations>(marketDate?'observations?date='+marketDate:'',version);
  const info=historical?archive.data:latest.data;
  const history=info?.history;
  const [syncing,sync]=useState(false),[issue,fail]=useState('');
  async function syncArchive(){
    sync(true);fail('');
    try{
      let result=await fetch('/api/strategy/history',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessions:5})});
      if(!result.ok)throw Error();
      for(let i=0;i<90;i++){
        if(!(await result.json()).busy){check(n=>n+1);return}
        await new Promise(resolve=>setTimeout(resolve,2000));
        result=await fetch('/api/strategy/history');
      }
      throw Error();
    }catch{fail('补取未完成，请在机会策略核对共享历史库。')}finally{sync(false)}
  }
  useEffect(()=>{focus(undefined);open(false);hover(undefined)},[area,marketDate]);
  const {status:feed,recheck}=useMarketFeed();
  const checked=useRef<typeof packet>(undefined);
  useEffect(()=>{
    // A recovered board can precede the shell's next 5 s status poll. Reconcile
    // once per fresh packet, using only the workstation's read-only status API.
    if(!feed||!packet?.board||liveError||!packet.session.active||checked.current===packet)return;
    checked.current=packet;
    if(!feed.valid||!feed.latest||packet.board.last>feed.latest)recheck?.();
  },[packet,feed,liveError,recheck]);
  const today=packet?.session.day??getShanghaiParts(new Date()).dateStr;
  const dated=s&&/^\d{4}-\d\d-\d\d$/.test(s.tradeDate)&&s.tradeDate<=today&&Number.isFinite(Date.parse(s.tradeDate))&&new Date(s.tradeDate).toISOString().startsWith(s.tradeDate);
  const full=s&&dated&&s.dataStatus!=='UNAVAILABLE'&&s.dataScope==='FULL_MARKET_TUSHARE'&&s.marketBreadth.universeCount>0;
  const live=!historical&&view===0&&packet?.session.active?packet.board:undefined;
  const data=historical?history?.board:live??(full?s:undefined);
  const day=marketDate??(live?today:dated?s.tradeDate:'');
  const period=historical?1:view||1;
  const minuteRead=useArchive<Minutes>(day?'minutes?date='+day:'',String(revision),live?30000:0);
  const minutes=minuteRead.data;
  const now=live?packet?.observation:info?.day===day?info.series.at(-1):undefined;
  const scope=info&&{info,minutes,now,live:!!live,go};
  const asOf=live?day+' 盘中'+(liveError?' · STALE':''):day+' 收盘';
  const list:Sector[]=data?.allSectors??[];
  const selected=ctx.sector?list.find(v=>v.industry===ctx.sector):[...list].sort(byNumber(v=>sectorChange(v,period),true))[0];
  const d=s?.dualFeedback,pf=status?.primaryPortfolio,known=status?.overviewMetrics.ledgerEntryCount&&pf?.id===ctx.portfolio;
  const stale=!!error||s?.dataStatus==='STALE',incomplete=s?.dataStatus==='INCOMPLETE';
  const warning=stale?'已过期 · STALE':incomplete?'覆盖不全 · INCOMPLETE':s?.dataStatus==='EOD'?'EOD':'覆盖待核验';
  const label=live?(liveError?'STALE · 上次行情':packet?.session.phase==='午间休市'?'午间休市':packet?.session.phase==='盘后已收盘'?'收盘核对':'盘中行情')
    :full?(day<today?'历史收盘':'日线快照'):busy?'正在读取':'全市场行情不可用';
  const closeIssue=historical?'':error||closeWarning(s);
  const indexLive=!historical&&view===0&&packet?.session.active;
  const indices=historical?history?.indices??[]:indexLive&&live?packet.quotes:full?s.indices:[];
  const summary=info?.reports.find(r=>r.finding);
  const noArchive=historical?archive.error:latest.error;
  const strip=indexLive&&!live&&!area&&packet.quotes.length?packet.quotes:indices;
  const separate=strip!==indices;
  const available=strip.filter(v=>v.origin!=='UNAVAILABLE'&&v.origin!=='SIMULATED'&&(v.lastPrice??0)>0&&(!('tradeDate' in v)||v.tradeDate===day)).length;
  const toggleZoom=(mode:'map'|'tables')=>{
    hover(undefined);
    focus(zoom===mode?undefined:mode);
    board.current?.parentElement?.scrollTo(0,0);
  };
  useEffect(()=>{
    if(!zoom)return;
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('.mb-dialog[open]'))focus(undefined)};
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[zoom]);
  function pick(name:string){
    locate(n=>n+1);
    hover(undefined);
    go({sector:name});
    if(zoom==='map')focus(undefined);
    requestAnimationFrame(()=>{
      const tables=board.current?.querySelector('.mb-bottom');
      if(tables&&tables.getBoundingClientRect().top>window.innerHeight-205)tables.scrollIntoView({block:'start'});
    });
  }
  return <div className="mb" ref={board} data-zoom={data&&!area?zoom:undefined} data-area={area||'overview'}>
    <nav className="mc-nav" aria-label="市场指挥台工作区">
      {areas.map(([id,name],i)=><button key={id} aria-current={area===id?'page':undefined} onClick={()=>go({view:id})}>
        <small>0{i+1}</small>{name}</button>)}
      <div className="mb-push"/>
      <select aria-label="市场交易日" value={marketDate??''} onChange={e=>{change(0);go({marketDate:e.target.value||undefined})}}>
        <option value="">最新市场</option>
        {marketDate&&!latest.data?.days.includes(marketDate)&&<option value={marketDate}>{marketDate}</option>}
        {latest.data?.days.map(date=><option key={date} value={date}>{date} 收盘</option>)}
      </select>
      {historical&&<button className="mb-link" onClick={()=>{change(0);go({marketDate:undefined})}}>回到最新</button>}
    </nav>
    <div className="mb-bar"><h1>市场指挥台</h1>
      {historical?<span className="mb-date">历史截面 <time>{day}</time> · {history?'收盘':'核验中'}</span>:<>
      <span className="mb-date" data-warning={live?!!liveError:stale||incomplete||(!full&&!busy)}>{label} {live?
        <time dateTime={live.last} title="本批报价源时间范围，上海时间">{today} {live.first.slice(11,19)}–{live.last.slice(11,19)}</time>:dated&&<time dateTime={s.tradeDate}>{s.tradeDate}</time>}</span>
      {full&&!live&&<button className="mb-quality" data-warning={stale||incomplete||!s.dataStatus} onClick={()=>go({space:'settings'})} title="查看数据来源与覆盖情况">
        {warning}{!!s.dataIssues?.length&&' · '+s.dataIssues.length+' 项'}<ChevronRight size={12}/></button>}
      </>}
      <div className="mb-push"/>
      <small className="mb-sources" title={historical?'归档行情 · 当前行业分类':live?'自动更新 · '+packet?.session.phase:'同步于 '+(s?.syncedAt?new Date(s.syncedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):'—')}>
        Tushare · {live&&liveError?'上次覆盖 ':''}{data?data.marketBreadth.universeCount.toLocaleString('zh-CN')+' 只':'暂无数据'} · {live||separate?'盘中':'收盘'}指数 {available}/8</small>
      {!historical&&(!area||packet?.session.active)&&<div className="mb-tabs mb-period" role="group" aria-label="行情周期">
        {packet?.session.active&&<button aria-pressed={!view} onClick={()=>change(0)}>盘中</button>}
        {(area?[1] as const:[1,3,5] as const).map(n=><button key={n} disabled={!full} aria-pressed={(area&&view?1:view)===n||(!view&&!packet?.session.active&&n===1)}
          title={n+'日收盘行业等权涨跌幅'} onClick={()=>change(n)}>{n===1?'单日收盘':n+'日收盘'}</button>)}
      </div>}
      {!historical&&<button className="mb-action" onClick={()=>open(true)}><PanelsTopLeft size={15}/>催化与风险</button>}
      <button className="mb-action" disabled={!historical&&(busy||pending)} onClick={()=>{check(n=>n+1);if(!indexLive&&!historical)refresh()}}>
        <RefreshCw size={14} className={!historical&&(busy||pending)?'animate-spin':''}/>{historical?'重读档案':busy||pending?'读取中':indexLive?'刷新报价':'同步行情'}</button>
    </div>
    {indexLive&&(liveError||packet.indexError)&&<div role="alert" className="mb-warn">
      <TriangleAlert size={14}/>盘中{liveError?'行情':'指数'} · {liveError?(live?'STALE':'UNAVAILABLE'):packet.quotes.length?'PARTIAL':'UNAVAILABLE'} · {[liveError,packet.indexError].filter(Boolean).join('，')}
      {!live&&full&&<b>{separate?'指数栏为当日盘中，其他统计为':'当前统计为'} {s.tradeDate} 收盘</b>}
    </div>}
    {closeIssue&&<div role="alert" className="mb-warn">收盘截面 · {closeIssue} <button onClick={()=>go({space:'settings'})}>查看数据源 <ChevronRight size={13}/></button></div>}
    {(noArchive||minuteRead.error)&&<div role="alert" className="mb-warn">{noArchive?'交易日截面或共享档案不可用':'分钟档案读取失败'} · UNAVAILABLE <button onClick={()=>check(n=>n+1)}>重试</button></div>}
    {info&&!info.complete&&<div className="mb-warn">{info.day} 涨跌停价档案缺失，连板统计不可用。{issue}
      {!historical&&<button disabled={syncing} onClick={syncArchive}>{syncing?'正在核对…':'补取共享近 5 日档案'}</button>}</div>}
    {info?.gap&&<div className="mb-warn">{info.gap} 缺少日线，连续统计已从下一有效交易日重新开始。</div>}
    {area?scope?<div className="mc-body" key={area+day}>
      {area==='liquidity'?<Liquidity {...scope}/>:area==='rotation'?<Rotation {...scope} sector={ctx.sector} indices={indices}/>:
        area==='sentiment'?<Sentiment {...scope}/>:area==='risk'?<Risk {...scope} portfolio={ctx.portfolio} events={events} historical={historical} drawer={()=>open(true)} index={indexMove(indices,'000300.SH')}/>:
        <History {...scope} current={latest.data?.series.at(-1)} research={research} historical={historical}/>}
    </div>:!noArchive&&<p role="status">正在核对共享市场档案…</p>:<>
    <BoardIndices key={live||separate?'live':day} indices={strip} day={separate?today:day} minutes={minutes}/>
    {scope&&data&&<Pulse {...scope} indices={indices}/>}
    {data?<><div className="mb-top">
      <HeatMap sectors={list} selected={selected?.industry} {...{period,hovered,hover,pick}} zoom={zoom==='map'} expand={()=>toggleZoom('map')}/>
      <Breadth data={data} stats={now} {...{asOf,go,pick}}/>
    </div>
    <BoardTables sectors={list} watch={new Set(watch.map(w=>w.symbol))} live={!!live} zoom={zoom==='tables'} expand={()=>toggleZoom('tables')}
      {...{period,selected,selection,pick,hovered,hover,toggle,go,asOf}}/>
    <footer className="mb-foot"><span>{historical?'历史行情 · 当前行业映射':'行业等权 · 至少 3 只成分股'}{period>1?' · 宽度、成交额及领涨领跌均为单日':''}</span>
      <button onClick={()=>go({space:'strategy',view:'ai-diagnosis',task:summary?.id??''})} title={summary?.finding?.judgment}>主线 {summary?.date} · {summary?.finding?.judgment??'暂无归档'}</button>
      <button onClick={()=>go({view:'risk'})}>前瞻 · {info?.policies[0]?.title??'查看风险与事件'}</button></footer></>:
      <section className="mb-box mb-empty" role="status"><h2>{busy||historical&&!noArchive?'正在读取行情与行业快照…':'暂无可核实的全市场截面 · UNAVAILABLE'}</h2>
        <button onClick={()=>go({space:'settings'})}>检查数据源</button>
        <button onClick={()=>go({space:'terminal'})}>查看个股行情 <ArrowUpRight size={13}/></button></section>}
    </>}
    {!historical&&drawer&&<BoardDialog side title="催化与风险" close={()=>open(false)}>
      <ForwardWatch key={ctx.portfolio} portfolio={ctx.portfolio} watch={watch.map(x=>x.symbol)} go={go}>
          <div className="mb-focus-body"><h3><Radio size={14}/> 收盘研究 · {s?.tradeDate?.slice(5)??'暂无'} · 前日样本平均涨跌</h3>
          <div className="mb-pulse">{[['涨幅前 20',d?.prevTop20NextDayAvgPct],['涨停股',d?.prevLimitUpNextDayAvgPct],['跌幅前 20',d?.prevBottom20NextDayAvgPct]].map(([label,n])=><div key={label}>{label}<b style={{color:tone(n as number)}}>{pct(n as number)}</b></div>)}</div>
          <button onClick={()=>{open(false);openAI()}}>研究 {ctx.symbol} <ArrowUpRight size={13}/></button>
          <button onClick={()=>go({space:'strategy'})}><Radar size={15}/> 查看跨日样本与主线研究<ChevronRight size={13}/></button>
          <button onClick={()=>go({space:'ledger'})}><ShieldCheck size={15}/>{known?'组合持仓 '+pf?.positionsCount+' 只 · 检查风险':!status || pf?.id!==ctx.portfolio?'核对组合与持仓':'组合尚无可核对流水'}<ChevronRight size={13}/></button>
          <button onClick={()=>go({space:'intel',view:'events'})}><CalendarClock size={15}/>{events===null?'事件源暂不可用':events.length?'近期事件 · '+events.length+' 条':'暂无事件 · 查阅公司公告'}<ChevronRight size={13}/></button>
          {events?.slice(0,2).map(e=><button key={e.eventId} onClick={()=>go({space:'intel',symbol:e.symbol,view:'events',sector:''})}>{e.title}</button>)}
          <button onClick={()=>go({space:'review'})}>追踪预测与失效条件 <ChevronRight size={13}/></button></div>
        </ForwardWatch>
    </BoardDialog>}
  </div>
}
