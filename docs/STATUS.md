# STATUS.md — Investment OS 当前状态快照

> 更新时间：2026-12-13T20:15+08:00（北京时间 2026-12-13 · v0.9.1-prod）  
> 当前模式：**正式投研与真实数据工作台（`RESEARCH_AND_RISK_CONTROL`，严禁任何模拟报价、虚拟成交与工程搭建文档露出；实盘交易通道物理锁定 `DISABLED_PLAN_ONLY`）**

## 1. 环境与仓库实测状态

| 检查项 | 实测事实 |
|---|---|
| 当前运行环境 | Linux `4.19.0-gvisor` x86_64，4 vCPU，4.0 GiB RAM |
| Node.js 运行时 | `v22.23.5`（已启用 `node:sqlite` WAL 本地持久化与 `tsx --test`）、npm `10.9.9` |
| Python 运行时 | `3.11.2` + `sqlite3` `3.40.1`（`sidecar/tushare_bridge.py --check` 与 `sidecar/windows_qmt_sidecar_readonly.py --check` 均正常）；云端容器未安装 `tushare`/`pip3` 第三方包 |
| DeepSeek AI 引擎 | 已接入并完成 PRD `FR-04`/`FR-05` + A 股大盘/全板块领涨领跌状态分析 + 短线龙头/情绪预判可视化与前瞻二阶推演升级：8 项标准化 Agent Skills（新增 `skill-market-sector-regime`，含 `skill-short-term-leader` 与 `skill-midshort-factor`，支持 SQLite 启停治理）、8 个只读工具注册表、大盘 8 指数与 109 行业领涨/领跌状态 AI 研判台（支持总研判页签与板块抽屉行内 SSE 4 阶段实时诊断）、短线情绪仪表盘/主线共振图谱/先手量价象限图、SSE 5 阶段实时可视化推演流水线、信息新鲜度门禁与防事后复盘审计清单、二阶预期差传导图与实盘价位战术标尺、统一安全 GFM Markdown 渲染引擎（`SafeMarkdownProse`/`SafeInlineMarkdown` + 容错 JSON 解析）、中短线 6 因子财报拆解、财报/公告精准问答、认知六分层报告、独立反方核查、人工复核签认及研究假设沉淀 |
| Tushare 中转代理 | 已接通并实测可用（**HTTP POST** + **Python SDK** 双通道），内置 `<=100次/分钟`（默认 `95`）滑动窗口流控与 `4次 × 30秒` 失败重试；已全量同步 **5,589** 只 A 股码表与 **396** 天 SSE 交易日历，并接通全市场 5 日 `daily`、日频估值 `daily_basic` 及龙虎榜 `top_list` 实测同步 |

## 2. 已实现且通过验证的核心能力

1. **大盘核心指数、全行业板块、双环 2026 动态策略中枢与个股领涨/领跌交互图谱（`MarketSectorPanel.tsx`, `market-structure/*`, `marketSectorEngine.ts`, `marketSectorService.ts`, `storage.ts`, `server.ts`）**：
   - **双环情绪博弈与 2026 反教条策略中枢（`AdaptiveStrategyDashboard.tsx`）**：基于 5,579 只真实 A 股计算追涨环（`O-1`）、抄底环（`O-2`）、`R-O4` 强势股补跌预警、现代 P05 尾端跌幅与 5 日相对量比、热点四层分级矩阵（`主流`/`次主流`/`支流`/`退潮观察`）及可折叠「经典游资策略（养家/asking）→ 2026 实情动态修正」对照表，坚持反教条动态校准（单票上限 `≤10%–20%`、剔除 ST/一字跌停/A-B8 巨量跌停压顶、3–5 日短打时效窗）。
   - **4 子页签紧凑架构与折叠空间**：拆分为「大盘与轮动全景」「板块深拆与个股图谱」「全市场领涨领跌榜（支持柱图榜 / 全市场量价气泡图 / asking 人气超跌体检 3 模式）」「DeepSeek AI 深度诊断」4 个聚焦子页签；8 大宽基指数、反教条校准表、板块套利链、明细表与 AI 完整报告均支持一键折叠。
   - **板块内与全市场领涨/领跌股交互气泡图/双向柱图与行内 AI 诊断**：单板块覆盖 Top 8 领涨股（7 态）与 Top 8 领跌股（6 态），气泡图支持 `量比×当日` / `换手×3日` 轴切换、`全部/领涨/领跌` 过滤、四象限实时计数、策略角色着色与防重叠标签；板块深拆内置可折叠「龙头溢价 × 同板块低位套利链（R-C5/C6）」与行内 DeepSeek 流式 AI 诊断（输出双环定性与 2026 校准要点）。
   - **全链路跨模块精准跳转**：顶层页签与子页签切换置顶滚动，打通「总览 ↔ 大盘与板块 ↔ 行情终端 ↔ DeepSeek 情报（含短线雷达双环联动监控条）」双向零错乱跳转。
