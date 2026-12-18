"""UI regression with authorized, locally stored closes; no upstream history requests."""
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from urllib.parse import urlparse,parse_qs
import sqlite3,os
root=Path(__file__).resolve().parents[2]
out=root.parent/'.acceptance'
out.mkdir(exist_ok=True)
db=sqlite3.connect((root/'data/investment_os.db').as_uri()+'?mode=ro',uri=True)
db.row_factory=sqlite3.Row
def serve(route):
    params=parse_qs(urlparse(route.request.url).query)
    symbol=params['symbol'][0]
    assert params['timeframe']==['day'] and params['adjustment']==['NONE']
    rows=db.execute("""SELECT trade_date date,open,high,low,close,volume_lots volumeLots,
        adjustment,source,origin FROM daily_bars WHERE symbol=? AND adjustment='NONE'
        AND timeframe='day' AND origin='REAL_AUTHORIZED' AND source LIKE 'Tushare %'
        ORDER BY trade_date DESC LIMIT 120""",(symbol,)).fetchall()
    data=dict(symbol=symbol,timeframe='day',adjustment='NONE',bars=[dict(r) for r in reversed(rows)])
    if '/sync?' in route.request.url:
        for b in data['bars']: b['origin']='DELAYED'
        ticks=db.execute("""select id,symbol,source,origin,last_price lastPrice,event_time eventTime,
            received_at receivedAt,latency_ms latencyMs from snapshot_ticks where symbol=? and source like 'Tushare %'
            order by id""",(symbol,)).fetchall()
        data.update(snapshot=None,announcements=[],replayTicks=[dict(t) for t in ticks],qualityEvents=[],failoverUsed=True)
    route.fulfill(json=data)
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True)
    page=browser.new_page(viewport={'width':1440,'height':900})
    errors=[]
    page.on('pageerror',lambda e:errors.append(e.stack))
    page.route('**/api/terminal/sync?*',serve)
    page.route('**/api/terminal/history?*',serve)
    page.add_init_script("""localStorage.setItem('m02.grid', JSON.stringify({count:1,linkSymbol:false,linkFrame:true,cursor:true,range:true,slots:
        ['000001.SZ','600519.SH','000001.SZ'].map(symbol=>({symbol,tf:'day',study:'关闭'}))}))""")
    page.goto(os.getenv('M02_URL','http://127.0.0.1:3014/')+'?space=terminal&symbol=600519.SH&tf=day&adj=NONE')
    page.wait_for_load_state('networkidle',timeout=40000)
    loc=page.locator
    expect(loc('.tc-chart canvas').first).to_be_visible()
    expect(loc('.tc-ai')).to_be_disabled()
    def visible():
        page.wait_for_timeout(450)
        return loc('.tc-status').inner_text().split('已载入')[0].strip()
    start=visible()
    for width,count in [(1440,2),(1440,4),(1250,4),(1536,1)]:
        page.set_viewport_size({'width':width,'height':850})
        page.get_by_label('图表布局',exact=True).select_option(str(count))
        expect(loc('.m02-grid .tc-chart')).to_have_count(count)
        t=visible()
        print(width,count,t,flush=True)
        assert start.split('→')[-1].strip()==t.split('→')[-1].strip()
        if count==2:
            loc('.tc-chart').first.hover(position={'x':180,'y':120})
            page.wait_for_timeout(200)
            day=loc('.tc-ohlc b').first.inner_text().strip()[:10]
            assert day in loc('.m02-subhead').inner_text(),(day,loc('.m02-subhead').inner_text())
        page.screenshot(path=out/f'm02-resize-{width}-{count}.png')
    def click(name):
        page.get_by_role('button',name=name,exact=True).first.click()
    click('快照回放')
    modal=page.get_by_role('dialog',name='快照回放')
    expect(modal).to_be_visible()
    expect(modal.locator('.tr-frames button')).to_have_count(1)
    click('下一帧快照')
    expect(modal.locator('.tr-frames button')).to_have_count(2)
    click('上一帧快照')
    expect(modal.locator('.tr-frames button')).to_have_count(1)
    page.screenshot(path=out/'m02-snapshots.png')
    click('退出回放')
    click('对比')
    page.get_by_label('对比代码').fill('000001.SZ')
    click('添加')
    expect(loc('.tr-compare')).to_contain_text('收益相关',timeout=30000)
    click('20 根')
    expect(loc('.tr-compare')).to_contain_text('20 根')
    print('snapshots and comparison passed')
    assert not errors,errors
    print('PASS')
    browser.close()
