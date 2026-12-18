"""Desktop regression against the shared workstation. Read-only, without model calls."""
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
import os, json

base = os.environ.get("M01_URL", "http://127.0.0.1:3014/")
out = Path(__file__).resolve().parents[3] / ".acceptance" / "m01-workspaces"
out.mkdir(parents=True, exist_ok=True)
errors, posts, checks = [], [], {}
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    try:
        page = browser.new_page(viewport={"width":1440, "height":900})
        page.set_default_timeout(20000)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda r: posts.append(urlsplit(r.url).path) if r.method == "POST" else None)
        page.goto(base+"?space=market", wait_until="domcontentloaded")
        page.wait_for_load_state("networkidle", timeout=60000)
        def press(name):
            page.get_by_role("button", name=name, exact=True).first.click()
        def nav(name):
            page.locator(".mc-nav").get_by_text(name,exact=False).first.click()
            page.locator(".mc-body" if name!="市场总览" else ".mc-pulse").wait_for()
        def capture(name):
            page.wait_for_timeout(260)
            box = page.locator(".mb")
            sizes = box.evaluate("""e=>[e.clientWidth,e.scrollWidth,e.clientHeight,e.scrollHeight,
              ...['.mb-rows','.mb-scroll'].map(k=>e.querySelector(k)?.clientHeight)]""")
            checks[name] = sizes
            print(name, sizes, flush=True)
            page.screenshot(path=out/(name+".png"))
            assert sizes[0]+1 >= sizes[1], (name,sizes)
        page.locator(".mc-pulse").wait_for()
        date = page.get_by_label("市场交易日", exact=True)
        dates = date.locator("option").evaluate_all("opts=>opts.map(o=>o.value).filter(Boolean)")
        assert len(dates)>20
        capture("overview")
        for w,h in [(1280,720),(1366,768),(1920,1080),(1440,900)]:
            page.set_viewport_size({"width":w,"height":h})
            capture("overview-"+str(w))
        press("关键变化")
        capture("changes")
        press("收起")
        page.locator(".mb-index:enabled").first.click()
        expect(page.locator(".mb-index-detail")).to_contain_text("相对沪深300")
        page.keyboard.press("Escape")
        nav("成交与资金")
        capture("liquidity")
        press("跨日")
        press("日内变化")
        nav("板块与轮动")
        capture("rotation")
        press("20 日")
        page.get_by_label("矩阵指标").select_option(label="成交占比")
        press("题材")
        expect(page.locator(".mc-matrix tbody tr").first).to_be_visible()
        capture("themes")
        press("日内")
        minute = page.get_by_label("轮动截止分钟")
        options = minute.locator("option").count()
        if options > 4:
            minute.select_option(index=4)
            expect(page.locator(".mc-matrix thead th").nth(4)).to_have_text(minute.input_value())
        capture("intraday")
        press("风格")
        expect(page.locator(".mc-panel")).to_contain_text("相对沪深300")
        nav("情绪与反馈")
        capture("feedback")
        for board in ["创业板","科创板","北交所"]:
            press(board)
            expect(page.locator(".mc-panel").first).to_contain_text(board)
        press("日内")
        nav("风险与前瞻")
        page.wait_for_load_state("networkidle",timeout=30000)
        capture("risk")
        page.get_by_label("范围",exact=True).select_option(label="市场")
        assert not page.locator(".mc-events button").filter(has_not_text="市场").count()
        press("重置")
        nav("历史与研究")
        capture("history")
        date.select_option(dates[7])
        expect(page.locator(".mc-body")).to_contain_text(dates[7])
        capture("compare")
        for name in ["市场总览","成交与资金","板块与轮动","情绪与反馈","风险与前瞻"]:
            nav(name)
            expect(date).to_have_value(dates[7])
            expect(page.locator(".mb-date")).to_contain_text(dates[7])
            if name=="市场总览":
                capture("archive")
            if name=="风险与前瞻":
                expect(page.locator(".mc-body")).to_contain_text("已隐藏")
        page.reload(wait_until="domcontentloaded")
        expect(page.locator(".mc-body")).to_contain_text("已隐藏",timeout=30000)
        expect(date).to_have_value(dates[7])
        press("回到最新")
        nav("历史与研究")
        press("AI 市场研判")
        page.wait_for_url("**/*space=stock*view=harness*")
        page.wait_for_load_state("networkidle",timeout=30000)
        prompt = page.locator(".ix-compose textarea")
        prompt.wait_for()
        assert "全市场收盘统计" in prompt.input_value() and dates[1] in prompt.input_value()
        page.go_back()
        page.locator(".mc-body").wait_for()
        link = page.locator(".mc-brief").first
        if link.count():
            link.click()
            page.wait_for_url("**/*space=strategy*")
            expected = page.evaluate("() => new URLSearchParams(location.search).get('task')")
            assert expected
            expect(page.get_by_label("研究档案", exact=True)).to_have_value(expected)
            page.go_back()
            page.locator(".mc-body").wait_for()
        assert not errors and not posts, (errors,posts)
        print("PASS",len(dates),flush=True)
    finally:
        print("errors",errors,"posts",posts,flush=True)
        (out/"checks.json").write_text(json.dumps(dict(checks=checks,errors=errors,posts=posts),ensure_ascii=False,indent=2), encoding="utf8")
        browser.close()
