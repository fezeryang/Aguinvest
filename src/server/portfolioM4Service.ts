import { normalizeAShareSymbolInput, parseAShareSymbol } from '../core/ashareRules.ts';
import { getAShareSessionState } from '../core/calendar.ts';
import { computePortfolioState } from '../core/ledger.ts';
import {
  analyzePortfolioDriftAndAlerts,
  buildRebalanceTradePlan,
} from '../core/rebalanceEngine.ts';
import { syncSnapshotWithFailover } from './marketService.ts';
import type {
  ComputedPortfolioState,
  PortfolioAlertRecord,
  PortfolioPolicy,
  PortfolioRecord,
  TargetWeightEntry,
  TradePlanRecord,
} from '../domain/types.ts';
import type { InvestmentStore } from './storage.ts';

export interface PortfolioGovernanceSnapshot {
  portfolio: PortfolioRecord;
  policy: PortfolioPolicy;
  computed: ComputedPortfolioState;
  drift: ReturnType<typeof analyzePortfolioDriftAndAlerts>;
  alerts: PortfolioAlertRecord[];
  tradePlans: TradePlanRecord[];
  quoteSyncReport: Array<{
    symbol: string;
    ok: boolean;
    source: string;
    priceCny: number | null;
  }>;
}

function collectRelevantSymbols(
  store: InvestmentStore,
  portfolioId: string,
  policy: PortfolioPolicy,
): string[] {
  const entries = store.getLedgerEntries(portfolioId);
  const syms = new Set<string>();
  for (const e of entries) {
    if (e.symbol) syms.add(e.symbol);
  }
  for (const tw of policy.targetWeights) {
    if (tw.symbol) syms.add(tw.symbol);
  }
  return Array.from(syms).sort();
}

export async function getPortfolioGovernanceSnapshot(
  store: InvestmentStore,
  portfolioId: string,
  options?: { syncQuotes?: boolean; asOfDate?: string },
): Promise<PortfolioGovernanceSnapshot> {
  const portfolio = store.listPortfolios().find((p) => p.id === portfolioId);
  if (!portfolio) {
    throw new Error(`未找到组合账簿: ${portfolioId}`);
  }

  const policy = store.getPortfolioPolicy(portfolioId);
  const asOfDate =
    options?.asOfDate && /^\d{4}-\d{2}-\d{2}$/.test(options.asOfDate)
      ? options.asOfDate
      : getAShareSessionState().shanghaiDate;

  const quoteSyncReport: PortfolioGovernanceSnapshot['quoteSyncReport'] = [];
  if (options?.syncQuotes) {
    const symbols = collectRelevantSymbols(store, portfolioId, policy);
    const results = await Promise.all(
      symbols.map(async (sym) => {
        const res = await syncSnapshotWithFailover(store, sym);
        return {
          symbol: sym,
          ok: Boolean(res.snapshot && res.snapshot.lastPrice !== null),
          source: res.snapshot?.source ?? 'UNAVAILABLE',
          priceCny: res.snapshot?.lastPrice ?? null,
        };
      }),
    );
    quoteSyncReport.push(...results);
  }

  const entries = store.getLedgerEntries(portfolioId);
  const latestPrices = store.getLatestPricesMap();
  const computed = computePortfolioState(entries, latestPrices, asOfDate);
  const drift = analyzePortfolioDriftAndAlerts({
    portfolioId,
    state: computed,
    policy,
    latestPrices,
  });

  if (drift.alerts.length > 0) {
    store.upsertPortfolioAlerts(drift.alerts);
  }

  return {
    portfolio,
    policy,
    computed,
    drift,
    alerts: store.listPortfolioAlerts(portfolioId, 40),
    tradePlans: store.listTradePlans(portfolioId, 20),
    quoteSyncReport,
  };
}

