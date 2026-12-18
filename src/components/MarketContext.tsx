import {useState} from 'react';
import {ChevronRight} from 'lucide-react';
import {boards,ratio} from '../core/marketObservation';
import {amount,pct,tone} from '../core/boardView';
import {sourceLabel,statusLabel,type EvaluationReport} from '../core/predictionEvaluation';
import type {ForwardBook} from '../server/forwardBook';
import type {IntelligenceEvent} from '../domain/types';
import type {WorkspaceContext} from '../core/workspace';
import {Frame,Plot,Series,Switch,Link,Value,advanceRate,delta,diff,percent,pp,useArchive,type Point,type Scope} from './ObservationTools';

export function Sentiment({info,now,minutes,live}:Scope){
  const [index,select]=useState(0),[mode,set]=useState(live?'日内':'跨日');
  const chosen=info.feedback[index],ladder=chosen?.levels??[],peak=Math.max(1,...ladder.map(v=>v.n));
  const points=mode==='日内'?minutes?.series??[]:info.series.slice(-20);
  const stats=points.map(v=>v.markets[index]);
  const labels=mode==='日内'?minutes?.series.map(v=>v.minute)??[]:info.series.slice(-20).map(v=>v.day);
  const [peek,preview]=useState<number>(),[fixed,pin]=useState<number>();
  const names=['首板','二板','三板','四板','五板及以上'];
  const chosenLevel=ladder.find(v=>v.level===(peek??fixed));
  const top=chosen?.height;
  const m=now?.markets[index];
  return <>
    <div className="mc-controls">
      <Switch options={[...boards]} value={boards[index]} select={v=>{pin(undefined);preview(undefined);select(boards.indexOf(v as typeof boards[number]))}}/>
      <span>{live?'盘中按板块规则估算，排除名称带风险标识及上市初期证券':'按当日上下限价核验'} · 可核 {m?.covered??'—'} 只</span>
      <div className="mb-push"/><span>连板与晋级以 {info.day} 收盘为准</span>
    </div>
    <div className="mc-metrics">
      <div>{live?'现涨停':'收盘涨停'}<b style={{color:tone(1)}}>{m?.covered?m.up:'—'}</b></div>
      <div>{live?'现跌停':'收盘跌停'}<b style={{color:tone(-1)}}>{m?.covered?m.down:'—'}</b></div>
      <div>触及涨停<b>{m?.covered?m.touch:'—'}</b></div>
      <div>触板未封<b>{m?.covered?m.touch-m.up:'—'}</b></div>
      <div>开板率<b>{percent(m?.covered?ratio(m.touch-m.up,m.touch):null)}</b></div>
      <div>已核实最高连板<b>{top?top+(chosen?.censored?' 板及以上':' 板'):'—'}</b></div>
    </div>
    <div className="mc-grid">
      <Frame title="连板梯队与晋级" extra={<span>{boards[index]} · {info.day}</span>}>
        {chosen?.previous?<><table><thead><tr><th>层级</th><th>当日家数</th><th>昨日样本</th><th>晋级 / 可核</th><th>晋级率</th></tr></thead>
          <tbody>{[...ladder].reverse().map(({level,n,prior:p})=><tr key={level} className="mp-level"
            data-selected={chosenLevel?.level===level} onPointerEnter={()=>preview(level)} onPointerLeave={()=>preview(undefined)}
            onClick={()=>{pin(fixed===level?undefined:level);preview(undefined)}}>
            <td><button aria-pressed={fixed===level} onFocus={()=>preview(level)} onBlur={()=>preview(undefined)}
              onKeyDown={e=>{if(e.key==='Escape'){preview(undefined);pin(undefined)}}}>{names[level-1]}</button></td><td className="mc-level">{n>0&&<i style={{width:100*n/peak+'%'}}/>}<b>{n}</b></td>
            <td>{p.base}</td><td>{p.promoted} / {p.eligible}</td><td>{percent(ratio(p.promoted,p.eligible))}</td>
          </tr>)}</tbody></table>
          <div className="mc-note">{chosenLevel?<span>昨日{names[chosenLevel.level-1]} · 今日有效 {chosenLevel.prior.n} 只　均值 <Value v={chosenLevel.prior.mean}/>　中位数 <Value v={chosenLevel.prior.median}/></span>:'晋级率为昨日同层级中当日继续涨停的比例。点击层级查看收益。'} 历史不连续的涨停样本 {chosen.unresolved} 只未分层。</div></>:<p>缺少该日已核验涨跌停价，暂无可靠连板统计。</p>}
      </Frame>
      <Frame title="涨跌停演变" extra={<Switch options={['日内','跨日']} value={mode} select={set}/>}>
        <Plot labels={labels} format={v=>String(Math.round(v))} floor={0} lines={[
          {name:'涨停',values:stats.map(m=>m.covered?m.up:null),color:'var(--up)'},
          {name:'跌停',values:stats.map(m=>m.covered?m.down:null),color:'var(--down)'},
          {name:'未封',values:stats.map(m=>m.covered?m.touch-m.up:null)}]}/>
        <div className="mc-note">{mode==='日内'?'分钟估算仅反映当时状态，不能还原逐笔开板次数。':'只使用已核实上下限价的收盘样本。'}</div>
      </Frame>
    </div>
    <Frame title="跨日反馈与收益分布" extra={<span>上一交易日分组 → {info.day} 收盘 · {boards[index]}</span>}>
      {chosen?.previous?<div className="mc-scroll"><table><thead><tr><th>证券群体</th><th>有效 / 原样本</th><th>平均收益</th><th>中位数</th><th>上涨比</th><th>下跌比</th><th>尾部 P05</th><th>跌幅 ≥ 5%</th></tr></thead>
        <tbody>{chosen.cohorts.map(c=><tr key={c.label}><td>{c.label}</td><td>{c.n} / {c.base}</td><td><Value v={c.mean}/></td><td><Value v={c.median}/></td>
          <td>{percent(advanceRate(c))}</td><td>{percent(ratio(c.negative,c.n))}</td><td><Value v={c.p05}/></td><td>{percent(ratio(c.tail,c.n))}</td></tr>)}</tbody></table></div>:<p>暂无有效前日样本。</p>}
    </Frame>
  </>
}

