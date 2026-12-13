# M0 阶段交付与核查报告（Stage Report）

- **日期**：2026-12-07
- **里程碑**：M0 现状核查、可行性验证与工程基座初始化
- **主开发 Agent**：按 Playbook §2 建立角色分工（因运行环境不支持原生 Subagent 并行派生，按角色依次交付并由 QA 角色独立核查）

## 1. 实际完成的工作
1. **仓库与本机/容器实测清点（M0-01）**：确认当前容器为 Linux x86_64（4 vCPU / 4.0 GiB RAM）、Node `v22.23.5`（内置 `node:sqlite` 3.54.1、`node:test`）、Python `3.11.2`（无 `pip3`）。保留原始项目与 `public/assets/aistudio/` 文档，建立 Express + Vite + TypeScript 全栈基座（`server.ts`）。
2. **A 股真实数据源与券商接入探测（M0-02）**：实测 8 个公开接口，确认腾讯行情快照（943ms）、腾讯前复权日线（1494ms）、新浪快照（876ms）、东财单股快照（1973ms）、巨潮资讯历史公告（487ms）真实可用；同时如实记录东财列表（502）、东财历史 K 线（fetch failed）、上交所列表（超时）及 XtQuant/MiniQMT（需 Windows 客户端与账户授权）阻塞项。
3. **架构、领域模型与 ADR 定稿（M0-03）**：产出 `ARCHITECTURE.md`、`DOMAIN_MODEL.md`（12 类对象）、`INTERFACE_CONTRACTS.md`、`ADR-001..003` 及 `src/domain/types.ts`。
4. **开源许可证审查（M0-04）**：核查全部 14+ 开源候选库真实许可证与合规风险，明确禁用 GPL-3.0 (`cvxportfolio`) 与 AGPL-3.0 (`Ghostfolio`) 代码链接，确立 MIT/BSD/Apache-2.0 优先策略。
5. **规则与风控核心及单测（M0-05）**：实现 `src/core/ashareRules.ts`（板块涨跌停、100 股申报、T+1、PIT 防泄漏、独立事前风控网关）及 `src/core/parsers.ts`，编写 `node:test` 单元测试并通过。
6. **工作站控制台与长期治理文档（M0-06, M0-07）**：建立 `AGENTS.md`、`README.md`、`PLAN.md`、`TASKS.md`、`STATUS.md`、`HANDOFF.md`、`CHANGELOG.md`、`quality/*`、`operations/RUNBOOK.md` 与 M0 工作站前端界面。

## 2. 遗留阻塞与下一步
- **阻塞**：Windows 本机 Python 科学计算侧车（M0-08）与券商/QMT 权限（M1-06）待用户确认与本机联调。
- **下一步（M1）**：推进 `M1-01`（`node:sqlite` 证券主数据与交易日历存储）、`M1-02`（多源故障切换适配器）与 `M1-03`（`lightweight-charts` 真实 K 线工作区）。
