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
    def click(name):
        page.get_by_role('button',name=name,exact=True).first.click()
    def param(name,value):
        f=page.get_by_label(name,exact=True)
        f.fill(str(value))
        f.press('Enter')
    click('指标')
    page.get_by_label('指标分类',exact=True).select_option('趋势')
    click('MACD')
    param('快线',8)
    param('布林周期',17)
    param('均线 1',7)
    expect(loc('.tc-indicators')).to_contain_text('MA7')
    expect(loc('.tc-indicators')).to_contain_text('BOLL(17,2)')
    def accept(d):
        if d.type=='prompt': d.accept('参数模板')
        else: d.accept()
    page.on('dialog',accept)
    click('＋ 保存模板')
    click('重置参数')
    expect(loc('.tc-indicators')).to_contain_text('MA5')
    click('参数模板')
    expect(loc('.tc-indicators')).to_contain_text('MA7')
    page.reload()
    expect(loc('.tc-indicators')).to_contain_text('MA7',timeout=30000)
    click('指标')
    expect(page.get_by_label('快线',exact=True)).to_have_value('8')
    page.screenshot(path=out/'m02-parameters.png')
    click('指标')
    click('相对强度')
    expect(loc('.m02-settings')).to_contain_text('个股超额',timeout=30000)
    click('白酒')
    expect(loc('.m02-settings')).to_contain_text('白酒 ')
    click('事件')
    click('全部')
    expect(loc('.m02-event small').first).to_be_visible(timeout=30000)
    click('阶段')
    page.get_by_label('异动类型',exact=True).select_option('回撤')
    page.get_by_label('异动阈值',exact=True).fill('1')
    page.get_by_label('扫描结果',exact=True).select_option('0')
    expect(loc('.tc-status')).to_contain_text('首尾收盘')
    expect(loc('.m02-stages')).to_contain_text('路径效率')
    expect(page.get_by_role('button',name='保存阶段',exact=True)).to_be_disabled()
    click('回放选区')
    modal=page.get_by_role('dialog',name='历史回放')
    expect(modal.locator('canvas').first).to_be_visible(timeout=30000)
    day=modal.locator('.m02-clock b').inner_text().split()[0]
    modal.get_by_placeholder('记录该时点的判断，前进后核对变化').fill('时间隔离测试')
    click('保存判断')
    expect(modal.locator('.m02-log')).to_contain_text('时间隔离测试')
    click('后退')
    expect(modal.locator('.m02-log')).not_to_contain_text('时间隔离测试')
    click('前进')
    expect(modal.locator('.m02-clock b')).to_contain_text(day)
    click('退出回放')
    assert not errors,errors
    print('PASS',flush=True)
    browser.close()
