"""Read-only M02 desktop regression. Requires local Tushare access and Chrome."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os

out=Path(__file__).resolve().parents[3]/'.acceptance'
out.mkdir(exist_ok=True)
base=os.getenv('M02_URL','http://127.0.0.1:3014/')
errors=[]
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    page=browser.new_page(viewport={'width':1440,'height':900})
    page.set_default_timeout(12000)
    page.on('pageerror',lambda e:errors.append(e.stack))
    page.on('console',lambda m:print(m.text[:800],flush=True) if m.type=='error' and 'Failed to load resource' not in m.text else None)
    term=page.locator('.tc-terminal')
    find=term.locator
    def click(name):
        term.get_by_role('button',name=name,exact=True).first.click()
    def shot(name):
        page.wait_for_timeout(400)
        page.screenshot(path=out/('m02-'+name+'.png'))
        print(name,errors,flush=True)
        assert not errors
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    def option(name,v):
        term.get_by_label(name,exact=True).first.select_option(v)
        page.wait_for_timeout(220)
    def drag(node,x,y,u,v):
        box=node.bounding_box()
        page.mouse.move(box['x']+x,box['y']+y)
        page.mouse.down()
        page.mouse.move(box['x']+u,box['y']+v,steps=12)
        page.mouse.up()
    if os.getenv('M02_MINUTES_ONLY'):
        import sqlite3
        root=Path(__file__).resolve().parents[2]
        db=sqlite3.connect((root/'data/investment_os.db').as_uri()+'?mode=ro',uri=True)
        db.row_factory=sqlite3.Row
        def serve(route):
            rows=db.execute("SELECT trade_date date,open,high,low,close,volume_lots volumeLots,adjustment,source,'DELAYED' origin FROM daily_bars WHERE symbol='600519.SH' AND adjustment='QFQ' AND timeframe='day' AND origin='REAL_AUTHORIZED' AND source LIKE 'Tushare %' ORDER BY trade_date DESC LIMIT 120").fetchall()
            route.fulfill(json=dict(symbol='600519.SH',timeframe='day',adjustment='QFQ',bars=[dict(v) for v in reversed(rows)]))
        page.route('**/api/terminal/sync?*',serve)
    try:
        if not os.getenv('M02_MINUTES_ONLY'):
            page.goto(base+'?space=terminal&symbol=600519.SH&tf=day&adj=QFQ')
            try: page.wait_for_load_state('networkidle',timeout=10000)
            except Exception: pass
            expect(find('.tc-chart canvas').first).to_be_visible(timeout=90000)
            expect(find('.tc-center')).to_have_attribute('aria-busy','false',timeout=152000)
            print(find('.tc-warning,.tc-status,.tc-time').all_text_contents(),flush=True)
            click('监控')
            expect(page.get_by_role('dialog',name='条件监控与复核')).to_be_visible()
            shot('rules')
            click('关闭')
            click('版本库')
            expect(page.get_by_role('dialog',name='工作站版本库')).to_be_visible()
            click('关闭')
            option('筛选板块','筛选')
            term.get_by_label('下限 1',exact=True).fill('2')
            expect(find('.tc-scroll .tc-row,.tc-scroll .tc-empty').first).to_be_visible()
            print('filter',find('.tc-scroll').inner_text()[:40],flush=True)
            if not find('.tc-row').count(): expect(find('.tc-scroll')).to_contain_text('暂停动态筛选')
            click('收起设置')
            click('相对强度')
            expect(find('.m02-settings')).to_contain_text('个股超额',timeout=30000)
            shot('relative')
            click('事件')
            click('全部')
            expect(find('.m02-event small').first).to_be_visible(timeout=30000)
            shot('events')
            click('阶段')
            option('异动类型','回撤')
            term.get_by_label('异动阈值').fill('1')
            option('扫描结果','0')
            expect(find('.tc-status')).to_contain_text('首尾收盘')
            expect(find('.m02-stages')).to_contain_text('路径效率')
            shot('scans')
            click('保存阶段')
            expect(find('.m02-stages table')).to_contain_text('回撤')
            click('回放选区')
            expect(page.get_by_role('dialog',name='历史回放').locator('canvas').first).to_be_visible(timeout=90000)
            click('退出回放')
            click('阶段')
        else:
            page.goto(base+'?space=terminal&symbol=600519.SH&tf=day&adj=QFQ')
            expect(find('.tc-chart canvas').first).to_be_visible(timeout=30000)
        target=os.getenv('M02_MINUTE_DATE')
        if target: page.goto(base+'?space=terminal&symbol=600519.SH&tf=day&adj=QFQ&view=m-intraday&date='+target)
        else: click('分时')
        expect(find('.tr-minute')).to_be_visible(timeout=90000)
        if not target:
            option('分时指数对照','000300.SH')
            expect(find('.tr-minute')).to_contain_text('归一',timeout=20000)
            shot('index')
        page.mouse.move(20,20)
        option('分时天数','2' if target else '3')
        expect(find('.tr-minute')).not_to_contain_text('已载入',timeout=170000)
        expect(find('.tc-indicators')).to_contain_text('前日同时刻' if target else '前 2 日均')
        shot('two' if target else 'three')
        option('分时与分钟周期','10')
        expect(find('.tr-minute')).to_be_visible(timeout=90000)
        assert 'view=m-10' in page.url
        shot('ten')
        if target and os.getenv('M02_PAIR'):
            click('回放')
            dialog=page.get_by_role('dialog',name='历史回放')
            dialog.get_by_label('分钟回放对照代码').fill(os.environ['M02_PAIR'])
            click('同步回放')
            expect(dialog.locator('.m02-pane').nth(1).locator('canvas').first).to_be_visible(timeout=155000)
            def aligned():
                stamp=dialog.locator('.m02-clock b').inner_text()[:16]
                expect(dialog.locator('.m02-pane').nth(1).locator('b')).to_contain_text(stamp)
            aligned()
            click('前进')
            aligned()
            click('后退')
            aligned()
            shot('minute-pair')
            click('退出回放')
        print('PASS',flush=True)
    finally:
        print(errors,find('.tc-warning,.tc-missing,.tc-status').all_text_contents(),flush=True)
        page.screenshot(path=out/'m02-last.png')
        browser.close()
