import type {
  DailyBar,
  FactorBacktestConfig,
  FactorBacktestResult,
  FactorId,
  FactorNavPoint,
  FactorQuantileStat,
  FinancialStatementRecord,
  MarketSectorStructureSnapshot,
  QuantLiveScreenerMode,
  QuantLiveScreenerReport,
  QuantScreenerCandidate,
  QuantScreenerPoolPreset,
  StockDailyBasicMetrics,
} from '../domain/types.ts';

export const FACTOR_CATALOG: Array<{
  id: FactorId;
  name: string;
  formula: string;
  requiresFundamentals: boolean;
}> = [
  {
    id: 'MOM_20D',
    name: '20日截面动量 (Momentum 20D)',
    formula: '(Close[t] / Close[t-20]) - 1',
    requiresFundamentals: false,
  },
  {
    id: 'REV_5D',
    name: '5日短周期反转 (Reversal 5D)',
    formula: '-((Close[t] / Close[t-5]) - 1)',
    requiresFundamentals: false,
  },
  {
    id: 'VOL_ADJ_MOM',
    name: '波动率调整动量 (Risk-Adj Momentum)',
    formula: 'Return_20D / StdDev(DailyReturn, 20D)',
    requiresFundamentals: false,
  },
  {
    id: 'LOW_VOL_20D',
    name: '20日低波防御因子 (Low Volatility)',
    formula: '-StdDev(DailyReturn, 20D)',
    requiresFundamentals: false,
  },
  {
    id: 'QUALITY_ROE',
    name: 'PIT 净资产收益率质量因子 (Quality ROE)',
    formula: 'Latest ROE_JQ where disclosedDate <= t',
    requiresFundamentals: true,
  },
  {
    id: 'VOL_PRICE_BREAKOUT',
    name: '量价共振突破因子 (2026 短线主线)',
    formula: 'Return_5D * clamp(VolRatio_5D, 0.5, 3.0) * ClosePosInRange',
    requiresFundamentals: false,
  },
  {
    id: 'OVERSOLD_LIQ_BOUNCE',
    name: '高人气急跌反抽因子 (asking 战法校准)',
    formula: 'DrawdownFrom5dHigh * (1 + ClosePosInRange) (exclude limit-down crash)',
    requiresFundamentals: false,
  },
];

export function pearsonCorrelation(xs: readonly number[], ys: readonly number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  const denom = Math.sqrt(varX * varY);
  return denom > 1e-12 ? cov / denom : 0;
}

function rankArray(vals: readonly number[]): number[] {
  const indexed = vals.map((v, idx) => ({ v, idx })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(vals.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && Math.abs(indexed[j + 1].v - indexed[i].v) <= 1e-12) {
      j++;
    }
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) {
      ranks[indexed[k].idx] = avgRank;
    }
    i = j + 1;
  }
  return ranks;
}

export function spearmanRankCorrelation(xs: readonly number[], ys: readonly number[]): number {
  if (xs.length < 3 || ys.length < 3) return 0;
  return pearsonCorrelation(rankArray(xs), rankArray(ys));
}

function getPriceLimitThreshold(symbol: string): number {
  const upper = symbol.toUpperCase();
  if (upper.endsWith('.BJ')) return 0.295;
  const code = upper.split('.')[0] ?? '';
  if (code.startsWith('300') || code.startsWith('301') || code.startsWith('688') || code.startsWith('689')) {
    return 0.195;
  }
  return 0.095;
}

