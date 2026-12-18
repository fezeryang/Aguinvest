import type {DatabaseSync} from 'node:sqlite';
import {setImmediate as yieldThread} from 'node:timers/promises';
import type {Express} from 'express';
import {baskets} from '../core/strategyThemes.ts';
import type {InvestmentStore} from './storage.ts';
import {loadStudyDay,strategySessions} from './strategyHistory.ts';
import {parseAShareSymbol} from '../core/ashareRules.ts';
import {completedDay} from './relayHistory.ts';

type Group={sum:number;n:number};
export function registerBenchmarks(app:Express,store:InvestmentStore,study:DatabaseSync){
  const cache=new Map<string,Map<string,Group>>();
  let key='';
  app.get('/api/terminal/benchmarks',async(req,res)=>{
    try{
      const symbol=parseAShareSymbol(String(req.query.symbol)).symbol,end=String(req.query.end);
      if(!/^\d{4}-\d\d-\d\d$/.test(end)||end>completedDay()||symbol!==req.query.symbol)return res.sendStatus(400);
      const directory=store.radarDirectory();
      const stock=directory.find(r=>r.symbol===symbol);
      if(!stock)return res.sendStatus(404);
      const theme=baskets.find(b=>b.sectors.includes(stock.industry));
      const meta=new Map(directory.map(r=>[r.symbol,r]));
      const version=JSON.stringify(directory.map(r=>[r.symbol,r.industry,r.listed]));
      if(version!==key){cache.clear();key=version}
      const dates=strategySessions(store,250,end);
      const session=study.prepare('SELECT hash FROM sessions WHERE day=?');
      const benchmark=study.prepare('SELECT close,preClose FROM benchmark WHERE day=?');
      const rows=[];
      for(const date of dates){
        if(res.destroyed)return;
        const b=benchmark.get(date);
        const index=b&&Number(b.close)>0&&Number(b.preClose)>0?Number(b.close)/Number(b.preClose)-1:null;
        const hash=String(session.get(date)?.hash??'');
        let groups=hash?cache.get(hash):undefined;
        if(hash&&!groups){
          await yieldThread();
          try{
            const day=loadStudyDay(study,date);
            const groupsByIndustry=new Map<string,Group>();
            for(const r of day.rows){
              const m=meta.get(r.symbol);
              if(!m||!m.listed||m.listed>date||!m.industry||!(r.close>0&&r.preClose>0))continue;
              const g=groupsByIndustry.get(m.industry)??{sum:0,n:0};
              g.sum+=r.close/r.preClose-1;g.n++;groupsByIndustry.set(m.industry,g);
            }
            groups=groupsByIndustry;
            if(cache.size>=320)cache.delete(cache.keys().next().value!);
            if(version===key)cache.set(hash,groups);
          }catch{/* An invalid day stays missing. */}
        }
        const average=(industries:string[])=>{
          const all=industries.flatMap(ind=>groups?.get(ind)??[]);
          const n=all.reduce((s,v)=>s+v.n,0);
          return n>=2?all.reduce((s,v)=>s+v.sum,0)/n:null;
        };
        rows.push({date,index,industry:average([stock.industry]),theme:theme?average(theme.sectors):null});
      }
      res.set('Cache-Control','no-store').json({symbol,industry:stock.industry,theme:theme?.name,rows});
    }catch{if(!res.headersSent)res.sendStatus(400)}
  });
}
