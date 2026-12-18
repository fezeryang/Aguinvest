import test from 'node:test';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {InvestmentStore} from './storage.ts';
import {runDeepSeekMarketSectorAnalysis} from './marketSectorService.ts';
import {computeMarketSectorStructure,type MarketSectorStructureInput} from '../core/marketSectorEngine.ts';
import {buildOpportunity} from '../core/opportunity.ts';
import {localPlans} from './strategyTestFixture.ts';
import {publishRecord,parsePlans,unitsFor} from './strategyPublication.ts';
import {hash,unpack,verifyPacket,sourceWindow} from './strategyVerification.ts';
import {candidateIssues,verifiedPaths,chapterStocks,checkClaims} from '../core/reportFacts.ts';

test('opportunity research validates both passes, aligns peers and isolates rejected responses',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-17T09:00:00Z')});
  const store=new InvestmentStore(':memory:',true);
  const key=process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY='local-mock-only';
  try{
    const dates=['2026-12-11','2026-12-14','2026-12-15','2026-12-16','2026-12-17'];
    const symbols=['600001.SH','600002.SH','600003.SH','600004.SH'];
    const data:MarketSectorStructureInput={
      snapshotId:'ms-local',tradeDate:dates[4],recentTradeDates:dates,dataScope:'FULL_MARKET_TUSHARE',indices:[],dailyBasicMap:{},
      instrumentMetaMap:Object.fromEntries(symbols.map((symbol,i)=>[symbol,{symbol,industry:'制造',board:'SH_MAIN',name:['甲公司','乙公司','丙公司','丁公司'][i],stStatus:'NORMAL'}])),
      marketDailyByDate:Object.fromEntries(dates.map((tradeDate,j)=>[tradeDate,symbols.map((symbol,i)=>{
        const pctChg=j===4?[10,5,2,-2][i]:0;
        return {symbol,tradeDate,open:10,close:10+pctChg/10,preClose:10,pctChg,low:9,high:11,volumeLots:250000,amountCny:(i+1)*1e8};
      })])),
    };
    const board=computeMarketSectorStructure(data);
    const detail=buildOpportunity(data,board,[]);
    assert.throws(()=>store.saveBoardCoverage(board,data.marketDailyByDate,[],{...detail,snapshotId:'other'}),/批次/);
    assert.ok(!store.opportunity('ms-local'));
    store.saveBoardCoverage(board,data.marketDailyByDate,[],detail);
    assert.ok(!store.opportunity('unrelated'));
    let calls=0;
    const fetchImpl:typeof fetch=async(_,init)=>{
      const {messages}=JSON.parse(String(init?.body));
      const {units}=JSON.parse(messages[1].content);
      assert.ok(units.length>=7);
      const first=++calls%2===1;
      if(!first){
        const {corrections,untrustedDraft}=JSON.parse(messages[2].content);
        assert.match(corrections.join(' '),/假设/);
        assert.equal(untrustedDraft.length,0);
      }
      const output=localPlans(units);
      if(first||calls===4)output.plans.at(-1)!.alternative='若乙公司次日出现连板，则确认行业强势。';
      return Response.json({model:'deepseek-v4-pro',choices:[{message:{content:JSON.stringify(output)}}]});
    };
    const ask=()=>runDeepSeekMarketSectorAnalysis(store,{focusSector:'制造',question:'对照制造行业内前排和后排差异'},{fetchImpl});
    const record=await ask();
    const result=record.research!;
    assert.equal(result.firstPass?.length,0);
    assert.ok(result.decision!.corrections.length);
    assert.equal(result.publication?.mode,'model');
    const v=verifyPacket(unpack(record),record.tradeDate,record.focusSector,detail);
    const units=unitsFor(unpack(record),v);
    const fake=localPlans(units);
    for(const line of ['次日连板','若同业同步连板，则说明量价可以持续扩散。','若涨幅超过10%，则明日很可能实现高开。','若甲公司今日已经封板，则其他公司可能出现大涨。']){
      fake.plans[0].mechanism=line;
      assert.throws(()=>parsePlans(fake,units,v),/假设/);
    }
    assert.throws(()=>parsePlans({...localPlans(units),findings:[]},units,v),/完整/);
    for(const field of ['price','path','sector','market','group']){
      const {digest,...core}=unpack(structuredClone(record));
      if(field==='price')core.anchors![symbols[0]].peak+=10;
      if(field==='path')core.paths!.stocks[0].amount[0]=999;
      if(field==='sector')core.industries[0].five=123;
      if(field==='market')core.sources.find(s=>s.id==='M')!.details=core.sources.find(s=>s.id==='M')!.details.replace(/"medianPctChg":[\d.-]+/,'"medianPctChg":123');
      if(field==='group')core.feedbackRows![0].push({symbol:'600005.SH',name:'不在组内',prior:10,next:10,repeat:true});
      assert.throws(()=>verifyPacket({...core,digest:hash(core)},record.tradeDate,record.focusSector,detail),/校验/,field);
    }
    const changed=structuredClone(record);
    changed.research!.decision!.plans[0].alternative='伪造';
    assert.throws(()=>publishRecord(changed),/指纹/);
    const changedText=structuredClone(record);
    changedText.research!.findings[0].judgment='任意错误';
    assert.deepEqual(publishRecord(changedText).research?.findings,result.findings);

    assert.ok(verifiedPaths(result));
    const leader=result.findings.find(x=>x.topic==='龙头与梯队')!;
    assert.ok(chapterStocks(result,leader).some(x=>x.symbol===symbols[1]));
    const item=result.candidateReviews!.find(x=>x.symbol===symbols[1])!;
    assert.equal(candidateIssues(result,item).length,0);
    assert.match(candidateIssues(result,{...item,against:'甲公司同样连板。'}).join(' '),/仅首板/);
    assert.equal(checkClaims(result,{...leader,judgment:'乙公司下跌5%。'}).length,1);
    result.paths!.stocks[0].amount[0]=999;
    assert.equal(verifiedPaths(result),undefined);
    assert.throws(()=>publishRecord(record),/指纹/);
    await assert.rejects(ask(),/假设/);
    assert.equal(calls,4);
    assert.equal(store.listMarketSectorAiAnalyses(5).length,1);
    const row=store['db'].prepare('SELECT diagnostic FROM strategy_rejections').get()!;
    const rejected=JSON.parse(gunzipSync(row.diagnostic as Uint8Array).toString());
    assert.equal(rejected.packet.snapshotId,board.snapshotId);
    assert.equal(rejected.firstPass.plans.length,units.length);
    assert.equal(rejected.response.plans.length,units.length);
  }finally{
    if(key==null)delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY=key;
    store.close();
  }
});

test('announcement midnight markers and post-close collection never qualify as earlier drivers',()=>{
  const src={id:'A1',label:'公告',source:'公告',details:'标题',published:'2026-12-17T16:00:00.000Z',available:'2026-12-18T03:40:14.679Z'};
  const inspect=(row:typeof src)=>sourceWindow(row,'2026-12-17','2026-12-18T06:00:00Z');
  assert.match(inspect(src).released,/2026-12-18（具体发布时间未知）/);
  assert.equal(inspect(src).before,false);
  const morning={...src,published:'2026-12-17T09:00:00+08:00'};
  assert.equal(inspect({...morning,available:'2026-12-17T15:00:00+08:00'}).before,false);
  assert.equal(inspect({...morning,available:'2026-12-17T14:59:59+08:00'}).before,true);
  assert.equal(inspect({...morning,available:'2026-12-17T11:00:00'}).valid,false);
  assert.equal(inspect({...morning,available:'2026-12-18T07:00:00Z'}).valid,false);
});
