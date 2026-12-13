import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeDcfAndSensitivityValuation,
  filterPitFinancialStatements,
  parseEastmoneyFinancialStatements,
} from './financialModel.ts';

test('computeDcfAndSensitivityValuation passes known-answer math checks and sensitivity grid', () => {
  // Known-answer textbook check:
  // Base FCF = 100, growth = 0%, WACC = 10%, terminal growth = 0%, years = 5, netCash = 0, shares = 10
  // Constant perpetuity PV = 100 / 0.10 = 1000 => perShare = 100.00!
  const result = computeDcfAndSensitivityValuation({
    symbol: '600519.SH',
    currentPriceCny: 80,
    baseFcfCny: 100,
    netCashCny: 0,
    sharesOutstanding: 10,
    fcfGrowthRatePct: 0,
    waccPct: 10,
    terminalGrowthPct: 0,
    projectionYears: 5,
    latestEpsCny: 10,
    latestBpsCny: 40,
  });

  assert.equal(result.enterpriseValueCny, 1000);
  assert.equal(result.equityValueCny, 1000);
  assert.equal(result.intrinsicValuePerShareCny, 100);
  assert.equal(result.marginOfSafetyPct, 20);
  assert.equal(result.mathChecks.pvSumMatchesEv, true);
  assert.equal(result.mathChecks.evToEquityConsistent, true);
  assert.equal(result.mathChecks.terminalConditionValid, true);
  assert.equal(result.relativeMultiples.peStaticOrTtm, 8);
  assert.equal(result.relativeMultiples.pbMrq, 2);
  assert.equal(result.sensitivityGrid.length, 25);

  // Rejects WACC <= terminalGrowth
  assert.throws(() =>
    computeDcfAndSensitivityValuation({
      symbol: '600519.SH',
      currentPriceCny: 80,
      baseFcfCny: 100,
      netCashCny: 0,
      sharesOutstanding: 10,
      fcfGrowthRatePct: 5,
      waccPct: 3,
      terminalGrowthPct: 3,
      projectionYears: 5,
    }),
  );
});

test('parseEastmoneyFinancialStatements aligns three statements and enforces PIT disclosedDate', () => {
  const parsed = parseEastmoneyFinancialStatements({
    symbol: '600519.SH',
    zyzbJson: {
      data: [
        {
          SECURITY_NAME_ABBR: '贵州茅台',
          REPORT_DATE: '2025-12-31 00:00:00',
          REPORT_DATE_NAME: '2025年报',
          NOTICE_DATE: '2026-04-17 00:00:00',
          EPSJB: 70,
          BPS: 200,
          ROEJQ: 35,
          XSMLL: 91.5,
          XSJLL: 52.0,
          ZCFZL: 16.4,
        },
      ],
    },
    incomeJson: {
      result: {
        data: [
          {
            REPORT_DATE: '2025-12-31 00:00:00',
            NOTICE_DATE: '2026-04-17 00:00:00',
            TOTAL_OPERATE_INCOME: 180000000000,
            OPERATE_COST: 15000000000,
            PARENT_NETPROFIT: 88000000000,
            DEDUCT_PARENT_NETPROFIT: 87900000000,
          },
        ],
      },
    },
    balanceJson: {
      result: {
        data: [
          {
            REPORT_DATE: '2025-12-31 00:00:00',
            NOTICE_DATE: '2026-10-31 00:00:00',
            TOTAL_ASSETS: 300000000000,
            TOTAL_LIABILITIES: 50000000000,
            TOTAL_EQUITY: 250000000000,
            MONETARYFUNDS: 60000000000,
          },
        ],
      },
    },
    cashflowJson: {
      result: {
        data: [
          {
            REPORT_DATE: '2025-12-31 00:00:00',
            NOTICE_DATE: '2026-04-17 00:00:00',
            NETCASH_OPERATE: 92000000000,
            CONSTRUCT_LONG_ASSET: 3000000000,
          },
        ],
      },
    },
  });

  assert.equal(parsed.length, 1);
  const r = parsed[0];
  assert.equal(r.reportDate, '2025-12-31');
  assert.equal(r.disclosedDate, '2026-04-17');
  assert.equal(r.revisedDate, '2026-10-31');
  assert.equal(r.balanceIdentityDiffCny, 0);
  assert.equal(r.freeCashFlowCny, 89000000000);

  // Before 2026-04-17, 2025 annual report MUST NOT leak in PIT query!
  assert.equal(filterPitFinancialStatements(parsed, '2026-02-01').length, 0);
  assert.equal(filterPitFinancialStatements(parsed, '2026-04-17').length, 1);
});
