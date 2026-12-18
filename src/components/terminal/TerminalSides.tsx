import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ExternalLink, RefreshCw, Search, Star } from 'lucide-react';
import type { MarketTerminalBundle, WatchlistInstrument } from '../../domain/types';
import {calculatePriceLimits,tryNormalizeAShareSymbol} from '../../core/ashareRules';
import {baskets} from '../../core/strategyThemes';
import {useSaved} from './chartPrefs';
import {useTerminalFeed} from '../MarketFeedStatus';
import {safeDisclosureLink,shanghaiDay} from '../../core/dockResearch';
import {EVENT_TYPE_LABELS} from '../../core/eventLabels';
import {disclosureWindow} from '../../core/marketReading';
import { authorizationDenied } from '../../core/terminalChart';
import { compact, percent, tone } from './TerminalChart';
import {HistoryCoverage,TerminalDepth,type HistoryControls} from './TerminalCoverage';

const boards = { ALL:'全市场', WATCHLIST:'自选', SH_MAIN:'沪主板', SZ_MAIN:'深主板', CHINEXT:'创业板', STAR:'科创板', BSE:'北交所' };
export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url,init);
  if (!response.ok) {
    const detail = await response.json().catch(()=>null);
    if ([401,403].includes(response.status) || authorizationDenied(detail?.error)) throw new Error('数据源未授权');
    throw new Error('请求失败 HTTP ' + response.status);
  }
  return response.json();
}

type DirectoryProps = {
  portfolio?:string;
  board:string;
  live?:MarketTerminalBundle['snapshot'];
  setBoard:(id:string)=>void;
  watchlist?:string[];
  onToggle:(item:WatchlistInstrument)=>void;
  selected:string;
  onSelect:(symbol:string)=>void;
  syncedAt?:string;
  tushare?:boolean;
};

