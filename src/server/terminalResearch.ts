import {verifiedManualRecord} from './forecastLedger.ts';
import type {Express} from 'express';
import {randomUUID,createHash} from 'node:crypto';
import {parseAShareSymbol} from '../core/ashareRules.ts';
import {ruleLabels,knownAt,observeRule,type TimelineItem,type Trigger,type FollowUp,type Rule,type MonitorView} from '../core/terminalResearch.ts';
import type {InvestmentStore} from './storage.ts';
import {BROAD_INDEX_CATALOG} from '../core/marketSectorEngine.ts';

function symbolOf(value:unknown){
  if(typeof value!=='string'||parseAShareSymbol(value).symbol!==value)throw Error();
  return value;
}
type Review=(symbol:string,question:string)=>Promise<{status:string;runId:string;outputSummary:string|null}>;
export class TerminalMonitor {
  private db;
  private last:Omit<MonitorView,'rows'>={waiting:{}};
  constructor(private store:InvestmentStore,private clock=()=>Date.now(),private review?:Review){
    this.db=store.getForecastConnection();
    this.db.exec(`CREATE TABLE IF NOT EXISTS m02_rules(
      id TEXT PRIMARY KEY,symbol TEXT NOT NULL,state TEXT NOT NULL,payload TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS m02_status ON m02_rules(state,symbol);
      CREATE TABLE IF NOT EXISTS m02_archives(
      id INTEGER PRIMARY KEY,created TEXT NOT NULL,label TEXT NOT NULL,digest TEXT NOT NULL,data TEXT NOT NULL)`);
  }
  private read(sql:string,...args:string[]){
    return this.db.prepare('SELECT payload FROM m02_rules '+sql).all(...args).map(r=>JSON.parse(String(r.payload)) as Trigger);
  }
  view():MonitorView{
    const rows=this.read("ORDER BY CASE state WHEN 'hit' THEN 0 WHEN 'armed' THEN 1 ELSE 2 END,rowid DESC");
    const follow:Record<string,FollowUp[]>={};
    const now=this.clock();
    const dates=this.db.prepare("SELECT cal_date date,pretrade_date prior FROM trading_calendar WHERE exchange='SSE' AND is_open=1 AND cal_date>? ORDER BY cal_date LIMIT 5");
    const prices=this.db.prepare("SELECT close,received_at stamp FROM daily_bars WHERE symbol=? AND trade_date=? AND timeframe='day' AND adjustment='NONE' AND source LIKE 'Tushare %' AND origin='REAL_AUTHORIZED'");
    for(const r of rows){
      if(!r.hit?.quote.lastPrice)continue;
      const q=r.hit.quote;
      let previous=q.eventTime.slice(0,10);
      const checks:FollowUp[]=[];
      for(const [i,v] of dates.all(previous).entries()){
        const date=String(v.date),closeTime=Date.parse(date+'T15:00:00+08:00');
        if(v.prior!==previous||!(closeTime<=now))break;
        previous=date;
        if(![0,2,4].includes(i))continue;
        const data=prices.get(r.symbol,date);
        const t=Date.parse(String(data?.stamp)),close=Number(data?.close);
        checks.push({n:i+1,date,change:t>=closeTime&&t<=now&&close>0?100*(close/q.lastPrice!-1):null});
      }
      if(checks.length)follow[r.id]=checks;
    }
    return {...this.last,rows,follow};
  }
  add(input:Rule,automatic=false){
    const {field,level,above,note}=input;
    const symbol=symbolOf(input.symbol);
    const instrument=this.store.getInstrument(symbol);
    if(!instrument?.listDate||instrument.listingStatus!=='LISTED'||BROAD_INDEX_CATALOG.some(v=>v.symbol===symbol))throw Error();
    if(!Object.hasOwn(ruleLabels,field)||typeof field!=='string'||!Number.isFinite(level)||typeof above!=='boolean'||
      typeof note!=='string'||note.length>240||this.read("WHERE state='armed'").length>=150)throw Error();
    const row:Trigger={symbol,id:randomUUID(),automatic,field,level,above,note,armed:new Date(this.clock()).toISOString(),state:'armed'};
    if(this.read("WHERE state='armed' AND symbol=?",symbol).some(v=>v.field===field&&v.level===level&&v.above===above))throw Error();
    this.db.prepare('INSERT INTO m02_rules VALUES(?,?,?,?)').run(row.id,symbol,row.state,JSON.stringify(row));
    return row;
  }
  act(id:string,action:string,text?:string){
    const [row]=this.read('WHERE id=?',id);
    if(!row)throw Error();
    if(action==='again'&&row.state!=='armed')return this.add(row);
    if(action==='remove'&&!row.hit)return this.db.prepare('DELETE FROM m02_rules WHERE id=?').run(id);
    if(action==='pause'&&row.state==='armed')row.state='paused';
    else if(action==='review'&&row.state==='hit'&&typeof text==='string'&&text.trim()&&text.length<=500){
      row.state='reviewed';row.review=text.trim();row.reviewedAt=new Date(this.clock()).toISOString();
    }else throw Error();
    this.update(row);
  }
  private update(row:Trigger){
    this.db.prepare('UPDATE m02_rules SET state=?,payload=? WHERE id=?').run(row.state,JSON.stringify(row),row.id);
  }
  private prior(symbol:string,date:string,n:number){
    const rows=this.db.prepare(`SELECT trade_date date,close,high,volume_lots volumeLots,open,low
      FROM daily_bars WHERE symbol=? AND timeframe='day' AND adjustment='NONE'
      AND origin='REAL_AUTHORIZED' AND source LIKE 'Tushare %' AND trade_date<?
      ORDER BY trade_date DESC LIMIT ?`).all(symbol,date,n) as unknown as import('../core/terminalStudies.ts').Bar[];
    for(const row of rows){
      if(this.store.getTradingCalendarDay(date)?.pretradeDate!==row.date)return [];
      date=row.date;
    }
    return rows.reverse();
  }
  // Reserve the review before dispatch. An interrupted provider call must never be retried on restart.
  private dispatch(row:Trigger){
    if(!row.automatic||!row.hit||row.ai)return;
    const h=row.hit,q=h.quote;
    const at=h.checked,day=q.eventTime.slice(0,10);
    const today=this.read("WHERE state IN ('hit','reviewed')").filter(v=>
      v.ai&&v.ai.status!=='已限流'&&v.hit?.quote.eventTime.startsWith(day));
    const skip=today.some(v=>v.symbol===row.symbol)||today.length>=3;
    row.ai={status:skip?'已限流':'已提交',at};
    this.update(row);
    if(skip)return;
    const question=['请对该行情触发做反方核查，区分触发时事实和后续证据，给出风险、缺口与可验证的失效条件。',
      row.symbol,q.source,q.eventTime,'盘中价 '+q.lastPrice,ruleLabels[row.field]+(row.above?' ≥ ':' ≤ ')+row.level,
      '实际值 '+h.value.toFixed(4),h.basis?'参考区间 '+h.basis.from+' 至 '+h.basis.to+' 基准 '+h.basis.value:''].join(' ');
    const finish=(status:string,runId?:string,summary?:string)=>{
      const latest=this.read('WHERE id=?',row.id)[0];
      if(latest)this.update({...latest,ai:{status,at,runId,summary}});
    };
    if(!this.review){finish('服务未启用');return}
    void this.review(row.symbol,question).then(v=>finish(v.status,v.runId,v.status==='COMPLETED'?v.outputSummary?.slice(0,3000):undefined),
      ()=>finish('未完成')).catch(()=>{this.last.error='复核状态写入失败，请核对研究档案'});
  }
  tick(){
    const now=this.clock(),waiting:Record<string,string>={};
    try{
      const rows=this.read("WHERE state='armed'");
      const market=rows.length?this.store.getCurrentMarket():undefined;
      for(const r of rows){
        const q=market?.get(r.symbol);
        if(!q||!(Date.parse(q.eventTime)>Date.parse(r.armed))){waiting[r.id]='等待新报价';continue}
        const n=['ma5','volumeRatio'].includes(r.field)?5:['ma20','breakout'].includes(r.field)?20:0;
        const obs=observeRule(r,q,now,n?this.prior(r.symbol,q.eventTime.slice(0,10),n):[]);
        if(!obs){waiting[r.id]=n?'报价、连续不复权日线或昨收待核':'报价时效或字段待核';continue}
        if(r.above?obs.value>=r.level:obs.value<=r.level){
          const row:Trigger={...r,state:'hit',hit:obs};this.update(row);this.dispatch(row);
        }
        else waiting[r.id]=q.eventTime.slice(11,19)+' · '+Number(obs.value.toFixed(4));
      }
      this.last={checked:new Date(now).toISOString(),waiting};
    }catch{this.last={waiting:{},error:'本轮未完成，等待下次检查'}}
  }
  events(symbol:string,portfolio:string){
    const items:TimelineItem[]=[];
    const real=this.store.listPortfolios().some(v=>v.id===portfolio&&v.accountType==='REAL_READONLY');
    if(real){
      for(const v of this.store.getLedgerEntries(portfolio)){
        if(v.symbol!==symbol||!['BUY','SELL'].includes(v.entryType))continue;
        items.push({kind:'成交',source:'真实只读账簿 #'+v.id,title:(v.entryType==='BUY'?'买入':'卖出')+' '+v.quantity+' 股 @ '+v.priceCny+' 元',
          published:v.tradeDate,received:v.createdAt,available:v.createdAt,dayOnly:true});
      }
      for(const v of this.db.prepare('SELECT f.forecast_json,o.outcome_json FROM forecast_versions f LEFT JOIN forecast_outcomes o ON o.forecast_id=f.id WHERE f.symbol=? AND f.portfolio=? ORDER BY f.published_at DESC LIMIT 100').all(symbol,portfolio)){
        const {forecast:f,outcome}=verifiedManualRecord(String(v.forecast_json),v.outcome_json?String(v.outcome_json):null);
        if(f.symbol!==symbol||f.portfolio!==portfolio)continue;
        const title=f.dueDate+' '+(f.comparison==='GE'?'≥ ':'≤ ')+f.threshold+'% · '+f.thesis;
        items.push({kind:'预测',source:'预测复盘 v'+f.revision,title,published:f.publishedAt,received:f.publishedAt,available:f.publishedAt});
        if(outcome)items.push({kind:'复核',source:'预测结算 v'+f.revision,title:f.dueDate+' 实际 '+outcome.realizedPct.toFixed(2)+'% · '+(outcome.hit?'命中':'未命中')+' · '+f.thesis,
          published:outcome.evaluatedAt,received:outcome.evaluatedAt,available:outcome.evaluatedAt});
      }
    }
    for(const v of [...this.store.listResearchRuns(30,null,symbol),...real?this.store.listResearchRuns(30,portfolio,symbol):[]]){
      if(v.status!=='COMPLETED'||!v.outputSummary)continue;
      items.push({kind:'AI',title:v.outputSummary.slice(0,240),source:'研究档案 · '+v.skillId,
        published:v.updatedAt,received:v.updatedAt,available:v.updatedAt});
    }
    for(const v of this.store.listStockAiForecasts(symbol,30)){
      items.push({kind:'AI',source:'个股情景 · '+v.horizonLabel,title:v.predictionBias+' · '+v.overallVerdict,published:v.createdAt,received:v.createdAt,available:v.createdAt});
    }
    for(const v of this.store.listIntelligenceEvents({symbol,limit:100})){
      if(!v.availableTime)continue;
      items.push({kind:'情报',title:v.title,source:v.extractionEngine,disclosure:v.announcementId,
        published:v.disclosedTime,received:v.createdAt,available:v.availableTime});
    }
    for(const row of this.db.prepare('SELECT payload_json,recorded_at FROM financial_statement_versions WHERE symbol=? ORDER BY recorded_at DESC LIMIT 100').all(symbol)){
      const f=JSON.parse(String(row.payload_json));
      if(!['REAL_AUTHORIZED','REAL_PUBLIC_PROBE'].includes(f.origin))continue;
      const profit=Number.isFinite(f.parentNetProfitCny)?' · 归母净利 '+(f.parentNetProfitCny/1e8).toFixed(2)+' 亿元':'';
      items.push({kind:'财报',title:f.reportName+(f.revisedDate?' · 修订':'')+profit,source:f.source,dayOnly:true,
        published:f.revisedDate||f.disclosedDate,received:String(row.recorded_at),available:String(row.recorded_at)});
    }
    for(const v of this.read("WHERE symbol=? AND state IN ('hit','reviewed')",symbol)){
      const h=v.hit!;
      items.push({kind:'监控',source:h.quote.source,title:ruleLabels[v.field]+(v.above?' ≥ ':' ≤ ')+v.level+' · '+h.value.toFixed(3),
        published:h.quote.eventTime,received:h.quote.receivedTime,available:h.checked});
      if(v.reviewedAt&&v.review)items.push({kind:'复核',source:'人工复核',title:v.review,published:v.reviewedAt,received:v.reviewedAt,available:v.reviewedAt});
    }
    return {real,items:items.filter(i=>knownAt(i,this.clock())||i.dayOnly&&knownAt({...i,dayOnly:false},this.clock()))};
  }
}
export function registerTerminalResearch(app:Express,store:InvestmentStore,review?:Review){
  const monitor=new TerminalMonitor(store,Date.now,review);
  const db=store.getForecastConnection();
  monitor.tick();
  const timer=setInterval(()=>monitor.tick(),5000);timer.unref();
  const base='/api/terminal/';
  app.use([base+'monitor',base+'archives',base+'events'],(req,res,next)=>{
    res.set('Cache-Control','no-store');
    if(req.get('sec-fetch-site')==='cross-site'||req.method==='POST'&&!req.is('application/json'))return res.sendStatus(403);
    next();
  });
  app.get(base+'monitor',(_,res)=>res.json(monitor.view()));
  app.post(base+'monitor',(req,res)=>{
    try{
      const {id,action,text,rule}=req.body;
      if(action==='add')monitor.add(rule,req.body.consent==='one-paid-review'&&req.get('sec-fetch-site')==='same-origin');else monitor.act(id,action,text);
      monitor.tick();res.json(monitor.view());
    }catch{res.status(400).json({error:'请核对条件、重复项及规则状态，最多同时监控 150 条'})}
  });
  app.get(base+'events',(req,res)=>{
    try{res.json(monitor.events(symbolOf(req.query.symbol),String(req.query.portfolio??'')))}
    catch{res.status(400).json({error:'事件档案读取失败'})}
  });
  app.get(base+'index-catalog',(_,res)=>res.json(BROAD_INDEX_CATALOG.map(({symbol,name})=>({symbol,name}))));
  const list=()=>db.prepare('SELECT id,label,digest,created FROM m02_archives ORDER BY id DESC LIMIT 50').all();
  app.get(base+'archives',(_,res)=>res.json(list()));
  app.get(base+'archives/:id',(req,res)=>{
    const result=db.prepare('SELECT * FROM m02_archives WHERE id=?').get(req.params.id);
    if(!result)return res.sendStatus(404);
    if(createHash('sha256').update(String(result.data)).digest('hex')!==result.digest)return res.sendStatus(409);
    res.json({...result,data:JSON.parse(String(result.data))});
  });
  app.post(base+'archives',(req,res)=>{
    const {label,data}=req.body??{};
    if(!label||typeof label!=='string'||label.length>60||!data||typeof data!=='object'||Array.isArray(data)||
      !Object.keys(data).length||!Object.keys(data).every(k=>/^m02\.[\w.-]+/.test(k)&&k.length<200))return res.sendStatus(400);
    const raw=JSON.stringify(data);
    db.prepare('INSERT INTO m02_archives(created,label,digest,data) VALUES(?,?,?,?)')
      .run(new Date().toISOString(),label,createHash('sha256').update(raw).digest('hex'),raw);
    res.json(list());
  });
  return ()=>clearInterval(timer);
}
