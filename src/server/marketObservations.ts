import type {Express} from 'express';
import type {DatabaseSync} from 'node:sqlite';
import {setImmediate as yieldThread} from 'node:timers/promises';
import {gzip} from 'node:zlib';
import {promisify} from 'node:util';
import {feedback,observe,participation,round,type Directory,type Point,type Slice} from '../core/marketObservation.ts';
import type {OffMarket} from '../core/crossThemes.ts';
import type {MarketSectorStructureSnapshot,MarketSnapshot} from '../domain/types.ts';
import type {MarketFeed} from './marketFeed.ts';
import type {InvestmentStore} from './storage.ts';
import {completedDay} from './relayHistory.ts';
import {isHistoricalDate} from './marketDataQuality.ts';
import {loadStudyDay,strategySessions,type LabDay} from './strategyHistory.ts';
import {summarizeLive} from './liveMarket.ts';

const compress=promisify(gzip);
type Snapshot=MarketSectorStructureSnapshot & {observation?:Point;dataStatus?:string};
export type Minutes=ReturnType<MarketFeed['minutes']>;
const isoDay=(stamp:string)=>new Date(Date.parse(stamp)+8*3600000).toISOString().slice(0,10);

// Read only persisted outputs. A later analysis of a historical day was not known at that close.
function sharedResults(store:InvestmentStore,db:DatabaseSync,day:string,historical:boolean){
  const cutoff=historical?Date.parse(day+'T15:00:00+08:00'):Date.now();
  const reports=store.listMarketSectorAiAnalyses(30).filter(r=>r.research?.version===2&&r.tradeDate<=day&&Date.parse(r.createdAt)<=cutoff)
    .map(r=>({id:r.analysisId,date:r.tradeDate,at:r.createdAt,title:r.question,sector:r.focusSector,
      finding:r.research?.findings?.find(f=>f.topic==='行业主线')}));
  const policies=db.prepare(`SELECT hash,available,source,json_extract(evidence,'$.title') title FROM radar_items
    WHERE source IN ('gov','pbc','ndrc','nbs') AND available<=? ORDER BY available DESC LIMIT 20`)
    .all(new Date(cutoff).toISOString()).map(r=>({id:String(r.hash),date:isoDay(String(r.available)),
      title:String(r.title),source:String(r.source)}));
  const dates=new Set<string>();
  const funds=db.prepare('SELECT at,body FROM cross_scans WHERE at<=? ORDER BY at DESC')
    .all(new Date(cutoff).toISOString()).flatMap(r=>{
      const scan=JSON.parse(String(r.body)) as {date:string;funds:{margin:number|null;shares:number|null;etfs:number;inc:number;dec:number;prev?:string}};
      if(!scan.funds||scan.date>day||dates.has(scan.date))return [];
      dates.add(scan.date);
      const saved=db.prepare('SELECT body FROM cross_data WHERE k=? AND day=?').get('margin'+scan.date+'{}',scan.date);
      const exchanges=saved?JSON.parse(String(saved.body)) as {exchange_id:string;rzye:number;rzmre:number}[]:[];
      const total=(k:'rzye'|'rzmre')=>exchanges.length===3&&['SSE','SZSE','BSE'].every(e=>exchanges.some(x=>
        x.exchange_id===e&&Number.isFinite(x[k])&&x[k]>=0))?round(exchanges.reduce((s,x)=>s+x[k],0)/1e8):null;
      return [{date:scan.date,...scan.funds,balance:total('rzye'),buy:total('rzmre')}];
    });
  const feeders=db.prepare("SELECT body FROM cross_data WHERE k='public-feeders-v1'").get();
  const sample=feeders&&JSON.parse(String(feeders.body)) as OffMarket;
  const off=sample&&Date.parse(sample.at)<=cutoff?sample:undefined;
  return {reports,policies,funds,off};
}

// Old archives may have only the benchmark. Never substitute the latest index strip or the current board.
function replay(session:LabDay,directory:Directory,received:string){
  const day=session.date,eventTime=day+'T15:00:00+08:00';
  const source='Tushare daily · 历史归档',origin='REAL_AUTHORIZED' as const;
  const dates={eventTime,receivedTime:received,latencyMs:0,source,origin};
  const industries=new Map([...directory].filter(([,d])=>d.listed<=day).map(([s,d])=>[s,d.industry]));
  const board=summarizeLive(session.rows.map(r=>({...dates,symbol:r.symbol,name:directory.get(r.symbol)?.name??r.symbol,
    lastPrice:r.close,prevClose:r.preClose,openPrice:r.open,lowPrice:r.low,highPrice:r.high,
    changePct:Math.round((r.close/r.preClose-1)*1e6)/1e4,volumeLots:r.volumeLots,turnoverCny:r.amountCny})),industries);
  const b=session.benchmark;
  const indices:MarketSnapshot[]=b&&b.close>0&&b.preClose>0?[{...dates,source:'Tushare index_daily · 历史归档',
    symbol:'000300.SH',name:'沪深300',changePct:round((b.close/b.preClose-1)*100),lastPrice:b.close,openPrice:b.open,
    prevClose:b.preClose,highPrice:null,lowPrice:null,turnoverCny:null,volumeLots:null}]:[];
  return {board,indices};
}

