import {checkedSectors,chapterStocks,sourceName,verifiedPaths} from '../../core/reportFacts';
import React, { useState } from 'react';
import { ArrowUpRight, Expand, FileSearch } from 'lucide-react';
import type { Finding, StrategyResearch } from '../../core/strategyResearch';
import { pct, color } from './StrategyCharts';

type Props={
  preferred?:string;chooseCandidate?:(symbol:string)=>void;packet:StrategyResearch;finding?:Finding;inspect:(id:string)=>void;openStock:(code:string)=>void;expand?:()=>void;
};
const metrics={day:'当日',three:'3 日',five:'5 日',breadth:'上涨率'} as const;
const labels=['市场','题材','行业','个股'] as const;
type Group=typeof labels[number];

export function ReportCharts({packet:r,finding:f,inspect,openStock,expand,preferred,chooseCandidate}:Props){
  const baskets=r.study?.baskets.filter(b=>b.days.length)??[];
  const hasThemes=baskets.length>0;
  const [mode,change]=useState<Group>(f?.topic==='市场与双环'?'市场':hasThemes&&f?.topic==='题材与催化'?'题材':f&&['领涨榜','领跌榜','龙头与梯队'].includes(f.topic)?'个股':'行业');
  const [metric,set]=useState<keyof typeof metrics>('day');
  const [id,select]=useState(f?.topic==='龙头与梯队'?preferred??'':'');
  const [day,focusDay]=useState(-1);
  const [rank,showRank]=useState(false);
  const [direction,changeDirection]=useState(f?.topic==='领跌榜'?'下跌':f?.topic==='领涨榜'?'上涨':'全部');
  const [only,restrict]=useState(true);
  const ids=new Set(f?.evidence??[]);
  const choices=baskets.filter(b=>!only||ids.has(b.id)).sort((a,b)=>Number(ids.has(b.id))-Number(ids.has(a.id)));
  const theme=choices.find(x=>x.id===id)??choices.find(x=>x.id===(r.theme||f?.evidence.find(x=>x[0]==='T')))??choices[0];
  const tick=theme?.days[day]??theme?.days.at(-1);
  const verified=checkedSectors(r);
  const rows=verified.filter(s=>!only||ids.has(s.id)).sort((a,b)=>(b[metric]??-Infinity)-(a[metric]??-Infinity));
  const universe=f?chapterStocks(r,f):[];
  const moves=universe.filter(x=>direction==='全部'||(direction==='上涨'?x.day>0:x.day<0));
  const selected=rows.find(x=>x.id===id)??rows.find(x=>x.id===f?.evidence.find(k=>/^S\d+$/.test(k)))??rows[0];
  const move=moves.find(x=>x.symbol===id)??moves[0];
  const band=r.limits?.rows.find(x=>x.symbol===move?.symbol);
  const paths=verifiedPaths(r);
  const path=paths?.stocks.find(x=>x.symbol===move?.symbol&&x.name===move?.name&&x.amount.at(-1)===move?.amount&&
    Math.abs((x.pct.at(-1)??Infinity)-move.day)<.00501);
  function chooseMove(symbol:string){
    select(symbol);
    if(f?.topic==='龙头与梯队'&&r.candidateReviews?.some(x=>x.symbol===symbol))chooseCandidate?.(symbol);
  }
  const [metricPath,pathSelect]=useState('涨跌幅');
  const values=mode==='行业'?rows.map(x=>x[metric]):mode==='个股'?universe.map(x=>x.day):choices.map(x=>x.days.at(-1)?.average);
  const max=Math.max(1,...values.map(v=>Math.abs(v??0)));
  const source=mode==='行业'?selected?.id:mode==='题材'?theme?.id:move?.source;
  const sourceRow=r.sources.find(x=>x.id===source);
  const bar=(v?:number|null)=><><span className="sr-bar"><i style={{width:100*Math.abs(v??0)/max+'%',background:color(v)}}/></span>
    <span className="sr-num" style={{color:color(v)}}>{pct(v)}</span></>;
  return <div className="sr-graph">
    <header><h3>研究时点图表</h3>
      {labels.map(x=>(x!=='题材'||hasThemes)&&<button key={x} aria-pressed={mode===x} onClick={()=>{change(x);select(x==='个股'&&f?.topic==='龙头与梯队'?preferred??'':'');focusDay(-1);restrict(true)}}>{x}</button>)}
      {expand&&<button title="展开图表对照" aria-label="展开图表对照" onClick={expand}><Expand size={15}/></button>}
    </header>
    <div className="sr-settings">
      {mode==='题材'&&<><button aria-pressed={!rank} onClick={()=>showRank(false)}>涨幅</button><button aria-pressed={rank} onClick={()=>showRank(true)}>名次</button></>}
      {mode==='个股'&&['全部','上涨','下跌'].map(k=><button key={k} aria-pressed={direction===k} onClick={()=>{changeDirection(k);select(k==='全部'&&preferred?preferred:'')}}>{k}</button>)}
      {mode==='行业'&&(Object.keys(metrics) as (keyof typeof metrics)[]).map(k=><button key={k} aria-pressed={metric===k} onClick={()=>set(k)}>{metrics[k]}</button>)}
      {(mode==='题材'||mode==='行业')&&<label><input type="checkbox" checked={only} onChange={e=>{restrict(e.target.checked);focusDay(-1)}}/>仅本节材料</label>}
    </div>
    {mode==='行业'&&verified.length!==r.industries.length&&<p className="st-warn">{r.industries.length-verified.length} 个行业无法与原始输入核对，已隐藏。</p>}
    {mode==='市场'?<MarketChart packet={r} inspect={inspect}/>:<div className="sr-graph-body">
      <div className="sr-chart-readout" aria-live="polite">
        {mode==='题材'&&theme&&tick?<><h4>{theme.name}<span>{tick.date} · 第 {tick.rank} 名</span></h4>
          <div className="sr-columns" role="group" aria-label="题材逐日数据">
            {theme.days.map((x,i)=>{
              const high=Math.max(.01,...theme.days.map(d=>Math.abs(d.average)));
              const h=rank?100*(baskets.length-x.rank+1)/baskets.length:Math.abs(x.average)*49/high;
              return <button key={x.date} aria-label={x.date+' '+theme.name+' '+pct(x.average)+' 第'+x.rank+'名'}
                aria-pressed={x===tick} onClick={()=>focusDay(i)}
                onKeyDown={e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault(); const next=e.key==='ArrowLeft'?e.currentTarget.previousElementSibling:e.currentTarget.nextElementSibling;if(next instanceof HTMLButtonElement){next.focus();next.click()}}}}>
                <b style={{color:rank?'var(--accent)':color(x.average)}}>{rank?'#'+x.rank:pct(x.average)}</b>
                <span className="sr-column" data-rank={rank}><i style={{height:h+'%',bottom:rank?'0':x.average<0?50-h+'%':'50%',background:rank?'var(--accent)':color(x.average)}}/></span>
                {x.date.slice(5)}
              </button>
            })}
          </div>
          <p>上涨 {tick.advance} / {tick.count} 家　成交 {tick.amount.toFixed(2)} 亿</p>
        </>:mode==='行业'&&selected?<><h4>{selected.name}<span>上涨率 {selected.breadth}%</span></h4>
          <div className="sr-snapshot">{(['day','three','five'] as const).map(k=><div key={k}>{metrics[k]}<b style={{color:color(selected[k])}}>{pct(selected[k])}</b></div>)}</div>
        </>:mode==='个股'&&move?<><h4>{move.name}<span>{move.symbol}</span></h4>
          <p>收盘涨跌 <b style={{color:color(move.day)}}>{pct(move.day)}</b>　成交 {move.amount.toFixed(3)} 亿</p>
          <p>{move.industry}　3 日 {pct(move.three)}　5 日 {pct(move.five)}</p>
          {band&&<div className="op-fact">收盘 {band.close} 元 · 涨停价 {band.upper??'缺失'} {band.upper==null?'':'元'} · {band.streak==null?'未确认':band.streak===0?'未涨停':band.streak===1?'窗口内首板':'连续涨停 '+band.streak+' 日'}</div>}
          {r.paths?.stocks.some(x=>x.symbol===move.symbol)&&!path&&<p className="st-warn">无法核对逐日材料，已隐藏曲线。</p>}
          {preferred&&f?.topic==='龙头与梯队'&&preferred!==move.symbol&&<small>当前查看同行对照，逐股判断仍对应上方所选候选。</small>}
          {paths&&path&&<div className="op-path">
            <div className="st-tools">{['涨跌幅','成交额'].map(v=><button key={v} aria-pressed={metricPath===v} onClick={()=>pathSelect(v)}>{v}</button>)}
              <small>行业成交第 {path.cashRank} 名</small></div>
            <div className="op-points">{paths.dates.map((d,i)=>{
              const n=metricPath==='涨跌幅'?path.pct[i]:path.amount[i];
              const avg=paths.averages[i];
              const max=Math.max(1,...(metricPath==='涨跌幅'?[...path.pct,...paths.averages]:path.amount).map(n=>Math.abs(n??0)));
              const bar=(v:number|null,fill:string)=>v!=null&&<i style={{height:Math.max(.7,48*Math.abs(v)/max)+'%',bottom:(v>0?50:50+48*v/max)+'%',background:fill}}/>;
              return <button key={d} onClick={()=>inspect('K')} title={d+' '+move.name+' '+pct(path.pct[i])+' · '+(path.amount[i]==null?'缺成交额':path.amount[i]+'亿')+' · 行业 '+pct(avg)}>
                <b>{metricPath==='涨跌幅'?pct(n):n==null?'—':n.toFixed(3)}</b>
                <span>{bar(n,color(path.pct[i]))}{metricPath==='涨跌幅'&&bar(avg,'var(--muted)')}</span>
                <small>{d.slice(5)}</small>
              </button>})}
            </div>
            <small>{metricPath==='涨跌幅'?'彩色为个股，灰色为行业等权。':'成交额单位为亿元，颜色随涨跌。'}点击核对逐日材料。</small>
          </div>}
          <button onClick={()=>openStock(move.symbol)}>打开当前行情 <ArrowUpRight size={15}/></button>
        </>:mode==='个股'?<p>本节所选方向没有可核对的证券行情。</p>:only?<p>本节没有直接引用的{mode}样本。 <button onClick={()=>restrict(false)}>查看全部{mode}</button></p>:<p>当前范围没有可对照的样本。</p>}
        {source&&r.sources.some(x=>x.id===source)&&<button onClick={()=>inspect(source)}><FileSearch size={15}/>{sourceRow&&sourceName(sourceRow)} · 查看原始材料</button>}
      </div>
      <div>
        <div className="sr-list-caption">{mode==='题材'?'题材代理 · 末日涨幅':mode==='行业'?'行业 · '+metrics[metric]:'本节冻结样本 · 日涨跌幅'}</div>
        <div className="sr-bars" key={mode+metric+direction+only}>
          {mode==='题材'?choices.map(x=><button key={x.id} aria-pressed={theme===x} onClick={()=>{select(x.id);focusDay(-1)}}><span>{x.name}</span>{bar(x.days.at(-1)?.average)}</button>):
          mode==='行业'?rows.map(x=><button key={x.id} aria-pressed={selected===x} onClick={()=>select(x.id)}><span>{x.name}</span>{bar(x[metric])}</button>):
          moves.map(x=><button key={x.symbol} aria-pressed={move===x} onClick={()=>chooseMove(x.symbol)}><span>{x.name}</span>{bar(x.day)}</button>)}
        </div>
      </div>
    </div>}
  </div>;
}

