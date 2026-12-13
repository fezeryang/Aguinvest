import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMidShortQaContextSummary,
  computeMidShortFactorDecomposition,
} from './midShortFactorEngine.ts';
import type {
  DailyBar,
  FinancialStatementRecord,
  IntelligenceEvent,
  StockDailyBasicMetrics,
} from '../domain/types.ts';

function makeDailyBars(count: number, startClose: number, step: number, baseVolume = 50000): DailyBar[] {
  const bars: DailyBar[] = [];
  const start = new Date('2026-08-01T00:00:00Z');
  let close = startClose;
  for (let i = 0; i < count; i += 1) {
    const d = new Date(start.getTime() + i * 86_400_000);
    const date = d.toISOString().slice(0, 10);
    const open = close;
    close = Number((close + step).toFixed(2));
    const high = Number((Math.max(open, close) * 1.012).toFixed(2));
    const low = Number((Math.min(open, close) * 0.988).toFixed(2));
    bars.push({
      adjustment: 'QFQ',
      date,
      open,
      high,
      low,
      close,
      volumeLots: baseVolume,
      source: 'TUSHARE_PROXY',
      origin: 'REAL_AUTHORIZED',
    });
  }
  return bars;
}

function makeStatement(overrides: Partial<FinancialStatementRecord>): FinancialStatementRecord {
  return {
    symbol: '600519.SH',
    secName: '贵州茅台',
    reportDate: '2026-09-30',
    reportName: '2026三季报',
    disclosedDate: '2026-10-25',
    revisedDate: null,
    origin: 'REAL_PUBLIC_PROBE',
    source: 'EASTMONEY_FINANCE_REPORT',
    totalOperateIncomeCny: 120e9,
    operateCostCny: 10e9,
    parentNetProfitCny: 60e9,
    deductNetProfitCny: 59e9,
    grossMarginPct: 91.6,
    netMarginPct: 50.0,
    totalAssetsCny: 280e9,
    totalLiabilitiesCny: 56e9,
    totalEquityCny: 224e9,
    monetaryFundsCny: 160e9,
    accountsReceivableCny: 0.2e9,
    inventoryCny: 42e9,
    accountsPayableCny: 3e9,
    debtToAssetPct: 20.0,
    balanceIdentityDiffCny: 0,
    operatingCashFlowCny: 66e9,
    capexCny: 4e9,
    freeCashFlowCny: 62e9,
    investingCashFlowCny: -5e9,
    financingCashFlowCny: -30e9,
    epsCny: 47.8,
    bpsCny: 178.0,
    roePct: 28.0,
    assetTurnover: 0.43,
    equityMultiplier: 1.25,
    estimatedShares: 1.256e9,
    ...overrides,
  };
}

