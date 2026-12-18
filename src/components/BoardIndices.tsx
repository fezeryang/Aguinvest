import {useState} from 'react';
import type {BroadIndexSnapshot,MarketSnapshot} from '../domain/types';
import {amount,pct,tone} from '../core/boardView';
import {BoardDialog} from './BoardCharts';
import {Plot,Value,diff,Spark,Switch,type Minutes} from './ObservationTools';

const price=(v?:number|null)=>v!=null&&Number.isFinite(v)?v.toFixed(2):'—';
export const closeLabels=(n:number,day:string)=>Array.from({length:n},(_,i)=>i===n-1?day:'前 '+(n-1-i)+' 次');
type Index=BroadIndexSnapshot|MarketSnapshot;
export function BoardIndices({indices,day,minutes}:{indices:Index[];day:string;minutes?:Minutes}){
  const [current,inspect]=useState('');
  const [mode,setMode]=useState('');
  const row=indices.find(v=>v.symbol===current);
  const unavailable=(v:Index)=>v.origin==='SIMULATED'||v.origin==='UNAVAILABLE'||!Number.isFinite(v.lastPrice)||(v.lastPrice??0)<=0||
    ('tradeDate' in v?v.tradeDate:v.eventTime.slice(0,10))!==day;
  const points=row&&'sparklineCloses' in row?row.sparklineCloses:[];

  const base=indices.find(v=>!unavailable(v)&&v.symbol==='000300.SH');
  const session=minutes?.day===day?minutes.series:[];
  const quotes=session.filter(p=>Number.isFinite(p.indices[current]));
  const tabs=[...(quotes.length?['分时']:[]),...(points.length>5?['近 5 次']:[]),...(points.length?['近 '+points.length+' 次']:[])];
  const tab=tabs.includes(mode)?mode:tabs[0];
  const intra=tab==='分时';
  const values=intra?quotes.map(p=>p.indices[current]):tab==='近 5 次'?points.slice(-5):points;
  const labels=intra?quotes.map(p=>p.minute):closeLabels(values.length,day);
  if(!indices.length)return null;
  return <div className="mb-strip" aria-label="主要指数">
    {indices.map(v=>{
      const disabled=unavailable(v);
      return <button key={v.symbol} className="mb-index" disabled={disabled}
        onClick={()=>{setMode('');inspect(v.symbol)}} title={disabled?'当前日期无有效报价':v.name+' · 查看行情区间'}>
        <span>{v.name}{!disabled&&'eventTime' in v&&<time>{v.eventTime.slice(11,19)}</time>}{v.origin==='DELAYED'&&<small>延迟</small>}
          {!disabled&&'tradeDate' in v&&<span title="近 20 次收盘走势，点击查看分时覆盖"><Spark color={tone(v.changePct)} values={v.sparklineCloses}/></span>}</span>
        <div style={{color:disabled?undefined:tone(v.changePct)}}><strong>{disabled?'—':price(v.lastPrice)}</strong>
          <b>{disabled?'不可用':pct(v.changePct)}</b></div>
      </button>
    })}
    {row&&!unavailable(row)&&<BoardDialog title={row.name+' · '+row.symbol} close={()=>inspect('')}>
      <div className="mb-index-detail">
        <div className="mp-head">
          <h3 style={{color:tone(row.changePct)}}>{price(row.lastPrice)} <small>{pct(row.changePct)}</small></h3>
          <span>相对沪深300　<Value unit="pp" v={diff(row.changePct,base?.changePct)}/></span>
          <time>{day} {'tradeDate' in row?'收盘':row.eventTime.slice(11,19)}</time>
        </div>
        <dl>{[['昨收',row.prevClose],['开盘','open' in row?row.open:row.openPrice],['最高','high' in row?row.high:row.highPrice],['最低','low' in row?row.low:row.lowPrice]].map(([k,n])=>
          <div key={k}><dt>{k}</dt><dd>{price(n as number|null)}</dd></div>)}
          <div><dt>成交额（亿）</dt><dd>{amount(row.turnoverCny)}</dd></div></dl>
        {values.length>0?<><div className="mp-tabs">
          <Switch options={tabs} value={tab} select={setMode}/>
          <span>{intra?'实测 '+values.length+' 个分钟点':'收盘点位'}　{price(Math.min(...values))} – {price(Math.max(...values))}</span>
        </div>
        <Plot key={tab} labels={labels} format={price} reference={intra?row.prevClose:undefined}
          lines={[{name:intra?'指数点位':'收盘点位',values,color:'var(--mc-blue)'}]}/>
        </>:<p>此交易日暂缺可核实的指数走势。</p>}
        <div className="mp-source">{intra?'Tushare rt_idx_k · '+labels[0]+' 至 '+labels.at(-1)+' · 上海时间':
          row.source+(values.length?' · 横轴按收盘记录顺序排列':'')}{!quotes.length&&' · 无分时记录'}</div>
      </div>
    </BoardDialog>}
  </div>
}
