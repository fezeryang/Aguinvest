import {useMemo,useState} from 'react';
import {ChevronRight} from 'lucide-react';
import {cutoffs,ratio,rotation,type Group} from '../core/marketObservation';
import {amount,heatColor,pct,tone} from '../core/boardView';
import {baskets} from '../core/strategyThemes';
import type {MarketSnapshot,BroadIndexSnapshot} from '../domain/types';
import {closeLabels} from './BoardIndices';
import {Frame,Link,Plot,Series,Spark,TrendButton,Switch,Value,advanceRate,delta,diff,percent,short,useArchive,type Minutes,type Scope} from './ObservationTools';

export type IndexList=(BroadIndexSnapshot|MarketSnapshot)[];
export const indexMove=(indices:IndexList,code:string)=>indices.find(v=>v.symbol===code&&v.origin!=='UNAVAILABLE'&&v.origin!=='SIMULATED'&&(v.lastPrice??0)>0)?.changePct;
export function Pulse({info,minutes,now,indices,go,live}:Scope & {indices:IndexList}){
  const [show,expand]=useState(false);
  const prev=info.series.at(live?-1:-2),rates=minutes?.series.length?minutes.series:info.series.slice(-20);
  const hs=indexMove(indices,'000300.SH');
  const spread=diff(hs,indexMove(indices,'000852.SH'));
  const growth=diff(indexMove(indices,'399006.SZ'),hs);
  const gap=diff(hs,now?.median);
  const prevRate=advanceRate(prev),change=diff(advanceRate(now),prevRate);
  const volume=live?delta(minutes?.series.at(-1)?.amount,minutes?.series.at(-1)?.baseline[0]):delta(now?.amount,prev?.amount);
  const top=Object.entries(now?.industry??{}).sort((a,b)=>b[1].amount-a[1].amount)[0];
  return <div className="mc-pulse">
    <div className="mc-strip">
      <button onClick={()=>expand(!show)} aria-expanded={show} title="展开市场宽度与关键变化">
        上涨占比 <strong>{percent(advanceRate(now))}</strong>
        <Spark values={rates.map(advanceRate)} labels={minutes?.series.map(p=>p.minute)}/><ChevronRight size={14}/></button>
      <button onClick={()=>go({view:'sentiment'})}>中位数 <Value v={now?.median}/>　P05 <Value v={now?.p05}/></button>
      <button title="沪深300 减 中证1000，单位为百分点" onClick={()=>go({view:'rotation'})}>大盘 − 小盘 <Value v={spread} unit="pp"/></button>
      <button onClick={()=>go({view:'rotation'})}>创业板 − 沪深300 <Value v={growth} unit="pp"/></button>
      <button onClick={()=>go({view:'liquidity'})}>成交{live?'较昨日同刻':'较上日'} <Value v={volume}/></button>
      <button className="mb-link" aria-expanded={show} onClick={()=>expand(!show)}>{show?'收起':'关键变化'} <ChevronRight size={14}/></button>
    </div>
    {show&&<div className="mc-grid">
      <Series {...{info,minutes}} metric="breadth"/>
      <Frame title="关键变化" extra={<span>对照 {prev?.day??'—'} 收盘 · pp 为百分点</span>}>
        <div className="mc-facts">
          <button onClick={()=>go({view:'history'})}>上涨占比变化<Value v={change} unit="pp"/></button>
          <button onClick={()=>go({view:'risk'})}>沪深300 − 个股中位数<Value v={gap} unit="pp"/></button>
          <button onClick={()=>go({view:'liquidity'})}>成交占比最高行业<b>{top?.[0]}　{percent(now&&top?ratio(top[1].amount,now.amount):null)}</b></button>
          <button onClick={()=>go({view:'sentiment'})}>跌幅至少 5%<b>{now?.tail??'—'} 只 · 上一收盘 {prev?.tail??'—'} 只</b></button>
          <button onClick={()=>go({view:'risk'})}>前瞻情报<b>{info.policies[0]?.title??'暂无已核对政策'}</b></button>
        </div>
      </Frame>
    </div>}
  </div>
}

