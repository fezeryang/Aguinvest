import {
  calculatePriceLimits,
  getPriceLimitRatio,
  normalizeAShareSymbolInput,
  parseAShareSymbol,
  toEastmoneySecId,
  toPrefixedSymbol,
  tryNormalizeAShareSymbol,
} from '../core/ashareRules.ts';
import { summarizeCachedMarketBreadth } from '../core/advancedPortfolio.ts';
import {
  computeNormalizedComparison,
  summarizeIndustryBreadth,
} from '../core/marketTerminalMath.ts';
import {
  parseCninfoAnnouncements,
  parseEastmoneyQuote,
  parseSinaQuote,
  parseTencentDailyKline,
  parseTencentQuote,
  parseTencentSmartbox,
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
  NormalizedCompareSeries,
  Timeframe,
  WatchlistInstrument,
} from '../domain/types.ts';
import type { InvestmentStore } from './storage.ts';
import {
  fetchTushareDailyBars,
  fetchTushareDailyBasic,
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
      signal: controller.signal,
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

/**
 * Multi-source A-share snapshot sync with automatic failover:
 * Tencent -> Sina -> Eastmoney Single Quote -> UNAVAILABLE (never fabricates prices).
 */
export async function syncSnapshotWithFailover(
  store: InvestmentStore,
  rawSymbol: string,
): Promise<{
  snapshot: MarketSnapshot | null;
  failoverUsed: boolean;
  failoverReason?: string;
}> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const prefixed = toPrefixedSymbol(parsed.symbol);
  const emSecId = toEastmoneySecId(parsed.symbol);

  // 1. Primary: Tencent Snapshot
  const tencentUrl = `https://qt.gtimg.cn/q=${prefixed}`;
  let primaryErr = '';
  try {
    const r = await fetchWithTimeout(tencentUrl, {}, 4500);
    const text = new TextDecoder('gbk').decode(r.buffer);
    const snap = parseTencentQuote(text, parsed.symbol, r.receivedTime, r.latencyMs);
    if (r.status === 200 && snap && snap.lastPrice !== null) {
      store.saveSnapshotTick(snap);
      store.recordQualityEvent('tencent-quote', parsed.symbol, 'OK', r.status, r.latencyMs, '主源正常');
      return { snapshot: snap, failoverUsed: false };
    }
    primaryErr = `腾讯快照 HTTP ${r.status} 解析为空`;
    store.recordQualityEvent('tencent-quote', parsed.symbol, 'ERROR', r.status, r.latencyMs, primaryErr);
  } catch (err) {
    primaryErr = err instanceof Error ? err.message : '腾讯快照请求失败';
    store.recordQualityEvent('tencent-quote', parsed.symbol, 'ERROR', null, 0, primaryErr);
  }

  // 2. Failover 1: Sina Snapshot
  const sinaUrl = `https://hq.sinajs.cn/list=${prefixed}`;
  try {
    const r = await fetchWithTimeout(
      sinaUrl,
      { headers: { Referer: 'https://finance.sina.com.cn' } },
      4500,
    );
    const text = new TextDecoder('gbk').decode(r.buffer);
    const snap = parseSinaQuote(text, parsed.symbol, r.receivedTime, r.latencyMs);
    if (r.status === 200 && snap && snap.lastPrice !== null) {
      store.saveSnapshotTick(snap);
      store.recordQualityEvent(
        'sina-quote',
        parsed.symbol,
        'FAILOVER',
        r.status,
        r.latencyMs,
        `主源故障(${primaryErr})，已切换新浪备源`,
      );
      return {
        snapshot: snap,
        failoverUsed: true,
        failoverReason: `腾讯主源异常(${primaryErr})，已自动切换新浪快照`,
      };
    }
    store.recordQualityEvent('sina-quote', parsed.symbol, 'ERROR', r.status, r.latencyMs, '新浪快照解析为空');
  } catch (err) {
    store.recordQualityEvent(
      'sina-quote',
      parsed.symbol,
      'ERROR',
      null,
      0,
      err instanceof Error ? err.message : '新浪快照请求失败',
    );
  }

  // 3. Failover 2: Eastmoney Single Quote
  const emUrl = `https://push2.eastmoney.com/api/qt/stock/get?secid=${emSecId}&fields=f43,f57,f58,f46,f44,f45,f60,f47,f48,f170`;
  try {
    const r = await fetchWithTimeout(emUrl, {}, 4500);
    const json = JSON.parse(r.buffer.toString('utf8')) as unknown;
    const snap = parseEastmoneyQuote(json, parsed.symbol, r.receivedTime, r.latencyMs);
    if (r.status === 200 && snap && snap.lastPrice !== null) {
      store.saveSnapshotTick(snap);
      store.recordQualityEvent(
        'eastmoney-quote',
        parsed.symbol,
        'FAILOVER',
        r.status,
        r.latencyMs,
        `已切换东方财富备源`,
      );
      return {
        snapshot: snap,
        failoverUsed: true,
        failoverReason: `腾讯/新浪异常，已自动切换东方财富单股快照`,
      };
    }
  } catch (err) {
    store.recordQualityEvent(
      'eastmoney-quote',
      parsed.symbol,
      'ERROR',
      null,
      0,
      err instanceof Error ? err.message : '东方财富快照请求失败',
    );
  }

  return {
    snapshot: null,
    failoverUsed: true,
    failoverReason: `全部行情通道失败(${primaryErr})，保持 UNAVAILABLE 不使用假数据`,
  };
}

