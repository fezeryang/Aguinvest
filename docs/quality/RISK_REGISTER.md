# RISK_REGISTER.md — 项目与系统风险登记册

| 风险 ID | 类别 | 风险描述 | 严重度 | 概率 | 缓解措施 | 负责人 | 状态 |
|---|---|---|---|---|---|---|---|
| **RISK-01** | 数据可行性 | 东方财富列表/历史接口在容器网络返回 502 / 连接失败 | 高 | 高 | 采纳 ADR-002 多源策略，以腾讯/新浪/CNINFO 为主探测源，失败如实报错不造假 | A-share Data | 监控中 |
| **RISK-02** | 运行环境差异 | 当前沙箱无 `pip3` 与 Python 量化栈，无法现场实测 DuckDB/AKShare | 中 | 确定 | 采纳 ADR-001 混合架构，Node 22 先行承载 M0/M1，Windows 侧车待本机联调 | Architecture | 阻塞待用户本机 |
| **RISK-03** | 开源合规 | `cvxportfolio` (GPL-3.0) 与 `Ghostfolio` (AGPL-3.0) 存在强传染协议风险 | 高 | 中 | 严禁复制或静态链接强 Copyleft 代码，仅借鉴数学模型与会计语义 | Open-source / QA | 已管控 |
| **RISK-04** | 数据合规与授权 | 公共网页行情（腾讯/新浪）无商业高频授权且存在频控风险 | 中 | 高 | 界面明确标注 `REAL_PUBLIC_PROBE`；M6 实盘前必须核实券商/合法行情授权 | Compliance | 已管控 |
| **RISK-05** | 实盘越权风险 | AI 幻觉输出或外部公告提示注入诱发非法下单或修改限额 | 极高 | 中 | 强制实施 ADR-003：LLM 无下单句柄，独立 RMS 模式硬锁与风控校验不可绕过 | QA / Execution | 已管控（核心代码） |
| **RISK-06** | 交接失真 | 长期项目跨会话丢失决策依据或将未完成功能误报完成 | 高 | 中 | 严格执行 `AGENTS.md` + `TASKS.md` + `STATUS.md` + `HANDOFF.md` 证据门禁 | Main Agent | 持续执行 |