export function observationReader(store:InvestmentStore,study:DatabaseSync,discovery:DatabaseSync){
  const cache=new Map<string,Point>();
  const main=store.getForecastConnection();
  const snapshot=(day:string)=>{
    const saved=main.prepare(`SELECT payload_json FROM market_sector_snapshots
      WHERE trade_date=? AND data_scope='FULL_MARKET_TUSHARE' ORDER BY synced_at DESC,rowid DESC LIMIT 1`).get(day);
    if(!saved)return;
    const data=JSON.parse(String(saved.payload_json)) as Snapshot;
    if(data.tradeDate===day&&data.dataScope==='FULL_MARKET_TUSHARE'&&data.marketBreadth.universeCount>0&&
      data.dataStatus!=='UNAVAILABLE'&&data.indices.every(i=>i.source.startsWith('Tushare')))return data;
  };
  return async (requested?:string)=>{
    const last=completedDay();
    const archives=study.prepare('SELECT day,received,hash FROM sessions WHERE day<=? ORDER BY day DESC LIMIT 300').all(last);
    const lookup=new Map(archives.map(r=>[String(r.day),r]));
    const closes=main.prepare(`SELECT DISTINCT trade_date FROM market_sector_snapshots
      WHERE trade_date<=? AND data_scope='FULL_MARKET_TUSHARE' ORDER BY trade_date DESC LIMIT 260`).all(last);
    const days=[...new Set([...lookup.keys(),...closes.map(r=>String(r.trade_date))])].sort().reverse();
    const day=requested??String(closes[0]?.trade_date??days[0]??last);
    if(requested&&!days.includes(requested))return null;
    const directory:Directory=new Map(store.radarDirectory().map(r=>[r.symbol,r]));
    const cutoff=strategySessions(store,49,day);
    const series:Point[]=[],slices:Slice[]=[];
    const target=snapshot(day);
    let rebuilt:ReturnType<typeof replay>|undefined;
    let gap:string|undefined;
    // Work in exchange-calendar order. A missing session breaks every rolling window across it.
    for(const [i,date] of cutoff.entries()){
      const record=lookup.get(date);
      const recent=i>=cutoff.length-21;
      let point:Point|undefined;
      if(record){
        const key=date+':'+record.hash+':'+directory.size;
        point=cache.get(key);
        if(!point||recent){
          await yieldThread();
          try{
            const data=loadStudyDay(study,date);
            if(!data.rows.length)throw Error();
            if(recent)slices.push({day:date,rows:data.rows});
            if(date===day&&requested&&!target)rebuilt=replay(data,directory,String(record.received));
            if(!point){
              point=observe(date,data.rows,directory);
              cache.set(key,point);
              if(cache.size>110)cache.delete(cache.keys().next().value!);
            }
          }catch{point=undefined}
        }
      }
      if(!point){
        slices.length=0;
        point=(date===day?target:snapshot(date))?.observation;
      }
      if(point)series.push(point);
      else{series.length=0;gap=date}
    }
    if(requested&&!target&&!rebuilt)return null;
    const turnover=main.prepare(`SELECT AVG(turnover_rate_pct) mean,COUNT(turnover_rate_pct) n FROM stock_daily_basic
      WHERE trade_date=? AND origin='REAL_AUTHORIZED' AND turnover_rate_pct>=0`).get(day);
    const avgTurnover=turnover?.n&&Number(turnover.n)>=(series.at(-1)?.n??Infinity)*.9?round(Number(turnover.mean)):null;
    const history=requested?(target?{board:target,indices:target.indices}:rebuilt):undefined;
    const complete=slices.at(-1)?.day===day;
    return {day,days,series,gap,history,avgTurnover,turnoverCount:Number(turnover?.n??0),complete,feedback:complete?feedback(slices):[],
      trend:participation(slices),previousTrend:participation(slices.slice(0,-1)),
      ...sharedResults(store,discovery,day,!!requested)};
  };
}
export type Observations=NonNullable<Awaited<ReturnType<ReturnType<typeof observationReader>>>>;

export function registerObservations(app:Express,store:InvestmentStore,study:DatabaseSync,discovery:DatabaseSync,feed:MarketFeed){
  const read=observationReader(store,study,discovery);
  app.get('/api/market/observations',async(req,res)=>{
    res.set('Cache-Control','no-store');
    const date=req.query.date;
    if(date!==undefined&&(typeof date!=='string'||!isHistoricalDate(date,completedDay())))return res.sendStatus(400);
    try{
      const result=await read(date as string|undefined);
      if(!result)return res.status(404).json({error:'该交易日没有可核验的市场截面'});
      if(req.acceptsEncodings('gzip'))return res.type('json').set('Content-Encoding','gzip').send(await compress(JSON.stringify(result)));
      res.json(result);
    }catch{res.status(503).json({error:'共享行情档案读取失败'})}
  });
  app.get('/api/market/minutes',(req,res)=>{
    const day=req.query.date,end=req.query.end;
    if(typeof day!=='string'||!isHistoricalDate(day))return res.sendStatus(400);
    if(end!==undefined&&(typeof end!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(end)))return res.sendStatus(400);
    const prior=strategySessions(store,21,day).filter(d=>d<day).slice(-20);
    res.set('Cache-Control','no-store').json(feed.minutes(day,prior,typeof end==='string'?end:undefined));
  });
}