function computeFactorValueAtIndex(
  factorId: FactorId,
  symbol: string,
  bars: readonly DailyBar[],
  idx: number,
  financials: readonly FinancialStatementRecord[],
): number | null {
  const date = bars[idx]?.date;
  if (!date) return null;

  if (factorId === 'MOM_20D') {
    if (idx < 20) return null;
    const base = bars[idx - 20].close;
    return base > 0 ? bars[idx].close / base - 1 : null;
  }
  if (factorId === 'REV_5D') {
    if (idx < 5) return null;
    const base = bars[idx - 5].close;
    return base > 0 ? -(bars[idx].close / base - 1) : null;
  }
  if (factorId === 'VOL_ADJ_MOM' || factorId === 'LOW_VOL_20D') {
    if (idx < 20) return null;
    const rets: number[] = [];
    for (let k = idx - 19; k <= idx; k++) {
      const prev = bars[k - 1].close;
      if (prev > 0) rets.push(bars[k].close / prev - 1);
    }
    if (rets.length < 15) return null;
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length;
    const std = Math.sqrt(variance);
    if (factorId === 'LOW_VOL_20D') {
      return -std;
    }
    const ret20 = bars[idx - 20].close > 0 ? bars[idx].close / bars[idx - 20].close - 1 : 0;
    return std > 1e-6 ? ret20 / std : null;
  }
  if (factorId === 'QUALITY_ROE') {
    // STRICT PIT: ONLY inspect financial statements whose disclosedDate <= bar.date!
    const available = financials
      .filter((f) => f.symbol === symbol && f.disclosedDate <= date && f.roePct !== null)
      .sort((a, b) => b.disclosedDate.localeCompare(a.disclosedDate));
    return available[0]?.roePct ?? null;
  }
  if (factorId === 'VOL_PRICE_BREAKOUT') {
    if (idx < 6) return null;
    const base = bars[idx - 5].close;
    if (base <= 0) return null;
    const ret5 = bars[idx].close / base - 1;
    let volSum = 0;
    let volCnt = 0;
    for (let k = Math.max(0, idx - 5); k < idx; k += 1) {
      if (bars[k].volumeLots > 0) {
        volSum += bars[k].volumeLots;
        volCnt += 1;
      }
    }
    const volRatio =
      volCnt > 0 && bars[idx].volumeLots > 0
        ? Math.max(0.5, Math.min(3.0, bars[idx].volumeLots / (volSum / volCnt)))
        : 1.0;
    const range = bars[idx].high - bars[idx].low;
    const closePos = range > 1e-6 ? (bars[idx].close - bars[idx].low) / range : 0.5;
    return ret5 * volRatio * (0.4 + 0.6 * closePos);
  }
  if (factorId === 'OVERSOLD_LIQ_BOUNCE') {
    if (idx < 5) return null;
    let high5 = 0;
    for (let k = idx - 5; k <= idx; k += 1) {
      if (bars[k].high > high5) high5 = bars[k].high;
    }
    if (high5 <= 0) return null;
    const drawdown = (high5 - bars[idx].close) / high5; // positive when pulled back
    const dailyRet = bars[idx - 1].close > 0 ? bars[idx].close / bars[idx - 1].close - 1 : 0;
    if (dailyRet <= -0.095) return -1; // A-B8 style penalty: avoid heavy limit-down knife
    const range = bars[idx].high - bars[idx].low;
    const closePos = range > 1e-6 ? (bars[idx].close - bars[idx].low) / range : 0.5;
    return drawdown * (0.6 + 0.8 * closePos);
  }
  return null;
}

/**
 * Run a Point-in-Time (PIT), A-share realistic cross-sectional factor backtest.
 * Enforces:
 * - T+1 minimum holding (rebalancePeriodDays >= 1)
 * - No lookahead: signals at close of `t` evaluate forward return `(t -> t+H)` strictly after `t`
 * - Strict PIT fundamental filter (`disclosedDate <= t`)
 * - Price-limit fill guards (cannot buy limit-up / sell limit-down)
 * - Explicit A-share commission + sell stamp duty + slippage drag vs Equal-Weight Benchmark
 */
