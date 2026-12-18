import {RepairCurve} from './RepairCurve';
import type {RepairArchive} from '../../core/repairHistory';
import type {Opportunity} from '../../core/opportunity';
import {Candles,Segments,Tint} from './OpportunityPlot';
import React,{useEffect,useState} from 'react';
import {Sparkles} from 'lucide-react';
import type {MarketSectorStructureSnapshot} from '../../domain/types';
import {auditPullback,type PullbackView} from '../../core/pullbackResearch';
import {Fold,time,pct,color,money} from './StrategyCharts';
import './pullbackDesk.css';

const url='/api/market-structure/pullbacks';
const fmt=(n?:number|null,unit='')=>n==null?'—':n.toFixed(2)+unit;

function RelativeMoves({snapshot,selected,select}:{snapshot:MarketSectorStructureSnapshot;selected:string;select:(symbol:string)=>void}){
  const items=(snapshot.oversoldBounceCandidates??[]).flatMap(x=>{
    const avg=snapshot.allSectors.find(g=>g.industry===x.industry)?.avgPctChg;
    return avg==null?[]:[{x,spread:x.pctChg-avg}];
  }).sort((a,b)=>b.spread-a.spread);
  if(!items.length)return null;
  const scale=Math.max(1,...items.map(r=>Math.abs(r.spread)));
  return <details className="pb-relative">
    <summary>相对行业表现　{items.filter(r=>r.spread>0).length} / {items.length} 只当日跑赢所属行业</summary>
    <small>个股日涨跌幅减去行业等权涨跌幅，单位为百分点。中线为零。点击个股联动研究区。</small>
    <div>{items.map(({x,spread})=>
      <button key={x.symbol} aria-pressed={x.symbol===selected} onClick={()=>select(x.symbol)}>
        <b>{x.name}</b>
        <i><i style={{left:50+Math.min(spread,0)*50/scale+'%',width:Math.abs(spread)*50/scale+'%',background:color(spread)}}/></i>
        <span style={{color:color(spread)}}>{spread>0?'+':''}{spread.toFixed(2)}</span>
      </button>)}</div>
  </details>;
}

