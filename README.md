# Investment OS — A 股 AI 原生个人投资管理平台

面向中国 A 股、服务个人真实资金投资的 AI 原生投研与资产管理基础设施。当前处于 **M0（现状核查、可行性验证与工程基座初始化）** 阶段。

## 当前运行模式与能力边界

- **当前模式**：`M0_FEASIBILITY`（工程基座与真实数据源只读探测）
- **交易权限**：`DISABLED`（严禁实盘下单；未配置任何券商账户与密钥）
- **已验证可运行能力**：
  - 全栈工作站服务（Express + Vite + React，端口 `3000`）
  - 真实 A 股公共行情与公告只读探测接口（`/api/market/probe`）：实测可访问腾讯实时快照、腾讯前复权日线 K 线、新浪实时快照、东方财富个股快照、巨潮资讯（CNINFO）历史公告查询
  - 确定性 A 股交易规则、Point-in-Time 时点校验与独立事前风控网关核心引擎（`src/core/ashareRules.ts`）及 `node:test` 单元测试套件
  - M0 投资工作站桌面界面：系统与环境诊断、A 股真实行情与公告探测台、A 股规则与风控沙箱、开源/数据源登记视图、任务队列与架构交接视图
- **明确未配置 / 阻塞能力**：
  - Python 量化计算栈（本容器缺 `pip3` 及 `numpy`/`duckdb`/`akshare`/`cvxpy` 等科学计算包，待 Windows 本机环境就绪）
  - 券商实时行情与实盘通道（XtQuant/MiniQMT 依赖 Windows 本机券商客户端与用户实盘账户授权）
  - 组合账簿持久化、非结构化 PDF 解析、AI Agent 研究工具链（规划于 M1–M4 逐步交付）

## 本地启动与验证

```bash
# 1. 启动 Express + Vite 工作站（http://localhost:3000）
npm run dev

# 2. 运行 A 股规则、风控与行情解析单元测试
npm test

# 3. TypeScript 静态类型检查与 Vite 构建
npm run lint
npm run build
```

## 关键文档导航

- 仓库开发规范：`AGENTS.md`
- 跨会话恢复入口：`docs/HANDOFF.md`
- 当前状态快照：`docs/STATUS.md`
- 里程碑与任务队列：`docs/PLAN.md`、`docs/TASKS.md`
- 架构与领域模型：`docs/architecture/ARCHITECTURE.md`、`docs/architecture/DOMAIN_MODEL.md`
- 数据源与开源调研：`docs/research/DATA_SOURCE_REGISTRY.md`、`docs/research/OPEN_SOURCE_REGISTRY.md`