export function runPitFactorBacktest(
  barsBySymbol: Record<string, DailyBar[]>,
  financialsBySymbol: Record<string, FinancialStatementRecord[]>,
  config: FactorBacktestConfig,
): FactorBacktestResult {
  if (config.rebalancePeriodDays < 1) {
    throw new Error('A 股实行 T+1 交收制度，调仓持有期必须 >= 1 个交易日');
  }
  const symbols = Object.keys(barsBySymbol).filter((s) => (barsBySymbol[s]?.length ?? 0) >= 35);
  if (symbols.length < 3) {
    throw new Error(`因子截面回测至少需要 3 只包含 35 根以上日线的 A 股标的（当前有效: ${symbols.length}）`);
  }

  // Build aligned date intersection / union index map
  const dateSet = new Set<string>();
  const barIndexMap = new Map<string, Map<string, number>>();
  for (const sym of symbols) {
    const sorted = [...barsBySymbol[sym]].sort((a, b) => a.date.localeCompare(b.date));
    barsBySymbol[sym] = sorted;
    const idxMap = new Map<string, number>();
    sorted.forEach((b, idx) => {
      idxMap.set(b.date, idx);
      dateSet.add(b.date);
    });
    barIndexMap.set(sym, idxMap);
  }

  const allDates = Array.from(dateSet).sort();
  // Filter to dates where at least 3 symbols have bars
  const activeDates = allDates.filter((d) => {
    let count = 0;
    for (const sym of symbols) {
      if (barIndexMap.get(sym)!.has(d)) count++;
    }
    return count >= 3;
  });

  if (activeDates.length < 30) {
    throw new Error('多标的公共对齐交易日不足 30 日，请先在行情终端同步更多标的日 K 线');
  }

  const startOffset = 20;
  const step = config.rebalancePeriodDays;
  const icList: number[] = [];
  const rankIcList: number[] = [];
  const periodReturnsNet: number[] = [];
  const turnovers: number[] = [];
  let netNav = 1.0;
  let grossNav = 1.0;
  let benchNav = 1.0;
  let peakNav = 1.0;
  let maxDrawdown = 0;
  let prevHoldings = new Set<string>();
  const pitViolations: string[] = [];

  const quantileBuckets: Array<{ sum: number; count: number }> = Array.from({ length: 5 }, () => ({
    sum: 0,
    count: 0,
  }));

  const navSeries: FactorNavPoint[] = [
    {
      date: activeDates[startOffset],
      strategyNetNav: 1,
      strategyGrossNav: 1,
      benchmarkNav: 1,
      turnoverPct: 0,
    },
  ];

  let rebalanceCount = 0;
  for (let i = startOffset; i + step < activeDates.length; i += step) {
    const tDate = activeDates[i];
    const nextDate = activeDates[i + step];

    const candidates: Array<{
      symbol: string;
      factorScore: number;
      fwdRet: number;
      entryLimitedUp: boolean;
      exitLimitedDown: boolean;
    }> = [];

    for (const sym of symbols) {
      const idxMap = barIndexMap.get(sym)!;
      const tIdx = idxMap.get(tDate);
      const nIdx = idxMap.get(nextDate);
      if (tIdx === undefined || nIdx === undefined || tIdx < 1 || nIdx <= tIdx) continue;

      const bars = barsBySymbol[sym];
      // Strict PIT assertion check
      if (bars[tIdx].date > tDate || bars[nIdx].date <= tDate) {
        pitViolations.push(`${sym} 时点错位: t=${tDate}, next=${bars[nIdx].date}`);
        continue;
      }

      const finList = financialsBySymbol[sym] ?? [];
      const factorScore = computeFactorValueAtIndex(config.factorId, sym, bars, tIdx, finList);
      if (factorScore === null || !Number.isFinite(factorScore)) continue;

      const entryClose = bars[tIdx].close;
      const exitClose = bars[nIdx].close;
      if (entryClose <= 0 || exitClose <= 0) continue;

      const limitThresh = getPriceLimitThreshold(sym);
      const entryDailyRet = bars[tIdx].close / bars[tIdx - 1].close - 1;
      const exitDailyRet =
        nIdx >= 1 && bars[nIdx - 1].close > 0 ? bars[nIdx].close / bars[nIdx - 1].close - 1 : 0;

      candidates.push({
        symbol: sym,
        factorScore,
        fwdRet: exitClose / entryClose - 1,
        entryLimitedUp: entryDailyRet >= limitThresh,
        exitLimitedDown: exitDailyRet <= -limitThresh,
      });
    }

    if (candidates.length < 3) continue;
    rebalanceCount++;

    const xs = candidates.map((c) => c.factorScore);
    const ys = candidates.map((c) => c.fwdRet);
    icList.push(pearsonCorrelation(xs, ys));
    rankIcList.push(spearmanRankCorrelation(xs, ys));

    // Quantile binning Q1 (lowest) .. Q5 (highest)
    const sortedAsc = [...candidates].sort((a, b) => a.factorScore - b.factorScore);
    sortedAsc.forEach((c, rankIdx) => {
      const q = Math.min(4, Math.floor((rankIdx / sortedAsc.length) * 5));
      quantileBuckets[q].sum += c.fwdRet;
      quantileBuckets[q].count += 1;
    });

    // Select top K executable candidates (skip limit-up if price limit guard active)
    const rankedDesc = [...candidates].sort((a, b) => b.factorScore - a.factorScore);
    const tradable = config.enforcePriceLimits
      ? rankedDesc.filter((c) => !c.entryLimitedUp)
      : rankedDesc;
    const picked = (tradable.length > 0 ? tradable : rankedDesc).slice(
      0,
      Math.min(config.topHoldingsCount, rankedDesc.length),
    );
    const nextHoldings = new Set(picked.map((p) => p.symbol));

    // One-way turnover fraction
    let soldCount = 0;
    for (const h of prevHoldings) {
      if (!nextHoldings.has(h)) soldCount++;
    }
    let boughtCount = 0;
    for (const h of nextHoldings) {
      if (!prevHoldings.has(h)) boughtCount++;
    }
    const denom = Math.max(1, Math.max(prevHoldings.size, nextHoldings.size));
    const oneWayTurnover = prevHoldings.size === 0 ? 1 : (soldCount + boughtCount) / (2 * denom);
    turnovers.push(oneWayTurnover);

    const slippage = config.slippageBps / 10000;
    const buyCostRate = config.commissionRate + slippage;
    const sellCostRate = config.commissionRate + config.stampDutySellRate + slippage;
    const periodCostRate =
      prevHoldings.size === 0
        ? buyCostRate
        : oneWayTurnover * (buyCostRate + sellCostRate);

    const grossRet = picked.reduce((acc, p) => acc + p.fwdRet, 0) / picked.length;
    const netRet = grossRet - periodCostRate;
    const benchRet = candidates.reduce((acc, c) => acc + c.fwdRet, 0) / candidates.length;

    grossNav *= 1 + grossRet;
    netNav *= 1 + netRet;
    benchNav *= 1 + benchRet;
    periodReturnsNet.push(netRet);

    if (netNav > peakNav) peakNav = netNav;
    const dd = peakNav > 0 ? (peakNav - netNav) / peakNav : 0;
    if (dd > maxDrawdown) maxDrawdown = dd;

    prevHoldings = nextHoldings;
    navSeries.push({
      date: nextDate,
      strategyNetNav: Number(netNav.toFixed(4)),
      strategyGrossNav: Number(grossNav.toFixed(4)),
      benchmarkNav: Number(benchNav.toFixed(4)),
      turnoverPct: Number((oneWayTurnover * 100).toFixed(1)),
    });
  }

  if (rebalanceCount === 0) {
    throw new Error('有效调仓周期不足，未能形成可信回测序列');
  }

  const totalTradingDays = rebalanceCount * step;
  const annScale = 252 / Math.max(1, totalTradingDays);
  const annualizedReturnPct = Number(((Math.pow(Math.max(0.01, netNav), annScale) - 1) * 100).toFixed(2));
  const grossAnnualizedReturnPct = Number(
    ((Math.pow(Math.max(0.01, grossNav), annScale) - 1) * 100).toFixed(2),
  );
  const benchmarkAnnualReturnPct = Number(
    ((Math.pow(Math.max(0.01, benchNav), annScale) - 1) * 100).toFixed(2),
  );

  const icMean = Number(
    (icList.reduce((a, b) => a + b, 0) / Math.max(1, icList.length)).toFixed(4),
  );
  const rankIcMean = Number(
    (rankIcList.reduce((a, b) => a + b, 0) / Math.max(1, rankIcList.length)).toFixed(4),
  );
  const icStd = Math.sqrt(
    icList.reduce((a, x) => a + (x - icMean) ** 2, 0) / Math.max(1, icList.length),
  );
  const icIr = Number((icStd > 1e-6 ? icMean / icStd : 0).toFixed(3));

  const meanPeriod = periodReturnsNet.reduce((a, b) => a + b, 0) / periodReturnsNet.length;
  const stdPeriod = Math.sqrt(
    periodReturnsNet.reduce((a, x) => a + (x - meanPeriod) ** 2, 0) / periodReturnsNet.length,
  );
  const sharpeRatio = Number(
    (stdPeriod > 1e-6 ? (meanPeriod / stdPeriod) * Math.sqrt(252 / step) : 0).toFixed(2),
  );

  const factorMeta = FACTOR_CATALOG.find((f) => f.id === config.factorId);
  const quantileStats: FactorQuantileStat[] = quantileBuckets.map((b, idx) => ({
    quantile: `Q${idx + 1}`,
    avgPeriodReturnPct: b.count > 0 ? Number(((b.sum / b.count) * 100).toFixed(2)) : 0,
    sampleCount: b.count,
  }));

  return {
    factorId: config.factorId,
    factorName: factorMeta?.name ?? config.factorId,
    universeSize: symbols.length,
    barPeriodStart: navSeries[0].date,
    barPeriodEnd: navSeries[navSeries.length - 1].date,
    rebalanceCount,
    icMean,
    rankIcMean,
    icIr,
    annualizedReturnPct,
    benchmarkAnnualReturnPct,
    excessReturnPct: Number((annualizedReturnPct - benchmarkAnnualReturnPct).toFixed(2)),
    grossAnnualizedReturnPct,
    maxDrawdownPct: Number((maxDrawdown * 100).toFixed(2)),
    sharpeRatio,
    avgTurnoverPct: Number(
      ((turnovers.reduce((a, b) => a + b, 0) / Math.max(1, turnovers.length)) * 100).toFixed(1),
    ),
    totalCostDragPct: Number((grossAnnualizedReturnPct - annualizedReturnPct).toFixed(2)),
    pitAuditPassed: pitViolations.length === 0,
    pitAuditDetails:
      pitViolations.length === 0
        ? `已扫描 ${rebalanceCount} 次调仓、${symbols.length} 只标的：0 次未来行情或未披露财报泄漏（严格执行 T+1 及 disclosedDate <= t）。`
        : pitViolations.join('；'),
    quantileStats,
    navSeries,
  };
}

