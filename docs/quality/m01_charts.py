"""Read-only M01 chart interaction regression using a trading day with archived minute samples."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os

base = os.environ.get("M01_URL", "http://127.0.0.1:3014/")
out = Path(__file__).resolve().parents[3] / ".acceptance" / "m01-charts"
out.mkdir(parents=True, exist_ok=True)
errors, posts = [], []
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(viewport={"width":1280,"height":720})
    page.set_default_timeout(15000)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: posts.append(r.url.split("?")[0]) if r.method=="POST" else None)
    page.add_init_script("localStorage.setItem('v4.theme','light')")
    page.goto(base+"?space=market",wait_until="domcontentloaded")
    page.wait_for_load_state("networkidle",timeout=60000)
    loc = page.locator
    def shot(name):
        page.screenshot(path=out/(name+".png"))
        print(name,flush=True)
    def press(name):
        page.get_by_role("button",name=name,exact=True).first.click()
    def nav(name):
        loc(".mc-nav button").filter(has_text=name).first.click()
        loc(".mc-body").wait_for()
    def check_plot(plot):
        plot.scroll_into_view_if_needed()
        box = plot.bounding_box()
        def move(x):
            page.mouse.move(box["x"]+x*box["width"],box["y"]+box["height"]*.52,steps=5)
        move(.24)
        expect(plot.locator(".mp-pop")).to_be_visible()
        page.mouse.down()
        page.mouse.up()
        value = plot.get_attribute("aria-valuenow")
        move(.75)
        assert plot.get_attribute("aria-valuenow")==value
        expect(plot.locator(".mp-pop")).to_contain_text("已锁定")
        plot.press("ArrowRight")
        assert int(plot.get_attribute("aria-valuenow"))==int(value)+1
        move(.12)
        page.mouse.down()
        move(.81)
        expect(plot.locator(".mp-selection")).to_be_visible()
        page.mouse.up()
        loc(".mp-reset").click()
    loc(".mc-pulse").wait_for()
    loc(".mb-index:enabled").first.click()
    dialog = loc("dialog[open]")
    expect(dialog.locator(".mp-tabs")).to_contain_text("分时")
    plot = dialog.locator(".mc-plot")
    for w,h in [(1024,576),(1440,900),(1280,720)]:
        page.set_viewport_size({"width":w,"height":h})
        plot.wait_for()
        sizes = loc(".mb-index-detail").evaluate("e=>[e.clientHeight,e.scrollHeight,e.clientWidth,e.scrollWidth]")
        print(w,sizes,flush=True)
        assert sizes[1]<=sizes[0]+1 and sizes[3]<=sizes[2]+1
        expect(loc(".mp-source")).to_be_in_viewport(ratio=1)
    shot("index")
    check_plot(plot)
    plot.hover()
    shot("crosshair")
    press("近 5 次")
    expect(plot).to_have_attribute("aria-valuemax","5")
    press("近 20 次")
    expect(plot).to_have_attribute("aria-valuemax","20")
    plot.press("Home")
    expect(plot).to_have_attribute("aria-valuenow","1")
    shot("closes")
    plot.press("Escape")
    expect(dialog).to_be_visible()
    page.keyboard.press("Escape")
    expect(dialog).to_have_count(0)
    loc(".mb-share button").first.hover()
    expect(loc(".mb-breadth header strong")).to_contain_text("只")
    loc(".mb-share button").first.click()
    expect(dialog.locator(".mb-breakdown")).to_be_visible()
    page.keyboard.press("Escape")
    press("关键变化")
    check_plot(loc(".mc-pulse .mc-plot"))
    press("收起")
    nav("成交与资金")
    for selector in [".mp-meter",".mc-bars .mp-mini","td .mp-mini"]:
        target = loc(selector).first
        if "mini" in selector:
            target.hover()
            expect(target.locator("span")).to_be_visible()
        target.click()
        check_plot(dialog.locator(".mc-plot"))
        shot("trend-"+selector.split(".")[-1]+("-table" if "td" in selector else ""))
        page.keyboard.press("Escape")
    nav("板块与轮动")
    cell = loc(".mp-cell button").first
    cell.hover()
    expect(loc(".mc-matrix header strong")).to_contain_text("成交占比")
    cell.click()
    expect(cell).to_have_attribute("aria-pressed","true")
    expect(loc(".mc-matrix header strong")).to_contain_text("已锁定")
    shot("matrix")
    cell.press("Escape")
    expect(cell).to_have_attribute("aria-pressed","false")
    press("风格")
    loc("td .mp-mini").first.click()
    expect(dialog.locator(".mc-plot")).to_be_visible()
    page.keyboard.press("Escape")
    nav("情绪与反馈")
    loc(".mc-level").last.click()
    expect(loc(".mp-level button").last).to_have_attribute("aria-pressed","true")
    expect(loc(".mc-note").first).to_contain_text("中位数")
    for tab in ["情绪与反馈","风险与前瞻","历史与研究"]:
        if tab!="情绪与反馈":
            nav(tab)
        legend = loc(".mc-legend button:enabled").first
        legend.click()
        expect(legend).to_have_attribute("aria-pressed","false")
        legend.click()
        expect(legend).to_have_attribute("aria-pressed","true")
        check_plot(loc(".mc-plot").first)
        shot(tab)
    browser.close()
    assert not errors and not posts,(errors,posts)
    print("M01 charts OK")
