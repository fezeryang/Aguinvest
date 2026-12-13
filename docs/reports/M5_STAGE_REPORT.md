# M5_STAGE_REPORT.md — Investment OS M5 阶段交付报告

> 交付时间：2026-12-10  
> 版本基线：`v0.6.0-m5`  
> 当前门禁状态：**G0–G5 已验证通过；G6 实盘发布门禁物理锁定 `DISABLED_PLAN_ONLY`**

## 1. 阶段完成摘要

M5 阶段围绕「**组合—策略—交易影子闭环（OMS/EMS 状态机、滑点归因、Kill Switch 与 G5 混沌演练）**」完成以下核心建设：

1. **影子订单全生命周期状态机 (`src/core/shadowExecution.ts`, `src/server/executionM5Service.ts`)**：
   - 支持 `PENDING_RISK` → `SUBMITTED` → `PARTIAL_FILLED` → `FILLED` / `UNKNOWN_PENDING` → `CANCELED` / `RISK_REJECTED` 严格迁移校验。
   - 实施 `clientOrderId` 唯一幂等去重与在途委托资金/可卖份额实时预占；支持将 M4 `RISK_APPROVED` `TradePlanRecord` 一键拆单下发至 `SHADOW_SIM` 影子账簿。
   - 每次成交（全成 / 分批 / `UNKNOWN_PENDING` 对账恢复）原子追加 `ledger_entries` 流水并回写 `ledgerEntryIds`、`avgFillPriceCny`、`slippageBps` 与 `slippageCostCny`。
2. **全局急停开关 (`Kill Switch`) 与 G5 7 项混沌故障注入套件**：
   - `execution_controls` 持久化全局急停状态，开启后即时拒收新委托并可批量撤销在途 `SUBMITTED` / `PARTIAL_FILLED` / `UNKNOWN_PENDING` 挂单。
   - `runShadowExecutionChaosSuite` 在隔离 `:memory:` SQLite 环境自动执行 `CHAOS-01`..`CHAOS-07`（重复单号幂等、超时对账恢复、部分成交撤单零偏差、T+1 与 +10% 涨停拦截、缺价硬拒、急停批撤、`REAL_READONLY` 隔离锁）并持久化演练批次至 `chaos_drill_runs`。
3. **三子页签风控与影子执行工作台 (`src/components/RiskSandboxPanel.tsx`)**：
   - 整合「规则与 RMS 风控门」「影子订单状态机 (OMS/EMS)」「G5 混沌演练与 QMT 清单」，清晰披露 `READY_IN_SANDBOX` 与 `BLOCKED_USER_ENV`（`M0-08` / `M1-06`）。

## 2. 验证证据总览

| 验证类型 | 验证方式 | 实测结果 |
|---|---|---|
| 确定性核心与集成单测 | `npm test` (`tsx --test src/core/*.test.ts src/server/*.test.ts`) | **36 / 36 通过** |
| TypeScript 类型与打包校验 | `npm run lint` (`tsc --noEmit`) + `npm run build` | **0 错误，构建成功** |
| G5 混沌演练真实接口实测 | `POST /api/m5/execution/chaos-drill` (`drill_db182b57-3`) | **7 / 7 项全通过**，真实账簿零污染 |
| 真实浏览器桌面与深色移动端 | Playwright `1440x900` + `390x844` Dark Mode | `000001.SZ` 买 100 股幂等重放、挂起对账成交 `¥12.01` 写入账簿 `#2`，0 报错，移动端 `scrollW=390` |

## 3. 外部阻塞与下一阶段（M6）

- **M0-08（Windows 本机 Python 侧车）** 与 **M1-06 / G6（券商资格、QMT 授权及书面风险限额签认）** 仍属用户环境依赖，系统实盘路由保持物理禁用 `DISABLED_PLAN_ONLY`。
