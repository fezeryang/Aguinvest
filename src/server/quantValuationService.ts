import crypto from 'node:crypto';
import { normalizeAShareSymbolInput, parseAShareSymbol, roundCnyCents } from '../core/ashareRules.ts';
import {
  computeDcfAndSensitivityValuation,
  filterPitFinancialStatements,
  parseEastmoneyFinancialStatements,
} from '../core/financialModel.ts';
import { runLiveMarketQuantScreener, runPitFactorBacktest } from '../core/quantEngine.ts';
import { computeReverseDcfInsight } from '../core/stockPredictiveEngine.ts';
import type {
  DcfAssumptionInput,
  DcfValuationResult,
  FactorBacktestConfig,
  FactorBacktestResult,
  FinancialStatementRecord,
  OpportunityThesis,
  OpportunityThesisStatus,
  QuantLiveScreenerMode,
  QuantLiveScreenerReport,
  ReverseDcfInsight,
} from '../domain/types.ts';
import {
  fetchWithTimeout,
  syncKlineBars,
  syncSnapshotWithFailover,
} from './marketService.ts';
import type { InvestmentStore } from './storage.ts';

export const DEFAULT_QUANT_UNIVERSE: readonly string[] = [
  '600519.SH',
  '600036.SH',
  '300750.SZ',
  '601318.SH',
  '000001.SZ',
  '002594.SZ',
];

const ALLOWED_EASTMONEY_HOSTS = new Set([
  'emweb.securities.eastmoney.com',
  'datacenter-web.eastmoney.com',
]);

export function assertSafeEastmoneyUrl(rawUrl: string): URL {
  const url = new URL(rawUrl);
  if (url.protocol !== 'https:' || !ALLOWED_EASTMONEY_HOSTS.has(url.hostname)) {
    throw new Error(`拦截非白名单财务数据源域名: ${url.hostname}`);
  }
  return url;
}

export async function syncEastmoneyFinancialStatements(
  store: InvestmentStore,
  rawSymbol: string,
): Promise<{
  symbol: string;
  statements: FinancialStatementRecord[];
  syncedCount: number;
  syncedAt: string;
  latencyMs: number;
}> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  const emF10Code = `${parsed.exchange}${parsed.code}`;
  const secucode = encodeURIComponent(parsed.symbol);

  const zyzbUrl = assertSafeEastmoneyUrl(
    `https://emweb.securities.eastmoney.com/PC_HSF10/NewFinanceAnalysis/ZYZBAjaxNew?type=0&code=${emF10Code}`,
  ).toString();
  const incomeUrl = assertSafeEastmoneyUrl(
    `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_DMSK_FN_INCOME&columns=ALL&filter=(SECUCODE%3D%22${secucode}%22)&sortColumns=REPORT_DATE&sortTypes=-1&pageSize=12`,
  ).toString();
  const balanceUrl = assertSafeEastmoneyUrl(
    `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_DMSK_FN_BALANCE&columns=ALL&filter=(SECUCODE%3D%22${secucode}%22)&sortColumns=REPORT_DATE&sortTypes=-1&pageSize=12`,
  ).toString();
  const cashflowUrl = assertSafeEastmoneyUrl(
    `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_DMSK_FN_CASHFLOW&columns=ALL&filter=(SECUCODE%3D%22${secucode}%22)&sortColumns=REPORT_DATE&sortTypes=-1&pageSize=12`,
  ).toString();

  const headers = {
    Referer: 'https://emweb.securities.eastmoney.com/',
  };

  const startedAt = Date.now();
  const [zyzbRes, incomeRes, balanceRes, cashflowRes] = await Promise.allSettled([
    fetchWithTimeout(zyzbUrl, { headers }, 6500),
    fetchWithTimeout(incomeUrl, { headers }, 6500),
    fetchWithTimeout(balanceUrl, { headers }, 6500),
    fetchWithTimeout(cashflowUrl, { headers }, 6500),
  ]);

  const safeJson = (r: PromiseSettledResult<{ status: number; buffer: Buffer }>): unknown => {
    if (r.status !== 'fulfilled' || r.value.status !== 200) return null;
    try {
      return JSON.parse(r.value.buffer.toString('utf8')) as unknown;
    } catch {
      return null;
    }
  };

  const records = parseEastmoneyFinancialStatements({
    symbol: parsed.symbol,
    zyzbJson: safeJson(zyzbRes),
    incomeJson: safeJson(incomeRes),
    balanceJson: safeJson(balanceRes),
    cashflowJson: safeJson(cashflowRes),
  });
  const latencyMs = Date.now() - startedAt;

  if (records.length === 0) {
    store.recordQualityEvent(
      'eastmoney-financials',
      parsed.symbol,
      'ERROR',
      null,
      latencyMs,
      '东方财富三表接口未返回有效财报记录',
    );
    throw new Error(`未能从东方财富同步 ${parsed.symbol} 的真实财务三表数据`);
  }

  store.saveFinancialStatements(records);
  store.upsertInstrument(parsed.symbol, records[0].secName);
  store.recordQualityEvent(
    'eastmoney-financials',
    parsed.symbol,
    'OK',
    200,
    latencyMs,
    `同步 ${records.length} 期三表财报 (最新: ${records[0].reportName}, 披露日 ${records[0].disclosedDate})`,
  );

  return {
    symbol: parsed.symbol,
    statements: store.getFinancialStatements(parsed.symbol),
    syncedCount: records.length,
    syncedAt: new Date().toISOString(),
    latencyMs,
  };
}

