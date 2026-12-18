import {useState,useRef} from 'react';
import type {Bar} from '../../core/terminalStudies';
import type {TerminalRange} from '../../core/terminalChart';
import {timeOf,type Plot} from './ChartSurface';
import type {Sketch,Point} from './chartPrefs';

export type DrawingProps={
  tool:string;objects:Sketch[];active:string;range?:TerminalRange;stages:TerminalRange[];
  select:(id:string)=>void;commit:(item:Sketch)=>void;onRange:(range:TerminalRange)=>void;
  hint:(text:string)=>void;gaps?:string[];
};
type Drag={item:Sketch;handle:string;start:Point};
export function DrawingLayer({tool,objects,active,range,stages,plot,bars,select,commit,onRange,hint,gaps}:DrawingProps&{plot:Plot;bars:Bar[];paint:number}){
  const [first,setFirst]=useState<Point>();
  const [moving,setMoving]=useState<Sketch>();
  const drag=useRef<Drag|null>(null);
  const axis=plot.api.timeScale(),width=axis.width(),height=plot.api.paneSize(0).height;
  const x=(date:string)=>axis.timeToCoordinate(timeOf(date));
  const index=(d:string)=>bars.findIndex(b=>b.date===d);
  function at(e:React.PointerEvent<SVGSVGElement>){
    const rect=e.currentTarget.getBoundingClientRect();
    const logical=axis.coordinateToLogical(e.clientX-rect.left);
    const price=plot.price.coordinateToPrice(e.clientY-rect.top);
    if(logical==null||price==null||price<=0)return;
    const date=bars[Math.max(0,Math.min(bars.length-1,Math.round(logical)))]?.date;
    if(date)return {date,price:+price.toFixed(3)};
  }
  function down(e:React.PointerEvent<SVGSVGElement>){
    const start=at(e);
    if(!start||e.button!==0)return;
    const target=(e.target as Element).closest('[data-sketch]') as SVGElement|null;
    let handle=target?.dataset.handle??'move';
    let item=objects.find(o=>o.id===target?.dataset.sketch);
    if(tool){
      item={id:crypto.randomUUID(),kind:tool,a:first??start,b:start,label:''};
      handle='new';
    }else if(target?.dataset.sketch==='range'&&range){
      item={kind:'区间',id:'range',a:{...start,date:range.from},b:{...start,date:range.to},label:''};
    }else if(item){
      select(item.id);
      if(item.locked)return;
    }
    if(!item)return;
    drag.current={item,handle,start};
    e.currentTarget.setPointerCapture(e.pointerId);
    e.stopPropagation();
  }
  function changed(p:Point){
    const {item,handle,start}=drag.current!;
    if(handle==='move'){
      const delta=Math.max(-Math.min(index(item.a.date),index(item.b.date)),Math.min(index(p.date)-index(start.date),
        bars.length-1-Math.max(index(item.a.date),index(item.b.date))));
      const shift=(q:Point)=>({date:bars[index(q.date)+delta].date,price:q.price+p.price-start.price});
      return {...item,a:shift(item.a),b:shift(item.b)};
    }
    return handle==='a'?{...item,a:p}:{...item,b:p};
  }
  function up(e:React.PointerEvent<SVGSVGElement>){
    const p=at(e);
    if(!drag.current)return;
    const item=p&&changed(p),fresh=drag.current.handle==='new';
    drag.current=null;setMoving(undefined);
    if(!item||!p)return;
    if(fresh&&!first&&!['水平线','文字'].includes(tool)&&item.a.date===p.date){
      setFirst(p);hint(p.date+' 已选，请点另一根');return;
    }
    setFirst(undefined);hint('');
    if(item.kind==='区间'){
      const [from,to]=[item.a.date,item.b.date].sort();
      if(from!==to)onRange({from,to});
    }else{
      if(fresh&&tool==='文字'){
        item.label=window.prompt('文字标注')?.trim().slice(0,50)??'';
        if(!item.label)return;
      }
      commit(item);
    }
  }
  function shape(item:Sketch){
    const {id,kind,a,b}=item;
    const x1=x(a.date),x2=x(b.date),y1=plot.price.priceToCoordinate(a.price),y2=plot.price.priceToCoordinate(b.price);
    if(x1==null||x2==null||y1==null||y2==null)return null;
    const w=Math.abs(x2-x1),h=Math.abs(y2-y1);
    const line=(y:number,yy:number)=><line x1={x1} x2={x2} y1={y} y2={yy}/>;
    const label=kind==='测量'?((b.price/a.price-1)*100).toFixed(2)+'%  ·  '+Math.abs(index(a.date)-index(b.date))+' 根':
      kind==='水平线'?a.price.toFixed(2):item.label;
    return <g key={id} data-sketch={id} className="m02-object" stroke={active===id?'#e89d29':'#3f97fe'} strokeWidth="1.7" fill="none">
      {kind==='水平线'?<line x1="0" x2={width} y1={y1} y2={y1}/>:
       kind==='矩形'||kind==='测量'?<rect x={Math.min(x1,x2)} y={Math.min(y1,y2)} width={w} height={h} fill="#418bff1c"/>:
       kind==='斐波那契'?[0,.236,.382,.5,.618,.786,1].map(q=>{
         const y=y2+(y1-y2)*q;
         return <g key={q}>{line(y,y)}<text x={Math.min(x1,x2)+4} y={y-3}>{(q*100).toFixed(1)}%</text></g>;
       }):kind==='文字'?null:<>{line(y1,y2)}{kind==='通道'&&line(y1+Math.max(h*.4,16),y2+Math.max(h*.4,16))}</>}
      {label&&<text x={Math.max(4,Math.min(x1,width-100))} y={Math.max(14,y1-6)}>{label}</text>}
      {active===id&&!item.locked&&<><circle data-sketch={id} data-handle="a" cx={x1} cy={y1} r={5} fill="var(--panel)"/>
        {!['文字','水平线'].includes(kind)&&<circle data-sketch={id} data-handle="b" cx={x2} cy={y2} r={5} fill="var(--panel)"/>}</>}
    </g>;
  }
  const current=moving?.kind==='区间'?{from:moving.a.date,to:moving.b.date}:range;
  return <svg className="m02-layer" width={width} height={height} style={{left:plot.api.priceScale('left').width(),pointerEvents:tool?'all':'none',cursor:tool?'crosshair':undefined}}
    onPointerDown={down} onPointerMove={e=>{
      const p=at(e);
      if(p&&drag.current)setMoving(changed(p));
    }} onPointerUp={up} onPointerCancel={()=>{drag.current=null;setMoving(undefined)}}>
    {gaps?.map(d=>{const c=x(d);return c==null?null:<line key={d} x1={c} x2={c} y2={height} stroke="var(--warning)" strokeDasharray="3 4"/>})}
    {[...stages,current].map((r,i)=>{
      if(!r)return null;
      const a=x(r.from),b=x(r.to);
      if(a==null||b==null)return null;
      const main=i===stages.length;
      return <g key={i}><rect x={Math.min(a,b)} width={Math.abs(a-b)} height={height} fill={main?'#448cf31a':'#dba03714'} stroke={main?'#448cf3':'#dba037'}/>
        {main&&[a,b].map((v,j)=><line key={j} data-sketch="range" data-handle={j?'b':'a'} x1={v} x2={v} y2={height} stroke="#448cf341" strokeWidth={9} style={{pointerEvents:tool?'none':'stroke',cursor:'ew-resize'}}/>)}</g>;
    })}
    {objects.filter(o=>!o.hidden&&moving?.id!==o.id).map(shape)}
    {moving&&moving.kind!=='区间'&&shape(moving)}
  </svg>;
}
