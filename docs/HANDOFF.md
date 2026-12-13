# HANDOFF.md — 跨会话恢复与交接入口

> 新会话启动时，请按顺序读取：`AGENTS.md` → `docs/STATUS.md` → `docs/HANDOFF.md` → `docs/TASKS.md`。

## 1. 已完成工作

0. **实战化量化选股联动、个股全维前瞻诊断舱与 DeepSeek 个股 360° 多情景预测工作台（`stockPredictiveEngine.ts`, `quantEngine.ts`, `stockPredictiveService.ts`, `quantValuationService.ts`, `QuantLiveScreenerSubPanel.tsx`, `QuantValuationPanel.tsx`, `StockPredictiveCockpit.tsx`, `MarketTerminalPanel.tsx`, `StockPredictiveForecastSubPanel.tsx`, `IntelligenceHubPanel.tsx`, `storage.ts`, `server.ts`, `App.tsx`）**：
   - **「量化与估值」实战升级**：新增 `GET /api/quant/live-screener` 与默认「实盘量化选股与联动」子页签（4 模式实盘选股 + 3 套动态策略池一键导入因子回测/HRP 优化 + 新增 `VOL_PRICE_BREAKOUT`/`OVERSOLD_LIQ_BOUNCE` 因子）；DCF 新增二分法 Reverse DCF 隐含 5Y 增速与 2026 双环择时共振；HRP/CVaR 支持一键套用今日双环现金缓冲与单票上限。
   - **「行情终端」个股全维前瞻**：新增 `GET /api/terminal/stock-diagnosis`、1 行内联五维遥测条与「全维诊断与前瞻」子视图（五维评分、`MACD/RSI14/KDJ/ATR14/VWAP20/60`、支撑压力梯子、SVG 1–5 日三情景价格走廊与次日盯盘清单）。
   - **「DeepSeek 情报」个股 360° 预测**：新增「个股360°前瞻预测」子页签、`stock_ai_forecasts` 表及 4 阶段 SSE 推演接口，融合技术/筹码/双环板块/Reverse DCF/隔离公告输出三情景概率矩阵与反方排雷，支持一键沉淀 `OpportunityThesis` 并严格前置拦截提示词注入。
1. **大盘核心宽基、双环 2026 动态策略中枢、板块/全市场领涨领跌可视化与 DeepSeek 实情校准诊断（`MarketSectorPanel.tsx`, `market-structure/*`, `marketSectorEngine.ts`, `marketSectorService.ts`, `shortTermLeaderEngine.ts`, `shortTermRadarService.ts`, `ShortTermRadarSubPanel.tsx`, `OverviewPanel.tsx`, `MarketTerminalPanel.tsx`, `IntelligenceHubPanel.tsx`, `App.tsx`）**：
   - **双环博弈与 2026 反教条动态策略（`AdaptiveStrategyDashboard.tsx`）**：基于真实全市场 5 日行情核算追涨环 `O-1`、抄底环 `O-2`、`R-O4` 强势股补跌预警、现代 P05 尾端跌幅与 5 日相对量比、热点四层分级矩阵（`主流`/`次主流`/`支流`/`退潮观察`）与可折叠「传统策略 vs 2026 实情修正」对照表（替代千亿静态阈值、适配多板宽、标识 `一字通道慎追 R-X9`、废除越跌越买满仓旧习并设单票风控上限与 3–5 日时效窗）。
   - **气泡图/双向柱图增强与全市场 3 模式榜单（`SectorConstituentVisual.tsx`, `MarketSectorPanel.tsx`）**：单板块支持 Top 8 领涨 + Top 8 领跌，气泡图新增 `量比×当日` / `换手×3日` 双轴切换、`全部/领涨/领跌` 筛选、四象限计数、策略角色着色与防重叠标签翻转；板块抽屉新增可折叠「龙头溢价 × 同板块低位套利链（R-C5/C6）」及行内 DeepSeek 流式诊断；全市场榜支持 `柱图榜` / `全市场量价气泡图` / `asking 人气超跌体检（防雷打分+A-B8规避）` 切换。
   - **DeepSeek 2026 实情校准与短线雷达联动**：AI 诊断新增双环结构化字段（`dualFeedbackDiagnosis`、`modernAdaptationNotes`）与专属校准指令；「DeepSeek 情报 → 短线龙头与情绪预判」同步新增单行双环反馈与 P05 监控条；全链路跨模块跳转置顶滚动零错乱。
