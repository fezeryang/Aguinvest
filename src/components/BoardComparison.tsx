import {useState} from 'react';
import {ArrowUpRight,Check,Columns3,Plus,Search,X} from 'lucide-react';
import {advance,amount,byNumber,pct,sectorChange,tone,type Period,type Sector} from '../core/boardView';
import {BoardDialog} from './BoardCharts';
import './boardComparison.css';

type Metric=Period|'turnover'|'advance';
const metrics=[
  [1,'单日涨跌'],[3,'3 日涨跌'],[5,'5 日涨跌'],['advance','上涨占比'],['turnover','成交额']
] as const;
const value=(s:Sector,m:Metric)=>m==='advance'?advance(s):m==='turnover'?s.totalTurnoverCny:sectorChange(s,m);
const format=(v:number|null,m:Metric)=>v==null?'—':m==='advance'?v.toFixed(1)+'%':m==='turnover'?amount(v)+' 亿':pct(v);
const storageKey='m01.compare.v1';
function previous(){
  try{
    const saved:unknown=JSON.parse(sessionStorage.getItem(storageKey)??'[]');
    return Array.isArray(saved)?saved.filter((x):x is string=>typeof x==='string').slice(0,4):[];
  }catch{return []}
}

export function BoardComparison({sectors,anchor,period,asOf,live,pick}:{
  sectors:Sector[];anchor?:string;period:Period;asOf:string;live:boolean;pick:(name:string)=>void;
}){
  const [shown,show]=useState(false);
  const [names,remember]=useState(previous);
  const [query,search]=useState('');
  const [metric,setMetric]=useState<Metric>(period);
  const shownMetrics=metrics.filter(([id])=>id!==3&&id!==5||!live&&sectors.some(s=>sectorChange(s,id)!=null));
  const key=shownMetrics.some(([id])=>id===metric)?metric:1;
  const ranked=[...sectors].sort(byNumber(s=>value(s,key),true));
  const selected=ranked.filter(s=>names.includes(s.industry));
  const include=(ids:string[])=>{
    remember(ids);
    try{sessionStorage.setItem(storageKey,JSON.stringify(ids))}catch{/* Storage may be disabled. */}
  };
  function start(){
    const initial=anchor??ranked[0]?.industry;
    if(!initial)return;
    const group=selected.map(s=>s.industry);
    include(group.length===4||group.includes(initial)?group:[initial,...group]);
    setMetric(period);search('');show(true);
  }
  const maximum=Math.max(0,...selected.map(s=>Math.abs(value(s,key)??0)))||1;
  const centered=typeof key==='number';
  const filtered=ranked.filter(s=>s.industry.toLowerCase().includes(query.toLowerCase().trim()));
  const jump=(name:string)=>{show(false);pick(name)};
  const toggle=(name:string)=>{
    if(names.includes(name))include(names.filter(n=>n!==name));
    else if(names.length<4)include([...names,name]);
  };
  return <>
    <button className="mb-link m01c-start" aria-label="行业对比" title="对比最多四个行业" onClick={start} disabled={!sectors.length}>
      <Columns3 size={14}/><span>对比</span>
    </button>
    {shown&&<BoardDialog title="行业对比" close={()=>show(false)}>
      <div className="m01c-shell">
        <aside>
          <div className="mb-search"><Search size={14}/><input aria-label="查找对比行业" placeholder="搜索行业" value={query}
            onChange={e=>search(e.target.value)} onKeyDown={e=>{
              if(e.nativeEvent.isComposing)return;
              if(e.key==='Enter'&&filtered[0])toggle(filtered[0].industry);
            }}/>
            {query&&<button aria-label="清空对比搜索" onClick={()=>search('')}><X size={14}/></button>}
          </div>
          <div className="m01c-count">已选 {names.length} / 4<button onClick={()=>{include([]);search('')}}>清空</button></div>
          <div className="m01c-choices">
            {filtered.map(s=>{
              const active=names.includes(s.industry);
              return <button key={s.industry} aria-pressed={active} disabled={!active&&names.length===4}
                aria-label={'对比 '+s.industry} onClick={()=>toggle(s.industry)}>
                {active?<Check size={14}/>:<Plus size={14}/>}{s.industry}
              </button>
            })}
            {!filtered.length&&<p>没有匹配行业</p>}
          </div>
        </aside>
        <div className="m01c-body">
          <div className="m01c-day"><strong>{asOf}</strong>行业等权 · 同一行情截面</div>
          <div className="mb-tabs">{shownMetrics.map(([id,label])=><button key={id} onClick={()=>setMetric(id)}
            aria-pressed={key===id}>{label}</button>)}</div>
          <div className="m01c-chart" aria-label="所选行业对比">
            {selected.map(s=>{
              const n=value(s,key);
              const width=n==null?0:Math.abs(n)/maximum*(centered?50:100);
              const color=centered?tone(n):'var(--accent)';
              return <button key={s.industry} className="m01c-bar" onClick={()=>jump(s.industry)} title="查看该行业的个股榜单">
                <span>{s.industry}</span>
                <i data-centered={centered}><em style={{width:width+'%',left:(centered?(n??0)<0?50-width:50:0)+'%',background:color}}/></i>
                <b style={{color}}>{format(n,key)}</b>
              </button>
            })}
            {!selected.length&&<p>从左侧选择要对照的行业。</p>}
          </div>
          <div className="m01c-matrix">
            <div><span>行业</span><span>上涨 / 总数</span>
              {shownMetrics.map(([id,label])=><button key={id} data-active={key===id} onClick={()=>setMetric(id)}>{label}{id==='turnover'?'(亿)':''}</button>)}
              <span/></div>
            {selected.map(s=><div key={s.industry}>
              <button onClick={()=>jump(s.industry)} className="mb-link">{s.industry}<ArrowUpRight size={12}/></button>
              <span>{s.advancingCount}/{s.stockCount}</span>
              {shownMetrics.map(([id])=>{
                const n=value(s,id);
                return <b key={id} data-active={key===id} style={{color:typeof id==='number'?tone(n):undefined}}>
                  {id==='turnover'?amount(n):format(n,id)}
                </b>
              })}
              <button className="mb-tool" aria-label={'移除 '+s.industry} onClick={()=>toggle(s.industry)}><X size={13}/></button>
            </div>)}
          </div>
          <small>点击行业名称查看个股。上涨占比和成交额均取单日数据。{live?'切换至收盘视图可对照 3 日、5 日涨跌。':shownMetrics.length<metrics.length?'此截面未提供的周期已隐藏。':''}</small>
        </div>
      </div>
    </BoardDialog>}
  </>
}