export async function syncKlineBars(
  store: InvestmentStore,
  rawSymbol: string,
  timeframe: Timeframe,
  adjustment: AdjustmentType,
): Promise<DailyBar[]> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const prefixed = toPrefixedSymbol(parsed.symbol);
  const effectiveAdj: 'QFQ' | 'NONE' = adjustment === 'NONE' ? 'NONE' : 'QFQ';
  const paramSuffix = effectiveAdj === 'QFQ' ? ',qfq' : '';
  const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${prefixed},${timeframe},,,120${paramSuffix}`;

  // For daily bars on BSE or when Tushare is configured & Tencent fails/lacks coverage, use Tushare HTTP proxy
  if (timeframe === 'day' && getTushareClient().isConfigured() && parsed.board === 'BSE') {
    try {
      const tsBars = await fetchTushareDailyBars(store, parsed.symbol, effectiveAdj);
      if (tsBars.length > 0) {
        return store.getDailyBars(parsed.symbol, timeframe, tsBars[0].adjustment);
      }
    } catch {
      // fall through to Tencent probe
    }
  }

  try {
    const r = await fetchWithTimeout(url, {}, 5500);
    const json = JSON.parse(r.buffer.toString('utf8')) as unknown;
    const bars = parseTencentDailyKline(json, prefixed, timeframe, effectiveAdj);
    if (r.status === 200 && bars.length > 0) {
      store.saveDailyBars(parsed.symbol, timeframe, bars);
      store.recordQualityEvent(
        'tencent-kline',
        parsed.symbol,
        'OK',
        r.status,
        r.latencyMs,
        `同步 ${timeframe}/${effectiveAdj} ${bars.length} 根 K 线`,
      );
      return store.getDailyBars(parsed.symbol, timeframe, bars[0].adjustment);
    }
    store.recordQualityEvent(
      'tencent-kline',
      parsed.symbol,
      'ERROR',
      r.status,
      r.latencyMs,
      `未返回 ${timeframe}/${effectiveAdj} 有效 K 线`,
    );
  } catch (err) {
    store.recordQualityEvent(
      'tencent-kline',
      parsed.symbol,
      'ERROR',
      null,
      0,
      err instanceof Error ? err.message : 'K 线同步失败',
    );
  }

  // Fallback to Tushare HTTP Proxy when daily bars are unavailable on public Tencent endpoint
  if (timeframe === 'day' && getTushareClient().isConfigured()) {
    try {
      const tsBars = await fetchTushareDailyBars(store, parsed.symbol, effectiveAdj);
      if (tsBars.length > 0) {
        return store.getDailyBars(parsed.symbol, timeframe, tsBars[0].adjustment);
      }
    } catch (err) {
      store.recordQualityEvent(
        'tushare-proxy',
        parsed.symbol,
        'ERROR',
        null,
        0,
        err instanceof Error ? err.message : 'Tushare 日线回退同步失败',
      );
    }
  }

  return store.getDailyBars(parsed.symbol, timeframe, effectiveAdj);
}

/**
 * Broker-style full A-share search:
 * 1. Searches local SQLite instruments table (full 5500+ directory once synced).
 * 2. Augments live via Tencent Smartbox (code, Chinese name, pinyin initials) & caches A-share hits.
 * 3. Infers valid 6-digit codes directly (e.g. 600519 -> 600519.SH, 002415 -> 002415.SZ).
 */
export async function searchAShareStocks(
  store: InvestmentStore,
  rawQuery: string,
  limit = 25,
): Promise<WatchlistInstrument[]> {
  const query = rawQuery.trim();
  if (!query) {
    return store.listInstruments('', limit);
  }

  const localHits = store.listInstruments(query, limit);
  const directSymbol = tryNormalizeAShareSymbol(query);

  // Query live Smartbox autocomplete when query is present and local matches might be incomplete
  if (query.length >= 1) {
    try {
      const sbUrl = `https://smartbox.gtimg.cn/s3/?v=2&q=${encodeURIComponent(query)}&t=all`;
      const r = await fetchWithTimeout(sbUrl, {}, 2500);
      if (r.status === 200) {
        const text = r.buffer.toString('utf8');
        const smartHits = parseTencentSmartbox(text);
        for (const hit of smartHits) {
          store.upsertInstrument(hit.symbol, hit.name, undefined, {
            pinyin: hit.pinyin,
            industry: hit.typeTag === 'ZS' ? '市场基准指数' : undefined,
          });
        }
      }
    } catch {
      // Online autocomplete is best-effort; local SQLite still returns results
    }
  }

  // Ensure a typed 6-digit A-share code is directly selectable even if not yet cached
  if (directSymbol && !store.listInstruments(directSymbol, 5).some((x) => x.symbol === directSymbol)) {
    store.upsertInstrument(directSymbol);
  }

  const merged = store.listInstruments(query, limit);
  if (merged.length >= localHits.length) {
    return merged;
  }
  return localHits;
}