export async function updatePortfolioPolicyAndMonitor(
  store: InvestmentStore,
  portfolioId: string,
  input: {
    maxSinglePositionWeightPct?: number;
    minCashBufferPct?: number;
    maxPortfolioDrawdownPct?: number;
    driftThresholdPct?: number;
    minTradeAmountCny?: number;
    slippageBps?: number;
    targetWeights?: Array<{ symbol: string; targetWeightPct: number; rationale?: string }>;
    syncQuotes?: boolean;
  },
): Promise<PortfolioGovernanceSnapshot> {
  const portfolio = store.listPortfolios().find((p) => p.id === portfolioId);
  if (!portfolio) {
    throw new Error(`未找到组合账簿: ${portfolioId}`);
  }

  const existing = store.getPortfolioPolicy(portfolioId);
  const maxSingle = Number(
    input.maxSinglePositionWeightPct ?? existing.maxSinglePositionWeightPct,
  );
  const minCash = Number(input.minCashBufferPct ?? existing.minCashBufferPct);
  const maxDrawdown = Number(input.maxPortfolioDrawdownPct ?? existing.maxPortfolioDrawdownPct);
  const driftThreshold = Number(input.driftThresholdPct ?? existing.driftThresholdPct);
  const minTradeAmt = Number(input.minTradeAmountCny ?? existing.minTradeAmountCny);
  const slippageBps = Number(input.slippageBps ?? existing.slippageBps);

  if (!Number.isFinite(maxSingle) || maxSingle < 1 || maxSingle > 100) {
    throw new Error('单票持仓上限须介于 1% 到 100% 之间');
  }
  if (!Number.isFinite(minCash) || minCash < 0 || minCash > 95) {
    throw new Error('最低现金缓冲比例须介于 0% 到 95% 之间');
  }
  if (!Number.isFinite(maxDrawdown) || maxDrawdown < 1 || maxDrawdown > 90) {
    throw new Error('组合回撤预警阈值须介于 1% 到 90% 之间');
  }
  if (!Number.isFinite(driftThreshold) || driftThreshold < 0.5 || driftThreshold > 50) {
    throw new Error('权重偏离触发阈值须介于 0.5% 到 50% 之间');
  }
  if (!Number.isFinite(minTradeAmt) || minTradeAmt < 0 || minTradeAmt > 500000) {
    throw new Error('最小调仓交易门槛须介于 0 到 500,000 CNY 之间');
  }
  if (!Number.isFinite(slippageBps) || slippageBps < 0 || slippageBps > 200) {
    throw new Error('预估滑点成本 bps 须介于 0 到 200 bps 之间');
  }

  const dedupTargets = new Map<string, TargetWeightEntry>();
  const rawTargets = input.targetWeights ?? existing.targetWeights;
  for (const item of rawTargets) {
    const parsed = parseAShareSymbol(normalizeAShareSymbolInput(item.symbol));
    const weight = Number(item.targetWeightPct);
    if (!Number.isFinite(weight) || weight < 0 || weight > 100) {
      throw new Error(`${parsed.symbol} 目标权重须介于 0% 到 100% 之间`);
    }
    store.upsertInstrument(parsed.symbol);
    dedupTargets.set(parsed.symbol, {
      symbol: parsed.symbol,
      targetWeightPct: Number(weight.toFixed(2)),
      rationale: (item.rationale ?? '').trim() || '目标资产配置',
    });
  }

  const targetWeights = Array.from(dedupTargets.values());
  const sumWeights = targetWeights.reduce((acc, t) => acc + t.targetWeightPct, 0);
  if (sumWeights > 100 - minCash + 1e-6) {
    throw new Error(
      `目标持仓权重之和 (${sumWeights.toFixed(1)}%) + 最低现金缓冲 (${minCash.toFixed(1)}%) 超过 100%`,
    );
  }

  store.savePortfolioPolicy({
    portfolioId,
    maxSinglePositionWeightPct: Number(maxSingle.toFixed(2)),
    minCashBufferPct: Number(minCash.toFixed(2)),
    maxPortfolioDrawdownPct: Number(maxDrawdown.toFixed(2)),
    driftThresholdPct: Number(driftThreshold.toFixed(2)),
    minTradeAmountCny: Math.round(minTradeAmt),
    slippageBps: Number(slippageBps.toFixed(1)),
    targetWeights,
    updatedAt: new Date().toISOString(),
  });

  return getPortfolioGovernanceSnapshot(store, portfolioId, {
    syncQuotes: Boolean(input.syncQuotes),
  });
}

export async function generateAndSaveTradePlan(
  store: InvestmentStore,
  portfolioId: string,
  options?: { syncQuotes?: boolean; asOfDate?: string },
): Promise<{ plan: TradePlanRecord; snapshot: PortfolioGovernanceSnapshot }> {
  const preSnapshot = await getPortfolioGovernanceSnapshot(store, portfolioId, options);
  const latestPrices = store.getLatestPricesMap();
  const plan = buildRebalanceTradePlan({
    portfolioId,
    state: preSnapshot.computed,
    policy: preSnapshot.policy,
    latestPrices,
  });

  store.saveTradePlan(plan);
  const postSnapshot = await getPortfolioGovernanceSnapshot(store, portfolioId, {
    syncQuotes: false,
    asOfDate: preSnapshot.computed.asOfDate,
  });

  return {
    plan,
    snapshot: postSnapshot,
  };
}
