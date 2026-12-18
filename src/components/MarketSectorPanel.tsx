import React,{useEffect,useState} from 'react';
import {useAfterClose} from './MarketFeedStatus';
import {closeWarning} from '../core/marketClose';
import {LeaderDesk} from './market-structure/LeaderDesk';
import {CrossDesk} from './market-structure/CrossDesk';
import {PullbackDesk} from './market-structure/PullbackDesk';
import {StrategyLab} from './market-structure/StrategyLab';
import {ChartSpline} from 'lucide-react';
import {ThemeLab} from './market-structure/ThemeLab';
import {baskets} from '../core/strategyThemes';
import {ChartNoAxesCombined,Network,Layers,ArrowDownUp,Sparkles,RefreshCw} from 'lucide-react';
import type {MarketSectorAiAnalysisRecord as Analysis, MarketSectorStructureSnapshot as Snapshot, ForecastPipelineStep} from '../domain/types';
import {strategyModel,topics} from '../core/strategyResearch';
import {Benchmarks,Fold,Heat,money,time,type StockActions} from './market-structure/StrategyCharts';
import {Section} from './market-structure/ResearchFinding';
import {Report} from './market-structure/StrategyReport';
import './market-structure/strategy.css';
import type {Opportunity} from '../core/opportunity';
import {Leaders,FeedbackStudy} from './market-structure/OpportunityLeaders';
import {Directory,Movers} from './market-structure/OpportunityMap';
import {Segments} from './market-structure/OpportunityPlot';
import './market-structure/opportunity.css';

const tabs=[
  ['overview','主线与龙头',ChartNoAxesCombined],
  ['themes','题材与催化',Network],
  ['sector-detail','板块与个股',Layers],
  ['market-movers','全市场领涨领跌榜',ArrowDownUp],
  ['ai-diagnosis','AI 深度诊断',Sparkles],
  ['backtest','独立回测',ChartSpline],
] as const;
export type MarketSectorSubTab=typeof tabs[number][0];
type Board=Snapshot & {dataStatus?:string;dataIssues?:string[]};
type Props={
  requestedReport?:string;
  requestedSubTab:MarketSectorSubTab;
  requestedSector?:string;
  deepseekConfigured:boolean;
  navigate:(view:MarketSectorSubTab,sector:string)=>void;
  actions:StockActions;
};
const defaultQuestion='哪些行业具备主线证据？比较价格、成交容量和连板梯队，检验龙头是否带动同行，复核追涨与抄底样本、双榜异动及其相反解释。';
const ratingQuestion='重点检验领涨与领跌榜。比较行业集中度、个股多日延续与放量分化，结合板块宽度、风险警示与公开消息，辨别个股异动与行业共振。';
function parseSseChunks(
  buffer: string,
  onEvent: (eventName: string, dataJson: string) => void,
): string {
  const parts = buffer.split('\n\n');
  const remainder = parts.pop() ?? '';
  for (const chunk of parts) {
    const lines = chunk.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length > 0) {
      onEvent(eventName, dataLines.join('\n'));
    }
  }
  return remainder;
}