const fields={latestPrice:'报价',changePct:'涨跌幅',turnoverCny:'成交额',volumeLots:'量(手)',turnover:'换手%',ratio:'量比'};
type Field=keyof typeof fields;
type Row=WatchlistInstrument&Record<Field,number|null>;
type Group={id:string;name:string;ids:string[]};
type Filter={field:Field;min:string;max:string};
const tags=new Map(baskets.flatMap(v=>v.sectors.map(s=>[s,[v.name,...v.terms].join(' ')] as const)));
export function Directory({live,board,setBoard,watchlist,onToggle,selected,onSelect,syncedAt,tushare,portfolio}:DirectoryProps){
  const [groups,save]=useSaved<Group[]>('groups',[]);
  const [filters,filter]=useSaved<Filter[]>('filters',[{field:'changePct',min:'',max:''},{field:'turnoverCny',min:'',max:''}]);
  const [notes,annotate]=useSaved<Record<string,string>>('notes',{});
  const [columns,display]=useSaved<Field[]>('columns',['latestPrice','changePct']);
  const [widths,width]=useSaved('widths',[55,60]);
  const [sort,order]=useSaved<{field:Field;dir:number}>('sort',{field:'changePct',dir:0});
  const [list,set]=useState<Row[]>([]),[holdings,hold]=useState<string[]>(),[book,describe]=useState('');
  const [query,search]=useState(''),[page,more]=useState(100),[edit,open]=useState(false);
  const [batch,enter]=useState(''),[revision,reload]=useState(0),[error,fail]=useState(''),[busy,wait]=useState(false);
  const [name,label]=useState('');
  const {status,offline}=useTerminalFeed();
  const active=status?.session.active;
  const seq=active?status.seq:status?.closeSnapshotId;
  const stopped=offline||!!error||!status||['STALE','UNAVAILABLE'].includes(status.state);
  const group=groups.find(g=>g.id===board);
  useEffect(()=>{
    const abort=new AbortController();
    request<{rows:Row[]}>('/api/terminal/directory',{signal:abort.signal}).then(data=>{
      if(!abort.signal.aborted){set(data.rows);fail('')}
    }).catch(()=>{if(!abort.signal.aborted)fail('证券目录更新失败')});
    return ()=>abort.abort();
  },[seq,status?.session.day,active,revision,syncedAt,watchlist?.join(',')]);
  useEffect(()=>{
    hold(undefined);describe('');
    if(board!=='HOLD'||!portfolio)return;
    const abort=new AbortController();
    request<{portfolio:{id:string;accountType:string;name:string};computed:{positions:{symbol:string;totalShares:number}[]}}>(
      '/api/portfolio/'+encodeURIComponent(portfolio)+'/state',{signal:abort.signal}).then(d=>{
        if(abort.signal.aborted||d.portfolio.id!==portfolio)return;
        if(d.portfolio.accountType!=='REAL_READONLY'){describe('当前为模拟账簿，不显示真实持仓');return}
        describe(d.portfolio.name);hold(d.computed.positions.filter(p=>p.totalShares>0).map(p=>p.symbol));
      }).catch(()=>{if(!abort.signal.aborted)describe('组合不可用')});
    return ()=>abort.abort();
  },[board,portfolio,revision,syncedAt]);
  const rows=useMemo(()=>{
    const q=query.trim().toLowerCase();
    const valid=new Set(group?.ids??holdings??[]);
    const subset=list.filter(r=>q?[r.name,r.symbol,r.pinyin,r.industry,tags.get(r.industry??''),notes[r.symbol]].some(v=>v?.toLowerCase().includes(q)):
      board==='筛选'&&!stopped&&filters.some(f=>f.min||f.max)&&filters.every(f=>{
        if(!f.min&&!f.max)return true;
        const value=r[f.field];
        return value!=null&&(!f.min||value>=+f.min)&&(!f.max||value<=+f.max);
      })||board==='ALL'||board==='WATCHLIST'&&(watchlist?.includes(r.symbol)??r.inWatchlist)||r.board===board||
      (group||board==='HOLD')&&valid.has(r.symbol)||board==='MOVE'&&!stopped&&r.changePct!=null&&Math.abs(r.changePct)>=5);
    const {field,dir}=sort;
    if(dir)subset.sort((a,b)=>a[field]==null?b[field]==null?0:1:b[field]==null?-1:dir*(a[field]!-b[field]!));
    return subset;
  },[query,list,board,group,notes,holdings,sort,filters,stopped,watchlist?.join(',')]);
  function switchTo(id:string){if(id==='筛选')open(true);search('');setBoard(id);more(100)}
  function add(ids:string[]){
    if(group)save(groups.map(g=>g===group?{...g,ids:[...new Set([...g.ids,...ids])]}:g));
  }
  function fmt(r:Row,f:Field){
    const v=r[f];
    return f==='changePct'?percent(v):f==='volumeLots'||f==='turnoverCny'?compact(v):number(v);
  }
  async function sync(){
    wait(true);
    try{await request('/api/tushare/sync-directory',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({backgroundRetry:false})});reload(v=>v+1)}
    catch{fail('目录同步失败')}finally{wait(false)}
  }
  return <aside className="tc-list" aria-label="证券列表" style={{'--price-width':widths[0]+'px','--move-width':widths[1]+'px'} as React.CSSProperties}>
    <div className="tc-tools tc-filter">
      <button aria-pressed={board==='WATCHLIST'} onClick={()=>switchTo('WATCHLIST')}>自选</button>
      <button aria-pressed={board==='ALL'} onClick={()=>switchTo('ALL')}>全市场</button>
      <select aria-label="筛选板块" value={board==='ALL'||board==='WATCHLIST'?'':board} onChange={e=>switchTo(e.target.value)}>
        <option value="" disabled>观察组</option><option value="筛选">动态筛选</option><option value="HOLD">我的持仓</option><option value="MOVE">涨跌 ≥ 5%</option>
        {groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
        {Object.entries(boards).slice(2).map(([id,v])=><option key={id} value={id}>{v}</option>)}
      </select>
    </div>
    <label className="tc-search"><Search size={14}/><input aria-label="列表搜索证券" type="search" value={query}
      placeholder="代码、名称、拼音、行业、标签" onChange={e=>{search(e.target.value);more(100)}}
      onKeyDown={e=>{if(e.key==='Enter'&&rows[0]&&!e.nativeEvent.isComposing)onSelect(rows[0].symbol)}}/></label>
    <div className="m02-fine"><span>{stopped?error||'报价待核':active?status?.session.phase:status?.closeDay+' 收盘'}</span>
      <button onClick={()=>open(!edit)}>{edit?'收起设置':'分组 / 列设置'}</button></div>
    {edit&&<div className="m02-edit">
      <div className="tc-tools">{columns.map((f,i)=><label key={i}><select aria-label={'字段 '+(i+1)} value={f} onChange={e=>display(columns.map((v,j)=>i===j?e.target.value as Field:v))}>
        {Object.entries(fields).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><br/>
        <input type="range" min={46} max={88} value={widths[i]} onChange={e=>width(widths.map((v,j)=>i===j?+e.target.value:v))}/></label>)}</div>
      <div className="tc-tools"><button aria-pressed={board==='筛选'} onClick={()=>switchTo('筛选')}>动态筛选</button><small>同时满足 · 缺值排除</small></div>
      {filters.map((f,i)=>{
        const patch=(part:Partial<Filter>)=>{filter(filters.map((v,j)=>j===i?{...v,...part}:v));switchTo('筛选')};
        return <div className="tc-tools m02-condition" key={i}><select aria-label={'筛选字段 '+(i+1)} value={f.field} onChange={e=>patch({field:e.target.value as Field,min:'',max:''})}>
          {Object.entries(fields).map(([k,v])=><option key={k} value={k}>{k==='turnoverCny'?'金额元':v}</option>)}</select>
          <input type="number" step="any" aria-label={'下限 '+(i+1)} placeholder="下限" value={f.min} onChange={e=>patch({min:e.target.value})}/>
          <input type="number" step="any" aria-label={'上限 '+(i+1)} placeholder="上限" value={f.max} onChange={e=>patch({max:e.target.value})}/></div>
      })}
      <input placeholder="新观察组名称" maxLength={20} value={name} onChange={e=>label(e.target.value)}/>
      <div className="tc-tools"><button disabled={!name.trim()} onClick={()=>{
        const id='group-'+crypto.randomUUID();save([...groups,{id,name:name.trim(),ids:[selected]}]);switchTo(id);label('');
      }}>＋ 建组并加入当前股</button></div>
      {group&&<><textarea rows={2} placeholder="批量代码，逗号或空格分隔" value={batch} onChange={e=>enter(e.target.value)}/>
        <div className="tc-tools"><button onClick={()=>{
          const ids=batch.split(/[,，\s]+/).map(v=>tryNormalizeAShareSymbol(v)).filter((v):v is string=>!!v&&list.some(r=>r.symbol===v));
          if(ids.length){add(ids);enter('')}
        }}>加入匹配代码</button>
        <button onClick={()=>{
          const ids=new Set(batch.split(/[,，\s]+/).map(v=>tryNormalizeAShareSymbol(v)));
          save(groups.map(g=>g===group?{...g,ids:g.ids.filter(id=>!ids.has(id))}:g));enter('');
        }}>批量移出</button>
        <button onClick={()=>group.ids.includes(selected)?save(groups.map(g=>g===group?{...g,ids:g.ids.filter(id=>id!==selected)}:g)):add([selected])}>
          {group.ids.includes(selected)?'移出':'加入'}当前股</button>
        <button onClick={()=>{if(confirm('删除分组 '+group.name+'？')){save(groups.filter(g=>g!==group));switchTo('ALL')}}}>删组</button></div></>}
      <label>{selected}<textarea placeholder="标签、备注与关注原因" maxLength={160} value={notes[selected]??''} onChange={e=>annotate({...notes,[selected]:e.target.value})}/></label>
    </div>}
    {query&&<div className="m02-fine">含主题词按行业映射的候选，需核实业务</div>}
    {board==='筛选'&&!query&&!edit&&<div className="m02-fine">{filters.filter(v=>v.min||v.max).map(v=>fields[v.field]+' '+(v.min||'…')+' ~ '+(v.max||'…')).join(' · ')||'请在设置中填写条件'}</div>}
    {board==='HOLD'&&!query&&<div className="m02-fine">{book||'核对组合…'}</div>}
    <div className="tc-columns tc-small"><span>证券</span>{columns.map((f,i)=><button key={i} onClick={()=>order({field:f,dir:sort.field!==f?-1:sort.dir===-1?1:sort.dir===1?0:-1})}>
      {f==='latestPrice'&&!active?'收盘价':fields[f]}{sort.field===f&&sort.dir!==0?(sort.dir>0?'↑':'↓'):''}</button>)}</div>
    <div className="tc-scroll" key={board+query} onScroll={e=>{const el=e.currentTarget;if(el.scrollHeight-el.scrollTop-el.clientHeight<350)more(n=>n+100)}}>
      {!rows.length&&<p className="tc-empty">{stopped&&!query&&(board==='筛选'||board==='MOVE')?'报价不可用，暂停动态筛选':list.length?'暂无匹配证券':error||'读取证券目录…'}</p>}
      {rows.slice(0,page).map(r=>{
        const watched=watchlist?.includes(r.symbol)??r.inWatchlist;
        const tick=r.symbol===selected&&live&&!!active===(live.origin==='REAL_AUTHORIZED')?live:null;
        const item=tick?{...r,latestPrice:tick.lastPrice,changePct:tick.changePct,latestUpdatedAt:tick.eventTime,volumeLots:tick.volumeLots,turnoverCny:tick.turnoverCny}:r;
        return <div className="tc-row" key={item.symbol} data-active={selected===item.symbol}>
          <button className="tc-star" aria-label={(watched?'移出自选 ':'加入自选 ')+item.name} aria-pressed={watched} onClick={()=>onToggle(item)}><Star size={13} fill={watched?'currentColor':'none'}/></button>
          <button className="tc-columns" aria-current={selected===item.symbol} onClick={()=>onSelect(item.symbol)}
            title={[item.name,item.industry,tags.get(item.industry??''),item.latestUpdatedAt??'无报价',notes[item.symbol]].filter(Boolean).join(' · ')}>
            <span><b>{item.name}</b><small>{item.symbol} {notes[item.symbol]&&'◆'}</small></span>
            {columns.map((f,i)=><span key={i} style={{color:!stopped&&['latestPrice','changePct'].includes(f)?tone(item.changePct):undefined}}>{stopped?'—':fmt(item,f)}</span>)}
          </button>
        </div>;
      })}
    </div>
    <div className="tc-tools tc-listfoot"><span>{query?'全市场匹配 ':'显示 '}{rows.length} · 目录 {list.length.toLocaleString()}</span>
      {tushare&&<button aria-label="同步证券目录" disabled={busy} onClick={sync}><RefreshCw size={13}/></button>}</div>
  </aside>;
}

export function number(n?:number|null) { return n==null || !Number.isFinite(n) ? '—' : n.toFixed(2) }
export function localTime(value?:string|null) {
  if (!value) return '—';
  if (value.includes('Asia/Shanghai')) return value.replace(' Asia/Shanghai','');
  const dt = new Date(value);
  return Number.isFinite(+dt) ? dt.toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}) : '—';
}

