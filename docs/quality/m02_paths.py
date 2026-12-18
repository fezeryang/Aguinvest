"""Exercise actual terminal routes, persistence and an interrupted refresh without placing orders or invoking AI."""
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
import os
out=Path(__file__).resolve().parents[3]/'.acceptance'
out.mkdir(exist_ok=True)
url=os.getenv('M02_URL','http://127.0.0.1:3014/')
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    page=browser.new_page(viewport={'width':1536,'height':864})
    errors=[]
    page.on('pageerror',lambda e:errors.append(e.stack))
    page.add_init_script("localStorage.setItem('v4.theme','light')")
    term=page.locator('.tc-terminal')
    def btn(name):
        return term.get_by_role('button',name=name,exact=True).first
    def wait():
        expect(term.locator('.tc-center')).to_have_attribute('aria-busy','false',timeout=156000)
        expect(term.locator('.tc-chart canvas').first).to_be_visible(timeout=15000)
    def save(name):
        page.wait_for_timeout(400)
        print(name,page.url,term.locator('.tc-status,.tc-warning').all_text_contents(),errors,flush=True)
        page.screenshot(path=out/('m02-'+name+'.png'))
        assert not errors
    try:
        page.goto(url+'?space=terminal&symbol=600519.SH&tf=day&adj=HFQ')
        page.wait_for_load_state('networkidle',timeout=155000)
        wait()
        save('hfq')
        assert '后复权' in term.inner_text()
        btn('水平线').click()
        term.locator('.m02-layer').click(position={'x':300,'y':100})
        expect(term.locator('.m02-object')).to_have_count(1)
        page.reload()
        expect(term.locator('.m02-object')).to_have_count(1,timeout=45000)
        wait()
        term.get_by_label('复权方式').select_option('QFQ')
        wait()
        btn('对比').click()
        term.get_by_label('对比代码').fill('000001.SZ')
        btn('添加').click()
        expect(term.locator('.tr-compare')).to_contain_text('收益相关',timeout=155000)
        save('comparison')
        term.locator('.tc-widget button').filter(has_text='000001.SZ').click()
        page.route('**/api/terminal/sync?*',lambda route:route.fulfill(status=503,json={}))
        btn('刷新行情').click()
        expect(term.locator('.tc-warning').first).to_contain_text('STALE')
        expect(term.locator('.tc-ai')).to_be_disabled()
        save('failure')
        page.unroute('**/api/terminal/sync?*')
        term.get_by_label('长周期').select_option('3')
        wait()
        assert 'months-3' in page.url
        save('quarter')
        term.get_by_label('长周期').select_option('12')
        save('year')
        assert 'months-12' in page.url
        print('PASS',flush=True)
    finally:
        print(errors,term.locator('.tc-missing,.tc-warning,.tc-widget').all_text_contents(),flush=True)
        browser.close()
