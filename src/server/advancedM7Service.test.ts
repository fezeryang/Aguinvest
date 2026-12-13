import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {
  applyOptimizerWeightsToPolicy,
  getCachedMarketBreadthSummary,
  getPortfolioAttributionReport,
  optimizeMultiModelPortfolio,
  registerModelExperiment,
  scanWatchlistAnomaliesAndBenchmark,
  updateModelExperimentRole,
} from './advancedM7Service.ts';
import { InvestmentStore } from './storage.ts';
import type { DailyBar } from '../domain/types.ts';

function buildBars(base: number, drift: number, stepAmp: number, volSpike = false): DailyBar[] {
  const bars: DailyBar[] = [];
  let price = base;
  const start = new Date('2026-01-05T00:00:00Z');
  for (let i = 0; i < 45; i++) {
    const dt = new Date(start.getTime() + i * 86400_000);
    const iso = dt.toISOString().slice(0, 10);
    const wave = Math.sin(i * 0.45) * stepAmp;
    price = Math.max(2, price * (1 + drift + wave));
    const close = Number(price.toFixed(2));
    bars.push({
      date: iso,
      open: Number((close * 0.996).toFixed(2)),
      close,
      high: Number((close * 1.012).toFixed(2)),
      low: Number((close * 0.988).toFixed(2)),
      volumeLots: i === 44 && volSpike ? 480_000 : 120_000 + (i % 5) * 8_000,
      adjustment: 'QFQ',
      origin: 'REAL_PUBLIC_PROBE',
      source: 'test-fixture',
    });
  }
  return bars;
}

test('M7 service: anomaly scanner, multi-model optimization, M4 policy import, and Champion promotion', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-os-m7-svc-'));
  const store = new InvestmentStore(path.join(dir, 'm7.db'));

  try {
    store.upsertInstrument('600519.SH', '贵州茅台', true);
    store.upsertInstrument('600036.SH', '招商银行', true);
    store.upsertInstrument('300750.SZ', '宁德时代', true);

    store.saveDailyBars('600519.SH', 'day', buildBars(1500, 0.001, 0.006, false));
    store.saveDailyBars('600036.SH', 'day', buildBars(38, 0.0015, 0.009, false));
    store.saveDailyBars('300750.SZ', 'day', buildBars(180, 0.003, 0.022, true));

    const scanRes = await scanWatchlistAnomaliesAndBenchmark(store, {
      symbols: ['600519.SH', '600036.SH', '300750.SZ'],
      syncSnapshots: false,
      syncBars: false,
      iterations: 20,
    });
    assert.equal(scanRes.symbols.length, 3);
    assert.equal(scanRes.anomalies[0].symbol, '300750.SZ');
    assert.equal(scanRes.anomalies[0].signalTag, 'VOLUME_SURGE');
    assert.equal(scanRes.benchmark.withinPrdBudget, true);

    const optReport = await optimizeMultiModelPortfolio(store, {
      symbols: ['600519.SH', '600036.SH', '300750.SZ'],
      cashBufferPct: 12,
      maxSingleWeightPct: 45,
      syncBars: false,
    });
    assert.equal(optReport.models.length, 4);
    const hrp = optReport.models.find((m) => m.method === 'HRP')!;

    const snapshot = await applyOptimizerWeightsToPolicy(store, 'p-readonly-main', {
      method: 'HRP',
      weights: hrp.weights.map((w) => ({ symbol: w.symbol, targetWeightPct: w.targetWeightPct })),
      cashBufferPct: optReport.cashBufferPct,
      maxSingleWeightPct: optReport.maxSingleWeightPct,
    });
    assert.equal(snapshot.policy.minCashBufferPct, 12);
    const totalPolicyWeight = snapshot.policy.targetWeights.reduce(
      (acc, item) => acc + item.targetWeightPct,
      0,
    );
    assert.ok(totalPolicyWeight <= 88.01);

    const champ1 = registerModelExperiment(store, {
      modelName: 'HRP_Baseline_v1',
      modelType: 'OPTIMIZER',
      role: 'CHAMPION',
      parametersSummary: 'cash=12%, cap=45%',
      annualReturnPct: hrp.annualReturnPct,
      sharpeRatio: hrp.sharpeRatio,
      maxDrawdownPct: hrp.maxDrawdownPct,
      cvar95DailyPct: hrp.cvar95DailyPct,
    });
    const chal1 = registerModelExperiment(store, {
      modelName: 'MinVar_Challenger_v2',
      modelType: 'OPTIMIZER',
      role: 'CHALLENGER',
      parametersSummary: 'cash=12%, cap=45%',
      annualReturnPct: hrp.annualReturnPct + 1.2,
      sharpeRatio: hrp.sharpeRatio + 0.15,
      maxDrawdownPct: Math.max(0.5, hrp.maxDrawdownPct - 0.8),
      cvar95DailyPct: hrp.cvar95DailyPct,
    });

    const promoted = updateModelExperimentRole(store, chal1.experimentId, 'CHAMPION', '夏普优于原冠军');
    assert.equal(promoted.role, 'CHAMPION');
    const oldChamp = store.getModelExperimentById(champ1.experimentId);
    assert.equal(oldChamp?.role, 'CHALLENGER');

    // M7-04/05: cached market breadth & portfolio attribution report
    const breadth = getCachedMarketBreadthSummary(store);
    assert.ok(breadth.totalUniverse >= 3);

    store.saveDailyBars('000001.SH', 'day', buildBars(3200, 0.0005, 0.004, false));
    store.appendLedgerEntry({
      portfolioId: 'p-readonly-main',
      entryType: 'DEPOSIT',
      symbol: null,
      tradeDate: '2026-01-05',
      quantity: 0,
      priceCny: 0,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: 200000,
      note: 'Test deposit',
    });
    store.appendLedgerEntry({
      portfolioId: 'p-readonly-main',
      entryType: 'BUY',
      symbol: '600519.SH',
      tradeDate: '2026-01-05',
      quantity: 100,
      priceCny: 1500,
      feeCny: 37.5,
      taxCny: 0,
      cashDeltaCny: -150037.5,
      note: 'Buy Moutai',
    });
    const attr = await getPortfolioAttributionReport(store, 'p-readonly-main', {
      benchmarkSymbol: '000001.SH',
      syncBars: false,
    });
    assert.equal(attr.portfolioId, 'p-readonly-main');
    assert.ok(attr.navSeries.length >= 2);
    assert.ok(attr.positionAttribution.some((p) => p.symbol === '600519.SH'));
  } finally {
    store.close();
  }
});
