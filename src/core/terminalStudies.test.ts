import test from 'node:test';
import assert from 'node:assert/strict';
import {computeStockTechnicalIndicators} from './stockPredictiveEngine.ts';
import {archiveMatches,aggregateMonths,compareStats,disclosedAt,sessionStats,similarWindows,studies,summarizeStage} from './terminalStudies.ts';
import {parseTushareDailyAndAdj} from './tushareClient.ts';
import {validateBars} from './terminalChart.ts';
import {parseWorkspace,workspaceURL} from './workspace.ts';

const bars=Array.from({length:60},(_,i)=>{
  const close=10+Math.cos(i/2)+i*.1;
  return {open:close,high:close+.5,low:close-.4,close,date:new Date(Date.UTC(2023,i,1)).toISOString().slice(0,10),
    volumeLots:3,amountCny:300*close,source:'Tushare daily',origin:'REAL_AUTHORIZED' as const,adjustment:'NONE' as const};
});
test('M02 indicators agree with diagnosis at every mature close without future values',()=>{
  for(let i=26;i<60;i++){
    const diagnosis=computeStockTechnicalIndicators(bars.slice(0,i))!;
    for(const [study,period,expected] of [['RSI',14,diagnosis.rsi14],['KDJ',9,diagnosis.kdjK],['ATR',14,diagnosis.atr14],['MACD',14,diagnosis.macdDif]] as const){
      const v=studies(bars,study,period)[0].values[i-1]!;
      assert.ok(Math.abs(v-expected!)<.0051,study);
    }
  }
  assert.equal(studies(bars,'RSI',14)[0].values[13],null);
  assert.equal(studies(bars,'ADX',14)[0].values[26],null);
  assert.ok(studies(bars,'ADX',14)[0].values.slice(27).every(v=>v!=null&&v>=0&&v<=100));
});
test('M02 amount in yuan divided by shares, gaps and unit conflicts disable cumulative conclusions',()=>{
  const rows=bars.slice(0,3).map((b,i)=>({...b,date:'2024-01-02 09:3'+(i+1)}));
  const series=sessionStats(rows,['09:33']);
  assert.equal(series[0].vwap,rows[0].close);
  assert.equal(series[1].lots,6);
  assert.deepEqual(series[2],{lots:null,vwap:null});
  assert.equal(sessionStats([{...rows[0],amountCny:1},rows[1]],[])[1].vwap,null);
});
test('M02 amounts and factors preserve source units and reject ambiguous factors',()=>{
  const daily={code:0,msg:null,data:{fields:['trade_date','open','high','low','close','vol','amount','pre_close'],items:[['20240301',10,12,9,11,4,4.4,10]]}};
  const factors={code:0,msg:null,data:{fields:['trade_date','adj_factor'],items:[['20240301',2]]}};
  const hfq=parseTushareDailyAndAdj(daily,factors,'HFQ');
  assert.equal(validateBars({adjustment:'HFQ',bars:hfq})[0].close,22);
  assert.equal(hfq[0].amountCny,4400);
  assert.equal(hfq[0].rawPreClose,10);
  assert.equal(parseTushareDailyAndAdj(daily,null,'HFQ').length,0);
  factors.data.items.push(['20240301',3]);
  assert.equal(parseTushareDailyAndAdj(daily,factors,'QFQ').length,0);
  const ctx=parseWorkspace('?space=terminal&adj=HFQ');
  assert.equal(parseWorkspace(workspaceURL(ctx)).adjustment,'HFQ');
});
test('M02 aggregate on calendar boundaries and preserve missing amounts',()=>{
  const input=bars.slice(1,8).map((b,i)=>i?b:{...b,amountCny:undefined});
  const q=aggregateMonths(input,3);
  assert.deepEqual(q.map(v=>v.volumeLots),[6,9,6]);assert.equal(q[0].amountCny,undefined);
  assert.equal(q[1].close,input[4].close);
  assert.equal(summarizeStage(input).amount,null);
});
test('M02 historical matches exclude current interval, flat correlations are undefined',()=>{
  const matches=similarWindows(bars,bars[46].date,bars[55].date);
  assert.equal(matches.length,4);assert.ok(matches.every(m=>m.to<bars[46].date));
  assert.equal(compareStats([1,1,1],[3,2,1]).price,null);
  const p=bars.map(b=>b.close);
  assert.ok(Math.abs(compareStats(p,p).returns!-1)<1e-10);
});
test('M02 playback requires disclosure and collection to be known by the frame',()=>{
  const t='2024-01-02T15:00:00+08:00',a='2024-01-02T14:55:00+08:00',b='2024-01-02T15:10:00+08:00';
  assert.ok(disclosedAt(a,t,Date.parse(t)));
  assert.ok(!disclosedAt(a,b,Date.parse(t)));
  assert.ok(!disclosedAt(b,t,Date.parse(t)));
  assert.ok(!disclosedAt(t,t,Date.parse(t)));
});

test('M02 structure and custom MACD keep parameters independent of future bars',()=>{
  const opts={fast:8,slow:17,signal:5};
  for(const key of ['前高','前低','回撤','价格位置','相对量','MACD'] as const){
    const v=studies(bars,key,5,opts)[0].values;
    assert.equal(v[25],studies(bars.slice(0,26),key,5,opts)[0].values[25]);
    assert.equal(v[4],null);
  }
  assert.equal(studies(bars,'前高',5)[0].values[5],Math.max(...bars.slice(0,5).map(v=>v.high)));
  assert.equal(studies(bars,'相对量',5)[0].values[5],1);
  assert.equal(studies(bars,'MACD',5,{fast:20,slow:10}).length,0);
  assert.notEqual(studies(bars,'MACD',5,opts)[0].values[29],studies(bars,'MACD',5)[0].values[29]);
});

test('frozen archive matches only use other stocks, compatible periods and earlier dates',()=>{
  const scope='600519.SH day QFQ';
  const result=archiveMatches(bars.slice(30,40),scope,[
    {scope,bars},{scope:'000001.SZ week QFQ',bars},{scope:'000001.SZ day NONE',bars},
    {scope:'000001.SZ day QFQ',bars},{scope:'600001.SH day QFQ',bars:bars.slice(29)},
  ]);
  assert.equal(result.length,1);
  assert.equal(result[0].stage.scope,'000001.SZ day QFQ');
  assert.ok(result[0].to<bars[30].date);
});
