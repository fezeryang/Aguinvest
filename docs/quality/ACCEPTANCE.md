# ACCEPTANCE.md — 需求到测试与实测证据追踪矩阵

## 2026-12-18 · M03 机会策略 · 收盘后复核

[收盘后复核方案](../agents/M03_DIAGNOSIS.md)与[初版方案](../agents/M03_UPGRADE.md)。从项目根目录运行。真实工作站脚本只读，模型流程采用进程内隔离响应。

| 验收范围 | 方法与本地结果 |
|---|---|
| 工程 | npm test 282 项通过，npm run lint 和 npm run build 通过。重启本机 3014，交易关闭 |
| 行情与行业 | python -X utf8 docs/quality/m03_audit.py 核对本地日线压缩包指纹、名称、代码、行业、成交、复合涨跌、分组与限价。17 日核对 5,577 只，18 日核对 5,578 只。18 日 109 个研究行业、涨跌各 12 只、三组次日反馈和 12 只回撤股的 60 日路径通过，过期明细与修复接口返回 409 |
| 概念 | 同一脚本核对 18 日 1,224 只去重样本、9 个来源概念的五日均值、上涨家数、成交和两类首位。热股、融资和 ETF 可比项存在缺口 |
| 研究回放 | node --import tsx docs/quality/m03_replay.ts --check-ui 验证 8 份结构化报告与线上重算一致，复核两份旧概念报告。17 日元器件 104 只研究样本、3 个候选、6 节诊断。18 日全市场、元器件五项、元器件六项均用实际行情与模拟响应测试，六项含 18 份财报和 28 条事件。故意污染初稿、判断、图表或来源后应隔离或拒绝 |
| 桌面 | python -X utf8 docs/quality/m03_desktop.py 核查 1280、1440、1920 三种桌面宽度，候选同步、材料、限价、事后对照、量价格、行业查询和回撤交互。python -X utf8 docs/quality/cross_verify.py 核查概念切换、单榜缺口、材料、场外基金与浅色主题。截图在 ../.acceptance/m03 与 ../.acceptance/cross-*.png |

使用工作站本地档案和同一家提供方的数据，无法证明原始数据完全无误。真实新模型格式、因果解释、历史行业成分与预测效果未验收。以上脚本不调用模型，不写入实际研究或资金账簿。

## 2026-12-18 · M02 第二轮修订

M02 第二轮 · 269 项测试、类型检查和构建通过。桌面分段验证相对强度、事件、异动、3 日分时、10 分钟、双股同步回放、水平线预填与指标参数。内存工作站验证监控及版本恢复。实时源间歇返回限流，未实测计费调用、L2 实流或整日连续运行。 见[逐项核对与数据权限清单](../agents/M02_REVISION.md)。


## 2026-12-18 · M02 行情终端

M02 · 258 项测试、类型检查、构建和三组桌面验证通过。回归包含时间对齐、复权冲突、刷新失败、快照隔离、跨会话绘图和全屏退出。未验全天连续性、自动 AI 调用和授权 L2 实流。见[实现、验证与限制](../agents/M02_TERMINAL.md)。

## 2026-12-17 · M01 图表交互

`npm test` 252/252，`npm run lint`、`npm run build` 通过。3014 实机 Chrome 运行 `m01_charts.py`、`m01_workspaces.py`、`m01_desktop.py` 通过。指数弹窗在 1024×576、1280×720、1440×900 下无内部溢出。覆盖悬停、锁定、方向键、拖选与复位、图例、分时与收盘切换、小图展开、占比条、矩阵和梯队。证据存于 `../.acceptance/m01-charts/` 与 `../.acceptance/m01-workspaces/`。

## 2026-12-17 · M01 六个工作区

Chrome 已验证六区、历史视图重载、日内截止分钟、20 日轮动、情绪制度切换、风险过滤、研究档案定位和共享 Harness 预填。真实归档最近 49 个交易日独立复算通过。盘中全时段与跨日基线仍待后续实测。见[证据与口径](../agents/M01_WORKSPACES.md)。

