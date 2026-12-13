import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeAShareSymbolInput, parseAShareSymbol } from '../core/ashareRules.ts';
import { getAShareSessionState } from '../core/calendar.ts';
import {
  runLocalLatencyBenchmark,
  runMultiModelPortfolioOptimization,
  scanMarketAnomalies,
  summarizeCachedMarketBreadth,
} from '../core/advancedPortfolio.ts';
import { computePortfolioAttribution } from '../core/portfolioAttribution.ts';
import type {
  CachedMarketBreadthSummary,
  LatencyBenchmarkReport,
  MarketAnomalyItem,
  ModelExperimentRecord,
  ModelExperimentRole,
  PortfolioAttributionReport,
  PortfolioOptimizationReport,
  PortfolioOptimizerMethod,
} from '../domain/types.ts';
import { syncKlineBars, syncSnapshotWithFailover } from './marketService.ts';
import { updatePortfolioPolicyAndMonitor, type PortfolioGovernanceSnapshot } from './portfolioM4Service.ts';
import { DEFAULT_QUANT_UNIVERSE } from './quantValuationService.ts';
import type { InvestmentStore } from './storage.ts';

export async function scanWatchlistAnomaliesAndBenchmark(
  store: InvestmentStore,
  options?: {
    symbols?: readonly string[];
    syncSnapshots?: boolean;
    syncBars?: boolean;
    iterations?: number;
  },
): Promise<{
  scannedAt: string;
  symbols: string[];
  anomalies: MarketAnomalyItem[];
  benchmark: LatencyBenchmarkReport;
  syncSummary: {
    requestedSync: boolean;
    syncedQuotes: number;
    syncedBars: number;
  };
}> {
  const instruments = store.listInstruments();
  const baseSymbols =
    options?.symbols && options.symbols.length > 0
      ? options.symbols.map((s) => parseAShareSymbol(normalizeAShareSymbolInput(s)).symbol)
      : Array.from(
          new Set([
            ...instruments.filter((i) => i.inWatchlist).map((i) => i.symbol),
            ...DEFAULT_QUANT_UNIVERSE,
            ...instruments.map((i) => i.symbol),
          ]),
        );

  const symbols = Array.from(new Set(baseSymbols)).slice(0, 18);
  let syncedQuotes = 0;
  let syncedBars = 0;

  if (options?.syncSnapshots || options?.syncBars) {
    await Promise.all(
      symbols.map(async (sym) => {
        if (options.syncSnapshots) {
          const snapRes = await syncSnapshotWithFailover(store, sym);
          if (snapRes.snapshot && snapRes.snapshot.lastPrice !== null) {
            syncedQuotes += 1;
          }
        }
        if (options.syncBars) {
          const existingBars = store.getDailyBars(sym, 'day', 'QFQ');
          if (existingBars.length < 25) {
            const bars = await syncKlineBars(store, sym, 'day', 'QFQ');
            if (bars.length > 0) syncedBars += 1;
          }
        }
      }),
    );
  }

  const latestInstruments = store.listInstruments();
  const namesMap: Record<string, string> = {};
  const updatedAtMap: Record<string, string | null> = {};
  for (const inst of latestInstruments) {
    namesMap[inst.symbol] = inst.name;
    updatedAtMap[inst.symbol] = inst.latestUpdatedAt;
  }

  const barsBySymbol = store.getDailyBarsMap(symbols, 'day', 'QFQ');
  const latestQuotes = store.getLatestPricesMap();

  const anomalies = scanMarketAnomalies({
    barsBySymbol,
    latestQuotes,
    namesMap,
    updatedAtMap,
    symbols,
  });

  const benchmark = runLocalLatencyBenchmark({
    barsBySymbol,
    latestQuotes,
    namesMap,
    updatedAtMap,
    symbols,
    iterations: options?.iterations ?? 40,
  });

  return {
    scannedAt: new Date().toISOString(),
    symbols,
    anomalies,
    benchmark,
    syncSummary: {
      requestedSync: Boolean(options?.syncSnapshots || options?.syncBars),
      syncedQuotes,
      syncedBars,
    },
  };
}

export async function optimizeMultiModelPortfolio(
  store: InvestmentStore,
  options: {
    symbols?: readonly string[];
    cashBufferPct?: number;
    maxSingleWeightPct?: number;
    syncBars?: boolean;
  },
): Promise<PortfolioOptimizationReport> {
  const rawList =
    options.symbols && options.symbols.length > 0
      ? options.symbols
      : DEFAULT_QUANT_UNIVERSE.slice(0, 5);

  const symbols = Array.from(new Set(rawList.map((s) => parseAShareSymbol(normalizeAShareSymbolInput(s)).symbol))).slice(0, 12);
  if (symbols.length < 2) {
    throw new Error('多模型组合优化至少需要 2 只 A 股标的');
  }

  await Promise.all(
    symbols.map(async (sym) => {
      const existing = store.getDailyBars(sym, 'day', 'QFQ');
      if (options.syncBars || existing.length < 25) {
        try {
          await syncKlineBars(store, sym, 'day', 'QFQ');
        } catch {
          // Leave existing cached bars untouched if upstream fails
        }
      }
    }),
  );

  const barsBySymbol = store.getDailyBarsMap(symbols, 'day', 'QFQ');
  const namesMap: Record<string, string> = {};
  for (const inst of store.listInstruments()) {
    namesMap[inst.symbol] = inst.name;
  }

  return runMultiModelPortfolioOptimization({
    barsBySymbol,
    namesMap,
    symbols,
    cashBufferPct: options.cashBufferPct,
    maxSingleWeightPct: options.maxSingleWeightPct,
  });
}

