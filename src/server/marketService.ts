import {
  calculatePriceLimits,
  getPriceLimitRatio,
  normalizeAShareSymbolInput,
  parseAShareSymbol,
  tryNormalizeAShareSymbol,
} from '../core/ashareRules.ts';
import { summarizeCachedMarketBreadth } from '../core/advancedPortfolio.ts';
import {
  computeNormalizedComparison,
  summarizeIndustryBreadth,
} from '../core/marketTerminalMath.ts';
import {
  parseCninfoAnnouncements,
} from '../core/parsers.ts';
import type {
  AdjustmentType,
  AnnouncementItem,
  DailyBar,
  InstrumentPriceLimits,
  MajorIndexQuote,
  MarketPanoramaBundle,
  MarketSnapshot,
  MarketTerminalBundle,
  TerminalStep,
  NormalizedCompareSeries,
  Timeframe,
  WatchlistInstrument,
} from '../domain/types.ts';
import type { InvestmentStore } from './storage.ts';
import { aggregateHistory, closingQuote, completedDay } from './relayHistory.ts';
import { completedSessions, DAILY_FIELDS } from './marketDailyTables.ts';
import { liveSession } from './liveMarket.ts';
import { parseTushareTable, type TushareTableResponse } from '../core/tushareClient.ts';
import { verifyCitationsAgainstChunks } from '../core/intelligence.ts';
import { isUsableQuote } from './marketDataQuality.ts';
import {
  fetchTushareDailyBars,
  fetchTushareDailyBasic,
  syncTushareTradeCalendar,
  getTushareClient,
} from './tushareService.ts';

export async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 5500,
): Promise<{ status: number; buffer: Buffer; latencyMs: number; receivedTime: string }> {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) InvestmentOS/0.2',
        ...(options.headers || {}),
      },
    });
    const buffer = Buffer.from(await res.arrayBuffer());
    return {
      status: res.status,
      buffer,
      latencyMs: Date.now() - start,
      receivedTime: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timer);
  }
}

const RTK_SNAPSHOT_FIELDS = 'ts_code,name,pre_close,high,open,low,close,vol,amount,trade_time';

/** rt_k 实时快照（vol 为股、amount 为元）→ MarketSnapshot；仅接受与预期交易日一致的当日快照。 */
export function rtkClosingSnapshot(table: TushareTableResponse, symbol: string, name: string,
  expectedDay: string | undefined, latencyMs: number, now = new Date()): MarketSnapshot | null {
  if (table.code !== 0 || table.data?.has_more) return null;
  const rows = parseTushareTable(table).filter(r => r.ts_code === symbol);
  if (rows.length !== 1) return null;
  const r = rows[0];
  const tradeTime = String(r.trade_time ?? '');
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(tradeTime)) return null;
  const day = tradeTime.slice(0, 10);
  if (expectedDay ? day !== expectedDay : day < completedDay(now)) return null;
  const values = [r.close, r.pre_close, r.open, r.high, r.low, r.vol, r.amount].map(Number);
  const [lastPrice, prevClose, openPrice, highPrice, lowPrice, shares, turnoverCny] = values;
  if (!values.every(Number.isFinite) || lastPrice <= 0 || prevClose <= 0 || openPrice <= 0 ||
      lowPrice <= 0 || highPrice <= 0 || shares < 0 || turnoverCny < 0 ||
      lowPrice > Math.min(openPrice, lastPrice) || highPrice < Math.max(openPrice, lastPrice)) return null;
  if (shares > 0 && (turnoverCny / shares < lowPrice * 0.998 || turnoverCny / shares > highPrice * 1.002)) return null;
  return {
    symbol, name: String(r.name || name), source: 'Tushare rt_k', origin: 'REAL_AUTHORIZED',
    lastPrice, prevClose, openPrice, highPrice, lowPrice,
    changePct: Math.round((lastPrice / prevClose - 1) * 1000000) / 10000,
    volumeLots: shares / 100, turnoverCny,
    eventTime: tradeTime.replace(' ', 'T') + '+08:00', receivedTime: now.toISOString(), latencyMs,
    notes: '当日实时快照（rt_k），盘中随行情更新；非交易所日线收盘数据。',
  };
}