## 2026-12-17 · M01 市场指挥台桌面优化

**Verified · 桌面交互。** Chrome 1280 × 720、1366 × 768、1440 × 900、1920 × 1080 检查双表及主视图。已实测切换范围、面积、周期、深浅主题和涨跌方向，点击涨跌区间和指数，拖动、放大、检索、展开、跳转及返回。12 月 17 日复核四个行业的五项指标和排序、刷新保留及 12 月 9 日历史截面缺值处理。见[界面与实测记录](../agents/M01_BOARD.md)。

## FEED-01 · 2026-12-17

午休升级后另核 #1657–1660，股票、指数分别在 30.660 和 33.467 秒后恢复，第四批两路同时有价。北证50实时数据仍缺。

**Review**。12 月 16 日交易时段 1,162 批，12 月 17 日上午 447 批，均为正式采集库。12 月 16 日真实中转抽查及后台日志确认空表、股票到达、指数补齐三个阶段。238 项隔离测试、类型检查、构建通过。正式 3014 核对 EOD，Chrome 另用历史原始截面核验 0/8 到 8/8 时告警清除。新调度的真实收盘效果与盘中稳定性仍待复验。见[分源指标与证据](../agents/MARKET_FEED.md)。

## 2026-12-16 · 多平台人气与跨行业主线

STRATEGY-05 · 235 项测试通过。桌面验证 16 组候选切换、143 家双榜并集、4 只场外基金各 4 期、历史报告隔离与引用、正文漏列和失效阈值提示。仅验收数据与界面，未验证收益。见[研究与验证记录](../agents/STRATEGY_05.md)。

## 2026-12-16 · 题材传导与深度回撤

STRATEGY-04 · 已验证连续收盘同步、18 组题材切换、龙头演化、财报和事件筛选、人气快照及汽车产业链专题 17 个引用。回撤报告 7469333c-685b-45a2-89c3-fa18e65d1d4e 覆盖 12/12，45 组引用可追溯。桌面复核待核标记与原文并列、逐行点击材料、切换明暗主题及两个窗口尺寸，留图 ../.acceptance/pullbacks-comparison.png。未验证预测收益或事件因果。见[研究与验证记录](../agents/STRATEGY_04.md)。

## FEED-01 · 2026-12-16

**Review**。12 月 15 日后台收盘、双接口比对、三股跨模块与八区桌面复核通过。12 月 16 日 09:30–11:30、13:00–13:22 真实开盘 718 批，股票有价 644 批、指数有价 672 批。58 段股票及 42 段指数零有效报价均恢复至有数据。升级后 48 批分源记录和桌面自然断流复测已核对。实际 429、超时、北证50缺失及全天可用性仍待复验。见[口径和逐批证据](../agents/MARKET_FEED.md)。

## 2026-12-15 · 龙头研究与场内外观察

STRATEGY-03 · 3014 实测盘中及收盘各两轮 DeepSeek V4 Pro，8/8 盘中观察股可对照收盘，全部正式引用、材料时点和 SHA-256 通过校验。桌面 Chrome 1440×960 与 1280×800 实测切榜、行业联动、归档、成交量、五档、证据明细和主题切换。199/199 项测试、类型检查和构建通过。未验证模型预测收益。 见[实测与口径](../agents/LEADER_DESK.md)。

## 2026-12-15 · 专项反例复验

[修复验收](../reports/CORE_REPAIR_2026-12-15.md) · 当前目录约束下原脚本 20/21，P6 缺目录不予通过。加入已上市对照，保留无目录拒绝，共 22/22。已另测图表证据回读、手工对账差异阻断、重复结算、费用临界值和挂单预留。AT-P01、AT-R01 继续按整项复核。

## 2026-12-15 · 现行产品验收补充