export async function applyOptimizerWeightsToPolicy(
  store: InvestmentStore,
  portfolioId: string,
  input: {
    method: PortfolioOptimizerMethod;
    weights: Array<{ symbol: string; targetWeightPct: number }>;
    cashBufferPct: number;
    maxSingleWeightPct: number;
  },
): Promise<PortfolioGovernanceSnapshot> {
  if (!Array.isArray(input.weights) || input.weights.length === 0) {
    throw new Error('缺少可导入的目标权重序列');
  }
  const minCash = Math.max(0, Math.min(80, Number(input.cashBufferPct)));
  const maxAllowedEquity = Math.max(0, Number((100 - minCash).toFixed(2)));

  const normalized = input.weights
    .map((w) => ({
      symbol: parseAShareSymbol(normalizeAShareSymbolInput(w.symbol)).symbol,
      targetWeightPct: Math.max(0, Number(Number(w.targetWeightPct).toFixed(2))),
      rationale: `${input.method} 多模型资产配置权重导入`,
    }))
    .filter((w) => w.targetWeightPct > 0);

  if (normalized.length === 0) {
    throw new Error('所有标的目标权重均为 0%，无法导入组合政策');
  }

  let totalSum = Number(normalized.reduce((acc, item) => acc + item.targetWeightPct, 0).toFixed(2));
  if (totalSum > maxAllowedEquity) {
    // Scale down proportionally so rounding never breaches cash buffer invariant
    const factor = maxAllowedEquity / totalSum;
    for (const item of normalized) {
      item.targetWeightPct = Number((item.targetWeightPct * factor).toFixed(2));
    }
    totalSum = Number(normalized.reduce((acc, item) => acc + item.targetWeightPct, 0).toFixed(2));
    if (totalSum > maxAllowedEquity) {
      const largest = normalized.reduce((best, cur) =>
        cur.targetWeightPct > best.targetWeightPct ? cur : best,
      );
      largest.targetWeightPct = Math.max(
        0,
        Number((largest.targetWeightPct - (totalSum - maxAllowedEquity)).toFixed(2)),
      );
    }
  }

  return updatePortfolioPolicyAndMonitor(store, portfolioId, {
    minCashBufferPct: minCash,
    maxSinglePositionWeightPct: Math.max(
      Number(input.maxSingleWeightPct),
      ...normalized.map((w) => w.targetWeightPct),
    ),
    targetWeights: normalized,
    syncQuotes: false,
  });
}

const VALID_ROLES = new Set<ModelExperimentRole>(['CHAMPION', 'CHALLENGER', 'ARCHIVED']);

export function registerModelExperiment(
  store: InvestmentStore,
  input: {
    modelName: string;
    modelType: 'OPTIMIZER' | 'FACTOR';
    role?: ModelExperimentRole;
    parametersSummary: string;
    annualReturnPct: number;
    sharpeRatio: number;
    maxDrawdownPct: number;
    cvar95DailyPct?: number | null;
    pitVerified?: boolean;
    notes?: string;
  },
): ModelExperimentRecord {
  const modelName = input.modelName.trim();
  if (!modelName) {
    throw new Error('请填写模型实验名称 modelName');
  }
  if (input.modelType !== 'OPTIMIZER' && input.modelType !== 'FACTOR') {
    throw new Error('modelType 必须为 OPTIMIZER 或 FACTOR');
  }
  const role: ModelExperimentRole = input.role && VALID_ROLES.has(input.role) ? input.role : 'CHALLENGER';
  const now = new Date().toISOString();

  return store.saveModelExperiment({
    experimentId: `exp-${crypto.randomUUID().slice(0, 8)}`,
    modelName,
    modelType: input.modelType,
    role,
    parametersSummary: input.parametersSummary.trim() || '默认研究参数',
    annualReturnPct: Number(Number(input.annualReturnPct).toFixed(2)),
    sharpeRatio: Number(Number(input.sharpeRatio).toFixed(2)),
    maxDrawdownPct: Number(Number(input.maxDrawdownPct).toFixed(2)),
    cvar95DailyPct:
      typeof input.cvar95DailyPct === 'number' && Number.isFinite(input.cvar95DailyPct)
        ? Number(input.cvar95DailyPct.toFixed(2))
        : null,
    pitVerified: input.pitVerified ?? true,
    notes: (input.notes ?? '').trim() || '量化模型实验登记',
    createdAt: now,
    updatedAt: now,
  });
}