2. **DeepSeek 投研情报、短线龙头可视化过程与二阶先手预判引擎（`FR-04` + `FR-05`，`IntelligenceHubPanel.tsx`, `ShortTermRadarSubPanel.tsx`, `ShortTermVisualBoard.tsx`, `SafeMarkdownProse.tsx`, `MidShortFactorQaSubPanel.tsx`, `ResearchReportView.tsx`, `SkillRegistrySubPanel.tsx`, `markdownBlocks.ts`, `shortTermLeaderEngine.ts`, `shortTermRadarService.ts`, `midShortFactorEngine.ts`, `intelligenceQaService.ts`, `aiHarnessService.ts`, `harnessGuard.ts`）**：
   - **A 股短线龙头可视化看板、实时 SSE 过程追踪与防事后前瞻推演（第 1 默认子页签）**：
     - **雷达可视化图谱**：内置 180° 情绪温度 SVG 仪表盘（5 态情绪区间 + 封板率/上涨占比/晋级率对比条）、Top 7 主线题材资金共振强度条形图、交互式「先手潜伏与龙头量价象限散点图」（横轴放量倍数 × 纵轴收盘承接强度，标注「先手蓄势黄金区」，支持点击节点查看个股并直达 K 线或财报因子）。
     - **SSE 5 阶段实时可视化过程（`/api/intelligence/short-term-radar/ai-forecast-stream`）**：实时流式展示「安全护栏核验 → 信息新鲜度门禁与过期剔除 → 全市场量价·主线·先手特征提取 → DeepSeek 二阶预期差推演（实测心跳计时） → 实盘价位锚定与落盘」全过程，并将各阶段实测耗时与指标持久化至 SQLite，支持历史回溯。
     - **信息源透明审计与防事后复盘门禁**：硬过滤超过 `24h` 的过期快讯、超过 `7日` 的旧公告以及「收评/午评/涨停复盘/龙虎榜复盘」类事后复盘，以堆叠构成条 + 「已纳入推演 / 已剔除过期与事后复盘」交互清单完整披露模型到底分析了哪些新鲜信息、剔除了哪些过时内容。
     - **比竞争者多走一步（二阶预期差 + 实盘价位战术标尺 + 完整 GFM Markdown 排版）**：输出「市场明牌共识 → 二阶前瞻传导 → 领先窗口」对比图（量化市场拥挤度 vs 先手优势）、校准 SVG 价位战术标尺（`止损价 — 现价 — 触发价 — 博弈上沿` + 预期盈亏比 + 竞争者盲区），并通过零 HTML 注入的 `SafeMarkdownProse` / `SafeInlineMarkdown` + 容错 JSON 解析精准渲染独立反方陷阱卡片与推演正文（支持表格、标题、加粗、列表、代码与引用块），严格只读，绝不自动下单。
   - **A 股中短线 6 维因子拆解与排雷引擎（5–60 交易日）**：完全基于 SQLite 真实落库的 PIT 财报三表、日频估值、前复权日线与巨潮公告，确定性计算 6 大因子（盈利加速度与业绩拐点 `22%`、现金流含金量与排雷红线 `18%`、事件催化与预期差反馈 `20%`、估值赔率与安全边际 `15%`、量价趋势与筹码结构 `15%`、A 股交易微观与风控 `10%`），内置近 60 日排雷红线扫描、`ATR(14)` 统计波动参考带与逻辑失效条件，并支持「一键同步财报与行情补齐因子」。缺失维度与未接入卖方一致预期均显式标注 `UNAVAILABLE`。
   - **财报/公告智能问答与深度研报引擎**：内置「精准问答」与「深度研报」双模式、4 类 A 股中短线快捷投研指令、模型路由选择；自动注入 6 因子拆解、近 6 期 PIT 三表与 `<untrusted_disclosure_document>` 隔离的巨潮 PDF 原文切片；输出结构化 6 栏结论、安全纯 React GFM Markdown 排版正文、可点击核验的原文页码引用、可折叠认知六分层证据及一键沉淀为 `OpportunityThesis`。
   - **情报事件与 PDF 溯源 + 8 项 Skill 能力中心**：支持巨潮公告强制刷新、PDF 全文关键词检索、PIT 双时间戳分离、断点暂停/恢复/取消、独立反方证伪与人工复核签认；8 项标准化 Agent Skills 与 8 个只读工具注册表均保持零写/交易权限，`INJ-01`..`INJ-04` 及越权下单提示词 100% 拦截。