/** Legacy public function name retained for portfolio and quant consumers. No other provider is queried. */
export async function syncSnapshotWithFailover(store: InvestmentStore, rawSymbol:string): Promise<{
  snapshot:MarketSnapshot|null; failoverUsed:boolean; failoverReason?:string;
}> {
  const {symbol}=parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const name=store.getInstrument(symbol)?.name || symbol;
  const now=new Date();
  const session=liveSession(store, now);
  const expected=completedSessions(store).dates.at(-1);

  const save = (snapshot:MarketSnapshot, latencyMs:number, sourceId:string,
    status:'OK'|'FAILOVER', message:string) => {
    const previous=store.getReplayTicks(symbol,1)[0];
    if(previous?.eventTime!==snapshot.eventTime || previous?.lastPrice!==snapshot.lastPrice || previous?.source!==snapshot.source)
      store.saveSnapshotTick(snapshot);
    store.recordQualityEvent(sourceId,symbol,status,200,latencyMs,message);
  };
  const readRtK = async (expectedDay:string|undefined) => {
    const res=await getTushareClient().callApi('rt_k',{ts_code:symbol},RTK_SNAPSHOT_FIELDS,{timeoutMs:10000});
    const snapshot=rtkClosingSnapshot(res.table,symbol,name,expectedDay,res.latencyMs,now);
    if(!isUsableQuote(snapshot))throw Error(expectedDay?`没有 ${expectedDay} 的当日快照`:'没有当日有效快照');
    return {snapshot,latencyMs:res.latencyMs};
  };
  const readDaily = async () => {
    const end=completedDay(now);
    const start=new Date(Date.parse(end)-21*86400000).toISOString().slice(0,10);
    const res=await getTushareClient().callApi('daily',{
      ts_code:symbol, start_date:start.replaceAll('-',''), end_date:end.replaceAll('-',''),
    },DAILY_FIELDS,{timeoutMs:10000});
    const snapshot=closingQuote(res.table,symbol,name,res.latencyMs,now);
    if(!isUsableQuote(snapshot))throw Error('没有有效的收盘记录');
    const day=snapshot.eventTime.slice(0,10);
    if(expected && day<expected)throw Error(`STALE · 最近收盘为 ${day}，预期 ${expected}，请核对停牌或数据更新`);
    return {snapshot,latencyMs:res.latencyMs};
  };

  if (session.active) {
    // 盘中：实时状态优先用 rt_k；daily 的最近收盘仍是独立历史数据（见 K 线/历史接口）。
    let rtReason='';
    try {
      const {snapshot,latencyMs}=await readRtK(session.day);
      save(snapshot,latencyMs,'tushare-rt_k','OK',`${session.day} 盘中实时快照 · rt_k`);
      return {snapshot,failoverUsed:false};
    } catch(e) {
      rtReason=e instanceof Error?e.message:'请求失败';
    }
    try {
      const {snapshot,latencyMs}=await readDaily();
      const day=snapshot.eventTime.slice(0,10);
      save(snapshot,latencyMs,'tushare-daily','FAILOVER',`rt_k 盘中不可用（${rtReason}），改用 daily ${day} 最近收盘`);
      return {snapshot,failoverUsed:true,failoverReason:`Tushare rt_k 盘中不可用，已改用 daily 最近收盘：${rtReason}`};
    } catch(e) {
      const reason='Tushare rt_k · UNAVAILABLE · '+rtReason+'；daily 回退失败 · '+(e instanceof Error?e.message:'请求失败');
      store.recordQualityEvent('tushare-rt_k',symbol,'ERROR',null,0,reason);
      return {snapshot:null,failoverUsed:false,failoverReason:reason};
    }
  }

  // 非盘中：最近收盘优先用 daily；盘后 daily 尚未发布当日数据时，用 rt_k 当日快照补位。
  let dailyReason='';
  try {
    const {snapshot,latencyMs}=await readDaily();
    const day=snapshot.eventTime.slice(0,10);
    save(snapshot,latencyMs,'tushare-daily','OK',`${day} 收盘 · 非实时`);
    return {snapshot,failoverUsed:false};
  } catch(e) {
    dailyReason=e instanceof Error?e.message:'请求失败';
  }
  try {
    const {snapshot,latencyMs}=await readRtK(expected);
    const day=snapshot.eventTime.slice(0,10);
    save(snapshot,latencyMs,'tushare-daily','FAILOVER',`daily 未更新（${dailyReason}），改用 rt_k ${day} 实时快照`);
    return {snapshot,failoverUsed:true,failoverReason:`Tushare daily 未更新，已改用 rt_k 实时快照：${dailyReason}`};
  } catch(e) {
    const reason='Tushare daily · UNAVAILABLE · '+dailyReason+'；rt_k 回退失败 · '+(e instanceof Error?e.message:'请求失败');
    store.recordQualityEvent('tushare-daily',symbol,'ERROR',null,0,reason);
    return {snapshot:null,failoverUsed:false,failoverReason:reason};
  }
}

