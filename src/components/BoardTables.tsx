import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ArrowDown,ArrowUp,ArrowUpRight,ChevronsUpDown,ChevronDown,GripVertical,Search,Star,X} from 'lucide-react';
import {advance,amount,byNumber,members,moveChange,pct,sectorChange,tone,type Mover,type Sector,type Period} from '../core/boardView';
import type {Go} from './MarketBoard';
import {Expand} from './BoardCharts';
import {BoardComparison} from './BoardComparison';

type Sort={key:string;desc:boolean};
function SortLabel({label,id,sort,set}:{label:string;id:string;sort:Sort;set:(s:Sort)=>void}){
  const current=sort.key===id;
  const Icon=current?sort.desc?ArrowDown:ArrowUp:ChevronsUpDown;
  return <button className="mb-sort" data-active={current} onClick={()=>set({key:id,desc:!current||!sort.desc})}
    aria-label={label+(current?(sort.desc?'，当前降序':'，当前升序'):'，排序')}>{label}<Icon size={12}/></button>
}
function SearchBox({label,value,input,choose}:{label:string;value:string;input:(v:string)=>void;choose?:()=>void}){
  return <div className="mb-search"><Search size={14}/><input aria-label={label} placeholder={label}
    value={value} onChange={e=>input(e.target.value)}
    onKeyDown={e=>{if(e.nativeEvent.isComposing)return;
      if(e.key==='Escape'&&value){e.stopPropagation();input('')}
      if(e.key==='Enter')choose?.()}}/>
    {value&&<button aria-label={'清空'+label} onClick={()=>input('')}><X size={13}/></button>}</div>
}

