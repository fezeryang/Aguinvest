import { roundCnyCents } from './ashareRules.ts';
import type {
  DcfAssumptionInput,
  DcfSensitivityCell,
  DcfValuationResult,
  DcfYearProjection,
  FinancialStatementRecord,
} from '../domain/types.ts';

function toNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function toIsoDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim());
  return m ? m[1] : null;
}

/**
 * Parse and align Eastmoney F10 ZYZB + Datacenter Income / Balance / Cashflow JSON
 * by REPORT_DATE while preserving strict PIT disclosure date (NOTICE_DATE).
 */
export function parseEastmoneyFinancialStatements(params: {
  symbol: string;
  zyzbJson: unknown;
  incomeJson: unknown;
  balanceJson: unknown;
  cashflowJson: unknown;
}): FinancialStatementRecord[] {
  const getRows = (payload: unknown): Array<Record<string, unknown>> => {
    if (!payload || typeof payload !== 'object') return [];
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.data)) return obj.data as Array<Record<string, unknown>>;
    const res = obj.result as Record<string, unknown> | undefined;
    if (res && Array.isArray(res.data)) return res.data as Array<Record<string, unknown>>;
    return [];
  };

  const zyzbRows = getRows(params.zyzbJson);
  const incomeRows = getRows(params.incomeJson);
  const balanceRows = getRows(params.balanceJson);
  const cashflowRows = getRows(params.cashflowJson);

  const byDate = new Map<
    string,
    {
      zyzb?: Record<string, unknown>;
      income?: Record<string, unknown>;
      balance?: Record<string, unknown>;
      cashflow?: Record<string, unknown>;
    }
  >();

  const attach = (
    rows: Array<Record<string, unknown>>,
    key: 'zyzb' | 'income' | 'balance' | 'cashflow',
  ) => {
    for (const r of rows) {
      const rd = toIsoDate(r.REPORT_DATE);
      if (!rd) continue;
      const bucket = byDate.get(rd) ?? {};
      if (!bucket[key]) bucket[key] = r;
      byDate.set(rd, bucket);
    }
  };

  attach(zyzbRows, 'zyzb');
  attach(incomeRows, 'income');
  attach(balanceRows, 'balance');
  attach(cashflowRows, 'cashflow');

  const records: FinancialStatementRecord[] = [];
  const sortedDates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a));

  for (const reportDate of sortedDates) {
    const b = byDate.get(reportDate)!;
    const z = b.zyzb;
    const inc = b.income;
    const bal = b.balance;
    const cf = b.cashflow;

    const secName =
      String(
        z?.SECURITY_NAME_ABBR ??
          inc?.SECURITY_NAME_ABBR ??
          bal?.SECURITY_NAME_ABBR ??
          cf?.SECURITY_NAME_ABBR ??
          params.symbol,
      );

    // Strictly take earliest known NOTICE_DATE from ZYZB or Income as initial PIT disclosure,
    // and track later dates as revisedDate.
    const noticeCandidates = [
      toIsoDate(z?.NOTICE_DATE),
      toIsoDate(inc?.NOTICE_DATE),
      toIsoDate(bal?.NOTICE_DATE),
      toIsoDate(cf?.NOTICE_DATE),
    ].filter((x): x is string => Boolean(x));
    noticeCandidates.sort();

    const disclosedDate = noticeCandidates[0] ?? reportDate;
    const latestNotice = noticeCandidates[noticeCandidates.length - 1] ?? null;
    const updateDate = toIsoDate(z?.UPDATE_DATE);
    const revisedDate =
      updateDate && updateDate > disclosedDate
        ? updateDate
        : latestNotice && latestNotice > disclosedDate
          ? latestNotice
          : null;

    const totalOperateIncomeCny =
      toNum(inc?.TOTAL_OPERATE_INCOME) ?? toNum(z?.TOTALOPERATEREVE);
    const operateCostCny = toNum(inc?.OPERATE_COST);
    const parentNetProfitCny =
      toNum(inc?.PARENT_NETPROFIT) ?? toNum(z?.PARENTNETPROFIT);
    const deductNetProfitCny =
      toNum(inc?.DEDUCT_PARENT_NETPROFIT) ?? toNum(z?.KCFJCXSYJLR);

    const grossMarginPct =
      toNum(z?.XSMLL) ??
      (totalOperateIncomeCny && operateCostCny !== null && totalOperateIncomeCny > 0
        ? Number((((totalOperateIncomeCny - operateCostCny) / totalOperateIncomeCny) * 100).toFixed(2))
        : null);
    const netMarginPct =
      toNum(z?.XSJLL) ??
      (totalOperateIncomeCny && parentNetProfitCny !== null && totalOperateIncomeCny > 0
        ? Number(((parentNetProfitCny / totalOperateIncomeCny) * 100).toFixed(2))
        : null);

    const totalAssetsCny = toNum(bal?.TOTAL_ASSETS);
    const totalLiabilitiesCny = toNum(bal?.TOTAL_LIABILITIES);
    const totalEquityCny = toNum(bal?.TOTAL_EQUITY);
    const monetaryFundsCny = toNum(bal?.MONETARYFUNDS);
    const accountsReceivableCny = toNum(bal?.ACCOUNTS_RECE);
    const inventoryCny = toNum(bal?.INVENTORY);
    const accountsPayableCny = toNum(bal?.ACCOUNTS_PAYABLE);
    const debtToAssetPct =
      toNum(z?.ZCFZL) ??
      toNum(bal?.DEBT_ASSET_RATIO) ??
      (totalAssetsCny && totalLiabilitiesCny !== null && totalAssetsCny > 0
        ? Number(((totalLiabilitiesCny / totalAssetsCny) * 100).toFixed(2))
        : null);

    const balanceIdentityDiffCny =
      totalAssetsCny !== null && totalLiabilitiesCny !== null && totalEquityCny !== null
        ? roundCnyCents(totalAssetsCny - (totalLiabilitiesCny + totalEquityCny))
        : null;

    const operatingCashFlowCny = toNum(cf?.NETCASH_OPERATE);
    const capexCny = toNum(cf?.CONSTRUCT_LONG_ASSET);
    const freeCashFlowCny =
      operatingCashFlowCny !== null && capexCny !== null
        ? roundCnyCents(operatingCashFlowCny - Math.abs(capexCny))
        : operatingCashFlowCny;

    const investingCashFlowCny = toNum(cf?.NETCASH_INVEST);
    const financingCashFlowCny = toNum(cf?.NETCASH_FINANCE);

    const epsCny = toNum(z?.EPSJB);
    const bpsCny = toNum(z?.BPS);
    const roePct = toNum(z?.ROEJQ);

    const assetTurnover =
      totalOperateIncomeCny && totalAssetsCny && totalAssetsCny > 0
        ? Number((totalOperateIncomeCny / totalAssetsCny).toFixed(4))
        : null;
    const equityMultiplier =
      toNum(z?.QYCS) ??
      (totalAssetsCny && totalEquityCny && totalEquityCny > 0
        ? Number((totalAssetsCny / totalEquityCny).toFixed(4))
        : null);

    const estimatedShares =
      totalEquityCny && bpsCny && bpsCny > 0
        ? Math.round(totalEquityCny / bpsCny)
        : parentNetProfitCny && epsCny && Math.abs(epsCny) > 0.01
          ? Math.round(parentNetProfitCny / epsCny)
          : null;

    const reportName =
      typeof z?.REPORT_DATE_NAME === 'string' && z.REPORT_DATE_NAME
        ? z.REPORT_DATE_NAME
        : reportDate.endsWith('-12-31')
          ? `${reportDate.slice(0, 4)}年报`
          : reportDate.endsWith('-09-30')
            ? `${reportDate.slice(0, 4)}三季报`
            : reportDate.endsWith('-06-30')
              ? `${reportDate.slice(0, 4)}中报`
              : `${reportDate.slice(0, 4)}一季报`;

    records.push({
      symbol: params.symbol,
      secName,
      reportDate,
      reportName,
      disclosedDate,
      revisedDate,
      origin: 'REAL_PUBLIC_PROBE',
      source: '东方财富财务三表 (Datacenter)',
      totalOperateIncomeCny,
      operateCostCny,
      parentNetProfitCny,
      deductNetProfitCny,
      grossMarginPct,
      netMarginPct,
      totalAssetsCny,
      totalLiabilitiesCny,
      totalEquityCny,
      monetaryFundsCny,
      accountsReceivableCny,
      inventoryCny,
      accountsPayableCny,
      debtToAssetPct,
      balanceIdentityDiffCny,
      operatingCashFlowCny,
      capexCny,
      freeCashFlowCny,
      investingCashFlowCny,
      financingCashFlowCny,
      epsCny,
      bpsCny,
      roePct,
      assetTurnover,
      equityMultiplier,
      estimatedShares,
    });
  }

  return records;
}