[审核报告第 6 节](../reports/PRODUCT_AUDIT_2026-12-15.md)逐条对应 V3 的 15 项验收。AT-P01、AT-R01 本次未通过，其余 13 项有局部证据，均缺整体验收。详见[21 项专项检查](../../../.acceptance/product-audit-20261215/checks.json)及[电脑端操作记录](../../../.acceptance/product-audit-20261215/desktop.json)。工程回归通过不替代上述复验。

## 2026-12-15 · 盘中行情时间

161 项测试通过，lint 和 build 通过。桌面 Chrome 观察到平安银行源时间 14:24:36 → 14:24:45，浏览器拦截单股请求后出现 STALE，恢复至 14:25:03。分钟 205/205，市场 5,307 只有效报价、7 项指数，页面错误 0。 见[行情记录](../agents/LIVE_MARKET.md)。

## 2026-12-15 · 电脑端界面范围

按用户要求，后续界面验收仅覆盖电脑端。下文已有手机尺寸记录仅保留为历史证据。

## 2026-12-15 · 机会策略

本机 Chrome 1440×900 与 1280×720 已验证模式、排序、来源筛选、原文、公司财报及研究参数。实测 msa-2ef50e4e 已逐项展开引用并核对 JSON 导出。157 项自动化测试、类型检查和构建通过。增加缺失日、可用时点、冻结、错引与漏引测试。行情和材料有不同截止时间，不代表完整资料覆盖或预测检验。 见[题材验证记录](../agents/STRATEGY_RESEARCH.md)。

Chrome 桌面与窄屏核对行业跳转、折叠记忆、ST 筛选、双榜联动、来源与导出。实测使用 12 月 14 日历史收盘。模型反证仅辅助复核。 见[验证记录](../agents/STRATEGY_RESEARCH.md)。

## 2026-12-15 · 真实 DeepSeek 情报对照

156 项测试通过，类型检查与生产构建通过。Chrome 在 1440 和 390 像素下验收发布日筛选、区间切换、N2 跳转、情报筛选和论证切换。真实 DeepSeek 对照已完成，未验证准确率。复核脚本见 intelligence_charts_verify.py 和 stock_impact_verify.py。 见[三股实测](../reports/DeepSeek-2026-12-15.md)。

## 2026-12-15 · 实时情报与个股影响

Chrome 1440 和 390 像素检查、平安银行政策到证据跳转、切换贵州茅台与股吧链接核对、情景输入预览通过。上海时间 12:18:42、12:18:57、12:19:12 收到连续新浪批次，第三批的最新发布时间前进。证据见 ../.acceptance/live/sse.json 及同目录截图。首轮未验收真实模型，新增实测见上节。持续运行和预测效果待验收。 详见[实现与验证](../agents/LIVE_INTELLIGENCE.md)。

## 2026-12-14 · AI 真实实验与后续 P0 闸门

- 运行证据：`../.acceptance/ai/disclosure.json`；`deepseek-flash`、`run-5be19aa4`、8,586 tokens、7/7 引用通过当前核验。
- 回归证据：`../.acceptance/ai/test-2.log`，`136/136` 通过。
- 真实缺口：公告 `1225620612` 实际 3 页/81 切片，指定公告研究上下文当前最多读取 40 个切片；当前实验引用均在第 1 页，不能宣称全文上下文已覆盖。
- 下一轮 P0：AI-03 持仓隔离、AI-04 公告全文覆盖、AI-07 时点冻结；随后 AI-05 图表证据绑定和 AI-06 预测版本联动。详细验收见 `docs/TASKS.md` 与 `docs/reports/AI_REAL_EXPERIMENT_2026-12-14.md`。
- 工程复核：`npm test` 136/136、`npm run build` 通过；
- `npm run lint` 因现有 `src/components/IntelligenceRadar.tsx` 来源映射缺少 `eastmoney` 键而失败，归入 AI-08 前置修复项。

---

## 2026-12-14 · OPS-01 本机持续运行