export function BoardTables({sectors,selected,selection,period,pick,hover,hovered,watch,toggle,go,asOf,live,zoom,expand}:{
  selection:number;
  sectors:Sector[];selected?:Sector;period:Period;pick:(name:string)=>void;hover:(v?:string)=>void;hovered?:string;
  watch:Set<string>;toggle:(v:string)=>void;go:Go;asOf:string;live:boolean;zoom:boolean;expand:()=>void;
}){
  const [term,search]=useState(''),[sort,set]=useState<Sort>({key:'pct',desc:true});
  const [split,resize]=useState(()=>{
    try{
      const saved=Number(localStorage.getItem('m01.split'));
      if(saved>=40&&saved<=60)return saved;
    }catch{/* Use default width without storage. */}
    return 49;
  });
  useEffect(()=>{
    const timer=window.setTimeout(()=>{
      try{localStorage.setItem('m01.split',String(split))}catch{/* The divider still works for this view. */}
    },150);
    return ()=>window.clearTimeout(timer);
  },[split]);
  const panel=useRef<HTMLDivElement>(null),rows=useRef<HTMLDivElement>(null);
  const change=(v:Sector)=>sectorChange(v,period);
  const read=(v:Sector)=>sort.key==='amount'?v.totalTurnoverCny:sort.key==='adv'?advance(v):change(v);
  const sorted=[...sectors].sort(byNumber(read,sort.desc));
  const filtered=sorted.filter(v=>v.industry.toLowerCase().includes(term.trim().toLowerCase()));
  const industry=selected?.industry;
  const adjust=(value:number)=>resize(Math.min(60,Math.max(40,Math.round(value))));
  const reset=(s:Sort)=>{set(s);rows.current?.scrollTo(0,0)};
  const choose=(name:string)=>{search('');pick(name)};
  useLayoutEffect(()=>{search('')},[industry,selection]);
  useLayoutEffect(()=>{
    const parent=rows.current;
    if(!parent||term)return;
    const reveal=()=>{
      const row=parent.querySelector<HTMLElement>('[aria-pressed=true]');
      if(!row||!row.offsetHeight)return;
      const offset=row.getBoundingClientRect().top-parent.getBoundingClientRect().top;
      if(offset<0||offset+row.offsetHeight>parent.clientHeight)
        parent.scrollTop+=offset-Math.floor(parent.clientHeight/row.offsetHeight/2)*row.offsetHeight;
    };
    reveal();
    const observer=new ResizeObserver(reveal);
    observer.observe(parent);
    return ()=>observer.disconnect();
  },[industry,term,zoom,period,selection]);
  return <div className="mb-bottom" ref={panel} style={{gridTemplateColumns:`minmax(0, ${split}fr) 12px minmax(0, ${100-split}fr)`}}>
    <section className="mb-box mb-rank">
      <header><h2>行业轮动</h2><span>{filtered.length}</span>
        <SearchBox label="搜行业" value={term} input={v=>{search(v);rows.current?.scrollTo(0,0)}} choose={()=>filtered[0]&&choose(filtered[0].industry)}/>
        <div className="mb-push"/>
        <div className="mb-tabs">{['涨幅','跌幅','成交额'].map((name,i)=><button key={name}
          aria-pressed={i===2?sort.key==='amount'&&sort.desc:sort.key==='pct'&&sort.desc===(i===0)}
          onClick={()=>reset({key:i===2?'amount':'pct',desc:i!==1})}>{name}</button>)}</div>
        <BoardComparison anchor={industry} {...{sectors,period,asOf,live,pick}}/>
        <Expand active={zoom} label="行业与个股" toggle={expand}/>
      </header>
      <div className="mb-row mb-label"><span>排名　行业</span>
        <SortLabel id="pct" label={period===1?'日涨跌幅':period+'日涨跌'} sort={sort} set={reset}/>
        <SortLabel id="adv" label="上涨 / 总数" sort={sort} set={reset}/>
        <SortLabel id="amount" label="成交额(亿)" sort={sort} set={reset}/>
        <span className="mb-leader">当日领涨</span></div>
      <div className="mb-rows" ref={rows} onMouseLeave={()=>hover()}>
        {filtered.map((s,i)=>{
          const first=s.topGainers[0],v=change(s);
          return <button className="mb-row" key={s.industry} data-hot={hovered===s.industry} aria-pressed={s.industry===industry}
            aria-controls="mb-movers" onClick={()=>choose(s.industry)}
            onMouseEnter={()=>hover(s.industry)} onFocus={()=>hover(s.industry)} onBlur={()=>hover()}
            onKeyDown={e=>{
              const index=e.key==='ArrowDown'?i+1:e.key==='ArrowUp'?i-1:e.key==='Home'?0:e.key==='End'?filtered.length-1:null;
              if(index===null)return;
              e.preventDefault();
              if(filtered[index]){
                (rows.current?.children[index] as HTMLElement)?.focus({preventScroll:true});
                pick(filtered[index].industry);
              }
            }}>
            <span><small>{String(term?sorted.indexOf(s)+1:i+1).padStart(2,'0')}</small>{s.industry}</span>
            <b style={{color:tone(v)}}>{pct(v)}</b>
            <span className="mb-rate" title={'单日上涨比例 '+advance(s).toFixed(1)+'%'}><i><em style={{width:advance(s)+'%'}}/></i>{s.advancingCount}<small>/{s.stockCount}</small></span>
            <span>{amount(s.totalTurnoverCny)}</span><span className="mb-leader">{first?.name??'—'}</span>
          </button>
        })}
        {!filtered.length&&<p>没有匹配的行业</p>}
      </div>
    </section>
    <div className="mb-handle" role="separator" aria-label="调整行业与个股宽度" aria-orientation="vertical" tabIndex={0}
      aria-valuenow={split} aria-valuemin={40} aria-valuemax={60} title="拖动调整分栏，双击复位"
      onDoubleClick={()=>resize(49)} onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)){
        const r=panel.current!.getBoundingClientRect();adjust(100*(e.clientX-r.left)/r.width);
      }}}
      onKeyDown={e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
        e.preventDefault();adjust(e.key==='Home'?40:e.key==='End'?60:split+(e.key==='ArrowLeft'?-2:2));
      }}}><GripVertical size={13}/></div>
    <Stocks key={industry} {...{selected,period,watch,toggle,go,asOf,live,zoom,expand}}/>
  </div>
}

