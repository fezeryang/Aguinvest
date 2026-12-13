import crypto from 'node:crypto';
import {
  detectPromptInjection,
  normalizeEpistemicBreakdown,
  resolveAllowedDeepSeekModel,
} from '../core/harnessGuard.ts';
import { normalizeMarkdownSource, parseLooseJsonObject } from '../core/markdownBlocks.ts';
import {
  assertSafeMarketIndexUrl,
  BROAD_INDEX_CATALOG,
  computeMarketSectorStructure,
  evaluateBroadIndexSnapshot,
} from '../core/marketSectorEngine.ts';
import { parseTencentDailyKline, parseTencentQuote } from '../core/parsers.ts';
import type {
  InstrumentShortTermMeta,
  MarketDailyBasicRow,
  MarketDailyRow,
} from '../core/shortTermLeaderEngine.ts';
import type { TushareTableResponse } from '../core/tushareClient.ts';
import type {
  BroadIndexSnapshot,
  DailyBar,
  ForecastPipelineStep,
  MarketSectorAiAnalysisRecord,
  MarketSectorAiSectionCard,
  MarketSectorStructureSnapshot,
  MarketSnapshot,
  ResearchTokenUsage,
} from '../domain/types.ts';
import {
  accumulateUsage,
  callDeepSeekChatCompletions,
  getDeepSeekRuntimeConfig,
} from './aiHarnessService.ts';
import { PromptInjectionBlockedError } from './intelligenceQaService.ts';
import type { InvestmentStore } from './storage.ts';
import { getTushareClient } from './tushareService.ts';

function formatYyyymmddToIso(raw: string): string {
  const s = raw.trim();
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return s;
}

function parseTushareDailyTableByDate(raw: TushareTableResponse): MarketDailyRow[] {
  const fields = raw.data?.fields ?? [];
  const items = raw.data?.items ?? [];
  if (fields.length === 0 || items.length === 0) return [];
  const idx = (name: string) => fields.indexOf(name);
  const iCode = idx('ts_code');
  const iDate = idx('trade_date');
  const iOpen = idx('open');
  const iHigh = idx('high');
  const iLow = idx('low');
  const iClose = idx('close');
  const iPre = idx('pre_close');
  const iPct = idx('pct_chg');
  const iVol = idx('vol');
  const iAmt = idx('amount');

  const out: MarketDailyRow[] = [];
  for (const row of items) {
    const symbol = typeof row[iCode] === 'string' ? row[iCode].trim() : '';
    const tradeDate = typeof row[iDate] === 'string' ? formatYyyymmddToIso(row[iDate]) : '';
    const open = Number(row[iOpen]);
    const high = Number(row[iHigh]);
    const low = Number(row[iLow]);
    const close = Number(row[iClose]);
    const preClose = Number(row[iPre]);
    const pctChg = Number(row[iPct]);
    const volumeLots = Number(row[iVol]);
    const amountK = Number(row[iAmt]);
    if (!symbol || !tradeDate || !Number.isFinite(close) || close <= 0) continue;
    const amountCny =
      Number.isFinite(amountK) && amountK > 0
        ? amountK * 1000
        : Number.isFinite(volumeLots) && volumeLots > 0
          ? close * volumeLots * 100
          : 0;

    out.push({
      symbol,
      tradeDate,
      open: Number.isFinite(open) && open > 0 ? open : close,
      high: Number.isFinite(high) && high > 0 ? high : close,
      low: Number.isFinite(low) && low > 0 ? low : close,
      close,
      preClose: Number.isFinite(preClose) && preClose > 0 ? preClose : open || close,
      pctChg: Number.isFinite(pctChg) ? pctChg : 0,
      volumeLots: Number.isFinite(volumeLots) ? volumeLots : 0,
      amountCny,
    });
  }
  return out;
}

function parseTushareDailyBasicTable(raw: TushareTableResponse): Record<string, MarketDailyBasicRow> {
  const fields = raw.data?.fields ?? [];
  const items = raw.data?.items ?? [];
  const out: Record<string, MarketDailyBasicRow> = {};
  if (fields.length === 0 || items.length === 0) return out;
  const idx = (name: string) => fields.indexOf(name);
  const iCode = idx('ts_code');
  const iDate = idx('trade_date');
  const iTr = idx('turnover_rate_f') >= 0 ? idx('turnover_rate_f') : idx('turnover_rate');
  const iVr = idx('volume_ratio');
  const iPe = idx('pe_ttm');
  const iCirc = idx('circ_mv');
  const iTotal = idx('total_mv');

  const toNum = (v: unknown): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  for (const row of items) {
    const symbol = typeof row[iCode] === 'string' ? row[iCode].trim() : '';
    const tradeDate = typeof row[iDate] === 'string' ? formatYyyymmddToIso(row[iDate]) : '';
    if (!symbol || !tradeDate) continue;
    const circWan = iCirc >= 0 ? toNum(row[iCirc]) : null;
    const totalWan = iTotal >= 0 ? toNum(row[iTotal]) : null;
    out[symbol] = {
      symbol,
      tradeDate,
      turnoverRatePct: iTr >= 0 ? toNum(row[iTr]) : null,
      volumeRatio: iVr >= 0 ? toNum(row[iVr]) : null,
      peTtm: iPe >= 0 ? toNum(row[iPe]) : null,
      circMvCny: circWan !== null ? circWan * 10_000 : null,
      totalMvCny: totalWan !== null ? totalWan * 10_000 : null,
    };
  }
  return out;
}

