import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransitionShadowOrder,
  computeSimulatedFillPrice,
  computeSlippageAttribution,
  computeWeightedAvgFillPrice,
  isTerminalShadowOrderStatus,
  summarizeExecutionAttribution,
} from './shadowExecution.ts';
import type { ShadowOrderRecord } from '../domain/types.ts';

test('shadow order state machine enforces legal transitions and terminal states', () => {
  assert.equal(canTransitionShadowOrder('PENDING_RISK', 'SUBMITTED'), true);
  assert.equal(canTransitionShadowOrder('PENDING_RISK', 'RISK_REJECTED'), true);
  assert.equal(canTransitionShadowOrder('SUBMITTED', 'UNKNOWN_PENDING'), true);
  assert.equal(canTransitionShadowOrder('UNKNOWN_PENDING', 'FILLED'), true);
  assert.equal(canTransitionShadowOrder('UNKNOWN_PENDING', 'CANCELED'), true);
  assert.equal(canTransitionShadowOrder('PARTIAL_FILLED', 'CANCELED'), true);

  // Terminal states cannot reopen
  assert.equal(isTerminalShadowOrderStatus('FILLED'), true);
  assert.equal(isTerminalShadowOrderStatus('CANCELED'), true);
  assert.equal(isTerminalShadowOrderStatus('RISK_REJECTED'), true);
  assert.equal(canTransitionShadowOrder('FILLED', 'CANCELED'), false);
  assert.equal(canTransitionShadowOrder('RISK_REJECTED', 'SUBMITTED'), false);
});

test('slippage attribution computes adverse bps and weighted average fill prices cleanly', () => {
  const buyFill = computeSimulatedFillPrice('BUY', 1500, 10); // +10 bps = 1501.50
  assert.equal(buyFill, 1501.5);

  const sellFill = computeSimulatedFillPrice('SELL', 40, 10); // -10 bps = 39.96
  assert.equal(sellFill, 39.96);

  const avg = computeWeightedAvgFillPrice(100, 1500, 100, 1503);
  assert.equal(avg, 1501.5);

  const attr = computeSlippageAttribution({
    side: 'BUY',
    limitPriceCny: 1500,
    avgFillPriceCny: 1501.5,
    filledShares: 200,
  });
  assert.equal(attr.slippageBps, 10);
  assert.equal(attr.slippageCostCny, 300);

  const mockOrder: ShadowOrderRecord = {
    orderId: 'so-1',
    clientOrderId: 'cid-1',
    portfolioId: 'p-shadow-research',
    planId: null,
    symbol: '600519.SH',
    secName: '贵州茅台',
    side: 'BUY',
    status: 'FILLED',
    executionChannel: 'SHADOW_SIM_ONLY',
    limitPriceCny: 1500,
    orderedShares: 200,
    filledShares: 200,
    avgFillPriceCny: 1501.5,
    feeCny: 75.08,
    taxCny: 3.0,
    slippageBps: 10,
    slippageCostCny: 300,
    rejectReason: null,
    ledgerEntryIds: [1],
    stateHistory: [],
    createdAt: '2026-12-10T01:00:00Z',
    updatedAt: '2026-12-10T01:00:00Z',
  };
  const summary = summarizeExecutionAttribution([mockOrder]);
  assert.equal(summary.filledOrPartialOrders, 1);
  assert.equal(summary.totalExecutedGrossCny, 300300);
  assert.equal(summary.totalSlippageCostCny, 300);
  assert.equal(summary.weightedAvgSlippageBps, 10);
});
