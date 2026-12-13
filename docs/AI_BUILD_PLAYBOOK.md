# AI_BUILD_PLAYBOOK.md — 长期开发协作与工程治理基线

> 权威基线源文件：`public/assets/aistudio/02_AI_BUILD_PLAYBOOK_e26fb47a.md`（版本 1.0 · 2026-12-06）。  
> 当前开发容器环境声明见 `AGENTS.md` 与 `docs/agents/ROLE_CHARTER.md`。

## 核心机制摘要

1. **角色分离与独立审查**：Architecture、A-share Data、Financial Intelligence、Real-time Market、AI Harness、Quant Research、Financial Modeling、Portfolio & Risk、Execution & Compliance、Product & UX、QA/Security、Open-source Research 各自拥有清晰模块边界。高风险模块（回测、风控、非结构化抽取评测）由独立审查角色核验。
2. **证据优先于自我声明**：禁止把“页面完成”或“预计可用”计入完成。核心数学与交易规则必须有 `node:test` 确定性单测与交叉核验；真实接口必须有 HTTP 实测记录与错误边界处理。
3. **交接连续性**：每次会话结束必须同步更新 `docs/TASKS.md`、`docs/STATUS.md`、`docs/HANDOFF.md` 与 `docs/CHANGELOG.md`。
4. **用户审批红线**：真实资金交易权限、风控限额调整、收费数据采购、敏感系统权限及产品核心定位变更，必须暂停对应项并等待用户明确授权。
