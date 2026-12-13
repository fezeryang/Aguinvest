import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computePortfolioAttribution,
  computeXirrAnnualizedPct,
} from './portfolioAttribution.ts';
import type { DailyBar, LedgerEntry, TradePlanRecord } from '../domain/types.ts';

function bar(_symbol: string, date: string, close: number): DailyBar {
  return {
    date,
    open: close,
    high: close * 1.01,
    low: close * 0.99,
    close,
    volumeLots: 10000,
    adjustment: 'QFQ',
    origin: 'REAL_PUBLIC_PROBE',
    source: 'UNIT_TEST',
  };
}

test('computeXirrAnnualizedPct converges accurately to known annual rate', () => {
  // Invest 100,000 on 2025-01-01, end with 110,000 on 2026-01-01 -> exactly 10.00%
  const xirr = computeXirrAnnualizedPct(
    [{ date: '2025-01-01', amountCny: -100000 }],
    '2026-01-01',
    110000,
  );
  assert.ok(xirr !== null);
  assert.ok(Math.abs(xirr - 10.0) < 0.05, `Expected ~10.0%, got ${xirr}`);

  // Single-day cashflow should return null gracefully rather than Infinity
  const sameDay = computeXirrAnnualizedPct(
    [{ date: '2026-01-01', amountCny: -100000 }],
    '2026-01-01',
    105000,
  );
  assert.equal(sameDay, null);
});

test('computePortfolioAttribution TWR stays invariant to mid-period large deposit and reconciles P&L', () => {
  const entries: LedgerEntry[] = [
    {
      id: 1,
      portfolioId: 'p-test',
      entryType: 'DEPOSIT',
      symbol: null,
      tradeDate: '2026-01-02',
      quantity: 0,
      priceCny: 0,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: 100000,
      note: 'Initial funding',
      createdAt: '2026-01-02T09:30:00Z',
    },
    {
      id: 2,
      portfolioId: 'p-test',
      entryType: 'BUY',
      symbol: '600519.SH',
      tradeDate: '2026-01-02',
      quantity: 1000,
      priceCny: 100,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: -100000,
      note: 'Buy at 100',
      createdAt: '2026-01-02T09:35:00Z',
    },
    {
      id: 3,
      portfolioId: 'p-test',
      entryType: 'DEPOSIT',
      symbol: null,
      tradeDate: '2026-01-05',
      quantity: 0,
      priceCny: 0,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: 200000,
      note: 'Large cash deposit after gain',
      createdAt: '2026-01-05T14:00:00Z',
    },
    {
      id: 4,
      portfolioId: 'p-test',
      entryType: 'DIVIDEND',
      symbol: '600519.SH',
      tradeDate: '2026-01-06',
      quantity: 0,
      priceCny: 0,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: 1000,
      note: 'Cash dividend',
      createdAt: '2026-01-06T09:30:00Z',
    },
  ];

  const barsBySymbol: Record<string, DailyBar[]> = {
    '600519.SH': [
      bar('600519.SH', '2026-01-02', 100),
      bar('600519.SH', '2026-01-05', 110),
      bar('600519.SH', '2026-01-06', 110),
    ],
  };

  const benchmarkBars: DailyBar[] = [
    bar('000001.SH', '2026-01-02', 3200),
    bar('000001.SH', '2026-01-05', 3264), // +2%
    bar('000001.SH', '2026-01-06', 3264),
  ];

  const report = computePortfolioAttribution({
    portfolioId: 'p-test',
    entries,
    latestPrices: { '600519.SH': { price: 110, name: '贵州茅台', source: 'TENCENT' } },
    barsBySymbol,
    benchmarkBars,
    benchmarkSymbol: '000001.SH',
    namesMap: { '600519.SH': '贵州茅台' },
    asOfDate: '2026-01-06',
  });

  // Day 1 equity=100k, Day 2 stock +10% (110k) + 200k deposit = 310k => TWR sub-return = +10%.
  // Day 3 +1000 dividend on 310k => ~10.35% cumulative TWR (NOT diluted down to 3.5%!).
  assert.ok(report.twrCumulativePct !== null);
  assert.ok(Math.abs(report.twrCumulativePct - 10.35) < 0.05, `Expected ~10.35%, got ${report.twrCumulativePct}`);
  assert.equal(report.benchmarkCumulativePct, 2.0);
  assert.ok(report.excessReturnPct !== null && report.excessReturnPct > 8.0);
  assert.equal(report.currentEquityCny, 311000);
  assert.equal(report.totalPnlCny, 11000);

  // Conservation identity check: sum of position net contributions equals total P&L
  const sumContrib = report.positionAttribution.reduce((a, r) => a + r.netContributionCny, 0);
  assert.equal(sumContrib, 11000);
});

test('computePortfolioAttribution evaluates TradePlan counterfactual alpha vs HOLD', () => {
  const entries: LedgerEntry[] = [
    {
      id: 1,
      portfolioId: 'p-cf',
      entryType: 'DEPOSIT',
      symbol: null,
      tradeDate: '2026-01-02',
      quantity: 0,
      priceCny: 0,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: 100000,
      note: 'Init',
      createdAt: '2026-01-02T09:30:00Z',
    },
  ];
  const plans: TradePlanRecord[] = [
    {
      planId: 'plan-alpha-1',
      portfolioId: 'p-cf',
      asOfDate: '2026-01-03',
      reconciliationPassed: true,
      reconciliationDiffCny: 0,
      riskStatus: 'RISK_APPROVED',
      riskReasons: [],
      executionChannelStatus: 'DISABLED_PLAN_ONLY',
      worthTrading: true,
      worthTradingReason: 'Drift exceeds threshold',
      holdBaseline: {
        label: 'HOLD',
        tradeCount: 0,
        turnoverPct: 0,
        totalFeeAndTaxCny: 0,
        totalSlippageCny: 0,
        projectedCashCny: 100000,
        projectedCashPct: 100,
        maxAbsDriftPct: 10,
        maxSingleWeightPct: 0,
      },
      proposedPlan: {
        label: 'PROPOSED',
        tradeCount: 1,
        turnoverPct: 20,
        totalFeeAndTaxCny: 25,
        totalSlippageCny: 15,
        projectedCashCny: 70000,
        projectedCashPct: 70,
        maxAbsDriftPct: 0,
        maxSingleWeightPct: 30,
      },
      legs: [
        {
          symbol: '600519.SH',
          name: '贵州茅台',
          side: 'BUY',
          targetSharesDelta: 100,
          executableShares: 100,
          t1BlockedShares: 0,
          limitPriceCny: 1000,
          estimatedAmountCny: 100000,
          estimatedCommissionCny: 25,
          estimatedStampDutyCny: 0,
          estimatedTransferFeeCny: 1,
          estimatedSlippageCny: 14,
          totalFrictionCostCny: 40,
          reason: 'Rebalance buy',
        },
      ],
      createdAt: '2026-01-03T10:00:00Z',
    },
  ];

  const report = computePortfolioAttribution({
    portfolioId: 'p-cf',
    entries,
    latestPrices: { '600519.SH': { price: 1050, name: '贵州茅台' } },
    barsBySymbol: {},
    tradePlans: plans,
    asOfDate: '2026-01-10',
  });

  assert.equal(report.counterfactuals.length, 1);
  // 100 shares * (1050 - 1000) - 40 friction = +4960 CNY alpha over HOLD
  assert.equal(report.counterfactuals[0].proposedMarkToMarketDeltaCny, 5000);
  assert.equal(report.counterfactuals[0].strategyAlphaCny, 4960);
});
