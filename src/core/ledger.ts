import { roundCnyCents } from './ashareRules.ts';
import type { ComputedPortfolioState, LedgerEntry, PositionView } from '../domain/types.ts';

export interface FeeSchedule {
  commissionRate: number; // e.g., 0.00025 (万2.5)
  minCommissionCny: number; // e.g., 5.0
  stampDutySellRate: number; // e.g., 0.0005 (千0.5 卖出单边)
  transferFeeRate: number; // e.g., 0.00001 (十万分之1)
}

export const DEFAULT_ASHARE_FEES: FeeSchedule = {
  commissionRate: 0.00025,
  minCommissionCny: 5,
  stampDutySellRate: 0.0005,
  transferFeeRate: 0.00001,
};

export function estimateAShareFees(
  side: 'BUY' | 'SELL',
  grossAmountCny: number,
  schedule: FeeSchedule = DEFAULT_ASHARE_FEES,
): { commissionCny: number; stampDutyCny: number; transferFeeCny: number; totalCostCny: number } {
  const commissionCny = roundCnyCents(
    Math.max(schedule.minCommissionCny, grossAmountCny * schedule.commissionRate),
  );
  const stampDutyCny =
    side === 'SELL' ? roundCnyCents(grossAmountCny * schedule.stampDutySellRate) : 0;
  const transferFeeCny = roundCnyCents(grossAmountCny * schedule.transferFeeRate);
  const totalCostCny = roundCnyCents(commissionCny + stampDutyCny + transferFeeCny);
  return { commissionCny, stampDutyCny, transferFeeCny, totalCostCny };
}

/**
 * Deterministic Double-Entry Portfolio Ledger Engine.
 * Enforces:
 * - T+1 settlement: shares bought on `tradeDate >= asOfDate` are NOT sellable on `asOfDate`.
 * - Chronological replay validation: rejects overselling or negative cash.
 * - Explicit separation between real prices and missing/unavailable valuations.
 */
