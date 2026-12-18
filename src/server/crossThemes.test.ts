import {crossDecision,crossInputs,publishCross} from './crossPublication.ts';
import {hash} from './strategyVerification.ts';
import {localPlans} from './strategyTestFixture.ts';
import type {CrossReport} from '../core/crossThemes.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseSearch,matchText,termsOf,trend,crossSort,type CrossScan,type HeatStock} from '../core/crossThemes.ts';
import {readThs,capital,candidates} from './crossData.ts';
import {verifyCross} from './crossResearch.ts';
import {parseQuarterly} from './crossOffMarket.ts';
import {reviewFinding,type CrossFinding,type TrendDay} from '../core/crossThemes.ts';
test('narrative mentions stay distinct from formal citations and prior thresholds are marked',()=>{
  const f={refs:['C8'],driver:'C8根据C1E1、C4E2及C3E2',test:'失效若板块成交回落至3000亿以下且上涨集中'} as CrossFinding;
  const test=reviewFinding(f,[{id:'C4E2',text:'新闻'}],{amount:2871,date:'2026-12-15'} as TrendDay);
  assert.deepEqual(test.extra,['C4E2']);
  assert.deepEqual(test.missing,['C1E1','C3E2']);
  assert.match(test.warning,/2871.*3000/);
});
test('feeder shares use reported units, signed differences and known periods',()=>{
  const table='<thead>日期期间申购（亿份）期间赎回（亿份）期末总份额（亿份）期末净资产（亿元）净资产变动率</thead>'+
    '<tbody><tr><td>2026-06-30</td><td>0.76</td><td>0.77</td><td>2</td><td>3</td><td>1%</td></tr></tbody>';
  assert.equal(parseQuarterly(table,'2026-08-02')[0].net,-0.01);
  assert.throws(()=>parseQuarterly(table,'2026-06-01'));
  assert.throws(()=>parseQuarterly(table.replace('亿份','万份'),'2026-08-02'));
  assert.throws(()=>parseQuarterly(table.replace('0.76','--'),'2026-08-02'));
});
test('search keeps the index at title level and English tags use boundaries',()=>{
  const rows=[{word:'机器人应用',hotScore:'9000'},{word:'无效',hotScore:null}];
  assert.deepEqual(parseSearch('<!--s-data:'+JSON.stringify({data:{cards:[{content:rows}]}})+'-->'),[{title:'机器人应用',index:9000}]);
  assert.deepEqual(parseSearch('error'),[]);
  assert.equal(matchText('CPO模块',termsOf('共封装光学(CPO)')),true);
  assert.equal(matchText('SCPO模块',['CPO']),false);
});
test('THS tags, duplicate ranks, overlap and nulls',()=>{
  const row={data_type:'热股',ts_code:'600000.SH',concept:'["液冷","液冷"]',hot:4620,rank:1};
  const rows=readThs([row,{...row,ts_code:'000001.SZ'},{...row,rank:5},{...row,rank:2,ts_code:'600001.SH',hot:null}]);
  assert.equal(rows.size,2);
  assert.deepEqual(rows.get('600000.SH')?.terms,['液冷']);
  assert.equal(rows.get('600001.SH')?.heat,null);
  const list=[{east:1,ths:null},{east:89,ths:90},{east:2,ths:6}] as HeatStock[];
  assert.deepEqual(list.sort(crossSort).map(r=>r.east),[2,89,1]);
});
test('only comparable ETF shares enter unit delta, incomplete exchange set stays null',()=>{
  const a={fund_type:'ETF',ts_code:'510300.SH',fd_share:50000};
  const ex={exchange_id:'SSE',rzmre:120000000,rzche:20000000};
  const result=capital([ex],[],[a,{...a,ts_code:'510500.SH'}],[{...a,fd_share:30000}],[]);
  assert.deepEqual(result.funds,{margin:null,shares:2,inc:1,dec:0,etfs:1});
  const full=capital([ex,{...ex,exchange_id:'SZSE'},{...ex,exchange_id:'BSE'}],[],[],[],[]);
  assert.equal(full.funds.margin,3);
  assert.equal(full.funds.shares,null);
});
test('concept selection independent of industry labels, event channel reaches lower ranks',()=>{
  const rows=Array.from({length:8},(_,i)=>({idx_type:'概念板块',ts_code:'BK'+i+'.DC',name:'题材'+i,pct_change:i}));
  const result=candidates(rows,new Map(),[],['题材0新闻']);
  assert.equal(result.items.find(t=>t.name==='题材0')?.basis,'事件或热搜');
  const day=trend('2026-02-02',[{symbol:'A',pctChg:4,amountCny:1e8},{symbol:'B',pctChg:-2,amountCny:2e8}]);
  assert.deepEqual(day,{date:'2026-02-02',avg:1,up:1,count:2,price:'A',cash:'B',amount:3});
});
test('cross research rejects mismatched company and event evidence and allows no leader',()=>{
  const scan={topics:[{id:'C1',members:['600000.SH']}]} as CrossScan;
  const evidence=['C1','C1E2','C11E2','F000001','H'].map(id=>({id,text:'600000.SH'}));
  const phrase='题材验证需要同时检查交易日时序、其他可能解释、行业间重合及风险信息。';
  const check=(refs:string[],symbol:string|null=null)=>verifyCross({focus:null,market:phrase,attention:phrase,funds:phrase,review:phrase,
    findings:[{id:'C1',symbol,status:'待核',evolution:phrase,driver:phrase,test:phrase,counter:phrase,refs}]},scan,evidence,null);
  assert.equal(check(['C1','C1E2']).focus,null);
  for(const ids of [['C1','H'],['C1','C11E2'],['C1','C1E2','F000001'],['C1','C1E2','bad']])assert.throws(()=>check(ids));
  assert.throws(()=>check(['C1','C1E2'],'000001.SZ'));
});

