# DOMAIN_MODEL.md — 统一领域模型与语义约束

> 代码映射：`src/domain/types.ts`  
> 原则：全系统共享统一的证券标识、价格单位（人民币元 CNY）、数量单位（股，买入手数为 100 股整数倍）、交易时区（`Asia/Shanghai`）及时间语义。

## 1. 全局时间与真实性语义

所有数据与事件对象必须显式区分以下时间字段（均采用 ISO-8601 带时区或明确 UTC 时间戳，展示层统一转换 `Asia/Shanghai`）：

- `eventTime`：事件实际发生或行情撮合时间（源时间）。
- `disclosedTime`：交易所/巨潮/媒体正式对外披露时间。
- `receivedTime`：本系统采集器实际收到字节流的时间。
- `availableTime`：按 Point-in-Time（PIT）规则允许研究/决策使用的可用时间。
- `revisedTime`：后续发生财报更正、公告补充或复权因子修订的时间。

真实性标签 `DataOriginTag`：
- `REAL_PUBLIC_PROBE`：公开互联网接口实测直采（非商用授权实时行情）。
- `REAL_AUTHORIZED`：经核验授权的券商/商业数据接口实时或历史数据。
- `DELAYED`：明确存在延迟的真实市场数据。
- `SIMULATED`：回测/影子/压力测试生成的仿真数据（严格隔离）。
- `UNAVAILABLE`：采集失败、未授权或字段缺失（禁止用 0 替代）。

## 2. 核心业务对象（12 类）

| 对象 | 唯一标识规范 | 核心约束与状态机 |
|---|---|---|
| **1. Instrument / Security** | `<code>.<EXCHANGE>`（如 `600519.SH`, `000001.SZ`, `300750.SZ`, `688981.SH`, `830799.BJ`） | 包含 `board`（`SH_MAIN`/`SZ_MAIN`/`CHINEXT`/`STAR`/`BSE`）、`stStatus`（`NORMAL`/`ST`/`STAR_ST`）、`listingStatus`（`LISTED`/`SUSPENDED`/`DELISTED`）、涨跌停幅、买入最小单位（100 股）。 |
| **2. MarketData / Bar / OrderBook** | `(symbol, timeframe, eventTime, source, adjustment)` | `adjustment` 明确为 `NONE`（不复权）/ `QFQ`（前复权）/ `HFQ`（后复权）；区分快照与逐笔，不将买卖五档推断直接称作“主力资金”。 |
| **3. Document / Evidence** | `docId` + `contentHash` (SHA-256) | 保存 `sourceUrl`、原文本地路径/位置（页码、段落索引）、`disclosedTime`、`receivedTime`、不可静默覆盖。 |
| **4. FinancialEvent / EntityRelation** | `eventId` / `relationId` | 必须绑定 `evidenceRefs`（原文引用）、数值与单位、置信状态（`CONFIRMED`/`INFERRED`/`CONFLICTED`/`UNKNOWN`）、实体有效期。 |
| **5. Feature / Factor** | `(factorId, version)` | 记录数学定义、依赖字段、计算周期、`availableTime`（严格满足 `availableTime <= asOfTime`）。 |
| **6. ResearchTask / Experiment** | `taskId` / `experimentId` | 状态：`PENDING` → `RUNNING` → `SUCCEEDED`/`FAILED`/`CANCELLED`；保存数据快照版本、参数、工具调用轨迹与成本。 |
| **7. Model / Forecast** | `(modelId, version)` | 区分 `RESEARCH` / `SHADOW` / `PRODUCTION` / `RETIRED`；无可靠预测时返回 `UNKNOWN`，不以 LLM 文本自信度充当统计概率。 |
| **8. Opportunity / Thesis** | `opportunityId` | 状态机：`CANDIDATE` → `RESEARCHING` → `VERIFIED` / `INSUFFICIENT_EVIDENCE` / `REJECTED` → `WATCHING` → `DECISION_CANDIDATE` → `TRACKING` → `INVALIDATED` / `ARCHIVED`。 |
| **9. Portfolio / InvestmentPolicy** | `portfolioId` | 区分 `REAL_READONLY`、`REAL_MANAGED`、`STRATEGY_SUB`、`SHADOW_SIM`；投资政策缺失关键限制时严禁 Agent 擅自补全。 |
| **10. Position / LedgerEntry** | `entryId` | 区分 `totalShares`（总持仓）与 `sellableShares`（T+1 可卖股数）、`frozenShares`；账簿流水不可篡改，更正采用红冲/冲正条目。 |
| **11. Signal / Decision / TradePlan** | `planId` | 严格区分信号与交易计划；决策包含“维持现状（HOLD_UNCHANGED）”与候选方案对比，记录模型与快照引用。 |
| **12. Order / Fill / RiskCheck** | `clientOrderId`（幂等键） | 订单状态：`DRAFT` → `RISK_APPROVED` / `RISK_REJECTED` → `SUBMITTED` → `PARTIAL_FILLED` / `FILLED` / `CANCELLED` / `REJECTED` / `UNKNOWN_PENDING_RECONCILE`。 |
