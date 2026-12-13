# M3 阶段工程总结报告（M3_STAGE_REPORT）

> 报告时间：2026-12-08（Asia/Shanghai）  
> 版本基线：`0.4.0-m3` · 阶段门禁：**G3 模型门禁通过** · 运行模式：`RESEARCH_OBSERVE`（实盘通道 `DISABLED`）

## 1. 阶段完成的核心工作

1. **上市公司三大财务报表主数据与 PIT 修正溯源（M3-01）**：
   - 验证新浪旧财务接口已不可用后，正式对接东方财富 F10 关键指标 (`ZYZBAjaxNew`) 及数据中心三表 (`RPT_DMSK_FN_INCOME`、`RPT_DMSK_FN_BALANCE`、`RPT_DMSK_FN_CASHFLOW`)，实施 `assertSafeEastmoneyUrl` 严格 HTTPS 域名白名单防护。
   - 按 `REPORT_DATE` 对齐营业收入、归母净利润、扣非净利润、总资产、总负债、权益、货币资金、应收/存货/应付、经营现金流与资本开支（`FCF = OCF - |Capex|`），取最早 `NOTICE_DATE` 为 PIT `disclosedDate`，后续重述日期记为 `revisedDate`，持久化于 SQLite `financial_statements` 表。
2. **三表联动、杜邦拆解与两阶段 DCF 估值数学核验引擎（M3-02）**：
   - 在纯函数模块 `src/core/financialModel.ts` 中计算资产负债表恒等式误差（`Assets - (Liabilities + Equity)`）、杜邦三因子（`净利率 × 资产周转率 × 权益乘数`）、PE/PB/FCF Yield/EV-FCF 相对倍数及两阶段 DCF + Gordon 终值模型。
   - 自动生成 `5×5` `WACC × 永续增长率 g` 敏感性矩阵，并在输出中携带 `pvSumMatchesEv`、`evToEquityConsistent` 与 `terminalConditionValid` 三重数学核验结果。
3. **PIT 量化因子研究台与防泄漏回测引擎（M3-03）**：
   - 在 `src/core/quantEngine.ts` 实现 `MOM_20D`、`REV_5D`、`VOL_ADJ_MOM`、`LOW_VOL_20D`、`QUALITY_ROE` 五大截面因子；实现 tie-aware Spearman Rank IC、Pearson IC、ICIR 与 Q1–Q5 分层单调性检验。
   - 严格强制 `rebalancePeriodDays >= 1`（A 股 T+1）、涨跌停板限制、显式佣金（万 2.5）/卖出印花税（千 0.5）/双边滑点成本扣除，并与同池等权基准对照；`QUALITY_ROE` 严格过滤 `disclosedDate <= t` 防止未来财报泄漏。
4. **量化与估值工作台 UI 及 `OpportunityThesis` 生命周期（M3-04）**：
   - 在 `src/components/QuantValuationPanel.tsx` 整合「企业三表与 DCF 估值」「PIT 量化因子回测」「投资假设生命周期」三大子模块；支持直接基于 DCF 与因子检验生成 `OpportunityThesis` 卡片并流转状态（`CANDIDATE` → `RESEARCHING` → `VERIFIED` / `WATCHING` / `REJECTED`），物理隔离自动下单。

## 2. 真实运行与验证证据

- **单元测试与服务集成测试 (`npm test`)**：**28 / 28 通过**（覆盖 M0–M2 全量基线 + `financialModel.test.ts`、`quantEngine.test.ts`、`quantValuationService.test.ts` 与 `storage.test.ts` PIT 持久化用例）。
- **静态检查与生产构建**：`tsc --noEmit`（`lint_applet`）与 `vite build`（`compile_applet`）均一次通过。
- **真实数据源与 Playwright 浏览器端到端实测**：
  - 实测同步贵州茅台（`600519.SH`）12 期东财真实三大报表，资产负债表恒等式差额 `¥0.00`，`5×5` WACC × g 敏感性矩阵与数学恒等式校验全部通过。
  - 实测 6 只核心 A 股（`600519.SH`、`600036.SH`、`300750.SZ`、`601318.SH`、`000001.SZ`、`002594.SZ`）同步真实腾讯前复权日线后运行 `MOM_20D` PIT 回测（19 次调仓），输出策略年化净收益 `+33.43%`（基准 `+3.59%`，超额 `+29.84%`）、均值 IC `0.274` / Rank IC `0.188`、最大回撤 `-4.68%`、交易成本拖累 `6.97%`，且 PIT 审计通过（`0` 次未来泄漏）。
  - 实测创建 `600519.SH` `OpportunityThesis` 卡片并流转至 `VERIFIED`；桌面（`1440x900`）与深色移动端（`390x844`）零控制台报错。

## 3. 遗留边界与下一阶段（M4）计划

- **外部阻塞保持不变**：`M0-08`（Windows 本机 Python 量化侧车）与 `M1-06`（券商账户与 MiniQMT 资格确认）仍等待用户本机与书面确认，实盘通道保持物理 `DISABLED`。
- **下一阶段（M4）重点**：基于 M1 只读双分录账簿与 M3 估值/因子输出，建设组合目标权重偏离监控、含“不交易”基线对照的再平衡 `TradePlan` 生成及独立事前风控网关黑线硬拦截。
