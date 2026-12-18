import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ColorType, LineSeries, createChart,
  type IChartApi, type Time,
} from 'lightweight-charts';
import { CalendarRange, Maximize, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type { MarketTerminalBundle, NormalizedCompareSeries } from '../../domain/types';
import {compareStats,volumeLead} from '../../core/terminalStudies';
import { compareRisk, rebaseComparison, comparisonRange, type TerminalRange } from '../../core/terminalChart';

const palette = ['#4e9af9','#e69136','#a981ed','#11a38f'];
function dateString(time?: Time): string {
  if (!time) return '';
  if (typeof time === 'string') return time;
  if (typeof time === 'number') return new Date(time * 1000).toISOString().slice(0,10);
  return [time.year, String(time.month).padStart(2,'0'), String(time.day).padStart(2,'0')].join('-');
}
export function percent(n?: number | null) {
  return n == null || !Number.isFinite(n) ? '—' : (n > 0 ? '+' : '') + n.toFixed(2) + '%';
}
export function tone(n?: number | null) {
  return !n ? undefined : n > 0 ? 'var(--up)' : 'var(--down)';
}
export function compact(n?: number | null, suffix = '') {
  if (n == null || !Number.isFinite(n)) return '—';
  return (Math.abs(n) >= 1e8 ? (n / 1e8).toFixed(2) + '亿'
    : Math.abs(n) >= 1e4 ? (n / 1e4).toFixed(2) + '万' : n.toLocaleString('zh-CN')) + suffix;
}
type Props = {
  bundle: MarketTerminalBundle;
  darkMode: boolean;
  reverseColors?: boolean;
  deep?:(text:string)=>void;
  comparison: NormalizedCompareSeries[];
  range?: TerminalRange;
  onRange: (range?: TerminalRange) => void;
};

export function TerminalChart({bundle,darkMode,deep,reverseColors,comparison:rawComparison,range,onRange}:Props){
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const [hover, setHover] = useState('');
  const [choosing,setChoosing] = useState(false);
  const [start,setStart] = useState('');
  const [visible,setVisible] = useState<TerminalRange>();
  const pointer = useRef<{x:number;y:number} | null>(null);
  const comparison=useMemo(()=>rebaseComparison(rawComparison,range),[rawComparison,range?.from,range?.to]);
  const risk=useMemo(()=>compareRisk(comparison,range),[comparison,range]);

  const stats=useMemo(()=>{
    if(!risk)return [];
    const prices=comparison.map(s=>s.points.filter(p=>p.time>=risk.from&&p.time<=risk.to).map(p=>p.close));
    const volumes=comparison.map(s=>s.points.filter(p=>p.time>=risk.from&&p.time<=risk.to).map(p=>p.volumeLots));
    return prices.map((v,i)=>({...compareStats(prices[0],v),volume:volumeLead(volumes[0],volumes[i])}));
  },[comparison,risk]);
  const dates = useMemo(()=>comparison[0].points.map(p=>p.time),[comparison]);
  const selected=useMemo(()=>range&&comparisonRange(comparison,range),[comparison,range]);
  const viewport = useRef<TerminalRange | undefined>(undefined);
  useLayoutEffect(() => {
    const host = container.current;
    if (!host || !dates.length) return;
    const read = (token: string) => getComputedStyle(host).getPropertyValue(token).trim();

    const borderColor = read('--line');
    const api = createChart(host,{
      autoSize:true,
      layout:{background:{type:ColorType.Solid,color:read('--panel')},textColor:read('--muted'),fontSize:11},
      grid:{vertLines:{color:borderColor,style:2},horzLines:{color:borderColor,style:2}},
      rightPriceScale:{borderColor,minimumWidth:64},
      timeScale:{borderColor,lockVisibleTimeRangeOnResize:true,rightOffset:3,fixLeftEdge:true,fixRightEdge:true,minBarSpacing:0.4},
      crosshair:{mode:0},
      localization:{locale:'zh-CN', dateFormat:'yyyy-MM-dd'},
    });
    setHover('');
    setChoosing(false);
    setStart('');
    chart.current = api;
      comparison.forEach((s,i) => {
        const line = api.addSeries(LineSeries,{ color:palette[i], lineWidth:2,
          priceFormat:{type:'custom',minMove:0.01,formatter:percent},priceLineVisible:false });
        line.setData(s.points.map(({time,value}) => ({time,value})));
      });
    api.subscribeCrosshairMove(({time}) => setHover(dateString(time)));
    api.timeScale().subscribeVisibleTimeRangeChange((r) => {
      if (!r || chart.current !== api) return;
      const to=dateString(r.to);
      const next = {from:dateString(r.from),to:to>dates.at(-1)!?dates.at(-1)!:to};
      viewport.current = next;
      setVisible(next);
    });
    return () => {
      chart.current = null;
      api.remove();
    };
  }, [darkMode,comparison,reverseColors]);
  // Handle selection on the plot itself. The library suppresses consecutive
  // distant clicks within its double-click window. Ignore pans and axis drags.
  function pick(event: React.PointerEvent<HTMLDivElement>) {
    const down = pointer.current;
    pointer.current = null;
    const axis = chart.current?.timeScale();
    if (!axis || !choosing || !down || Math.hypot(event.clientX-down.x,event.clientY-down.y)>5) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX-box.left;
    if (x<0 || x>=axis.width() || event.clientY-box.top>=box.height-axis.height()) return;
    const date = dateString(axis.coordinateToTime(x) ?? undefined);
    if (!date || start===date || !dates.includes(date)) return;
    if (!start) { setStart(date); return; }
    const [from,to] = [start,date].sort();
    setChoosing(false);
    setStart('');
    onRange({from,to});
  }

  function reset() {
    const api = chart.current;
    if (!api) return;
    api.priceScale('right').applyOptions({autoScale:true});
    api.timeScale().setVisibleLogicalRange({from:Math.max(0,dates.length-96),to:dates.length-1});
  }
  const previous = useRef({dates,range});
  useLayoutEffect(() => {
    const api = chart.current;
    if (!api) return;
    const old = previous.current;
    previous.current = {dates,range};
    const sameRange = old.range?.from===range?.from && old.range?.to===range?.to;
    const shown = viewport.current;
    const axis = api.timeScale();
    if (sameRange && shown && dates.includes(shown.from) && dates.includes(shown.to)) {
      axis.setVisibleRange(shown);
    } else if (range && selected) axis.setVisibleRange(range);
    else reset();
  },[darkMode,comparison,reverseColors,range?.from,range?.to]);

  function zoom(scale:number) {
    const axis = chart.current?.timeScale();
    const shown = axis?.getVisibleLogicalRange();
    if (!shown || !axis) return;
    const count = Math.min(dates.length,Math.max(3,Math.round((shown.to-shown.from+1)*scale)));
    const to = Math.min(dates.length-1,Math.max(count-1,shown.to));
    axis.setVisibleLogicalRange({from:to-count+1,to});
  }
  function chooseRecent(count:number) {
    const from = dates[Math.max(0,dates.length-count)];
    const to = dates[dates.length-1];
    if (from && from !== to) {
      chart.current?.timeScale().setVisibleRange({from,to});
      onRange({from,to});
    }
    setChoosing(false);
    setStart('');
  }

  const focusDate = hover || selected?.to || dates.at(-1);
  return <>
    <div className="tc-horizontal tc-ohlc" data-testid="terminal-ohlc">
        <span>基日 {comparison[0].baseDate}</span><b>{focusDate}</b>
        {comparison.map((item,i) => <b key={item.symbol} style={{color:palette[i]}}>{item.name} {percent(item.points.find(p=>p.time===focusDate)?.value)}</b>)}
    </div>
    <div className="tc-chart" data-choosing={choosing}
      onPointerDownCapture={e=>{pointer.current=choosing && e.isPrimary && e.button===0 ? {x:e.clientX,y:e.clientY} : null}}
      onPointerCancel={()=>{pointer.current=null}} onPointerUpCapture={pick} ref={container} data-testid="terminal-chart" role="img" aria-label={bundle.symbol + '归一化收益对比图'} />
    <div className="tc-horizontal tc-tools tc-ranges">
      <button disabled={dates.length<2} aria-pressed={choosing} onClick={()=>{setChoosing(!choosing);setStart('')}}><CalendarRange size={14}/>{choosing?'取消':'选区间'}</button>
      {[20,60,120].map(count => <button key={count} disabled={dates.length<count} aria-pressed={selected?.count===count && selected?.to===dates.at(-1)} onClick={()=>chooseRecent(count)}>{count} 根</button>)}
      <button disabled={dates.length<2} title="显示全部并选择区间" onClick={()=>chooseRecent(Infinity)}><Maximize size={13}/>全部</button>
      <span className="tc-spacer" />
      <button aria-label="放大图表" onClick={()=>zoom(0.72)}><ZoomIn size={15}/></button>
      <button aria-label="缩小图表" onClick={()=>zoom(1.4)}><ZoomOut size={15}/></button>
      <button title="恢复视图" onClick={()=>{setChoosing(false);setStart('');onRange(undefined);reset()}}><RotateCcw size={14}/>恢复</button>
    </div>
    <div className="tc-horizontal tc-status" role="status">
      {choosing ? <strong>{start ? start + ' 已选，请点另一根 K 线' : '在图中依次点选区间起点与终点'}</strong> :
        selected ? <><strong>{selected.from} 至 {selected.to}</strong><span>{selected.count} 根</span>{selected.returns.map((item,i)=><b key={item.symbol} style={{color:palette[i]}}>{item.name} {percent(item.change)}</b>)}</> :
        range ? <strong>所选区间内数据不足</strong> :
        <>{visible && <span>{visible.from} 至 {visible.to}</span>}<span>共同交易日 {dates.length} 根</span></>}
      <span className="tc-origin" title={comparison.map(s=>s.source).join(' / ')}>Tushare · 已收盘至 {dates.at(-1)}</span>
      {visible && visible.from !== visible.to && <button onClick={()=>{setChoosing(false);setStart('');onRange(visible)}}>选取可视区间</button>}
    </div>
    {risk && <section className="tr-compare" aria-label="共同交易日对比">
      <header>共同交易日 · {risk.count} 根　{risk.from} → {risk.to}　相对 {risk.rows[0].name}（百分点）</header>
      <table><thead><tr><th>证券</th><th>收盘涨跌</th><th>最大回撤</th><th>相对差值</th><th>波动%</th><th>价相关</th><th>收益相关</th><th>价领先 / 滞后</th><th>量领先 / 滞后</th></tr></thead>
        <tbody>{risk.rows.map((row,i)=><tr key={row.symbol}>
          <th><i style={{background:palette[i]}}/>{row.name}</th>
          <td style={{color:tone(row.change)}}>{percent(row.change)}</td><td>{percent(row.drawdown)}</td>
          <td style={{color:tone(row.spread)}}>{i===0?'基准':(row.spread>0?'+':'')+row.spread.toFixed(2)}</td>
          <td>{stats[i].volatility?.toFixed(2)??'—'}</td><td>{stats[i].price?.toFixed(2)??'—'}</td>
          <td>{stats[i].returns?.toFixed(2)??'—'}</td><td>{i?(stats[i].before?.toFixed(2)??'—')+' / '+(stats[i].after?.toFixed(2)??'—'):'—'}</td>
          <td>{i?(stats[i].volume?.before?.toFixed(2)??'—')+' / '+(stats[i].volume?.after?.toFixed(2)??'—'):'—'}</td>
        </tr>)}</tbody></table>
      <header>波动为逐柱收益标准差。领先 / 滞后为相对基准错开一根的收益或成交量变化率相关性，缺量或零量不算，不代表因果。
        {deep&&<button onClick={()=>deep(['请复核以下 Tushare 图表统计，按共同观察日期核实数据缺口、行业基准和反向证据。避免因果推断。',
          bundle.timeframe+' '+bundle.adjustment+' '+risk.from+' 至 '+risk.to+' 共 '+risk.count+' 根',
          ...risk.rows.map((v,i)=>v.symbol+' 涨跌 '+percent(v.change)+' 最大回撤 '+percent(v.drawdown)+' 相对首只收益相关 '+(stats[i].returns?.toFixed(3)??'不可用'))].join('\n'))}>多股研究 ↗</button>}
      </header>
    </section>}
  </>;
}