test('computeMidShortFactorDecomposition scores bullish inflection + catalyst + healthy momentum as 右侧景气共振', () => {
  const bars = makeDailyBars(65, 100, 0.35, 60000);
  // Last bar mild volume expansion
  bars[bars.length - 1] = {
    ...bars[bars.length - 1],
    volumeLots: 95000,
  };
  const latestDate = bars[bars.length - 1].date;
  const eventDate = bars[bars.length - 4].date;

  const financials: FinancialStatementRecord[] = [
    makeStatement({
      reportDate: '2026-09-30',
      reportName: '2026三季报',
      disclosedDate: '2026-09-20',
      totalOperateIncomeCny: 135e9,
      parentNetProfitCny: 72e9,
      deductNetProfitCny: 70e9,
      grossMarginPct: 92.5,
      operatingCashFlowCny: 80e9,
      debtToAssetPct: 19.5,
      roePct: 30.0,
    }),
    makeStatement({
      reportDate: '2025-09-30',
      reportName: '2025三季报',
      disclosedDate: '2025-10-25',
      totalOperateIncomeCny: 112e9,
      parentNetProfitCny: 53e9,
      deductNetProfitCny: 51e9,
      grossMarginPct: 90.2,
      operatingCashFlowCny: 56e9,
      debtToAssetPct: 21.0,
      roePct: 27.0,
    }),
  ];

  const dailyBasic: StockDailyBasicMetrics = {
    symbol: '600519.SH',
    tradeDate: latestDate,
    close: bars[bars.length - 1].close,
    turnoverRatePct: 0.85,
    volumeRatio: 1.5,
    peTtm: 14.5,
    pb: 4.5,
    psTtm: 8.2,
    dvTtmPct: 4.2,
    totalMvCny: 18000e8,
    circMvCny: 18000e8,
    source: 'TUSHARE_PROXY',
    origin: 'REAL_AUTHORIZED',
  };

  const events: IntelligenceEvent[] = [
    {
      eventId: 'evt-1',
      announcementId: 'ann-1',
      symbol: '600519.SH',
      secName: '贵州茅台',
      title: '关于 2026 年三季度业绩预增及回购注销股份的公告',
      eventType: 'EARNINGS',
      sentiment: 'POSITIVE',
      impactScore: 5,
      confidenceStatus: 'CONFIRMED',
      disclosedTime: `${eventDate}T18:00:00+08:00`,
      summary: '扣非净利同比高增且启动回购注销。',
      keyMetrics: ['扣非净利 +37.3%'],
      citations: [],
      extractionEngine: 'DETERMINISTIC_PARSER',
      createdAt: `${eventDate}T18:05:00+08:00`,
    },
  ];

  const decomp = computeMidShortFactorDecomposition({
    symbol: '600519.SH',
    secName: '贵州茅台',
    board: 'SH_MAIN',
    stStatus: 'NORMAL',
    asOfDate: latestDate,
    financials,
    dailyBars: bars,
    dailyBasic,
    latestQuote: null,
    events,
    holdingsShares: 200,
    inWatchlist: true,
  });

  assert.equal(decomp.dataCoveragePct, 100);
  assert.equal(decomp.landmineFlags.length, 0);
  assert.ok(decomp.compositeScore !== null && decomp.compositeScore >= 70);
  assert.equal(decomp.regimeTag, '右侧景气共振');
  assert.match(decomp.playbook.statisticalStopBand, /1\.5×ATR/);
  assert.match(decomp.playbook.consensusGapNotice, /UNAVAILABLE/);

  const summary = buildMidShortQaContextSummary(decomp);
  assert.equal(summary.regimeTag, '右侧景气共振');
});

test('computeMidShortFactorDecomposition catches cash-flow divergence, regulatory inquiry, and caps score under 排雷规避', () => {
  const bars = makeDailyBars(40, 20, -0.05, 8000);
  const latestDate = bars[bars.length - 1].date;

  const financials: FinancialStatementRecord[] = [
    makeStatement({
      symbol: '000999.SZ',
      secName: '风险样本',
      reportDate: '2026-06-30',
      reportName: '2026中报',
      disclosedDate: '2026-08-15',
      totalOperateIncomeCny: 20e8,
      parentNetProfitCny: 2.5e8,
      deductNetProfitCny: 0.8e8,
      operatingCashFlowCny: -3.2e8, // Severe profit vs cash divergence!
      totalAssetsCny: 100e8,
      accountsReceivableCny: 32e8,
      inventoryCny: 20e8,
      debtToAssetPct: 83.5,
      grossMarginPct: 22.0,
    }),
    makeStatement({
      symbol: '000999.SZ',
      secName: '风险样本',
      reportDate: '2025-06-30',
      reportName: '2025中报',
      disclosedDate: '2025-08-15',
      totalOperateIncomeCny: 22e8,
      parentNetProfitCny: 3.1e8,
      deductNetProfitCny: 2.9e8,
      operatingCashFlowCny: 1.5e8,
      debtToAssetPct: 72.0,
      grossMarginPct: 26.0,
    }),
  ];

  const events: IntelligenceEvent[] = [
    {
      eventId: 'evt-reg',
      announcementId: 'ann-reg',
      symbol: '000999.SZ',
      secName: '风险样本',
      title: '关于收到交易所年报问询函及风险提示的公告',
      eventType: 'REGULATORY',
      sentiment: 'RISK_ALERT',
      impactScore: 5,
      confidenceStatus: 'CONFIRMED',
      disclosedTime: `${bars[bars.length - 3].date}T19:00:00+08:00`,
      summary: '交易所问询应收账款激增与现金流为负原因。',
      keyMetrics: [],
      citations: [],
      extractionEngine: 'DETERMINISTIC_PARSER',
      createdAt: `${bars[bars.length - 3].date}T19:05:00+08:00`,
    },
  ];

  const decomp = computeMidShortFactorDecomposition({
    symbol: '000999.SZ',
    secName: '风险样本',
    board: 'SH_MAIN',
    stStatus: 'NORMAL',
    asOfDate: latestDate,
    financials,
    dailyBars: bars,
    dailyBasic: null,
    latestQuote: null,
    events,
    holdingsShares: 0,
    inWatchlist: false,
  });

  assert.equal(decomp.regimeTag, '排雷规避');
  assert.ok(decomp.compositeScore !== null && decomp.compositeScore <= 42);
  assert.ok(decomp.landmineFlags.some((f) => f.code === 'PROFIT_CASH_DIVERGENCE'));
  assert.ok(decomp.landmineFlags.some((f) => f.code === 'HIGH_LEVERAGE_NON_FINANCIAL'));
  assert.ok(decomp.landmineFlags.some((f) => f.code === 'REGULATORY_OR_RISK_NOTICE'));
});

