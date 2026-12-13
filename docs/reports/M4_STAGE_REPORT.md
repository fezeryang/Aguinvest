# M4_STAGE_REPORT.md — Investment OS M4 阶段交付报告

> 报告时间：2026-12-08（北京时间）  
> 版本里程碑：`0.5.0-m4`  
> 门禁结论：**G4 组合与事前风控门禁已验证通过（M4-01..M4-04 达成；M0-08 Windows Python 侧车与 M1-06 券商实盘权限保持外部阻塞并物理锁定）**

## 1. 实际完成的工作与产出

1. **M4-01 投资政策、零差异复式对账与去重风控告警**：
   - 建立 `PortfolioPolicy` 与 `portfolio_policies` 表，支持单票持仓黑线上限、最低现金缓冲、组合回撤预警、偏离触发阈值、最小调仓门槛、预估滑点 bps 与多标的目标权重持久化。
   - `analyzePortfolioDriftAndAlerts` 强制校验 `Cash + MarketValue = TotalEquity` 零差异对账，自动触发 `CONCENTRATION_BREACH`、`DRIFT_THRESHOLD`、`CASH_BUFFER_LOW`、`MISSING_QUOTE` 四类告警，并按 `portfolioId:alertType:symbol:tradeDate` 幂等去重落盘至 `portfolio_alerts`，支持人工确认知晓（`ack`）。
2. **M4-02 再平衡优化器与 `HOLD_UNCHANGED` 基线对照**：
   - `buildRebalanceTradePlan` 按 A 股规则拆出 `SELL` 与 `BUY` 指令腿（卖出优先释放现金、买入严格整百股并尊重最低现金缓冲；单票突破黑线时自动计算足以回落至黑线内的最少整百卖出股数）。
   - 同表对照 **`维持现状 (HOLD_UNCHANGED)` vs `再平衡调仓方案 (REBALANCE_PROPOSED)`**，量化委托笔数、双边换手率、显性佣金/印花税/过户费、预估滑点与最大偏离收敛幅度，并给出 `worthTrading` 换手必要性评估。
3. **M4-03 独立事前风控网关与物理执行锁**：
   - 任何缺失最新实测行情、账簿对账失败、T+0 买股触发 T+1 冻结卖出、或调仓后仍突破现金/单票黑线的方案均被强制判定为 **`RISK_REJECTED`** 并附带逐条可审计原因。
   - 所有方案均持久化于 `trade_plans` 且硬编码锁定 `executionChannelStatus: 'DISABLED_PLAN_ONLY'`，绝无自动下单通道。
4. **M4-04 组合治理与再平衡工作台 UI**：
   - `src/components/PortfolioLedgerPanel.tsx` 升级为三子页签：「账簿对账与流水」「目标权重与漂移监控」「再平衡 TradePlan 与风控门」，联动真实行情刷新与历史方案追溯对比。

## 2. 验证证据与关键测试结果

- **自动化单测与服务集成测试 (`npm test`)**：**31/31** 全部通过（含 `rebalanceEngine.test.ts`、`portfolioM4Service.test.ts` 与 `storage.test.ts` 新增 M4 用例）。
- **静态类型与构建**：`npm run lint` (`tsc --noEmit`) 与 `npm run build` (`vite build`) 零报错通过。
- **真实运行应用端到端核验 (Playwright)**：
  - 在 `SHADOW_SIM` 账簿实时同步腾讯/东财最新价（贵州茅台 `1532.88`、招商银行 `42.44`），入金 ¥1,000,000 并建仓 200 股茅台后，总净值 `¥1,006,498.00`，复式对账 `Diff ¥0.00`。
  - 设定 20%/20% 目标权重与 25% 单票黑线，触发 `CONCENTRATION_BREACH` (+10.46% 偏离 / 30.46% 仓位) 与 `DRIFT_THRESHOLD` (-20.00%) 去重告警，确认已知晓后未确认计数实时递减。
  - 生成 `TradePlan` 输出 `RISK_APPROVED` 与 `HOLD_UNCHANGED` vs `REBALANCE_PROPOSED` 摩擦成本对照表（双边换手 35.05%、税费 ¥168.35、最大偏离下降 15.23%），桌面与深色移动端全程零控制台错误。

## 3. 遗留边界与下一阶段任务

- **实盘执行永久锁定**：`executionChannelStatus: 'DISABLED_PLAN_ONLY'`，等待用户在 M6 阶段书面授权与券商资格确认。
- **下一阶段（M5）**：建设影子模拟订单状态机（幂等单号、挂起/撤单/部分成交/拒单）、断网/缺价/急停混沌故障演练与 Windows QMT 联调前置验证清单。
