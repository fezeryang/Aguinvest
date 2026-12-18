import {useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowUpRight,Maximize2,Minimize2,X} from 'lucide-react';
import {advance,amount,byNumber,heatColor,members,pct,sectorChange,tone,treemap,type BoardData,type Period,type Sector} from '../core/boardView';
import {marketReturnBuckets} from '../core/marketReturnBuckets';
import type {Go} from './MarketBoard';

export function BoardDialog({title,close,children,side=false}:{title:string;close:()=>void;children:ReactNode;side?:boolean}){
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const node=ref.current!;
    node.showModal();
    return ()=>node.close();
  },[]);
  return <dialog ref={ref} className={'mb-dialog'+(side?' mb-drawer':'')} aria-label={title} onCancel={close}
    onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div><header><h2>{title}</h2><button className="mb-tool" onClick={close} aria-label="关闭"><X size={18}/></button></header>
      {children}</div>
  </dialog>
}

export function Expand({active,label,toggle}:{active:boolean;label:string;toggle:()=>void}){
  const name=active?'还原布局':'放大'+label;
  return <button className="mb-tool" title={name} aria-label={name} onClick={toggle}>
    {active?<Minimize2 size={15}/>:<Maximize2 size={15}/>}</button>
}

export function HeatMap({sectors,period,selected,pick,hovered,hover,zoom,expand}:{
  sectors:Sector[];period:Period;selected?:string;pick:(name:string)=>void;
  hovered?:string;hover:(name?:string)=>void;zoom:boolean;expand:()=>void;
}){
  const [limit,setLimit]=useState(20),[area,setArea]=useState('成交额');
  const [ratio,setRatio]=useState(3);
  const [tip,show]=useState<{name:string;left:number;top:number}>();
  const plot=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([{contentRect:r}])=>{
      if(r.height&&r.width)setRatio(r.width/r.height);
    });
    observer.observe(plot.current!);
    return ()=>observer.disconnect();
  },[]);
  const weight=(s:Sector)=>area==='家数'?s.stockCount:s.totalTurnoverCny;
  const ranked=sectors.filter(s=>weight(s)>0).sort(byNumber(weight,true));
  const equal=limit===0;
  const displayed=equal?ranked:ranked.slice(0,limit);
  const cells=equal?displayed.map(item=>({item,x:0,y:0,w:0,h:0})):treemap(displayed,weight,ratio);
  const active=tip&&displayed.find(v=>v.industry===tip.name);
  function preview(name:string,node:HTMLButtonElement){
    const r=node.getBoundingClientRect(),parent=plot.current!.getBoundingClientRect();
    const left=r.right+10+236<parent.right?r.right+10:r.left-246;
    show({name,left:Math.max(0,Math.min(left-parent.left,parent.width-236)),
      top:Math.max(0,Math.min(r.top-parent.top,parent.height-157))});
    hover(name);
  }
  function clear(){show(undefined);hover()}
  return <section className="mb-box mb-map">
    <header><h2>行业热力图</h2>
      <select aria-label="热力图范围" value={limit} onChange={e=>{clear();setLimit(+e.target.value)}}>
        {[12,20,40].map(n=><option key={n} value={n}>前 {n} 行业</option>)}<option value={0}>全部 {ranked.length} 行业</option></select>
      <select aria-label="热力图面积" value={area} onChange={e=>{clear();setArea(e.target.value)}}>
        {['成交额','家数'].map(v=><option key={v} value={v}>{equal?'排序':'面积'} · {v}</option>)}</select>
      <div className="mb-push"/>
      <span className="mb-scale" title="色阶按涨跌幅绝对值分档，分界为 0.3%、0.8%、1.5%、2.5%">跌
        {[-3,-2,-1,-.5,-.1,0,.1,.5,1,2,3].map(n=><i key={n} style={{background:heatColor(n)}}/>)}涨</span>
      <Expand active={zoom} label="热力图" toggle={expand}/>
    </header>
    <div className="mb-plot" ref={plot} onMouseLeave={clear}>
      <div className="mb-tiles" data-equal={equal} onScroll={clear}>
        {cells.map(({item:s,x,y,w,h})=>{
          const v=sectorChange(s,period);
          return <button key={s.industry} className="mb-cell" data-hot={hovered===s.industry} aria-pressed={selected===s.industry}
            aria-label={`${s.industry} ${pct(v)}，查看个股`} aria-controls="mb-movers"
            onFocus={e=>{if(e.target.matches(':focus-visible'))preview(s.industry,e.currentTarget)}}
            onBlur={clear} onMouseEnter={e=>preview(s.industry,e.currentTarget)} onMouseLeave={clear}
            onKeyDown={e=>{if(e.key==='Escape')clear()}} onClick={()=>{clear();pick(s.industry)}}
            style={{...(!equal?{left:x+'%',top:y+'%',width:w+'%',height:h+'%'}:{}),backgroundColor:heatColor(v)}}>
            <span>{s.industry}</span><b>{pct(v)}</b><small>{area==='成交额'?amount(s.totalTurnoverCny)+' 亿':s.stockCount+' 只'}</small>
          </button>
        })}
      </div>
      {!cells.length&&<p>当前没有可核验的行业数据</p>}
      {active&&tip&&<aside role="tooltip" className="mb-tip" style={{left:tip.left,top:tip.top}}>
        <strong>{active.industry}<b style={{color:tone(sectorChange(active,period))}}>{period}日 {pct(sectorChange(active,period))}</b></strong>
        <div>当日成交额<b>{amount(active.totalTurnoverCny)} 亿</b></div>
        <div>上涨 / 样本<b>{active.advancingCount} / {active.stockCount} · {advance(active).toFixed(1)}%</b></div>
        {[active.topGainers[0],active.topLosers[0]].map((m,i)=><div key={i}>{i?'领跌':'领涨'}　{m?.name??'—'}<b style={{color:tone(m?.pctChg)}}>{pct(m?.pctChg)}</b></div>)}
      </aside>}
    </div>
  </section>
}