export function updateModelExperimentRole(
  store: InvestmentStore,
  experimentId: string,
  role: ModelExperimentRole,
  notes?: string,
): ModelExperimentRecord {
  if (!VALID_ROLES.has(role)) {
    throw new Error(`不支持的实验角色: ${role}`);
  }
  const updated = store.updateModelExperimentRole(experimentId, role, notes);
  if (!updated) {
    throw new Error(`未找到模型实验记录: ${experimentId}`);
  }
  return updated;
}

export function getM6SidecarReadinessStatus(store: InvestmentStore, rootDir: string) {
  const relPath = 'sidecar/windows_qmt_sidecar_readonly.py';
  const fullPath = path.join(rootDir, relPath);
  const exists = fs.existsSync(fullPath);
  const preview = exists ? fs.readFileSync(fullPath, 'utf8') : '';

  return {
    executionChannel: 'DISABLED_PLAN_ONLY' as const,
    liveBrokerUnlocked: false,
    sidecarContractMode: 'READ_ONLY_ONLY' as const,
    blockerReason:
      '实盘券商自动委托通道当前物理锁定：尚未接入本机 Windows MiniQMT/XtQuant 实例与券商只读授权配置。',
    sidecarTemplatePath: relPath,
    sidecarTemplateExists: exists,
    sidecarTemplateLines: exists ? preview.split('\n').length : 0,
    sidecarTemplatePreview: preview,
    killSwitch: store.getKillSwitchState(),
  };
}

export async function getPortfolioAttributionReport(
  store: InvestmentStore,
  portfolioId: string,
  options?: {
    benchmarkSymbol?: string;
    syncBars?: boolean;
  },
): Promise<PortfolioAttributionReport> {
  const portfolios = store.listPortfolios();
  if (!portfolios.some((p) => p.id === portfolioId)) {
    throw new Error(`未找到组合账簿: ${portfolioId}`);
  }

  const benchmarkSymbol = options?.benchmarkSymbol?.trim()
    ? parseAShareSymbol(normalizeAShareSymbolInput(options.benchmarkSymbol.trim())).symbol
    : '000001.SH';

  const entries = store.getLedgerEntries(portfolioId);
  const tradePlans = store.listTradePlans(portfolioId, 20);

  const symbolSet = new Set<string>();
  for (const e of entries) {
    if (e.symbol) symbolSet.add(e.symbol);
  }
  for (const plan of tradePlans) {
    for (const leg of plan.legs) {
      symbolSet.add(leg.symbol);
    }
  }
  const holdingSymbols = Array.from(symbolSet);

  if (options?.syncBars) {
    const toSync = Array.from(new Set([...holdingSymbols, benchmarkSymbol]));
    await Promise.all(
      toSync.map(async (sym) => {
        try {
          await syncKlineBars(store, sym, 'day', 'QFQ');
          await syncSnapshotWithFailover(store, sym);
        } catch {
          // Preserve cached real data if upstream times out
        }
      }),
    );
  } else {
    const cachedBench =
      store.getDailyBars(benchmarkSymbol, 'day', 'QFQ').length > 0
        ? store.getDailyBars(benchmarkSymbol, 'day', 'QFQ')
        : store.getDailyBars(benchmarkSymbol, 'day', 'NONE');
    if (cachedBench.length < 15) {
      // Lazily populate benchmark bars only if completely uncached; safe non-blocking
      try {
        await syncKlineBars(store, benchmarkSymbol, 'day', 'QFQ');
      } catch {
        // ignore offline
      }
    }
  }

  const barsBySymbol = store.getDailyBarsMap(holdingSymbols, 'day', 'QFQ');
  const benchQfq = store.getDailyBars(benchmarkSymbol, 'day', 'QFQ');
  const benchmarkBars =
    benchQfq.length > 0 ? benchQfq : store.getDailyBars(benchmarkSymbol, 'day', 'NONE');
  const latestPrices = store.getLatestPricesMap();
  const namesMap: Record<string, string> = {};
  for (const inst of store.listInstruments()) {
    namesMap[inst.symbol] = inst.name;
  }

  return computePortfolioAttribution({
    portfolioId,
    entries,
    latestPrices,
    barsBySymbol,
    benchmarkBars,
    benchmarkSymbol,
    tradePlans,
    namesMap,
    asOfDate: getAShareSessionState().shanghaiDate,
  });
}

export function getCachedMarketBreadthSummary(
  store: InvestmentStore,
): CachedMarketBreadthSummary {
  const instruments = store.listInstruments();
  return summarizeCachedMarketBreadth(instruments);
}