2. **DeepSeek 短线情报可视化推演过程、防事后新鲜度审计与二阶先手看板（`ShortTermVisualBoard.tsx`, `ShortTermRadarSubPanel.tsx`, `shortTermLeaderEngine.ts`, `shortTermRadarService.ts`, `server.ts`, `types.ts`）**：
   - **实时 SSE 5 阶段可视化流水线（`POST /api/intelligence/short-term-radar/ai-forecast-stream`）**：点击推演即实时流式呈现「安全护栏核验 → 信息新鲜度门禁与过期剔除 → 全市场量价·主线·先手特征提取 → DeepSeek 二阶预期差推演（1.5s 实时心跳计时） → 实盘价位锚定与落盘」，并将完整 `pipelineSteps`、`evidenceManifest`、`secondOrderChains` 与校准价位持久化至 SQLite `short_term_ai_forecasts`。
   - **信息新鲜度门禁与防事后复盘透明审计**：硬过滤超过 `24h` 的旧快讯、超过 `7日` 的旧公告以及「收评/午评/涨停复盘/龙虎榜复盘」类事后复盘，以堆叠比例条 + 「已纳入推演 / 已剔除过期与事后复盘」交互清单披露每条信息来源、时间距今与纳入/剔除依据。
   - **比竞争者多走一步的可视化结果看板与安全 GFM Markdown 渲染（`SafeMarkdownProse.tsx`, `markdownBlocks.ts`）**：新增 180° 情绪温度仪表盘 SVG、Top 7 主线共振强度条形图、交互式量价象限散点图、二阶传导卡片与实盘价位战术标尺 SVG；统一以零 HTML 注入的纯 React GFM Markdown 引擎与容错 JSON 解析器（`parseLooseJsonObject` / `normalizeMarkdownSource`）渲染独立反方陷阱卡片、短线推演正文、中短线问答与深度研报，杜绝裸 Markdown 符号或回退 JSON 泄漏。
2. **A 股短线龙头识别、全市场情绪周期、7×24 实时快讯与 DeepSeek 提前先手预判引擎（`shortTermLeaderEngine.ts`, `shortTermRadarService.ts`, `ShortTermRadarSubPanel.tsx`, `IntelligenceHubPanel.tsx`, `harnessGuard.ts`, `storage.ts`, `server.ts`）**：
   - **全市场 5 日短线情绪与龙头/先手扫描（`/api/intelligence/short-term-radar`, `/sync`）**：一键拉取 Tushare 全市场 5 个交易日真实 `daily`（实测 5,579 只 A 股）、`daily_basic` 与 `top_list` 龙虎榜，并抓取东方财富/新浪 7×24 实时财经快讯（严格 HTTPS 白名单防 SSRF + `<untrusted_market_news>` 非信任 XML 隔离）；确定性输出短线情绪周期（5 态）、连板梯队、剔除 `N/C` 无涨跌幅新股后的主线板块资金共振排行、三类角色分层（`先手潜伏` / `真龙梯队` / `趋势中军`）与聚焦标的身位诊断，并持久化至 `short_term_radar_snapshots`。
   - **DeepSeek 短线情绪·龙头·提前预判推演（`/ai-forecast`, `/ai-forecast-stream`, `/forecasts/:forecastId/promote-thesis`）**：`short_term_ai_forecasts` SQLite 表与第 7 项只读 Agent Skill `skill-short-term-leader`，内置提示词注入阻断与一键沉淀至 `OpportunityThesis`（严格只读研究，绝不自动下单）。
