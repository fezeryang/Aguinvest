import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTerminalResearchPrompt,
  computeBollingerBands,
  computeNormalizedComparison,
  summarizeIndustryBreadth,
} from './marketTerminalMath.ts';
import type { DailyBar } from '../domain/types.ts';

function makeBars(symbolPrices: Array<{ date: string; close: number }>): DailyBar[] {
  return symbolPrices.map((p) => ({
    date: p.date,
    open: p.close,
    close: p.close,
    high: p.close,
    low: p.close,
    volumeLots: 1000,
    adjustment: 'QFQ',
    origin: 'REAL_PUBLIC_PROBE',
    source: 'test',
  }));
}

test('computeBollingerBands computes exact SMA middle and +/-2*std upper/lower bands', () => {
  // Constant prices -> std = 0, upper == middle == lower == 10
  const flatBars = makeBars(
    Array.from({ length: 20 }, (_, i) => ({
      date: `2026-11-${String(i + 1).padStart(2, '0')}`,
      close: 10,
    })),
  );
  const flatBoll = computeBollingerBands(flatBars, 20, 2);
  assert.equal(flatBoll.length, 1);
  assert.equal(flatBoll[0].middle, 10);
  assert.equal(flatBoll[0].upper, 10);
  assert.equal(flatBoll[0].lower, 10);

  // [10, 20] over period 2 -> mean=15, population std=5, upper=25, lower=5
  const stepBars = makeBars([
    { date: '2026-12-01', close: 10 },
    { date: '2026-12-02', close: 20 },
  ]);
  const stepBoll = computeBollingerBands(stepBars, 2, 2);
  assert.equal(stepBoll.length, 1);
  assert.equal(stepBoll[0].middle, 15);
  assert.equal(stepBoll[0].upper, 25);
  assert.equal(stepBoll[0].lower, 5);
});

test('computeNormalizedComparison aligns overlapping dates to 0% baseline', () => {
  const s1 = makeBars([
    { date: '2026-12-01', close: 50 },
    { date: '2026-12-02', close: 100 },
    { date: '2026-12-03', close: 110 },
  ]);
  const s2 = makeBars([
    { date: '2026-12-02', close: 20 },
    { date: '2026-12-03', close: 18 },
  ]);

  const res = computeNormalizedComparison([
    { symbol: '600519.SH', name: '贵州茅台', adjustment: 'QFQ', bars: s1 },
    { symbol: '002415.SZ', name: '海康威视', adjustment: 'QFQ', bars: s2 },
  ]);
  assert.equal(res.length, 2);
  assert.equal(res[0].baseDate, '2026-12-02');
  assert.equal(res[0].points[0].value, 0);
  assert.equal(res[0].points[1].value, 10);
  assert.equal(res[1].points[0].value, 0);
  assert.equal(res[1].points[1].value, -10);
});

test('summarizeIndustryBreadth excludes uncached quotes from avgChangePct and attributes source', () => {
  const out = summarizeIndustryBreadth([
    { industry: '白酒', latestPrice: 1500, changePct: 2.0 },
    { industry: '白酒', latestPrice: null, changePct: null },
    { industry: '银行', latestPrice: 40, changePct: -1.0 },
    { industry: '待分类', latestPrice: 10, changePct: 1.0 },
  ]);
  assert.equal(out.length, 2);
  const baijiu = out.find((x) => x.industry === '白酒');
  assert.ok(baijiu);
  assert.equal(baijiu.totalInstruments, 2);
  assert.equal(baijiu.cachedWithQuote, 1);
  assert.equal(baijiu.avgChangePct, 2);
  assert.equal(baijiu.industrySource, 'Tushare 行业分类');
});

test('buildTerminalResearchPrompt captures symbol, timeframe, adjustment, price, and valuation', () => {
  const prompt = buildTerminalResearchPrompt({
    symbol: '002415.SZ',
    name: '海康威视',
    timeframe: 'day',
    adjustment: 'QFQ',
    dataTimestamp: '2026-12-11 16:14:24',
    lastPrice: 34.78,
    changePct: -2.0,
    peTtm: 17.92,
    pb: 3.78,
    turnoverRatePct: 1.11,
  });
  assert.ok(prompt.includes('002415.SZ（海康威视）'));
  assert.ok(prompt.includes('日线 / 前复权'));
  assert.ok(prompt.includes('PE(TTM) 17.92'));
  assert.ok(prompt.includes('行情时点 2026-12-11 16:14:24'));
});
