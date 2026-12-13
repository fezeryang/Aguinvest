import assert from 'node:assert/strict';
import test from 'node:test';
import type { DailyBar, FinancialStatementRecord } from '../domain/types.ts';
import {
  pearsonCorrelation,
  runPitFactorBacktest,
  spearmanRankCorrelation,
} from './quantEngine.ts';

function makeSyntheticBars(symbol: string, drift: number, days = 55): DailyBar[] {
  const out: DailyBar[] = [];
  let price = 100;
  const start = new Date('2026-01-05T00:00:00Z');
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10);
    price = Number((price * (1 + drift)).toFixed(2));
    out.push({
      date: d,
      open: price,
      close: price,
      high: price,
      low: price,
      volumeLots: 10000,
      adjustment: 'QFQ',
      origin: 'SIMULATED',
      source: 'unit-test',
    });
  }
  return out;
}

test('pearsonCorrelation and spearmanRankCorrelation compute exact monotonic rank correlation', () => {
  assert.ok(Math.abs(pearsonCorrelation([1, 2, 3, 4], [2, 4, 6, 8]) - 1) < 1e-9);
  assert.ok(Math.abs(spearmanRankCorrelation([10, 20, 30, 40], [1, 4, 9, 100]) - 1) < 1e-9);
  assert.ok(Math.abs(spearmanRankCorrelation([1, 2, 3, 4], [4, 3, 2, 1]) + 1) < 1e-9);
});

test('runPitFactorBacktest enforces T+1, transaction cost drag, and PIT fundamental disclosure dates', () => {
  const barsBySymbol: Record<string, DailyBar[]> = {
    '600519.SH': makeSyntheticBars('600519.SH', 0.008),
    '600036.SH': makeSyntheticBars('600036.SH', 0.004),
    '000001.SZ': makeSyntheticBars('000001.SZ', -0.002),
    '300750.SZ': makeSyntheticBars('300750.SZ', 0.001),
  };

  // Momentum should cleanly outperform benchmark & show cost drag > 0
  const momRes = runPitFactorBacktest(barsBySymbol, {}, {
    factorId: 'MOM_20D',
    rebalancePeriodDays: 5,
    topHoldingsCount: 1,
    commissionRate: 0.00025,
    stampDutySellRate: 0.0005,
    slippageBps: 10,
    enforcePriceLimits: true,
  });

  assert.equal(momRes.pitAuditPassed, true);
  assert.ok(momRes.annualizedReturnPct > momRes.benchmarkAnnualReturnPct);
  assert.ok(momRes.totalCostDragPct > 0);
  assert.equal(momRes.quantileStats.length, 5);

  // T+0 rebalance (< 1 day) must be rejected
  assert.throws(() =>
    runPitFactorBacktest(barsBySymbol, {}, {
      factorId: 'MOM_20D',
      rebalancePeriodDays: 0,
      topHoldingsCount: 1,
      commissionRate: 0.00025,
      stampDutySellRate: 0.0005,
      slippageBps: 10,
      enforcePriceLimits: true,
    }),
  );

  // QUALITY_ROE must strictly ignore statements disclosed after all bar dates
  const futureOnlyFinancials: Record<string, FinancialStatementRecord[]> = {
    '600519.SH': [
      {
        symbol: '600519.SH',
        secName: '贵州茅台',
        reportDate: '2025-12-31',
        reportName: '2025年报',
        disclosedDate: '2099-04-01', // way in the future!
        revisedDate: null,
        origin: 'SIMULATED',
        source: 'test',
        totalOperateIncomeCny: null,
        operateCostCny: null,
        parentNetProfitCny: null,
        deductNetProfitCny: null,
        grossMarginPct: null,
        netMarginPct: null,
        totalAssetsCny: null,
        totalLiabilitiesCny: null,
        totalEquityCny: null,
        monetaryFundsCny: null,
        accountsReceivableCny: null,
        inventoryCny: null,
        accountsPayableCny: null,
        debtToAssetPct: null,
        balanceIdentityDiffCny: null,
        operatingCashFlowCny: null,
        capexCny: null,
        freeCashFlowCny: null,
        investingCashFlowCny: null,
        financingCashFlowCny: null,
        epsCny: null,
        bpsCny: null,
        roePct: 35,
        assetTurnover: null,
        equityMultiplier: null,
        estimatedShares: null,
      },
    ],
  };

  assert.throws(() =>
    runPitFactorBacktest(barsBySymbol, futureOnlyFinancials, {
      factorId: 'QUALITY_ROE',
      rebalancePeriodDays: 5,
      topHoldingsCount: 1,
      commissionRate: 0.00025,
      stampDutySellRate: 0.0005,
      slippageBps: 10,
      enforcePriceLimits: true,
    }),
  );
});

test('new A-share factors VOL_PRICE_BREAKOUT and OVERSOLD_LIQ_BOUNCE run leakage-free backtest', async () => {
  const { FACTOR_CATALOG, runLiveMarketQuantScreener } = await import('./quantEngine.ts');
  assert.ok(FACTOR_CATALOG.some((f) => f.id === 'VOL_PRICE_BREAKOUT'));
  assert.ok(FACTOR_CATALOG.some((f) => f.id === 'OVERSOLD_LIQ_BOUNCE'));

  const barsBySymbol: Record<string, DailyBar[]> = {
    '600519.SH': makeSyntheticBars('600519.SH', 0.007, 60),
    '600036.SH': makeSyntheticBars('600036.SH', 0.003, 60),
    '000001.SZ': makeSyntheticBars('000001.SZ', -0.004, 60),
    '300750.SZ': makeSyntheticBars('300750.SZ', 0.001, 60),
  };

  for (const factorId of ['VOL_PRICE_BREAKOUT', 'OVERSOLD_LIQ_BOUNCE'] as const) {
    const res = runPitFactorBacktest(barsBySymbol, {}, {
      factorId,
      rebalancePeriodDays: 5,
      topHoldingsCount: 2,
      commissionRate: 0.00025,
      stampDutySellRate: 0.0005,
      slippageBps: 10,
      enforcePriceLimits: true,
    });
    assert.equal(res.pitAuditPassed, true);
    assert.ok(res.rebalanceCount > 0);
  }

  // Empty snapshot returns explicit UNAVAILABLE honestly
  const emptyReport = runLiveMarketQuantScreener({
    snapshot: null,
    dailyBasicBySymbol: {},
    localBarSymbols: new Set(),
    localFinancialSymbols: new Set(),
  });
  assert.equal(emptyReport.tradeDate, 'UNAVAILABLE');
  assert.equal(emptyReport.candidates.length, 0);
});