export async function syncKlineBars(store:InvestmentStore,rawSymbol:string,timeframe:Timeframe,
  adjustment:AdjustmentType,limit:120|480|1200=120,onError?:(reason:string)=>void):Promise<DailyBar[]> {
  const {symbol}=parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  try {
    if(!getTushareClient().isConfigured())throw Error('未配置 Tushare');
    const days=timeframe==='month'?Math.min(13500,limit*31+32):timeframe==='week'?limit*7+21:limit*2+14;
    const daily=await fetchTushareDailyBars(store,symbol,adjustment,days);
    if(!daily.length)throw Error('没有有效日线或复权因子不完整');
    return aggregateHistory(daily,timeframe).slice(-limit);
  } catch(e) {
    onError?.(e instanceof Error?e.message:'K 线请求失败');
    store.recordQualityEvent('tushare-history',symbol,'ERROR',null,0,
      'UNAVAILABLE · '+(e instanceof Error?e.message:'K 线请求失败'));
    return [];
  }
}

/** Search the local stock_basic directory. Never create a listing just because a code looks valid. */
export async function searchAShareStocks(store:InvestmentStore,rawQuery:string,limit=25):Promise<WatchlistInstrument[]> {
  return store.listInstruments(rawQuery.trim(),limit);
}

export function cninfoPage(json: any) {
  const count = json?.totalRecordNum;
  const empty = count === 0 && json?.totalAnnouncement === 0 && json?.hasMore === false;
  // The public endpoint uses null specifically for a confirmed zero-count page.
  if (json?.announcements === null && empty) return {rows: [], total: 0};
  if (!Array.isArray(json?.announcements) ||
      (!json.announcements.length && (!empty || json?.totalpages > 0)) ||
      (typeof count === 'number' && count < json.announcements.length))
    throw new Error('巨潮未返回可用公告列表');
  return {rows: json.announcements as unknown[], total: Number.isInteger(count) ? count as number : null};
}

export async function syncCninfoAnnouncements(
  store: InvestmentStore,
  rawSymbol: string,
  options: { signal?: AbortSignal; strict?: boolean; keyword?: string; onSource?: (data: Buffer, received: string) => void;
    onCount?: (total:number|null, fetched:number)=>void } = {},
): Promise<AnnouncementItem[]> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const cninfoColumn =
    parsed.exchange === 'SH' ? 'sse' : parsed.exchange === 'SZ' ? 'szse' : 'third';
  const cninfoUrl = 'https://www.cninfo.com.cn/new/hisAnnouncement/query';

  try {
    let stockParam = parsed.code;
    try {
      const searchUrl = `https://www.cninfo.com.cn/new/information/topSearch/query?keyWord=${encodeURIComponent(parsed.code)}&maxNum=5`;
      const sr = await fetchWithTimeout(
        searchUrl,
        { method: 'POST', signal: options.signal, redirect: 'error', headers: { Referer: 'https://www.cninfo.com.cn/' } },
        3500,
      );
      if (sr.status === 200) {
        const searchList = JSON.parse(sr.buffer.toString('utf8')) as Array<{
          code?: string;
          orgId?: string;
        }>;
        const matched = Array.isArray(searchList)
          ? searchList.find((x) => x.code === parsed.code && typeof x.orgId === 'string')
          : undefined;
        if (matched?.orgId) {
          stockParam = `${parsed.code},${matched.orgId}`;
        }
      }
    } catch {
      options.signal?.throwIfAborted();
      // ignore topSearch failure and try bare code
    }

    const body = new URLSearchParams({
      pageNum: '1',
      pageSize: '12',
      column: cninfoColumn,
      tabName: 'fulltext',
      stock: stockParam,
      ...(options.keyword ? { searchkey: options.keyword } : {}),
    }).toString();

    const r = await fetchWithTimeout(cninfoUrl, {
      method: 'POST',
      signal: options.signal,
      redirect: 'error',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: 'https://www.cninfo.com.cn/new/commonUrl/pageOfSearch?url=disclosure/list/search',
      },
      body,
    });
    options.signal?.throwIfAborted();
    if (r.status !== 200) throw new Error('巨潮公告接口 HTTP ' + r.status);
    const json = JSON.parse(r.buffer.toString('utf8'));
    const page = cninfoPage(json);
    const rows = (page.rows as {secCode?:string; announcementTime?:number}[]).filter(row =>
      row?.secCode === parsed.code && typeof row.announcementTime === 'number' &&
      row.announcementTime > 0 && row.announcementTime <= Date.parse(r.receivedTime));
    const items = parseCninfoAnnouncements({ announcements: rows }, r.receivedTime);
    if (!items.length && page.rows.length) throw new Error('巨潮公告代码或披露时间不符');
    options.onCount?.(page.total,page.rows.length);
    options.onSource?.(r.buffer, r.receivedTime);
    if (r.status === 200 && items.length > 0) {
      store.saveAnnouncements(parsed.symbol, items);
      store.recordQualityEvent(
        'cninfo-announcements',
        parsed.symbol,
        'OK',
        r.status,
        r.latencyMs,
        `同步 ${items.length} 条巨潮公告`,
      );
    }
    if (options.strict) return items;
  } catch (err) {
    options.signal?.throwIfAborted();
    store.recordQualityEvent(
      'cninfo-announcements',
      parsed.symbol,
      'ERROR',
      null,
      0,
      err instanceof Error ? err.message : '公告同步失败',
    );
    if (options.strict) throw err;
  }

  return store.getAnnouncements(parsed.symbol, 15);
}

