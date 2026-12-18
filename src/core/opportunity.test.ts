import {test} from 'node:test';
import assert from 'node:assert/strict';
import {closeLimit,buildOpportunity,compound,previousGroups,bucket,priceEdges,volumeEdges,rankSide} from './opportunity.ts';
import {computeMarketSectorStructure,type MarketSectorStructureInput} from './marketSectorEngine.ts';
import {repairSeries} from './repairHistory.ts';
import {catalystWindow} from './catalystWindow.ts';
import {chapterStocks,checkClaims,checkedSectors,sourceName} from './reportFacts.ts';
import {materialMentions,type Finding,type StrategyResearch} from './strategyResearch.ts';
import type {Driver} from './strategyThemes.ts';
import type {MarketDailyRow} from './shortTermLeaderEngine.ts';

const dates=['2026-12-11','2026-12-14','2026-12-15','2026-12-16','2026-12-17'];
const symbol='600000.SH';
function bar(tradeDate:string,code=symbol,close=11,preClose=10):MarketDailyRow{
  return {tradeDate,symbol:code,open:preClose,close,preClose,pctChg:(close-preClose)*100/preClose,high:Math.max(preClose,close),low:Math.min(preClose,close),volumeLots:200,amountCny:225000};
}
function sample():MarketSectorStructureInput{
  const symbols=[symbol,'600001.SH','600002.SH','600003.SH','600004.SH'];
  return {snapshotId:'test',tradeDate:dates[4],recentTradeDates:dates,dataScope:'FULL_MARKET_TUSHARE',indices:[],dailyBasicMap:{},
    instrumentMetaMap:Object.fromEntries(symbols.map((s,i)=>[s,{symbol:s,industry:i<3?'制造':'零售',board:'SH_MAIN',name:['甲公司','乙公司','ST丙公司','丁公司','N戊公司'][i],stStatus:'NORMAL'}])),
    marketDailyByDate:Object.fromEntries(dates.map(day=>[day,symbols.map((s,i)=>bar(day,s,[11,9,12,10,20][i]))]))};
}

