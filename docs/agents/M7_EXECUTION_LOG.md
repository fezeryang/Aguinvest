# M7_EXECUTION_LOG.md — M7 专业投研增强与 M6 只读侧车模板执行日志

> 记录时间：2026-12-10  
> 执行负责人：Main Agent（顺序覆盖：Quant Modeling / Portfolio Optimization / Real-Time Systems / Security & Execution / QA & UX）

## 1. 背景与授权边界决策
- 根据 `02_AI_BUILD_PLAYBOOK.md §1` 原则：“遇到实盘授权、真实资金风险……停止该项并明确提交用户决策。其他不受阻任务继续开展”。
- **M6-01..M6-03（实盘券商路由）** 因缺失用户书面授权确认、个人资金/风控限额签认与 Windows MiniQMT/XtQuant 宿主环境，严格保持 **`DISABLED_PLAN_ONLY`** 物理锁定。
- 并行推进不受实盘授权阻塞的 **M7 专业增强（`M7-01`..`M7-03`）** 及 **M6 只读侧车契约模板（`M6-PRE`）**。

## 2. 分角色顺序交付日志

1. **Portfolio Optimization & Quant Modeling（`src/core/advancedPortfolio.ts` + `advancedPortfolio.test.ts`）**：
   - 新增领域类型（`src/domain/types.ts`）：`PortfolioOptimizerMethod`、`PortfolioOptimizationReport`、`MarketAnomalyItem`、`LatencyBenchmarkReport`、`ModelExperimentRecord`。
   - 实现 `projectBoundedSimplex`（水填充限额单纯形投影）、`buildAlignedReturnSeries`（公共交易日对齐）、`computeHrpWeights`（Lopez de Prado 层次聚簇与递归方差二分）、`computeMinVarianceWeights`（投影梯度）、历史 95% VaR / CVaR、Sortino 与分散化比率。
   - 修正 `namesMap` 引用问题后，`src/core/advancedPortfolio.test.ts` **3/3** 通过。

2. **Database & Backend Service（`src/server/storage.ts`, `src/server/advancedM7Service.ts`, `server.ts`）**：
   - `storage.ts` 新增 `model_experiments` 表与原子 `CHAMPION` 切换（晋升新冠军自动降级同类型原冠军为 `CHALLENGER`），`storage.test.ts` 通过。
   - `advancedM7Service.ts` 实现 `scanWatchlistAnomaliesAndBenchmark`、`optimizeMultiModelPortfolio`、`applyOptimizerWeightsToPolicy`、`registerModelExperiment`、`updateModelExperimentRole` 与 `getM6SidecarReadinessStatus`，`advancedM7Service.test.ts` 通过。
   - `server.ts` 挂载 `/api/m7/*` 与 `/api/m6/readiness`，升级 `/api/system/status` 里程碑为 `M7`。

3. **Execution Safety / Read-Only Sidecar（`sidecar/windows_qmt_sidecar_readonly.py`）**：
   - 创建严格 `READ_ONLY_ONLY` 的 Windows MiniQMT/XtQuant 探针与只读查询契约模板（零下单/撤单调用，`POST` 硬返回 403 `DISABLED_PLAN_ONLY`），并实测 `python3 sidecar/windows_qmt_sidecar_readonly.py --check` 返回准确运行态 JSON。

4. **Frontend UI & Playwright Browser Verification**：
   - 扩展 `QuantValuationPanel.tsx`（第 4 页签「HRP/CVaR 优化与模型库」）、`MarketTerminalPanel.tsx`（第 3 视图「全市场异动与延迟压测」）、`RiskSandboxPanel.tsx`（M6 只读侧车模板可视化预览）、`OverviewPanel.tsx`、`GovernancePanel.tsx` 与 `App.tsx`。
   - Playwright 第一轮截图发现 `MarketTerminalPanel.tsx` 切换至 `scanner` 时 `replay` 区块仍共同显示的渲染缺陷（三分支条件遗漏）；立即修正后复测通过，桌面端（`1440×900`）与深色移动端（`390×844`）均实现 0 控制台报错、0 横向溢出（`scrollWidth === clientWidth`）。

## 3. `0.7.1-m7` 增补交付日志（`M7-04` + `M7-05`）

1. **Portfolio Attribution & TWR / MWR (`src/core/portfolioAttribution.ts` + `portfolioAttribution.test.ts`)**：
   - 实现 `computeXirrAnnualizedPct`（有界区间二分收敛）与 `computePortfolioAttribution`，通过账簿双分录与历史日线重建日频净值与 TWR 序列、拆解分标的已实现/未实现/分红/费用归因，并评估历史 `TradePlanRecord` 相对 `HOLD` 基线的反事实超额表现；新增 3 项确定性单测全部通过。
2. **Market Breadth & Factor Registry (`src/core/advancedPortfolio.ts`, `src/server/advancedM7Service.ts`, `server.ts`)**：
   - 实现 `summarizeCachedMarketBreadth`（绝不伪造缺失行情），新增 `GET /api/m7/portfolio/:id/attribution` 与 `GET /api/m7/market-breadth` 接口；扩充 `advancedM7Service.test.ts` 与 `advancedPortfolio.test.ts`。
3. **Frontend Integration & Playwright Round-2 Visual Fix**：
   - 在 `MarketTerminalPanel.tsx` 新增 `MA5`/`MA20`/`MA60` `LineSeries` 均线开关与「证券池实测市场宽度」条；在 `QuantValuationPanel.tsx` 第 2 子页签新增「登记因子至 Champion/Challenger 台账」；在 `PortfolioLedgerPanel.tsx` 新增第 4 子页签「绩效归因与 TWR/XIRR」与 `PortfolioNavSvg` 图表。
   - **视觉审查捕获与修复**：Playwright 首次截屏检查「绩效归因与 TWR/XIRR」时发现界面提示「暂缺 `000001.SH` 区间历史日线」，溯源查明 `daily_bars` 中的指数日线仅存于 `adjustment = 'NONE'` 分区而非 `'QFQ'`。立即在 `getPortfolioAttributionReport` 中增加 `'QFQ'`→`'NONE'` 回退查询并收紧 `PortfolioNavSvg` Y 轴留白，重新编译重启并通过 Playwright 二轮截屏复验：`已对齐基准 000001.SH (121 个交易日)` 与基准虚线正确渲染，桌面与深色移动端 0 控制台错误。

