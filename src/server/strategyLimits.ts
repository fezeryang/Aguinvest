import type {InvestmentStore} from './storage.ts';
import {loadStudyDay,readBands,type LabPrice} from './strategyHistory.ts';
import type {TushareProxyClient} from '../core/tushareClient.ts';
import {computeMarketSectorStructure,type MarketSectorStructureInput as Input} from '../core/marketSectorEngine.ts';
import type {MarketSectorStructureSnapshot as Board} from '../domain/types.ts';
import {buildOpportunity} from '../core/opportunity.ts';
import {gzipSync} from 'node:zlib';
import {MarketDataError} from './marketDailyTables.ts';

const band=(v?:LabPrice)=>v?.upper&&v.lower?{upper:v.upper,lower:v.lower}:null;

export function describeLimits(input:Pick<Input,'marketDailyByDate'|'recentTradeDates'|'tradeDate'>){
  const rows=input.marketDailyByDate[input.tradeDate];
  return {source:'Tushare stk_limit',covered:rows.filter(x=>x.limits!=null).length,total:rows.length,
    dates:input.recentTradeDates.filter(d=>input.marketDailyByDate[d].filter(x=>x.limits!=null).length>=input.marketDailyByDate[d].length*.9)};
}

export async function resolveLimits(store:InvestmentStore,input:Pick<Input,'marketDailyByDate'|'recentTradeDates'|'tradeDate'>,client:TushareProxyClient){
  const db=store.strategyHistoryDb;
  if(!db)return;
  for(const date of input.recentTradeDates){
    const rows=input.marketDailyByDate[date];
    if(db.prepare('SELECT 1 FROM sessions WHERE day=?').get(date)){
      const archived=loadStudyDay(db,date);
      const bySymbol=new Map(archived.rows.map(x=>[x.symbol,x]));
      for(const row of rows){
        const ref=bySymbol.get(row.symbol);
        if(!ref||ref.close!==row.close||ref.preClose!==row.preClose||ref.high!==row.high||ref.low!==row.low)
          throw new MarketDataError(date+' 日线与本机价格档案不一致');
        row.limits=band(ref);
      }
    }else{
      // A session may be published before the backtest archive catches up.
      const levels=await client.callApi('stk_limit',{trade_date:date.replaceAll('-','')},'trade_date,ts_code,up_limit,down_limit',
        {timeoutMs:15000}).then(x=>readBands(date,x.table)).catch(()=>null);
      for(const row of rows)row.limits=levels?.get(row.symbol)??null;
    }
  }
  return describeLimits(input);
}

// Rebuild a pre-upgrade close only when its original bars and the hashed, same-day
// lab history agree. Never mutate the original historical snapshot or its reports.
export function reconcileLegacy(store:InvestmentStore,base:Board){
  const db=store.strategyHistoryDb;
  if(!db||base.priceLimits||base.dataScope!=='FULL_MARKET_TUSHARE')return;
  const detail=store.opportunity(base.snapshotId);
  if(!detail||detail.dates.join()!==base.recentTradeDates.join())return;
  const latest=new Map(detail.rows.map(x=>[x.symbol,x]));
  const instrumentMetaMap=Object.fromEntries(store.listAllInstrumentShortTermMeta().filter(x=>!x.listed||x.listed<=base.tradeDate).map(x=>[x.symbol,x]));
  const dailyBasicMap:Input['dailyBasicMap']={};
  for(const x of detail.rows){
    const meta=instrumentMetaMap[x.symbol];
    if(!meta||meta.name!==x.name||meta.industry!==x.industry)return;
    dailyBasicMap[x.symbol]={symbol:x.symbol,tradeDate:base.tradeDate,turnoverRatePct:x.rate,volumeRatio:null,peTtm:null,circMvCny:null,totalMvCny:null};
  }
  const marketDailyByDate:Input['marketDailyByDate']={};
  for(const [i,date] of detail.dates.entries()){
    if(!db.prepare('SELECT 1 FROM sessions WHERE day=?').get(date))return;
    const history=loadStudyDay(db,date);
    if(date===base.tradeDate&&history.rows.length!==latest.size)return;
    marketDailyByDate[date]=history.rows.map(r=>{
      const x=latest.get(r.symbol),v=x?.days[i];
      if((date===base.tradeDate&&!v)||(x&&(!v||r.close!==v.close||r.open!==v.open||r.preClose!==v.pre||r.high!==v.high||r.low!==v.low||r.volumeLots!==v.volume||Math.abs(r.amountCny-v.amount)>.01)))throw Error('归档行情不一致');
      return {...r,tradeDate:date,pctChg:v?.pct??+((r.close/r.preClose-1)*100).toFixed(4),limits:band(r)};
    });
  }
  const input:Input={snapshotId:base.snapshotId,tradeDate:base.tradeDate,dataScope:base.dataScope,syncedAt:base.syncedAt,
    recentTradeDates:detail.dates,indices:base.indices,instrumentMetaMap,marketDailyByDate,dailyBasicMap};
  const board=computeMarketSectorStructure(input);
  const rebuilt=buildOpportunity(input,board,detail.suspended);
  if(rebuilt.rows.length!==detail.rows.length||rebuilt.directory!==detail.directory||board.sectorCount!==base.sectorCount)return;
  const snapshot={...base,...board,coverageNote:base.coverageNote,priceLimits:describeLimits(input)};
  return {snapshot,body:gzipSync(JSON.stringify({...detail,rows:rebuilt.rows,groups:rebuilt.groups}),{level:2})};
}

