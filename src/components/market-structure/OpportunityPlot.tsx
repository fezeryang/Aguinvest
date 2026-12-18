import React,{useState} from 'react';
import {color,pct,money,type StockActions} from './StrategyCharts';
import {type Equity,type Opportunity,type Point,mean} from '../../core/opportunity';
import {Star,ArrowUpRight} from 'lucide-react';

export function Segments({values,value,change,label}:{values:readonly string[];value:string;change:(v:string)=>void;label:string}){
  return <div className="op-segments" role="group" aria-label={label}>{values.map(v=><button key={v} aria-pressed={value===v} onClick={()=>change(v)}>{v}</button>)}</div>
}
export function Tint({n}:{n?:number|null}){return <b style={{color:color(n)}}>{pct(n)}</b>}
export function heat(n:number|null,max=5){
  return {background:'color-mix(in srgb,'+color(n)+' '+(n?Math.min(55,8+47*Math.abs(n)/max):6)+'%,var(--panel))'};
}
export function Track({values}:{values:(number|null)[]}){
  const peak=Math.max(.1,...values.map(x=>Math.abs(x??0)));
  return <svg aria-hidden="true" viewBox="0 0 100 32"><path d="M0 16H100" stroke="var(--line)"/>
    {values.map((x,i)=>x!=null&&<rect key={i} x={i*20+2} y={16-Math.max(0,x)*15/peak} width="16" height={Math.max(.7,Math.abs(x)*15/peak)} fill={color(x)}/>)}</svg>
}
export function Candles({x,dates}:{x:Equity;dates:string[]}){
  const [at,set]=useState(dates.length-1);
  const bars=x.days.filter((v):v is Point=>!!v);
  const hi=Math.max(...bars.map(v=>v.high)),lo=Math.min(...bars.map(v=>v.low)),volume=Math.max(1,...bars.map(v=>v.volume));
  const y=(n:number)=>18+90*(hi-n)/(hi-lo||1);
  const d=x.days[at];
  const changed=x.days.some((b,i)=>b&&x.days[i-1]&&Math.abs(b.pre-x.days[i-1]!.close)>.005);
  return <div className="op-candles">
    <div className="op-quote"><b>{dates[at].slice(5)}</b>{d?<><Tint n={d.pct}/><span>开 {d.open}</span><span>高 {d.high}</span><span>低 {d.low}</span><span>收 {d.close}</span><span>{(d.volume/10000).toFixed(2)} 万手</span><span>{(d.amount/1e8).toFixed(2)} 亿</span></>:'无当日成交记录'}</div>
    <svg viewBox="0 0 460 186" aria-label={x.name+' 五日价格与成交量'}>
      {[hi,(hi+lo)/2,lo].map((n,i)=><g key={i}><path d={'M49 '+(18+45*i)+'H456'} stroke="var(--line)" strokeDasharray="3 3"/><text x="44" y={22+i*45} textAnchor="end">{n.toFixed(2)}</text></g>)}
      <path d="M49 159H456" stroke="var(--line)"/><text x="42" y="150" textAnchor="end">量</text>
      {x.days.map((p,i)=>{
        const cx=90+i*81,c=p?color(p.close-p.open):'var(--muted)';
        return <g key={i} tabIndex={0} role="button" aria-pressed={i===at} aria-label={dates[i]+' '+pct(p?.pct)} onMouseEnter={()=>set(i)} onFocus={()=>set(i)} onClick={()=>set(i)}
          onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();const el=e.key==='ArrowLeft'?e.currentTarget.previousElementSibling:e.currentTarget.nextElementSibling;if(el?.tagName==='g')(el as SVGGElement).focus()}}}>
          <rect x={cx-38} y="3" width="76" height="182" rx="3" fill={at===i?'var(--accent-bg)':'transparent'}/>
          {p?<><path d={'M'+cx+' '+y(p.high)+'V'+y(p.low)} stroke={c} strokeWidth="1.6"/>
            <rect x={cx-13} y={y(Math.max(p.open,p.close))} width="26" height={Math.max(1.6,Math.abs(y(p.close)-y(p.open)))} fill={c}/>
            <rect x={cx-13} y={159-36*p.volume/volume} width="26" height={36*p.volume/volume} fill={color(p.pct)} opacity=".76"/>
          </>:<text x={cx} y="70" textAnchor="middle">缺失</text>}
          <text x={cx} y="177" textAnchor="middle">{dates[i].slice(5)}</text>
        </g>
      })}
    </svg>
    <small>不复权日线 · K 线按开收，量柱按日涨跌 · 移入或用方向键查看{changed?' · 参考昨收有变化，避免直接比较跨日价格':''}</small>
  </div>
}
export function Inspector({x,data,actions,industry}:{x:Equity;data:Opportunity;actions:StockActions;industry?:(v:string)=>void}){
  const selected=actions.watch.includes(x.symbol);
  const group=data.rows.filter(v=>v.industry===x.industry);
  const others=mean(group.filter(v=>v!==x).map(v=>v.pct));
  return <div className="op-inspector">
    <div className="st-tools"><strong>{x.name}</strong><small>{x.symbol}</small><Tint n={x.pct}/>
      {industry?<button onClick={()=>industry(x.industry)}>{x.industry} ↗</button>:<small>{x.industry}</small>}
      <button className="op-right" aria-pressed={selected} title="切换自选" aria-label={'切换自选 '+x.name} onClick={()=>actions.toggle(x.symbol)}><Star size={14} fill={selected?'currentColor':'none'}/></button>
      <button onClick={()=>actions.open(x.symbol)}>行情<ArrowUpRight size={13}/></button>
    </div>
    {(x.risk||x.ipo)&&<small className="st-warn">名称或状态提示{x.risk?'风险警示':'新股'}，请另核实当日交易制度。</small>}
    {x.days.at(-1)?.limits===null&&<small className="st-warn">当日没有可用的涨跌停价，保留涨跌幅排名，无法判定是否触板。</small>}
    <Candles x={x} dates={data.dates} key={x.symbol}/>
    <div className="op-stats">
      <span>3 日<Tint n={x.three}/></span><span>5 日<Tint n={x.five}/></span>
      <span>成交额<b>{money(x.amount)} 亿</b></span>
      <span>相对量<b>{x.ratio==null?'—':x.ratio+'×'}</b></span><span>换手率<b>{x.rate==null?'—':x.rate.toFixed(2)+'%'}</b></span>
      <span>较其余同行<b>{others==null||x.industry==='未分类'?'—':(x.pct-others).toFixed(2)+' 点'}</b></span>
    </div>
  </div>
}