const shortLabels=['≤−7','−5','−3','−1','<0','平','>0','+1','+3','+5','≥7'];
export function Breadth({data,asOf,go,pick,stats}:{data:BoardData;asOf:string;go:Go;pick:(sector:string)=>void;stats?:import('../core/marketObservation').Point}){
  const limits=stats&&!stats.estimate&&stats.markets.some(m=>m.covered)?stats.markets.reduce((a,m)=>[a[0]+m.up,a[1]+m.down],[0,0]):undefined;
  const [detail,open]=useState<string>(),[hover,inspect]=useState<string>();
  const b=data.marketBreadth,n=b.universeCount;
  const buckets=data.returnDistribution;
  const max=Math.max(1,...buckets.map(v=>v.count));
  const groups=[{id:'up',label:'上涨',count:b.advancingCount,tone:'up'},
    {id:'even',label:'平盘',count:b.flatCount,tone:'flat'},{id:'down',label:'下跌',count:b.decliningCount,tone:'down'}];
  const find=(key?:string)=>[...groups,...buckets].find(v=>v.id===key);
  const current=find(hover),active=find(detail);
  const matches=marketReturnBuckets.find(v=>v.id===detail)?.test;
  const sample=active?data.allSectors.flatMap(members).filter(m=>matches?matches(m.pctChg):
    detail==='up'?m.pctChg>0:detail==='down'?m.pctChg<0:m.pctChg===0)
    .sort(byNumber(v=>v.pctChg,active.tone!=='down')):[];
  const share=(count:number)=>n?(100*count/n).toFixed(1)+'%':'—';
  const color=(key:string)=>key==='flat'?'var(--muted)':`var(--${key})`;
  const actions=(v:{id:string;label:string;count:number})=>({
    'aria-label':`${v.label} · ${v.count} 只，占 ${share(v.count)}`,
    onMouseEnter:()=>inspect(v.id),onMouseLeave:()=>inspect(undefined),onFocus:()=>inspect(v.id),onBlur:()=>inspect(undefined),
    onClick:()=>open(v.id),
  });
  return <section className="mb-box mb-breadth">
    <header><h2>市场宽度</h2><span>单日涨跌分布</span><div className="mb-push"/>
      {current?<strong style={{color:color(current.tone)}}>{current.label} · {current.count} 只 · {share(current.count)}</strong>:
        <span>上涨占比 <b style={{color:tone(1)}}>{share(b.advancingCount)}</b></span>}</header>
    <div className="mb-count">{groups.map(g=><button key={g.id} {...actions(g)}>
      {g.label}<b style={{color:color(g.tone)}}>{g.count.toLocaleString()}</b></button>)}</div>
    <div className="mb-share">{groups.filter(g=>g.count>0).map(g=><button key={g.id} {...actions(g)}
      aria-label={'占比条 · '+g.label+' '+share(g.count)} data-hot={hover===g.id} style={{flex:g.count,background:color(g.tone)}}/>)}</div>
    <div className="mb-hist">{buckets.map((d,i)=><button key={d.id} {...actions(d)}
      data-hot={hover===d.id||d.tone===hover||d.tone==='flat'&&hover==='even'}>
      <i style={{height:d.count?`max(2px, ${d.count/max*76}%)`:0,background:color(d.tone)}}><em>{d.count}</em></i>
      <span>{shortLabels[i]??d.label}</span></button>)}</div>
    <div className="mb-summary"><div>成交额（亿）<b>{amount(b.totalTurnoverCny)}</b></div>
      <div>有效样本<b>{n.toLocaleString()}</b></div>
      <div>下跌占比<b>{share(b.decliningCount)}</b></div>
      {limits&&<button title="仅统计当日已核验上下限价的样本" onClick={()=>go({view:'sentiment'})}>涨停 / 跌停<b><span style={{color:tone(1)}}>{limits[0]}</span> / <span style={{color:tone(-1)}}>{limits[1]}</span></b></button>}
    </div>
    {active&&<BoardDialog title={'单日涨跌 · '+active.label} close={()=>open(undefined)}>
      <div className="mb-breakdown"><strong>{active.count.toLocaleString()} 只</strong> 占有效样本 {share(active.count)}
        <p>{asOf} · 下列为行业领涨领跌榜中命中的 {sample.length} 只，未覆盖全部成分股。</p></div>
      {sample.length>0&&<div className="mb-hits">{sample.map(v=><div key={v.symbol}>
        <button onClick={()=>{pick(v.industry);open(undefined)}}>{v.industry}</button>
        <button onClick={()=>go({space:'terminal',symbol:v.symbol,sector:v.industry})}>{v.name} <small>{v.symbol}</small> <ArrowUpRight size={13}/></button>
        <b style={{color:tone(v.pctChg)}}>{pct(v.pctChg)}</b></div>)}</div>}
      {!sample.length&&<p>当前领涨领跌榜没有该区间的个股。</p>}
    </BoardDialog>}
  </section>
}