export async function syncCninfoAnnouncements(
  store: InvestmentStore,
  rawSymbol: string,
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
        { method: 'POST', headers: { Referer: 'https://www.cninfo.com.cn/' } },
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
      // ignore topSearch failure and try bare code
    }

    const body = new URLSearchParams({
      pageNum: '1',
      pageSize: '12',
      column: cninfoColumn,
      tabName: 'fulltext',
      stock: stockParam,
    }).toString();

    const r = await fetchWithTimeout(cninfoUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: 'https://www.cninfo.com.cn/new/commonUrl/pageOfSearch?url=disclosure/list/search',
      },
      body,
    });
    const json = JSON.parse(r.buffer.toString('utf8')) as unknown;
    const items = parseCninfoAnnouncements(json, r.receivedTime);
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
  } catch (err) {
    store.recordQualityEvent(
      'cninfo-announcements',
      parsed.symbol,
      'ERROR',
      null,
      0,
      err instanceof Error ? err.message : '公告同步失败',
    );
  }

  return store.getAnnouncements(parsed.symbol, 15);
}

export async function syncTerminalBundle(
  store: InvestmentStore,
  rawSymbol: string,
  timeframe: Timeframe,
  adjustment: AdjustmentType,
): Promise<MarketTerminalBundle> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const [snapRes, bars, announcements, dailyBasic] = await Promise.all([
    syncSnapshotWithFailover(store, parsed.symbol),
    syncKlineBars(store, parsed.symbol, timeframe, adjustment),
    syncCninfoAnnouncements(store, parsed.symbol),
    fetchTushareDailyBasic(store, parsed.symbol),
  ]);

  const instrument = store.getInstrument(parsed.symbol);
  const effectiveBoard = instrument?.board ?? parsed.board;
  const effectiveSt = instrument?.stStatus ?? 'NORMAL';
  const prevClose = snapRes.snapshot?.prevClose ?? null;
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
    failoverUsed: snapRes.failoverUsed,
    failoverReason: snapRes.failoverReason,
    instrument,
    priceLimits,
    dailyBasic,
    snapshot: snapRes.snapshot,
    bars,
    announcements,
    replayTicks: store.getReplayTicks(parsed.symbol, 40),
    qualityEvents: store.getQualityEvents(parsed.symbol, 20),
    latencyStats: store.getLatencyStats(parsed.symbol),
    syncedAt: new Date().toISOString(),
  };
}