function Stocks({selected:s,period,watch,toggle,go,asOf,live,zoom,expand}:{
  selected?:Sector;period:Period;watch:Set<string>;toggle:(v:string)=>void;go:Go;asOf:string;live:boolean;zoom:boolean;expand:()=>void;
}){
  const [filter,changeFilter]=useState('双榜'),[term,search]=useState(''),[opened,open]=useState('');
  const [sort,set]=useState<Sort>({key:'pct',desc:true});
  const scroller=useRef<HTMLDivElement>(null);
  function reset(next:Sort){set(next);scroller.current?.scrollTo(0,0)}
  const all=s?members(s):[];
  const list=all.filter(v=>(filter==='双榜'||(filter==='领涨'?v.pctChg>0:v.pctChg<0))&&
    (v.name+v.symbol).toLowerCase().includes(term.toLowerCase().trim()))
    .sort(byNumber(v=>sort.key==='price'?v.close:sort.key==='amount'?v.turnoverCny:sort.key==='period'?moveChange(v,period):v.pctChg,sort.desc));
  const terminal=(v:Mover)=>go({space:'terminal',symbol:v.symbol,sector:v.industry});
  const change=s?sectorChange(s,period):null;
  const dayTitle=period===1?(live?'源时间':'成交占比'):period+'日涨跌';
  return <section className="mb-box mb-move" id="mb-movers" aria-labelledby="mb-industry">
    <header><h2 id="mb-industry" aria-live="polite">{s?.industry??'行业'} · 个股</h2>
      <b title={period+'日行业等权涨跌幅'} style={{color:tone(change)}}>{pct(change)}</b>
      {s&&<span className="mb-sample" title={`领涨领跌榜当前 ${list.length} 只，行业样本 ${s.stockCount} 只，成交 ${amount(s.totalTurnoverCny)} 亿`}>
        榜单 {list.length} / 行业 {s.stockCount}</span>}
      <div className="mb-push"/>
      <div className="mb-tabs">{['双榜','领涨','领跌'].map(v=><button key={v} aria-pressed={filter===v} onClick={()=>{
        changeFilter(v);reset({key:'pct',desc:v!=='领跌'});open('');
      }}>{v}</button>)}</div>
      {s&&<button className="mb-link" title="查看行业详情" onClick={()=>go({space:'strategy',sector:s.industry,view:'sector-detail'})}>详情 <ArrowUpRight size={13}/></button>}
      <Expand active={zoom} label="双表" toggle={expand}/>
    </header>
    <div className="mb-stock mb-label">
      <SearchBox label="搜名称或代码" value={term} input={v=>{search(v);scroller.current?.scrollTo(0,0)}} choose={()=>list[0]&&open(list[0].symbol)}/>
      <SortLabel id="price" label={live?'最新价':'收盘价'} sort={sort} set={reset}/>
      <SortLabel id="pct" label="日涨跌" sort={sort} set={reset}/>
      <SortLabel id="amount" label="成交额(亿)" sort={sort} set={reset}/>
      <span className="mb-extra">{period===1?dayTitle:<SortLabel id="period" label={dayTitle} sort={sort} set={reset}/>}</span><span>自选</span></div>
    <div className="mb-scroll" ref={scroller}>
      {s&&list.map(v=>{
        const expanded=opened===v.symbol;
        const time='eventTime' in v?v.eventTime.slice(11,19):asOf;
        const share=s.totalTurnoverCny>0?(100*v.turnoverCny/s.totalTurnoverCny).toFixed(1)+'%':'—';
        return <div className="mb-stock-row" key={v.symbol}>
          <div className="mb-stock">
            <button className="mb-name" onClick={()=>terminal(v)} title={'打开行情终端 · '+v.name+' '+v.symbol}>
              <span>{v.name}</span><small>{v.symbol.slice(0,6)}</small><ArrowUpRight size={13}/></button>
            <button className="mb-values" aria-expanded={expanded} aria-label={'查看'+v.name+'对比'} title="展开个股与行业对比"
              onClick={e=>{
                const row=e.currentTarget.closest('.mb-stock-row');
                open(expanded?'':v.symbol);
                if(!expanded)requestAnimationFrame(()=>row?.scrollIntoView({block:'nearest'}));
              }}>
              <b>{Number.isFinite(v.close)?v.close.toFixed(2):'—'}</b>
              <b style={{color:tone(v.pctChg)}}>{pct(v.pctChg)}</b><span>{amount(v.turnoverCny)}</span>
              <span className="mb-extra" style={{color:period===1?undefined:tone(moveChange(v,period))}}>{period===1?live?time:share:pct(moveChange(v,period))}</span>
              <ChevronDown size={13}/></button>
            <button className="mb-star" onClick={()=>toggle(v.symbol)} aria-label={'切换自选 '+v.name} aria-pressed={watch.has(v.symbol)}><Star size={15}/></button>
          </div>
          {expanded&&<div className="mb-compare">
            <div>个股单日 <b style={{color:tone(v.pctChg)}}>{pct(v.pctChg)}</b></div>
            <div>行业单日 <b style={{color:tone(s.avgPctChg)}}>{pct(s.avgPctChg)}</b></div>
            <div>相差 <b>{(v.pctChg-s.avgPctChg).toFixed(2)} 个百分点</b></div>
            <div>行业成交占比 <b>{share}</b></div><span>{asOf}{live?' · '+time:''}</span>
            {period>1&&<div>{period}日涨跌 <b style={{color:tone(moveChange(v,period))}}>{pct(moveChange(v,period))}</b></div>}
            <button className="mb-link" onClick={()=>terminal(v)}>行情终端 <ArrowUpRight size={13}/></button>
          </div>}
        </div>
      })}
      {!list.length&&<p>{s?'当前榜单中没有匹配个股':'当前截面未覆盖该行业，请重新选择'}</p>}
    </div>
  </section>
}
