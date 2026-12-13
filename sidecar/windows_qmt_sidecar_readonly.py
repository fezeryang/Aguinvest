#!/usr/bin/env python3
"""
Investment OS — M6 Windows MiniQMT / XtQuant 只读侧车模板 (READ-ONLY SPEC ONLY)
================================================================================

安全与合规硬边界（未解除锁定前严禁修改）：
1. 本模板仅包含 **只读查询接口**（账户资金/持仓/委托状态对账、本地 DuckDB/AKShare 历史复权落盘、连接探针）。
2. 本脚本 **不包含任何委托下单、撤单、改单或实盘路由函数**（无 order_stock / cancel_order_stock）。
3. Investment OS 主控台当前处于 DISABLED_PLAN_ONLY 锁定状态：需先满足以下前置条件才可在本机启动真实只读侧车或进一步评估交易授权：
   - 用户书面确认实盘账户与单日/单票/最大回撤风控限额
   - 用户本机 Windows 主机已登录券商极简客户端 (MiniQMT) 并指定 userdata_mini 目录
   - 通过 M5 影子执行混沌演练（G5 全部用例 PASS）与全局 Kill Switch 联调
"""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any


LOCK_STATUS = {
    "execution_channel": "DISABLED_PLAN_ONLY",
    "sidecar_mode": "READ_ONLY_ONLY",
    "live_trading_enabled": False,
    "allow_order_submission": False,
}


def inspect_windows_environment() -> dict[str, Any]:
    """Check local Python quant libraries and xtquant availability without placing any orders."""
    modules = {}
    for mod in ("duckdb", "akshare", "pandas", "numpy", "xtquant"):
        try:
            __import__(mod)
            modules[mod] = "INSTALLED"
        except Exception:
            modules[mod] = "MISSING"

    userdata_mini = os.environ.get("QMT_USERDATA_MINI", "")
    account_id_masked = os.environ.get("QMT_ACCOUNT_ID", "")
    masked = (
        f"{account_id_masked[:2]}****{account_id_masked[-2:]}"
        if len(account_id_masked) >= 4
        else "UNCONFIGURED"
    )

    return {
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "platform": sys.platform,
        "python_version": sys.version.split()[0],
        "modules": modules,
        "qmt_userdata_configured": bool(userdata_mini and os.path.exists(userdata_mini)),
        "qmt_account_masked": masked,
        "contract": LOCK_STATUS,
    }


def query_readonly_portfolio_snapshot() -> dict[str, Any]:
    """
    Placeholder for strictly read-only XtQuantTrader query:
      - trader.query_stock_asset(account)
      - trader.query_stock_positions(account)
      - trader.query_stock_orders(account)
    Refuses execution if xtquant or QMT_USERDATA_MINI is unavailable.
    """
    env = inspect_windows_environment()
    if env["modules"].get("xtquant") != "INSTALLED" or not env["qmt_userdata_configured"]:
        return {
            "status": "UNAVAILABLE",
            "reason": "本机未检测到可用 xtquant 模块或 QMT_USERDATA_MINI 目录，保持只读降级态。",
            "environment": env,
            "assets": None,
            "positions": [],
        }

    # NOTE: Intentionally omits any order placement / cancellation calls.
    return {
        "status": "READY_FOR_USER_BINDING",
        "reason": "检测到 xtquant 与 MiniQMT 目录，需由本机操作员显式绑定 session_id 并开启本地只读桥接。",
        "environment": env,
        "assets": None,
        "positions": [],
    }


class ReadOnlySidecarHandler(BaseHTTPRequestHandler):
    def _send_json(self, code: int, payload: dict[str, Any]) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/health":
            self._send_json(200, inspect_windows_environment())
            return
        if self.path == "/readonly/account-snapshot":
            self._send_json(200, query_readonly_portfolio_snapshot())
            return
        self._send_json(404, {"error": "Endpoint not found (READ_ONLY_ONLY)"})

    def do_POST(self) -> None:  # noqa: N802
        # Hard-refuse any order submission attempt at sidecar HTTP boundary
        self._send_json(
            403,
            {
                "error": "DISABLED_PLAN_ONLY: 只读侧车严禁接收任何实盘下单/撤单指令。",
                "contract": LOCK_STATUS,
            },
        )


def main() -> None:
    if "--check" in sys.argv:
        print(json.dumps(inspect_windows_environment(), ensure_ascii=False, indent=2))
        return
    host = os.environ.get("SIDECAR_HOST", "127.0.0.1")
    port = int(os.environ.get("SIDECAR_PORT", "18765"))
    server = HTTPServer((host, port), ReadOnlySidecarHandler)
    print(f"Investment OS Read-Only Sidecar listening on http://{host}:{port} (READ_ONLY_ONLY)")
    server.serve_forever()


if __name__ == "__main__":
    main()