export function MarketSectorPanel({requestedSubTab:tab,requestedSector:industry='',requestedReport,navigate,deepseekConfigured,actions}:Props){
  const [snapshot,setSnapshot]=useState<Board>(),[analyses,setAnalyses]=useState<Analysis[]>([]);
  const [id,select]=useState(''),[syncing,setSyncing]=useState(false),[error,setError]=useState('');
  const [aiRunning,setAiRunning]=useState(false),[aiError,setAiError]=useState(''),[liveSteps,setLiveSteps]=useState<ForecastPipelineStep[]>([]);
  const [liveElapsedMs,setLiveElapsedMs]=useState(0),[liveDetail,setLiveDetail]=useState('');
  const [question,setQuestion]=useState(defaultQuestion),[focusSectorName,focus]=useState<string|null>(null);
  const [blockedSignals,setBlockedSignals]=useState<string[]>([]);
  const [theme,setTheme]=useState('');
  const [latest,setLatest]=useState(true);
  const [compose,setCompose]=useState(false);
  const [reviewSymbol,prefer]=useState('');
  const [data,receive]=useState<Opportunity>(),[issue,warn]=useState('');
  const [overview,view]=useState('收盘对照'),[themeView,display]=useState('来源概念与事件'),[moveView,show]=useState('领涨领跌与量价');
  const [sectorSearch,searchSector]=useState('');
  const snapId=snapshot?.snapshotId;
  const needDetail=tab==='ai-diagnosis'||tab==='overview'||tab==='sector-detail'||tab==='market-movers';
  useEffect(()=>{
    if(!snapId||!needDetail||data?.snapshotId===snapId)return;
    const c=new AbortController();
    warn('');
    fetch('/api/market-structure/opportunity?snapshotId='+encodeURIComponent(snapId),{signal:c.signal})
      .then(async r=>{
        const d=await r.json();
        if(!r.ok||d.snapshotId!==snapId)throw Error(d.error||'批次已变化，请重新同步');
        if(!c.signal.aborted)receive(d);
      }).catch(e=>{if(!c.signal.aborted)warn(e.message)});
    return ()=>c.abort();
  },[snapId,needDetail,data?.snapshotId]);
  const themes=tab==='themes';
  const detail=tab==='sector-detail', movers=tab==='market-movers', ai=tab==='ai-diagnosis';
  const load=async(sync=false)=>{
    setError('');setSyncing(true);
    try {
      const r=await fetch('/api/market-structure/'+(sync?'sync':'snapshot'),{method:sync?'POST':'GET'});
      const d=await r.json();
      if(!r.ok||!d.snapshot)throw Error(d.error||'无法读取行情');
      let reports:Analysis[]=d.analyses??[];
      if(requestedReport&&!reports.some(a=>a.analysisId===requestedReport)){
        const archive=await fetch('/api/market-structure/analyses?limit=30');
        if(archive.ok)reports=(await archive.json()).analyses;
      }
      setSnapshot(d.snapshot);setAnalyses(reports);select(requestedReport??'');
      if(requestedReport&&!reports.some(a=>a.analysisId===requestedReport))setError('指定档案不可用，请核对研究编号。');
    } catch(e){setError(e instanceof Error?e.message:'行情读取失败')} finally {setSyncing(false)}
  };
  useAfterClose(snapshot?.tradeDate,syncing||aiRunning||compose,()=>void load(),snapshot?.snapshotId);
  useEffect(()=>{void load()},[]);
  useEffect(()=>{document.querySelector('.v4-main')?.scrollTo(0,0)},[tab]);
  const run=async()=>{
    if(!snapshot||aiRunning||syncing||!question.trim())return;
    const q=question.trim(),focus=focusSectorName;
    let completed=false;
    select('');
    setAiRunning(true);

    setAiError('');
    setBlockedSignals([]);
    setLiveElapsedMs(0);
    setLiveDetail('正在建立 DeepSeek 实时推演流...');
    setLiveSteps([
      {
        stepId: 'guard',
        title: '安全护栏与只读核验',
        status: 'RUNNING',
        summary: '检测提示词注入与越权交易指令',
        metrics: [],
        durationMs: null,
        completedAt: null,
      },
    ]);

    try {
      const res = await fetch('/api/market-structure/ai-analyze-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          focusSector: focus,
          requestedModel:strategyModel,snapshotId:snapshot.snapshotId,currentSources:latest,theme:latest?theme:undefined,
        }),
      });

      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as {
          error?: string;
          blockedInjectionSignals?: string[];
        };
        if (errPayload.blockedInjectionSignals?.length) {
          setBlockedSignals(errPayload.blockedInjectionSignals);
        }
        throw new Error(errPayload.error || `DeepSeek 请求失败 (HTTP ${res.status})`);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error('浏览器未提供 SSE 流式读取器');
      }
      const decoder = new TextDecoder();
      let buffer = '';
      let streamErr: string | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = parseSseChunks(buffer, (eventName, dataJson) => {
          try {
            const parsed = JSON.parse(dataJson) as Record<string, unknown>;
            if (eventName === 'progress') {
              if (Array.isArray(parsed.steps)) {
                setLiveSteps(parsed.steps as ForecastPipelineStep[]);
              }
              if (typeof parsed.elapsedMs === 'number') {
                setLiveElapsedMs(parsed.elapsedMs);
              }
              if (typeof parsed.detail === 'string') {
                setLiveDetail(parsed.detail);
              }
            } else if (eventName === 'complete' && parsed.analysis) {
              const record = parsed.analysis as Analysis;
              completed=true;select(record.analysisId);setCompose(false);
              setLiveSteps(record.pipelineSteps ?? []);
              setAnalyses((prev) => [
                record,
                ...prev.filter((item) => item.analysisId !== record.analysisId),
              ]);
            } else if (eventName === 'error') {
              streamErr = typeof parsed.error === 'string' ? parsed.error : 'DeepSeek 推演失败';
              if (Array.isArray(parsed.blockedInjectionSignals)) {
                setBlockedSignals(parsed.blockedInjectionSignals as string[]);
              }
            }
          } catch {
            // ignore malformed SSE chunk
          }
        });
      }

      if (!completed&&!streamErr) throw Error("连接中断，未收到完整报告，请重新载入核对档案。");
      if (streamErr) {
        setAiError(streamErr);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'DeepSeek 研判调用失败');
    } finally {
      setAiRunning(false);

    }

  };
  const s=snapshot;
  if(tab==='backtest')return <div className="st">
    <header className="st-tools st-header"><h1>机会策略</h1><small>历史截面 · 分策略试算</small></header>
    <nav>{tabs.map(([k,label,Icon])=><button key={k} aria-pressed={tab===k} onClick={()=>navigate(k,industry)}><Icon size={15}/>{label}</button>)}</nav>
    <StrategyLab open={actions.open}/>
  </div>;
  if(!s)return <div className="st">{error?<button onClick={()=>void load()}>读取失败 · 重试</button>:'正在载入行业和行情截面…'}</div>;
  const closeIssue=error||closeWarning(s);
  const selected=s.allSectors.find(x=>x.industry===industry)??s.allSectors[0];
  const book=data?.snapshotId===s.snapshotId?data:undefined;
  const close=tab==='overview'&&overview==='收盘对照';
  const reports=analyses.filter(a=>a.research?.version===2);
  const current=(a:Analysis)=>a.research?.snapshotId===s.snapshotId;
  const relevant=reports.find(a=>current(a)&&a.focusSector===((detail||close)?selected?.industry??null:null)&&(!a.research?.theme||detail||close&&!!selected));
  const sameScope=(a:Analysis)=>a.focusSector===focusSectorName&&Boolean(a.research?.study)===latest&&(focusSectorName!=null||(a.research?.theme??'')===theme);
  const active=id?reports.find(a=>a.analysisId===id):reports.find(a=>current(a)&&sameScope(a))??
    reports.find(sameScope)??reports[0];
  const editing=compose||!active;
  function prepare(name:string|null,custom?:string,symbol=''){
    prefer(symbol);
    if(!aiRunning){
      const match=reports.find(a=>current(a)&&a.focusSector===name&&(!!name||!a.research?.theme));
      setCompose(!!custom||!match);
      focus(name);searchSector('');setTheme('');setLatest(custom||!match?true:!!match.research?.study);
      select(match?.analysisId??'');setAiError('');
      setQuestion(custom||(name?'重点研究'+name+'，对照同行业前后排、市场其他主线、成交与连板梯队，检验龙头和反例。':movers?ratingQuestion:defaultQuestion));
    }
    navigate('ai-diagnosis',name??industry);
  }
  const b=s.marketBreadth;
  return <div className="st">
    <header className="st-tools st-header">
      <h1>机会策略</h1><><span>收盘档案 · {s.tradeDate}</span>
      <span className={s.dataStatus!=='EOD'?'st-warn':''}>{({STALE:'已过期 · 仅供复盘',INCOMPLETE:'覆盖不全',UNAVAILABLE:'暂无数据',EOD:'收盘截面'} as Record<string,string>)[s.dataStatus??'']??'待核验'}</span>
      <small>{s.syncedAt&&time(s.syncedAt)} 同步 · 上海</small></>
      <button onClick={()=>void load(true)} disabled={syncing||aiRunning}><RefreshCw size={13}/>{syncing?'同步中…':'同步收盘行情'}</button>
    </header>
    <nav>{tabs.map(([k,label,Icon])=><button key={k} aria-pressed={tab===k} onClick={()=>navigate(k,industry)}><Icon size={15}/>{label}</button>)}</nav>
    {closeIssue&&<p className="st-warn" role="alert">{closeIssue}</p>}
    {tab==='overview'&&<Segments label="主线视图" values={['收盘对照','追涨与抄底','盘中与龙头复盘','人气与资金']} value={overview} change={view}/>}
    {themes&&<Segments label="题材视图" values={['来源概念与事件','行业组合与财报']} value={themeView} change={display}/>}
    {movers&&<Segments label="异动视图" values={['领涨领跌与量价','深度回撤与修复观察']} value={moveView} change={show}/>}
    {((tab==='overview'&&overview==='人气与资金')||(themes&&themeView==='来源概念与事件'))&&<CrossDesk key={tab} themes={themes} snapshot={s.snapshotId} open={actions.open} enabled={deepseekConfigured}/>}
    {tab==='overview'&&overview==='盘中与龙头复盘'&&<LeaderDesk open={actions.open} enabled={deepseekConfigured} close={s}/>}
    {(close||movers||detail||tab==='overview'&&overview==='追涨与抄底')&&<>
      <div className="st-tools st-strip">
        <strong>{s.tradeDate} 收盘</strong><span>涨 {b.advancingCount} / 平 {b.flatCount} / 跌 {b.decliningCount}</span>
        <span title={s.priceLimits?'按涨跌停价核对 '+s.priceLimits.covered+'/'+s.priceLimits.total+' 只':'仅为估算'}>{s.priceLimits?'限价核对 '+s.priceLimits.covered+'/'+s.priceLimits.total:'估算'}{s.priceLimits?.covered===0?' · 涨跌停不可用':<> · 涨停 {b.limitUpCount} / 跌停 {b.limitDownCount} / 日线触及涨停未封 {b.brokenLimitUpCount}</>}</span>
        <span>成交 {b.totalTurnoverCny==null?'—':money(b.totalTurnoverCny)+' 亿'}</span><span>较前日 <Heat n={b.turnoverDeltaPct}/></span>
        {!detail&&<button className="st-primary" onClick={()=>prepare(null,movers?ratingQuestion:close?defaultQuestion:'逐股复核前日强弱样本，比较次日均值、极端值、行业集中度及止跌和收涨的差异。')}><Sparkles size={14}/>准备全市场研究</button>}
      </div>
      {!book&&<p className="st-notice">{issue||'正在核对逐股明细…'}</p>}
    </>}
    {aiRunning&&<div role="status" className="st-box st-progress"><b>DeepSeek V4 Pro · {(liveElapsedMs/1000).toFixed(0)} 秒　{liveDetail}</b>
      <div className="st-tools">{liveSteps.map(step=><span key={step.stepId} title={step.summary}>{step.status==='DONE'?'✓ ':step.status==='RUNNING'?'● ':'○ '}{step.title}</span>)}</div></div>}
    {aiError&&<div className="st-warn" role="alert">本次未生成报告 · {aiError} {blockedSignals.join('、')}</div>}
    {themes&&themeView==='行业组合与财报'&&<ThemeLab key={s.snapshotId} snapshot={s.snapshotId} open={actions.open} reports={reports.filter(a=>current(a)&&a.research?.study&&!a.focusSector).map(a=>a.research!)} ask={b=>{
      if(!aiRunning){
        setCompose(true);searchSector('');setTheme(b.id);setLatest(true);focus(null);select('');setAiError('');
        setQuestion('重点检验'+b.name+'主线假设，比较五日领涨与成交排名更替，对照财报、公告、政策与快讯的时间和反证，区分已兑现事实与待验证催化。');
      }
      navigate('ai-diagnosis',industry)
    }}/>}
    {book&&close&&selected&&<Leaders key={s.snapshotId} s={s} data={book} selected={selected} actions={actions}
      pick={x=>navigate(tab,x.industry)} detail={()=>navigate('sector-detail',selected.industry)}
      ask={prepare} report={relevant} read={symbol=>prepare(selected.industry,undefined,symbol)}/>}
    {book&&tab==='overview'&&overview==='追涨与抄底'&&<FeedbackStudy key={s.snapshotId} data={book} actions={actions}/>}
    {book&&detail&&<Directory key={s.snapshotId} data={book} actions={actions} sector={industry} industry={name=>navigate(tab,name)} ask={prepare}/>}
    {book&&movers&&moveView==='领涨领跌与量价'&&<Movers key={s.snapshotId} data={book} actions={actions} industry={name=>navigate('sector-detail',name)}/>}
    {movers&&moveView==='深度回撤与修复观察'&&<PullbackDesk key={s.snapshotId} dataBook={book} snapshot={s} open={actions.open} enabled={deepseekConfigured&&!aiRunning&&!syncing}/>}
    {relevant&&(close||movers&&moveView==='领涨领跌与量价')&&<section className="op-pane">
      <header><h3>{relevant.focusSector??'全市场'} · {relevant.research?.publication?.mode==='recomputed'?'同批重算':'同批复核'}</h3><button onClick={()=>prepare(relevant.focusSector)}>查看完整研究 ↗</button></header>
      {relevant.research!.findings.filter(f=>(movers?topics.slice(3):topics.slice(1,3)).some(x=>x===f.topic)).map(f=><div key={f.topic}><strong>{f.topic}</strong><Section finding={f} packet={relevant.research!}/></div>)}
    </section>}
    {close&&<Benchmarks snap={s}/>}
    {ai&&<>
      <div className="st-tools sr-archive">
        <strong>研究档案</strong>
        <div className="op-archive" aria-label="研究档案">{!reports.length&&<small>暂无报告</small>}
          {reports.map(a=><button key={a.analysisId} aria-pressed={a===active} onClick={()=>{prefer('');select(a.analysisId);setCompose(false)}}>
            <b>{a.focusSector??baskets.find(b=>b.id===a.research?.theme)?.name??'全市场'}</b><small>{a.tradeDate.slice(5)} 收盘 · {time(a.createdAt)}</small>
          </button>)}
        </div>
        {active&&<span className={current(active)?'':'st-warn'}>{current(active)?'同批收盘研究':'历史报告 · 非当前快照'} · {active.research?.publication?.mode==='recomputed'?'归档重算':active.modelUsed}</span>}
        <button className="st-primary" aria-expanded={editing} aria-controls="sr-compose" disabled={!active||aiRunning}
          onClick={()=>setCompose(!editing)}><Sparkles size={15}/>{editing&&active?'收起提问':'新建研究'}</button>
      </div>
      <section id="sr-compose" className="st-body sr-compose" hidden={!editing}>
        <strong>DeepSeek V4 Pro · 初研与复核</strong>
        <div className="st-tools">
          <button disabled={aiRunning} aria-pressed={latest} onClick={()=>{setLatest(true);select('')}}>最新材料 · 六项研究</button>
          <button disabled={aiRunning} aria-pressed={!latest} onClick={()=>{setLatest(false);select('');setTheme('');setQuestion(defaultQuestion)}}>仅快照时点 · 五项复盘</button>
          <button disabled={aiRunning} aria-pressed={!theme&&!focusSectorName} onClick={()=>{focus(null);setTheme('');select('');searchSector('');setQuestion(defaultQuestion)}}>全市场</button>
          {focusSectorName&&<strong>{focusSectorName} · 行业聚焦</strong>}
          {theme&&<strong>{baskets.find(x=>x.id===theme)?.name} · 行业组合</strong>}
          <small>{latest?'冻结请求时可用的财报、公告、政策与新闻。后续消息单独核对。':'仅使用当时可用材料。'}</small>
        </div>
        <textarea value={question} maxLength={1500} disabled={aiRunning} aria-label="研究问题" onChange={e=>setQuestion(e.target.value)}/>
        <div className="st-tools">
          <input aria-label="查找研究对象" placeholder="查找行业或组合" value={sectorSearch} onChange={e=>searchSector(e.target.value)}/>
          <div className="op-targets">
            {s.allSectors.filter(x=>x.industry.toUpperCase().includes(sectorSearch.trim().toUpperCase())).map(x=><button key={x.industry} disabled={aiRunning} aria-pressed={focusSectorName===x.industry} onClick={()=>{focus(x.industry);setTheme('');select('');setQuestion('分析'+x.industry+'前排与后排逐日差异，比较候选、反例与确认条件。')}}>{x.industry}</button>)}
            {latest&&baskets.filter(x=>x.name.includes(sectorSearch.trim())).map(b=><button disabled={aiRunning} key={b.id} aria-pressed={theme===b.id} onClick={()=>{setTheme(b.id);focus(null);select('');setQuestion('对照'+b.name+'行业组合、同期公告和反证，排除收盘后消息。')}}>组合 · {b.name}</button>)}
          </div>
          <button disabled={aiRunning} onClick={()=>setQuestion(ratingQuestion)}>双榜异动</button>
          <button disabled={aiRunning} onClick={()=>setQuestion(defaultQuestion)}>主线研究提纲</button>
          <small>每次研究调用两轮，按用量计费。</small>
          <button className="st-primary" disabled={!deepseekConfigured||aiRunning||syncing||question.trim().length<2||!s.allSectors.length} onClick={()=>void run()}>
            <Sparkles size={14}/>{aiRunning?'正在研究…':!deepseekConfigured?'模型未配置':'开始两轮研究'}</button>
        </div>
      </section>
      {active&&!editing&&<Report key={active.analysisId} initialSymbol={reviewSymbol} record={active} nextClose={s.dataStatus==='EOD'&&s.recentTradeDates.at(-2)===active.tradeDate?book:undefined} openStock={actions.open}/>}
    </>}
    <Fold id="coverage" title="行情来源与样本口径" note="Tushare · 收盘截面" closed><p>{s.coverageNote}</p>
      <small>{s.snapshotId} · {s.recentTradeDates.join(' / ')} · 3 日和 5 日为可用窗口累计涨跌。量比为当日成交量相对窗口内此前均量。缺失以 — 显示。</small></Fold>
  </div>
}
