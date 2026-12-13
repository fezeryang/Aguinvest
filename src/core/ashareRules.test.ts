import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePriceLimits,
  evaluatePreTradeRisk,
  filterPitRecords,
  parseAShareSymbol,
  toEastmoneySecId,
  toPrefixedSymbol,
} from './ashareRules.ts';
import type { OrderIntent } from '../domain/types.ts';

test('parseAShareSymbol classifies SH/SZ/ChiNext/STAR/BSE boards accurately', () => {
  assert.deepEqual(parseAShareSymbol('600519.sh'), {
    symbol: '600519.SH',
    code: '600519',
    exchange: 'SH',
    board: 'SH_MAIN',
  });
  assert.equal(parseAShareSymbol('300750.SZ').board, 'CHINEXT');
  assert.equal(parseAShareSymbol('688981.SH').board, 'STAR');
  assert.equal(parseAShareSymbol('830799.BJ').board, 'BSE');
  assert.equal(toPrefixedSymbol('600519.SH'), 'sh600519');
  assert.equal(toEastmoneySecId('600519.SH'), '1.600519');
  assert.equal(toEastmoneySecId('000001.SZ'), '0.000001');
  assert.throws(() => parseAShareSymbol('AAPL'));
});

test('calculatePriceLimits enforces 10%, 20%, 30%, and 5% ST limits rounded to 0.01 CNY', () => {
  const main = calculatePriceLimits(10.0, 'SH_MAIN', 'NORMAL');
  assert.equal(main.upperLimitPrice, 11.0);
  assert.equal(main.lowerLimitPrice, 9.0);

  const st = calculatePriceLimits(10.0, 'SH_MAIN', 'ST');
  assert.equal(st.upperLimitPrice, 10.5);
  assert.equal(st.lowerLimitPrice, 9.5);

  const star = calculatePriceLimits(50.12, 'STAR', 'NORMAL');
  assert.equal(star.upperLimitPrice, 60.14);
  assert.equal(star.lowerLimitPrice, 40.1);

  const bse = calculatePriceLimits(10.0, 'BSE', 'NORMAL');
  assert.equal(bse.upperLimitPrice, 13.0);
  assert.equal(bse.lowerLimitPrice, 7.0);
});

test('filterPitRecords prevents future-data leakage strictly', () => {
  const records = [
    { id: 'q3-report', disclosedTimeIso: '2026-10-28T16:00:00+08:00', availableTimeIso: '2026-10-28T16:00:00+08:00' },
    { id: 'annual-report', disclosedTimeIso: '2027-04-20T18:00:00+08:00', availableTimeIso: '2027-04-20T18:00:00+08:00' },
  ];
  const visible = filterPitRecords(records, '2026-12-07T09:30:00+08:00');
  assert.equal(visible.length, 1);
  assert.equal(visible[0].id, 'q3-report');
});

function createValidShadowIntent(): OrderIntent {
  return {
    clientOrderId: 'ord-test-001',
    symbol: '000001.SZ',
    board: 'SZ_MAIN',
    stStatus: 'NORMAL',
    listingStatus: 'LISTED',
    side: 'BUY',
    limitPrice: 11.5,
    quantity: 1000,
    prevClose: 11.2,
    availableCashCny: 50000,
    sellableShares: 0,
    totalPortfolioEquityCny: 200000,
    existingPositionValueCny: 10000,
    maxSinglePositionWeight: 0.25,
    quoteReceivedAtIso: '2026-12-07T06:59:55.000Z',
    nowIso: '2026-12-07T07:00:00.000Z',
    maxQuoteAgeSeconds: 15,
    operationMode: 'SHADOW_SIM',
    allowSimulatedExecution: true,
  };
}

test('evaluatePreTradeRisk approves compliant shadow buy and blocks M0/T+1/limit/lot/concentration breaches', () => {
  const ok = evaluatePreTradeRisk(createValidShadowIntent());
  assert.equal(ok.approved, true);
  assert.equal(ok.reasons.length, 0);

  // Blocked in M0 read-only mode
  const m0Blocked = evaluatePreTradeRisk({
    ...createValidShadowIntent(),
    operationMode: 'M0_FEASIBILITY',
  });
  assert.equal(m0Blocked.approved, false);
  assert.ok(m0Blocked.reasons.some((r) => r.includes('只读/研究模式')));

  // Blocked by T+1 sellable shares
  const t1Blocked = evaluatePreTradeRisk({
    ...createValidShadowIntent(),
    side: 'SELL',
    quantity: 500,
    sellableShares: 200,
  });
  assert.equal(t1Blocked.approved, false);
  assert.ok(t1Blocked.reasons.some((r) => r.includes('T+1 可卖数量')));

  // Blocked by odd lot buy
  const lotBlocked = evaluatePreTradeRisk({
    ...createValidShadowIntent(),
    quantity: 150,
  });
  assert.equal(lotBlocked.approved, false);
  assert.ok(lotBlocked.reasons.some((r) => r.includes('100 股整数倍')));

  // Blocked by upper price limit
  const limitBlocked = evaluatePreTradeRisk({
    ...createValidShadowIntent(),
    limitPrice: 12.9,
  });
  assert.equal(limitBlocked.approved, false);
  assert.ok(limitBlocked.reasons.some((r) => r.includes('涨停价')));

  // Blocked by stale quote
  const staleBlocked = evaluatePreTradeRisk({
    ...createValidShadowIntent(),
    quoteReceivedAtIso: '2026-12-07T06:58:00.000Z',
  });
  assert.equal(staleBlocked.approved, false);
  assert.ok(staleBlocked.reasons.some((r) => r.includes('陈旧')));

  // Blocked by concentration breach (>25% of 200,000 = 50,000; existing 10,000 + 4,000*11.5 = 56,000)
  const concBlocked = evaluatePreTradeRisk({
    ...createValidShadowIntent(),
    quantity: 4000,
    availableCashCny: 100000,
  });
  assert.equal(concBlocked.approved, false);
  assert.ok(concBlocked.reasons.some((r) => r.includes('单票集中度')));
});
