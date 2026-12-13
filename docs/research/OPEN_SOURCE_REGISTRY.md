# OPEN_SOURCE_REGISTRY.md — 开源项目审查与复用边界登记表

> 依据 `01_PRODUCT_REQUIREMENTS.md` §7 与 `02_AI_BUILD_PLAYBOOK.md` §3.3 编制。  
> 所有许可证均已通过外部检索核实（2026-12-07）；严禁直接复制或静态链接 GPL/AGPL 强传染性代码至核心工程。

| 候选项目 | 官网/仓库入口 | 许可证 | 对应需求 | Windows / A 股适配评估 | 审查结论与复用边界 |
|---|---|---|---|---|---|
| **AKShare** | `akfamily/akshare` | **MIT** | FR-03, FR-04 | 专为中国市场设计，Windows/Python 兼容性佳；依赖第三方网页抓取，易受反爬影响 | **M1/M2 Windows 侧车适配集成**：仅作为 Python 数据采集适配器，不作实时低延迟源，需加质量校验与缓存 |
| **Tushare / Tushare Pro** | `waditu/tushare` (`tushare.pro`) | **BSD-3-Clause**（SDK） | FR-03 | A 股历史/财务结构规整；高级/高频数据需积分或付费 Token | **待用户授权后适配**：未获用户付费预算前不自动采购；代码侧仅保留接口抽象 |
| **XtQuant / MiniQMT** | `dict.thinktrader.net` | **专有商业条款**（社区包装器多 MIT） | FR-01, FR-10 | 仅限 Windows 本机客户端 + 合作券商实盘/仿真账户权限 | **M6 唯一候选券商网关**：仅作为独立可替换 `IExecutionGateway` 适配器，待用户账户与资格确认 |
| **OpenBB** | `OpenBB-finance/OpenBB` | **Apache-2.0** | FR-03, FR-05 | Python 生态，全球市场偏强，A 股覆盖较弱 | **仅参考架构**：借鉴其 Provider 抽象与 Tool 注册模式，不整体引入其庞大依赖 |
| **Lightweight Charts** | `tradingview/lightweight-charts` | **MIT**（须保留归因链接） | FR-01 | Web/TS 原生，性能极佳，完美支持 K 线、成交量与事件标记 | **M1 直接引入前端**：用于交互式 K 线与分时图表，界面须按许可证要求保留 TradingView 归因 |
| **Apache ECharts** | `apache/echarts` | **Apache-2.0** | FR-01, FR-09 | 中文生态与热力图/风险矩阵/归因图表完备 | **M1/M4 直接引入前端**：用于行业热力图、组合归因、分布与相关性矩阵 |
| **Docling** | `docling-project/docling` | **MIT**（下游模型权重另核） | FR-04 | PDF/表格结构化解析强，需评估中文财务报表与扫描件表现 | **M2 候选组件**：在 Windows Python 侧车针对真实 CNINFO PDF 公告做抽取基准测试后决定 |
| **PaddleOCR** | `PaddlePaddle/PaddleOCR` | **Apache-2.0** | FR-04 | 中文扫描件与印章表格识别业界领先，支持 Windows CPU/GPU | **M2 扫描件兜底组件**：仅当原生 PDF 文本流失效时触发 OCR |
| **Agent Skills / MCP** | `agentskills.io` / `modelcontextprotocol.io` | **开放规范（MIT/Apache）** | FR-05 | 标准化能力包与工具协议，符合跨模型路由需求 | **M2 直接采纳协议规范**：自行实现最小权限与输入隔离沙箱，不直接信任第三方 Skill 包 |
| **Microsoft Qlib** | `microsoft/qlib` | **MIT** | FR-06, FR-08 | 含因子库、时点回测与模型训练范式，支持 A 股样本 | **M3 隔离研究集成**：在研究沙箱内复用因子计算与验证思路，不直接驱动实盘交易 |
| **RD-Agent** | `microsoft/RD-Agent` | **MIT** | FR-06, FR-11 | 自动化因子/模型研发循环，依赖成本与隔离要求高 | **M7 长期参考**：仅在具备独立沙箱与预算管控后评估引入 |
| **DuckDB** | `duckdb/duckdb` | **MIT** | FR-03, FR-06 | Windows 单文件进程内 OLAP 极快，兼容 Parquet/Polars | **M1/M3 Windows 核心数仓**：作为本地历史行情/财务/PIT 特征分析引擎（当前容器暂用 `node:sqlite` 过渡） |
| **Feast / MLflow** | `feast-dev/feast` / `mlflow/mlflow` | **Apache-2.0** | FR-03, FR-06 | Feast 偏重在线集群，MLflow 实验追踪轻量可行 | **按需取舍**：M0/M1 不安装 Feast；M3 评估轻量本地 MLflow 或 SQLite 实验表 |
| **NumPy / SciPy / Polars / statsmodels / scikit-learn / LightGBM / CVXPY** | PyPI / GitHub | **BSD / MIT / Apache-2.0** | FR-06, FR-07, FR-09 | 成熟科学计算基石，Windows wheel 完备 | **M3/M4 强制优先封装**：所有统计回归、优化求解严禁手写替代 |
| **PyPortfolioOpt / skfolio** | `PyPortfolio/PyPortfolioOpt` / `skfolio/skfolio` | **MIT** / **BSD-3-Clause** | FR-09 | PyPortfolioOpt 适合 MVO/RP 基线；skfolio 与 sklearn 流水线整合好 | **M4 直接封装使用**：统一输入协方差矩阵、预期收益与约束校验层 |
| **cvxportfolio** | `cvxgrp/cvxportfolio` | **GPL-3.0**（强传染） | FR-09 | 多期组合优化参考价值高，但 GPL-3.0 限制衍生作品闭源分发 | **仅参考算法思路**：严禁直接链接或复制其代码；如需多期优化，基于 Apache-2.0 的 CVXPY 自行建模 |
| **QuantStats** | `ranaroussi/quantstats` | **Apache-2.0** | FR-09 | 绩效指标与撕页报告丰富，但不能取代投资会计账簿 | **M4 辅助评估**：仅用于事后绩效指标对照，账簿与 TWR/XIRR 核心自建校验 |
| **Portfolio Performance / Ghostfolio** | `portfolio-performance/portfolio` / `ghostfolio/ghostfolio` | **EPL-1.0** / **AGPL-3.0**（强网络传染） | FR-09 | PP 的复式投资账簿与分红/拆股模型极严谨；Ghostfolio 为 AGPL-3.0 | **仅参考账簿与业务模型**：绝不复制 Ghostfolio 代码；借鉴 PP 的多账户、资金流水与 TWR/MWR 会计口径 |
| **vn.py / NautilusTrader** | `vnpy/vnpy` / `nautechsystems/nautilus_trader` | **MIT** / **LGPL-3.0** | FR-10 | vn.py 对国内期货/CTP/QMT 生态适配深；Nautilus 事件驱动回测与订单状态机严谨 | **M5/M6 参考与按需适配**：状态机与风控设计借鉴两者精华；具体网关视用户券商决定 |
| **Apache Flink** | `apache/flink` | **Apache-2.0** | FR-02 | 事件时间与水位线（Watermark）理论标杆，但 JVM 集群过重 | **仅参考水位线架构思想**：本机 Windows 首期绝不部署 Flink 集群 |