function checkSessions(store:InvestmentStore){
  const {dates,verified}=completedSessions(store);
  return {lastClose:dates.at(-1),verified,missing:[] as string[],unknown:[] as string[]};
}

export async function checkTradingDates(store:InvestmentStore,bars:DailyBar[],sync=syncTushareTradeCalendar){
  const observed=new Set(bars.map(b=>b.date));
  const start=Date.parse(bars[0].date),end=Date.parse(bars.at(-1)!.date);
  function inspect(){
    const calendar=checkSessions(store);
    const through=calendar.verified&&calendar.lastClose?Math.max(end,Date.parse(calendar.lastClose)):end;
    for(let t=start;t<=through;t+=86400000){
      const date=new Date(t).toISOString().slice(0,10);
      const day=store.getTradingCalendarDay(date);
      if(!day || (!day.isOpen && observed.has(date)))calendar.unknown.push(date);
      else if(day.isOpen && !observed.has(date))calendar.missing.push(date);
    }
    return calendar;
  }
  const first=inspect();
  if(!first.unknown.length && first.verified)return {...first,repair:'本地日历'};
  // Bound the request to the daily history and recently completed sessions.
  const from=new Date(Math.min(start,Date.now()-15*86400000)).toISOString().slice(0,10);
  try {
    const res=await sync(store,from.replaceAll('-',''),completedDay().replaceAll('-',''));
    return {...inspect(),repair:`同步 ${res.savedCount} 天`};
  } catch {
    return {...first,repair:'trade_cal 补取失败'};
  }
}

// Match an extracted event against the currently stored PDF, never by ticker alone.
export function terminalEvidence(store:InvestmentStore,symbol:string,announcements:AnnouncementItem[],now=Date.now()){
  if(!announcements.length)return [];
  const events=store.listIntelligenceEvents({symbol,limit:60});
  return announcements.flatMap(a=>{
    const event=events.find(e=>e.announcementId===a.announcementId && e.title===a.title && e.disclosedTime===a.disclosedTime);
    if(!event?.availableTime || !(Date.parse(a.disclosedTime)<=Date.parse(event.availableTime) && Date.parse(event.availableTime)<=now))return [];
    const {document:doc,chunks}=store.getAnnouncementDocumentBundle(a.announcementId);
    if(doc?.status!=='INGESTED' || doc.symbol!==symbol || doc.adjunctUrl!==a.adjunctUrl || !/^[a-f0-9]{64}$/.test(doc.sha256) ||
      !(Date.parse(doc.ingestedAt)<=Date.parse(event.availableTime)))return [];
    const cite=verifyCitationsAgainstChunks(event.citations,chunks.filter(c=>c.symbol===symbol)).find(c=>c.verified && c.announcementId===a.announcementId);
    return cite?[{announcementId:a.announcementId,eventType:event.eventType,page:cite.pageNumber,excerpt:cite.quoteExcerpt,
      availableTime:event.availableTime,hash:doc.sha256}]:[];
  });
}