test('cross-sector publications derive conditions from the signed five sessions, excluding old contradictions',()=>{
  const days=['11','14','15','16','17'].map(k=>({date:'2026-12-'+k,up:2,count:3,avg:1,amount:2871,price:'600000.SH',cash:'600000.SH'}));
  const scan={id:'scan',date:days.at(-1)!.date,at:'2026-12-17T10:00:00Z',funds:{margin:null,shares:null},
    hot:[{name:'样本公司',symbol:'600000.SH'}],
    topics:[{id:'C1',name:'概念甲',origin:'原始分类',industries:2,members:['600000.SH','600001.SH','600002.SH'],days,events:[]}]} as unknown as CrossScan;
  const sources=[{id:'M',text:JSON.stringify({收盘:scan.date,采集截止:scan.at,资金截面:scan.funds})},
    {id:'C1',text:JSON.stringify({概念:'概念甲',来源:'原始分类',行业数:2,轨迹:days.map(d=>d.date+'|2/3|1|2871|样本公司 600000.SH|样本公司 600000.SH'),可选龙头:['样本公司 600000.SH|制造']})}];
  const record={scanId:scan.id,hash:hash(sources),sources,focus:null,findings:[{id:'C1',symbol:null,test:'板块成交回落至3000亿以下'}]} as CrossReport;
  const ui=publishCross(record,scan);
  assert.match(ui.findings[0].test,/低于本日 2871 亿元/);
  assert.doesNotMatch(JSON.stringify(ui),/3000亿/);
  assert.match(ui.funds,/不可用/);
  const units=crossInputs(scan,sources),value={picks:[{id:'C1',symbol:'600000.SH'}],focus:null,...localPlans(units)};
  const decision={value,seal:hash({input:record.hash,choice:value})};
  assert.match(publishCross({...record,decision},scan).findings[0].evolution,/模型假设/);
  value.picks[0].symbol='600001.SH';
  assert.throws(()=>crossDecision(value,scan,sources,units,null),/可选范围/);
  value.picks[0].symbol='600000.SH';
  value.plans[0].mechanism='若概念甲昨日三连板，则资金大幅回流。';
  assert.throws(()=>crossDecision(value,scan,sources,units,null),/假设/);
  days[0].amount=999;
  assert.throws(()=>publishCross(record,scan),/轨迹/);
});