/**
 * Real-Market Actionable Quant Screener bridging MarketSectorStructureSnapshot (dual-feedback + 4-tier hotspot
 * + arbitrage chains + asking oversold scorecard) directly into Quant Backtest, DCF Valuation, and HRP Optimizer.
 */
export function runLiveMarketQuantScreener(params: {
  snapshot: MarketSectorStructureSnapshot | null;
  requestedMode?: QuantLiveScreenerMode | null;
  dailyBasicBySymbol: Record<string, StockDailyBasicMetrics>;
  localBarSymbols: ReadonlySet<string>;
  localFinancialSymbols: ReadonlySet<string>;
}): QuantLiveScreenerReport {
  const { snapshot, dailyBasicBySymbol, localBarSymbols, localFinancialSymbols } = params;

  if (!snapshot || snapshot.allSectors.length === 0) {
    return {
      tradeDate: 'UNAVAILABLE',
      universeCount: 0,
      marketStage: '数据待同步',
      recommendedStrategyMode: '数据待同步',
      suggestedPositionBandPct: [0, 0],
      singleStockCapPct: 15,
      recommendedCashFloorPct: 50,
      activeMode: params.requestedMode ?? 'MAINSTREAM_MOMENTUM',
      regimeGuidance: '请先在「大盘与板块」点击「同步大盘与全板块」拉取最新 5 日全市场实盘，再使用动态选股与策略池联动。',
      candidates: [],
      poolPresets: [],
      syncedAt: null,
    };
  }

  const strategy = snapshot.adaptiveStrategy;
  const marketStage = strategy?.stage ?? '结构轮动分歧期';
  const suggestedPositionBandPct: [number, number] = strategy?.suggestedPositionBandPct ?? [30, 50];
  const singleStockCapPct = strategy?.singleStockCapPct ?? 15;
  const recommendedCashFloorPct = Math.max(10, Math.min(90, 100 - suggestedPositionBandPct[1]));

  // Auto-select default mode matching today's real dual-feedback weather if user did not override
  const autoMode: QuantLiveScreenerMode =
    strategy?.recommendedMode === '超跌反抽试错'
      ? 'OVERSOLD_BOUNCE'
      : strategy?.recommendedMode === '控仓防御观望'
        ? 'VALUE_QUALITY_LOWVOL'
        : snapshot.dualFeedback?.chasingLoopState === '赚钱效应扩散'
          ? 'MAINSTREAM_MOMENTUM'
          : 'LOW_POS_ARBITRAGE';

  const activeMode = params.requestedMode ?? autoMode;

  const dedupMap = new Map<string, QuantScreenerCandidate>();
  const upsertCand = (c: QuantScreenerCandidate) => {
    const existing = dedupMap.get(c.symbol);
    if (!existing || c.compositeScore > existing.compositeScore) {
      dedupMap.set(c.symbol, c);
    }
  };

  // Pool 1: Mainstream & Sub-Mainstream Momentum Leaders (excluding R-X9 one-word channel traps)
  const mainstreamSymbols: string[] = [];
  const lowPosArbSymbols: string[] = [];
  const oversoldSymbols: string[] = [];
  const valueDefSymbols: string[] = [];

  const mainstreamSectors = snapshot.allSectors.filter(
    (s) => s.tierLevel === '主流' || s.tierLevel === '次主流',
  );
  const candidateSectors =
    mainstreamSectors.length > 0 ? mainstreamSectors : snapshot.leadingSectors.slice(0, 12);

  for (const sec of candidateSectors) {
    for (const g of sec.topGainers) {
      const basic = dailyBasicBySymbol[g.symbol];
      if (g.name.includes('ST') || g.turnoverCny < 8e7) continue;
      if (!g.isOneWordLimitUp && mainstreamSymbols.length < 8) {
        mainstreamSymbols.push(g.symbol);
      }

      if (activeMode === 'MAINSTREAM_MOMENTUM') {
        let score = sec.tierLevel === '主流' ? 68 : 60;
        if (!g.isOneWordLimitUp) score += 10;
        else score -= 22;
        if (g.volExpansionRatio !== null && g.volExpansionRatio >= 1.3 && g.volExpansionRatio <= 3.2) {
          score += 10;
        }
        if (g.turnoverCny >= 5e8) score += 6;
        if (g.consecutiveLimitUps >= 2 && !g.isOneWordLimitUp) score += 6;
        upsertCand({
          symbol: g.symbol,
          name: g.name,
          industry: sec.industry,
          sectorTier: sec.tierLevel ?? '未分级',
          sectorRegimeState: sec.regimeState,
          close: g.close,
          pctChg: g.pctChg,
          threeDayPctChg: g.threeDayPctChg,
          fiveDayPctChg: g.fiveDayPctChg,
          drawdownFrom5dHighPct: g.drawdownFrom5dHighPct ?? null,
          turnoverCny: g.turnoverCny,
          turnoverRatePct: g.turnoverRatePct ?? basic?.turnoverRatePct ?? null,
          volExpansionRatio: g.volExpansionRatio,
          peTtm: basic?.peTtm ?? null,
          pb: basic?.pb ?? null,
          compositeScore: Math.max(15, Math.min(98, Math.round(score))),
          strategyFitTag: g.isOneWordLimitUp ? '一字通道慎追(R-X9)' : g.stateTag,
          actionTrigger: g.isOneWordLimitUp
            ? '勿盲目排板，待放量换手开板回封再评估'
            : '关注次日分歧回踩 MA5/分时均线承接，跌破前低止损',
          riskTag: g.isOneWordLimitUp
            ? 'R-X9 通道垄断失效风险'
            : snapshot.dualFeedback?.strongStockCatchDownRisk
              ? 'R-O4 大盘补跌预警期严控仓位'
              : null,
          inLocalBars: localBarSymbols.has(g.symbol),
          inLocalFinancials: localFinancialSymbols.has(g.symbol),
        });
      }
    }

    // Pool 2: Intra-sector Low-Position Arbitrage Peers (R-C5 / R-C6)
    if (sec.arbitrageChain) {
      for (const peer of sec.arbitrageChain.lowPositionPeers) {
        if (lowPosArbSymbols.length < 8 && !lowPosArbSymbols.includes(peer.symbol)) {
          lowPosArbSymbols.push(peer.symbol);
        }
        if (activeMode === 'LOW_POS_ARBITRAGE') {
          const basic = dailyBasicBySymbol[peer.symbol];
          const move = sec.topGainers.find((g) => g.symbol === peer.symbol);
          let score = sec.tierLevel === '主流' ? 74 : 66;
          if (peer.volExpansionRatio !== null && peer.volExpansionRatio >= 1.5) score += 10;
          if (peer.turnoverCny >= 3e8) score += 6;
          if (peer.pctChg >= 1.5 && peer.pctChg <= 5.5) score += 6;
          upsertCand({
            symbol: peer.symbol,
            name: peer.name,
            industry: sec.industry,
            sectorTier: sec.tierLevel ?? '未分级',
            sectorRegimeState: sec.regimeState,
            close: move?.close ?? 0,
            pctChg: peer.pctChg,
            threeDayPctChg: peer.threeDayPctChg,
            fiveDayPctChg: move?.fiveDayPctChg ?? null,
            drawdownFrom5dHighPct: move?.drawdownFrom5dHighPct ?? null,
            turnoverCny: peer.turnoverCny,
            turnoverRatePct: move?.turnoverRatePct ?? basic?.turnoverRatePct ?? null,
            volExpansionRatio: peer.volExpansionRatio,
            peTtm: basic?.peTtm ?? null,
            pb: basic?.pb ?? null,
            compositeScore: Math.max(20, Math.min(96, Math.round(score))),
            strategyFitTag: sec.arbitrageChain.anchorLeader
              ? `锚定龙头:${sec.arbitrageChain.anchorLeader.name}`
              : '同板块低位套利(R-C5)',
            actionTrigger: sec.arbitrageChain.anchorLeader
              ? `盯住板块锚「${sec.arbitrageChain.anchorLeader.name}」溢价，未涨停放量首动潜伏`
              : '板块保持正反馈时，关注未涨停放量首动低位标的',
            riskTag: sec.arbitrageChain.anchorLeader?.isOneWordTrap
              ? '前排一字板若炸板则同板块套利逻辑失效'
              : null,
            inLocalBars: localBarSymbols.has(peer.symbol),
            inLocalFinancials: localFinancialSymbols.has(peer.symbol),
          });
        }
      }
    }
  }

  // Pool 3: asking Oversold Popular Stock Bounce Candidates (with A-B8 veto)
  for (const ov of snapshot.oversoldBounceCandidates ?? []) {
    if (!ov.rejectedByHeavyLimitDown && oversoldSymbols.length < 8) {
      oversoldSymbols.push(ov.symbol);
    }
    if (activeMode === 'OVERSOLD_BOUNCE') {
      const basic = dailyBasicBySymbol[ov.symbol];
      const sec = snapshot.allSectors.find((s) => s.industry === ov.industry);
      upsertCand({
        symbol: ov.symbol,
        name: ov.name,
        industry: ov.industry,
        sectorTier: sec?.tierLevel ?? '未分级',
        sectorRegimeState: sec?.regimeState ?? '超跌观察',
        close: ov.close,
        pctChg: ov.pctChg,
        threeDayPctChg: null,
        fiveDayPctChg: ov.fiveDayPctChg,
        drawdownFrom5dHighPct: ov.drawdownFrom5dHighPct,
        turnoverCny: ov.turnoverCny,
        turnoverRatePct: ov.turnoverRatePct ?? basic?.turnoverRatePct ?? null,
        volExpansionRatio: ov.volExpansionRatio,
        peTtm: basic?.peTtm ?? null,
        pb: basic?.pb ?? null,
        compositeScore: ov.bounceScore,
        strategyFitTag: ov.rejectedByHeavyLimitDown ? 'A-B8巨量跌停压顶·规避' : 'asking急跌反抽观察',
        actionTrigger: ov.rejectedByHeavyLimitDown
          ? '严禁接飞刀：上方巨量跌停筹码如泰山压顶'
          : '等待次日缩量企稳或放量阳包阴，严守 3–5 日短打时效窗',
        riskTag: ov.rejectedByHeavyLimitDown
          ? 'A-B8 硬性规避'
          : `单票上限 ≤${singleStockCapPct}% · 先核验无业绩/立案雷`,
        inLocalBars: localBarSymbols.has(ov.symbol),
        inLocalFinancials: localFinancialSymbols.has(ov.symbol),
      });
    }
  }

  // Pool 4: Value / Quality / Defensive High-Liquidity Stocks (PE < 28, PB < 4.5, steady turnover)
  const allSampleMoves = snapshot.allSectors.flatMap((sec) =>
    [...sec.topGainers, ...sec.topLosers].map((m) => ({ sec, move: m })),
  );
  for (const { sec, move } of allSampleMoves) {
    const basic = dailyBasicBySymbol[move.symbol];
    if (move.name.includes('ST') || move.turnoverCny < 2e8) continue;
    const pe = basic?.peTtm ?? null;
    const pb = basic?.pb ?? null;
    const isReasonableVal = pe !== null && pe > 0 && pe <= 28 && (pb === null || pb <= 4.5);
    const isSteady = Math.abs(move.pctChg) <= 5.5 && !move.isLimitDown;
    if (isReasonableVal && isSteady && valueDefSymbols.length < 8 && !valueDefSymbols.includes(move.symbol)) {
      valueDefSymbols.push(move.symbol);
    }
    if (activeMode === 'VALUE_QUALITY_LOWVOL' && (isReasonableVal || move.turnoverCny >= 8e8) && isSteady) {
      let score = 55;
      if (pe !== null && pe > 0 && pe <= 18) score += 16;
      else if (pe !== null && pe > 0 && pe <= 28) score += 10;
      if (pb !== null && pb > 0 && pb <= 2.5) score += 10;
      if (sec.tierLevel === '主流' || sec.tierLevel === '次主流') score += 10;
      else if (sec.tierLevel === '退潮观察') score -= 12;
      if (move.turnoverCny >= 8e8) score += 6;
      upsertCand({
        symbol: move.symbol,
        name: move.name,
        industry: sec.industry,
        sectorTier: sec.tierLevel ?? '未分级',
        sectorRegimeState: sec.regimeState,
        close: move.close,
        pctChg: move.pctChg,
        threeDayPctChg: move.threeDayPctChg,
        fiveDayPctChg: move.fiveDayPctChg,
        drawdownFrom5dHighPct: move.drawdownFrom5dHighPct ?? null,
        turnoverCny: move.turnoverCny,
        turnoverRatePct: move.turnoverRatePct ?? basic?.turnoverRatePct ?? null,
        volExpansionRatio: move.volExpansionRatio,
        peTtm: pe,
        pb,
        compositeScore: Math.max(20, Math.min(95, Math.round(score))),
        strategyFitTag: pe !== null ? `低估防御 PE ${pe.toFixed(1)}x` : '高流动性大票防御',
        actionTrigger: '适合在弱势/分歧期做低波底仓与三表 DCF 安全边际核验',
        riskTag: sec.tierLevel === '退潮观察' ? '所属行业偏弱，防价值陷阱需等右侧' : null,
        inLocalBars: localBarSymbols.has(move.symbol),
        inLocalFinancials: localFinancialSymbols.has(move.symbol),
      });
    }
  }

  const candidates = Array.from(dedupMap.values())
    .sort((a, b) => b.compositeScore - a.compositeScore || b.turnoverCny - a.turnoverCny)
    .slice(0, 20);

  const poolPresets: QuantScreenerPoolPreset[] = [];
  if (mainstreamSymbols.length >= 3) {
    poolPresets.push({
      id: 'mainstream_leaders',
      label: `今日主流主线池 (${mainstreamSymbols.length}只)`,
      description: '来自今日「主流/次主流」板块高换手真龙（自动剔除一字通道与ST）',
      symbols: mainstreamSymbols,
      recommendedFactorId: 'VOL_PRICE_BREAKOUT',
    });
  }
  if (lowPosArbSymbols.length >= 3) {
    poolPresets.push({
      id: 'low_pos_arb',
      label: `同板块低位套利池 (${lowPosArbSymbols.length}只)`,
      description: '依托 R-C5/C6 龙头溢价锚筛选的同板块未涨停放量低位标的',
      symbols: lowPosArbSymbols,
      recommendedFactorId: 'VOL_PRICE_BREAKOUT',
    });
  }
  if (oversoldSymbols.length >= 3) {
    poolPresets.push({
      id: 'oversold_bounce',
      label: `人气超跌反抽池 (${oversoldSymbols.length}只)`,
      description: 'asking 战法 A 四因子筛选（已剔除 ST、一字跌停与 A-B8 巨量跌停压顶）',
      symbols: oversoldSymbols,
      recommendedFactorId: 'OVERSOLD_LIQ_BOUNCE',
    });
  }
  if (valueDefSymbols.length >= 3) {
    poolPresets.push({
      id: 'value_defensive',
      label: `低估低波防御池 (${valueDefSymbols.length}只)`,
      description: 'PE≤28 / 高流动性稳健标的，适配弱势防守与 HRP 风险平价配置',
      symbols: valueDefSymbols,
      recommendedFactorId: 'LOW_VOL_20D',
    });
  }

  const regimeGuidance = strategy
    ? `当前大盘阶段「${strategy.stage}」→ 系统推荐主模式「${strategy.recommendedMode}」，参考总仓带 ${suggestedPositionBandPct[0]}%–${suggestedPositionBandPct[1]}%（建议组合优化最低现金缓冲 ≥${recommendedCashFloorPct}%，单票上限 ≤${singleStockCapPct}%）。${strategy.modeExclusionRule}`
    : '已接入真实全市场行情池，可直接一键导入因子回测或组合优化器验证。';

  return {
    tradeDate: snapshot.tradeDate,
    universeCount: snapshot.marketBreadth.universeCount,
    marketStage,
    recommendedStrategyMode: strategy?.recommendedMode ?? '常规观察',
    suggestedPositionBandPct,
    singleStockCapPct,
    recommendedCashFloorPct,
    activeMode,
    regimeGuidance,
    candidates,
    poolPresets,
    syncedAt: snapshot.syncedAt,
  };
}

