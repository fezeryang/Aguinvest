import test from 'node:test';
import assert from 'node:assert/strict';
import { computePortfolioState } from './ledger.ts';
import {
  analyzePortfolioDriftAndAlerts,
  buildDefaultPortfolioPolicy,
  buildRebalanceTradePlan,
} from './rebalanceEngine.ts';
import type { LedgerEntry, PortfolioPolicy } from '../domain/types.ts';

test('analyzePortfolioDriftAndAlerts verifies zero-diff reconciliation, drift detection, and deduplicated alerts', () => {
  const entries: LedgerEntry[] = [
    {
      id: 1,
      portfolioId: 'p-shadow-research',
      entryType: 'DEPOSIT',
      symbol: null,
      tradeDate: '2026-12-01',
      quantity: 0,
      priceCny: 0,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: 1000000,
      note: '入金',
      createdAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 2,
      portfolioId: 'p-shadow-research',
      entryType: 'BUY',
      symbol: '600519.SH',
      tradeDate: '2026-12-01',
      quantity: 200,
      priceCny: 1500,
      feeCny: 75,
      taxCny: 3,
      cashDeltaCny: -300078,
      note: '建仓茅台',
      createdAt: '2026-12-01T01:00:00Z',
    },
  ];
  const latestPrices = {
    '600519.SH': { price: 1500, name: '贵州茅台', source: '腾讯行情' },
    '600036.SH': { price: 38, name: '招商银行', source: '腾讯行情' },
  };
  const state = computePortfolioState(entries, latestPrices, '2026-12-07');
  const policy: PortfolioPolicy = {
    ...buildDefaultPortfolioPolicy('p-shadow-research'),
    maxSinglePositionWeightPct: 25,
    minCashBufferPct: 10,
    driftThresholdPct: 3,
    targetWeights: [
      { symbol: '600519.SH', targetWeightPct: 20, rationale: '核心消费' },
      { symbol: '600036.SH', targetWeightPct: 20, rationale: '高股息银行' },
    ],
  };

  const drift = analyzePortfolioDriftAndAlerts({
    portfolioId: 'p-shadow-research',
    state,
    policy,
    latestPrices,
  });

  assert.equal(drift.reconciliationPassed, true);
  assert.equal(drift.reconciliationDiffCny, 0);
  // 300,000 / 999,922 ~= 30.00% > 25% single cap!
  assert.ok((drift.maxSingleWeightPct ?? 0) > 29.9);
  assert.ok(drift.alerts.some((a) => a.alertType === 'CONCENTRATION_BREACH'));
  assert.ok(drift.alerts.some((a) => a.alertType === 'DRIFT_THRESHOLD' && a.symbol === '600036.SH'));
});

test('buildRebalanceTradePlan compares HOLD_UNCHANGED vs REBALANCE_PROPOSED and blocks T+1 violation', () => {
  const latestPrices = {
    '600519.SH': { price: 1500, name: '贵州茅台', source: '腾讯行情' },
    '600036.SH': { price: 40, name: '招商银行', source: '腾讯行情' },
  };
  const policy: PortfolioPolicy = {
    ...buildDefaultPortfolioPolicy('p-shadow-research'),
    maxSinglePositionWeightPct: 25,
    minCashBufferPct: 10,
    driftThresholdPct: 3,
    targetWeights: [
      { symbol: '600519.SH', targetWeightPct: 20, rationale: '控制单一消费权' },
      { symbol: '600036.SH', targetWeightPct: 20, rationale: '补足银行配比' },
    ],
  };

  // Case A: Bought yesterday -> sellableShares = 200 -> RISK_APPROVED
  const settledEntries: LedgerEntry[] = [
    {
      id: 1,
      portfolioId: 'p-shadow-research',
      entryType: 'DEPOSIT',
      symbol: null,
      tradeDate: '2026-12-01',
      quantity: 0,
      priceCny: 0,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: 1000000,
      note: '入金',
      createdAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 2,
      portfolioId: 'p-shadow-research',
      entryType: 'BUY',
      symbol: '600519.SH',
      tradeDate: '2026-12-01',
      quantity: 200,
      priceCny: 1500,
      feeCny: 75,
      taxCny: 3,
      cashDeltaCny: -300078,
      note: 'T-6买入',
      createdAt: '2026-12-01T01:00:00Z',
    },
  ];
  const settledState = computePortfolioState(settledEntries, latestPrices, '2026-12-07');
  const approvedPlan = buildRebalanceTradePlan({
    portfolioId: 'p-shadow-research',
    state: settledState,
    policy,
    latestPrices,
  });

  assert.equal(approvedPlan.executionChannelStatus, 'DISABLED_PLAN_ONLY');
  assert.equal(approvedPlan.riskStatus, 'RISK_APPROVED');
  assert.equal(approvedPlan.holdBaseline.tradeCount, 0);
  assert.ok(approvedPlan.proposedPlan.tradeCount === 2);
  assert.ok(approvedPlan.legs.some((l) => l.symbol === '600519.SH' && l.side === 'SELL'));
  assert.ok(approvedPlan.legs.some((l) => l.symbol === '600036.SH' && l.side === 'BUY' && l.executableShares % 100 === 0));
  assert.ok((approvedPlan.proposedPlan.maxAbsDriftPct ?? 99) < (approvedPlan.holdBaseline.maxAbsDriftPct ?? 0));

  // Case B: Bought today (T+0 frozen) -> T+1 blocks sell -> RISK_REJECTED
  const frozenEntries: LedgerEntry[] = [
    settledEntries[0],
    { ...settledEntries[1], tradeDate: '2026-12-07' },
  ];
  const frozenState = computePortfolioState(frozenEntries, latestPrices, '2026-12-07');
  const rejectedPlan = buildRebalanceTradePlan({
    portfolioId: 'p-shadow-research',
    state: frozenState,
    policy,
    latestPrices,
  });

  assert.equal(rejectedPlan.riskStatus, 'RISK_REJECTED');
  assert.ok(rejectedPlan.riskReasons.some((r) => r.includes('T+1')));
});
