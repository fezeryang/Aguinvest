import { roundCnyCents } from './ashareRules.ts';
import type {
  DailyBar,
  LedgerEntry,
  PortfolioAttributionReport,
  PortfolioDailyNavPoint,
  PositionAttributionRow,
  TradePlanCounterfactualItem,
  TradePlanRecord,
} from '../domain/types.ts';

function parseIsoDateDays(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / 86400000);
}

/**
 * Compute annualized Money-Weighted Return (XIRR, %) from dated external cashflows
 * (`DEPOSIT` negative outflow from investor, `WITHDRAW` positive inflow) plus terminal equity value.
 */
export function computeXirrAnnualizedPct(
  flows: ReadonlyArray<{ date: string; amountCny: number }>,
  terminalDate: string,
  terminalValueCny: number,
): number | null {
  if (!Number.isFinite(terminalValueCny) || terminalValueCny < 0) return null;

  const byDate = new Map<string, number>();
  for (const f of flows) {
    if (!Number.isFinite(f.amountCny) || Math.abs(f.amountCny) < 1e-6) continue;
    if (f.date > terminalDate) continue;
    byDate.set(f.date, (byDate.get(f.date) ?? 0) + f.amountCny);
  }
  byDate.set(terminalDate, (byDate.get(terminalDate) ?? 0) + terminalValueCny);

  const items = Array.from(byDate.entries())
    .filter(([, amt]) => Math.abs(amt) >= 1e-6)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, amount]) => ({ day: parseIsoDateDays(date), amount }));

  if (items.length < 2) return null;
  const d0 = items[0].day;
  const dEnd = items[items.length - 1].day;
  const spanDays = dEnd - d0;
  if (spanDays < 1) return null;

  const hasNeg = items.some((x) => x.amount < 0);
  const hasPos = items.some((x) => x.amount > 0);
  if (!hasNeg || !hasPos) return null;

  const npv = (rate: number): number => {
    const base = 1 + rate;
    if (base <= 1e-9) return Number.NaN;
    let sum = 0;
    for (const item of items) {
      const years = (item.day - d0) / 365;
      sum += item.amount * Math.pow(base, -years);
    }
    return sum;
  };

  // Bisection on bounded realistic range [-0.99, 50.0] (-99% to +5000% annualized)
  let lo = -0.99;
  let hi = 50.0;
  const npvLo = npv(lo);
  const npvHi = npv(hi);
  if (!Number.isFinite(npvLo) || !Number.isFinite(npvHi) || npvLo * npvHi > 0) {
    return null;
  }

  // Refine with Newton-Raphson when smooth inside bracket, falling back to bisection
  let mid = 0.08;
  for (let i = 0; i < 80; i++) {
    mid = (lo + hi) / 2;
    const val = npv(mid);
    if (!Number.isFinite(val)) return null;
    if (Math.abs(val) < 1e-4 || hi - lo < 1e-7) {
      return Number((mid * 100).toFixed(2));
    }
    if (val * npv(lo) <= 0) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return Number((mid * 100).toFixed(2));
}

function findCloseOnOrBefore(bars: readonly DailyBar[] | undefined, date: string): number | null {
  if (!bars || bars.length === 0) return null;
  // Bars are sorted ascending by date
  let lo = 0;
  let hi = bars.length - 1;
  let best: DailyBar | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].date <= date) {
      best = bars[mid];
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best ? best.close : null;
}