test('computeMidShortFactorDecomposition enforces strict PIT cutoff and reports UNAVAILABLE honestly when data is missing', () => {
  const futureStatement = makeStatement({
    reportDate: '2026-09-30',
    reportName: '2026三季报',
    disclosedDate: '2026-10-30', // Future relative to asOfDate 2026-10-10
  });

  const decomp = computeMidShortFactorDecomposition({
    symbol: '300750.SZ',
    secName: '宁德时代',
    board: 'CHINEXT',
    stStatus: 'NORMAL',
    asOfDate: '2026-10-10',
    financials: [futureStatement],
    dailyBars: [],
    dailyBasic: null,
    latestQuote: null,
    events: [],
    holdingsShares: 0,
    inWatchlist: false,
  });

  assert.equal(decomp.dataFreshness.financialPeriodCount, 0);
  assert.equal(decomp.availableDimensionCount, 0);
  assert.equal(decomp.compositeScore, null);
  assert.equal(decomp.regimeTag, '数据不足待同步');
  assert.ok(decomp.dimensions.every((d) => d.signal === 'UNAVAILABLE'));
});

test('computeMidShortFactorDecomposition avoids false-positive landmine on routine related-party notices and estimates turnover from real volume', () => {
  const bars = makeDailyBars(25, 42, 0.05, 80000);
  const latestDate = bars[bars.length - 1].date;
  const routineEvents: IntelligenceEvent[] = [
    {
      eventId: 'evt-routine-1',
      announcementId: 'ann-routine-1',
      symbol: '600036.SH',
      secName: '招商银行',
      title: '招商银行股份有限公司日常关联交易公告',
      eventType: 'REGULATORY',
      sentiment: 'NEUTRAL',
      impactScore: 2,
      confidenceStatus: 'CONFIRMED',
      disclosedTime: `${bars[bars.length - 3].date}T18:00:00+08:00`,
      summary: '董事会审议通过常规日常关联交易额度。',
      keyMetrics: [],
      citations: [],
      extractionEngine: 'DETERMINISTIC_PARSER',
      createdAt: `${bars[bars.length - 3].date}T18:05:00+08:00`,
    },
  ];

  const decomp = computeMidShortFactorDecomposition({
    symbol: '600036.SH',
    secName: '招商银行',
    board: 'SH_MAIN',
    stStatus: 'NORMAL',
    industry: '银行',
    asOfDate: latestDate,
    financials: [
      makeStatement({
        symbol: '600036.SH',
        secName: '招商银行',
        disclosedDate: '2026-08-01',
        grossMarginPct: null,
        inventoryCny: null,
        debtToAssetPct: 89.9,
      }),
    ],
    dailyBars: bars,
    dailyBasic: null,
    latestQuote: null,
    events: routineEvents,
    holdingsShares: 0,
    inWatchlist: true,
  });

  assert.equal(decomp.landmineFlags.length, 0);
  assert.notEqual(decomp.regimeTag, '排雷规避');
  const micro = decomp.dimensions.find((d) => d.id === 'microstructure_risk');
  assert.ok(micro?.metrics.some((m) => m.label === '20日估算日均成交额' && m.value !== 'UNAVAILABLE'));
});

