import test from 'node:test';
import assert from 'node:assert/strict';
import { InvestmentStore } from './storage.ts';
import {
  assertSafeEastmoneyUrl,
  createOpportunityThesisCard,
  runDcfForSymbol,
  syncUniverseAndRunFactorBacktest,
} from './quantValuationService.ts';
import type { DailyBar, FinancialStatementRecord } from '../domain/types.ts';

function makeBars(symbol: string, startClose: number, drift: number): DailyBar[] {
  const bars: DailyBar[] = [];
  let price = startClose;
  const start = new Date('2026-06-01T00:00:00Z');
  for (let i = 0; i < 65; i++) {
    const d = new Date(start.getTime() + i * 86400_000);
    const iso = d.toISOString().slice(0, 10);
    price = Number((price * (1 + drift)).toFixed(2));
    bars.push({
      date: iso,
      open: price,
      close: price,
      high: Number((price * 1.01).toFixed(2)),
      low: Number((price * 0.99).toFixed(2)),
      volumeLots: 10000,
      adjustment: 'QFQ',
      origin: 'REAL_PUBLIC_PROBE',
      source: 'unit-test',
    });
  }
  return bars;
}

test('assertSafeEastmoneyUrl allows official Eastmoney HTTPS endpoints and blocks SSRF', () => {
  const ok = assertSafeEastmoneyUrl(
    'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_DMSK_FN_INCOME',
  );
  assert.equal(ok.hostname, 'datacenter-web.eastmoney.com');
  assert.throws(() => assertSafeEastmoneyUrl('http://127.0.0.1:8080/secret'));
  assert.throws(() => assertSafeEastmoneyUrl('https://evil.example.com/api'));
});

test('runDcfForSymbol, syncUniverseAndRunFactorBacktest, and createOpportunityThesisCard work end-to-end on local SQLite store', async () => {
  const store = new InvestmentStore(':memory:');
  try {
    const stmt: FinancialStatementRecord = {
      symbol: '600519.SH',
      secName: '贵州茅台',
      reportDate: '2025-12-31',
      reportName: '2025年报',
      disclosedDate: '2026-04-02',
      revisedDate: null,
      origin: 'REAL_PUBLIC_PROBE',
      source: 'unit-test',
      totalOperateIncomeCny: 1740e8,
      operateCostCny: 140e8,
      parentNetProfitCny: 860e8,
      deductNetProfitCny: 858e8,
      grossMarginPct: 91.95,
      netMarginPct: 49.43,
      totalAssetsCny: 2900e8,
      totalLiabilitiesCny: 500e8,
      totalEquityCny: 2400e8,
      monetaryFundsCny: 1800e8,
      accountsReceivableCny: 2e8,
      inventoryCny: 520e8,
      accountsPayableCny: 30e8,
      debtToAssetPct: 17.24,
      balanceIdentityDiffCny: 0,
      operatingCashFlowCny: 900e8,
      capexCny: 40e8,
      freeCashFlowCny: 860e8,
      investingCashFlowCny: -50e8,
      financingCashFlowCny: -650e8,
      epsCny: 68.46,
      bpsCny: 191.05,
      roePct: 35.8,
      assetTurnover: 0.6,
      equityMultiplier: 1.21,
      estimatedShares: 12.56e8,
    };
    store.saveFinancialStatements([stmt]);
    store.saveSnapshotTick({
      symbol: '600519.SH',
      name: '贵州茅台',
      source: 'unit-test',
      origin: 'REAL_PUBLIC_PROBE',
      lastPrice: 1500,
      prevClose: 1490,
      openPrice: 1495,
      highPrice: 1505,
      lowPrice: 1490,
      changePct: 0.67,
      volumeLots: 10000,
      turnoverCny: 1.5e9,
      eventTime: '2026-12-07 15:00:00 Asia/Shanghai',
      receivedTime: '2026-12-07T07:05:00Z',
      latencyMs: 50,
    });

    const dcf = await runDcfForSymbol(store, '600519.SH');
    assert.equal(dcf.symbol, '600519.SH');
    assert.ok(dcf.valuation.intrinsicValuePerShareCny > 1000);
    assert.equal(dcf.valuation.mathChecks.pvSumMatchesEv, true);

    // Seed 3 symbols with >= 60 bars so backtest runs without external network
    store.saveDailyBars('600519.SH', 'day', makeBars('600519.SH', 1400, 0.002));
    store.saveDailyBars('600036.SH', 'day', makeBars('600036.SH', 35, 0.001));
    store.saveDailyBars('300750.SZ', 'day', makeBars('300750.SZ', 220, 0.003));

    const bt = await syncUniverseAndRunFactorBacktest(
      store,
      ['600519.SH', '600036.SH', '300750.SZ'],
      {
        factorId: 'MOM_20D',
        rebalancePeriodDays: 5,
        topHoldingsCount: 1,
        commissionRate: 0.00025,
        stampDutySellRate: 0.0005,
        slippageBps: 10,
        enforcePriceLimits: true,
      },
      false,
    );
    assert.equal(bt.result.pitAuditPassed, true);
    assert.ok(bt.result.rebalanceCount >= 3);

    const thesis = await createOpportunityThesisCard(store, {
      symbol: '600519.SH',
      headline: '高现金流折价估值机会跟踪',
    });
    assert.equal(thesis.status, 'CANDIDATE');
    assert.ok(thesis.intrinsicValuePerShareCny !== null);
    assert.ok(store.listOpportunityTheses('600519.SH').length === 1);
  } finally {
    store.close();
  }
});
