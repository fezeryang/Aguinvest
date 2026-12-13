# ADR-001: 混合运行时拓扑与本地存储分层选型

- **日期**：2026-12-07
- **状态**：已采纳（Accepted · M0）
- **决策角色**：Architecture & Integration / Main Agent

## 1. 背景与约束
- PRD 要求首期支持 Windows 本机运行，默认中文与人民币计价，同时前后端可独立运行并保留未来迁移长期在线服务器的能力。
- 金融计算（Polars/NumPy/CVXPY/PyPortfolioOpt/Qlib）与券商实盘接口（XtQuant/MiniQMT）均深度依赖 Python/Windows 原生环境；而当前云端开发沙箱为 Linux + Node.js v22.23.5，Python 3.11.2 缺失 `pip3` 与科学计算包。

## 2. 候选方案比较
1. **纯 Python 全栈（FastAPI + 模板/前端）**：在当前沙箱无 `pip3` 情况下无法安装 FastAPI/Uvicorn/DuckDB，M0/M1 无法在当前环境中运行验证。
2. **纯 Node.js 全栈重写所有量化算法**：违背 PRD §7“优先复用经过验证的 Python 科学计算与组合优化库，不盲目重写成熟算法”的原则。
3. **混合架构：TypeScript 控制面（Node 22 + Express + React/Vite）+ Windows 本机 Python 计算/券商侧车（DuckDB + 科学计算库）**：控制面负责 UI 工作站、HTTP API、任务调度、独立确定性规则与轻量 SQLite 元数据；重计算与券商协议由明确边界的 Python/Windows 侧车承担（通过 REST/JSON 或进程 RPC 通信）。

## 3. 决策与依据
选择 **方案 3（混合架构）**。
- 在当前开发阶段，Node 22 原生内置 `node:sqlite`（SQLite 3.54.1）和 `node:test`，可直接完成 M0 探测、确定性风控与 M1 轻量数据持久化闭环，无需等待 Python 包环境。
- 在用户 Windows 本机部署时，Python 计算侧车可无缝接入 DuckDB/AKShare/PyPortfolioOpt/XtQuant，且不会污染或耦合工作站控制面。

## 4. 风险与回滚条件
- **风险**：跨进程调用引入序列化开销（因此行情快速路径与轻量风控保留在同进程内存或低延迟通道，不跨进程阻塞）。
- **复核条件**：进入 M3（量化建模）或 M6（XtQuant 接入）前，在用户 Windows 本机完成 Python 侧车联调验证。
