import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {InvestmentStore} from './storage.ts';
import {ForecastBook} from './forecastLedger.ts';
import {registerTerminalResearch,TerminalMonitor} from './terminalResearch.ts';
import {observeRule,eventBar,knownAt,relativePath,minuteModes,type Rule} from '../core/terminalResearch.ts';
import {afterBars,scanBars,stageProfile,volumeLead} from '../core/terminalStudies.ts';
import {computeNormalizedComparison} from '../core/marketTerminalMath.ts';
import type {MarketSnapshot} from '../domain/types.ts';

const symbol='600519.SH',time=Date.parse('2026-11-03T10:00:00+08:00');
const iso=(t:number)=>new Date(t).toISOString();
const rule:Rule={field:'lastPrice',above:true,level:12,symbol,note:'check'};
const quote:MarketSnapshot={symbol,source:'Tushare rt_k',origin:'REAL_AUTHORIZED',name:'test',lastPrice:12,openPrice:11,
  prevClose:10,highPrice:12,lowPrice:10,changePct:20,volumeLots:10,turnoverCny:11000,eventTime:'2026-11-03T10:00:00+08:00',receivedTime:iso(time+1000),latencyMs:1000};
const bars=Array.from({length:8},(_,i)=>({date:'2026-10-0'+(i+1),open:10,high:10,low:10,close:10,volumeLots:5}));
test('workstation rules survive a monitor restart, never accept pre-arm quotes, and preserve hit evidence across review and re-arm',()=>{
  const store=new InvestmentStore(':memory:');
  for(const id of [symbol,'000001.SZ'])store.upsertInstrument(id,id,false,{listDate:'2001-01-01'});
  let now=time-1000;
  const clock=()=>now,market=new Map<string,MarketSnapshot>();
  store.attachMarketFeed(()=>market,()=>{throw Error()});
  try{
    const engine=new TerminalMonitor(store,clock);
    const {id}=engine.add(rule);
    assert.throws(()=>engine.add(rule));
    assert.throws(()=>engine.add({...rule,level:NaN}));
    assert.throws(()=>engine.add({...rule,symbol:'000300.SH'}));
    engine.add({...rule,symbol:'000001.SZ'});
    engine.tick();
    const next=new TerminalMonitor(store,clock);
    market.set(symbol,quote);now=time+2000;next.tick();
    const hit=next.view().rows.find(v=>v.id===id)!;
    assert.equal(hit.hit?.value,12);
    assert.equal(next.view().rows.filter(r=>r.state==='hit').length,1);
    market.set(symbol,{...quote,lastPrice:13});next.tick();
    assert.throws(()=>next.act(id,'remove'));
    next.act(id,'review','checked');
    next.act(id,'again');next.tick();
    assert.equal(next.view().rows.filter(v=>v.state==='armed').length,2);
    assert.deepEqual(next.view().rows.find(v=>v.id===id)?.hit,hit.hit);
    const active=next.view().rows.find(v=>v.state==='armed'&&v.symbol===symbol)!;
    next.act(active.id,'pause');next.act(active.id,'remove');
    assert.equal(next.view().rows.length,2);
  }finally{store.close()}
});
test('stale, delayed, future or conflicting previous-close observations cannot trigger indicators',()=>{
  for(const q of [{...quote,origin:'DELAYED' as const},{...quote,receivedTime:iso(time+3000)},{...quote,source:'external'}])
    assert.equal(observeRule(rule,q,time+2000),undefined);
  assert.equal(observeRule(rule,quote,time+90001),undefined);
  const moving={...rule,field:'ma5' as const};
  assert.equal(observeRule(moving,{...quote,prevClose:8},time+2000,bars),undefined);
  assert.equal(observeRule(moving,quote,time+2000,bars.slice(0,4)),undefined);
  assert.equal(observeRule(moving,quote,time+2000,bars)?.value.toFixed(1),'20.0');
  assert.equal(observeRule({...rule,field:'volumeRatio'},quote,time+2000,bars)?.value,2);
});
test('time of availability, date-only records and after-hours markers',()=>{
  const item={title:'event',kind:'公告',source:'test',published:'2026-10-02T15:30:00+08:00',received:'2026-10-02T16:00:00+08:00',available:'2026-10-03T09:00:00+08:00'};
  assert.equal(eventBar(item,bars),bars[2].date);
  assert.equal(knownAt(item,Date.parse(item.received)),false);
  assert.equal(knownAt(item,Date.parse(item.available)),true);
  assert.equal(knownAt({...item,dayOnly:true,published:'2026-10-03'},Date.parse(item.available)),false);
});
test('timeline isolates portfolios and omits cancelled trades and private notes',()=>{
  const store=new InvestmentStore(':memory:');
  try{
    new ForecastBook(store);
    const mon=new TerminalMonitor(store);
    for(const id of ['a','b']){
      store.createPortfolio(id,id,id==='a'?'REAL_READONLY':'SHADOW_SIM');
      store.appendLedgerEntry({portfolioId:id,entryType:'BUY',symbol,tradeDate:'2026-01-02',quantity:100,priceCny:10,feeCny:1,taxCny:0,cashDeltaCny:-1001,note:'private'});
    }
    assert.equal(mon.events(symbol,'b').items.length,0);
    const rows=mon.events(symbol,'a').items;
    assert.equal(rows.length,1);assert.ok(!JSON.stringify(rows).includes('private'));
    store.reverseLedgerEntry('a',store.getLedgerEntries('a')[0].id,'记录冲销测试');
    assert.equal(mon.events(symbol,'a').items.length,0);
  }finally{store.close()}
});
test('benchmarks break at a missing session and use returns after the common base only',()=>{
  const data={symbol,industry:'test',rows:bars.map(v=>({date:v.date,index:.01,theme:null,industry:0}))};
  assert.equal(relativePath(bars,data,'index')?.[1].gain.toFixed(2),'1.00');
  assert.equal(relativePath(bars,data,'theme'),undefined);
  assert.equal(relativePath(bars.filter((_,i)=>i!==2),data,'industry'),undefined);
  assert.equal(relativePath(bars,{...data,rows:data.rows.slice(1)},'industry'),undefined);
  const series=bars.map(b=>({...b,adjustment:'NONE' as const,origin:'REAL_AUTHORIZED' as const,source:'Tushare'}));
  const make=(start:number,end:number)=>({symbol,name:symbol,adjustment:'NONE' as const,bars:series.slice(start,end)});
  assert.equal(computeNormalizedComparison([make(0,3),make(2,5)]).length,0);
  assert.equal(computeNormalizedComparison([make(0,4),make(2,6)])[0].points[0].volumeLots,5);
});
test('scans use strictly earlier reference bars and similar-window feedback respects cutoff',()=>{
  const data=bars.map((b,i)=>i===5?{...b,volumeLots:10,high:12,close:12}:b);
  assert.equal(scanBars(data,'放量',5,2)[0].to,data[5].date);
  assert.equal(scanBars(data,'突破',5,0).length,1);
  assert.equal(scanBars(data,'回撤',5,5).length,2);
  assert.deepEqual(afterBars(data,data[4].date,data[6].date).map(v=>v?.toFixed(1)),['20.0',undefined,undefined]);
  assert.equal(stageProfile(data).recovery,'尚未修复');
  assert.equal(volumeLead([0,1,2],[1,2,3]),null);
  assert.ok(minuteModes.slice(1).every(n=>120%Number(n)===0));
});
test('workstation archive rejects external writes, keeps versions and detects tampering',async()=>{
  const store=new InvestmentStore(':memory:');
  const app=express();app.use(express.json());const stop=registerTerminalResearch(app,store);
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  const address=server.address() as {port:number};
  const url='http://127.0.0.1:'+address.port+'/api/terminal/archives';
  const post=(data:unknown,site='same-origin')=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json','sec-fetch-site':site},body:JSON.stringify({data,label:'test'})});
  try{
    assert.equal((await post({'other':true})).status,400);
    const data={'m02.notes':{[symbol]:'test'}};
    assert.equal((await post(data,'cross-site')).status,403);
    assert.equal((await post(data)).status,200);
    const versions=await (await post({'m02.notes':{}})).json();
    assert.equal(versions.length,2);
    assert.deepEqual((await (await fetch(url+'/1')).json()).data,data);
    store.getForecastConnection().exec("UPDATE m02_archives SET data='{}' WHERE id=1");
    assert.equal((await fetch(url+'/1')).status,409);
  }finally{stop();server.close();store.close()}
});

