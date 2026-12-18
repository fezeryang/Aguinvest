import {limitExclusions} from '../../core/opportunity';
import React,{useState} from 'react';
import type {SectorStructureItem as Sector,MarketSectorStructureSnapshot as Board,MarketSectorAiAnalysisRecord as Analysis} from '../../domain/types';
import {candidateIssues} from '../../core/reportFacts';
import {comparisonSet,frontRow} from '../../core/strategyResearch';
import {mean,type Opportunity} from '../../core/opportunity';
import {color,pct,money,type StockActions} from './StrategyCharts';
import {Inspector,Segments,Tint,Track,heat} from './OpportunityPlot';

const modes={当日:'avgPctChg','3 日':'threeDayAvgPctChg','5 日':'fiveDayAvgPctChg',成交额:'totalTurnoverCny',上涨率:'advancingPct'} as const;
type Props={s:Board;data:Opportunity;selected:Sector;actions:StockActions;pick:(v:Sector)=>void;
  detail:()=>void;ask:(name:string,question:string)=>void;report?:Analysis;read:(symbol:string)=>void};
export function Leaders({s,data,selected:g,pick,actions,detail,ask,report,read}:Props){
  const [full,expand]=useState(false),[q,search]=useState(''),[sort,order]=useState('当日'),[code,select]=useState('');
  const field=modes[sort as keyof typeof modes];
  const candidates=comparisonSet(s.allSectors);
  const term=q.trim().toUpperCase();
  const hits=new Set(data.rows.filter(x=>term&&(x.name+x.symbol).toUpperCase().includes(term)).map(x=>x.industry));
  const sectors=(full||term?s.allSectors:candidates).filter(x=>x.industry.toUpperCase().includes(term)||hits.has(x.industry))
    .sort((a,b)=>(b[field]??-Infinity)-(a[field]??-Infinity));
  const list=frontRow(g);
  const reverse=g.topLosers.slice(0,2);
  const target=[...list,...reverse].find(x=>x.symbol===code)??list[0]??reverse[0];
  const x=data.rows.find(x=>x.symbol===target?.symbol);
  const review=report?.research?.candidateReviews?.find(y=>y.symbol===x?.symbol);
  const members=data.rows.filter(v=>v.industry===g.industry);
  const leader=list[0];
  const others=members.filter(y=>y.symbol!==x?.symbol);
  const days=data.history[g.industry];
  const max=Math.max(1,...sectors.map(y=>y.totalTurnoverCny));
  return <div className="op-split op-leaders">
    <section className="op-pane">
      <header><h3>主线候选 · 行业对照</h3><small>{sectors.length} / {s.sectorCount} 个行业</small>
        <button className="op-right" aria-pressed={full} onClick={()=>{expand(!full);search('')}}>{full?'仅看候选':'全部行业'}</button></header>
      <div className="st-tools"><Segments values={Object.keys(modes)} label="行业排序" value={sort} change={order}/>
        <input placeholder="行业或成分股" aria-label="搜索行业或样本股" value={q} onChange={e=>search(e.target.value)}/></div>
      <small>逐日柱显示近五日等权涨跌，各自缩放。下方并列累计涨跌幅，底条为相对成交额。</small>
      <div className="op-cards st-scroll" key={sort+q+full}>
        {sectors.map((a,i)=><button key={a.industry} aria-pressed={a===g} onClick={()=>{pick(a);select('')}} title={data.history[a.industry].map((v,j)=>data.dates[j]+' '+pct(v)).join('　')}>
          <div><small>{String(i+1).padStart(2,'0')}</small><strong>{a.industry}</strong><Track values={data.history[a.industry]}/></div>
          <div>{[a.avgPctChg,a.threeDayAvgPctChg,a.fiveDayAvgPctChg].map((v,j)=><span key={j} style={heat(v)}><small>{['当日','3 日','5 日'][j]}</small><Tint n={v}/></span>)}</div>
          <div><small>上涨 {a.advancingPct.toFixed(0)}%</small><small>{money(a.totalTurnoverCny)} 亿</small></div>
          <i style={{width:100*a.totalTurnoverCny/max+'%'}}/>
        </button>)}
        {!sectors.length&&<p>未匹配到有至少 3 只有效成分的行业。</p>}
      </div>
      <small>日、3 日、5 日涨幅和成交额各前五并集。按窗口内连续有日线的成分等权计算。仅作抽样。</small>
    </section>
    <section className="op-pane">
      {!sectors.includes(g)&&<small>当前仍显示已选行业。点击左侧结果切换。</small>}
      <header><h3>{g.industry} · 龙头候选</h3><small>上涨 {g.advancingCount}/{g.stockCount} · 涨停 {g.limitUpCount} / 触板未封 {g.brokenLimitUpCount}（{s.priceLimits?'逐日限价':'估算'}）</small>
        <button className="op-right" onClick={detail}>全部成分 ↗</button></header>
      <div className="op-days">{days.map((n,i)=><span key={i} style={heat(n,3)}><small>{data.dates[i].slice(5)}</small><Tint n={n}/></span>)}</div>
      <div className="op-chips">{[...list,...reverse].map(m=><button key={m.symbol} aria-pressed={target===m} onClick={()=>select(m.symbol)}>
        <small>{reverse.includes(m)?'下跌对照':m===leader?'前排首位':m.turnoverCny===Math.max(...g.topGainers.map(a=>a.turnoverCny))?'前排成交最高':m.threeDayPctChg===Math.max(...g.topGainers.map(a=>a.threeDayPctChg??-Infinity))?'前排 3 日最强':'前排对照'}</small>
        <b>{m.name}{data.rows.find(y=>y.symbol===m.symbol)?.risk?' · 风险警示':data.rows.find(y=>y.symbol===m.symbol)?.ipo?' · 新股':''}</b><Tint n={m.pctChg}/></button>)}</div>
      {!list.length&&<small>该行业没有上涨候选。</small>}
      {target&&x&&<>
        <Inspector x={x} data={data} actions={actions}/>
        <div className="op-fact">成交占行业 <b>{g.totalTurnoverCny?(100*x.amount/g.totalTurnoverCny).toFixed(2)+'%':'—'}</b>　其余 {others.length} 家均值 <Tint n={mean(others.map(y=>y.pct))}/>　{x.days.at(-1)?.limits===null?'限价未知':!target.consecutiveLimitUps?'未涨停':target.consecutiveLimitUps===1?'窗口内首板':'连续涨停 '+target.consecutiveLimitUps+' 日'}{target.isOneWordLimitUp?' · 一字板':''}（{s.priceLimits?'逐日核对':'五日估算'}）</div>
        {review&&report?.research&&!report.research.publication&&candidateIssues(report.research,review).map(issue=><p className="st-warn" key={issue}>模型原稿有误　{issue}</p>)}
        {review&&<p><strong>{report?.research?.publication?.mode==='recomputed'?'归档重算':'逐股研究'} · {x.name}</strong>　{review.caseFor}<br/>反证　{review.against}</p>}
        <div className="st-tools">{report&&<button onClick={()=>read(review?x.symbol:'')}>{review?x.name+' · 同批研究':'同批行业研究'} ↗</button>}
          <button className="st-primary" onClick={()=>ask(g.industry,'逐只研究'+g.industry+'的龙头候选，重点核查'+x.name+'（'+x.symbol+'）与'+[...list,...reverse].filter(y=>y!==target).map(y=>y.name).join('、')+'的差异。比较五日价格与成交顺序、相对行业强度、成交集中度、连板可参与性、后排分化和公告财报，给出竞争解释、下一交易日确认与失效条件。不能从收盘推断盘中带动。')}>AI 深度分析 · {x.name} →</button></div>
      </>}
      <small>前排按连板、涨幅、成交额取前八，再取首两位、成交和 3 日涨幅及连板最高者。收盘数据不能确认盘中带动关系。</small>
    </section>
  </div>
}