async function fetchBufferWithTimeout(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs = 5500,
): Promise<{ status: number; buffer: Buffer; latencyMs: number; receivedTime: string }> {
  const safeUrl = assertSafeMarketIndexUrl(url).toString();
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(safeUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) InvestmentOS/0.9',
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
 * Fetch 8 major A-share broad indices (live quotes + 25-day daily K-lines) from allowlisted Tencent HTTPS endpoints.
 * Never fabricates index values if upstream is unreachable.
 */
export async function fetchBroadIndicesWithRegime(
  fetchImpl: typeof fetch = fetch,
): Promise<BroadIndexSnapshot[]> {
  const batchParam = BROAD_INDEX_CATALOG.map((i) => i.prefixed).join(',');
  const quoteMap = new Map<string, MarketSnapshot>();

  try {
    const r = await fetchBufferWithTimeout(`https://qt.gtimg.cn/q=${batchParam}`, fetchImpl, 5000);
    if (r.status === 200) {
      const text = new TextDecoder('gbk').decode(r.buffer);
      const lines = text.split(';').map((s) => s.trim()).filter(Boolean);
      for (const meta of BROAD_INDEX_CATALOG) {
        const line = lines.find((l) => l.includes(`v_${meta.prefixed}=`)) ?? '';
        const snap = line ? parseTencentQuote(line, meta.symbol, r.receivedTime, r.latencyMs) : null;
        if (snap && snap.lastPrice !== null) {
          quoteMap.set(meta.symbol, snap);
        }
      }
    }
  } catch {
    // Keep unavailable gracefully
  }

  const barsList = await Promise.all(
    BROAD_INDEX_CATALOG.map(async (meta): Promise<DailyBar[]> => {
      try {
        const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${meta.prefixed},day,,,25,qfq`;
        const r = await fetchBufferWithTimeout(url, fetchImpl, 5000);
        if (r.status !== 200) return [];
        const json = JSON.parse(r.buffer.toString('utf8')) as unknown;
        return parseTencentDailyKline(json, meta.prefixed, 'day', 'NONE');
      } catch {
        return [];
      }
    }),
  );

  return BROAD_INDEX_CATALOG.map((meta, idx) =>
    evaluateBroadIndexSnapshot(meta, quoteMap.get(meta.symbol) ?? null, barsList[idx] ?? []),
  );
}

function buildInstrumentMetaMap(store: InvestmentStore): Record<string, InstrumentShortTermMeta> {
  const rows = store.listAllInstrumentShortTermMeta();
  const map: Record<string, InstrumentShortTermMeta> = {};
  for (const r of rows) {
    map[r.symbol] = r;
  }
  return map;
}

function buildLocalFallbackStructure(
  store: InvestmentStore,
  indices: BroadIndexSnapshot[],
): MarketSectorStructureSnapshot {
  const cachedBars = store.listRecentCachedDailyBarsForRadar(6);
  const bySymbol = new Map<string, typeof cachedBars>();
  for (const b of cachedBars) {
    const arr = bySymbol.get(b.symbol) ?? [];
    arr.push(b);
    bySymbol.set(b.symbol, arr);
  }

  const marketDailyByDate: Record<string, MarketDailyRow[]> = {};
  const dateSet = new Set<string>();
  for (const [sym, arr] of bySymbol.entries()) {
    for (let i = 0; i < arr.length; i += 1) {
      const cur = arr[i];
      const prevClose = i > 0 ? arr[i - 1].close : cur.open;
      const pctChg = prevClose > 0 ? ((cur.close - prevClose) / prevClose) * 100 : 0;
      const list = marketDailyByDate[cur.tradeDate] ?? [];
      list.push({
        symbol: sym,
        tradeDate: cur.tradeDate,
        open: cur.open,
        high: cur.high,
        low: cur.low,
        close: cur.close,
        preClose: prevClose,
        pctChg,
        volumeLots: cur.volumeLots,
        amountCny: cur.close * cur.volumeLots * 100,
      });
      marketDailyByDate[cur.tradeDate] = list;
      dateSet.add(cur.tradeDate);
    }
  }

  const sortedDates = Array.from(dateSet).sort().slice(-5);
  const latestDate = sortedDates[sortedDates.length - 1] ?? '';
  const basicRaw = store.listAllCachedDailyBasicMap();
  const dailyBasicMap: Record<string, MarketDailyBasicRow> = {};
  for (const [sym, m] of Object.entries(basicRaw)) {
    dailyBasicMap[sym] = {
      symbol: sym,
      tradeDate: m.tradeDate,
      turnoverRatePct: m.turnoverRatePct,
      volumeRatio: m.volumeRatio,
      peTtm: m.peTtm,
      circMvCny: m.circMvCny,
      totalMvCny: m.totalMvCny,
    };
  }

  return computeMarketSectorStructure({
    snapshotId: `ms-local-${Date.now()}`,
    tradeDate: latestDate,
    recentTradeDates: sortedDates,
    dataScope: 'LOCAL_CACHE_PARTIAL',
    indices,
    marketDailyByDate,
    dailyBasicMap,
    instrumentMetaMap: buildInstrumentMetaMap(store),
  });
}

/**
 * Sync 8 broad indices + full-market 5-day A-share daily OHLCV & daily_basic via Tushare proxy,
 * compute all ~110 sector structures with leading gainers/losers & 12-state regime classification,
 * and persist into SQLite.
 */
export async function syncMarketSectorStructure(
  store: InvestmentStore,
  options?: { fetchImpl?: typeof fetch },
): Promise<MarketSectorStructureSnapshot> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const indicesPromise = fetchBroadIndicesWithRegime(fetchImpl);
  const client = getTushareClient();

  if (!client.isConfigured()) {
    const indices = await indicesPromise;
    const fallback = buildLocalFallbackStructure(store, indices);
    store.saveMarketSectorSnapshot(fallback);
    return fallback;
  }

  try {
    const probeRes = await client.callApi(
      'daily',
      { ts_code: '000001.SZ', limit: 6 },
      'ts_code,trade_date',
      { maxRetries: 1, retryDelayMs: 1000, timeoutMs: 10_000 },
    );
    const rawTradeDates = (probeRes.table.data?.items ?? [])
      .map((r) => String(r[1] ?? '').trim())
      .filter((d) => /^\d{8}$/.test(d))
      .slice(0, 5)
      .reverse();

    if (rawTradeDates.length === 0) {
      const indices = await indicesPromise;
      const fallback = buildLocalFallbackStructure(store, indices);
      store.saveMarketSectorSnapshot(fallback);
      return fallback;
    }

    const latestYyyymmdd = rawTradeDates[rawTradeDates.length - 1];

    const [dailyResponses, basicRes, indices] = await Promise.all([
      Promise.all(
        rawTradeDates.map((td) =>
          client.callApi(
            'daily',
            { trade_date: td },
            'ts_code,trade_date,open,high,low,close,pre_close,pct_chg,vol,amount',
            { maxRetries: 1, retryDelayMs: 1500, timeoutMs: 15_000 },
          ),
        ),
      ),
      client
        .callApi(
          'daily_basic',
          { trade_date: latestYyyymmdd },
          'ts_code,trade_date,turnover_rate_f,volume_ratio,pe_ttm,circ_mv,total_mv',
          { maxRetries: 1, retryDelayMs: 1500, timeoutMs: 15_000 },
        )
        .catch(() => null),
      indicesPromise,
    ]);

    const marketDailyByDate: Record<string, MarketDailyRow[]> = {};
    const recentIsoDates: string[] = [];
    for (let i = 0; i < rawTradeDates.length; i += 1) {
      const isoDate = formatYyyymmddToIso(rawTradeDates[i]);
      const rows = parseTushareDailyTableByDate(dailyResponses[i].table);
      if (rows.length > 0) {
        marketDailyByDate[isoDate] = rows;
        recentIsoDates.push(isoDate);
      }
    }

    const dailyBasicMap = basicRes ? parseTushareDailyBasicTable(basicRes.table) : {};
    const latestIso = recentIsoDates[recentIsoDates.length - 1] ?? formatYyyymmddToIso(latestYyyymmdd);

    const snapshot = computeMarketSectorStructure({
      snapshotId: `ms-${latestIso}-${Date.now()}`,
      tradeDate: latestIso,
      recentTradeDates: recentIsoDates,
      dataScope: 'FULL_MARKET_TUSHARE',
      indices,
      marketDailyByDate,
      dailyBasicMap,
      instrumentMetaMap: buildInstrumentMetaMap(store),
    });

    store.saveMarketSectorSnapshot(snapshot);
    store.recordQualityEvent(
      'market-sector-structure',
      'ALL_A_SHARE',
      'OK',
      200,
      0,
      `大盘与全板块结构同步完成（${latestIso}，8 大指数 + ${snapshot.marketBreadth.universeCount} 只 A 股 + ${snapshot.sectorCount} 个行业板块）`,
    );
    return snapshot;
  } catch (err) {
    const indices = await indicesPromise;
    store.recordQualityEvent(
      'market-sector-structure',
      'ALL_A_SHARE',
      'ERROR',
      null,
      0,
      err instanceof Error ? err.message : '大盘与全板块同步异常，保留历史快照或本地样本',
    );
    const cached = store.getLatestMarketSectorSnapshot();
    if (cached) {
      return {
        ...cached,
        indices: indices.some((i) => i.lastPrice !== null) ? indices : cached.indices,
      };
    }
    return buildLocalFallbackStructure(store, indices);
  }
}

export async function getMarketSectorStructureView(
  store: InvestmentStore,
  options?: { fetchImpl?: typeof fetch },
): Promise<{
  snapshot: MarketSectorStructureSnapshot;
  analyses: MarketSectorAiAnalysisRecord[];
}> {
  const persisted = store.getLatestMarketSectorSnapshot();
  if (persisted) {
    return {
      snapshot: persisted,
      analyses: store.listMarketSectorAiAnalyses(10),
    };
  }
  // If never synced yet, at least fetch real 8 broad indices + local cached sector fallback
  const indices = await fetchBroadIndicesWithRegime(options?.fetchImpl ?? fetch);
  const fallback = buildLocalFallbackStructure(store, indices);
  return {
    snapshot: fallback,
    analyses: store.listMarketSectorAiAnalyses(10),
  };
}

export interface MarketSectorAiProgressEvent {
  type: 'step' | 'heartbeat';
  steps: ForecastPipelineStep[];
  elapsedMs: number;
  detail?: string;
}

function normalizeAiSectionCards(raw: unknown): MarketSectorAiSectionCard[] {
  if (!Array.isArray(raw)) return [];
  const out: MarketSectorAiSectionCard[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const sector = typeof obj.sector === 'string' ? obj.sector.trim() : '';
    if (!sector) continue;
    const rawSide = typeof obj.side === 'string' ? obj.side.trim().toUpperCase() : '';
    const side: MarketSectorAiSectionCard['side'] =
      rawSide === 'LEADING_FALL'
        ? 'LEADING_FALL'
        : rawSide === 'ROTATION_WATCH'
          ? 'ROTATION_WATCH'
          : 'LEADING_RISE';
    const keySymbols = Array.isArray(obj.keySymbols)
      ? (obj.keySymbols as unknown[])
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim())
          .slice(0, 5)
      : [];
    out.push({
      sector,
      side,
      regimeState:
        typeof obj.regimeState === 'string' && obj.regimeState.trim()
          ? obj.regimeState.trim()
          : side === 'LEADING_FALL'
            ? '领跌退潮观察'
            : '领涨主线观察',
      capitalStructureVerdict:
        typeof obj.capitalStructureVerdict === 'string' && obj.capitalStructureVerdict.trim()
          ? obj.capitalStructureVerdict.trim()
          : '结合板块上涨率、量能变化与权重/等权差值核验资金结构。',
      leaderBehaviorNote:
        typeof obj.leaderBehaviorNote === 'string' && obj.leaderBehaviorNote.trim()
          ? obj.leaderBehaviorNote.trim()
          : '关注前排领涨股换手承接与封板质量。',
      laggardWarningNote:
        typeof obj.laggardWarningNote === 'string' && obj.laggardWarningNote.trim()
          ? obj.laggardWarningNote.trim()
          : '警惕板块后排掉队及领跌股破位风险。',
      actionableWatchTrigger:
        typeof obj.actionableWatchTrigger === 'string' && obj.actionableWatchTrigger.trim()
          ? obj.actionableWatchTrigger.trim()
          : '等待次日开盘放量承接与板块宽度确认。',
      keySymbols,
    });
  }
  return out.slice(0, 6);
}

/**
 * Run DeepSeek grounded Broad Market + All-Sector + Leading Gainers/Losers + Rising/Falling State Analysis.
 * Strictly read-only, prompt-injection guarded, and persisted to SQLite.
 */
export async function runDeepSeekMarketSectorAnalysis(
  store: InvestmentStore,
  input: {
    question: string;
    focusSector?: string | null;
    requestedModel?: string | null;
  },
  options?: {
    fetchImpl?: typeof fetch;
    onProgress?: (event: MarketSectorAiProgressEvent) => void;
  },
): Promise<MarketSectorAiAnalysisRecord> {
  const question = input.question.trim();
  const focusSector = input.focusSector?.trim() ? input.focusSector.trim().slice(0, 40) : null;
  if (!question || question.length < 2) {
    throw new Error('请输入有效的大盘与板块分析指令');
  }
  if (question.length > 1500) {
    throw new Error('分析指令长度不能超过 1500 字');
  }

  const analysisId = `msa-${crypto.randomUUID().slice(0, 8)}`;
  const startMs = Date.now();

  const steps: ForecastPipelineStep[] = [
    {
      stepId: 'guard',
      title: '安全护栏与只读核验',
      status: 'RUNNING',
      summary: '检测提示词注入与越权交易指令，锁定只读研判边界',
      metrics: [],
      durationMs: null,
      completedAt: null,
    },
    {
      stepId: 'extract',
      title: '大盘·全板块·领涨领跌提取',
      status: 'PENDING',
      summary: '聚合 8 大宽基指数、110+ 行业状态矩阵、板块领涨股与领跌股结构',
      metrics: [],
      durationMs: null,
      completedAt: null,
    },
    {
      stepId: 'deepseek',
      title: 'DeepSeek 市场与状态推演',
      status: 'PENDING',
      summary: '诊断大盘风格剪刀差、领涨主线持续性、领跌退潮传导与轮动策略',
      metrics: [],
      durationMs: null,
      completedAt: null,
    },
    {
      stepId: 'verify',
      title: '结构化校验与落盘归档',
      status: 'PENDING',
      summary: '校验多空卡片、反方警示与 Markdown 结构并持久化至 SQLite',
      metrics: [],
      durationMs: null,
      completedAt: null,
    },
  ];

  const emit = (type: MarketSectorAiProgressEvent['type'], detail?: string) => {
    options?.onProgress?.({
      type,
      steps: steps.map((s) => ({ ...s, metrics: [...s.metrics] })),
      elapsedMs: Date.now() - startMs,
      detail,
    });
  };
  const updateStep = (stepId: string, patch: Partial<ForecastPipelineStep>) => {
    const t = steps.find((s) => s.stepId === stepId);
    if (t) Object.assign(t, patch);
  };

  emit('step', '正在核验安全护栏与只读边界...');

  // 1. Prompt Injection Guard
  const guardStart = Date.now();
  const inj = detectPromptInjection(`${focusSector ?? ''} ${question}`);
  if (inj.detected) {
    updateStep('guard', {
      status: 'BLOCKED',
      summary: `命中越权/注入特征（${inj.matchedSignals.join(', ')}），已立即阻断`,
      metrics: ['状态: BLOCKED', `命中规则: ${inj.matchedSignals.length} 项`],
      durationMs: Math.max(1, Date.now() - guardStart),
      completedAt: new Date().toISOString(),
    });
    emit('step', '安全护栏已阻断越权指令');
    store.recordToolAuditLog({
      runId: analysisId,
      stepIndex: 0,
      toolName: 'market_sector_ai_guard',
      allowed: false,
      argsJson: JSON.stringify({ focusSector, preview: question.slice(0, 120) }),
      resultSummary: 'BLOCKED_PROMPT_INJECTION',
      blockedReason: `大盘板块研判输入命中安全护栏（${inj.matchedSignals.join(', ')}）`,
      durationMs: 1,
    });
    throw new PromptInjectionBlockedError(
      `安全护栏拦截：输入包含越权交易或凭据诱导（${inj.matchedSignals.join(', ')}），大盘与板块分析引擎严格只读且禁止绕过风控自动下单。`,
      inj.matchedSignals,
    );
  }

  const apiKey = process.env.DEEPSEEK_API_KEY?.trim() ?? '';
  const { model: defaultModel, baseUrl } = getDeepSeekRuntimeConfig();
  const activeModel = resolveAllowedDeepSeekModel(input.requestedModel, defaultModel);
  if (!apiKey) {
    throw new Error(
      '未检测到服务端 DEEPSEEK_API_KEY：系统严格遵循真实性红线，严禁伪造大盘与板块 AI 分析，请在服务端配置 DEEPSEEK_API_KEY 后重试。',
    );
  }

  updateStep('guard', {
    status: 'DONE',
    summary: '安全边界核验通过，严格只读研判模式',
    metrics: ['模式: 严格只读', `模型: ${activeModel}`],
    durationMs: Math.max(1, Date.now() - guardStart),
    completedAt: new Date().toISOString(),
  });
  updateStep('extract', { status: 'RUNNING' });
  emit('step', '正在提取 8 大指数、全板块领涨/领跌状态与代表个股...');

  // 2. Extract Real Market & Sector Snapshot
  const extStart = Date.now();
  const { snapshot } = await getMarketSectorStructureView(store, { fetchImpl: options?.fetchImpl });

  const briefSector = (s: MarketSectorStructureSnapshot['allSectors'][number]) => ({
    industry: s.industry,
    rank: s.rankByReturn,
    stockCount: s.stockCount,
    avgPct: s.avgPctChg,
    medianPct: s.medianPctChg,
    weightVsEqualSpread: s.weightVsEqualSpreadPct,
    advPct: s.advancingPct,
    limitUps: s.limitUpCount,
    limitDowns: s.limitDownCount,
    brokenLimitUps: s.brokenLimitUpCount,
    threeDayAvgPct: s.threeDayAvgPctChg,
    fiveDayAvgPct: s.fiveDayAvgPctChg,
    turnoverYi: Number((s.totalTurnoverCny / 1e8).toFixed(2)),
    turnoverDeltaPct: s.turnoverDeltaPct,
    dispersionPct: s.dispersionPct,
    regimeCategory: s.regimeCategory,
    regimeState: s.regimeState,
    regimeRationale: s.regimeRationale,
    tierLevel: s.tierLevel ?? '非主流',
    tierRationale: s.tierRationale ?? '',
    arbitrageChain: s.arbitrageChain ?? null,
    topGainers: s.topGainers.slice(0, 3).map((g) => ({
      symbol: g.symbol,
      name: g.name,
      pct: g.pctChg,
      boards: g.consecutiveLimitUps,
      volExp: g.volExpansionRatio,
      state: g.stateTag,
      roleTag: g.strategyRoleTag ?? '普通成分',
    })),
    topLosers: s.topLosers.slice(0, 3).map((l) => ({
      symbol: l.symbol,
      name: l.name,
      pct: l.pctChg,
      downBoards: l.consecutiveLimitDowns,
      volExp: l.volExpansionRatio,
      state: l.stateTag,
      roleTag: l.strategyRoleTag ?? '普通成分',
      dd5dPct: l.drawdownFrom5dHighPct ?? null,
    })),
  });

  const focusSectorObj = focusSector
    ? snapshot.allSectors.find((s) => s.industry === focusSector) ?? null
    : null;

  const compactContext = {
    tradeDate: snapshot.tradeDate,
    dataScope: snapshot.dataScope,
    indices: snapshot.indices.map((i) => ({
      symbol: i.symbol,
      name: i.name,
      lastPrice: i.lastPrice,
      changePct: i.changePct,
      fiveDayPct: i.fiveDayPctChg,
      twentyDayPct: i.twentyDayPctChg,
      aboveMa5: i.aboveMa5,
      aboveMa20: i.aboveMa20,
      volExp: i.volExpansionRatio,
      regimeTag: i.regimeTag,
      regimeNote: i.regimeNote,
    })),
    styleDivergence: snapshot.styleDivergence,
    marketBreadth: snapshot.marketBreadth,
    dualFeedback: snapshot.dualFeedback ?? null,
    adaptiveStrategy: snapshot.adaptiveStrategy ?? null,
    oversoldBounceCandidates: (snapshot.oversoldBounceCandidates ?? []).slice(0, 6).map((c) => ({
      symbol: c.symbol,
      name: c.name,
      industry: c.industry,
      pctChg: c.pctChg,
      dd5dHighPct: c.drawdownFrom5dHighPct,
      turnoverYi: Number((c.turnoverCny / 1e8).toFixed(2)),
      bounceScore: c.bounceScore,
      rejectedByHeavyLimitDown: c.rejectedByHeavyLimitDown,
      chipNote: c.chipStructureNote,
    })),
    sectorCounts: {
      total: snapshot.sectorCount,
      rising: snapshot.risingSectorCount,
      falling: snapshot.fallingSectorCount,
    },
    regimeStateSummary: snapshot.regimeStateSummary,
    topLeadingSectors: snapshot.leadingSectors.slice(0, 8).map(briefSector),
    topLaggingSectors: snapshot.laggingSectors.slice(0, 8).map(briefSector),
    focusSectorDetail: focusSectorObj
      ? {
          ...briefSector(focusSectorObj),
          topGainers: focusSectorObj.topGainers.map((g) => ({
            symbol: g.symbol,
            name: g.name,
            close: g.close,
            pct: g.pctChg,
            threeDayPct: g.threeDayPctChg,
            volExp: g.volExpansionRatio,
            closePos: g.closePositionInRange,
            state: g.stateTag,
            roleTag: g.strategyRoleTag ?? '普通成分',
            reason: g.stateReason,
          })),
          topLosers: focusSectorObj.topLosers.map((l) => ({
            symbol: l.symbol,
            name: l.name,
            close: l.close,
            pct: l.pctChg,
            threeDayPct: l.threeDayPctChg,
            volExp: l.volExpansionRatio,
            closePos: l.closePositionInRange,
            state: l.stateTag,
            roleTag: l.strategyRoleTag ?? '普通成分',
            dd5dPct: l.drawdownFrom5dHighPct ?? null,
            reason: l.stateReason,
          })),
        }
      : null,
    marketTopGainers: snapshot.marketTopGainers.slice(0, 6).map((g) => ({
      symbol: g.symbol,
      name: g.name,
      industry: g.industry,
      pct: g.pctChg,
      state: g.stateTag,
      roleTag: g.strategyRoleTag ?? '普通成分',
    })),
    marketTopLosers: snapshot.marketTopLosers.slice(0, 6).map((l) => ({
      symbol: l.symbol,
      name: l.name,
      industry: l.industry,
      pct: l.pctChg,
      state: l.stateTag,
      roleTag: l.strategyRoleTag ?? '普通成分',
    })),
  };

  updateStep('extract', {
    status: 'DONE',
    summary: `已提取 8 大指数与 ${snapshot.sectorCount} 个板块（领涨 ${snapshot.risingSectorCount} / 领跌 ${snapshot.fallingSectorCount}）及领涨领跌个股状态`,
    metrics: [
      `指数: ${snapshot.indices.filter((i) => i.lastPrice !== null).length}/8 实时`,
      `板块: ${snapshot.sectorCount} 个`,
      `聚焦: ${focusSectorObj ? focusSectorObj.industry : '全市场全景'}`,
    ],
    durationMs: Math.max(1, Date.now() - extStart),
    completedAt: new Date().toISOString(),
  });
  updateStep('deepseek', {
    status: 'RUNNING',
    summary: `正在调用 ${activeModel} 深度解析大盘风格、板块领涨/领跌状态与个股结构...`,
  });
  emit('step', `已送入 ${activeModel} 进行大盘与全板块状态研判...`);

  // 3. Call DeepSeek
  const dsStart = Date.now();
  const systemPrompt = [
    'You are an institutional China A-Share Broad-Market & Sector Microstructure Strategist (CNY, Asia/Shanghai, T+1 rules).',
    'METHODOLOGY & CRITICAL ANTI-DOGMATIC CALIBRATION (结合炒股养家群体博弈与 asking 筹码结构，但严禁教条照搬 2009–2013 旧口径，必须按当下 2026 实情动态修正):',
    '1. DUAL-FEEDBACK GAME THEORY (双层反馈): Evaluate BOTH the Chasing Loop (追涨环: 昨日涨幅前20/昨日涨停股今日次日溢价与晋级率) AND the Dip-Buying Loop (抄底环: 昨日领跌前20/领跌板块今日是否止跌企稳). If dip-buying loses money, warn immediately of strong-stock catch-down risk (强势股补跌传导).',
    '2. MODERN 2026 ADAPTATION (反教条实情修正):',
    '   - Volume: NEVER use old "1000亿" thresholds; use relative 5D volume ratio (`marketVolumeRatioVs5d`) & sector turnover share delta.',
    '   - Multi-board dispersion: With 10cm/20cm/30cm and quant trading, use P05 tail-drop convergence (`tailDropP05Pct`) + `≤-5%` ratio + limit-down count rather than waiting for zero limit-downs.',
    '   - Quant one-word board trap: Flag one-word limit-up stocks (`一字通道慎追`) and steer toward turnover-confirmed leaders or intra-sector low-position arbitrage peers (`低位套利潜伏`).',
    '   - Risk-capped sizing: Reject old "越跌越买至满仓" martyrdom. Enforce registration-system delisting screening, exclude heavy-volume limit-down traps (A-B8 巨量跌停压顶), cap single-stock exposure, and enforce 3–5 trading-day time-stop on oversold bounces.',
    '3. SECTOR TIERS & INTRA-SECTOR POLARIZATION: Classify sectors across `主流 / 次主流 / 支流 / 非主流 / 退潮观察`, and dissect both top gainers (领涨股及龙头溢价/低位套利链) and top losers (领跌股及核按钮/派发/人气超跌体检).',
    'NON-NEGOTIABLE RULES:',
    '- NEVER invent stock codes, index levels, sector returns, or counts. ONLY cite verifiable numbers from the provided JSON.',
    '- NEVER promise guaranteed gains and NEVER emit automated broker orders. Strictly read-only research & risk discipline.',
    '- Output MUST be a single valid JSON object matching this exact schema:',
    JSON.stringify({
      broadMarketVerdict: '2-sentence Chinese verdict on broad market trend, relative volume, and index-vs-breadth truth',
      styleAndLiquidityDiagnosis: 'Concrete diagnosis of 沪深300 vs 中证1000 vs 创业板/科创50 style scissor and relative 5D volume ratio',
      dualFeedbackDiagnosis: 'Sharp diagnosis of Chasing Loop (追涨环溢价) vs Dip-Buying Loop (抄底环企稳), P05 tail convergence, and whether strong-stock catch-down risk is active',
      modernAdaptationNotes: [
        '2-3 concrete adjustments showing how classic retail/hot-money rules are recalibrated for today’s quant/20cm/registration-system market conditions',
      ],
      leadingRiseStateSummary: 'Synthesis of 主流/次主流/支流 sectors vs 权重拉抬/缩量弱修复, plus intra-sector leader-to-peer arbitrage chains',
      leadingFallStateSummary: 'Synthesis of 高位退潮核按钮/恐慌放量杀跌 vs 局部爆雷/缩量阴跌, plus whether asking oversold bounce setups are valid or blocked by A-B8 heavy limit-down',
      positionAndRotationDiscipline: 'Objective-edge-driven position band, mode exclusion rule (做热点 vs 做超跌二选一), 3-5D bounce time-stop, and "忘记成本/看天气先减" exit rules',
      sectorTacticalCards: [
        {
          sector: 'Exact industry name from JSON (include both leading-rise and leading-fall sectors, plus focusSector if provided)',
          side: 'LEADING_RISE or LEADING_FALL or ROTATION_WATCH',
          regimeState: 'Exact regime state + tier label (e.g., 主流 · 主升普涨加速 / 退潮观察 · 高位退潮核按钮)',
          capitalStructureVerdict: 'Why this sector is in this state (breadth, turnover delta, weight-vs-equal spread, dispersion)',
          leaderBehaviorNote: 'Analysis of the sector’s top gainers, one-word trap warning, and low-position arbitrage peers (cite exact stock names/symbols)',
          laggardWarningNote: 'Analysis of the sector’s top losers & whether any qualify for oversold bounce or must be strictly avoided (cite exact stock names/symbols)',
          actionableWatchTrigger: 'Clear next-session observation trigger, 3-5D window or strict avoidance rule',
          keySymbols: ['Real symbol from JSON'],
        },
      ],
      contrarianWarnings: [
        'At least 2 sharp Devil’s Advocate warnings (e.g., index-propping illusion, quant one-word trap, falling-knife/A-B8 heavy-volume limit-down trap, or dogmatic misapplication of old rules)',
      ],
      answerMarkdown:
        'Well-structured Chinese GFM Markdown report (650–1050 chars) with clean headings & a comparison table covering: 1. 大盘核心指数与双环情绪博弈诊断 2. 传统策略的2026实情动态校准 3. 领涨板块分层（主流/次主流/支流）与龙头-套利链 4. 领跌板块排雷与人气超跌体检 5. 次日仓位上限、模式二选一与退出纪律',
      epistemicBreakdown: {
        facts: ['Verifiable index levels, dual-feedback stats, breadth counts, sector stats, and stock moves from JSON'],
        calculations: ['Style spreads, relative 5D volume ratio, P05 tail drop, dispersion ratios, oversold scores'],
        assumptions: ['Key next-session continuity or mean-reversion assumptions'],
        inferences: ['Sector rotation, arbitrage chain & regime transition inferences'],
        unknowns: ['Explicit data gaps such as intraday institutional/quant order flow, announcements not yet checked in Factor-QA, or overnight external markets'],
        invalidationConditions: ['Measurable index, breadth, or 3–5 trading-day thresholds that falsify the thesis'],
      },
    }),
  ].join('\n');

  const userPayload = [
    focusSectorObj
      ? `用户指定聚焦剖析板块：「${focusSectorObj.industry}」（当前状态：${focusSectorObj.regimeState}，均涨跌 ${focusSectorObj.avgPctChg}%，上涨率 ${focusSectorObj.advancingPct}%）`
      : '分析范围：全市场大盘 8 大指数 + 领涨与领跌全板块状态矩阵',
    `用户研判问题：${question}`,
    `大盘指数、全板块领涨/领跌状态与代表个股真实数据 JSON：\n${JSON.stringify(compactContext)}`,
  ].join('\n\n');

  const isReasoner = activeModel === 'deepseek-reasoner';
  const reqBody: Record<string, unknown> = {
    model: activeModel,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPayload },
    ],
  };
  if (!isReasoner) {
    reqBody.temperature = 0.25;
    reqBody.response_format = { type: 'json_object' };
  }

  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  if (options?.onProgress) {
    heartbeatTimer = setInterval(() => {
      const sec = ((Date.now() - dsStart) / 1000).toFixed(1);
      updateStep('deepseek', {
        status: 'RUNNING',
        summary: `${activeModel} 正在深度拆解大盘与板块多空状态（已耗时 ${sec}s）...`,
        metrics: [`模型: ${activeModel}`, `耗时: ${sec}s`],
      });
      emit('heartbeat', `DeepSeek 推演中（${sec}s）...`);
    }, 1500);
  }

  let resp;
  try {
    resp = await callDeepSeekChatCompletions(
      apiKey,
      baseUrl,
      reqBody,
      options?.fetchImpl ?? fetch,
      90_000,
    );
  } finally {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
  }

  const dsDurationMs = Math.max(1, Date.now() - dsStart);
  const usage: ResearchTokenUsage = accumulateUsage(
    { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    resp.usage,
  );
  const rawContent = resp.choices?.[0]?.message?.content?.trim() ?? '';
  if (!rawContent) {
    throw new Error('DeepSeek 未返回有效的大盘与板块分析内容');
  }

  updateStep('deepseek', {
    status: 'DONE',
    summary: `完成大盘、领涨/领跌板块及个股状态深度研判（耗时 ${(dsDurationMs / 1000).toFixed(1)}s）`,
    metrics: [
      `模型: ${activeModel}`,
      `Tokens: ${usage.totalTokens > 0 ? usage.totalTokens.toLocaleString() : '—'}`,
      `耗时: ${(dsDurationMs / 1000).toFixed(1)}s`,
    ],
    durationMs: dsDurationMs,
    completedAt: new Date().toISOString(),
  });
  updateStep('verify', { status: 'RUNNING' });
  emit('step', '正在校验结构化多空卡片并持久化落盘...');

  const verifyStart = Date.now();
  const parsed = parseLooseJsonObject(rawContent);
  const pickStr = (k: string, fallback: string) =>
    parsed && typeof parsed[k] === 'string' && String(parsed[k]).trim()
      ? String(parsed[k]).trim()
      : fallback;

  const sectorTacticalCards = normalizeAiSectionCards(parsed?.sectorTacticalCards);
  const contrarianWarnings = Array.isArray(parsed?.contrarianWarnings)
    ? (parsed.contrarianWarnings as unknown[])
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim())
        .slice(0, 6)
    : ['严防权重护盘掩盖小票失血假象，同时切勿对高位退潮核按钮板块盲目左侧抄底接飞刀。'];

  updateStep('verify', {
    status: 'DONE',
    summary: `已生成 ${sectorTacticalCards.length} 张板块多空状态战术卡与 ${contrarianWarnings.length} 条反方警示并落盘`,
    metrics: [
      `状态战术卡: ${sectorTacticalCards.length} 张`,
      `反方警示: ${contrarianWarnings.length} 条`,
    ],
    durationMs: Math.max(1, Date.now() - verifyStart),
    completedAt: new Date().toISOString(),
  });

  const modernAdaptationNotes = Array.isArray(parsed?.modernAdaptationNotes)
    ? (parsed.modernAdaptationNotes as unknown[])
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim())
        .slice(0, 5)
    : (snapshot.adaptiveStrategy?.modernAdaptations ?? []).map(
        (m) => `${m.topic}：${m.modernAdjustment}（当前实测：${m.currentReading}）`,
      );

  const fallbackDualFeedback = snapshot.dualFeedback
    ? `追涨环「${snapshot.dualFeedback.chasingLoopState}」（昨涨停今均 ${snapshot.dualFeedback.prevLimitUpNextDayAvgPct ?? '—'}%），抄底环「${snapshot.dualFeedback.dipBuyingLoopState}」（昨领跌企稳率 ${snapshot.dualFeedback.prevBottom20StabilizeRatePct ?? '—'}%），尾端 P05 跌幅 ${snapshot.dualFeedback.tailDropP05Pct ?? '—'}%。`
    : '结合追涨环次日溢价与抄底环止跌率动态评估当前群体博弈状态。';

  const record: MarketSectorAiAnalysisRecord = {
    analysisId,
    tradeDate: snapshot.tradeDate,
    focusSector: focusSectorObj?.industry ?? focusSector,
    question,
    broadMarketVerdict: pickStr('broadMarketVerdict', snapshot.styleDivergence.headlineVerdict),
    styleAndLiquidityDiagnosis: pickStr('styleAndLiquidityDiagnosis', snapshot.styleDivergence.detailNote),
    dualFeedbackDiagnosis: pickStr('dualFeedbackDiagnosis', fallbackDualFeedback),
    modernAdaptationNotes,
    leadingRiseStateSummary: pickStr('leadingRiseStateSummary', '请参见下方领涨板块多空状态战术卡与研判正文。'),
    leadingFallStateSummary: pickStr('leadingFallStateSummary', '请参见下方领跌板块退潮风险卡与研判正文。'),
    positionAndRotationDiscipline: pickStr(
      'positionAndRotationDiscipline',
      snapshot.adaptiveStrategy?.modeExclusionRule ??
        '坚持以大盘广度与领涨状态定仓位，严格规避高位放量派发与核按钮退潮板块。',
    ),
    sectorTacticalCards,
    contrarianWarnings,
    answerMarkdown: normalizeMarkdownSource(pickStr('answerMarkdown', rawContent)),
    epistemicBreakdown: normalizeEpistemicBreakdown(parsed?.epistemicBreakdown),
    pipelineSteps: steps.map((s) => ({ ...s, metrics: [...s.metrics] })),
    modelUsed: activeModel,
    tokenUsage: usage.totalTokens > 0 ? usage : null,
    createdAt: new Date().toISOString(),
  };

  store.saveMarketSectorAiAnalysis(record);
  store.recordToolAuditLog({
    runId: analysisId,
    stepIndex: 1,
    toolName: 'deepseek_market_sector_regime',
    allowed: true,
    argsJson: JSON.stringify({
      tradeDate: snapshot.tradeDate,
      focusSector: record.focusSector,
      sectorCount: snapshot.sectorCount,
    }),
    resultSummary: `完成大盘与全板块领涨/领跌状态研判（战术卡 ${sectorTacticalCards.length} 张，Token ${usage.totalTokens}）`,
    blockedReason: null,
    durationMs: Date.now() - startMs,
  });

  emit('step', '研判与落盘完成');
  return record;
}