type Item={date:string;scope:string;priority:string;status:string;title:string;owner:string;target:Partial<WorkspaceContext>};
export function Risk({info,now,live,go,minutes,portfolio,events,historical,drawer,index}:{portfolio:string;events:IntelligenceEvent[]|null;historical:boolean;drawer:()=>void;index?:number|null}&Scope){
  const [filters,set]=useState(['全部','全部','全部','全部']);
  const book=useArchive<ForwardBook>(historical?'':'forward-book?portfolio='+encodeURIComponent(portfolio),'',60000);
  const review=useArchive<EvaluationReport>(historical?'':'../prediction-review?portfolio='+encodeURIComponent(portfolio),'',60000);
  const prior=info.series.at(live?-1:-2),minute=minutes?.series.at(-1);
  const falls=now&&ratio(now.negative,now.n);
  const currentDate=historical?info.day:book.data?.day??now?.day??info.day;
  const items:Item[]=[];
  const add=(date:string,scope:string,priority:string,status:string,title:string,owner:string,target:Partial<WorkspaceContext>)=>
    items.push({date,scope,priority,status,title,owner,target});
  const report=info.reports.find(r=>r.finding);
  if(report?.finding){
    add(report.date,'板块','未评级','待核对','主线失效条件 · '+report.finding.invalidate,'机会策略',{space:'strategy',view:'ai-diagnosis',task:report.id});
    add(report.date,'板块','未评级','已归档',report.finding.judgment,'机会策略',{space:'strategy',view:'ai-diagnosis',task:report.id});
  }
  const sources:Record<string,string>={pbc:'央行',gov:'中国政府网',ndrc:'发改委',nbs:'统计局',sse:'上交所',szse:'深交所'};
  for(const p of info.policies)add(p.date,'市场','未评级','已归档',sources[p.source]+' · '+p.title,'前瞻情报',{space:'intel',view:'event-'+p.id});
  if(!historical){
    const b=book.data;
    if(b?.belowCash)add(b.day,'组合','高','待核对',b.portfolio+' · 现金占比低于组合下限','组合管理',{space:'ledger'});
    for(const p of b?.positions??[])add(b!.day,'组合',p.overLimit?'高':'未评级',p.riskCount||p.overLimit?'待核对':'已归档',
      p.name+(p.overLimit?' · 超限':'')+' · 风险线索 '+p.riskCount+' 条','组合管理',{space:'ledger',symbol:p.symbol});
    for(const c of b?.candidates??[])add(c.date,'个股','未评级','未来',c.name+' · '+c.label+' · '+c.title,'前瞻情报',
      {space:'intel',view:'events',symbol:c.symbol,disclosure:c.announcementId});
    for(const r of review.data?.rows??[]){
      if(!['INVALID','MISS','READY','MISSING'].includes(r.status))continue;
      add((r.settled??r.due??r.published).slice(0,10),'研究','未评级','待核对',
        sourceLabel[r.source]+' · '+r.name+' · '+statusLabel[r.status]+' '+r.reason,'预测复盘',{space:'review',symbol:r.symbol,view:r.source==='AI'?'legacy':''});
    }
    for(const e of events??[])add(e.disclosedTime.slice(0,10),'个股',e.impactScore>=4?'高':e.impactScore>=3?'中':'低','已归档',
      e.secName+' · '+e.title,'前瞻情报',{space:'intel',symbol:e.symbol,view:'events',disclosure:e.announcementId});
  }
  const lists=[['重要性','高','中','低','未评级'],['范围','市场','板块','组合','个股','研究'],['时间','近 7 日','近 30 日','未来 90 日'],['状态','待核对','已归档','未来']];
  const rows=items.filter(r=>{
    const days=(Date.parse(currentDate)-Date.parse(r.date))/86400000;
    return (filters[0]==='全部'||r.priority===filters[0])&&(filters[1]==='全部'||r.scope===filters[1])&&
      (filters[2]==='全部'||(filters[2]==='未来 90 日'?days<=0&&days>=-90:days>=0&&days<(filters[2]==='近 7 日'?7:30)))&&
      (filters[3]==='全部'||r.status===filters[3]);
  }).sort((a,b)=>Number(b.scope==='市场')-Number(a.scope==='市场')||Number(a.scope==='个股')-Number(b.scope==='个股')||Number(b.priority==='高')-Number(a.priority==='高')||
    (a.status==='未来'&&b.status==='未来'?a.date.localeCompare(b.date):b.date.localeCompare(a.date)));
  return <>
    <div className="mc-grid">
      <Frame title="全市场风险观察" extra={<span>{now?.day} · 各维度独立统计</span>}>
        <div className="mc-facts">
          <button onClick={()=>go({view:'sentiment'})}>下跌占比 · 较上日收盘 <b>{percent(falls)}　{pp(diff(falls,prior&&ratio(prior.negative,prior.n)))}</b></button>
          <button onClick={()=>go({view:'liquidity'})}>成交额 · {live?'较昨日同刻':'较上日'}<Value v={live?delta(minute?.amount,minute?.baseline[0]):delta(now?.amount,prior?.amount)}/></button>
          <button onClick={()=>go({view:'liquidity'})}>前 20 只成交占比<b>{percent(now?.concentration[1])}</b></button>
          <button onClick={()=>go({view:'sentiment'})}>收益 P05 · 跌幅至少 5%<b>{pct(now?.p05)}　{now?.tail??'—'} 只</b></button>
          <button onClick={()=>go({view:'rotation'})}>沪深300 − 个股中位数<Value v={diff(index,now?.median)} unit="pp"/></button>
          <button onClick={()=>go({view:'history'})} title="仅统计连续 20 个交易日均有收盘的证券，按每日昨收衔接价格">20 日收盘新低 · {info.day}<b>{info.trend?.newLows??'—'} 只　上日 {info.previousTrend?.newLows??'—'} 只</b></button>
        </div>
      </Frame>
      <Series {...{info,minutes}} metric="breadth"/>
    </div>
    <Frame title="事件与风险摘要" extra={!historical&&<Link action={drawer}>催化日历与持仓详情</Link>}>
      <div className="mc-controls">{lists.map(([name,...opts],i)=><select key={name} aria-label={name} value={filters[i]}
        onChange={e=>set(filters.map((f,j)=>i===j?e.target.value:f))}><option value="全部">{name} · 全部</option>{opts.map(x=><option key={x}>{x}</option>)}</select>)}
        <button className="mb-link" onClick={()=>set(lists.map(()=>'全部'))}>重置</button><span>共 {rows.length} 项</span>
      </div>
      <div className="mc-scroll mc-events">{rows.map((r,i)=><button key={i} onClick={()=>go(r.target)} title={r.title}>
        <time>{r.date}</time><span>{r.scope}</span><span data-high={r.priority==='高'}>{r.priority}</span><b>{r.title}</b><span>{r.status}</span><em>{r.owner} ↗</em></button>)}
        {!rows.length&&<p>这个范围内暂无已归档信息。</p>}
      </div>
      <div className="mc-note">{historical?'仅列所选收盘时点前已入库的政策与策略记录。当前持仓、预测及未来日历已隐藏。':
        [book.error?'组合与催化暂不可用':book.data&&!book.data.hasEntries?'组合无流水，风险未知':null,review.error?'预测档案不可用':null,!events?'事件接口不可用':null,
          '主线条件需人工复核，预测未命中不等于研究失效。'].filter(Boolean).join(' · ')}
        全球资产、宏观日历暂无统一数据源。</div>
    </Frame>
  </>
}