export function Liquidity({info,minutes,now,live,go}:Scope){
  const daily=info.series,prior=daily.at(live?-1:-2);
  const last=minutes?.series.at(-1),base=live?last?.baseline:[1,5,20].map(n=>{
    const dates=daily.slice(-n-1,-1);
    return dates.length===n?dates.reduce((s,p)=>s+p.amount,0)/n:null;
  });
  const [mode,set]=useState('成交占比');
  const distribution=mode==='日内变化'?minutes?.frames.at(-1):now;
  const rows=Object.entries(distribution?.industry??{}).sort((a,b)=>b[1].amount-a[1].amount);
  const comparable=daily.slice(-21,-1);
  const percentile=!live&&now&&comparable.length===20?ratio(comparable.filter(v=>v.amount<=now.amount).length,20):null;
  const funds=info.funds;
  const intra=minutes?.frames??[];
  const points=mode==='日内变化'?intra:daily.slice(-10);
  const before=mode==='日内变化'?intra.at(0):prior;
  return <>
    <div className="mc-grid">
      <Series info={info} minutes={minutes} metric="amount"/>
      <Frame title="成交集中度" extra={<span>前 N 只占全市场成交比</span>}>
        <div className="mc-bars">{cutoffs.map((n,i)=>{
          const share=now?.concentration[i];
          return <div key={n}>前 {n}<TrendButton name={'前 '+n+' 只成交占比'} meter={Math.min(100,(share??0)*2)}
            labels={daily.slice(-20).map(d=>d.day)} values={daily.slice(-20).map(d=>d.concentration[i])}/>
            <b>{percent(share)}</b>
            <Value v={diff(share,prior?.concentration[i])} unit="pp"/></div>
        })}</div>
        <div className="mc-note">横条满格 50% · 走势为近 20 次收盘 · 末列较上日收盘变化</div>
      </Frame>
    </div>
    <div className="mc-metrics">
      <div>{live?'累计':'全日'}成交额（亿）<b>{amount(now?.amount)}</b></div>
      {['上一日','近 5 日均','近 20 日均'].map((name,i)=><div key={name}>较{name}{live?'同刻':''}<Value v={delta(live?last?.amount:now?.amount,base?.[i])}/></div>)}
      <div>成交额分位 · 前 20 日<b>{percent(percentile)}</b></div>
      <div title="同一交易日 daily_basic 有效样本九成以上，个股换手率等权均值">平均换手 · {info.day.slice(5)} 收盘<b>{info.avgTurnover==null?'仅 '+info.turnoverCount+' 只 · 缺数':percent(info.avgTurnover)}</b></div>
    </div>
    <div className="mc-grid">
      <Frame title="行业成交分布" extra={<Switch options={['成交占比','日内变化']} value={mode} select={set}/>}>
        <div className="mc-scroll"><table><thead><tr><th>行业</th><th>成交亿</th><th>占比</th><th>{mode==='日内变化'?'较首批':'较昨收'}</th><th>{mode==='日内变化'?'分钟':'跨日'}</th></tr></thead>
        <tbody>{rows.map(([name,g])=>{
          const share=ratio(g.amount,distribution!.amount);
          return <tr key={name}><td><button onClick={()=>go({view:'rotation',sector:name})}>{name}</button></td>
            <td>{amount(g.amount)}</td><td>{percent(share)}</td>
            <td><Value unit="pp" v={diff(share,before?.industry[name]?ratio(before.industry[name].amount,before.amount):null)}/></td>
            <td><TrendButton name={name+'成交占比'} labels={mode==='日内变化'?intra.map(v=>v.minute):daily.slice(-10).map(v=>v.day)} values={points.map(p=>p.industry[name]?ratio(p.industry[name].amount,p.amount):null)}/></td></tr>
        })}</tbody></table></div>
        <div className="mc-note">{mode==='日内变化'?intra.length?'最近 '+intra.length+' 个有效分钟 · '+intra[0].minute+' 至 '+intra.at(-1)?.minute:'当日暂无可核验的分钟截面':'按成交额降序 · 占比以全市场成交额为分母'}</div>
      </Frame>
      <Frame title="资金披露" extra={<Link action={()=>go({space:'strategy',view:'themes'})}>主线与资金研究</Link>}>
        {funds.length>0?<><div className="mc-scroll"><table><thead><tr><th>披露口径</th><th>融资余额</th><th>融资买入</th><th>净买入</th><th>ETF 净变</th></tr></thead>
          <tbody>{funds.map(f=><tr key={f.date}><td>{f.date}</td><td>{f.balance??'—'}</td><td>{f.buy??'—'}</td><td>{f.margin??'—'}</td><td>{f.shares??'—'}</td></tr>)}</tbody></table></div>
          <div className="mc-note">三所融资单位为亿元。ETF 份额单位为亿份。{funds[0].etfs?<>最近可比 {funds[0].etfs} 只，增加 {funds[0].inc} 只，减少 {funds[0].dec} 只。</>:null}</div>
          {funds.length>1&&<Plot labels={funds.map(f=>f.date).reverse()} format={v=>v.toFixed(2)} lines={[{name:'融资净买入（亿）',values:funds.map(f=>f.margin).reverse()}]}/>}</>:<p>当前时点暂无可核验的资金披露。</p>}
        {info.off?.funds.length?<><div className="mc-note">场外联接基金样本 · 季度披露（亿份）</div>
          <div className="mc-scroll"><table><thead><tr><th>基金</th><th>季末</th><th>申购</th><th>赎回</th><th>净申购</th><th>季度净变</th></tr></thead>
            <tbody>{info.off.funds.map(f=>{const q=f.quarters[0];return q&&<tr key={f.code}><td>{f.name}</td>
              <td>{q.end}</td><td>{q.buy}</td><td>{q.redeem}</td><td>{q.net}</td><td><TrendButton name={f.name+'净申购'} format={v=>v.toFixed(2)+' 亿份'} labels={f.quarters.map(v=>v.end).reverse()} values={f.quarters.map(v=>v.net).reverse()}/></td></tr>})}</tbody></table></div></>:null}
        <div className="mc-note">成交额衡量交易活跃度。ETF 份额变化不能换算成净入金。龙虎榜、主动成交和申赎金额暂无市场级汇总。</div>
      </Frame>
    </div>
  </>
}

