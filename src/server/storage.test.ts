import test from 'node:test';
import assert from 'node:assert/strict';
import { InvestmentStore } from './storage.ts';

test('InvestmentStore performs idempotent bar upserts, watchlist management, and ledger persistence', () => {
  const store = new InvestmentStore(':memory:');
  try {
    const list = store.listInstruments();
    assert.ok(list.length >= 16);

    store.setWatchlist('000858.SZ', true);
    const updated = store.listInstruments('000858.SZ');
    assert.equal(updated[0].inWatchlist, true);

    // Idempotent K-line upsert: saving twice with same date must not duplicate rows
    const bar = {
      date: '2026-12-07',
      open: 1518,
      close: 1532.88,
      high: 1532.88,
      low: 1507.5,
      volumeLots: 43230,
      adjustment: 'QFQ' as const,
      origin: 'REAL_PUBLIC_PROBE' as const,
      source: '腾讯前复权 K 线',
    };
    store.saveDailyBars('600519.SH', 'day', [bar]);
    store.saveDailyBars('600519.SH', 'day', [{ ...bar, close: 1533.0 }]);

    const bars = store.getDailyBars('600519.SH', 'day', 'QFQ');
    assert.equal(bars.length, 1);
    assert.equal(bars[0].close, 1533.0);

    // Snapshot ticks & latency percentiles
    store.saveSnapshotTick({
      symbol: '600519.SH',
      name: '贵州茅台',
      source: '腾讯行情快照',
      origin: 'REAL_PUBLIC_PROBE',
      lastPrice: 1532.88,
      prevClose: 1513,
      openPrice: 1518,
      highPrice: 1532.88,
      lowPrice: 1507.5,
      changePct: 1.31,
      volumeLots: 43230,
      turnoverCny: 6585980000,
      eventTime: '2026-12-07 15:00:00 Asia/Shanghai',
      receivedTime: '2026-12-07T07:05:00Z',
      latencyMs: 120,
    });
    const ticks = store.getReplayTicks('600519.SH');
    assert.equal(ticks.length, 1);
    assert.equal(store.getLatencyStats('600519.SH').p50Ms, 120);

    // Ledger append & read
    const entry = store.appendLedgerEntry({
      portfolioId: 'p-readonly-main',
      entryType: 'DEPOSIT',
      symbol: null,
      tradeDate: '2026-12-07',
      quantity: 0,
      priceCny: 0,
      feeCny: 0,
      taxCny: 0,
      cashDeltaCny: 100000,
      note: '测试入金',
    });
    assert.ok(entry.id > 0);
    assert.equal(store.getLedgerEntries('p-readonly-main').length, 1);

    // M3 PIT Financial Statements & Opportunity Theses
    store.saveFinancialStatements([
      {
        symbol: '600519.SH',
        secName: '贵州茅台',
        reportDate: '2025-12-31',
        reportName: '2025年报',
        disclosedDate: '2026-04-02',
        revisedDate: null,
        origin: 'REAL_PUBLIC_PROBE',
        source: '东方财富 F10 / 数据中心三表',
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
        operatingCashFlowCny: 910e8,
        capexCny: 40e8,
        freeCashFlowCny: 870e8,
        investingCashFlowCny: -50e8,
        financingCashFlowCny: -650e8,
        epsCny: 68.46,
        bpsCny: 191.05,
        roePct: 35.8,
        assetTurnover: 0.6,
        equityMultiplier: 1.21,
        estimatedShares: 12.56e8,
      },
    ]);
    assert.equal(store.getFinancialStatements('600519.SH', '2026-03-31').length, 0);
    assert.equal(store.getFinancialStatements('600519.SH', '2026-04-02').length, 1);

    store.saveOpportunityThesis({
      thesisId: 'th-test-001',
      symbol: '600519.SH',
      secName: '贵州茅台',
      status: 'CANDIDATE',
      headline: '现金流与高 ROE 护城河估值验证',
      valuationSummary: 'DCF 内在价值高于现价',
      factorSummary: 'QUALITY_ROE Q5 领先',
      counterThesisRisk: '需防范批价下行与渠道去库存风险',
      intrinsicValuePerShareCny: 1850,
      currentPriceCny: 1532.88,
      upsidePct: 20.69,
      linkedEventIds: [],
      createdAt: '2026-12-07T08:00:00Z',
      updatedAt: '2026-12-07T08:00:00Z',
    });
    const updatedThesis = store.updateOpportunityThesisStatus(
      'th-test-001',
      'VERIFIED',
      '补充关注高端消费税改风险',
    );
    assert.equal(updatedThesis?.status, 'VERIFIED');
    assert.equal(store.listOpportunityTheses('600519.SH').length, 1);

    // M4 Policy, Deduplicated Alerts & TradePlan storage
    const defaultPolicy = store.getPortfolioPolicy('p-readonly-main');
    assert.equal(defaultPolicy.maxSinglePositionWeightPct, 25);
    const savedPolicy = store.savePortfolioPolicy({
      ...defaultPolicy,
      maxSinglePositionWeightPct: 22,
      targetWeights: [{ symbol: '600519.SH', targetWeightPct: 20, rationale: '核心配置' }],
    });
    assert.equal(savedPolicy.maxSinglePositionWeightPct, 22);
    assert.equal(store.getPortfolioPolicy('p-readonly-main').targetWeights.length, 1);

    store.upsertPortfolioAlerts([
      {
        alertId: 'al-test-1',
        dedupKey: 'p-readonly-main:CONCENTRATION_BREACH:600519.SH:2026-12-07',
        portfolioId: 'p-readonly-main',
        alertType: 'CONCENTRATION_BREACH',
        symbol: '600519.SH',
        severity: 'CRITICAL',
        message: '初次触发告警',
        tradeDate: '2026-12-07',
        acknowledged: false,
        createdAt: '2026-12-07T09:00:00Z',
      },
    ]);
    // Upserting same dedupKey with new message must update without duplicating rows
    store.upsertPortfolioAlerts([
      {
        alertId: 'al-test-1-dup',
        dedupKey: 'p-readonly-main:CONCENTRATION_BREACH:600519.SH:2026-12-07',
        portfolioId: 'p-readonly-main',
        alertType: 'CONCENTRATION_BREACH',
        symbol: '600519.SH',
        severity: 'CRITICAL',
        message: '二次刷新告警内容',
        tradeDate: '2026-12-07',
        acknowledged: false,
        createdAt: '2026-12-07T09:05:00Z',
      },
    ]);
    const alerts = store.listPortfolioAlerts('p-readonly-main');
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].message, '二次刷新告警内容');
    assert.equal(store.acknowledgePortfolioAlert('p-readonly-main', alerts[0].alertId), true);
    assert.equal(store.listPortfolioAlerts('p-readonly-main')[0].acknowledged, true);

    store.saveTradePlan({
      planId: 'tp-test-01',
      portfolioId: 'p-readonly-main',
      asOfDate: '2026-12-07',
      reconciliationPassed: true,
      reconciliationDiffCny: 0,
      riskStatus: 'RISK_APPROVED',
      riskReasons: [],
      executionChannelStatus: 'DISABLED_PLAN_ONLY',
      worthTrading: true,
      worthTradingReason: '降低偏离',
      holdBaseline: {
        label: 'HOLD',
        tradeCount: 0,
        turnoverPct: 0,
        totalFeeAndTaxCny: 0,
        totalSlippageCny: 0,
        projectedCashCny: 700000,
        projectedCashPct: 70,
        maxAbsDriftPct: 10,
        maxSingleWeightPct: 30,
      },
      proposedPlan: {
        label: 'REBALANCE',
        tradeCount: 1,
        turnoverPct: 15,
        totalFeeAndTaxCny: 112.5,
        totalSlippageCny: 150,
        projectedCashCny: 849737.5,
        projectedCashPct: 84.97,
        maxAbsDriftPct: 5,
        maxSingleWeightPct: 15,
      },
      legs: [],
      createdAt: '2026-12-07T09:10:00Z',
    });
    assert.equal(store.listTradePlans('p-readonly-main').length, 1);

    // M5 Kill Switch, ShadowOrder & ChaosDrillRun persistence
    assert.equal(store.getKillSwitchState().active, false);
    const ks = store.setKillSwitchState({
      active: true,
      reason: '混沌测试熔断',
      updatedBy: 'TEST_RUNNER',
    });
    assert.equal(ks.active, true);
    assert.equal(store.getKillSwitchState().reason, '混沌测试熔断');

    store.saveShadowOrder({
      orderId: 'so-test-1',
      clientOrderId: 'cid-unique-1',
      portfolioId: 'p-readonly-main',
      planId: 'tp-test-01',
      symbol: '600519.SH',
      secName: '贵州茅台',
      side: 'BUY',
      status: 'SUBMITTED',
      executionChannel: 'SHADOW_SIM_ONLY',
      limitPriceCny: 1500,
      orderedShares: 100,
      filledShares: 0,
      avgFillPriceCny: null,
      feeCny: 0,
      taxCny: 0,
      slippageBps: null,
      slippageCostCny: 0,
      rejectReason: null,
      ledgerEntryIds: [],
      stateHistory: [
        {
          timestamp: '2026-12-10T08:00:00Z',
          fromStatus: null,
          toStatus: 'SUBMITTED',
          filledDeltaShares: 0,
          fillPriceCny: null,
          note: '风控通过已挂单',
        },
      ],
      createdAt: '2026-12-10T08:00:00Z',
      updatedAt: '2026-12-10T08:00:00Z',
    });
    assert.equal(store.getShadowOrderByClientOrderId('cid-unique-1')?.orderId, 'so-test-1');
    assert.equal(store.listShadowOrders('p-readonly-main').length, 1);

    store.saveChaosDrillRun({
      drillId: 'drill-test-1',
      executedAt: '2026-12-10T08:05:00Z',
      passedCount: 7,
      totalCount: 7,
      allPassed: true,
      cases: [],
    });
    assert.equal(store.listChaosDrillRuns().length, 1);

    // M7 Champion/Challenger model experiment registry
    store.saveModelExperiment({
      experimentId: 'exp-1',
      modelName: 'HRP_3Y_BASELINE',
      modelType: 'OPTIMIZER',
      role: 'CHAMPION',
      parametersSummary: 'HRP / 10% Cash / 35% Cap',
      annualReturnPct: 12.4,
      sharpeRatio: 1.15,
      maxDrawdownPct: 8.2,
      cvar95DailyPct: 2.1,
      pitVerified: true,
      notes: '初始冠军模型',
      createdAt: '2026-12-10T08:00:00Z',
      updatedAt: '2026-12-10T08:00:00Z',
    });
    store.saveModelExperiment({
      experimentId: 'exp-2',
      modelName: 'MINVAR_25_CAP',
      modelType: 'OPTIMIZER',
      role: 'CHALLENGER',
      parametersSummary: 'MinVar / 10% Cash / 25% Cap',
      annualReturnPct: 11.8,
      sharpeRatio: 1.32,
      maxDrawdownPct: 6.4,
      cvar95DailyPct: 1.75,
      pitVerified: true,
      notes: '挑战者',
      createdAt: '2026-12-10T08:05:00Z',
      updatedAt: '2026-12-10T08:05:00Z',
    });
    // Promote exp-2 to CHAMPION -> exp-1 automatically becomes CHALLENGER
    const promoted = store.updateModelExperimentRole('exp-2', 'CHAMPION', '夏普与回撤优于原基线');
    assert.equal(promoted?.role, 'CHAMPION');
    assert.equal(store.getModelExperimentById('exp-1')?.role, 'CHALLENGER');
    assert.equal(store.listModelExperiments().length, 2);
  } finally {
    store.close();
  }
});