function comparisons(p:Point){
  return [p.n,p.positive,p.negative,advanceRate(p),p.median,p.p05,ratio(p.tail,p.n),p.amount/1e8,...p.concentration];
}
export function History({info,now,minutes,go,current,research,historical}:{current?:Point;research:(text:string)=>void;historical:boolean}&Scope){
  const reference=historical?now:info.series.at(-2);
  const latest=current??(!historical?now:undefined);
  const left=reference&&comparisons(reference),right=latest&&comparisons(latest);
  const labels=['有效证券','上涨家数','下跌家数','上涨比例','收益中位数','收益 P05','跌幅至少 5% 占比','成交额（亿）','前 10 成交比','前 20 成交比','前 50 成交比','前 100 成交比'];
  const title=reference?.day??'待选择';
  const visit=(view:string)=>go({view,marketDate:reference?.day});
  const facts=reference&&left?labels.map((k,i)=>k+' '+(left[i]??'缺失')).join('，'):'';
  return <>
    <div className="mc-grid">
      <Frame title="历史截面对照" extra={<span>在顶部选择交易日 · 差值为最新减历史</span>}>
        <table><thead><tr><th>市场维度</th><th>{title}</th><th>{latest?.day??'—'} 收盘</th><th>变化</th></tr></thead>
          <tbody>{labels.map((name,i)=>{
            const x=left?.[i],y=right?.[i],d=diff(y,x),rate=i>=3&&i!==7;
            const format=(v?:number|null)=>v==null?'—':rate?percent(v):v.toLocaleString('zh-CN',{maximumFractionDigits:1});
            return <tr key={name}><td>{name}</td><td>{format(x)}</td><td>{format(y)}</td><td style={{color:tone(d)}}>{rate?pp(d):format(d)}</td></tr>
          })}</tbody></table>
      </Frame>
      <div className="mc-stack">
        <Series info={info} minutes={minutes} metric="breadth"/>
        <Series info={info} minutes={minutes} metric="amount"/>
      </div>
    </div>
    <Frame title="历史事实与研究入口" extra={<Link action={()=>go({space:'quant'})}>量化建模</Link>}>
      <div className="mc-controls">{['市场总览','成交结构','板块演化','情绪生态','风险快照'].map((v,i)=><button key={v} className="mb-action" disabled={!reference}
        onClick={()=>visit(['','liquidity','rotation','sentiment','risk'][i])}>{title} · {v}</button>)}
        <div className="mb-push"/><button className="mb-action" aria-label="AI 市场研判" disabled={!reference} onClick={()=>research('请基于以下全市场收盘统计研究市场结构，标明样本、反证与数据缺口。仅使用截至 '+title+' 收盘的市场事实，忽略当前选股上下文，不生成交易指令。百分比指标单位为 %。'+facts)}>AI 市场研判 · {title} ↗</button></div>
      <div className="mc-note">{info.day} · 连续 20 日可比样本 {info.trend?.n??'—'} 只，站上 20 日均线 {percent(info.trend?.above)}，创 20 日收盘新低 {info.trend?.newLows??'—'} 只。</div>
      <div className="mc-note">共 {info.days.length} 个收盘日。历史截面采用归档行情和当前行业映射，未还原当年的行业归属。旧日期可能只有沪深300。历史档案按材料可用时间截断。AI 入口仅预填共享 Harness 任务。</div>
      {info.reports.slice(0,4).map(r=><button key={r.at} className="mc-brief" onClick={()=>go({space:'strategy',view:'ai-diagnosis',sector:r.sector??'',task:r.id})}>
        <b>研究档案 · {r.date}</b><span>{r.title}</span><ChevronRight size={14}/></button>)}
      {!info.reports.length&&<Link action={()=>go({space:'strategy',view:'ai-diagnosis'})}>查看机会策略研究档案</Link>}
    </Frame>
  </>
}
