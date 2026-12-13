import assert from 'node:assert/strict';
import test from 'node:test';
import {
  projectBoundedSimplex,
  runLocalLatencyBenchmark,
  runMultiModelPortfolioOptimization,
  scanMarketAnomalies,
  summarizeCachedMarketBreadth,
} from './advancedPortfolio.ts';
import type { DailyBar } from '../domain/types.ts';

function makeSeries(symbol: string, closes: number[], volumes?: number[]): DailyBar[] {
  return closes.map((close, idx) => ({
    symbol,
    date: `2026-01-${String(idx + 1).padStart(2, '0')}`,
    open: close * 0.995,
    high: close * 1.01,
    low: close * 0.99,
    close,
    volumeLots: volumes ? volumes[idx] : 10000 + idx * 100,
    timeframe: 'day',
    adjustment: 'QFQ',
    origin: 'REAL_PUBLIC_PROBE',
    source: 'UNIT_TEST',
  }));
}

test('projectBoundedSimplex enforces upper bound and sum to 1', () => {
  const projected = projectBoundedSimplex([0.8, 0.15, 0.05], 0.45);
  const sum = projected.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-6);
  for (const w of projected) {
    assert.ok(w <= 0.45 + 1e-6);
    assert.ok(w >= -1e-6);
  }
});

test('runMultiModelPortfolioOptimization computes HRP, IVP, Min-Var, EW and guarantees CVaR >= VaR', () => {
  // Low-vol trend vs high-vol asset vs inverse correlated asset across 25 days
  const stable: number[] = [];
  const volatile: number[] = [];
  const hedge: number[] = [];
  for (let i = 0; i < 25; i++) {
    stable.push(100 + i * 0.6 + (i % 2 === 0 ? 0.2 : -0.1));
    volatile.push(100 + Math.sin(i * 0.9) * 9 + i * 0.3);
    hedge.push(100 - Math.sin(i * 0.9) * 4 + i * 0.25);
  }

  const barsBySymbol: Record<string, DailyBar[]> = {
    '600900.SH': makeSeries('600900.SH', stable),
    '300750.SZ': makeSeries('300750.SZ', volatile),
    '600519.SH': makeSeries('600519.SH', hedge),
  };

  const report = runMultiModelPortfolioOptimization({
    barsBySymbol,
    namesMap: {
      '600900.SH': '长江电力',
      '300750.SZ': '宁德时代',
      '600519.SH': '贵州茅台',
    },
    symbols: ['600900.SH', '300750.SZ', '600519.SH'],
    cashBufferPct: 10,
    maxSingleWeightPct: 45,
  });

  assert.equal(report.alignedDays, 24);
  assert.equal(report.models.length, 4);

  const hrp = report.models.find((m) => m.method === 'HRP')!;
  const ew = report.models.find((m) => m.method === 'EW')!;
  assert.ok(hrp);
  assert.ok(ew);

  // HRP must assign lower weight to the high-vol asset than EW or assign highest weight to low-vol asset
  const hrpStableWeight = hrp.weights.find((w) => w.symbol === '600900.SH')!.targetWeightPct;
  const hrpVolWeight = hrp.weights.find((w) => w.symbol === '300750.SZ')!.targetWeightPct;
  assert.ok(hrpStableWeight > hrpVolWeight);

  for (const model of report.models) {
    assert.ok(model.cvar95DailyPct >= model.var95DailyPct - 1e-6);
    assert.ok(model.maxSingleWeightPct <= 45.05);
    const totalW = model.weights.reduce((acc, w) => acc + w.targetWeightPct, 0);
    assert.ok(Math.abs(totalW - 90) < 0.1, `Expected equity weights ~90%, got ${totalW}`);
  }
});

test('scanMarketAnomalies detects volume surge & 20D breakout without fabricating missing quotes', () => {
  const closes = Array.from({ length: 22 }, (_, i) => 10 + i * 0.1);
  const vols = Array.from({ length: 22 }, () => 10000);
  vols[21] = 35000; // 3.5x volume surge on last day
  closes[21] = 13.0; // breakout & jump

  const items = scanMarketAnomalies({
    barsBySymbol: {
      '000001.SZ': makeSeries('000001.SZ', closes, vols),
      '600519.SH': [],
    },
    latestQuotes: {
      '000001.SZ': { price: 13.0, name: '平安银行', source: 'TENCENT' },
    },
    namesMap: { '000001.SZ': '平安银行', '600519.SH': '贵州茅台' },
    updatedAtMap: { '000001.SZ': '2026-12-10T03:00:00Z', '600519.SH': null },
    symbols: ['000001.SZ', '600519.SH'],
  });

  assert.equal(items.length, 2);
  const top = items[0];
  assert.equal(top.symbol, '000001.SZ');
  assert.equal(top.signalTag, 'VOLUME_SURGE');
  assert.ok((top.rvol20d ?? 0) > 2.5);
  assert.equal(top.breakout20d, 'HIGH');

  const missing = items[1];
  assert.equal(missing.lastPrice, null);
  assert.equal(missing.source, 'UNAVAILABLE');

  const bench = runLocalLatencyBenchmark({
    barsBySymbol: { '000001.SZ': makeSeries('000001.SZ', closes, vols) },
    latestQuotes: { '000001.SZ': { price: 13.0, name: '平安银行', source: 'TENCENT' } },
    namesMap: { '000001.SZ': '平安银行' },
    updatedAtMap: {},
    symbols: ['000001.SZ'],
    iterations: 20,
  });
  assert.equal(bench.iterations, 20);
  assert.ok(bench.p95Ms >= 0);
});

test('summarizeCachedMarketBreadth counts real cached quotes and excludes unavailable symbols cleanly', () => {
  const summary = summarizeCachedMarketBreadth([
    {
      symbol: '600519.SH',
      code: '600519',
      exchange: 'SH',
      name: '贵州茅台',
      board: 'SH_MAIN',
      industry: '白酒',
      stStatus: 'NORMAL',
      listingStatus: 'LISTED',
      inWatchlist: true,
      latestPrice: 1500,
      changePct: 2.0,
      latestUpdatedAt: '2026-12-10T07:00:00Z',
    },
    {
      symbol: '300750.SZ',
      code: '300750',
      exchange: 'SZ',
      name: '宁德时代',
      board: 'CHINEXT',
      industry: '新能源',
      stStatus: 'NORMAL',
      listingStatus: 'LISTED',
      inWatchlist: true,
      latestPrice: 250,
      changePct: -1.0,
      latestUpdatedAt: '2026-12-10T07:00:00Z',
    },
    {
      symbol: '000001.SZ',
      code: '000001',
      exchange: 'SZ',
      name: '平安银行',
      board: 'SZ_MAIN',
      industry: '银行',
      stStatus: 'NORMAL',
      listingStatus: 'LISTED',
      inWatchlist: false,
      latestPrice: null,
      changePct: null,
      latestUpdatedAt: null,
    },
  ]);

  assert.equal(summary.totalUniverse, 3);
  assert.equal(summary.cachedWithQuote, 2);
  assert.equal(summary.missingQuoteCount, 1);
  assert.equal(summary.advancingCount, 1);
  assert.equal(summary.decliningCount, 1);
  assert.equal(summary.avgChangePct, 0.5);
  assert.equal(summary.medianChangePct, 0.5);
});

