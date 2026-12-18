"""Read-only desktop verification of M01 against the workstation's actual quotes and latest close."""
from pathlib import Path
from argparse import ArgumentParser
from urllib.parse import parse_qs, urlsplit
import json
from playwright.sync_api import sync_playwright, expect

parser = ArgumentParser(description=__doc__)
parser.add_argument('--out', type=Path, default=Path(__file__).resolve().parents[3] / '.acceptance' / 'm01-desktop')
out = parser.parse_args().out
out.mkdir(exist_ok=True, parents=True)
base = 'http://127.0.0.1:3014/'
errors, posts = [], []
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True)
    try:
        p = browser.new_page(viewport={'width':1440, 'height':900})
        p.set_default_timeout(30000)
        p.on('pageerror', lambda exc: errors.append(str(exc)))
        p.on('request', lambda r: posts.append(urlsplit(r.url).path) if r.method=='POST' else None)
        p.goto(base+'?space=market&sector=供气供热', wait_until='domcontentloaded')
        p.locator('.mb-map').wait_for(timeout=60000)
        def btn(text):
            return p.get_by_role('button', name=text, exact=True)
        def capture(name):
            p.screenshot(path=out/(name+'.png'))
        def escape():
            p.keyboard.press('Escape')
            expect(p.locator('dialog[open]')).to_have_count(0)
        close=p.request.get(base+'api/market-structure/snapshot').json()['snapshot']
        assert close['dataStatus'] in ['EOD','INCOMPLETE','STALE']
        details={'snapshot':close['snapshotId'],'layout':{}}
        p.locator('.mc-pulse, .mb-warn').first.wait_for(timeout=60000)
        details['initial']=p.locator('.mb-bar').inner_text()
        capture('market')
        btn('单日收盘').click()
        expect(p.locator('.mb-date')).to_contain_text(close['tradeDate'])
        names=[s['industry'] for s in close['allSectors']]
        cells=p.locator('.mb-cell')
        expect(cells).to_have_count(20)
        for w,h in [(1280,720),(1366,768),(1920,1080),(1440,900)]:
            p.set_viewport_size(dict(width=w,height=h))
            p.wait_for_timeout(330)
            size=p.evaluate("""()=>Object.fromEntries(['.mb','.mb-rows','.mb-scroll','.mb-map','.mb-move header','.mb-rank header','.mb-hist'].map(s=>{
                const x=document.querySelector(s);return [s,[x.clientWidth,x.clientHeight,x.scrollWidth,x.scrollHeight]]}))""")
            details['layout'][w]=size
            assert all(row[2]<=row[0]+1 for row in size.values()),size
            assert size['.mb-rows'][1]>=185 and size['.mb-scroll'][1]>=185,size
            assert size['.mb'][3]<=size['.mb'][1]+12,size
            expect(p.locator('.mb-rows [aria-pressed=true]')).to_be_in_viewport(ratio=.98)
            capture('close-'+str(w))
        print('sizes OK',flush=True)
        cell=cells.first
        label=cell.locator('span').inner_text()
        cell.hover()
        expect(p.get_by_role('tooltip')).to_contain_text(label)
        capture('hover')
        cell.click()
        expect(p.locator('#mb-industry')).to_contain_text(label)
        expect(p.locator('.mb-rows [aria-pressed=true]')).to_contain_text(label)
        expect(p.locator('.mb-rows [aria-pressed=true]')).to_be_in_viewport()
        assert parse_qs(urlsplit(p.url).query)['sector']==[label]
        details['selected']=label
        p.mouse.move(3,3)
        p.get_by_label('热力图范围',exact=True).select_option('0')
        expect(cells).to_have_count(len(names))
        btn('放大热力图').click()
        capture('all')
        p.keyboard.press('Escape')
        p.get_by_label('热力图范围',exact=True).select_option('12')
        expect(cells).to_have_count(12)
        p.get_by_label('热力图面积',exact=True).select_option('家数')
        by_count=max(close['allSectors'],key=lambda s:s['stockCount'])
        assert cells.first.locator('span').inner_text()==by_count['industry']
        p.get_by_label('热力图范围',exact=True).select_option('20')
        p.get_by_label('热力图面积',exact=True).select_option('成交额')
        for days,key in [(3,'threeDayAvgPctChg'),(5,'fiveDayAvgPctChg')]:
            btn(str(days)+'日收盘').click()
            v=next(s for s in close['allSectors'] if s['industry']==label)[key]
            assert abs(float(cell.locator('b').inner_text().rstrip('%'))-v)<.011
            expect(p.locator('.mb-rank .mb-label')).to_contain_text(str(days)+'日涨跌')
        print('map OK',flush=True)
        btn('单日收盘').click()
        col=cell.evaluate("e=>getComputedStyle(e).backgroundColor")
        btn('切换为绿涨红跌').click()
        p.wait_for_timeout(350)
        assert cell.evaluate("e=>getComputedStyle(e).backgroundColor")!=col
        btn('切换为红涨绿跌').click()
        btn('切换为浅色主题').click()
        p.wait_for_timeout(350)
        capture('light')
        btn('切换为深色主题').click()
        q=p.get_by_label('搜行业',exact=True)
        q.fill('供气供热')
        cell.click()
        expect(q).to_have_value('')
        expect(p.locator('.mb-rows [aria-pressed=true]')).to_be_in_viewport()
        q.fill('供气供热')
        q.press('Enter')
        expect(p.locator('#mb-industry')).to_contain_text('供气供热')
        chosen=p.locator('.mb-rows [aria-pressed=true]')
        chosen.press('ArrowUp')
        assert '供气供热' not in p.locator('#mb-industry').inner_text()
        btn('跌幅').click()
        btn('成交额').click()
        assert p.locator('.mb-rows .mb-row').first.inner_text().find(label)>=0
        cell.click()
        btn('领跌').click()
        btn('领涨').click()
        btn('双榜').click()
        p.locator('.mb-stock.mb-label .mb-sort').first.click()
        code=p.locator('.mb-name small').first.inner_text()
        search=p.get_by_label('搜名称或代码',exact=True)
        search.fill(code)
        expect(p.locator('.mb-stock-row')).to_have_count(1)
        search.fill('')
        p.locator('.mb-values').first.click()
        expect(p.locator('.mb-compare')).to_contain_text('个百分点')
        capture('compare')
        sep=p.locator('.mb-handle')
        rect=sep.bounding_box()
        x,y=rect['x']+rect['width']/2,rect['y']+24
        p.mouse.move(x,y)
        p.mouse.down()
        p.mouse.move(x+88,y,steps=6)
        p.mouse.up()
        assert int(sep.get_attribute('aria-valuenow'))>49
        sep.dblclick()
        expect(sep).to_have_attribute('aria-valuenow','49')
        btn('放大行业与个股').click()
        assert p.locator('.mb-scroll').bounding_box()['height']>540
        capture('tables')
        p.keyboard.press('Escape')
        print('tables OK',flush=True)
        btn('行业对比').click()
        peers=[name for name in dict.fromkeys(['元器件','通信设备','半导体','供气供热',*names])
               if name in names and name!=label][:3]
        q=p.get_by_label('查找对比行业',exact=True)
        for name in peers:
            q.fill(name)
            btn('对比 '+name).click()
        q.fill('')
        bars=p.locator('.m01c-bar')
        expect(bars).to_have_count(4)
        selected=[s for s in close['allSectors'] if s['industry'] in [label,*peers]]
        expect(btn('对比 '+next(n for n in names if n not in [label,*peers]))).to_be_disabled()
        capture('comparison')
        details['comparison']={}
        for cap,field in [('单日涨跌','avgPctChg'),('3 日涨跌','threeDayAvgPctChg'),('5 日涨跌','fiveDayAvgPctChg'),
                          ('上涨占比',None),('成交额','totalTurnoverCny')]:
            p.locator('.m01c-body .mb-tabs').get_by_text(cap, exact=True).click()
            def metric(s):
                return s[field] if field else 100*s['advancingCount']/s['stockCount']
            expected=sorted(selected,key=lambda s:metric(s) if metric(s) is not None else float('-inf'),reverse=True)
            assert bars.locator('span').all_inner_texts()==[s['industry'] for s in expected]
            for s,shown in zip(expected,bars.locator('b').all_inner_texts()):
                v=metric(s)
                if v is None:
                    assert shown=='—'
                elif shown in ('微涨','微跌'):
                    assert 0<abs(v)<.00005 and (v>0)==(shown=='微涨')
                else:
                    n=float(shown.replace(',','').rstrip(' 亿%'))
                    assert abs(n-(v/1e8 if field=='totalTurnoverCny' else v))<(.051 if field in [None,'totalTurnoverCny'] else .0051)
            details['comparison'][cap]=bars.all_inner_texts()
        btn('移除 '+peers[0]).click()
        expect(bars).to_have_count(3)
        bars.filter(has_text=peers[-1]).first.click()
        expect(p.locator('#mb-industry')).to_contain_text(peers[-1])
        sep.press('ArrowRight')
        p.wait_for_timeout(300)
        p.reload(wait_until='domcontentloaded',timeout=60000)
        p.locator('.mb-map').wait_for(timeout=60000)
        btn('单日收盘').click()
        expect(sep).to_have_attribute('aria-valuenow','51')
        sep.dblclick()
        btn('行业对比').click()
        expect(bars).to_have_count(3)
        escape()
        cell.click()
        expect(p.locator('#mb-industry')).to_contain_text(label)
        print('comparison OK',flush=True)
        p.locator('.mb-hist button').nth(7).hover()
        expect(p.locator('.mb-breadth header')).to_contain_text('只')
        p.locator('.mb-hist button').nth(7).click()
        expect(p.locator('.mb-breakdown')).to_contain_text('有效样本')
        capture('breadth')
        escape()
        p.locator('.mb-index:enabled').first.click()
        expect(p.locator('.mb-index-detail')).to_contain_text('昨收')
        escape()
        btn('催化与风险').click()
        btn('持仓风险').click()
        btn('研究焦点').click()
        expect(p.locator('.mb-focus-body')).to_be_visible()
        escape()
        p.locator('.v4-ai-toggle').click()
        p.wait_for_timeout(300)
        assert p.locator('.mb').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        assert p.locator('.mb-strip').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        capture('with-ai')
        p.locator('.v4-ai-toggle').click()
        print('charts and dialogs OK',flush=True)
        code=p.locator('.mb-name small').first.inner_text()
        p.locator('.mb-name').first.click()
        p.wait_for_url('**/*space=terminal*')
        assert parse_qs(urlsplit(p.url).query)['symbol'][0].startswith(code)
        p.go_back()
        expect(p.locator('#mb-industry')).to_contain_text(label)
        assert not errors, errors
        assert not any('/sync' in path or '/watchlist' in path for path in posts),posts
        details.update(errors=errors,posts=posts,terminalCode=code)
        (out/'desktop.json').write_text(json.dumps(details,ensure_ascii=False,indent=2),encoding='utf8')
        print('PASS',details['snapshot'],label,code,posts)
    finally:
        browser.close()
