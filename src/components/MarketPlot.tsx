import {useId,useState,type PointerEvent} from 'react';
import {RotateCcw,Pin} from 'lucide-react';
import {closest,positions,strokes,valid,type Sample} from '../core/plotGeometry';
import {BoardDialog} from './BoardCharts';
import './marketPlot.css';

type Line={name:string;values:Sample[];color?:string};
const colors=['var(--accent)','var(--mc-blue)','var(--mc-teal)','var(--muted)'];
const percent=(x:number)=>x.toFixed(2)+'%';
const short=(x:string)=>/^\d{4}-\d\d-\d\d$/.test(x)?x.slice(5):x;
const ratio=(x:number)=>100*x+'%';
type PlotProps={labels:string[];lines:Line[];format?:(v:number)=>string;empty?:string;floor?:number;reference?:number|null;axisName?:string};
export function Plot(props:PlotProps){
  const {labels,lines}=props;
  return <Chart key={[labels[0],lines.map(l=>l.name).join('/'),props.axisName].join('|')} {...props}/>;
}
function Chart({labels,lines,format=percent,empty='暂无连续观测',floor,reference,axisName}:PlotProps){
  const id=useId().replaceAll(':','');
  const [hover,setHover]=useState<number>(),[pinned,pin]=useState<number>(),[anchor,drag]=useState<number>();
  const [range,zoom]=useState<[number,number]>(),[hidden,hide]=useState<string[]>([]);
  const all=lines.map((l,i)=>({...l,color:l.color??colors[i%colors.length]}));
  const enabled=all.filter(l=>l.values.some(valid));
  const visible=enabled.filter(l=>!hidden.includes(l.name));
  const show=visible.length?visible:enabled;
  const rows=labels.map((label,i)=>({label,i})).filter(({i})=>
    (!range||i>=range[0]&&i<=range[1])&&show.some(l=>valid(l.values[i])));
  if(!rows.length)return <p className="mc-placeholder">{empty}{range&&<button className="mb-link" onClick={()=>zoom(undefined)}>恢复全图</button>}</p>;
  const values=show.flatMap(l=>rows.map(r=>l.values[r.i]).filter(valid));
  const lo=Math.min(...values,floor??Infinity,reference??Infinity),hi=Math.max(...values,reference??-Infinity);
  const pad=(hi-lo)*.08||Math.abs(hi)*.002||1;
  const top=hi+pad,bottom=lo-pad;
  const y=(v:number)=>100*(top-v)/(top-bottom);
  const {times,xs,intraday}=positions(rows.map(r=>r.label),rows.map(r=>r.i));
  const paths=show.map(l=>({...l,...strokes(rows.map(r=>l.values[r.i]),times,xs.map(x=>x*1000),y)}));
  const length=rows.length,last=length-1;
  const cursor=anchor!=null?hover:pinned??hover;
  const at=Math.max(0,Math.min(cursor??last,last)),current=rows[at];
  const active=cursor!=null;
  const gaps=paths.some(l=>l.gaps);
  const detail=(l:Line)=>valid(l.values[current.i])?format(l.values[current.i]!):'—';
  const read=(e:PointerEvent<HTMLDivElement>)=>{
    const rect=e.currentTarget.getBoundingClientRect();
    return closest(xs,(e.clientX-rect.left)/rect.width);
  };
  function clear(){pin(undefined);setHover(undefined);drag(undefined)}
  function reset(){clear();zoom(undefined)}
  function toggle(name:string){
    if(hidden.includes(name))hide(hidden.filter(n=>n!==name));
    else if(show.length>1)hide([...hidden,name]);
    else return;
    reset();
  }
  const ticks=[0];
  const count=length>=12?4:2;
  for(let i=1;i<count;i++){
    const j=closest(xs,i/count);
    if(xs[j]-xs[ticks.at(-1)!]>.16&&xs[j]<.84)ticks.push(j);
  }
  if(last)ticks.push(last);
  const axis=[hi,lo];
  if(hi>lo)axis.splice(1,0,...[.75,.5,.25].map(n=>lo+n*(hi-lo)));
  const tickLabels=new Set<string>();
  return <div className="mc-chart" data-pinned={pinned!=null}>
    <div className="mc-legend">
      <time>{pinned!=null&&<Pin size={11}/>}{current.label}</time>
      {all.map(l=><button key={l.name} type="button" disabled={enabled.length<2||!l.values.some(valid)}
        aria-pressed={show.includes(l)} onClick={()=>toggle(l.name)} title={!l.values.some(valid)?'该序列无可用样本':'点击切换曲线'}>
        <i style={{background:l.color}}/>{l.name} <b>{show.includes(l)?detail(l):'—'}</b></button>)}
      {range&&<button className="mp-reset" onClick={reset}><RotateCcw size={12}/>全图</button>}
    </div>
    <div className="mc-plot" role="slider" aria-label={(axisName??show.map(l=>l.name).join('、'))+'走势'} tabIndex={0}
      aria-valuemin={1} aria-valuemax={length} aria-valuenow={at+1}
      aria-valuetext={current.label+' '+show.map(l=>l.name+' '+detail(l)).join(' ')}
      onKeyDown={e=>{
        const keys:Record<string,number>={ArrowRight:at+1,ArrowLeft:at-1,Home:0,End:last};
        if(Object.hasOwn(keys,e.key)){
          e.preventDefault();pin(Math.max(0,Math.min(last,keys[e.key])));
        }else if(e.key==='Enter'||e.key===' '){
          e.preventDefault();pin(pinned==null?at:undefined);
        }else if(e.key==='Escape'&&(range||pinned!=null)){
          e.stopPropagation();e.preventDefault();reset();
        }
      }}
      onPointerDown={e=>{
        if(e.button!==0)return;
        const i=read(e);drag(i);setHover(i);e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={e=>setHover(read(e))}
      onPointerUp={e=>{
        if(anchor==null||!rows[anchor]){clear();return}
        const i=read(e);
        if(Math.abs(i-anchor)>=2){
          zoom([rows[Math.min(anchor,i)].i,rows[Math.max(anchor,i)].i]);clear();
        }else{pin(pinned===i?undefined:i);setHover(i);drag(undefined)}
      }}
      onDoubleClick={reset} onPointerCancel={clear}
      onPointerLeave={()=>{if(anchor==null)setHover(undefined)}} onBlur={()=>{if(anchor==null)setHover(undefined)}}>
      {axis.map(v=>{
        const label=format(v);
        if(tickLabels.has(label))return null;
        tickLabels.add(label);
        return <span key={label} className="mp-grid" style={{top:y(v)+'%'}}><small>{label}</small></span>
      })}
      {valid(reference)&&<span className="mp-ref" style={{top:y(reference)+'%'}}><small>昨收 {format(reference)}</small></span>}
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        {paths.map(l=><g key={l.name} style={{color:l.color}}>
          {paths.length===1&&!gaps&&<><defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".21"/><stop offset="100%" stopColor="currentColor" stopOpacity=".018"/>
          </linearGradient></defs><path d={l.area} fill={'url(#'+id+')'}/></>}
          <path d={l.line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
          {l.gaps&&<path className="mp-gap" d={l.gaps} fill="none" stroke="currentColor" strokeDasharray="4 4" strokeWidth="1.45" opacity=".7" vectorEffect="non-scaling-stroke"/>}
        </g>)}
      </svg>
      {anchor!=null&&rows[anchor]&&<div className="mp-selection" style={{left:ratio(Math.min(xs[anchor],xs[at])),width:ratio(Math.abs(xs[anchor]-xs[at]))}}/>}
      {active&&<div className="mp-cross" style={{left:ratio(xs[at])}}/>}
      {paths.map(l=>l.points.map(j=>(length<=40||j===last||at===j||times[j]-times[j-1]>1||times[j+1]-times[j]>1)&&
        <i key={l.name+j} className="mp-dot" data-focus={at===j} style={{left:ratio(xs[j]),top:y(l.values[rows[j].i]!)+'%',color:l.color}}/>))}
      {active&&<div className="mp-pop" data-side={xs[at]>.5?'left':'right'} style={{left:ratio(xs[at])}}>
        <strong>{current.label}{pinned!=null?' · 已锁定':''}</strong>
        {show.map(l=><div key={l.name}><span><i style={{background:l.color}}/>{l.name}</span><b>{detail(l)}</b></div>)}
        {!!reference&&valid(show[0].values[current.i])&&<div>较昨收<b>{((show[0].values[current.i]!/reference-1)*100).toFixed(2)}%</b></div>}
      </div>}
      {ticks.map(i=><small className="mp-tick" key={i} style={{left:ratio(xs[i]),transform:'translateX('+(length===1?-50:i===0?0:i===last?-100:-50)+'%)'}}>{short(rows[i].label)}</small>)}
    </div>
    <div className="mp-caption">{gaps?<span><i/> 虚线跨越缺报，仅连接实测点</span>:<span>{intraday?'分钟观测':axisName}</span>}
      <span>{pinned!=null?'再点解锁 · 方向键移点':range?'双击恢复全图':'点击锁定 · 拖选放大'}</span></div>
  </div>
}

export function Spark({values,color,labels}:{values:Sample[];color?:string;labels?:string[]}){
  const nums=values.filter(valid);
  if(nums.length<2)return null;
  const lo=Math.min(...nums),hi=Math.max(...nums);
  const {times,xs}=positions(labels?.length===values.length?labels:values.map((_,i)=>String(i)));
  const {line,gaps}=strokes(values,times,xs.map(x=>1+x*74),v=>hi===lo?11:20-(v-lo)*18/(hi-lo));
  return <svg viewBox="0 0 76 22" aria-hidden="true" className="mc-spark" preserveAspectRatio="none" style={{color:color??'var(--accent)'}}>
    <path d={line} stroke="currentColor" strokeWidth="1.6" fill="none" vectorEffect="non-scaling-stroke"/>
    {gaps&&<path d={gaps} stroke="currentColor" strokeDasharray="2 2" fill="none"/>}</svg>
}

export function TrendButton({name,labels,values,format=percent,meter}:{meter?:number;name:string;labels:string[];values:Sample[];format?:(v:number)=>string}){
  const [open,set]=useState(false),[index,hover]=useState<number>();
  if(values.filter(valid).length<2)return <>{meter!=null&&<span className="mp-meter"><i style={{width:meter+'%'}}/></span>}<span>—</span></>;
  return <>
    {meter!=null&&<button className="mp-meter" aria-label={'展开'+name} onClick={()=>set(true)}><i style={{width:meter+'%'}}/></button>}
    <button className="mp-mini" aria-label={'查看'+name+'趋势'} onClick={()=>set(true)} onPointerLeave={()=>hover(undefined)}
      onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect();hover(closest(positions(labels).xs,(e.clientX-r.left)/r.width))}}>
      <Spark values={values} labels={labels}/>
      {index!=null&&labels[index]&&<span>{short(labels[index])}　{valid(values[index])?format(values[index]!):'—'}</span>}
    </button>
    {open&&<BoardDialog title={name} close={()=>{set(false);hover(undefined)}}><div className="mp-expanded">
      <Plot {...{labels,format}} lines={[{name,values}]}/></div></BoardDialog>}
  </>
}
