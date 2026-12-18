import {forwardRef,useImperativeHandle,useLayoutEffect,useRef,useState} from 'react';
import {AreaSeries,CandlestickSeries,LineSeries,HistogramSeries,ColorType,createChart,createSeriesMarkers,
  type Time,type UTCTimestamp,type IChartApi,type ISeriesApi,type SeriesType,type LineData} from 'lightweight-charts';
import type {Bar,Curve} from '../../core/terminalStudies';
import type {TerminalRange} from '../../core/terminalChart';
import {readLocal,saveLocal,type ChartEvent,type LinkBus,type Link,type Style} from './chartPrefs';
import {DrawingLayer,type DrawingProps} from './DrawingLayer';

export const timeOf=(date:string)=>Date.parse(date.length===10?date:date.replace(' ','T')+':00Z')/1000 as UTCTimestamp;
const stamp=(t:Time)=>new Date(Number(t)*1000).toISOString().slice(0,16).replace('T',' ');
export type ChartAPI={reset:()=>void;zoom:(factor:number)=>void;focus:(r:TerminalRange)=>void};
export type Overlay={samples?:boolean;name:string;color:string;values:(number|null)[]};
type Props={
  id:string;persist?:string;bars:Bar[];preview?:Bar;events?:ChartEvent[];style:Style;minute?:boolean;dark:boolean;reverse?:boolean;
  overlays?:Overlay[];studies?:Curve[];base?:number;intraday?:boolean;drawing?:DrawingProps;
  onHover?:(date:string)=>void;onVisible?:(r:TerminalRange)=>void;onHistory?:()=>void;onMinute?:(d:string)=>void;
  bus?:LinkBus;gaps?:string[];label?:string;
};
export type Plot={api:IChartApi;price:ISeriesApi<SeriesType>};
export const ChartSurface=forwardRef<ChartAPI,Props>(function ChartSurface(props,ref){
  const host=useRef<HTMLDivElement>(null);
  const latest=useRef(props);
  latest.current=props;
  const {style,minute,intraday,base,dark,reverse,persist,bus,id}=props;
  const [plot,setPlot]=useState<Plot>();
  const [paint,redraw]=useState(0);
  const view=useRef<TerminalRange|undefined>(persist?readLocal(persist,undefined):undefined);
  const follow=useRef(true);
  const rangeOf=(date:string)=>minute?date:date.slice(0,10);
  const update=useRef<()=>void>(()=>{});
  useImperativeHandle(ref,()=>({
    reset(){
      const api=plot?.api;
      if(!api)return;
      api.priceScale('right').applyOptions({autoScale:true});
      const count=props.bars.length+Number(!!props.preview);
      api.timeScale().setVisibleLogicalRange({from:minute?0:Math.max(0,count-96),to:count-1});
    },
    focus(r){plot?.api.timeScale().setVisibleRange({from:timeOf(r.from),to:timeOf(r.to)})},
    zoom(factor){
      const axis=plot?.api.timeScale(),r=axis?.getVisibleLogicalRange();
      if(r)axis!.setVisibleLogicalRange({from:r.to-Math.max(2,(r.to-r.from)*factor),to:r.to});
    }
  }),[plot,props.bars,props.preview,minute]);
  const cuts=intraday?props.bars.flatMap((v,i)=>i>0&&(v.date.slice(0,10)!==props.bars[i-1].date.slice(0,10)||props.drawing?.gaps?.includes(v.date))?[i]:[]):[];
  const schema=JSON.stringify([cuts,props.overlays?.map(v=>[v.name,v.color]),props.studies?.map(v=>v.name)]);
  useLayoutEffect(()=>{
    const node=host.current!;
    const token=(key:string)=>getComputedStyle(node).getPropertyValue('--'+key).trim();
    const up=token('up'),down=token('down'),borderColor=token('line');
    const fmt=(t:Time)=>minute?stamp(t).slice(5):stamp(t).slice(0,10);
    const dual=!!(intraday&&base);
    const api=createChart(node,{autoSize:true,layout:{background:{type:ColorType.Solid,color:token('panel')},textColor:token('muted'),fontSize:11,
        panes:{separatorColor:borderColor,separatorHoverColor:style.color,enableResize:true}},
      grid:{vertLines:{color:borderColor,style:2},horzLines:{color:borderColor,style:2}},
      rightPriceScale:{borderColor,minimumWidth:62,mode:intraday?0:style.axis==='对数'?1:style.axis==='百分比'?2:0},
      leftPriceScale:{visible:dual,borderColor,minimumWidth:60},
      crosshair:{mode:0},timeScale:{borderColor,lockVisibleTimeRangeOnResize:true,fixLeftEdge:true,fixRightEdge:true,minBarSpacing:.12,timeVisible:minute,secondsVisible:false,
        tickMarkFormatter:(t:Time)=>minute?(cuts.length&&stamp(t).endsWith('09:31')?stamp(t).slice(5,10):stamp(t).slice(11)):stamp(t).slice(0,10)},
      localization:{locale:'zh-CN',timeFormatter:fmt}});
    const kind=intraday?'面积':style.kind;
    const color=style.color+Math.round(style.opacity*2.55).toString(16).padStart(2,'0');
    const price=kind==='K 线'?api.addSeries(CandlestickSeries,{upColor:up,downColor:down,wickUpColor:up,wickDownColor:down,borderVisible:false}):
      kind==='折线'?api.addSeries(LineSeries,{color,lineWidth:style.width}):
      api.addSeries(AreaSeries,{lineColor:color,lineWidth:style.width,topColor:style.color+'4a',bottomColor:style.color+'03'});
    // Break price paths at missing minutes and between trading days.
    const segments=cuts.map(()=>api.addSeries(AreaSeries,{lineColor:color,lineWidth:style.width,topColor:style.color+'4a',bottomColor:style.color+'03',
      lastValueVisible:false,priceLineVisible:false}));
    const left=dual?api.addSeries(LineSeries,{priceScaleId:'left',color:'transparent',crosshairMarkerVisible:false,priceLineVisible:false,
      lastValueVisible:false,priceFormat:{type:'custom',minMove:.01,formatter:(v:number)=>((v/base!-1)*100).toFixed(2)+'%'}}):null;
    if(dual){
      price.createPriceLine({price:base!,color:token('muted'),lineStyle:2,lineWidth:1,title:'昨收'});
      // Mirror the actual price interval; include the reference even on gap-open days.
      const autoscaleInfoProvider=(original:()=>import('lightweight-charts').AutoscaleInfo|null)=>{
        const info=original();
        if(info?.priceRange){info.priceRange.minValue=Math.min(info.priceRange.minValue,base!);info.priceRange.maxValue=Math.max(info.priceRange.maxValue,base!)}
        return info;
      };
      price.applyOptions({autoscaleInfoProvider});left!.applyOptions({autoscaleInfoProvider});
    }
    const vol=style.flow==='隐藏'?null:api.addSeries(HistogramSeries,{priceFormat:{type:'volume'},priceLineVisible:false,lastValueVisible:false},1);
    const marker=createSeriesMarkers(price,[],{autoScale:false});
    const curves=(props.overlays??[]).map(s=>api.addSeries(LineSeries,{color:s.color,lineVisible:!s.samples,pointMarkersVisible:!!s.samples,pointMarkersRadius:2,lineWidth:1,lineStyle:s.name.startsWith('BOLL')?2:0,
      priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false,...(dual?{autoscaleInfoProvider:()=>null}:{})}));
    const sub=(props.studies??[]).map((s,i)=>s.hist?api.addSeries(HistogramSeries,{priceLineVisible:false,lastValueVisible:false},vol?2:1):
      api.addSeries(LineSeries,{color:[style.color,'#df9323','#a677da'][i],lineWidth:1,priceLineVisible:false,lastValueVisible:false},vol?2:1));
    const h=style.volumeHeight;
    api.panes().forEach((pane,i)=>pane.setStretchFactor(!i?100-(vol?h:0)-(sub.length?21:0):vol&&i===1?h:21));
    const axis=api.timeScale();
    let prior:Bar[]|undefined,priorPreview:Bar|undefined,linked=false,active=true,lastRequest='',raf=0;
    const invalidate=()=>{if(!raf)raf=requestAnimationFrame(()=>{raf=0;if(active)redraw(n=>n+1)})};
    const notify=(msg:Link)=>{if(!linked)bus?.listeners.forEach(fn=>fn(msg))};
    function sync(msg:Link){
      if(msg.id===id||!active)return;
      linked=true;
      try{
        const {bars}=latest.current;
        if(msg.from&&msg.to&&bus?.range){
          const visible=bars.filter(b=>b.date>=msg.from!&&b.date<=msg.to!);
          if(visible.length>=2)axis.setVisibleRange({from:timeOf(visible[0].date),to:timeOf(visible.at(-1)!.date)});
        }else if(msg.date!==undefined&&bus?.cursor){
          const b=bars.find(b=>b.date===msg.date);
          if(b)api.setCrosshairPosition(b.close,timeOf(b.date),price);else api.clearCrosshairPosition();
          latest.current.onHover?.(b?.date??'');
        }
      }finally{linked=false}
    }
    bus?.listeners.add(sync);
    api.subscribeCrosshairMove(p=>{
      if(linked||!active)return;
      const date=p.time?rangeOf(stamp(p.time)):'';
      latest.current.onHover?.(date);
      notify({id,date});
    });
    api.subscribeDblClick(p=>{if(p.time&&!latest.current.drawing?.tool)latest.current.onMinute?.(rangeOf(stamp(p.time)))});
    let touched=false;
    let priorEvents=props.events,priorCurves=props.overlays,priorStudies=props.studies;
    const interact=()=>{touched=true;invalidate()};
    node.addEventListener('wheel',interact);
    node.addEventListener('pointerdown',interact);
    node.addEventListener('pointermove',invalidate);
    const release=()=>{touched=false;invalidate()};
    node.addEventListener('pointerleave',release);
    window.addEventListener('pointerup',release);
    const resize=new ResizeObserver(invalidate);resize.observe(node);
    axis.subscribeVisibleLogicalRangeChange(r=>{
      if(!active||!r)return;
      invalidate();
      const {bars,onHistory}=latest.current;
      if(touched&&r.from<4&&onHistory&&lastRequest!==bars[0].date){lastRequest=bars[0].date;touched=false;onHistory()}
    });
    axis.subscribeVisibleTimeRangeChange(r=>{
      if(!active||!r)return;
      const from=rangeOf(stamp(r.from)),to=rangeOf(stamp(r.to));
      const {bars}=latest.current;
      const end=bars.at(-1)!.date;
      view.current={from,to};
      follow.current=to>=end;
      if(persist&&from<to)saveLocal(persist,view.current);
      latest.current.onVisible?.({from,to:to>end?end:to});
      if(bus&&!linked&&(id==='1'||touched)){
        bus.current={id,from,to};
        notify(bus.current);
      }
    });
    update.current=()=>{
      const {bars,preview,overlays,studies,events,gaps}=latest.current;
      const old=view.current,tail=follow.current;
      const point=(b:Bar)=>({time:timeOf(b.date),open:b.open,high:b.high,low:b.low,close:b.close,value:b.close});
      const volume=(b:Bar)=>{
        const value=style.flow==='成交额'?b.amountCny:b.volumeLots;
        return value==null?{time:timeOf(b.date)}:{time:timeOf(b.date),value,color:b.close>=b.open?up:down};
      };
      if(prior===bars&&preview&&priorPreview?.date===preview.date&&priorEvents===events&&priorCurves===overlays&&priorStudies===studies){
        price.update(point(preview));vol?.update(volume(preview));return;
      }
      const rows=preview?[...bars,preview]:bars;
      const data=rows.map(point);
      segments.forEach((series,i)=>series.setData(data.slice(i?cuts[i-1]:0,cuts[i])));
      price.setData(cuts.length?data.slice(cuts.at(-1)):data);
      left?.setData(data);
      vol?.setData(rows.map(volume));
      const lineData=(values:(number|null)[],hist=false)=>values.flatMap((v,i):LineData[]=>v==null?[]:
        [{time:timeOf(bars[i].date),value:v,...(hist?{color:v>=0?up:down}:{})}]);
      curves.forEach((s,i)=>s.setData(lineData(overlays![i].values)));
      sub.forEach((s,i)=>s.setData(lineData(studies![i].values,studies![i].hist)));
      const eventMap=new Map<string,string[]>();
      for(const e of events??[]){
        const kinds=eventMap.get(e.date)??[];
        if(!kinds.includes(e.kind))kinds.push(e.kind);
        eventMap.set(e.date,kinds);
      }
      marker.setMarkers(bars.flatMap(b=>{
        const kinds=eventMap.get(b.date),kind=kinds?.[0];
        return kind?[{time:timeOf(b.date),position:'aboveBar' as const,shape:'circle' as const,color:kind==='公告'?style.color:'#d79432',size:.5,text:kinds!.length>1?kind.slice(0,1)+'+'+(kinds!.length-1):kind.slice(0,1)}]:[];
      }));
      const end=rows.at(-1)!.date;
      if(old&&old.from>=bars[0].date&&old.from<end&&old.from<old.to&&old.to<=end){
        if(!prior||old.from!==view.current?.from||old.to!==view.current?.to||prior[0].date!==bars[0].date||tail&&old.to!==end){
          axis.setVisibleRange({from:timeOf(old.from),to:timeOf(prior&&tail?end:old.to)});
        }
      }else if(rows.length>1)axis.setVisibleLogicalRange({from:minute?0:Math.max(0,rows.length-96),to:rows.length-1});
      else axis.fitContent();
      if(!prior&&bus?.current&&id!=='1')sync(bus.current);
      prior=bars;priorPreview=preview;priorEvents=events;priorCurves=overlays;priorStudies=studies;
      invalidate();
    };
    setPlot({api,price});
    return ()=>{
      active=false;cancelAnimationFrame(raf);resize.disconnect();bus?.listeners.delete(sync);
      node.removeEventListener('pointerdown',interact);node.removeEventListener('wheel',interact);
      node.removeEventListener('pointerleave',release);
      window.removeEventListener('pointerup',release);
      node.removeEventListener('pointermove',invalidate);
      api.remove();update.current=()=>{};
    };
  },[dark,reverse,style.kind,style.axis,style.flow,style.volumeHeight,style.color,style.width,style.opacity,minute,intraday,base,schema,bus,id,persist]);
  useLayoutEffect(()=>update.current(),[plot,props.bars,props.preview,props.events,props.overlays,props.studies]);
  return <div className="tc-chart" data-testid="terminal-chart" aria-label={props.label??(minute?'分钟量价图':'价格与成交量图')}>
    <div className="m02-host" ref={host}/>
    {plot&&props.drawing&&<DrawingLayer key={props.drawing.tool} {...props.drawing} plot={plot} bars={props.bars} paint={paint}/>}
  </div>;
});
