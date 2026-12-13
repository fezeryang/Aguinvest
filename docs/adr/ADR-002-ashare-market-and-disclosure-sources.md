# ADR-002: A 股行情与公告分层数据源策略

- **日期**：2026-12-07
- **状态**：已采纳（Accepted · 基于 2026-12-07 实测数据）
- **决策角色**：A-share Data Engineer / Architecture

## 1. 实测事实依据（2026-12-07）
在开发容器内直接对 8 个公开 A 股接口进行 HTTP 探活测得：
- `qt.gtimg.cn`（腾讯实时快照）：`200 OK`（943ms，GBK）
- `web.ifzq.gtimg.cn`（腾讯前复权日线）：`200 OK`（1494ms，JSON）
- `hq.sinajs.cn`（新浪实时快照，需 `Referer`）：`200 OK`（876ms，GBK）
- `push2.eastmoney.com`（东财个股快照）：`200 OK`（1973ms，JSON）
- `push2.eastmoney.com/api/qt/clist/get`（东财全市场列表）：`502 Bad Gateway`
- `push2his.eastmoney.com`（东财历史 K 线）：`fetch failed`
- `www.cninfo.com.cn/new/hisAnnouncement/query`（巨潮历史公告）：`200 OK`（487ms，JSON）
- `query.sse.com.cn`（上交所列表）：超时（>6000ms）

## 2. 决策
1. **M0/M1 公共研究与只读探测主源**：采用 **腾讯财经（快照 + 前复权日线）** 为主、**新浪财经（快照）** 与 **东方财富个股快照** 为辅助/交叉验证源；**巨潮资讯（CNINFO）** 作为上市公司公告元数据与原文唯一核心公开源。
2. **明确标识数据等级**：上述公共接口全部标注为 `REAL_PUBLIC_PROBE`（公开互联网只读探测，存在分钟/秒级延迟与频控限制，**不视为可商用或高频实盘授权行情**）。
3. **禁止静默兜底**：东方财富列表或历史 K 线报错时，必须向接口调用方与工作站界面显式展示 `UNAVAILABLE` 与真实错误码，不得静默改用示例行情。
4. **Windows 扩展路径**：在用户 Windows 环境及确认授权后，通过 `IMarketDataProvider` 接入 AKShare（MIT）批量历史财务/全市场基础数据，并在确认 Tushare Pro / 券商 XtQuant 权限后引入授权级别行情。

## 3. 复核与替换条件
- 若腾讯/新浪公共接口出现限流或结构变更，可随时在适配器层切换至授权源（如 Tushare Pro / 券商行情），上层工作区与领域模型无需修改。