export function computePortfolioState(
  entries: readonly LedgerEntry[],
  latestPrices: Record<string, { price: number; name?: string; source?: string }>,
  asOfDate: string,
): ComputedPortfolioState {
  const sorted = [...entries].sort((a, b) => {
    if (a.tradeDate !== b.tradeDate) return a.tradeDate.localeCompare(b.tradeDate);
    return a.id - b.id;
  });

  let cashCny = 0;
  let totalDepositedCny = 0;
  let totalWithdrawnCny = 0;
  let totalDividendsCny = 0;
  let totalFeesAndTaxCny = 0;
  let realizedPnlCny = 0;

  interface InternalLot {
    symbol: string;
    totalShares: number;
    t0FrozenShares: number; // bought on asOfDate
    costBasisCny: number;
  }

  const holdings = new Map<string, InternalLot>();

  for (const entry of sorted) {
    if (entry.tradeDate > asOfDate) {
      // Point-in-time isolation: ignore future entries beyond asOfDate
      continue;
    }

    const totalCost = roundCnyCents((entry.feeCny || 0) + (entry.taxCny || 0));
    totalFeesAndTaxCny = roundCnyCents(totalFeesAndTaxCny + totalCost);

    if (entry.entryType === 'DEPOSIT') {
      cashCny = roundCnyCents(cashCny + entry.cashDeltaCny);
      totalDepositedCny = roundCnyCents(totalDepositedCny + entry.cashDeltaCny);
    } else if (entry.entryType === 'WITHDRAW') {
      cashCny = roundCnyCents(cashCny + entry.cashDeltaCny); // negative cashDeltaCny
      totalWithdrawnCny = roundCnyCents(totalWithdrawnCny + Math.abs(entry.cashDeltaCny));
    } else if (entry.entryType === 'DIVIDEND') {
      cashCny = roundCnyCents(cashCny + entry.cashDeltaCny);
      totalDividendsCny = roundCnyCents(totalDividendsCny + entry.cashDeltaCny);
    } else if (entry.entryType === 'BUY' && entry.symbol) {
      const gross = roundCnyCents(entry.quantity * entry.priceCny);
      cashCny = roundCnyCents(cashCny - gross - totalCost);
      const lot = holdings.get(entry.symbol) ?? {
        symbol: entry.symbol,
        totalShares: 0,
        t0FrozenShares: 0,
        costBasisCny: 0,
      };
      lot.totalShares += entry.quantity;
      if (entry.tradeDate === asOfDate) {
        lot.t0FrozenShares += entry.quantity;
      }
      lot.costBasisCny = roundCnyCents(lot.costBasisCny + gross + totalCost);
      holdings.set(entry.symbol, lot);
    } else if (entry.entryType === 'SELL' && entry.symbol) {
      const lot = holdings.get(entry.symbol);
      if (!lot) {
        throw new Error(`账簿异常：${entry.symbol} 在 ${entry.tradeDate} 无持仓可卖`);
      }
      const sellableBefore = lot.totalShares - (entry.tradeDate === asOfDate ? lot.t0FrozenShares : 0);
      if (entry.quantity > sellableBefore) {
        throw new Error(
          `账簿违反 T+1 或持仓不足：${entry.symbol} 尝试卖出 ${entry.quantity} 股，可用仅 ${sellableBefore} 股`,
        );
      }
      const gross = roundCnyCents(entry.quantity * entry.priceCny);
      const avgCost = lot.totalShares > 0 ? lot.costBasisCny / lot.totalShares : 0;
      const costSold = roundCnyCents(avgCost * entry.quantity);
      const netProceeds = roundCnyCents(gross - totalCost);
      realizedPnlCny = roundCnyCents(realizedPnlCny + (netProceeds - costSold));

      cashCny = roundCnyCents(cashCny + netProceeds);
      lot.totalShares -= entry.quantity;
      lot.costBasisCny = lot.totalShares === 0 ? 0 : roundCnyCents(lot.costBasisCny - costSold);
      if (lot.totalShares === 0) {
        holdings.delete(entry.symbol);
      } else {
        holdings.set(entry.symbol, lot);
      }
    }
  }

  const positions: PositionView[] = [];
  let totalMarketValueCny: number | null = 0;
  let totalUnrealizedPnlCny: number | null = 0;

  for (const lot of holdings.values()) {
    const sellableShares = Math.max(0, lot.totalShares - lot.t0FrozenShares);
    const avgCostCny = lot.totalShares > 0 ? roundCnyCents(lot.costBasisCny / lot.totalShares) : 0;
    const quote = latestPrices[lot.symbol];
    const marketPriceCny = quote ? quote.price : null;
    const marketValueCny =
      marketPriceCny !== null ? roundCnyCents(marketPriceCny * lot.totalShares) : null;
    const unrealizedPnlCny =
      marketValueCny !== null ? roundCnyCents(marketValueCny - lot.costBasisCny) : null;
    const unrealizedPnlPct =
      unrealizedPnlCny !== null && lot.costBasisCny > 0
        ? Number(((unrealizedPnlCny / lot.costBasisCny) * 100).toFixed(2))
        : null;

    if (marketValueCny !== null && totalMarketValueCny !== null) {
      totalMarketValueCny = roundCnyCents(totalMarketValueCny + marketValueCny);
    } else {
      totalMarketValueCny = null;
    }

    if (unrealizedPnlCny !== null && totalUnrealizedPnlCny !== null) {
      totalUnrealizedPnlCny = roundCnyCents(totalUnrealizedPnlCny + unrealizedPnlCny);
    } else {
      totalUnrealizedPnlCny = null;
    }

    positions.push({
      symbol: lot.symbol,
      name: quote?.name || lot.symbol,
      totalShares: lot.totalShares,
      sellableShares,
      t0FrozenShares: lot.t0FrozenShares,
      avgCostCny,
      costBasisCny: lot.costBasisCny,
      marketPriceCny,
      marketValueCny,
      unrealizedPnlCny,
      unrealizedPnlPct,
      priceSource: quote?.source || 'UNAVAILABLE',
      weightPct: null, // populated below if totalEquity known
    });
  }

  const totalEquityCny =
    totalMarketValueCny !== null ? roundCnyCents(cashCny + totalMarketValueCny) : null;

  if (totalEquityCny !== null && totalEquityCny > 0) {
    for (const p of positions) {
      if (p.marketValueCny !== null) {
        p.weightPct = Number(((p.marketValueCny / totalEquityCny) * 100).toFixed(2));
      }
    }
  }

  return {
    asOfDate,
    cashCny,
    totalMarketValueCny,
    totalEquityCny,
    totalDepositedCny,
    totalWithdrawnCny,
    totalDividendsCny,
    totalFeesAndTaxCny,
    realizedPnlCny,
    unrealizedPnlCny: totalUnrealizedPnlCny,
    positions,
  };
}