function estimateAnnualizedFcfFromStatements(statements: readonly FinancialStatementRecord[]): {
  baseFcfCny: number;
  basisReportName: string;
  basisDisclosedDate: string;
  latest: FinancialStatementRecord;
} {
  const latestAnnual = statements.find(
    (s) => s.reportDate.endsWith('-12-31') && s.freeCashFlowCny !== null,
  );
  if (latestAnnual && latestAnnual.freeCashFlowCny !== null) {
    return {
      baseFcfCny: latestAnnual.freeCashFlowCny,
      basisReportName: latestAnnual.reportName,
      basisDisclosedDate: latestAnnual.disclosedDate,
      latest: latestAnnual,
    };
  }

  const latest = statements[0];
  const rawFcf = latest.freeCashFlowCny ?? latest.operatingCashFlowCny ?? latest.parentNetProfitCny ?? 0;
  let multiplier = 1;
  if (latest.reportDate.endsWith('-03-31')) multiplier = 4;
  else if (latest.reportDate.endsWith('-06-30')) multiplier = 2;
  else if (latest.reportDate.endsWith('-09-30')) multiplier = 4 / 3;

  return {
    baseFcfCny: roundCnyCents(rawFcf * multiplier),
    basisReportName: `${latest.reportName} (年化折算)`,
    basisDisclosedDate: latest.disclosedDate,
    latest,
  };
}