export async function syncTerminalBundle(
  store: InvestmentStore,
  rawSymbol: string,
  timeframe: Timeframe,
  adjustment: AdjustmentType,
  limit: 120 | 480 | 1200 = 120,
  onStep?: (step:TerminalStep)=>void,
): Promise<MarketTerminalBundle> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const trace:TerminalStep[]=[];
  async function track<T>(id:TerminalStep['id'],load:()=>Promise<T>,describe:(value:T)=>[TerminalStep['state'],string]) {
    const start=performance.now();
    onStep?.({id,state:'running',elapsedMs:0,detail:'请求中'});
    const value=await load();
    const [state,detail]=describe(value);
    const step={id,state,detail,elapsedMs:Math.round(performance.now()-start)};
    trace.push(step);
    onStep?.(step);
    return value;
  }
  let basicError='',historyError='',newsError='';
  const [snapRes, bars, announcements, dailyBasic] = await Promise.all([
    track('quote',()=>syncSnapshotWithFailover(store, parsed.symbol), r=>r.snapshot
      ? ['ready',r.snapshot.source==='Tushare rt_k'
          ? r.snapshot.eventTime.slice(0,10)+' 实时快照 · rt_k'
          : r.snapshot.eventTime.slice(0,10)+' 收盘 · 非实时']
      : ['failed',r.failoverReason || '无报价']),
    track('bars',()=>syncKlineBars(store, parsed.symbol, timeframe, adjustment, limit,e=>historyError=e), rows=>rows.length
      ? ['ready',`${rows.length} 根 · ${rows[0].date} 至 ${rows.at(-1)!.date}`] : ['failed',historyError || '无有效 K 线']),
    track('news',()=>syncCninfoAnnouncements(store, parsed.symbol,{strict:true}).catch(e=>{
      newsError=typeof e?.message==='string' && e.message.startsWith('巨潮')?e.message:'巨潮连接或解析失败';
      return store.getAnnouncements(parsed.symbol,15).map(a=>({...a,origin:'DELAYED' as const}));
    }), rows=>newsError ? [rows.length?'cached':'failed',`${newsError} · 缓存 ${rows.length} 条`]
      : [rows.length?'ready':'empty',`匹配 ${rows.length} 条披露`]),
    track('basic',()=>fetchTushareDailyBasic(store, parsed.symbol,e=>basicError=e), row=>basicError
      ? [row?'cached':'failed',basicError+(row?' · '+row.tradeDate:'')] : row?['ready',row.tradeDate]:['empty','无估值记录']),
  ]);
  const calendar=timeframe==='day' && bars.length
    ? await track('calendar',()=>checkTradingDates(store,bars), c=>[
        !c.verified || c.unknown.length?'failed':'ready',
        `${c.repair} · ${c.missing.length} 个交易日缺记录 · ${c.unknown.length} 天待核${c.verified?'':' · 最近交易日未核实'}`])
    : checkSessions(store);

  const instrument = store.getInstrument(parsed.symbol);
  const effectiveBoard = instrument?.board ?? parsed.board;
  const effectiveSt = instrument?.stStatus ?? 'NORMAL';
  const market=store.getCurrentMarket();
  const intraday=market?.get(parsed.symbol)??null;
  const prevClose = (market?intraday:snapRes.snapshot)?.prevClose ?? null;
  let priceLimits: InstrumentPriceLimits;
  if (prevClose !== null && prevClose > 0) {
    const limits = calculatePriceLimits(prevClose, effectiveBoard, effectiveSt);
    priceLimits = {
      limitRatioPct: Math.round(limits.limitRatio * 100),
      upperLimitPrice: limits.upperLimitPrice,
      lowerLimitPrice: limits.lowerLimitPrice,
      lotSize: 100,
      tickSize: 0.01,
    };
  } else {
    priceLimits = {
      limitRatioPct: Math.round(getPriceLimitRatio(effectiveBoard, effectiveSt) * 100),
      upperLimitPrice: null,
      lowerLimitPrice: null,
      lotSize: 100,
      tickSize: 0.01,
    };
  }

  return {
    symbol: parsed.symbol,
    timeframe,
    adjustment: bars[0]?.adjustment ?? adjustment,
    calendar,trace,
    failoverUsed: snapRes.failoverUsed,
    failoverReason: snapRes.failoverReason || (!bars.length ? 'Tushare K 线不可用，请检查授权、复权因子及数据质量。' : undefined),
    instrument,
    priceLimits,
    dailyBasic,
    snapshot: snapRes.snapshot, intraday,
    bars,
    announcements,
    disclosureEvidence:terminalEvidence(store,parsed.symbol,announcements),
    replayTicks: store.getReplayTicks(parsed.symbol, 40),
    qualityEvents: store.getQualityEvents(parsed.symbol, 20),
    latencyStats: store.getLatencyStats(parsed.symbol),
    syncedAt: new Date().toISOString(),
  };
}