3. **A 股中短线（5–60 交易日）6 维因子拆解与 DeepSeek 财报/公告智能问答与深度研报引擎（`midShortFactorEngine.ts`, `intelligenceQaService.ts`, `MidShortFactorQaSubPanel.tsx`, `IntelligenceHubPanel.tsx`, `harnessGuard.ts`, `storage.ts`, `server.ts`）**：
   - **6 维确定性因子拆解**：严格基于 SQLite 已落库 PIT 财报三表、日频估值、前复权日线与巨潮公告，拆解盈利加速度、现金流含金量与排雷、事件催化与量价预期差反馈、估值赔率、量价筹码结构及 A 股交易微观风控（含 `ATR(14)` 波动参考带、近 60 日排雷红线与「一键同步财报与行情补齐因子」）。
   - **DeepSeek 精准问答 & 深度研报**：新增 `intelligence_qa_messages` SQLite 表及 `/api/intelligence/factor-analysis`、`/sync`、`/qa`、`/qa/ask`、`/qa/:messageId/promote-thesis` 接口；自动注入 6 因子拆解、近 6 期 PIT 财报与 `<untrusted_disclosure_document>` 隔离的 PDF 切片，执行提示词注入拦截、原文页码核验、认知六分层拆解与一键沉淀至 `OpportunityThesis`。
4. **DeepSeek 投研情报与 AI 能力中心按 PRD `FR-04` / `FR-05` 重构（`IntelligenceHubPanel.tsx`, `ResearchReportView.tsx`, `SkillRegistrySubPanel.tsx`, `aiHarnessService.ts`, `harnessGuard.ts`, `intelligence.ts`, `storage.ts`, `server.ts`）**：
   - **情报事件与 PDF 溯源（FR-04）**：支持按需强制刷新巨潮公告（`?refresh=1`）、PDF 原文全文关键词检索（`/api/intelligence/chunks/search`）、事件类型/持仓过滤、置信状态（`CONFIRMED`/`INFERRED`/`CONFLICTED`/`UNKNOWN`）、PIT `disclosedTime`/`availableTime` 分离与预期差缺失显式声明（`UNAVAILABLE`）。
   - **DeepSeek 投研工作台（FR-05）**：新增模型路由选择（默认 / `deepseek-chat` / `deepseek-reasoner`）、工具轮次预算（`1–4` 轮）、Token 用量审计、任务取消（`CANCELLED`）、认知六分层报告、独立反方证伪与原文跳转、人工复核签认（`/review`）及一键沉淀为 `OpportunityThesis`（`/promote-thesis`，仅限研究）。
   - **Skill 与 Tool 能力中心**：扩展至 7 项标准化 Agent Skills（含 `skill-short-term-leader` 与 `skill-midshort-factor`，含 SQLite 启停治理）与 8 个只读工具注册表，严格零交易/写库权限。
5. **行情终端按 PRD `FR-01` 全量校准（`MarketTerminalPanel.tsx`, `marketTerminalMath.ts`, `marketService.ts`, `storage.ts`, `server.ts`）**：
   - 五大 A 股核心指数全景、涨跌停/行业分布、涨跌停价与最小买单、L1/L2 与双时间戳披露、`MA5/MA20/MA60/BOLL(20,2)`、多标的归一化对比、工作区预设及 AI 上下文直传。
6. **券商级全市场 A 股实时搜索与 Tushare 中转代理双通道（HTTP POST + Python SDK）**：
   - 5,589 只全 A 股检索、`<=100次/分钟` 流控与 `4次 × 30秒` 重试、`daily_basic` 日频估值及 `trading_calendar` 权威日历驱动。
7. **生产化去文档与无模拟改造**：
   - 正式界面无模拟数据、无工程搭建文档露出，密钥仅通过服务端环境变量读取。

## 2. 验证与运行命令

- 启动服务：`npm run dev`（访问 `http://localhost:3000`）
- 单元测试：`npm test`（`npx --yes tsx --test src/core/*.test.ts src/server/*.test.ts`，**89/89** 全部通过）
- Python 侧车检查：`python3 sidecar/tushare_bridge.py --check`
- 类型检查：`npm run lint`（`tsc --noEmit`）
- 生产构建：`npm run build`（`vite build`）

## 3. 环境变量配置建议（严禁硬编码密钥）

- `TUSHARE_TOKEN`: Tushare 中转代理令牌（服务端环境变量）
- `TUSHARE_API_URL`: 默认 `https://tus.sxdata.top/tu_share/`（可切换 `http://` 或 `https://`）
- `TUSHARE_MAX_RPM`: 默认 `95`（上限 `100`）
- `TUSHARE_MAX_RETRIES`: 默认 `4`（允许 `3–5` 次）
- `TUSHARE_RETRY_DELAY_MS`: 默认 `30000`（30 秒失败重试间隔）
- `DEEPSEEK_API_KEY`: DeepSeek API 密钥（服务端环境变量）