export async function runDcfForSymbol(
  store: InvestmentStore,
  rawSymbol: string,
  overrides: Partial<Omit<DcfAssumptionInput, 'symbol'>> = {},
  pitAsOfDate?: string,
): Promise<{
  symbol: string;
  secName: string;
  basisReportName: string;
  basisDisclosedDate: string;
  assumptions: DcfAssumptionInput;
  valuation: DcfValuationResult;
  reverseDcf: ReverseDcfInsight;
  latestStatement: FinancialStatementRecord;
}> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(rawSymbol));
  let statements = store.getFinancialStatements(parsed.symbol);
  if (statements.length === 0) {
    const synced = await syncEastmoneyFinancialStatements(store, parsed.symbol);
    statements = synced.statements;
  }

  const pitStatements = pitAsOfDate
    ? filterPitFinancialStatements(statements, pitAsOfDate)
    : statements;
  if (pitStatements.length === 0) {
    throw new Error(`截至 ${pitAsOfDate ?? '当前'} 尚无已披露的 ${parsed.symbol} PIT 财报记录`);
  }

  const latest = pitStatements[0];
  const { baseFcfCny, basisReportName, basisDisclosedDate } =
    estimateAnnualizedFcfFromStatements(pitStatements);

  let currentPriceCny = overrides.currentPriceCny;
  if (currentPriceCny === undefined) {
    const latestPriceEntry = store.getLatestPricesMap()[parsed.symbol];
    if (latestPriceEntry) {
      currentPriceCny = latestPriceEntry.price;
    } else {
      const snapRes = await syncSnapshotWithFailover(store, parsed.symbol);
      currentPriceCny = snapRes.snapshot?.lastPrice ?? null;
    }
  }

  const defaultShares =
    latest.estimatedShares && latest.estimatedShares > 0
      ? latest.estimatedShares
      : latest.totalEquityCny && latest.bpsCny && latest.bpsCny > 0
        ? Math.round(latest.totalEquityCny / latest.bpsCny)
        : 1_000_000_000;

  const defaultNetCash =
    latest.monetaryFundsCny !== null && latest.totalLiabilitiesCny !== null
      ? roundCnyCents(latest.monetaryFundsCny - latest.totalLiabilitiesCny)
      : roundCnyCents(latest.monetaryFundsCny ?? 0);

  const assumptions: DcfAssumptionInput = {
    symbol: parsed.symbol,
    currentPriceCny: currentPriceCny ?? null,
    baseFcfCny: overrides.baseFcfCny ?? baseFcfCny,
    netCashCny: overrides.netCashCny ?? defaultNetCash,
    sharesOutstanding: overrides.sharesOutstanding ?? defaultShares,
    fcfGrowthRatePct: overrides.fcfGrowthRatePct ?? 8.0,
    waccPct: overrides.waccPct ?? 9.0,
    terminalGrowthPct: overrides.terminalGrowthPct ?? 2.5,
    projectionYears: overrides.projectionYears ?? 5,
    latestEpsCny: overrides.latestEpsCny ?? latest.epsCny,
    latestBpsCny: overrides.latestBpsCny ?? latest.bpsCny,
  };

  const valuation = computeDcfAndSensitivityValuation(assumptions);
  const marketSnapshot = store.getLatestMarketSectorSnapshot();
  const inst = store.getInstrument(parsed.symbol);
  const matchedSector =
    marketSnapshot?.allSectors.find((s) => inst?.industry && s.industry === inst.industry) ??
    marketSnapshot?.allSectors.find(
      (s) =>
        s.topGainers.some((g) => g.symbol === parsed.symbol) ||
        s.topLosers.some((l) => l.symbol === parsed.symbol),
    ) ??
    null;

  const reverseDcf = computeReverseDcfInsight({
    assumptions,
    dcfIntrinsicPriceCny: valuation.intrinsicValuePerShareCny,
    marginOfSafetyPct: valuation.marginOfSafetyPct,
    sectorItem: matchedSector,
    marketSnapshot,
  });

  return {
    symbol: parsed.symbol,
    secName: latest.secName,
    basisReportName,
    basisDisclosedDate,
    assumptions,
    valuation,
    reverseDcf,
    latestStatement: latest,
  };
}

export function getLiveQuantScreener(
  store: InvestmentStore,
  requestedMode?: QuantLiveScreenerMode | null,
): QuantLiveScreenerReport {
  const snapshot = store.getLatestMarketSectorSnapshot();
  const dailyBasicBySymbol = store.listAllCachedDailyBasicMap();
  const localBarSymbols = store.getSymbolsWithDailyBars(20);
  const localFinancialSymbols = store.getSymbolsWithFinancialStatements();

  return runLiveMarketQuantScreener({
    snapshot,
    requestedMode: requestedMode ?? null,
    dailyBasicBySymbol,
    localBarSymbols,
    localFinancialSymbols,
  });
}

export async function syncUniverseAndRunFactorBacktest(
  store: InvestmentStore,
  rawSymbols: readonly string[] | undefined,
  config: FactorBacktestConfig,
  forceSync = false,
): Promise<{
  symbols: string[];
  config: FactorBacktestConfig;
  result: FactorBacktestResult;
}> {
  const inputList =
    rawSymbols && rawSymbols.length > 0 ? rawSymbols : DEFAULT_QUANT_UNIVERSE;
  const dedupedSymbols = Array.from(
    new Set(inputList.map((s) => parseAShareSymbol(normalizeAShareSymbolInput(s)).symbol)),
  ).slice(0, 12);

  if (dedupedSymbols.length < 3) {
    throw new Error('量化因子回测股票池至少需要 3 只 A 股标的');
  }

  // Sync missing daily bars (and financials for QUALITY_ROE) in bounded batches
  await Promise.all(
    dedupedSymbols.map(async (sym) => {
      const existingBars = store.getDailyBars(sym, 'day', 'QFQ');
      if (forceSync || existingBars.length < 60) {
        await syncKlineBars(store, sym, 'day', 'QFQ');
      }
      if (
        config.factorId === 'QUALITY_ROE' &&
        (forceSync || store.getFinancialStatements(sym).length === 0)
      ) {
        try {
          await syncEastmoneyFinancialStatements(store, sym);
        } catch {
          // Allow backtest to continue with available PIT symbols
        }
      }
    }),
  );

  const barsBySymbol = store.getDailyBarsMap(dedupedSymbols, 'day', 'QFQ');
  const financialsBySymbol = store.getFinancialStatementsMap(dedupedSymbols);
  const result = runPitFactorBacktest(barsBySymbol, financialsBySymbol, config);

  return {
    symbols: dedupedSymbols,
    config,
    result,
  };
}

