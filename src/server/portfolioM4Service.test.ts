import test from 'node:test';
import assert from 'node:assert/strict';
import { InvestmentStore } from './storage.ts';
import {
  generateAndSaveTradePlan,
  getPortfolioGovernanceSnapshot,
  updatePortfolioPolicyAndMonitor,
} from './portfolioM4Service.ts';

function seedPrice(store: InvestmentStore, symbol: string, name: string, price: number) {
  store.saveSnapshotTick({
    symbol,
    name,
    source: '腾讯行情快照',
    origin: 'REAL_PUBLIC_PROBE',
    lastPrice: price,
    prevClose: price,
    openPrice: price,
    highPrice: price,
    lowPrice: price,
    changePct: 0,
    volumeLots: 1000,
    turnoverCny: price * 100000,
    eventTime: '2026-12-07 15:00:00 Asia/Shanghai',
    receivedTime: '2026-12-07T07:05:00Z',
    latencyMs: 30,
  });
}

test('portfolioM4Service computes drift, deduplicates alerts, and enforces T+1 TradePlan persistence', async () => {
  const store = new InvestmentStore(':memory:');
  try {
    seedPrice(store, '600519.SH', '贵州茅台', 1500);
    seedPrice(store, '600036.SH', '招商银行', 40);

    store.appendLedgerEntry({
      portfolioId: 'p-readonly-main',
      entryType: 'DEPOSIT',
      symbol: null,
      tradeDate: '2026-12-01',
      quantity: 0,
      priceCny: 0,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: 1000000,
      note: '测试初始资金',
    });
    store.appendLedgerEntry({
      portfolioId: 'p-readonly-main',
      entryType: 'BUY',
      symbol: '600519.SH',
      tradeDate: '2026-12-01',
      quantity: 200,
      priceCny: 1500,
      feeCny: 75,
      taxCny: 3,
      cashDeltaCny: -300078,
      note: 'T-6 买入茅台',
    });

    const snap = await updatePortfolioPolicyAndMonitor(store, 'p-readonly-main', {
      maxSinglePositionWeightPct: 25,
      minCashBufferPct: 10,
      driftThresholdPct: 3,
      targetWeights: [
        { symbol: '600519.SH', targetWeightPct: 20, rationale: '控仓' },
        { symbol: '600036.SH', targetWeightPct: 20, rationale: '加银行' },
      ],
    });
    assert.equal(snap.drift.reconciliationPassed, true);
    assert.ok(snap.alerts.some((a) => a.alertType === 'CONCENTRATION_BREACH'));

    // Running monitor a second time on same date must not duplicate alerts
    const snap2 = await getPortfolioGovernanceSnapshot(store, 'p-readonly-main', {
      asOfDate: snap.computed.asOfDate,
    });
    assert.equal(snap2.alerts.length, snap.alerts.length);

    // Approved TradePlan when settled
    const approved = await generateAndSaveTradePlan(store, 'p-readonly-main', {
      asOfDate: '2026-12-07',
    });
    assert.equal(approved.plan.riskStatus, 'RISK_APPROVED');
    assert.equal(approved.plan.executionChannelStatus, 'DISABLED_PLAN_ONLY');
    assert.ok(approved.snapshot.tradePlans.length >= 1);

    // Reject validation when target weights + cash buffer exceed 100%
    await assert.rejects(async () => {
      await updatePortfolioPolicyAndMonitor(store, 'p-readonly-main', {
        minCashBufferPct: 20,
        targetWeights: [
          { symbol: '600519.SH', targetWeightPct: 50, rationale: '过重' },
          { symbol: '600036.SH', targetWeightPct: 40, rationale: '超限' },
        ],
      });
    }, /超过 100%/);
  } finally {
    store.close();
  }
});