3. **券商级全市场 A 股实时搜索、市场全景与个股全维前瞻行情终端（`FR-01`）**：
   - 支持按 6 位代码、中文简称或拼音首字母跨 **5,589** 只全 A 股检索与板块过滤；展示五大 A 股核心指数全景、涨跌停与行业分布、个股涨跌停价/最小买单、L1/L2 与双时间戳披露、`MA5/MA20/MA60/BOLL(20,2)`、多标的归一化对比、工作区持久化与 AI 上下文联动；新增 1 行内联五维遥测条与「全维诊断与前瞻」子视图（`StockPredictiveCockpit.tsx`），提供五维确定性评分、`MACD/RSI14/KDJ/ATR14`、`VWAP20/60` 筹码代理、支撑压力梯子与 1–5 交易日三情景 SVG 价格走廊。
4. **实战化量化选股、Reverse DCF 估值共振与 2026 双环联动（`FR-06` + `FR-07` + `FR-09`）**：
   - 「量化与估值」新增「实盘量化选股与联动」默认子页签（`QuantLiveScreenerSubPanel.tsx`），基于今日 5,579 只全市场截面与 2026 双环阶段输出 4 模式选股与 3 套动态策略池，支持一键导入 PIT 因子回测（含 `VOL_PRICE_BREAKOUT` 与 `OVERSOLD_LIQ_BOUNCE` 新因子）与 HRP/CVaR 优化；DCF 估值新增二分法反推 Reverse DCF 隐含 5 年增速与双环择时共振；HRP/CVaR 优化器支持一键套用今日双环现金缓冲与单票上限。
5. **DeepSeek 个股 360° 多情景前瞻推演与 M1–M7 完整闭环**：
   - 「DeepSeek 情报」新增「个股360°前瞻预测」子页签（`StockPredictiveForecastSubPanel.tsx`）与 SQLite `stock_ai_forecasts` 落盘，融合技术/筹码/双环板块/Reverse DCF/隔离公告进行 4 阶段 SSE 实时流式推演，输出三情景概率矩阵与反方排雷并支持一键沉淀 `OpportunityThesis`；所有全链路与行情终端、大盘板块、量化估值双向互通。
6. **自动化与真机验证**：
   - `npm test` **89/89** 单元测试与服务集成测试全过；`tsc --noEmit` 与 `vite build` 全过；Playwright 桌面 (`1440x900` 浅/深色) 与移动端 (`390x844`) 实测「量化与估值」「行情终端全维诊断」「DeepSeek 个股360°预测」全链路零控制台错误、零接口失败、零横向溢出。

## 3. 实盘通道边界

- 券商实盘自动委托物理锁定 `DISABLED_PLAN_ONLY`；所有数据均标注真实来源（`REAL_PUBLIC_PROBE` / `REAL_AUTHORIZED` / `UNAVAILABLE`），绝不生成模拟报价或虚拟成交。
