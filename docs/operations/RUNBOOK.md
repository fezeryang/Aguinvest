# RUNBOOK.md — Investment OS 运行与应急操作手册

## 1. 日常启动与健康检查

1. **启动服务**：在仓库根目录运行 `npm run dev`（端口 `3000`）。
2. **健康核验**：
   - 访问 `http://localhost:3000/api/system/status` 确认 `operationMode: "M0_FEASIBILITY"` 及 `tradingAuthorization.status: "DISABLED"`。
   - 运行 `npm test` 确认规则引擎与解析器单测全部通过。

## 2. 上游数据断流处置

- 若 `/api/market/probe` 中某数据源返回 `502` 或超时：
  1. 界面会明确显示 `UNAVAILABLE` 及原始错误，**切勿修改代码返回假行情**。
  2. 切换查看备用源（如腾讯快照失败时核对新浪快照），并在 `docs/STATUS.md` 记录故障时段。

## 3. 紧急停止（Kill Switch）与权限撤销原则（M5/M6 预置规范）

- 当前 M0/M1 阶段交易权限为物理级禁用（无券商适配器与私钥）。
- 未来接入实盘网关后，任何对账差异超过容忍阈值、数据源陈旧或未知订单状态超过超时窗口，系统必须自动降级为 `HALT_NEW_RISK`（禁止新增风险敞口），并在确认在途订单真实回报前禁止自动重发。