在 PowerShell 7 中执行 `./workstation.ps1 start`。原有 Node 40084 保持运行，守护进程 46028 接管。仅监听 127.0.0.1。证据保存在 `../.acceptance/runtime/`。

- `python -X utf8 docs/quality/workstation_smoke.py` 实际点击八个工作区、展开量价、刷新系统状态，检查 HTTP 与浏览器错误。15 条 API 路径成功。关闭 Chrome 后重新读取独立 API 的服务器时间和交易锁。见 `chrome.log`、`market.png`、`terminal.png`、`settings.png`。访问终端会同步行情。
- `npm run build` 后执行 `./docs/quality/workstation_recovery.ps1`。使用独立目录、空 SQLite、独立端口和实际服务代码，未带行情凭据。重复启动复用进程，结束隔离 Node 后前端和 API 恢复，验证重启和主动停止后无误拉起。首次恢复实测 14.44 秒，见 `recovery.log`。
- 本地守护不负责刷新上游行情。13:34 复查平安银行当日 1 分钟返回 422 UNAVAILABLE。未做注销后自启、真实跨收盘、长时间压力或独立 QA 验收。

## 2026-12-14 · Windows V4 行情与取证

基线 `028127c858411a1977c32da45f14b6ca4a4ec3c1` 加未提交工作区。`npm test` 136/136，`npm run lint`、`npm run build` 通过。用本机 `./workstation.ps1 start` 后执行 `python -X utf8 docs/quality/terminal_<名称>.py`。以下均为主执行者用真实 Chrome 无头模式验证。日志 `../.acceptance/trace/{check-*,final-*}.log`，截图在同目录。数据日期和自选池随本地状态变化。

| 脚本 | 实际核对 | 截图 |
|---|---|---|
| verify | 平安银行 2026-09-11 至 12-11 共 60 根前复权日线，首尾 +5.31%，收盘最大回撤 -4.92%。行业上涨 23/42，全市场 2924/5579。候选和账簿核对沿用一次请求，未调用模型。1920、1280、390 宽度 | process、sources、analysis、industry-jump、drawdown、ledger、view390 |
| periods | 平安银行与招商银行同日窗口，分时和 1/5/15/30/60 分钟指定 12-11 后为 240/240/48/16/8/4 根，另测周月日与不复权 | compare、minute、周线、月线、unadjusted |
| faults | 公告日期定位。Playwright 模拟断网保留同证券历史，403 清空，恢复实源后可研究 | disclosure、offline、denied、recovered |
| audit | 单帧禁播。最终缓存池 7 只合格、2 只触发。另次 `--sync` 实取 8 份快照和 8 组日线，见 rules.log。格尔软件选区 480 根，未触发 111 次，排除重叠 80 次，31 次可观察，16 次后五日上涨。点柱子重选当时 21 根 | replay、scan-sync、scan-detail、rule-history、rule-selected |
| disclosure | 000001.SZ 的 1225620612 公告，PDF 去重、关联交易中性分类、第 1 页引文、账簿预选和跨证券拒绝 | announcement-linked、announcement-pdf、announcement-ledger、announcement-return |

历史复核没有计算成交可行性或费用。盘中当日分钟未取到、真实多帧、跨收盘自动刷新、独立 QA 及实际到期预测未验收。

---

## 历史版本记录 · 以下环境和结论仅供追溯

