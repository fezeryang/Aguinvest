import type {Opportunity} from '../../core/opportunity';
import {pct,color} from './StrategyCharts';
import {candidateIssues,sourceName} from '../../core/reportFacts';
import React, { useRef, useState } from 'react';
import { BookOpen, ChartNoAxesCombined, ClipboardCheck, Download, Files, Search } from 'lucide-react';
import { auditFinding } from '../../core/strategyResearch';
import type { MarketSectorAiAnalysisRecord as RecordItem } from '../../domain/types';
import { Section, SourceDetail, sourceLinks, readingParagraphs } from './ResearchFinding';
import { ThemeViews } from './ThemeLab';
import { time } from './StrategyCharts';
import { useReadingSize } from '../ReadingTools';
import { ReportCharts } from './ReportCharts';
import './report.css';

const categories=[['全部',''],['行情','MIDGLSHK'],['新闻','N'],['公告','AX'],['财报','F'],['政策','P'],['统计','B'],['题材','T'],['产业','R']];
const sections=[['研究结论',BookOpen],['图表对照',ChartNoAxesCombined],['两轮复核',ClipboardCheck],['证据库',Files]] as const;
type Page=typeof sections[number][0];

function FollowThrough({record,data,symbol}:{record:RecordItem;data:Opportunity;symbol:string}){
  const packet=record.research!;
  const x=data.rows.find(x=>x.symbol===symbol);
  const source=packet.paths?.stocks.find(v=>v.symbol===symbol);
  const today=x?.days.at(-1),prior=x?.days.at(-2);
  if(!x||!source||!today||!prior||data.dates.at(-2)!==record.tradeDate||source.name!==x.name||x.industry!==packet.paths?.industry||
    source.pct.at(-1)!==prior.pct||source.amount.at(-1)!==+(prior.amount/1e8).toFixed(3))return null;
  const peers=data.rows.filter(y=>y.industry===x.industry);
  const industry=data.history[x.industry]?.at(-1);
  if(industry==null||peers.length<3)return null;
  const up=peers.filter(y=>y.pct>0).length;
  const row=[['个股',today.pct],['行业等权',industry]] as const;
  const max=Math.max(.01,...row.map(y=>Math.abs(y[1])));
  return <details className="sr-follow">
    <summary>{data.dates.at(-1)} · {x.name} 次日收盘对照</summary>
    <small>事后核对，未进入原研究或上述条件。按次日目录对照，不计为预测成绩。</small>
    {row.map(([label,n])=><div key={label}><span>{label}</span>
      <i><i style={{background:color(n),left:(n<0?50+50*n/max:50)+'%',width:50*Math.abs(n)/max+'%'}}/></i>
      <b style={{color:color(n)}}>{pct(n)}</b></div>)}
    <p>行业上涨 {up}/{peers.length} 家 · 较行业 {(today.pct-industry).toFixed(2)} 个百分点</p>
    <p>成交 {(prior.amount/1e8).toFixed(3)} → {(today.amount/1e8).toFixed(3)} 亿元<br/>次日收盘 {today.close} 元 · {today.limits?'涨停价 '+today.limits.upper+' 元，'+(today.close===today.limits.upper?'涨停':'未涨停'):'限价不可核'}</p>
  </details>;
}

