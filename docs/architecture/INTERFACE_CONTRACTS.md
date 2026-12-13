# INTERFACE_CONTRACTS.md — 跨模块接口契约

> 代码同步：`src/domain/types.ts`、`server.ts`  
> 所有跨域调用必须显式声明：输入/输出结构、错误语义、幂等键、时间语义、数据来源标签与权限边界。

## 1. 服务端 HTTP API 契约（M0 基座）

### 1.1 `GET /api/system/status`
- **职责**：返回当前主机与运行时真实状态、当前运行模式及实盘交易权限锁定状态。
- **权限**：本地只读。
- **输出要点**：
  - `operationMode`: 当前恒定返回 `'M0_FEASIBILITY'`
  - `tradingAuthorization`: `'DISABLED'`（含 `reason`）
  - `runtime`: Node 版本、OS/架构、CPU 核数、可用内存、Python 检测结果
  - `m0Gates`: G0 各检查项状态

### 1.2 `GET /api/market/probe?symbol=600519.SH`
- **职责**：对用户指定的 A 股代码执行真实实时公共数据源探测（腾讯快照、腾讯前复权日线、新浪快照、东方财富快照、东方财富市场列表、巨潮资讯公告）。
- **输入校验**：仅接受符合 `^\d{6}\.(SH|SZ|BJ)$` 格式的标准化 A 股代码，拒绝非法字符输入。
- **错误与故障语义**：
  - 单个上游超时（默认 `5000ms`）或返回 HTTP 4xx/5xx 时，该通道返回 `status: 'ERROR'`、`quality: 'UNAVAILABLE'` 与真实 `errorMessage` / `httpStatus`，**严禁使用静态或随机假数据填充**。
  - 返回字段强制携带 `origin: 'REAL_PUBLIC_PROBE'`、`receivedTime` 与 `latencyMs`。

### 1.3 `GET /api/governance/summary`
- **职责**：读取仓库中真实落盘的 `docs/TASKS.md`、`docs/STATUS.md`、`docs/research/DATA_SOURCE_REGISTRY.md`、`docs/research/OPEN_SOURCE_REGISTRY.md` 与 `docs/adr/` 文件存在性及摘要，向工作站前端提供可核查的工程状态。

## 2. 核心领域适配器接口（M1–M6 预留契约）

| 接口 | 职责边界 | 幂等与一致性要求 |
|---|---|---|
| `IMarketDataProvider` | 拉取快照、K 线与交易日历 | 每条记录必含 `(symbol, timeframe, eventTime, receivedTime, origin, quality)`；重复拉取同一日期 K 线不得产生重复行。 |
| `IAnnouncementProvider` | 抓取原始公告列表与正文 PDF | 以 `(source, externalId, contentHash)` 为幂等键；原始内容不可静默覆盖，变更需新建版本记录。 |
| `IRiskGate` | 独立事前/事中风控网关 | 纯函数 + 账户只读快照输入；任何 `OrderIntent` 必须返回 `APPROVED` 或明确的 `REJECTED` 原因码数组，不可静默放宽约束。 |
| `IExecutionGateway` | 券商订单路由与状态查询 | 必须携带全局唯一 `clientOrderId`；超时或未知状态返回 `UNKNOWN_PENDING_RECONCILE`，严禁自动盲目重发。 |
