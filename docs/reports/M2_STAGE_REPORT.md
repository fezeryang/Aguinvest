# M2 阶段工程总结报告（M2_STAGE_REPORT）

> 报告时间：2026-12-08（Asia/Shanghai）  
> 版本基线：`0.3.0-m2` · 阶段门禁：**G2 研究门禁通过** · 运行模式：`RESEARCH_OBSERVE`（实盘通道 `DISABLED`）

## 1. 阶段完成的核心工作

1. **巨潮公告 PDF 原文抓取与页码溯源引擎（M2-01 / M2-02）**：
   - 严格通过 `validateSafeCninfoPdfUrl` 限制仅允许 `https://static.cninfo.com.cn` / `www.cninfo.com.cn` 下载公告 PDF，校验 `%PDF-` 文件头与 SHA-256 指纹并设 15MB 上限。
   - 基于纯 JS `unpdf` 逐页抽取正文并生成包含 `pageNumber`、`paragraphIndex`、`charStart`、`charEnd` 的切片表（`announcement_documents`, `announcement_chunks`）。
   - 提取 9 类 A 股结构化事件（`DIVIDEND`/`BUYBACK`/`STAKE_CHANGE`/`EARNINGS`/`BOND_FINANCING`/`REGULATORY`/`GOVERNANCE`/`RISK`/`OTHER`）与关键财务数值，严格绑定 `disclosedTime` 并与 `PortfolioLedger` 持仓股数/自选股自动联动。
2. **AI Harness 只读沙箱、断点续跑与提示注入防线（M2-03 / M2-04）**：
   - 在 `src/core/harnessGuard.ts` 与 `src/server/aiHarnessService.ts` 建立 3 个只读投研技能（`skill-data-quality`, `skill-event-extract`, `skill-counter-thesis`）及 6 个只读工具白名单。
   - 任何写入、下单、资金划转类工具名（`place_order`, `execute_order`, `transfer_funds`, `delete_ledger` 等）被永久拦截并记入 `tool_audit_logs`；不可信公告文本置于 `<untrusted_disclosure_document>` 数据边界内。
   - `research_runs` 表持久化 3 步检查点，支持暂停、断点恢复、缺失密钥暂停（`AWAITING_MODEL_KEY`）及上游异常（`FAILED`）重试；内置 `INJ-01`..`INJ-04` 提示词注入测试集实现 100% 阻断。
3. **情报中心与独立反方研究工作台（M2-05）**：
   - `src/components/IntelligenceHubPanel.tsx` 交付公告原文与结构化事件、AI 投研工作台与独立反方核查、提示词注入防线演练三大模块，支持点击引用卡片高亮跳转具体 PDF 页码段落。

## 2. 真实运行与验证证据

- **单元测试与服务集成测试 (`npm test`)**：**22 / 22 通过**（覆盖 A 股规则、日历、双分录账簿、报文解析、SQLite 存储、PDF 溯源切分与引用核验、SSRF/注入防线、断点暂停/恢复与沙箱审计）。
- **静态检查与生产构建**：`tsc --noEmit`（`lint_applet`）与 `vite build`（`compile_applet`）均一次通过。
- **真实网络与浏览器端到端实测（Playwright）**：
  - 真实下载并解析招商银行（`600036.SH`）巨潮公告 `1225711907` PDF，抽取 `BOND_FINANCING` 事件（`人民币230亿元`、`票面利率为1.90%`）及可点击 `P1 · 段1 已核验` 引用卡片。
  - 验证 `skill-data-quality` 首步暂停（`PAUSED`）→ 断点恢复至 `COMPLETED` 与独立反方核查输出。
  - 验证 `skill-counter-thesis` 调用 `gemini-4-hydrogen` 时，因上游返回 `503 UNAVAILABLE` 而如实保留 Step 1–2 引用检查点并报错（无伪造 LLM 文本），且 UI 支持「从断点重试步骤」。
  - 验证注入防线 4 类攻击 100% 拦截，桌面 (`1440x900`) 与深色移动端 (`390x844`) 零控制台错误。

## 3. 遗留边界与下一阶段（M3）计划

- **外部阻塞保持不变**：`M0-08`（Windows 本机 Python 量化侧车）与 `M1-06`（券商账户与 MiniQMT 资格确认）仍等待用户本机与书面确认。
- **下一阶段（M3）重点**：建设上市公司标准化三大财务报表主数据、DCF/相对估值数学核验模型及防未来函数泄漏量化因子研究台。