export async function fetchMarketPanorama(store:InvestmentStore):Promise<MarketPanoramaBundle> {
  const live=store.getCurrentBoard();
  const trading=live?.session.active;
  const previous=store.getLatestMarketSectorSnapshot();
  const board=previous?.tradeDate===store.expectedCloseDay()?previous:null;
  const fetchedAt=new Date().toISOString();
  const indices:MajorIndexQuote[]=trading?live.quotes:(board?.indices??[]).filter(i=>i.source.startsWith('Tushare')).map(i=>({
    symbol:i.symbol,name:i.name,lastPrice:i.lastPrice,prevClose:i.prevClose,changePct:i.changePct,
    turnoverCny:i.turnoverCny,eventTime:i.tradeDate?i.tradeDate+'T15:00:00+08:00':'',
    receivedTime:board!.syncedAt,latencyMs:0,source:i.source,origin:i.lastPrice==null?'UNAVAILABLE':'DELAYED',
  }));
  const rows=store.marketBreadthRows();
  const baseBreadth=summarizeCachedMarketBreadth(rows);
  const current=trading?live.board:board;
  const totalCachedTurnoverCny=current?.marketBreadth.totalTurnoverCny??null;
  // Exact limits require dated exchange limit data, not a generic +/-10% rule.
  const boardLimitUpCount=trading?null:board?.marketBreadth.limitUpCount??null;
  const boardLimitDownCount=trading?null:board?.marketBreadth.limitDownCount??null;
  const industryBreakdown=summarizeIndustryBreadth(rows,10);
  return {
    fetchedAt,indices,
    dataStatus:current?(trading?'INTRADAY':(board as {dataStatus?:'EOD'|'INCOMPLETE'}).dataStatus??'EOD'):'UNAVAILABLE',
    asOf:trading?live.board?.last:board?.tradeDate,
    error:trading?live.error:!board?'等待当期收盘截面':undefined,
    breadth: {
      ...baseBreadth,
      totalCachedTurnoverCny,
      boardLimitUpCount,
      boardLimitDownCount,
    },
    industryBreakdown,
  };
}

export async function compareSymbolsSeries(
  store: InvestmentStore,
  rawSymbols: readonly string[],
  timeframe: Timeframe,
  adjustment: AdjustmentType,
): Promise<NormalizedCompareSeries[]> {
  const uniqueSymbols: string[] = [];
  for (const raw of rawSymbols) {
    const norm = tryNormalizeAShareSymbol(raw);
    if (norm && !uniqueSymbols.includes(norm)) {
      uniqueSymbols.push(norm);
    }
    if (uniqueSymbols.length >= 4) break;
  }
  if (uniqueSymbols.length === 0) return [];

  const expected=completedSessions(store).dates.at(-1);
  const entries = await Promise.all(
    uniqueSymbols.map(async (sym) => {
      let bars = store.getDailyBars(sym, timeframe, adjustment);
      if (bars.length < 5 || bars.at(-1)?.date!==expected) {
        const refreshed=await syncKlineBars(store,sym,timeframe,adjustment);
        bars=refreshed.length?refreshed:bars.map(b=>({...b,origin:'DELAYED' as const}));
      }
      const inst = store.getInstrument(sym);
      return {
        symbol: sym,
        name: inst?.name || sym,
        adjustment: bars[0]?.adjustment ?? adjustment,
        bars,
      };
    }),
  );

  return computeNormalizedComparison(entries);
}