| 需求 ID | 能力描述 | 当前阶段覆盖范围 | 验证方式 | 实测证据 | 门禁状态 |
|---|---|---|---|---|---|
| **FR-01** | 市场终端与工作区 | 完整交付：五大 A 股指数全景、涨跌停/行业分布、涨跌停价与最小买单规则、L1/L2 与双时间戳披露、`MA5/MA20/MA60/BOLL(20,2)`、多标的归一化对比、SQLite 工作区预设、个股 1 行内联五维遥测条与「全维诊断与前瞻」子视图（五维评分、`MACD/RSI14/KDJ/ATR14/VWAP20/60`、支撑压力梯子与 1–5D 三情景 SVG 价格走廊）；「大盘与板块」4 子页签紧凑折叠架构覆盖 8 大宽基指数、双环 2026 动态策略中枢与热点四层分级矩阵、109 行业 12 态领涨/领跌结构、双轴交互气泡图/双向柱图、同板块低位套利链、asking 超跌榜及全链路双向跳转 | Playwright 真实浏览器交互 + `marketTerminalMath.test.ts` + `marketSectorEngine.test.ts` + `stockPredictiveEngine.test.ts` + `/api/terminal/*` & `/api/market-structure/*` | 实测 8 大指数与 5,579 只 A 股 / 109 行业全量同步、`600519.SH` 五维诊断与 SVG 1–5D 价格走廊、双环策略与 4 层分级、双轴气泡图与双向柱图、全链路零错乱跳转与浅/深/移动端零溢出 | **M7 达成** |
| **FR-02** | 市场感知与实时计算 | M7 增强：自选与核心标的异动扫描（RVOL/1D涨跌/20D突破/波动率）与 PRD §8 本地处理延迟压测（含 M1 回放器与分位数统计） | `advancedPortfolio.test.ts` + `/api/m7/anomalies` + Playwright | 实测 16 只标的 40 轮压测 `P50=0.155ms, P95=0.489ms, P99=1.723ms`（达标 `<=10ms/<=50ms`），缺价标 `UNAVAILABLE` | **M7 沙箱达成（高频盘口流待 Windows 侧车）** |
| **FR-03** | 金融数据平台与治理 | Node 22 WAL SQLite 持久化、幂等 bar upsert、腾讯→新浪→东财自动容错切换与质量事件审计 | `storage.test.ts` + `marketService.ts` | 幂等去重与多源降级落盘验证通过 | **M1 达成** |
| **FR-04** | 非结构化情报工程 | M7-10 升级交付：巨潮公告按需刷新、SSRF 白名单 PDF 归档切片、全文关键词检索、事件类型/持仓筛选、置信状态与 PIT 双时间戳，东方财富/新浪 7×24 实时快讯接入（HTTPS 白名单 + XML 隔离）以及防事后复盘与时效门禁透明审计清单（剔除 >24h 快讯、>7d 旧公告及收评/涨停复盘） | `intelligence.test.ts` + `shortTermLeaderEngine.test.ts` + `/api/intelligence/short-term-radar/ai-forecast-stream` + Playwright 实测 | 实测实时拉取 32 条 24h 快讯并硬过滤 4 条过往旧公告与事后复盘，界面逐条展示「已纳入推演 (36) / 已剔除过期与事后复盘 (4)」审计清单 | **M7 达成** |
| **FR-05** | AI Harness | M7-15 升级交付：8 项标准化 Agent Skills、8 个只读工具契约、「个股360°前瞻预测」4 阶段 SSE 多情景推演工作台（融合技术/VWAP 筹码/双环板块/Reverse DCF/隔离公告 + SQLite `stock_ai_forecasts` 持久化 + 一键沉淀假设）、大盘与全板块领涨/领跌状态 DeepSeek SSE 4 阶段研判台（内置双环 2026 反教条校准与板块抽屉行内诊断）、短线 SSE 5 阶段推演流水线与双环监控条、零注入 GFM Markdown 渲染引擎、中短线 6 因子拆解、财报/公告精准问答与深度研报、认知六分层、独立反方核查、人工复核签认与提示词注入 100% 阻断 | `harnessGuard.test.ts` + `aiHarnessFlow.test.ts` + `midShortFactorEngine.test.ts` + `intelligenceQaFlow.test.ts` + `shortTermRadarFlow.test.ts` + `marketSectorService.test.ts` + `stockPredictiveService.test.ts` + Playwright | 实测个股 360° 推演与注入拦截、板块抽屉行内 SSE 深度诊断、2026 实情校准落盘与浅/深/移动端零溢出通过 | **M7 达成** |
| **FR-06** | 量化与专业建模 | M7-15 升级：实盘 4 模式量化选股器（对接今日 5,579 只全市场与双环阶段）+ 3 套动态策略池一键联动 + 7 大截面 PIT 因子（新增 `VOL_PRICE_BREAKOUT`/`OVERSOLD_LIQ_BOUNCE`）+ HRP/CVaR 一键套用今日双环风控约束 + Champion/Challenger 实验台账原子切换回滚 | `quantEngine.test.ts` + `advancedM7Service.test.ts` + `/api/quant/live-screener` + Playwright | 实测实时命中 12 只实盘候选与 3 套动态池、HRP 一键带入现金≥75%/单票≤15% 双环约束、`MIN_VAR` 冠军切换与 0 次 PIT 未来泄漏 | **M7 达成** |
| **FR-07** | 金融与投资建模 | M7-15 升级：东财真实三表对齐、PIT `disclosedDate` 截断、杜邦拆解、恒等式校验、两阶段 DCF + `5×5` 敏感性矩阵，以及二分法反推 Reverse DCF 隐含 5Y FCF 增速与 2026 双环择时共振卡片 | `financialModel.test.ts` + `stockPredictiveEngine.test.ts` + Playwright 实测 `600519.SH` | 12 期三表差额 `¥0.00`，PV+TV=EV 校验通过，实测 `600519.SH` 内在价 `¥909.39`、隐含 5Y 增速 `+21.3%`（高估透支）与双环择时共振正常展示 | **M7 达成** |
| **FR-08** | 机会与策略生命周期 | M3 完整交付 + M7-09 联动：`OpportunityThesis` SQLite 持久化卡片（支持估值、因子、公告事件、中短线财报问答及短线龙头先手预判一键沉淀）及研究/验证/观察/证伪状态流转 | `storage.test.ts` + `quantValuationService.test.ts` + `intelligenceQaFlow.test.ts` + `shortTermRadarFlow.test.ts` + Playwright | 实测短线预判一键沉淀 `宋城演艺 (300144.SZ)` (`thesis-d115f8d6`) 与 `600519.SH`/`600036.SH` 假设流转，严禁自动下单 | **M7 达成** |
| **FR-09** | 投资组合持续管理 | M7 增强：M4 对账/再平衡 + `M7-01` HRP/CVaR 四模型优化 + `M7-04` 历史净值、TWR/MWR(XIRR)、分红费用归因与 `TradePlan` 反事实对照 | `rebalanceEngine.test.ts` + `advancedPortfolio.test.ts` + `portfolioAttribution.test.ts` + Playwright | 119 日组合优化 `CVaR>=VaR` 成立；122 日归因曲线成功对齐 `000001.SH` (121 日) 并输出反事实 Alpha | **M7 达成** |
| **FR-10** | 交易执行与独立风控 | M5 完整交付 + `M6-PRE` 只读侧车模板：独立风控门、`SHADOW_SIM` OMS/EMS、Kill Switch；实盘物理锁定 `DISABLED_PLAN_ONLY` | `shadowExecution.test.ts` + `sidecar/windows_qmt_sidecar_readonly.py` | 影子 OMS 对账闭环与只读侧车 `POST 403` 硬拒单核验通过 | **M5/M6-PRE 达成 · 实盘物理禁用** |
| **FR-11** | 生产运维与安全 | M7-15 增强：7 大 G5 混沌演练 + 只读侧车自检 + 89 项确定性单测（含个股前瞻引擎、实盘量化选股、Reverse DCF、双环情绪/四层热点/2026 策略校准/大盘板块引擎、GFM Markdown 与 JSON 容错解析）与桌面/移动端 Playwright 回归 | `npm test` / `lint` / `build` / `chaos-drill` / Playwright | `89/89` 单测通过、G5 混沌演练 `7/7` 通过、桌面+移动端零报错零溢出 | **M7 达成** |

