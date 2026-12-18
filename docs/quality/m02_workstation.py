"""Isolated monitor and archive regression. No upstream history, live rules or LLM calls."""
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
import subprocess
code='''
import express from "express";
import {InvestmentStore} from "./src/server/storage.ts";
import {registerTerminalResearch} from "./src/server/terminalResearch.ts";
const store=new InvestmentStore(":memory:");
store.upsertInstrument("600519.SH","600519.SH",false,{listDate:"2001-08-27"});
const app=express();app.use(express.json({limit:"8mb"}));
const stop=registerTerminalResearch(app,store);
const server=app.listen(0,"127.0.0.1",()=>console.log(server.address().port));
process.stdin.on("end",()=>{stop();server.close();store.close()});process.stdin.resume();
'''
with subprocess.Popen(['node','--import','tsx','--input-type=module','-e',code],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as server, sync_playwright() as pw:
    port=int(server.stdout.readline())
    def isolate(route):
        path=urlparse(route.request.url).path
        response=route.fetch(url='http://127.0.0.1:'+str(port)+path)
        print(route.request.method,path,response.status,flush=True)
        route.fulfill(response=response)
    browser=pw.chromium.launch(channel='chrome',headless=True)
    page=browser.new_page(viewport={'width':1440,'height':900})
    errors=[]
    page.on('pageerror',lambda e:errors.append(e.stack))
    page.route('**/api/terminal/sync?*',serve)
    page.route('**/api/terminal/history?*',serve)
    page.add_init_script("""localStorage.setItem('m02.grid', JSON.stringify({count:1,linkSymbol:false,linkFrame:true,cursor:true,range:true,slots:
        ['000001.SZ','600519.SH','000001.SZ'].map(symbol=>({symbol,tf:'day',study:'关闭'}))}))""")
    page.route('**/api/terminal/monitor*',isolate)
    page.route('**/api/terminal/archives*',isolate)
    page.route('**/api/terminal/archives/*',isolate)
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
    click('水平线')
    layer=loc('.m02-layer').first
    box=layer.bounding_box()
    page.mouse.move(box['x']+105,box['y']+55)
    page.mouse.down()
    page.mouse.move(box['x']+215,box['y']+55,steps=5)
    page.mouse.up()
    click('绘图管理')
    click('设价格提醒')
    form=loc('.m02-center')
    expect(form.locator('[name=auto]')).not_to_be_checked()
    assert float(form.get_by_placeholder('阈值').input_value())>0
    form.get_by_placeholder('阈值').fill('100')
    click('添加条件')
    expect(form).to_contain_text('运行 1 条')
    click('暂停')
    expect(form).to_contain_text('已停用')
    click('重新布防')
    expect(form).to_contain_text('运行 1 条')
    click('关闭')
    page.get_by_label('图表类型',exact=True).select_option('面积')
    click('版本库')
    form.get_by_placeholder('版本名称').fill('测试备份')
    click('备份到本机工作站')
    expect(form).to_contain_text('测试备份')
    click('关闭')
    page.get_by_label('图表类型',exact=True).select_option('折线')
    def confirm(d):
        print('confirmed',d.type,flush=True)
        d.accept()
    page.on('dialog',confirm)
    click('版本库')
    with page.expect_navigation(timeout=12000):
        click('恢复版本')
    expect(page.get_by_label('图表类型',exact=True)).to_have_value('面积',timeout=5000)
    click('版本库')
    expect(form).to_contain_text('恢复前自动备份')
    click('关闭')
    click('监控')
    expect(form).to_contain_text('运行 1 条')
    page.screenshot(path=out/'m02-monitor-sandbox.png')
    assert not errors,errors
    print('PASS',flush=True)
    browser.close()