test('returns compound across ex-right reference changes and do not bridge missing sessions',()=>{
  const bars=[bar(dates[0]),bar(dates[1],symbol,5.5,5),bar(dates[2],symbol,5.5,5.5)];
  assert.equal(compound(bars,dates.slice(0,3),3),21);
  assert.equal(compound(bars,dates,3),null);
  assert.equal(compound(bars,dates,5),null);
});
test('full movers retain ST and new names while previous strong/weak cohorts apply explicit exclusions',()=>{
  const input=sample(),board=computeMarketSectorStructure(input);
  const detail=buildOpportunity(input,board,[]);
  assert.equal(board.marketTopGainers[0].name,'N戊公司');
  assert.equal(board.marketTopGainers[1].name,'ST丙公司');
  assert.equal(board.allSectors.length,1);
  assert.equal(board.allSectors[0].dispersionPct,30);
  assert.equal(Object.keys(detail.history).length,2);
  assert.equal(rankSide(detail.rows.filter(x=>!x.ipo&&!x.risk),1,'涨跌幅')[0].symbol,symbol);
  const groups=previousGroups(input.marketDailyByDate[dates[3]],input.instrumentMetaMap);
  assert.deepEqual(groups[1].map(x=>x.symbol),[symbol]);
  input.marketDailyByDate[dates[4]].shift();
  const missing=buildOpportunity(input,computeMarketSectorStructure(input),[]);
  assert.equal(missing.groups[1][0].next,null);
  assert.equal(missing.missing[0],symbol);
  assert.throws(()=>buildOpportunity(input,board,[]),/明细/);
});
test('cross-batch, duplicated symbol, wrong sector and wrong day fail before persistence',()=>{
  const input=sample(),b=computeMarketSectorStructure(input);
  assert.throws(()=>buildOpportunity({...input,snapshotId:'other'},b,[]),/批次/);
  input.marketDailyByDate[dates[1]][0].pctChg-=.5;
  assert.throws(()=>buildOpportunity(input,b,[]),/参考昨收/);
  input.marketDailyByDate[dates[1]][0].pctChg+=.5;
  b.allSectors[0].stockCount++;
  assert.throws(()=>buildOpportunity(input,b,[]),/行业/);
  input.marketDailyByDate[dates[0]].push(bar(dates[0]));
  assert.throws(()=>buildOpportunity(input,b,[]),/重复/);
  input.marketDailyByDate[dates[0]][0].tradeDate='2026-12-10';
  assert.throws(()=>buildOpportunity(input,b,[]),/日期/);
});
test('volume and price bins are disjoint and include left boundary',()=>{
  assert.deepEqual([-20,-10,-5,-2,0,2,5,10,30].map(x=>bucket(x,priceEdges)),[0,1,2,3,4,5,6,7,7]);
  assert.deepEqual([0,.5,.8,1,1.5,2,3].map(x=>bucket(x,volumeEdges)),[0,1,2,3,4,5,6]);
});
test('recovery uses chained prices and rejects incomplete, stale and inconsistent archive windows',()=>{
  const input=sample(),b=computeMarketSectorStructure(input),x=buildOpportunity(input,b,[]).rows[0];
  const archive={dates,daily:input.marketDailyByDate,snapshotId:b.snapshotId};
  const series=repairSeries(archive,x,dates,5)!;
  assert.equal(series.worst.drawdown,0);
  assert.equal(repairSeries(archive,x,dates,20),null);
  archive.daily[dates[2]][0].amountCny+=1;
  assert.equal(repairSeries(archive,x,dates,5),null);
  delete archive.daily[dates[2]];
  assert.equal(repairSeries(archive,x,dates,5),null);
});
test('catalysts require the first later close and trustworthy acquisition time',()=>{
  const check=(available:string,published='2026-12-16T11:00:00+08:00')=>catalystWindow({available,published} as Driver,dates,'2026-12-18T12:00:00+08:00');
  assert.equal(check('2026-12-16T14:59:00+08:00').index,3);
  assert.equal(check('2026-12-16T15:00:00+08:00').index,4);
  assert.equal(check('2026-12-17T15:00:00+08:00').status,'待收盘');
  assert.equal(check('2026-12-17T14:50:00+08:00','2026-12-16').status,'时间待核');
  assert.equal(check('2026-12-16T10:00:00+08:00').status,'时间待核');
  assert.equal(check('2026-12-19T10:00:00+08:00').status,'时间待核');
  assert.equal(check('2026-12-16T11:00:00+08:00','2026-12-10T10:00:00+08:00').status,'窗口前');
});
test('archived leader figures use the cited industry and flag conflicting values',()=>{
  const finding={topic:'龙头与梯队',evidence:['S1'],judgment:'甲公司，日+5%、成交2.3亿。',counter:''} as Finding;
  const source={id:'S1',label:'制造',source:'Tushare',details:'等权日/3日/5日% 3 / 2 / — · 中位% 2 · 上涨 2/3 · 成交亿 10\n甲公司 / 600000.SH / 制造 / 5 / 2 / — / 2.304 / 1'};
  const packet={sources:[source,{...source,id:'G',details:'乙公司 / 600001.SH / 制造 / 11 / 2 / 0 / 2.1'}]};
  assert.deepEqual(chapterStocks(packet,finding).map(x=>x.name),['甲公司']);
  assert.equal(checkClaims(packet,finding).length,0);
  assert.equal(checkClaims(packet,{...finding,judgment:'甲公司，日-5%、成交3亿。'}).length,2);
  const data={...packet,industries:[{id:'S1',name:'制造',day:3,three:2,five:null,breadth:66.67}]} as StrategyResearch;
  assert.equal(checkedSectors(data).length,1);
  data.industries[0].day=-3;
  assert.equal(checkedSectors(data).length,0);
  assert.equal(sourceName({...source,id:'N1',details:'政策发布 · 新闻'}),'政策发布');
  assert.deepEqual(materialMentions('ST南都 *ST丙公司 T+1 HBM3 Q3 A2、S12、F002045、A2'),['A2','S12','F002045']);
});

test('daily limits use the published tick, preserve missing prices and separate close from intraday high',()=>{
  const b={...bar(dates[4]),limits:{upper:11,lower:9}};
  const read=(x:MarketDailyRow)=>closeLimit(x,'SH_MAIN','NORMAL');
  assert.equal(read(b).isLimitUp,true);
  assert.equal(read({...b,close:10.99}).isLimitUp,false);
  assert.equal(read({...b,close:10.99}).isBrokenLimitUp,true);
  assert.equal(read({...b,close:10.99,high:10.99}).isBrokenLimitUp,false);
  assert.equal(read({...b,close:9.01,low:9}).isLimitDown,false);
  assert.equal(read({...b,close:9,low:9}).isLimitDown,true);
  assert.equal(read({...b,limits:null}).isLimitUp,false);
  assert.equal(read({...b,limits:null}).isBrokenLimitUp,false);
});

test('missing next-session bands do not count as failed repeat limit-ups',()=>{
  const input=sample();
  input.marketDailyByDate[dates[4]][0].limits=null;
  const s=computeMarketSectorStructure(input);
  const detail=buildOpportunity(input,s,[]);
  assert.equal(s.dualFeedback?.prevLimitUpCount,1);
  assert.equal(s.dualFeedback?.prevLimitUpPromotionRatePct,null);
  assert.equal(detail.groups[0][0].repeat,null);
  assert.equal(detail.groups[0][0].next,10);
});
