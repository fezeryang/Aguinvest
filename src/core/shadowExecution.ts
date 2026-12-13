import { roundCnyCents } from './ashareRules.ts';
import type {
  ExecutionAttributionSummary,
  OrderSide,
  ShadowOrderRecord,
  ShadowOrderStatus,
  WindowsQmtChecklistItem,
} from '../domain/types.ts';

const ALLOWED_TRANSITIONS: Record<ShadowOrderStatus, ShadowOrderStatus[]> = {
  PENDING_RISK: ['SUBMITTED', 'RISK_REJECTED'],
  SUBMITTED: ['PARTIAL_FILLED', 'FILLED', 'UNKNOWN_PENDING', 'CANCELED', 'RISK_REJECTED'],
  PARTIAL_FILLED: ['PARTIAL_FILLED', 'FILLED', 'UNKNOWN_PENDING', 'CANCELED'],
  UNKNOWN_PENDING: ['PARTIAL_FILLED', 'FILLED', 'CANCELED', 'RISK_REJECTED'],
  FILLED: [],
  CANCELED: [],
  RISK_REJECTED: [],
};

export function canTransitionShadowOrder(
  from: ShadowOrderStatus,
  to: ShadowOrderStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function isTerminalShadowOrderStatus(status: ShadowOrderStatus): boolean {
  return status === 'FILLED' || status === 'CANCELED' || status === 'RISK_REJECTED';
}

/**
 * Compute simulated fill price with adverse slippage in bps (BUY fills higher, SELL fills lower),
 * rounded cleanly to A-share 0.01 CNY tick.
 */
export function computeSimulatedFillPrice(
  side: OrderSide,
  limitPriceCny: number,
  slippageBps: number,
): number {
  const safeSlippage = Math.max(-50, Math.min(200, slippageBps));
  const multiplier = side === 'BUY' ? 1 + safeSlippage / 10000 : 1 - safeSlippage / 10000;
  return Math.max(0.01, roundCnyCents(limitPriceCny * multiplier));
}

/**
 * Compute realized adverse slippage vs limit price in basis points & CNY cost.
 * Positive bps/cost = unfavorable execution compared to limit price.
 */
export function computeSlippageAttribution(params: {
  side: OrderSide;
  limitPriceCny: number;
  avgFillPriceCny: number;
  filledShares: number;
}): { slippageBps: number; slippageCostCny: number } {
  const { side, limitPriceCny, avgFillPriceCny, filledShares } = params;
  if (filledShares <= 0 || limitPriceCny <= 0) {
    return { slippageBps: 0, slippageCostCny: 0 };
  }
  const perShareAdverse =
    side === 'BUY' ? avgFillPriceCny - limitPriceCny : limitPriceCny - avgFillPriceCny;
  const slippageCostCny = roundCnyCents(perShareAdverse * filledShares);
  const slippageBps = Number(((perShareAdverse / limitPriceCny) * 10000).toFixed(2));
  return { slippageBps, slippageCostCny };
}

export function computeWeightedAvgFillPrice(
  prevFilledShares: number,
  prevAvgPrice: number | null,
  newDeltaShares: number,
  newFillPrice: number,
): number {
  const totalShares = prevFilledShares + newDeltaShares;
  if (totalShares <= 0) return newFillPrice;
  const prevNotional = prevFilledShares * (prevAvgPrice ?? 0);
  const newNotional = newDeltaShares * newFillPrice;
  return roundCnyCents((prevNotional + newNotional) / totalShares);
}

export function summarizeExecutionAttribution(
  orders: readonly ShadowOrderRecord[],
): ExecutionAttributionSummary {
  let activeOpenOrders = 0;
  let filledOrPartialOrders = 0;
  let rejectedOrders = 0;
  let canceledOrders = 0;
  let unknownPendingOrders = 0;
  let totalExecutedGrossCny = 0;
  let totalFeeAndTaxCny = 0;
  let totalSlippageCostCny = 0;
  let slippageDenominatorCny = 0;

  for (const order of orders) {
    if (order.status === 'SUBMITTED') activeOpenOrders += 1;
    if (order.status === 'UNKNOWN_PENDING') {
      activeOpenOrders += 1;
      unknownPendingOrders += 1;
    }
    if (order.status === 'PARTIAL_FILLED') {
      activeOpenOrders += 1;
      filledOrPartialOrders += 1;
    }
    if (order.status === 'FILLED') {
      filledOrPartialOrders += 1;
    }
    if (order.status === 'RISK_REJECTED') rejectedOrders += 1;
    if (order.status === 'CANCELED') canceledOrders += 1;

    if (order.filledShares > 0 && order.avgFillPriceCny !== null) {
      const gross = roundCnyCents(order.filledShares * order.avgFillPriceCny);
      totalExecutedGrossCny = roundCnyCents(totalExecutedGrossCny + gross);
      totalFeeAndTaxCny = roundCnyCents(totalFeeAndTaxCny + order.feeCny + order.taxCny);
      totalSlippageCostCny = roundCnyCents(totalSlippageCostCny + order.slippageCostCny);
      slippageDenominatorCny += order.filledShares * order.limitPriceCny;
    }
  }

  const weightedAvgSlippageBps =
    slippageDenominatorCny > 0
      ? Number(((totalSlippageCostCny / slippageDenominatorCny) * 10000).toFixed(2))
      : null;

  return {
    totalOrders: orders.length,
    activeOpenOrders,
    filledOrPartialOrders,
    rejectedOrders,
    canceledOrders,
    unknownPendingOrders,
    totalExecutedGrossCny,
    totalFeeAndTaxCny,
    totalSlippageCostCny,
    weightedAvgSlippageBps,
  };
}

export function getWindowsQmtReadinessChecklist(): WindowsQmtChecklistItem[] {
  return [
    {
      id: 'CHK-01',
      category: 'RISK',
      title: '独立事前风控门 + 全局急停开关 (Kill Switch)',
      status: 'READY_IN_SANDBOX',
      detail: 'T+1/整百股/涨跌停/单票黑线/缺失行情拒单与急停秒级阻断已在影子 OMS 实测验证通过。',
    },
    {
      id: 'CHK-02',
      category: 'EXECUTION',
      title: 'clientOrderId 幂等防重与未知挂起状态机对账',
      status: 'READY_IN_SANDBOX',
      detail: '重复委托只返回原单、UNKNOWN_PENDING 断线恢复及部分成交撤单账簿回写已通过 7 项混沌演练。',
    },
    {
      id: 'CHK-03',
      category: 'SIDECAR',
      title: 'Windows 本机 Python 侧车 (DuckDB / AKShare / XtQuant)',
      status: 'BLOCKED_USER_ENV',
      detail: '当前云端 Linux 容器无 pip3 且无 MiniQMT 客户端，需在用户 Windows 本机安装联调（对应 M0-08）。',
    },
    {
      id: 'CHK-04',
      category: 'BROKER',
      title: '券商账户资格核验、QMT 只读/交易授权与 M6 书面签认',
      status: 'BLOCKED_USER_ENV',
      detail: '实盘路由器保持物理禁用 (DISABLED_PLAN_ONLY)；等待用户书面确认券商账号与风控限额（对应 M1-06 / G6）。',
    },
  ];
}
