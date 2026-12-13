# MODEL_AND_SKILL_REGISTRY.md — 模型与 Agent Skill 登记目录

> 当前阶段（M7）：M2 只读投研 Skill、M3 三表 DCF 与 PIT 因子、M4 组合再平衡风控、M5 影子 OMS/EMS 及 M7 高阶优化/异动压测/模型实验治理均已进入 **`ACTIVE_SANDBOX`** 状态；实盘交易路由永久物理锁定 **`DISABLED_PLAN_ONLY`**。

## 1. 已建设且激活沙箱运行的核心 Skill 与引擎清单（M2–M7）

| Skill / 引擎 ID | 名称 | 阶段 | 绑定核心工具 / 数据表 | 权限边界 | 当前状态 |
|---|---|---|---|---|---|
| `skill-data-quality` | 金融数据质量审计 | M1/M2 | `get_quote_snapshot`, `scan_data_quality`, `get_structured_events`, `search_announcement_chunks` | 严格只读数仓与质量审计表 | **Active Sandbox (M2)** |
| `skill-event-extract` | A 股公告事件抽取与证据定位 | M2 | `search_announcement_chunks`, `get_structured_events`, `get_portfolio_holdings`, `get_quote_snapshot` | 不可信 XML 文本隔离沙箱 | **Active Sandbox (M2)** |
| `skill-financial-three-stmt` | 企业三表联动与 DCF/相对估值 | M3 | 东财三表标准化同步、PIT 披露截断、DCF 与 `5×5` 敏感性矩阵 | 只读数仓 + 纯数学核验 | **Active Sandbox (M3)** |
| `skill-factor-research` | 因子检验与过拟合审查 | M3 | `MOM_20D`/`REV_5D`/`VOL_ADJ_MOM`/`LOW_VOL_20D`/`QUALITY_ROE`、IC/Rank IC、T+1/成本基线对照 | 只读研究库 + PIT 零泄漏审计 | **Active Sandbox (M3)** |
| `skill-counter-thesis` | 独立反方研究（Devil's Advocate） | M2/M4 | `search_announcement_chunks`, `get_structured_events`, `get_portfolio_holdings`, `get_quote_snapshot`, `evaluate_ashare_risk` | 只读，强制独立反方输出 | **Active Sandbox (M2)** |
| `skill-portfolio-rebalance` | 持仓漂移监控与再平衡风控方案 | M4 | `portfolio_policies`、零差异复式对账、`HOLD_UNCHANGED` 对照、T+1/整手独立事前风控门 | 仅产出 `TradePlanRecord`，物理锁定 `DISABLED_PLAN_ONLY` | **Active Sandbox (M4)** |
| `shadow-execution-oms` | 影子模拟订单状态机与 G5 混沌演练 | M5 | `execution_controls` (Kill Switch)、`shadow_orders` 幂等状态机、`chaos_drill_runs` | 严格限制为 `SHADOW_SIM` 账簿，`REAL_READONLY` 硬阻断 | **Active Sandbox (M5)** |
| `portfolio-optimizer-m7` | HRP/IVP/MinVar/EW 四模型组合优化与 CVaR | M7 | `src/core/advancedPortfolio.ts`, `model_experiments`, `portfolio_policies` | 仅限研究测算与政策建议导入，不自动交易 | **Active Sandbox (M7)** |
| `market-scanner-m7` | 市场量价异动扫描与 PRD §8 延迟压测 | M7 | `scanMarketAnomalies`, `runLocalLatencyBenchmark`, `/api/m7/anomalies` | 缺行情维持 `UNAVAILABLE`，严格校验 P95<=10ms | **Active Sandbox (M7)** |

## 2. 量化与预测模型治理状态

- 已通过 SQLite `model_experiments` 表建立 **Champion / Challenger 模型实验台账**：支持对比优化模型与因子实验的样本年化收益、夏普比率、最大回撤与 95% CVaR，并在晋升新 `CHAMPION` 时原子将同类型原冠军降级为 `CHALLENGER`、支持随时归档回滚。
- 当前未部署任何自动实盘选股或自动发单模型；大模型接口（`gemini-4-hydrogen`）仅作为只读投研推演助手运行，缺失密钥或上游异常时显式报错，绝不编造结论。