function Metrics({rows}:{rows:[string, ReactNode][]}) {
  return <dl className="tc-metrics">{rows.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

export function TerminalDetails({stale,live,bundle,onSector,onEvent,onDisclosure,...history}: HistoryControls & {stale?:boolean;live?:MarketTerminalBundle['snapshot'];bundle:MarketTerminalBundle;onDisclosure?:(id:string)=>void;onEvent?:(from:string,to:string)=>void;onSector?:(sector?:string)=>void}) {
  const { dailyBasic:d,instrument,announcements } = bundle;
  const s=live??bundle.snapshot;
  const l=live?(live.prevClose&&instrument?calculatePriceLimits(live.prevClose,instrument.board,instrument.stStatus):null):bundle.priceLimits;
  const industry = instrument?.industry;
  const quote = (price?:number|null) => <span style={{color:price && s?.prevClose?tone(price-s.prevClose):undefined}}>{number(price)}</span>;
  return <aside className="tc-details" aria-label="行情详情">
    <h3>行情快照 <small>{stale&&live?'STALE · 上次报价':s?.origin==='REAL_AUTHORIZED'?'授权源':s?.origin==='DELAYED'?'延迟 · 非实时':'暂无报价'}</small></h3>
    {s ? <><Metrics rows={[
      ['涨跌额',s.prevClose&&s.lastPrice?number(s.lastPrice-s.prevClose):'—'],['振幅',s.highPrice&&s.lowPrice&&s.prevClose?percent((s.highPrice-s.lowPrice)/s.prevClose*100):'—'],
      ['开盘',quote(s?.openPrice)],['昨收',number(s?.prevClose)],['最高',quote(s?.highPrice)],['最低',quote(s?.lowPrice)],
      ['成交量',compact(s?.volumeLots,'手')],['成交额',compact(s?.turnoverCny,'元')],
      ['估算涨停',quote(l?.upperLimitPrice)],['估算跌停',quote(l?.lowerLimitPrice)],
    ]}/>
    <div className="tc-note">
      <span>{s?.source ?? '—'}</span>
      <span>行情 {localTime(s?.eventTime)}</span><span>接收 {localTime(s?.receivedTime)}</span>
      <span>报价年龄 {Math.max(0,Math.floor((Date.now()-Date.parse(s.eventTime))/1000)).toLocaleString()} 秒 · 请求 {s.latencyMs} ms</span>
      {instrument&&<span>{instrument.listingStatus==='LISTED'?'已上市':instrument.listingStatus} · {instrument.stStatus==='NORMAL'?'无 ST 标记':instrument.stStatus}</span>}
    </div></> : <div className="tc-empty">Tushare 快照不可用<br/>K 线与估值按各自时点展示</div>}
    <TerminalDepth key={bundle.symbol} symbol={bundle.symbol} quote={live} stale={stale}/>
    <HistoryCoverage {...history} bundle={bundle}/>
    <h3>估值与流动性 <small>{d?.origin==='DELAYED' && '缓存 · '}{d?.tradeDate ?? '暂无数据'}</small></h3>
    <Metrics rows={[
      ['市盈率 TTM',number(d?.peTtm)],['市净率',number(d?.pb)],['换手率',d?.turnoverRatePct==null?'—':number(d.turnoverRatePct)+'%'],['量比',number(d?.volumeRatio)],
      ['总市值',compact(d?.totalMvCny)],['流通市值',compact(d?.circMvCny)],
    ]}/>
    <div className="tc-note">{d?.source && <span>{d.source}</span>}<button onClick={()=>onSector?.(industry)}>{industry || '板块分析'} ↗</button></div>
    <h3>公司公告 <small>{bundle.trace?.some(s=>s.id==='news' && s.state==='cached') && '缓存 · '}巨潮资讯</small></h3>
    {onEvent && <div className="tc-note">披露日前一交易日至后一交易日收盘对照。仅供回看，不推断因果。</div>}
    {announcements.length ? announcements.map(a=>{
      const event=onEvent && disclosureWindow(bundle,a);
      const link=safeDisclosureLink(a.adjunctUrl);
      const proof=bundle.disclosureEvidence?.find(p=>p.announcementId===a.announcementId);
      return <div className="tc-news" key={a.announcementId} data-id={a.announcementId}>
        <a href={link} target="_blank" rel="noopener noreferrer">
          <small title={'披露 '+localTime(a.disclosedTime)+' · 采集 '+localTime(a.receivedTime)+' · 证据可用 '+localTime(proof?.availableTime)}>{a.disclosedTime===a.receivedTime?'披露日期未知':shanghaiDay(a.disclosedTime)} {link && <ExternalLink size={11}/>}</small>{a.title}
        </a>
        {proof && link && <details className="tr-citation">
          <summary>规则分类 · {EVENT_TYPE_LABELS[proof.eventType]} · 第 {proof.page} 页</summary>
          <p>{proof.excerpt}</p><a href={link+'#page='+proof.page} target="_blank" rel="noopener noreferrer">定位原文 ↗</a>
          <small title={'PDF SHA-256 '+proof.hash}>提取 {localTime(proof.availableTime)} · 仅供核对</small>
        </details>}
        <div className="tr-news-actions">{event && <button onClick={()=>onEvent?.(event.from,event.to)}>
          图上对照 {event.from.slice(5)} → {event.to.slice(5)} <b style={{color:tone(event.change)}}>{percent(event.change)}</b>
        </button>}
        {link && onDisclosure && /^\d{4,32}$/.test(a.announcementId) && a.secCode===bundle.symbol.split('.')[0] &&
          <button onClick={()=>onDisclosure(a.announcementId)}>核对原文 ↗</button>}</div>
      </div>;
    }) : <div className="tc-empty">暂无可核验公告</div>}
  </aside>;
}

