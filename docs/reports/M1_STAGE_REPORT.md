# M1_STAGE_REPORT.md — Investment OS M1 阶段反馈报告

> 报告时间：2026-12-07T17:15Z（北京时间 2026-12-08 01:15）  
> 阶段范围：M1 真实行情与数据底座（对应 `M1-01` ~ `M1-06` 与 G1 数据门禁）

---

## 1. 阶段完成工作清单

1. **M1-01 本地数仓与交易日历 (`src/server/storage.ts`, `src/core/calendar.ts`)**：
   - 基于 Node 22 内置 `node:sqlite` WAL 模式建立 `data/investment_os.db`，覆盖 16 只种子 A 股标的/指数及自选股状态、日/周/月及 QFQ/NONE K 线幂等去重表、快照流、巨潮公告、数据质量审计事件、组合主表与账簿流水表。
   - 实现 `Asia/Shanghai` 交易日历（含 2026 年周末及法定休市日）与盘前/早盘集合竞价/连续竞价/午休/尾盘/盘后状态机。
2. **M1-02 多源故障切换与 CNINFO 精准检索 (`src/server/marketService.ts`)**：
   - 实现 **腾讯 → 新浪 → 东方财富单股** 行情快照自动故障切换，切换事件写入 `data_quality_events`。
   - 修复巨潮资讯 `orgId` 绑定问题：先调用 `topSearch/query` 解析真实 `orgId`（如 `600519` → `gssh0600519`）并映射 `sse`/`szse`/`third` 板块，稳定拉取上市公司公告及 PDF 原文链接。
3. **M1-03 专业 K 线行情终端 (`src/components/MarketTerminalPanel.tsx`)**：
   - 集成 `lightweight-charts` `^5.3.0`（MIT + TradingView 归因声明），实现蜡烛图与成交量柱联动、CNINFO 公告披露日箭头标注、日/周/月周期与前复权/不复权切换、证券池筛选及任意 A 股代码即时同步。
4. **M1-04 快照录制、市场回放与延迟基线**：
   - 每次同步将真实行情快照落盘至 SQLite，支持顺序回放、帧步进与滑动定位，并实时计算样本 P50/P95/P99 网络采集延迟分位数与异常审计日志。
5. **M1-05 只读投资组合账簿 (`src/core/ledger.ts`, `src/components/PortfolioLedgerPanel.tsx`)**：
   - 隔离 `个人只读主账簿 (REAL_READONLY)` 与 `策略验证影子账簿 (SHADOW_SIM)`，支持入金、出金、买入、卖出、现金分红流水录入、安全撤销校验与 CSV 导出。
   - 强制执行 100 股买入整手校验、万 2.5 佣金（最低 5 元）+ 千 0.5 卖出印花税 + 十万分之一过户费、以及 A 股 T+1 可卖股数冻结校验；缺乏实测最新报价时市值明确返回 `null / UNAVAILABLE`。

## 2. 专业角色执行与质量审查说明

- 由于当前容器环境不支持原生多智能体并发派生（`nativeSubagentsSupported = false`），本阶段继续严格按 `ROLE_CHARTER.md` 顺序履行数据工程、实时终端、组合风控、UX 与 QA/安全角色，所有交付记录见 `docs/agents/M1_EXECUTION_LOG.md`。

## 3. 验证证据

- **单元测试 (`npm test`)**：`tsx --test src/core/*.test.ts src/server/*.test.ts` 共 13 项测试全部通过（覆盖 A 股规则、交易日历、账簿 T+1 与费用/现金对账、真实报文解析、SQLite 幂等持久化）。
- **静态检查与构建 (`npm run lint` & `npm run build`)**：`tsc --noEmit` 零错误，`vite build` 编译成功。
- **Playwright 真实浏览器端到端验证**：
  - 行情终端：`600519.SH` 实测同步 120 根真实 K 线、12 条巨潮公告并渲染 TradingView 蜡烛图与公告标注；周线切换与回放延迟面板正常。
  - 组合账簿：实测完成入金 `¥200,000.00` → 买入 `600519.SH` 100 股（扣减佣金及过户费 `¥39.85`，显示 `T+1 可卖 0 / 冻结 100`）→ 当日卖出被服务端 T+1 拦截并返回明确错误 → 撤销恢复零记录。
  - UI 审查修复：修复回放统计指标窄列换行、时间戳截断、账簿默认日期未对齐 `Asia/Shanghai` 与表格表头竖排换行问题。

## 4. 关键技术决策

1. **采用 `lightweight-charts` v5.3.0 作为终端图表核心**：MIT 许可证合规，按官方要求在界面显著展示 `Charts powered by TradingView Lightweight Charts` 归因声明。
2. **M1 采用 Node 22 内置 `node:sqlite` 作为主控本地数仓**：无额外 C++ 编译链依赖即可实现 WAL 事务持久化，后续在 Windows 本机侧车启用后按 `ADR-001` 平滑同步至 DuckDB 分析库。
3. **账簿估值严格拒绝隐式猜测**：若持有标的无本地实测最新探测价，组合市值与净值返回 `null / UNAVAILABLE` 并提示先同步真实行情，确保账簿不混入虚构价格。

## 5. 仍存在的阻塞与问题

1. **M0-08（Windows 本机 Python 侧车）**：容器无 `pip3`，DuckDB / AKShare / Qlib / CVXPY 仍需在用户 Windows 本机联调。
2. **M1-06（券商与 QMT 实盘权限）**：实盘交易与券商路由保持 `DISABLED`，等待用户明确券商资格与授权决策。
3. **容器网络限制**：东财全市场列表（`502`）、东财历史 K 线（`fetch failed`）与上交所官网列表（超时）在当前容器仍不可用，已通过腾讯主源 + 新浪/东财单股备源 + CNINFO `topSearch` 规避。

## 6. 下一阶段（M2）任务计划

按 `docs/TASKS.md` 进入 **M2（非结构化情报与 AI Harness 建设）**：
- `M2-01` 巨潮公告 PDF 原文获取、文本切分与页码/段落溯源定位
- `M2-02` 结构化公告事件抽取与持仓时间轴关联
- `M2-03` AI Harness Skill Registry 与严格类型化只读工具沙箱
- `M2-04` 持久投研任务恢复与提示注入防御测试
- `M2-05` 情报中心（Intelligence Hub）前端工作台