test('opt-in reviews reserve once per stock, do not leak notes or repeat on restart; default stays local',async()=>{
  const store=new InvestmentStore(':memory:');
  let now=time-2000;
  const clock=()=>now;
  store.upsertInstrument(symbol,symbol,false,{listDate:'2001-01-01'});
  store.attachMarketFeed(()=>new Map([[symbol,quote]]),()=>{throw Error()});
  const prompts:string[]=[];
  const run=async(id:string,text:string)=>{prompts.push(text);return {runId:id,status:'COMPLETED',outputSummary:'done'}};
  const m=new TerminalMonitor(store,clock,run);
  try{
    m.add(rule);
    m.add({...rule,level:10,note:'private'},true);
    m.add({...rule,level:11,note:'secret'},true);
    now=time+2000;
    m.tick();m.tick();await new Promise(r=>setImmediate(r));
    const rows=new TerminalMonitor(store,clock,run);
    rows.tick();
    assert.equal(prompts.length,1);
    assert.ok(!/private|secret|check/.test(prompts[0]));
    assert.equal(rows.view().rows.filter(r=>r.ai?.summary==='done').length,1);
    assert.equal(rows.view().rows.filter(r=>r.ai?.status==='已限流').length,1);
    assert.equal(rows.view().rows.filter(r=>!r.ai).length,1);
  }finally{store.close()}
});

test('post-trigger review waits for the close, receipt time and a continuous exchange calendar',()=>{
  const store=new InvestmentStore(':memory:');
  let now=time-1000;
  try{
    store.upsertInstrument(symbol,symbol,false,{listDate:'2001-01-01'});
    store.attachMarketFeed(()=>new Map([[symbol,quote]]),()=>{throw Error()});
    const engine=new TerminalMonitor(store,()=>now);
    const {id}=engine.add(rule);
    now=time+2000;engine.tick();
    store.saveTradingCalendar([{exchange:'SSE',calDate:'2026-11-04',isOpen:true,pretradeDate:'2026-11-03'}]);
    store.saveDailyBars(symbol,'day',[{...bars[0],date:'2026-11-04',origin:'REAL_AUTHORIZED',source:'Tushare daily',adjustment:'NONE'}]);
    store.getForecastConnection().prepare("UPDATE daily_bars SET received_at=? WHERE symbol=?").run('2026-11-04T15:15:00+08:00',symbol);
    now=Date.parse('2026-11-04T14:00:00+08:00');
    assert.equal(engine.view().follow?.[id],undefined);
    now=Date.parse('2026-11-04T15:10:00+08:00');
    assert.equal(engine.view().follow?.[id][0].change,null);
    now=Date.parse('2026-11-04T15:20:00+08:00');
    assert.equal(engine.view().follow?.[id][0].change?.toFixed(2),'-16.67');
  }finally{store.close()}
});