export function FeedbackStudy({data,actions}:{data:Opportunity;actions:StockActions}){
  const [index,change]=useState(1),[code,pick]=useState('');
  const excluded=limitExclusions(data);
  const groups=data.groups.map((rows,i)=>{
    const valid=rows.flatMap(x=>x.next??[]);
    const positive=valid.filter(n=>n>0).length;
    const count=[rows.filter(x=>x.repeat).length,positive,valid.filter(n=>n>=-1.5).length][i];
    const total=i===0?rows.filter(x=>x.next!=null&&x.repeat!=null).length:valid.length;
    return {rows,valid,avg:mean(valid),count,positive,total};
  });
  const {rows,valid,positive}=groups[index];
  const chosen=rows.find(x=>x.symbol===code)??rows[0];
  const stock=data.rows.find(x=>x.symbol===chosen?.symbol);
  const max=Math.max(1,...valid.map(Math.abs));
  return <section className="op-pane">
    <header><h3>追涨与抄底 · 跨日样本</h3><small>{data.dates.slice(-2).join(' → ')} · 按前日筛选，本日缺失不补位</small></header>
    <div className="op-groups">{groups.map(({valid,rows,avg,count,total},i)=><button key={i} onClick={()=>{change(i);pick('')}} aria-pressed={i===index}>
      <strong>{[data.rows.some(x=>x.days.at(-2)?.limits)?'前日涨停（按限价）':'前日涨停（估算）','前日涨幅前 20','前日跌幅前 20'][i]}</strong><small>匹配 {valid.length}/{rows.length}</small>
      <span>次日均值 <Tint n={avg}/></span><span>{['再涨停','收涨','不低于 −1.5%'][i]} {count}/{total} · {total?(100*count/total).toFixed(1)+'%':'—'}</span>
      <i><i style={{width:100*count/(total||1)+'%'}}/></i>
    </button>)}</div>
    <div className="op-split">
      <div><div className="op-fact">次日收涨 {positive} 只　下跌 {valid.filter(v=>v<0).length} 只　范围 {valid.length?pct(Math.min(...valid))+' 至 '+pct(Math.max(...valid)):'—'}</div>
        <div className="op-returns st-scroll" key={index}>
          {[...rows].sort((a,b)=>(b.next??-Infinity)-(a.next??-Infinity)).map(x=><button key={x.symbol} onClick={()=>pick(x.symbol)} aria-pressed={x===chosen}>
            <b>{x.name}</b><small>前日 {pct(x.prior)}</small><i><i style={{background:color(x.next),left:50+Math.min(0,x.next??0)*50/max+'%',width:Math.abs(x.next??0)*50/max+'%'}}/></i><Tint n={x.next}/></button>)}
        </div>
      </div>
      {stock?<Inspector x={stock} data={data} actions={actions}/>:chosen?<button onClick={()=>actions.open(chosen.symbol)}>{chosen.name} · 次日无行情，查看证券 ↗</button>:<p>无匹配样本</p>}
    </div>
    <small>再涨停比例仅计本日限价可比样本。前日按当前目录排除风险警示、ST 名称和 N/C 新股，{data.rows.some(x=>x.days.at(-2)?.limits)?'逐日按限价判断涨停。':'涨停按规则估算。'}{excluded.length>0&&'前日收于涨停价且本日有行情的排除项为'+excluded.join('、')+'。'}止跌含小幅下跌。三组可能重叠，统计仅描述这一对收盘的变化，未计开盘跳空或交易成本。</small>
  </section>
}