export function PullbackDesk({snapshot:s,open,enabled,dataBook}:{dataBook?:Opportunity;snapshot:MarketSectorStructureSnapshot&{dataStatus?:string};open:(s:string)=>void;enabled:boolean}){
  const [archive,load]=useState<RepairArchive>(),[gap,flag]=useState('');
  const [data,set]=useState<PullbackView>(),[issue,warning]=useState(''),[pending,wait]=useState(false);
  const [code,pick]=useState(''),[sort,order]=useState('回撤幅度'),[source,inspect]=useState('');
  const id=s.snapshotId;
  useEffect(()=>{
    const c=new AbortController();
    fetch('/api/market-structure/repair-history?snapshotId='+encodeURIComponent(id),{signal:c.signal})
      .then(async r=>{if(!r.ok)throw Error();const d=await r.json();if(d.snapshotId!==id)throw Error();load(d)})
      .catch(()=>{if(!c.signal.aborted)flag('无法核对历史日线，仅展示收盘快照。')});
    return ()=>c.abort();
  },[id]);
  const active=!!data?.phase;
  const report=data?.report?.snapshotId===id&&data.report.tradeDate===s.tradeDate?data.report:null;
  const list=[...s.oversoldBounceCandidates??[]].sort((a,b)=>sort==='回撤幅度'?a.drawdownFrom5dHighPct-b.drawdownFrom5dHighPct:
    sort==='成交额'?b.turnoverCny-a.turnoverCny:sort==='日涨跌'?b.pctChg-a.pctChg:b.closePositionInRange-a.closePositionInRange);
  const x=list.find(a=>a.symbol===code)??list[0];
  const row=dataBook?.rows.find(t=>t.symbol===x?.symbol);
  const bars=row?.days.flatMap(d=>d??[])??[];
  const peakAt=bars.findIndex(d=>d.high===Math.max(...bars.map(b=>b.high)));
  const trough=Math.min(...bars.slice(peakAt+1).map(d=>d.low));
  const note=report?.stocks.find(t=>t.symbol===x?.symbol);
  const path=report?.paths.find(t=>t.symbol===x?.symbol);
  const checks=new Map(report?.stocks.map(t=>[t.symbol,auditPullback(t,
    list.find(v=>v.symbol===t.symbol)?.volExpansionRatio??null,
    report.paths.find(v=>v.symbol===t.symbol)?.days??[])]));
  const flagged=[...checks.values()].filter(items=>items.length).length;
  const target=report?.sources.find(t=>t.id===source&&note?.refs.includes(t.id));
  const industry=s.allSectors.find(g=>g.industry===x?.industry);
  const peak=Math.max(1,...list.map(v=>-v.drawdownFrom5dHighPct));
  const vmax=Math.max(.01,...path?.days.map(d=>d.vol)??[]);
  useEffect(()=>{
    const c=new AbortController();
    const read=async()=>{
      try{
        const r=await fetch(url+'?snapshotId='+encodeURIComponent(id),{signal:c.signal,cache:'no-store'});
        if(!r.ok)throw Error();
        const view:PullbackView=await r.json();
        if(!c.signal.aborted){set(view);warning('')}
      }catch{if(!c.signal.aborted)warning('暂时无法获取复核状态，稍后重试。')}
    };
    void read();
    const timer=setInterval(read,active?5000:30000);
    return ()=>{clearInterval(timer);c.abort()};
  },[id,active]);
  const run=async()=>{
    wait(true);warning('');
    try{
      const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({snapshotId:id})});
      const p=await res.json();
      if(!res.ok){warning(p.error||'研究未启动');return}
      set({report,error:'',phase:p.phase});
    }catch{warning('未收到研究状态，请等待下一次状态检查。')}
    finally{wait(false)}
  };
  const select=(symbol:string)=>{
    pick(symbol);inspect('');
    const el=document.querySelector('.pb-desk .op-split');
    if(el&&el.getBoundingClientRect().top<0)el.scrollIntoView({block:'start'});
  };
  return <div className="pb-desk">
    <Fold id="pullbackResearch" title="深度回撤与修复观察" note={s.tradeDate+' 收盘 · '+list.length+' 只初筛 · '+(report?'V4 Pro 已复核 '+report.stocks.length+' 只':'待逐股复核')}>
      <div className="st-tools pb-tools">
        <span>检验回撤后是否出现修复，核对行业共振、成交和公司风险。</span>
        <Segments label="回撤样本排序" values={['回撤幅度','日涨跌','成交额','收盘位置']} value={sort} change={order}/>
        <button className="st-primary" disabled={!enabled||!data||active||pending||!list.length||s.dataStatus!=='EOD'} onClick={()=>void run()}>
          <Sparkles size={14}/>{active?'正在复核…':!enabled?'模型未配置':data?.resume?'V4 Pro 续跑第二轮 · 计费':report?'V4 Pro 重新复核 · 计费':'V4 Pro 两轮逐股研究 · 计费'}</button>
      </div>
      <details className="pb-method"><summary>初筛依据　近五日高点回撤 ≥ 8% 或 11% · 当日成交 ≥ 1.5 亿 · 最多 12 只</summary>
        <p>取行业至少 3 只的普通状态股票，排除名称识别的新股及估算一字跌停。收盘价较最近五个交易日窗口内可用最高价下跌至少 8%，创业板、科创板和北交所为 11%。新批次排除五日缺失及参考昨收与前收不连续的样本。</p>
        <p>原规则按前期活跃、回撤及收盘位置、行业成交排名与换手筛选。此前有一天上涨至少 4% 或成交达到 6 亿计为活跃。普通证券状态的固定分不能证明基本面安全。估算跌停且量倍达到 1.6 或换手达到 14% 的样本排后，仍可能入选。</p>
        <p>此处量倍为当日成交量除以窗口中此前有效日均量，最多 4 日。收盘位置为日内最低到最高之间的相对位置。规则不使用东财人气，排序不表示修复概率。AI 获得原始指标，原规则分数及其结论不入模。</p>
      </details>
      {(issue||data?.error)&&<small className="st-warn" role="alert">{issue||data?.error} {report?'仍展示上一份已归档结果。':''}</small>}
      {!active&&data?.resume&&<small>本批初稿未发布，材料采集后 30 分钟内可沿用原始输入，仅重新提交第二轮。</small>}
      {active&&<div role="status" className="st-notice">{data?.phase}　{report?'以下保留上次报告。':'完成前仅展示初筛数据。'}</div>}
      {report?<div className="pb-verdict"><strong>V4 Pro · 整体复核</strong>　{report.market}
        <small>材料截至 {time(report.inputAt)} · 生成 {time(report.at)} · 两轮同一模型 · {report.tokens.toLocaleString()} tokens</small>
        {flagged>0&&<small className="st-warn">有 {flagged} 只的部分表述待核。点击下方“待核”项，对照数据和模型原文。</small>}
      </div>:!active&&<small>{s.dataStatus!=='EOD'?'需完整收盘截面后才可发起研究。':''}暂无同批 V4 Pro 逐股报告。仅凭回撤不能认定已止跌或即将反弹。</small>}
      {row&&dataBook&&peakAt>=0&&<div className="op-split">
        <div className="op-flow">
          <header><h3>{row.name} · 高点后修复</h3><small>选下方股票切换</small></header>
          <div className="op-stats">
            <span>{dataBook.dates[peakAt].slice(5)} 高点<b>{bars[peakAt].high} 元</b></span>
            <span>距高点<Tint n={x.drawdownFrom5dHighPct}/></span>
            <span>回到高点需涨<Tint n={100*(bars[peakAt].high/x.close-1)}/></span>
            <span>峰日后最低<b>{isFinite(trough)?trough+' 元':'—'}</b></span>
            <span>低点至收盘<Tint n={isFinite(trough)?100*(x.close/trough-1):null}/></span>
            <span>日内低点至收盘<Tint n={100*(x.close/bars.at(-1)!.low-1)}/></span>
          </div>
          <p className="op-fact">{isFinite(trough)?'高点之后的跌幅已收复 '+(100*(x.close-trough)/(bars[peakAt].high-trough)).toFixed(1)+'%（按价格差计算）。':'高点出现在当日，日线无法确认高低点顺序。'}{industry?'当日较行业 '+(x.pctChg-industry.avgPctChg).toFixed(2)+' 个百分点。':''} 日内反弹不能确认趋势反转。</p>
          {archive?<RepairCurve archive={archive} x={row} data={dataBook} key={row.symbol}/>:<small>{gap||'正在核对本机历史日线…'}</small>}
        </div>
        <div className="op-flow">
          <Candles key={row.symbol} x={row} dates={dataBook.dates}/>
          <div className="st-tools"><strong>{x.name} · {x.symbol}</strong><Tint n={x.pctChg}/><span>成交 {money(x.turnoverCny)} 亿</span><span>量倍 {fmt(x.volExpansionRatio)}</span><button onClick={()=>open(x.symbol)}>行情 ↗</button></div>
        </div>
      </div>}
      {x&&<RelativeMoves snapshot={s} selected={x.symbol} select={select}/>}
      {x?<div className="pb-grid">
        <div className="op-repairs st-scroll">
          {list.map(v=>{
            const day=dataBook?.rows.find(y=>y.symbol===v.symbol)?.days.at(-1);
            const rise=day?100*(day.close/day.low-1):null;
            return <button key={v.symbol} className="pb-row" onClick={()=>select(v.symbol)} aria-pressed={x===v}>
              <strong>{v.name}</strong><Tint n={v.pctChg}/>
              <small>距峰 {pct(v.drawdownFrom5dHighPct)}</small><small>日内低点起 {pct(rise)}</small>
              <i><i style={{background:'var(--down)',width:-100*v.drawdownFrom5dHighPct/peak+'%'}}/></i>
              <small>{v.industry}</small><small>{checks.get(v.symbol)?.[0]?.label??report?.stocks.find(t=>t.symbol===v.symbol)?.state??'待复核'}</small>
            </button>
          })}
        </div>
        <div className="pb-detail">
          <div className="st-tools"><strong>{x.name}　{fmt(x.close)} 元</strong><span style={{color:color(x.pctChg)}}>{pct(x.pctChg)}</span><button onClick={()=>open(x.symbol)}>行情 ↗</button></div>
          <div className="pb-facts">{[['五日涨跌',pct(x.fiveDayPctChg)],['收盘位置',Math.round(x.closePositionInRange*100)+'%'],['换手',fmt(x.turnoverRatePct,'%')],
            [x.industry+' 等权',pct(industry?.avgPctChg)],['行业上涨',industry?industry.advancingCount+'/'+industry.stockCount:'—'],['主动净额',fmt(path?.net,' 亿')]].map(([k,v])=><div key={k}><small>{k}</small><b>{v}</b></div>)}</div>
          {x.rejectedByHeavyLimitDown&&<small className="st-warn">达到放量或高换手跌停筛选条件，需核实实际限价与交易状态。</small>}
          {path&&<><small>成交量 · 万手　柱色随涨跌　东财人气 {path.attention?'#'+path.attention:'—'} {path.hotAt&&' · '+time(path.hotAt)}</small>
            <div className="pb-vol">{path.days.map(d=><div key={d.date} title={'收盘 '+d.close+' 元，成交 '+d.amount+' 亿'}>{fmt(d.vol)}
              <i><i style={{height:100*d.vol/vmax+'%',background:color(d.pct)}}/></i>{d.date.slice(5)}</div>)}</div></>}
          {note&&report?<div className="pb-note">
            {checks.get(note.symbol)?.map(check=><div key={check.label} className="st-warn">{check.label}　{check.detail}</div>)}
            <strong>模型原文 · {note.state}</strong><p>{note.reason}</p>
            {[['反证',note.counter],['确认',note.confirm],['失效',note.invalidate],['缺口',note.gap]].map(([key,value])=><div key={key}><b>{key}</b>{value}</div>)}
            <div className="st-tools">{note.refs.map(key=><button key={key} onClick={()=>inspect(source===key?'':key)} aria-pressed={target?.id===key}>{report.sources.find(r=>r.id===key)?.label}</button>)}</div>
            {target&&<div className="st-source"><small>{target.source}　{target.published&&'发布 '+target.published}　{target.available&&'可用 '+time(target.available)}　{target.url&&<a href={target.url} target="_blank" rel="noreferrer">原文 ↗</a>}</small><p>{target.details}</p></div>}
          </div>:<small>等待同一收盘批次的个股判断、反证和失效条件。</small>}
        </div>
      </div>:<small>本批无可用样本。</small>}
      {report&&<details className="pb-method"><summary>第二轮复核与全部入模材料 · {report.sources.length} 组</summary>
        <p>{report.review}</p><small>归档 {report.id} · SHA-256 {report.hash}</small>
        {report.sources.map(row=><details key={row.id}><summary>{row.label} · {row.source}</summary><p>{row.details}</p><small>{row.published}　{row.available&&time(row.available)}　{row.url&&<a href={row.url} target="_blank" rel="noreferrer">原文 ↗</a>}</small></details>)}
      </details>}
    </Fold>
  </div>;
}