export function Report({record,openStock,initialSymbol='',nextClose}:{record:RecordItem;nextClose?:Opportunity;initialSymbol?:string; openStock:(code:string)=>void}){
  const r=record.research!;
  const computed=r.publication?.mode==='recomputed';
  const ordered=[...r.findings].sort((a,b)=>Number(b.topic===(record.focusSector?'龙头与梯队':'题材与催化'))-Number(a.topic===(record.focusSector?'龙头与梯队':'题材与催化')));
  const [index,choose]=useState(0);
  const [page,setPage]=useState<Page>('研究结论');
  const [selected,select]=useState('');
  const [group,filter]=useState('');
  const [query,search]=useState('');
  const [only,restrict]=useState(false);
  const {tools,style}=useReadingSize();
  const root=useRef<HTMLElement>(null);
  const side=useRef<HTMLElement>(null);
  const finding=ordered[index];
  const [candidate,pick]=useState(initialSymbol);
  const chosen=r.candidateReviews?.find(x=>x.symbol===candidate)??r.candidateReviews?.find(x=>x.symbol===r.candidates?.[0]?.symbol);
  const individual=finding.topic==='龙头与梯队'?r.candidates?.find(x=>x.symbol===chosen?.symbol):undefined;
  const draft=r.firstPass?.find(x=>x.topic===finding.topic);
  const readable=(v:string)=>v.split(/((?<![a-zA-Z0-9])(?:[TSFANPBXR]\d+|[MIDGLHK])(?![a-zA-Z0-9]))/).map((id,i)=>{
    const entry=i%2&&r.sources.find(x=>x.id===id);
    return entry?<button key={i} className="op-ref" onClick={()=>{filter('');restrict(false);search('');select(id);setPage('证据库')}}>{sourceName(entry)}</button>:id;
  });
  const refs=new Set(r.findings.flatMap(f=>f.evidence));
  const cited=r.sources.filter(x=>refs.has(x.id));
  const matched=r.sources.filter(s=>(!group||group.includes(s.id[0]))&&(!only||refs.has(s.id))&&
    [s.source,s.label,s.id,s.details].some(v=>v.toLowerCase().includes(query.trim().toLowerCase())));
  const entry=r.sources.find(x=>x.id===selected);
  const selectedLibrary=matched.find(x=>x===entry)??matched[0];
  const scope=record.focusSector||r.study?.baskets.find(x=>x.id===r.theme)?.name||'全市场';
  const download=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify({...record,verificationNotes:r.findings.map(f=>auditFinding(f,r)),candidateWarnings:flags},null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.download=record.analysisId+'.json';a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const jump=(next:Page,n=index)=>{
    select(''); choose(n); setPage(next);
    if(root.current&&root.current.getBoundingClientRect().top<50) root.current.scrollIntoView({block:'start'});
  };
  const inspect=(id:string)=>{
    select(id);
    requestAnimationFrame(()=>{
      const el=side.current;
      if(!el)return;
      el.scrollTop=0;
      if(el.getBoundingClientRect().top>window.innerHeight-140)el.scrollIntoView({block:'center'});
    });
  };
  const link=sourceLinks(r,finding,inspect,selected);
  const flags=r.publication?[]:r.candidateReviews?.flatMap(x=>candidateIssues(r,x))??[];
  const issues=chosen&&!r.publication?candidateIssues(r,chosen):[];
  return <article className="sr-report" style={style} ref={root} aria-label="策略研究报告">
    <div className="sr-menu">
      {sections.map(([title,Icon])=><button key={title} aria-pressed={page===title} onClick={()=>jump(title)}>
        <Icon size={16}/>{title==='证据库'?'查原始材料':title}
      </button>)}
      {tools}
      <button onClick={download} title="导出报告与证据"><Download size={16}/>导出报告与证据</button>
    </div>
    <div className="sr-origin">
      <strong>{scope} · {record.tradeDate} 收盘</strong><span>材料截至 {time(r.asOf)} 上海时间</span>
      <span>{computed?'原稿生成于':'报告生成于'} {time(record.createdAt)}</span>
      {r.publication&&<button onClick={()=>jump('两轮复核')}>{computed?'归档重算 · 未重调模型':'行情复算 · 模型假设'} · 核对 {r.publication.checkedRows} 只</button>}
      <button onClick={()=>jump('两轮复核')}>{r.gaps.length} 项数据限制</button>
    </div>
    {finding&&page!=='证据库'&&<>
      <div className="sr-topics" role="group" aria-label="研究章节">
        {ordered.map((f,i)=><button key={f.topic} aria-pressed={i===index} onClick={()=>jump(page,i)}>
          {f.topic==='市场与双环'?'市场与追涨抄底':f.topic}<span>{f.evidence.length}</span>
        </button>)}
      </div>
    </>}
    {page==='研究结论'&&finding&&<>
      <div className="sr-split">
        <div className="sr-copy">
          <header><h2>{finding.topic==='市场与双环'?'市场与追涨抄底':finding.topic}</h2><span>{computed?'按原批次重算':'事实与条件由系统核算'} · 点击名称核对材料</span></header>
          {finding.topic==='龙头与梯队'&&chosen&&<div className="op-pane sr-candidates">
            <div className="op-chips">{r.candidates?.map(c=><button key={c.symbol} aria-pressed={chosen.symbol===c.symbol} onClick={()=>{pick(c.symbol);select('')}}>
              <strong>{c.name} · {c.day}%</strong>
              {!r.publication&&r.candidateReviews?.some(x=>x.symbol===c.symbol&&candidateIssues(r,x).length>0)&&<small className="st-warn">事实冲突</small>}<small>行业成交占比 {c.share}% · 较行业 {c.spread} 点</small></button>)}</div>
            {issues.length>0&&<div className="st-warn" role="alert"><b>原稿有误 · 请勿采用冲突表述</b>　{issues.join(' ')}</div>}
            <div className="sr-thesis st-finding">
              {readingParagraphs(chosen.caseFor).map((part,i)=><p key={i}>{!i&&<b>逐股核算　</b>}{link(part)}</p>)}
              <p><b>反证</b>　{link(chosen.against)}</p><p><b>确认</b>　{link(chosen.confirm)}<br/><b>失效</b>　{link(chosen.invalidate)}</p></div>
            <div className="st-tools"><button onClick={()=>openStock(chosen.symbol)}>打开 {r.candidates?.find(x=>x.symbol===chosen.symbol)?.name} 当前行情 ↗</button>
              <button onClick={()=>inspect('K')}>核对逐日量价与同行排名</button><small>确认和失效条件仅用于跟踪，未经收益验证。</small></div>
            {nextClose&&<FollowThrough key={chosen.symbol} record={record} data={nextClose} symbol={chosen.symbol}/>}
          </div>}
          <Section key={finding.topic} finding={finding} packet={r} inspect={inspect} selected={selected}/>
        </div>
        <aside className="sr-aside" aria-label="本节图表与原始材料" ref={side} onKeyDown={e=>{if(e.key==='Escape')select('')}}>
          {entry?<><div className="sr-kicker">本次研究的原始材料</div>
            <SourceDetail packet={r} entry={entry} close={()=>select('')}/></>:
            <ReportCharts key={finding.topic+candidate} preferred={chosen?.symbol} chooseCandidate={pick} packet={r} finding={finding} inspect={inspect} openStock={openStock} expand={()=>jump('图表对照')}/>}
        </aside>
      </div>
    </>}
    {page==='图表对照'&&<div className="sr-figures">
      <ReportCharts key={finding.topic+candidate} preferred={chosen?.symbol} chooseCandidate={pick} packet={r} finding={finding} openStock={openStock} inspect={id=>{filter('');restrict(false);search('');select(id);setPage('证据库')}}/>
      {r.study&&finding.topic==='题材与催化'&&<ThemeViews study={r.study} initial={r.theme??finding?.evidence.find(id=>id.startsWith('T'))} open={openStock} frozen/>}
    </div>}
    {page==='证据库'&&<div className="sr-library">
      <div className="sr-groups">{categories.map(([name,key])=>{
        const list=r.sources.filter(s=>!key||key.includes(s.id[0]));
        const n=list.filter(s=>refs.has(s.id)).length;
        return <button className="th-count" key={name} disabled={!list.length} aria-pressed={group===key}
          onClick={()=>{filter(key);select('')}}><span>{name}　{n} / {list.length}</span><i><i style={{width:100*n/(list.length||1)+'%'}}/></i></button>
      })}</div>
      <div className="st-tools">
        <label><Search size={15}/><input type="search" aria-label="检索来源" placeholder="标题、来源、证券、全文" value={query} onChange={e=>search(e.target.value)}/></label>
        <label><input type="checkbox" checked={only} onChange={e=>restrict(e.target.checked)}/>只看已引用</label>
        <small>匹配 {matched.length} 组 · 本次使用 {cited.length} / 入模 {r.sources.length}</small>
      </div>
      {matched.length?<div className="sr-library-body">
        <div className="sr-hits" key={query+group+only}>{matched.map(item=><button key={item.id} aria-pressed={item===selectedLibrary} onClick={()=>select(item.id)}>
          <span>{sourceName(item)}</span><small>{refs.has(item.id)?'已引用':'未引用'}</small>
        </button>)}</div>
        <div key={selectedLibrary.id}>
          <SourceDetail packet={r} entry={selectedLibrary}/>
          <div className="st-tools">{ordered.map((f,i)=>f.evidence.includes(selectedLibrary.id)&&<button key={f.topic} onClick={()=>{choose(i);setPage('研究结论');select(selectedLibrary.id)}}><BookOpen size={15}/>{f.topic}</button>)}</div>
        </div>
      </div>:<p>没有匹配的材料。<button onClick={()=>{filter('');restrict(false);search('')}}>清空筛选</button></p>}
    </div>}
    {page==='两轮复核'&&<>
      {r.publication&&<section className="op-pane">
        <header><h3>{computed?'原稿与重算结果分开保存':'两轮解释与事实复算'}</h3>
          <small>冻结行情 · {r.publication.issuedFor} · 核对 {r.publication.checkedRows} 只证券 · 排除时点不可核材料 {r.publication.excluded} 组</small>
        </header>
        <p>{r.review}</p>
        {r.publication.changes.map((change,i)=><p key={i}>{change}</p>)}
        {computed&&<a href={'/api/market-structure/original/'+record.analysisId} download>下载未经修正的原稿 · 仅供审计</a>}
      </section>}
      {individual&&chosen&&<div className="op-pane">
        <header><h3>逐股复核 · {individual.name}</h3>
          <div className="st-tools">{r.candidates?.map(c=><button key={c.symbol} aria-pressed={individual===c} onClick={()=>pick(c.symbol)}>{c.name}</button>)}</div>
        </header>
        {computed?<><p>{chosen.caseFor}</p><p>反证　{chosen.against}</p></>:
          <div className="sr-log">{[r.decision?.draft,r.decision?.plans].map((list,i)=>{
            const plan=list?.find(x=>x.subject===chosen.symbol);
            return <div key={i}><h3>{i?'复核':'初研'}</h3>{plan?<><p>{plan.primary} · {plan.mechanism}</p><p>{plan.rival} · {plan.alternative}</p></>:<p>本轮原稿未通过校验，已隔离。</p>}</div>
          })}</div>}
        <p>确认　{chosen.confirm}<br/>失效　{chosen.invalidate}</p>
        <button onClick={()=>jump('研究结论')}>查看{individual.name}行情与同业对照 →</button>
      </div>}
      {flags.length>0&&<div className="st-warn">复核稿仍有逐股冲突　{flags.join(' ')}</div>}
      <div className="sr-log">
      <div><h3>{computed?'核验依据':'初研'} · {finding.topic}</h3>
        {computed?<div className="st-tools">{finding.evidence.map(id=>r.sources.find(x=>x.id===id)).map(x=>x&&<button key={x.id} onClick={()=>{select(x.id);filter('');restrict(false);search('');setPage('证据库')}}>{sourceName(x)}</button>)}</div>:
          <p>{draft?readable(draft.judgment):'初稿未通过校验，已隔离。第二轮基于核实后的输入重新推演。'}</p>}</div>
      <div><h3>{computed?'重算结果':'复核'} · {finding.topic} {draft&&(draft.judgment===finding.judgment?'（原文一致）':'（已修改）')}</h3>
        <p>{readable(finding.judgment)}</p><button onClick={()=>jump('研究结论')}>查看反证与图表 →</button></div>
    </div><div className="sr-log">
      <div><h3>研究问题</h3><p>{record.question}</p>
        <h3>本节观察条件</h3><p>{finding.confirm}</p><p>{finding.invalidate}</p>
        <h3>数据限制</h3><ul>{r.gaps.map((gap,i)=><li key={i}>{gap}</li>)}</ul>
      </div>
      <div><h3>证据范围</h3>
        {r.study&&r.coverage&&<p>材料池共 {r.coverage.events} 条事件，含公司公告 {r.coverage.notices} 条、PDF 节选 {r.coverage.pdf} 条。实际选入 {r.study.events.length} 条事件、{r.study.accounts.length} 家财报。</p>}
        <p>本次使用 {cited.length} / {r.sources.length} 组。原始两轮研究由同一模型生成。条件尚待后续行情检验。</p>
        <dl>{[['模型',record.modelUsed],['消耗',record.tokenUsage?.totalTokens?.toLocaleString()??'未知'],['行情状态',r.status],['快照',r.snapshotId],['研究编号',record.analysisId],['SHA-256',r.digest]].map(([label,value])=><React.Fragment key={label}><dt>{label}</dt><dd>{value}</dd></React.Fragment>)}</dl>
      </div>
    </div></>}
  </article>;
}
