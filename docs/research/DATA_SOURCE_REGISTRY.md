# DATA_SOURCE_REGISTRY.md — A 股数据源实测可行性登记表

> 实测日期：2026-12-07T16:54Z（北京时间 2026-12-08 00:54）  
> 测试原则：所有状态均来自容器内真实 HTTP 探活日志；公开接口访问不等同于商业分发或高频实盘授权。

| 数据源 | 接入入口 | 授权/费用状态 | 实测 HTTP 状态 & 延迟 | 覆盖字段与频率 | 已知故障/限制 | M0/M1 角色 |
|---|---|---|---|---|---|---|
| **腾讯行情快照** | `https://qt.gtimg.cn/q=sh600519,...` | 公开免费网页接口（仅个人研究探测） | `200 OK` · **943ms** (GBK, 1547B) | 现价、昨收、今开、最高/低、买卖五档、成交量(手)、成交额(万元)、时间戳 | 需 GBK 解码；无官方 SLA，高频轮询可能限流 | **M0/M1 主快照探测源** |
| **腾讯 K 线（日/周/月）** | `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get` | 公开免费网页接口 | `200 OK` · **621–1494ms** (JSON) | 日/周/月 OHLCV，支持 `qfq` 前复权与不复权（单次同步 120 根并幂等落盘 SQLite） | 仅做历史日线研究起点，需对照分红除权数据校验复权算法 | **M0/M1 K 线主源** |
| **新浪行情快照** | `https://hq.sinajs.cn/list=sh600519` | 公开免费接口（需 `Referer: https://finance.sina.com.cn`） | `200 OK` · **876ms** (GBK, 291B) | 名称、开盘、昨收、现价、最高/低、买一至买五/卖一至卖五、股数/元 | 无 `Referer` 会返回 `403 Forbidden` | **M1 第一备援快照源** |
| **东方财富个股快照** | `https://push2.eastmoney.com/api/qt/stock/get` | 公开免费网页接口 | `200 OK` · **1973ms** (JSON, 229B) | 放大 100 倍整型价格、成交量、成交额、涨跌幅 | 同域名高并发易被限流或断连 | **M1 第二备援快照源** |
| **东方财富全市场列表** | `https://push2.eastmoney.com/api/qt/clist/get` | 公开免费网页接口 | **`502 Bad Gateway`** · 2414ms | 全市场分页行情快照 | **当前容器出口实测返回 502**，稳定性差 | **降级 / 不可依赖** |
| **东方财富历史 K 线** | `https://push2his.eastmoney.com/api/qt/stock/kline/get` | 公开免费网页接口 | **`ERR fetch failed`** · 1132ms | 历史 K 线 | **当前容器网络直连失败** | **暂不可用（记录阻塞）** |
| **巨潮资讯检索与历史公告** | `https://www.cninfo.com.cn/new/information/topSearch/query` + `hisAnnouncement/query` | 证监会指定信息披露网站公开查询 | `200 OK` · **487–511ms** (JSON) | 需先用 `topSearch/query` 解析真实 `orgId`（如 `600519`→`gssh0600519`），再按 `column=sse/szse/third` 查询标题、披露时间与 PDF 链接 | 需携带 `Content-Type` 与 `Referer` 头；PDF 批量下载需严格控制并发频率 | **M1/M2 核心公告信源** |
| **上交所股票列表** | `https://query.sse.com.cn/sseQuery/commonQuery.do` | 交易所公开页面接口 | **`TIMEOUT >6000ms`** | 主板/科创板证券主数据 | 当前容器出口连接超时 | **M1 改由本地种子 + CNINFO/AKShare 补齐** |
| **AKShare** | Python `akshare` 库 | MIT 开源聚合（受各目标站点限制） | **未实测（缺 pip）** | 全市场主数据、财报、指数成分、宏观数据 | 当前沙箱无 `pip3`，待 Windows 本机实测 | **M1/M2 Windows 主数据工厂** |
| **Tushare Pro** | `api.tushare.pro` | 需注册与积分/付费订阅 | **未接入** | 结构化财报、复权因子、退市股、指数权重 | 涉及预算/Token，未经用户授权不开通 | **待用户决策备选** |
| **XtQuant / MiniQMT** | 本地 Windows QMT 客户端 IPC | 需券商开通账户与量化权限 | **阻塞（非 Windows 且无账户）** | 券商实时行情、真实持仓/资金与实盘委托 | 依赖 Windows + 券商白名单 + 用户显式授权 | **M6 实盘执行目标网关** |
