import {test} from 'node:test';
import assert from 'node:assert/strict';
import {feedback,observe,participation,rotation,type ObservationRow,type Directory} from './marketObservation.ts';
import {parseWorkspace,workspaceURL,updateWorkspace} from './workspace.ts';

function row(symbol:string,close:number,amountCny=100,high=close):ObservationRow{
  return {symbol,preClose:10,close,high,amountCny,upper:11,lower:9};
}
const listings:Directory=new Map(Array.from({length:100},(_,i)=>['60'+String(i).padStart(4,'0')+'.SH',
  {industry:i<50?'银行':'软件服务',name:'测试',listed:'2020-01-01'}]));
const symbols=[...listings.keys()];
test('breadth uses all observations and concentration is a fraction of total turnover',()=>{
  const rows=symbols.map((s,i)=>row(s,i===0?9:i===1?11:10,i===0?200:100));
  const p=observe('2026-01-05',rows,listings);
  assert.deepEqual([p.n,p.median,p.positive,p.negative,p.tail],[100,0,1,1,1]);
  assert.deepEqual(p.concentration,[10.89,20.79,50.5,100]);
  assert.equal(p.industry['银行'].amount,5100);
  assert.equal(p.theme['金融与信贷'].n,50);
  assert.equal(p.markets[0].touch,1);
  const sparse=observe('2026-01-05',[row('600000.SH',10,0)],listings);
  assert.deepEqual(sparse.concentration,[null,null,null,null]);
  assert.equal(sparse.industry['银行'],undefined);
});
test('compounded period, shares, ranks and amount changes use aligned time windows',()=>{
  const daily=[10,10,10,11,9,11].map((price,i)=>observe('2026-01-0'+(i+1),symbols.map((s,j)=>
    row(s,j<50?price:10,i>2&&j<50?300:100)),listings));
  const frames=rotation(daily,'industry',3);
  assert.equal(frames[1].size,0);
  const r=frames[5].get('银行')!;
  assert.equal(r.pct,8.9);
  assert.equal(r.rank,1);
  assert.equal(r.amount,45000);
  assert.equal(r.share,75);
  assert.equal(r.delta,200);
  assert.equal(frames[4].get('银行')!.delta,null);
  assert.equal(rotation(daily,'industry',1,true).at(-1)!.get('银行')?.delta,null);
  delete daily[3].industry['银行'];
  assert.equal(rotation(daily,'industry',3)[5].has('银行'),false);
});
test('a missing prior observation does not turn a winner into a first board, and groups stay separate',()=>{
  const dates=[0,1,2,3,4,5,6].map(i=>({day:String(i),rows:[
    row('600001.SH',i>=5?11:10),row('600002.SH',10,100,i===5?11:10),
    row('300001.SZ',i?11:10),row('688001.SH',i===6?11:10),
    ...(i===5?[]:[row('600004.SH',11)])]}));
  const [main,growth,star,bse]=feedback(dates);
  assert.equal(main.levels[1].n,1);
  assert.equal(main.levels[0].prior.promoted,1);
  assert.equal(main.levels[0].n,0);
  assert.equal(main.unresolved,1);
  assert.equal(main.cohorts[3].n,1);
  assert.equal(growth.levels[4].n,1);
  assert.equal(growth.height,6);
  assert.equal(star.levels[0].n,1);
  assert.equal(bse.cohorts[0].mean,null);
  assert.equal(feedback(dates.slice(-1))[0].previous,false);
});
test('historical sessions never guess missing bands from current listing metadata',()=>{
  const rows=[{...row('600000.SH',11),upper:null,lower:null}];
  assert.equal(observe('2026-01-05',rows,listings).markets[0].covered,0);
  assert.equal(observe('2026-01-05',rows,listings,true).markets[0].up,1);
  const st:Directory=new Map([['600000.SH',{name:'ST测试',industry:'银行',listed:'2020-01-01'}]]);
  assert.equal(observe('2026-01-05',rows,st,true).markets[0].covered,0);
});
test('trend participation needs twenty consecutive observations and uses price relatives',()=>{
  const daily=Array.from({length:20},(_,i)=>({day:String(i),rows:[row('600000.SH',10.1),row('600001.SH',9.9),
    ...(i===3?[]:[row('600002.SH',10)])]}));
  assert.equal(participation(daily.slice(1)),null);
  assert.deepEqual(participation(daily),{n:2,newLows:1,above:50});
});
test('historical dates survive market tabs and never carry over to terminal minute charts',()=>{
  const ctx=parseWorkspace('?space=market&date=2026-12-10&view=rotation');
  const next=updateWorkspace(ctx,{view:'sentiment'});
  assert.equal(parseWorkspace(workspaceURL(next)).marketDate,'2026-12-10');
  const terminal=updateWorkspace(next,{space:'terminal',view:'m-intraday'});
  assert.equal(terminal.marketDate,undefined);
  assert.equal(terminal.minuteDate,undefined);
  assert.equal(parseWorkspace('?space=market&date=2026-02-29').marketDate,undefined);
});