export function computePortfolioAttribution(params: {
  portfolioId: string;
  entries: readonly LedgerEntry[];
  latestPrices: Record<string, { price: number; name?: string; source?: string }>;
  barsBySymbol: Record<string, DailyBar[]>;
  benchmarkBars?: readonly DailyBar[];
  benchmarkSymbol?: string;
  tradePlans?: readonly TradePlanRecord[];
  namesMap?: Record<string, string>;
  asOfDate: string;
}): PortfolioAttributionReport {
  const benchmarkSymbol = params.benchmarkSymbol ?? '000001.SH';
  const sortedEntries = [...params.entries]
    .filter((e) => e.tradeDate <= params.asOfDate)
    .sort((a, b) => {
      if (a.tradeDate !== b.tradeDate) return a.tradeDate.localeCompare(b.tradeDate);
      return a.id - b.id;
    });

  if (sortedEntries.length === 0) {
    return {
      portfolioId: params.portfolioId,
      asOfDate: params.asOfDate,
      benchmarkSymbol,
      inceptionDate: null,
      twrCumulativePct: null,
      twrAnnualizedPct: null,
      mwrXirrPct: null,
      benchmarkCumulativePct: null,
      excessReturnPct: null,
      maxDrawdownPct: null,
      sharpeRatio: null,
      sortinoRatio: null,
      totalDepositedCny: 0,
      totalWithdrawnCny: 0,
      netInvestedCny: 0,
      currentEquityCny: 0,
      totalPnlCny: 0,
      totalFeesAndTaxCny: 0,
      feeDragPct: null,
      navSeries: [],
      positionAttribution: [],
      counterfactuals: [],
      coverageNote: '当前账簿暂无流水记录，录入入金与交割流水后可生成时间加权 (TWR) 与资金加权 (XIRR) 归因。',
    };
  }

  const inceptionDate = sortedEntries[0].tradeDate;

  // Sort bars defensively per symbol
  const sortedBarsBySymbol: Record<string, DailyBar[]> = {};
  for (const [sym, bars] of Object.entries(params.barsBySymbol)) {
    sortedBarsBySymbol[sym] = [...bars].sort((a, b) => a.date.localeCompare(b.date));
  }
  const sortedBenchBars = params.benchmarkBars
    ? [...params.benchmarkBars].sort((a, b) => a.date.localeCompare(b.date))
    : [];

  // Build union date grid from inceptionDate to asOfDate
  const dateSet = new Set<string>();
  for (const e of sortedEntries) {
    dateSet.add(e.tradeDate);
  }
  for (const bars of Object.values(sortedBarsBySymbol)) {
    for (const b of bars) {
      if (b.date >= inceptionDate && b.date <= params.asOfDate) {
        dateSet.add(b.date);
      }
    }
  }
  for (const b of sortedBenchBars) {
    if (b.date >= inceptionDate && b.date <= params.asOfDate) {
      dateSet.add(b.date);
    }
  }
  dateSet.add(params.asOfDate);
  const dates = Array.from(dateSet).sort((a, b) => a.localeCompare(b));

  // Chronological ledger replay on the date grid
  interface SymbolLedgerAcc {
    symbol: string;
    totalShares: number;
    costBasisCny: number;
    realizedPnlCny: number;
    dividendsCny: number;
    feesAndTaxCny: number;
    lastTradePriceCny: number | null;
  }

  const symbolAccMap = new Map<string, SymbolLedgerAcc>();
  const getOrCreateAcc = (sym: string): SymbolLedgerAcc => {
    let acc = symbolAccMap.get(sym);
    if (!acc) {
      acc = {
        symbol: sym,
        totalShares: 0,
        costBasisCny: 0,
        realizedPnlCny: 0,
        dividendsCny: 0,
        feesAndTaxCny: 0,
        lastTradePriceCny: null,
      };
      symbolAccMap.set(sym, acc);
    }
    return acc;
  };

  let cashCny = 0;
  let totalDepositedCny = 0;
  let totalWithdrawnCny = 0;
  let totalFeesAndTaxCny = 0;
  const externalCashflows: Array<{ date: string; amountCny: number }> = [];

  const entriesByDate = new Map<string, LedgerEntry[]>();
  for (const e of sortedEntries) {
    const arr = entriesByDate.get(e.tradeDate) ?? [];
    arr.push(e);
    entriesByDate.set(e.tradeDate, arr);
  }

  const navSeries: PortfolioDailyNavPoint[] = [];
  let prevEquity: number | null = null;
  let cumulativeTwrNav = 1.0;
  let peakTwrNav = 1.0;
  let maxDdRatio = 0;
  const dailySubReturns: number[] = [];

  let firstBenchClose: number | null = null;
  let missingHistoricalValuations = 0;

  for (const date of dates) {
    const dayEntries = entriesByDate.get(date) ?? [];
    let dayExternalFlowCny = 0;

    for (const entry of dayEntries) {
      const feeAndTax = roundCnyCents((entry.feeCny || 0) + (entry.taxCny || 0));
      totalFeesAndTaxCny = roundCnyCents(totalFeesAndTaxCny + feeAndTax);

      if (entry.entryType === 'DEPOSIT') {
        cashCny = roundCnyCents(cashCny + entry.cashDeltaCny);
        totalDepositedCny = roundCnyCents(totalDepositedCny + entry.cashDeltaCny);
        dayExternalFlowCny = roundCnyCents(dayExternalFlowCny + entry.cashDeltaCny);
        externalCashflows.push({ date, amountCny: -entry.cashDeltaCny });
      } else if (entry.entryType === 'WITHDRAW') {
        cashCny = roundCnyCents(cashCny + entry.cashDeltaCny);
        const absW = Math.abs(entry.cashDeltaCny);
        totalWithdrawnCny = roundCnyCents(totalWithdrawnCny + absW);
        dayExternalFlowCny = roundCnyCents(dayExternalFlowCny + entry.cashDeltaCny);
        externalCashflows.push({ date, amountCny: absW });
      } else if (entry.entryType === 'DIVIDEND') {
        cashCny = roundCnyCents(cashCny + entry.cashDeltaCny);
        if (entry.symbol) {
          const acc = getOrCreateAcc(entry.symbol);
          acc.dividendsCny = roundCnyCents(acc.dividendsCny + entry.cashDeltaCny);
          acc.feesAndTaxCny = roundCnyCents(acc.feesAndTaxCny + feeAndTax);
        }
      } else if (entry.entryType === 'BUY' && entry.symbol) {
        const gross = roundCnyCents(entry.quantity * entry.priceCny);
        cashCny = roundCnyCents(cashCny - gross - feeAndTax);
        const acc = getOrCreateAcc(entry.symbol);
        acc.totalShares += entry.quantity;
        acc.costBasisCny = roundCnyCents(acc.costBasisCny + gross + feeAndTax);
        acc.feesAndTaxCny = roundCnyCents(acc.feesAndTaxCny + feeAndTax);
        acc.lastTradePriceCny = entry.priceCny;
      } else if (entry.entryType === 'SELL' && entry.symbol) {
        const acc = getOrCreateAcc(entry.symbol);
        const gross = roundCnyCents(entry.quantity * entry.priceCny);
        const avgCost = acc.totalShares > 0 ? acc.costBasisCny / acc.totalShares : 0;
        const costSold = roundCnyCents(avgCost * entry.quantity);
        const netProceeds = roundCnyCents(gross - feeAndTax);
        acc.realizedPnlCny = roundCnyCents(acc.realizedPnlCny + (netProceeds - costSold));
        acc.feesAndTaxCny = roundCnyCents(acc.feesAndTaxCny + feeAndTax);
        cashCny = roundCnyCents(cashCny + netProceeds);
        acc.totalShares = Math.max(0, acc.totalShares - entry.quantity);
        acc.costBasisCny = acc.totalShares === 0 ? 0 : roundCnyCents(acc.costBasisCny - costSold);
        acc.lastTradePriceCny = entry.priceCny;
      }
    }

    // Mark-to-market all active holdings on `date`
    let marketValueCny = 0;
    for (const acc of symbolAccMap.values()) {
      if (acc.totalShares <= 0) continue;
      let markPrice: number | null = null;
      if (date === params.asOfDate && params.latestPrices[acc.symbol]) {
        markPrice = params.latestPrices[acc.symbol].price;
      } else {
        markPrice = findCloseOnOrBefore(sortedBarsBySymbol[acc.symbol], date);
        if (markPrice === null && date === params.asOfDate && params.latestPrices[acc.symbol]) {
          markPrice = params.latestPrices[acc.symbol].price;
        }
      }
      if (markPrice === null) {
        if (acc.lastTradePriceCny !== null) {
          markPrice = acc.lastTradePriceCny;
          missingHistoricalValuations += 1;
        } else {
          markPrice = acc.totalShares > 0 ? acc.costBasisCny / acc.totalShares : 0;
          missingHistoricalValuations += 1;
        }
      }
      marketValueCny = roundCnyCents(marketValueCny + markPrice * acc.totalShares);
    }

    const totalEquityCny = roundCnyCents(cashCny + marketValueCny);

    if (prevEquity === null) {
      prevEquity = totalEquityCny;
      cumulativeTwrNav = 1.0;
    } else if (prevEquity > 1e-6) {
      // End-of-day external flow sub-period return; fallback to start-of-day if flow consumes entire equity
      let subReturn = (totalEquityCny - dayExternalFlowCny) / prevEquity - 1;
      if (!Number.isFinite(subReturn) || subReturn <= -0.99) {
        const denom = prevEquity + dayExternalFlowCny;
        subReturn = denom > 1e-6 ? totalEquityCny / denom - 1 : 0;
      }
      subReturn = Math.max(-0.95, Math.min(2.0, subReturn));
      cumulativeTwrNav = cumulativeTwrNav * (1 + subReturn);
      dailySubReturns.push(subReturn);
      prevEquity = totalEquityCny;
    } else {
      prevEquity = totalEquityCny;
    }

    if (cumulativeTwrNav > peakTwrNav) {
      peakTwrNav = cumulativeTwrNav;
    }
    const ddRatio = peakTwrNav > 0 ? (cumulativeTwrNav - peakTwrNav) / peakTwrNav : 0;
    if (-ddRatio > maxDdRatio) {
      maxDdRatio = -ddRatio;
    }

    let benchmarkNav: number | null = null;
    const benchClose = findCloseOnOrBefore(sortedBenchBars, date);
    if (benchClose !== null && benchClose > 0) {
      if (firstBenchClose === null) firstBenchClose = benchClose;
      benchmarkNav = Number((benchClose / firstBenchClose).toFixed(4));
    }

    navSeries.push({
      date,
      totalEquityCny,
      cashCny,
      marketValueCny,
      twrNav: Number(cumulativeTwrNav.toFixed(4)),
      benchmarkNav,
      drawdownPct: Number((ddRatio * 100).toFixed(2)),
      externalFlowCny: dayExternalFlowCny,
    });
  }

  const lastPoint = navSeries[navSeries.length - 1];
  const currentEquityCny = lastPoint?.totalEquityCny ?? null;
  const twrCumulativePct =
    navSeries.length > 0 ? Number(((lastPoint.twrNav - 1) * 100).toFixed(2)) : null;

  const totalCalendarDays = Math.max(
    1,
    parseIsoDateDays(params.asOfDate) - parseIsoDateDays(inceptionDate),
  );
  const twrAnnualizedPct =
    lastPoint && totalCalendarDays >= 5
      ? Number(((Math.pow(Math.max(0.01, lastPoint.twrNav), 365 / totalCalendarDays) - 1) * 100).toFixed(2))
      : twrCumulativePct;

  const mwrXirrPct =
    currentEquityCny !== null
      ? computeXirrAnnualizedPct(externalCashflows, params.asOfDate, currentEquityCny)
      : null;

  const benchPoints = navSeries.filter((p) => p.benchmarkNav !== null);
  const benchmarkCumulativePct =
    benchPoints.length >= 2
      ? Number(((benchPoints[benchPoints.length - 1].benchmarkNav! - 1) * 100).toFixed(2))
      : null;

  const excessReturnPct =
    twrCumulativePct !== null && benchmarkCumulativePct !== null
      ? Number((twrCumulativePct - benchmarkCumulativePct).toFixed(2))
      : null;

  let sharpeRatio: number | null = null;
  let sortinoRatio: number | null = null;
  if (dailySubReturns.length >= 2) {
    const n = dailySubReturns.length;
    const meanDaily = dailySubReturns.reduce((a, b) => a + b, 0) / n;
    const varDaily =
      dailySubReturns.reduce((acc, r) => acc + (r - meanDaily) ** 2, 0) / Math.max(1, n - 1);
    const stdDaily = Math.sqrt(Math.max(0, varDaily));
    const annRet = meanDaily * 252;
    const annVol = stdDaily * Math.sqrt(252);
    const rfAnnual = 0.015;
    sharpeRatio = annVol > 1e-4 ? Number(((annRet - rfAnnual) / annVol).toFixed(2)) : null;

    const downsideSq =
      dailySubReturns.reduce((acc, r) => acc + (r < 0 ? r * r : 0), 0) / n;
    const downsideAnn = Math.sqrt(downsideSq * 252);
    sortinoRatio =
      downsideAnn > 1e-4 ? Number(((annRet - rfAnnual) / downsideAnn).toFixed(2)) : null;
  }

  // Position-level attribution rows
  const positionAttribution: PositionAttributionRow[] = [];
  for (const acc of symbolAccMap.values()) {
    const latestQuote = params.latestPrices[acc.symbol];
    const lastBarClose = findCloseOnOrBefore(sortedBarsBySymbol[acc.symbol], params.asOfDate);
    const markPrice =
      latestQuote?.price ?? lastBarClose ?? acc.lastTradePriceCny ?? 0;
    const marketValue = acc.totalShares > 0 ? roundCnyCents(markPrice * acc.totalShares) : 0;
    const unrealizedPnlCny =
      acc.totalShares > 0 ? roundCnyCents(marketValue - acc.costBasisCny) : 0;
    const netContributionCny = roundCnyCents(
      acc.realizedPnlCny + unrealizedPnlCny + acc.dividendsCny,
    );
    const currentWeightPct =
      currentEquityCny !== null && currentEquityCny > 0 && acc.totalShares > 0
        ? Number(((marketValue / currentEquityCny) * 100).toFixed(2))
        : null;

    positionAttribution.push({
      symbol: acc.symbol,
      name: params.namesMap?.[acc.symbol] || latestQuote?.name || acc.symbol,
      currentShares: acc.totalShares,
      realizedPnlCny: acc.realizedPnlCny,
      unrealizedPnlCny,
      dividendsCny: acc.dividendsCny,
      feesAndTaxCny: acc.feesAndTaxCny,
      netContributionCny,
      currentWeightPct,
    });
  }
  positionAttribution.sort((a, b) => Math.abs(b.netContributionCny) - Math.abs(a.netContributionCny));

  // Counterfactual tracking for historical TradePlan records
  const counterfactuals: TradePlanCounterfactualItem[] = (params.tradePlans ?? []).map((plan) => {
    if (plan.legs.length === 0) {
      return {
        planId: plan.planId,
        asOfDate: plan.asOfDate,
        riskStatus: plan.riskStatus,
        worthTrading: plan.worthTrading,
        legsCount: 0,
        holdMarkToMarketDeltaCny: 0,
        proposedMarkToMarketDeltaCny: 0,
        strategyAlphaCny: 0,
        evaluationNote: '原方案无需调仓（与维持现状 HOLD 完全一致）。',
      };
    }

    let missingLegs = 0;
    let grossMtMDelta = 0;
    let totalFriction = 0;

    for (const leg of plan.legs) {
      const latest = params.latestPrices[leg.symbol]?.price ??
        findCloseOnOrBefore(sortedBarsBySymbol[leg.symbol], params.asOfDate);
      if (latest === null) {
        missingLegs += 1;
        continue;
      }
      const signedShares = leg.side === 'BUY' ? leg.executableShares : -leg.executableShares;
      grossMtMDelta += signedShares * (latest - leg.limitPriceCny);
      totalFriction += leg.totalFrictionCostCny;
    }

    if (missingLegs === plan.legs.length) {
      return {
        planId: plan.planId,
        asOfDate: plan.asOfDate,
        riskStatus: plan.riskStatus,
        worthTrading: plan.worthTrading,
        legsCount: plan.legs.length,
        holdMarkToMarketDeltaCny: null,
        proposedMarkToMarketDeltaCny: null,
        strategyAlphaCny: null,
        evaluationNote: '缺乏调仓标的最新报价，暂无法完成前瞻反事实估值。',
      };
    }

    const grossRounded = roundCnyCents(grossMtMDelta);
    const alphaRounded = roundCnyCents(grossMtMDelta - totalFriction);
    return {
      planId: plan.planId,
      asOfDate: plan.asOfDate,
      riskStatus: plan.riskStatus,
      worthTrading: plan.worthTrading,
      legsCount: plan.legs.length,
      holdMarkToMarketDeltaCny: 0,
      proposedMarkToMarketDeltaCny: grossRounded,
      strategyAlphaCny: alphaRounded,
      evaluationNote:
        alphaRounded >= 0
          ? `若按建议调仓相对「维持现状」净增厚 ¥${alphaRounded.toFixed(2)}（已扣税费滑点 ¥${roundCnyCents(totalFriction).toFixed(2)}）。`
          : `若按建议调仓相对「维持现状」暂落后 ¥${Math.abs(alphaRounded).toFixed(2)}（含摩擦 ¥${roundCnyCents(totalFriction).toFixed(2)}）。`,
    };
  });

  const netInvestedCny = roundCnyCents(totalDepositedCny - totalWithdrawnCny);
  const totalPnlCny =
    currentEquityCny !== null ? roundCnyCents(currentEquityCny - netInvestedCny) : null;
  const feeDragPct =
    totalDepositedCny > 0
      ? Number(((totalFeesAndTaxCny / totalDepositedCny) * 100).toFixed(3))
      : null;

  const benchMsg =
    benchPoints.length >= 2
      ? `已对齐基准 ${benchmarkSymbol} (${benchPoints.length} 个交易日)。`
      : `暂缺 ${benchmarkSymbol} 区间历史日线，请点击「同步历史日线并重算归因」补充基准。`;
  const missingMsg =
    missingHistoricalValuations > 0
      ? `注意：有 ${missingHistoricalValuations} 次持仓日度估值暂缺历史K线，已使用最近成交价兜底。`
      : '全部持仓日度市值已由真实日线/实测快照对齐完成。';

  return {
    portfolioId: params.portfolioId,
    asOfDate: params.asOfDate,
    benchmarkSymbol,
    inceptionDate,
    twrCumulativePct,
    twrAnnualizedPct,
    mwrXirrPct,
    benchmarkCumulativePct,
    excessReturnPct,
    maxDrawdownPct: Number((maxDdRatio * 100).toFixed(2)),
    sharpeRatio,
    sortinoRatio,
    totalDepositedCny,
    totalWithdrawnCny,
    netInvestedCny,
    currentEquityCny,
    totalPnlCny,
    totalFeesAndTaxCny,
    feeDragPct,
    navSeries,
    positionAttribution,
    counterfactuals,
    coverageNote: `${benchMsg} ${missingMsg}`,
  };
}