const VALID_THESIS_STATUSES = new Set<OpportunityThesisStatus>([
  'CANDIDATE',
  'RESEARCHING',
  'VERIFIED',
  'INSUFFICIENT_EVIDENCE',
  'REJECTED',
  'WATCHING',
]);

export function assertValidThesisStatus(raw: string): OpportunityThesisStatus {
  if (!VALID_THESIS_STATUSES.has(raw as OpportunityThesisStatus)) {
    throw new Error(`不支持的投资假设状态: ${raw}`);
  }
  return raw as OpportunityThesisStatus;
}

export async function createOpportunityThesisCard(
  store: InvestmentStore,
  input: {
    symbol: string;
    headline: string;
    status?: OpportunityThesisStatus;
    valuationSummary?: string;
    factorSummary?: string;
    counterThesisRisk?: string;
    intrinsicValuePerShareCny?: number | null;
    currentPriceCny?: number | null;
    linkedEventIds?: string[];
  },
): Promise<OpportunityThesis> {
  const parsed = parseAShareSymbol(normalizeAShareSymbolInput(input.symbol));
  const headline = input.headline.trim();
  if (!headline) {
    throw new Error('请填写投资假设核心命题 (headline)');
  }
  const status = input.status ? assertValidThesisStatus(input.status) : 'CANDIDATE';

  const inst = store
    .listInstruments(parsed.symbol)
    .find((item) => item.symbol === parsed.symbol);
  const secName = inst?.name ?? parsed.symbol;

  let intrinsic = input.intrinsicValuePerShareCny ?? null;
  let current = input.currentPriceCny ?? store.getLatestPricesMap()[parsed.symbol]?.price ?? null;
  let valuationSummary = input.valuationSummary?.trim() || '';

  if (intrinsic === null || !valuationSummary) {
    try {
      const dcf = await runDcfForSymbol(store, parsed.symbol);
      intrinsic = intrinsic ?? dcf.valuation.intrinsicValuePerShareCny;
      current = current ?? dcf.valuation.currentPriceCny;
      const pe = dcf.valuation.relativeMultiples.peStaticOrTtm;
      const mos = dcf.valuation.marginOfSafetyPct;
      valuationSummary =
        valuationSummary ||
        `基准 DCF 每股内在价值 ¥${dcf.valuation.intrinsicValuePerShareCny.toFixed(2)}（依据 ${dcf.basisReportName}，安全边际 ${mos !== null ? `${mos.toFixed(1)}%` : '--'}，PE ${pe ?? '--'}）`;
    } catch {
      valuationSummary =
        valuationSummary || '待同步财务三表并完成两阶段 DCF 估值核算';
    }
  }

  const upsidePct =
    intrinsic !== null && current !== null && current > 0
      ? Number((((intrinsic - current) / current) * 100).toFixed(2))
      : null;

  const recentEvents = store.listIntelligenceEvents({ symbol: parsed.symbol, limit: 3 });
  const linkedEventIds =
    input.linkedEventIds && input.linkedEventIds.length > 0
      ? input.linkedEventIds
      : recentEvents.map((e) => e.eventId);

  const now = new Date().toISOString();
  const thesis: OpportunityThesis = {
    thesisId: `th-${crypto.randomUUID().slice(0, 8)}`,
    symbol: parsed.symbol,
    secName,
    status,
    headline,
    valuationSummary,
    factorSummary:
      input.factorSummary?.trim() ||
      '已纳入截面动量 / 低波 / PIT 质量因子跟踪队列（严守 T+1 与零泄漏边界）',
    counterThesisRisk:
      input.counterThesisRisk?.trim() ||
      '反方证伪边界：若未来两期扣非净利润或经营现金流显著恶化，或行业竞争格局破坏毛利率护城河，需降级为 REJECTED。',
    intrinsicValuePerShareCny: intrinsic,
    currentPriceCny: current,
    upsidePct,
    linkedEventIds,
    createdAt: now,
    updatedAt: now,
  };

  return store.saveOpportunityThesis(thesis);
}