const MAJOR_INDICES: Array<{ symbol: string; name: string; prefixed: string }> = [
  { symbol: '000001.SH', name: '上证指数', prefixed: 'sh000001' },
  { symbol: '399001.SZ', name: '深证成指', prefixed: 'sz399001' },
  { symbol: '399006.SZ', name: '创业板指', prefixed: 'sz399006' },
  { symbol: '000300.SH', name: '沪深300', prefixed: 'sh000300' },
  { symbol: '000688.SH', name: '科创50', prefixed: 'sh000688' },
];

export async function fetchMarketPanorama(store: InvestmentStore): Promise<MarketPanoramaBundle> {
  const fetchedAt = new Date().toISOString();
  const batchParam = MAJOR_INDICES.map((i) => i.prefixed).join(',');
  const indices: MajorIndexQuote[] = [];

  try {
    const r = await fetchWithTimeout(`https://qt.gtimg.cn/q=${batchParam}`, {}, 4500);
    const text = new TextDecoder('gbk').decode(r.buffer);
    const lines = text.split(';').map((s) => s.trim()).filter(Boolean);

    for (const idx of MAJOR_INDICES) {
      const line = lines.find((l) => l.includes(`v_${idx.prefixed}=`)) || '';
      const snap = line ? parseTencentQuote(line, idx.symbol, r.receivedTime, r.latencyMs) : null;
      if (snap && snap.lastPrice !== null) {
        indices.push({
          symbol: idx.symbol,
          name: snap.name || idx.name,
          lastPrice: snap.lastPrice,
          prevClose: snap.prevClose,
          changePct: snap.changePct,
          turnoverCny: snap.turnoverCny,
          eventTime: snap.eventTime,
          receivedTime: snap.receivedTime,
          latencyMs: snap.latencyMs,
          source: snap.source,
          origin: snap.origin,
        });
      } else {
        indices.push({
          symbol: idx.symbol,
          name: idx.name,
          lastPrice: null,
          prevClose: null,
          changePct: null,
          turnoverCny: null,
          eventTime: fetchedAt,
          receivedTime: fetchedAt,
          latencyMs: r.latencyMs,
          source: '腾讯行情快照',
          origin: 'UNAVAILABLE',
        });
      }
    }
  } catch {
    for (const idx of MAJOR_INDICES) {
      indices.push({
        symbol: idx.symbol,
        name: idx.name,
        lastPrice: null,
        prevClose: null,
        changePct: null,
        turnoverCny: null,
        eventTime: fetchedAt,
        receivedTime: fetchedAt,
        latencyMs: 0,
        source: '腾讯行情快照',
        origin: 'UNAVAILABLE',
      });
    }
  }

  // Breadth across cached quotes + watchlist instruments (never fabricates missing quotes)
  const instruments = store.listInstruments('', 120);
  const baseBreadth = summarizeCachedMarketBreadth(instruments);
  const cachedQuotes = store.getCachedMarketTurnoverAndQuotes();
  let totalCachedTurnoverCny = 0;
  let boardLimitUpCount = 0;
  let boardLimitDownCount = 0;

  for (const q of cachedQuotes) {
    if (q.turnoverCny !== null && Number.isFinite(q.turnoverCny)) {
      totalCachedTurnoverCny += q.turnoverCny;
    }
    if (q.lastPrice !== null && q.prevClose !== null && q.prevClose > 0) {
      const limits = calculatePriceLimits(q.prevClose, q.board, q.stStatus);
      if (q.lastPrice >= limits.upperLimitPrice - 0.001) {
        boardLimitUpCount += 1;
      } else if (q.lastPrice <= limits.lowerLimitPrice + 0.001) {
        boardLimitDownCount += 1;
      }
    }
  }

  const industryRows = store.getIndustryBreadthRows();
  const industryBreakdown = summarizeIndustryBreadth(industryRows, 10);

  return {
    fetchedAt,
    indices,
    breadth: {
      ...baseBreadth,
      totalCachedTurnoverCny: Math.round(totalCachedTurnoverCny),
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

  const entries = await Promise.all(
    uniqueSymbols.map(async (sym) => {
      let bars = store.getDailyBars(sym, timeframe, adjustment);
      if (bars.length < 5) {
        bars = await syncKlineBars(store, sym, timeframe, adjustment);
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

