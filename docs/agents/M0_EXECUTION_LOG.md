# M0_EXECUTION_LOG.md — M0 阶段按角色顺序执行与独立审查记录

> 模式：由于环境不支持原生 Subagent 派生，以下记录为主 Agent 按角色切换顺序独立执行并由独立审查角色核验的真实工作日志。

## 1. 角色交付汇总

- **[ARCH] M0-03 交付**：完成 `ARCHITECTURE.md`、`DOMAIN_MODEL.md`、`INTERFACE_CONTRACTS.md`、`ADR-001..003` 及 `src/domain/types.ts`。明确快慢路径隔离、混合运行时边界与 12 类核心业务对象。
- **[DATA] M0-02 交付**：实际编写探活脚本对 8 个 A 股公开接口发起 HTTP 请求，测得腾讯快照（943ms）、腾讯前复权日线（1494ms）、新浪快照（876ms）、东财单股快照（1973ms）及巨潮公告（487ms）真实可用；同时实测记录东财列表 `502`、东财历史 K 线 `fetch failed` 与上交所超时故障。完成 `src/core/parsers.ts` 与 `DATA_SOURCE_REGISTRY.md`。
- **[OSS] M0-04 交付**：通过外部检索逐一核实 PRD §7 全部 14+ 候选项目的真实开源许可证，标记出 `cvxportfolio` (GPL-3.0) 与 `Ghostfolio` (AGPL-3.0) 的强传染合规风险，锁定 MIT/BSD/Apache-2.0 首期引入优先级。
- **[EXEC] M0-05 规则核心交付**：实现 `src/core/ashareRules.ts`，固化板块涨跌停、100 股申报单位、T+1 可卖数量与不可绕过的独立 `evaluatePreTradeRisk` 网关；同时明确记录 XtQuant/MiniQMT 因 Linux 沙箱及缺少用户账户授权而处于 `Blocked` 状态。
- **[QA] 独立审查与验证**：
  - 审查 `ADR-002` 与 `/api/market/probe` 实现，确认故障接口绝不回退假数据；
  - 审查 `ashareRules.ts`，确认风控在 `M0_FEASIBILITY` 模式下硬性拒单、涨跌停舍入精度符合 0.01 元、PIT 校验严格比较 `availableTime <= asOfTime`；
  - 执行 `npm test`（`node:test`）、`npm run lint`、`npm run build` 及 Playwright 浏览器真实渲染与交互核验。
- **[UX] M0-06 工作站交付**：设计面向 1440px 桌面金融工作站的信息架构（5 大 M0 可用工作区 + M1–M6 明确未配置标识），支持深浅主题切换、表格等宽对齐（`tabular-nums`）与实时探测展示。