/**
 * Strictly Point-in-Time financial statement filter:
 * requires disclosedDate <= asOfDate (never leaks future reports).
 */
export function filterPitFinancialStatements(
  records: readonly FinancialStatementRecord[],
  asOfDate: string,
): FinancialStatementRecord[] {
  return records.filter((r) => r.disclosedDate <= asOfDate);
}

/**
 * Pure deterministic Two-Stage DCF + 5x5 Sensitivity Grid + Mathematical Verification.
 */
export function computeDcfAndSensitivityValuation(
  input: DcfAssumptionInput,
): DcfValuationResult {
  if (!Number.isFinite(input.sharesOutstanding) || input.sharesOutstanding <= 0) {
    throw new Error('总股本必须大于 0');
  }
  if (!Number.isFinite(input.projectionYears) || input.projectionYears < 1 || input.projectionYears > 10) {
    throw new Error('预测年数须在 1 至 10 年之间');
  }
  if (input.waccPct <= input.terminalGrowthPct + 0.2) {
    throw new Error('WACC 折现率必须至少高于永续增长率 0.20 个百分点，防止 Gordon 公式发散');
  }

  const runDcfCore = (waccPct: number, gPct: number) => {
    const r = waccPct / 100;
    const gTerm = gPct / 100;
    const stageGrowth = input.fcfGrowthRatePct / 100;
    const years: DcfYearProjection[] = [];
    let currentFcf = input.baseFcfCny;
    let pvStage = 0;

    for (let yr = 1; yr <= input.projectionYears; yr++) {
      currentFcf = currentFcf * (1 + stageGrowth);
      const discountFactor = 1 / Math.pow(1 + r, yr);
      const pv = currentFcf * discountFactor;
      pvStage += pv;
      years.push({
        year: yr,
        projectedFcfCny: roundCnyCents(currentFcf),
        discountFactor: Number(discountFactor.toFixed(6)),
        presentValueCny: roundCnyCents(pv),
      });
    }

    const terminalFcf = currentFcf * (1 + gTerm);
    const terminalValueUndiscounted = terminalFcf / (r - gTerm);
    const pvTerminal = terminalValueUndiscounted / Math.pow(1 + r, input.projectionYears);
    const ev = pvStage + pvTerminal;
    const equityVal = ev + input.netCashCny;
    const perShare = roundCnyCents(equityVal / input.sharesOutstanding);

    return {
      years,
      pvStage: roundCnyCents(pvStage),
      pvTerminal: roundCnyCents(pvTerminal),
      ev: roundCnyCents(ev),
      equityVal: roundCnyCents(equityVal),
      perShare,
    };
  };

  const base = runDcfCore(input.waccPct, input.terminalGrowthPct);
  const marginOfSafetyPct =
    input.currentPriceCny && input.currentPriceCny > 0 && base.perShare > 0
      ? Number((((base.perShare - input.currentPriceCny) / base.perShare) * 100).toFixed(2))
      : null;

  const waccSteps = [-1.0, -0.5, 0, 0.5, 1.0].map((d) =>
    Number((input.waccPct + d).toFixed(2)),
  );
  const gSteps = [-1.0, -0.5, 0, 0.5, 1.0].map((d) =>
    Number((input.terminalGrowthPct + d).toFixed(2)),
  );

  const sensitivityGrid: DcfSensitivityCell[] = [];
  for (const w of waccSteps) {
    for (const g of gSteps) {
      if (w <= g + 0.1) continue;
      const cell = runDcfCore(w, g);
      const upsidePct =
        input.currentPriceCny && input.currentPriceCny > 0
          ? Number((((cell.perShare - input.currentPriceCny) / input.currentPriceCny) * 100).toFixed(2))
          : null;
      sensitivityGrid.push({
        waccPct: w,
        terminalGrowthPct: g,
        intrinsicValuePerShareCny: cell.perShare,
        upsidePct,
      });
    }
  }

  const marketCapCny =
    input.currentPriceCny && input.currentPriceCny > 0
      ? input.currentPriceCny * input.sharesOutstanding
      : null;

  const peStaticOrTtm =
    input.currentPriceCny && input.latestEpsCny && input.latestEpsCny > 0
      ? Number((input.currentPriceCny / input.latestEpsCny).toFixed(2))
      : null;
  const pbMrq =
    input.currentPriceCny && input.latestBpsCny && input.latestBpsCny > 0
      ? Number((input.currentPriceCny / input.latestBpsCny).toFixed(2))
      : null;
  const fcfYieldPct =
    marketCapCny && marketCapCny > 0
      ? Number(((input.baseFcfCny / marketCapCny) * 100).toFixed(2))
      : null;
  const evToFcf =
    marketCapCny && input.baseFcfCny > 0
      ? Number(((marketCapCny - input.netCashCny) / input.baseFcfCny).toFixed(2))
      : null;

  const terminalValueSharePct =
    base.ev !== 0 ? Number(((base.pvTerminal / base.ev) * 100).toFixed(2)) : 0;

  return {
    symbol: input.symbol,
    enterpriseValueCny: base.ev,
    equityValueCny: base.equityVal,
    intrinsicValuePerShareCny: base.perShare,
    currentPriceCny: input.currentPriceCny,
    marginOfSafetyPct,
    pvOfStageFcfCny: base.pvStage,
    pvOfTerminalValueCny: base.pvTerminal,
    terminalValueSharePct,
    projectedYears: base.years,
    sensitivityGrid,
    relativeMultiples: {
      peStaticOrTtm,
      pbMrq,
      fcfYieldPct,
      evToFcf,
    },
    mathChecks: {
      pvSumMatchesEv: Math.abs(base.pvStage + base.pvTerminal - base.ev) <= 1.0,
      evToEquityConsistent: Math.abs(base.ev + input.netCashCny - base.equityVal) <= 1.0,
      terminalConditionValid: input.waccPct > input.terminalGrowthPct,
    },
  };
}
