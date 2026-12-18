import {crossDecision,crossInputs,publishCross} from '../../src/server/crossPublication.ts';
/** Read-only local fixture. Real closes, memory-only store and stub model responses. */
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {InvestmentStore} from '../../src/server/storage.ts';
import {runDeepSeekMarketSectorAnalysis} from '../../src/server/marketSectorService.ts';
import {localPlans} from '../../src/server/strategyTestFixture.ts';
import {publishRecord,unitsFor,parsePlans} from '../../src/server/strategyPublication.ts';
import {unpack,verifyPacket,hash} from '../../src/server/strategyVerification.ts';
import {loadStudyDay} from '../../src/server/strategyHistory.ts';

const read=async(path:string)=>{
  const r=await fetch('http://127.0.0.1:3014/api/market-structure/'+path,{redirect:'error'});
  assert.equal(r.status,200,path);
  return r.json();
};
const {snapshot:s}=await read('snapshot');
const detail=await read('opportunity?snapshotId='+s.snapshotId);
const {analyses}=await read('analyses?limit=30');
const old=await read('original/msa-2ab5299e');
globalThis.fetch=async()=>{throw Error('No external HTTP during replay')};
process.env.DEEPSEEK_API_KEY='offline-fixture-only';
const db=new DatabaseSync('data/strategy-lab.sqlite',{readOnly:true});
const store=new InvestmentStore(':memory:',true);
try{
  const original=old.analysis??old;
  const p=unpack(original);
  const v=verifyPacket(p,original.tradeDate,original.focusSector);
  const ui=analyses.find((a:any)=>a.analysisId===original.analysisId).research;
  const result=publishRecord(original,db).research!;
  const compareUi=process.argv.includes('--check-ui');
  if(compareUi)assert.deepEqual(result.findings,ui.findings);
  if(compareUi)assert.deepEqual(result.candidateReviews,ui.candidateReviews);
  assert.deepEqual(result.limits,ui.limits);
  assert.equal(result.publication?.mode,'recomputed');
  assert.equal(result.digest,original.research.digest);
  const units=unitsFor({...p,limits:result.limits},v);
  parsePlans(localPlans(units),units,v);
  const data=p.paths!.dates.map(day=>new Map(loadStudyDay(db,day).rows.map(x=>[x.symbol,x])));
  for(const item of result.limits!.rows){
    let hits=0;
    for(const day of [...data].reverse()){
      const d=day.get(item.symbol);
      if(!d||d.upper!==d.close)break;
      hits++;
    }
    assert.equal(item.streak,hits);
  }
  for(const x of p.paths!.stocks)for(const [i,day] of data.entries()){
    const d=day.get(x.symbol);
    if(!d){assert.equal(x.pct[i],null);assert.equal(x.amount[i],null);continue}
    assert.ok(Math.abs((d.close/d.preClose-1)*100-x.pct[i]!)<=.000051);
    assert.ok(Math.abs(d.amountCny/1e8-x.amount[i]!)<=.000501);
  }
  const reviewed=result.candidateReviews!;
  assert.equal(reviewed.length,3);
  assert.match(reviewed.find(x=>x.symbol==='300903.SZ')!.caseFor,/即使下一交易日涨停，也只计首板/);
  for(const [name,streak] of [['国光电器',2],['惠威科技',1],['美格智能',1],['科翔股份',0]])
    assert.equal(result.limits!.rows.find(x=>x.name===name)?.streak,streak);
  assert.equal(v.timed.find(x=>x.row.id==='A4')!.before,false);
  console.log('Archive',original.analysisId,result.limits!.rows.length,'symbols',units.length,'subjects',result.limits!.up,result.limits!.down,result.limits!.broken);
  for(const a of analyses.filter((a:any)=>a.research?.version===2)){
    const q=unpack(a);
    const check=verifyPacket(q,a.tradeDate,a.focusSector);
    const normalized=publishRecord(a,db);
    if(compareUi)assert.deepEqual(a.research.findings,normalized.research!.findings);
    console.log('Rechecked',a.analysisId,check.unique.size);
  }
  store.saveBoardCoverage(s,{},[],detail);
  store.strategyHistoryDb=db;
  // Snapshot only the local tables needed for financial statements and announcements.
  const local=store.getForecastConnection();
  local.exec("ATTACH DATABASE 'file:data/investment_os.db?mode=ro' AS archive");
  for(const name of ['announcements','announcement_documents','announcement_chunks','financial_statement_versions','instruments']){
    local.exec('INSERT OR IGNORE INTO main.'+name+' SELECT * FROM archive.'+name);
  }
  local.exec('DETACH DATABASE archive');
  const radar=new DatabaseSync('data/discovery.db',{readOnly:true});
  try{
  for(const row of radar.prepare('SELECT r.body AS report,s.body AS scan FROM cross_reports r JOIN cross_scans s ON s.id=r.scan').all()){
    const raw=JSON.parse(String(row.report)),scan=JSON.parse(String(row.scan));
    const checked=publishCross(raw,scan);
    assert.equal(checked.scanId,scan.id);
    assert.ok(checked.findings.every(f=>!f.test.includes('3000亿')));
    const units=crossInputs(scan,raw.sources);
    const picks=units.slice(0,3).map(u=>({id:u.subject,symbol:null}));
    const trial={focus:null,picks,...localPlans(units.slice(0,3))};
    crossDecision(trial,scan,raw.sources,units,null);
    const changed=structuredClone(scan);
    changed.topics[0].days[0].amount+=1;
    assert.throws(()=>publishCross(raw,changed),/校验/);
    console.log('Cross',scan.date,units.length,'topics',checked.findings.length,'comparisons');
  }
  for(const [focusSector,currentSources] of [['元器件',false],[null,false],['元器件',true]] as const){
    let calls=0;
    const fetchImpl:typeof fetch=async(_,init)=>{
      const {messages}=JSON.parse(String(init?.body));
      const {units,context}=JSON.parse(messages[1].content);
      assert.ok(units.length>=(currentSources?6:5));
      assert.ok(units.every((u:any)=>u.facts.every((t:string)=>!t.includes('《'))));
      assert.ok(context.every((t:any)=>t.received<s.tradeDate+' 15:00:00'));
      const output=localPlans(units);
      if(++calls===1)output.plans[0].mechanism='错误首稿，次日连板';
      else {
        const {untrustedDraft,corrections}=JSON.parse(messages[2].content);
        assert.equal(untrustedDraft.length,0);
        assert.ok(corrections.length);
      }
      return Response.json({model:'deepseek-v4-pro',choices:[{message:{content:JSON.stringify(output)}}]});
    };
    const record=await runDeepSeekMarketSectorAnalysis(store,{currentSources,focusSector,snapshotId:s.snapshotId,question:'核对行业扩散、前排强度和量价变化'},{fetchImpl,radarDb:radar});
    assert.equal(calls,2);
    assert.equal(record.research!.publication?.mode,'model');
    assert.ok(!JSON.stringify(record).includes('错误首稿'));
    assert.deepEqual(publishRecord(record).research!.findings,record.research!.findings);
    const z=unpack(record);
    const checks=verifyPacket(z,record.tradeDate,record.focusSector,detail);
    console.log('Stub only',z.study?.accounts.length,z.study?.events.length,record.tradeDate,focusSector,checks.unique.size,'symbols',z.candidates?.length,'candidates',calls,'passes');
    if(z.paths){
      const {digest,...rewritten}=structuredClone(z);
      rewritten.paths!.stocks[0].pct[0]=123;
      assert.throws(()=>verifyPacket({...rewritten,digest:hash(rewritten)},s.tradeDate,focusSector,detail),/校验/);
    }
  }
  }finally{radar.close()}
}finally{store.close();db.close()}