type Metric='涨跌幅'|'相对强度'|'成交额'|'成交变化'|'成交占比'|'排名';
const metrics:Metric[]=['涨跌幅','相对强度','成交额','成交变化','成交占比','排名'];
type Ranked=ReturnType<typeof rotation>[number] extends Map<string,infer T>?T:never;
const read=(r:Ranked,m:Metric)=>({'涨跌幅':r.pct,'相对强度':r.relative,'成交额':r.amount,'成交变化':r.delta,'成交占比':r.share,'排名':r.rank})[m];
function display(r:Ranked,m:Metric){
  const v=read(r,m);
  return m==='排名'?'#'+r.rank:m==='成交额'?amount(v):m==='成交占比'?percent(v):m==='相对强度'?v?.toFixed(2)??'—':pct(v);
}
function color(r:Ranked,m:Metric,max:number){
  const v=read(r,m);
  if(v==null)return 'var(--map-flat)';
  if(['涨跌幅','相对强度','成交变化'].includes(m))return heatColor(v/(m==='成交变化'?10:1));
  const strength=m==='排名'?1-(v-1)/max:v/(max||1);
  return 'color-mix(in srgb,#1269a5 '+(15+85*strength)+'%,#192b41)';
}
function GroupDetail({group:g}:{group:Group}){
  return <div className="mc-facts">
    <div>上涨 / 成分<b>{g.positive} / {g.n} · {percent(advanceRate(g))}</b></div>
    <div>中位数<Value v={g.median}/></div><div>尾部收益 P05<Value v={g.p05}/></div>
    <div>领涨与其余均值之差<Value v={g.spread} unit="pp"/></div>
    <div>跌幅至少 5%<b>{g.tail} 只</b></div>
  </div>
}
export function Rotation({info,minutes,go,live,sector,indices}:Scope & {sector:string;indices:IndexList}){
  const [kind,set]=useState('行业'),[mode,choose]=useState(live?'日内':'跨日'),[period,span]=useState(1);
  const [metric,measure]=useState<Metric>('涨跌幅'),[active,select]=useState(sector),[term,search]=useState('');
  const intraday=mode==='日内',theme=kind==='题材';
  const [end,seek]=useState('');
  const replay=useArchive<Minutes>(intraday&&end&&minutes?'minutes?date='+minutes.day+'&end='+encodeURIComponent(end):'','');
  const timeline=end?replay.data:minutes;
  const frames=useMemo(()=>rotation(intraday?timeline?.frames??[]:info.series,theme?'theme':'industry',intraday?1:period,intraday).slice(-9),
    [info,timeline,theme,period,intraday]);
  const labels=intraday?timeline?.frames.slice(-9).map(v=>v.minute)??[]:info.series.slice(-9).map(v=>short(v.day));
  const rows=Array.from(frames.at(-1)?.values()??[]).sort((a,b)=>metric==='排名'?a.rank-b.rank:(read(b,metric)??-Infinity)-(read(a,metric)??-Infinity));
  const max=Math.max(1,...frames.flatMap(frame=>Array.from(frame.values(),v=>read(v,metric)??0)));
  const filtered=rows.filter(r=>r.name.includes(term)),selected=filtered.find(r=>r.name===active)??filtered[0];
  type Cell={name:string;label:string;context:string};
  const context=[kind,mode,period,metric,end,info.day,term].join('/');
  const [peek,preview]=useState<Cell>(),[pin,lock]=useState<Cell>();
  const cursor=peek??pin;
  const column=cursor?.context===context?labels.indexOf(cursor.label):-1;
  const cell=cursor&&filtered.some(r=>r.name===cursor.name)?frames[column]?.get(cursor.name):undefined;
  const detail=cell??selected;
  const selectRow=(name:string)=>{select(name);lock(undefined);preview(undefined)};
  const finding=info.reports.find(r=>r.finding);
  const hs=indexMove(indices,'000300.SH');
  return <>
    <div className="mc-controls">
      <Switch options={['行业','题材','风格']} value={kind} select={v=>{set(v);search('');select('')}}/>
      {kind!=='风格'&&<>
        <Switch options={['日内','跨日']} value={mode} select={v=>{choose(v);if(v==='日内'&&metric==='成交变化')measure('涨跌幅')}}/>
        {!intraday&&<Switch options={['1 日','3 日','5 日','20 日']} value={period+' 日'} select={v=>span(parseInt(v))}/>}
        {intraday&&<select aria-label="轮动截止分钟" value={end} onChange={e=>seek(e.target.value)}><option value="">最新分钟</option>
          {minutes?.series.map(v=><option key={v.minute} value={v.minute}>截至 {v.minute}</option>)}</select>}
        <select aria-label="矩阵指标" value={metric} onChange={e=>measure(e.target.value as Metric)}>{metrics.map(v=><option key={v} disabled={intraday&&v==='成交变化'}>{v}</option>)}</select>
        <input aria-label="检索板块" type="search" value={term} placeholder="检索板块" onChange={e=>search(e.target.value)}/>
        <div className="mb-push"/><span>{intraday?minutes?.day:info.day} · {filtered.length} 个{kind}</span>
      </>}
    </div>
    {kind==='风格'?<Frame title="指数风格对照" extra={<span>相对沪深300 · 百分点</span>}>
      <table><thead><tr><th>指数</th><th>单日</th><th>单日相对表现</th><th>5 日</th><th>20 日</th><th>收盘趋势</th></tr></thead>
        <tbody>{indices.map(i=><tr key={i.symbol}><td>{i.name}</td><td><Value v={i.changePct}/></td>
          <td><Value v={diff(i.changePct,hs)} unit="pp"/></td><td><Value v={'fiveDayPctChg' in i?i.fiveDayPctChg:null}/></td>
          <td><Value v={'twentyDayPctChg' in i?i.twentyDayPctChg:null}/></td><td>{'sparklineCloses' in i&&i.origin!=='UNAVAILABLE'&&i.origin!=='SIMULATED'&&<TrendButton name={i.name+'收盘'} format={v=>v.toFixed(2)} labels={closeLabels(i.sparklineCloses.length,i.tradeDate)} values={i.sparklineCloses}/>}</td></tr>)}</tbody></table>
      <div className="mc-note">规模观察使用沪深300与中证1000。创业板与科创板单列。成长、价值与红利专属指数暂缺。</div>
    </Frame>:<>
      <div className="mc-grid mc-rotation">
        <Frame title={kind+'热力图'} extra={<span>{metric}{metric==='成交额'?' · 亿元':metric==='相对强度'?' · pp':''}　按当前列排序</span>}>
          <div className="mc-tiles">{filtered.slice(0,18).map(r=><button key={r.name} style={{background:color(r,metric,max)}}
            aria-pressed={selected===r} onClick={()=>selectRow(r.name)}
            onPointerEnter={()=>preview({name:r.name,label:labels.at(-1)!,context})} onPointerLeave={()=>preview(undefined)}>{r.name}<b>{display(r,metric)}</b></button>)}</div>
          {!filtered.length&&<p>{replay.error??(term?'没有匹配的板块':'该窗口缺少连续观测，请切换时段或周期。')}</p>}
        </Frame>
        <Frame title={(detail?.name??kind)+' · '+(cell?labels[column]:'当日')+'内部结构'} extra={detail&&<Link action={()=>theme?go({space:'strategy',view:'themes'}):go({view:'',sector:detail.name})}>{theme?'题材研究':'领涨领跌'}</Link>}>
          {detail&&<GroupDetail group={detail.group}/>}
          {theme&&<div className="mc-note">行业代理篮子 · {baskets.find(b=>b.name===detail?.name)?.sectors.join('、')}</div>}
        </Frame>
      </div>
      <Frame title="动态轮动矩阵" cls="mc-matrix" extra={<span>{intraday?'日内累计':'滚动 '+period+' 日'} · {metric} · {cell?<strong>{cell.name}　{labels[column]}　#{cell.rank}　涨跌 {pct(cell.pct)}　成交占比 {percent(cell.share)}{!peek&&pin?' · 已锁定':''}</strong>:'悬停查看结构 · 点击锁定'}</span>}>
        <div className="mc-scroll"><table><thead><tr><th>{kind}</th>{labels.map((v,i)=><th key={v} data-column={!!cell&&i===column}>{v}</th>)}<th>排名</th><th>占比</th><th>上涨比</th></tr></thead>
          <tbody>{filtered.map(r=><tr key={r.name} data-selected={detail?.name===r.name} onClick={()=>selectRow(r.name)}>
            <td><button>{r.name}</button></td>
            {frames.map((frame,i)=>{
              const item=frame.get(r.name);
              if(!item)return <td key={i}>—</td>;
              const node={name:r.name,label:labels[i],context};
              const pinned=pin?.context===context&&pin.label===node.label&&pin.name===r.name;
              return <td key={i} className="mp-cell" data-column={!!cell&&column===i} style={{background:color(item,metric,max)}}>
                <button aria-pressed={pinned} aria-label={labels[i]+' '+r.name+' '+metric+' '+display(item,metric)}
                  onPointerEnter={()=>preview(node)} onPointerLeave={()=>preview(undefined)} onFocus={()=>preview(node)} onBlur={()=>preview(undefined)}
                  onKeyDown={e=>{if(e.key==='Escape'){lock(undefined);preview(undefined)}}}
                  onClick={e=>{e.stopPropagation();select(r.name);preview(undefined);lock(pinned?undefined:node)}}>{display(item,metric)}</button>
              </td>
            })}
            <td>#{r.rank}</td><td>{percent(r.share)}</td><td>{percent(advanceRate(r.group))}</td>
          </tr>)}</tbody></table></div>
        <div className="mc-note">收盘按每日等权收益复合，成交额与占比按所选区间累计，变化对照前一等长区间。相对强度为减去全市场等权收益后的百分点。日内各列为开盘至该分钟累计值。{theme?'题材沿用机会策略行业篮子，非历史概念成分。':''}</div>
      </Frame>
    </>}
    <button className="mc-brief" onClick={()=>go({space:'strategy',view:'ai-diagnosis',task:finding?.id??''})}><b>机会策略 · 主线 {finding?.date}</b><span>{finding?.finding?.judgment??'当前时点暂无已归档主线判断'}</span><ChevronRight size={15}/></button>
  </>
}