// This supplement belongs to the recheck. It is never inserted into the original AI input.
const cache=new WeakMap<import('node:sqlite').DatabaseSync,Map<string,Map<string,LabPrice>>>();
export function historicalLimits(p:import('./strategyVerification.ts').Packet,db:import('node:sqlite').DatabaseSync,v:import('./strategyVerification.ts').Verified){
  if(!p.paths)return;
  const memo=cache.get(db)??new Map<string,Map<string,LabPrice>>();
  cache.set(db,memo);
  const series:Map<string,LabPrice>[]=[];
  for(const d of p.paths.dates){
    const hash=db.prepare('SELECT hash FROM sessions WHERE day=?').get(d)?.hash;
    if(!hash)return;
    const key=d+':'+hash;
    if(!memo.has(key)){
      const raw=loadStudyDay(db,d);
      memo.set(key,new Map(raw.rows.map(x=>[x.symbol,x])));
      if(memo.size>10)memo.delete([...memo.keys()][0]);
    }
    series.push(memo.get(key)!);
  }
  const last=series.at(-1)!;
  if(last.size!==v.market.universeCount)return;
  const rows=[];
  for(const x of v.unique.values()){
    const bar=last.get(x.symbol);
    if(!bar||Math.abs(bar.amountCny/1e8-x.amount)>.000501||Math.abs(100*(bar.close/bar.preClose-1)-x.day)>.0051)throw Error('限价复算与冻结行情不符');
    let streak:number|null=0;
    for(let i=series.length-1;i>=0;i--){
      const y=series[i].get(x.symbol);
      if(!y)break;
      if(y.upper==null){streak=null;break}
      if(y.close!==y.upper)break;
      streak++;
    }
    rows.push({name:x.name,symbol:x.symbol,close:bar.close,upper:bar.upper,streak});
  }
  for(const x of p.paths.stocks){
    for(const [i,day] of series.entries()){
      const bar=day.get(x.symbol),value=x.pct[i],amount=x.amount[i];
      if(!bar?value!=null||amount!=null:value==null||amount==null||Math.abs(100*(bar.close/bar.preClose-1)-value)>.000051||Math.abs(bar.amountCny/1e8-amount)>.000501)
        throw Error('逐日路径与日线档案不符 '+x.symbol);
    }
  }
  const valid=[...last.values()].filter(x=>x.upper!=null&&x.lower!=null);
  return {day:v.day,total:last.size,covered:valid.length,up:valid.filter(x=>x.close===x.upper).length,
    down:valid.filter(x=>x.close===x.lower).length,broken:valid.filter(x=>x.close!==x.upper&&x.high===x.upper).length,rows};
}