function MarketChart({packet,inspect}:Pick<Props,'packet'|'inspect'>){
  function json(id:string){
    const raw=packet.sources.find(s=>s.id===id)?.details.split('\n').find(x=>x.startsWith('{'));
    try{return JSON.parse(raw??'{}')}catch{return {}}
  }
  const m=json('M'),d=json('D');
  const rows=[[packet.protocol&&packet.limits?'前日涨停':'前日估算涨停',d.prevLimitUpNextDayAvgPct,d.prevLimitUpCount],['前日涨幅前 20',d.prevTop20NextDayAvgPct,d.prevTop20SampleCount],['前日跌幅前 20',d.prevBottom20NextDayAvgPct,d.prevBottom20SampleCount]];
  const peak=Math.max(.01,...rows.map(x=>Math.abs(x[1]??0)));
  return <div className="op-flow">
    {m.universeCount>0&&<><button onClick={()=>inspect('M')}>上涨 {m.advancingCount}　平盘 {m.flatCount}　下跌 {m.decliningCount}</button>
      <div className="st-width">{[m.advancingCount,m.flatCount,m.decliningCount].map((n,i)=><i key={i} style={{background:color(1-i),flexGrow:n}}/>)}</div></>}
    {packet.limits&&<div className="op-fact">逐日限价核算 · 涨停 {packet.limits.up}　跌停 {packet.limits.down}　日线触及涨停未封 {packet.limits.broken}<br/><small>覆盖 {packet.limits.covered} / {packet.limits.total} · Tushare stk_limit</small></div>}
    <small>次日平均涨跌幅 · 点选查看原始输入</small>
    <div className="sr-bars">{rows.map(([label,n,count])=>count!=null&&<button key={label} onClick={()=>inspect('D')}>
      <span>{label} · {count} 只</span><i className="sr-bar"><i style={{width:100*Math.abs(n??0)/peak+'%',background:color(n)}}/></i><b style={{color:color(n)}}>{pct(n)}</b>
    </button>)}</div>
  </div>
}
