# M7_STAGE_REPORT.md — Investment OS M7 阶段交付与验证报告

> 报告时间：2026-12-10  
> 阶段范围：**M7-01..M7-05 投研增强（`0.7.1-m7`）+ M6-PRE 只读侧车契约模板**（M6 实盘执行路由继续物理锁定 `DISABLED_PLAN_ONLY`）

## 1. 阶段交付清单

| 模块 | 新增 / 变更文件 | 核心能力 |
|---|---|---|
| 核心数学与扫描归因引擎 | `src/core/advancedPortfolio.ts`, `src/core/portfolioAttribution.ts`, `src/domain/types.ts` | `HRP` / `IVP` / `MIN_VAR` / `EW` 组合优化、95% VaR/CVaR、市场异动与实测宽度、日频历史净值与 TWR/MWR(XIRR) 归因及 `TradePlan` 反事实对照 |
| 持久化与服务端逻辑 | `src/server/storage.ts`, `src/server/advancedM7Service.ts`, `server.ts` | `model_experiments` 表、原子冠军晋升、`/api/m7/anomalies`、`/api/m7/market-breadth`、`/api/m7/portfolio/optimize`、`/api/m7/portfolio/:id/attribution`、`/api/m7/models*`、`/api/m6/readiness` |
| 只读侧车模板 | `sidecar/windows_qmt_sidecar_readonly.py` | `READ_ONLY_ONLY` Windows MiniQMT/XtQuant 自检与只读查询服务规范，`POST` 下单硬拒 `403 DISABLED_PLAN_ONLY` |
| 工作台前端集成 | `QuantValuationPanel.tsx`, `MarketTerminalPanel.tsx`, `PortfolioLedgerPanel.tsx`, `RiskSandboxPanel.tsx`, `OverviewPanel.tsx`, `GovernancePanel.tsx`, `App.tsx` | 4 模型协方差对照与因子入库台账、市场宽度条与 `MA5/MA20/MA60` 均线开关、TWR/XIRR 绩效归因曲线、M6 只读侧车预览 |

## 2. 自动化与真实浏览器验证证据

1. **全量单元测试与集成测试 (`npm test`)**：**44 / 44 全部通过**（覆盖核心计算、TWR/XIRR 归因、SQLite 持久化、服务层与混沌演练）。
2. **静态类型与构建校验**：`npm run lint` (`tsc --noEmit`) 退出码 `0`；`vite build` 构建成功。
3. **只读侧车自检 (`python3 sidecar/windows_qmt_sidecar_readonly.py --check`)**：正常返回环境状态且 `allow_order_submission: false`、`execution_channel: "DISABLED_PLAN_ONLY"`。
4. **Playwright 无头 Chromium 实测（桌面 `1440×900` + 深色移动端 `390×844`）**：
   - `行情终端`：实测「证券池实测市场宽度」展示 `3 / 16 标的（缺价 13 只未参与）` 与均涨跌 `+0.51%`，`MA5`/`MA20`/`MA60` `LineSeries` 开关可实时叠加；异动扫描 16 只标的 40 轮压测实测 `P50 = 0.155ms`、`P95 = 0.489ms`、`P99 = 1.723ms`。
   - `量化与估值`：5 只真实 A 股 119 公共交易日对齐求解 `HRP +18.52% (CVaR95 1.91%)`、`MIN_VAR +31.47% (CVaR95 1.80%)`，权重导入 `p-shadow-research` 成功；回测 `MOM_20D` (`IC 0.279/0.209`) 后成功一键登记 `MOM_20D_6S_165231` (`FACTOR`) 至 Champion/Challenger 台账。
   - `组合账簿 → 绩效归因与 TWR/XIRR`：切换至 `策略验证影子账簿 (SIM)` 正常对齐 `000001.SH (121 个交易日)`（修复指数 `NONE` 复权回退查询后基准虚线实测生效），完整呈现 122 个观测日净值曲线、TWR/XIRR 卡片、分标的归因表与 `TradePlan` 反事实对照。
   - `规则与风控 → G5 混沌演练与 QMT 清单`：深色移动端正常展开 `sidecar/windows_qmt_sidecar_readonly.py` 只读模板代码，**0 控制台错误、0 警告、0 横向滚动溢出**。

## 3. 未解除的外部阻塞（提交用户决策）

- **M6 实盘接通（`M6-01`..`M6-03`）**：仍处于硬锁定状态。如需推进实盘或 Windows 本机联调，请提供：
  1. 开户券商与是否已开通 MiniQMT/XtQuant 权限确认；
  2. 个人单笔/单日交易金额与组合最大回撤风险限额书面签认；
  3. 用户本机 Windows 环境运行 `sidecar/windows_qmt_sidecar_readonly.py` 后的只读核验反馈。
