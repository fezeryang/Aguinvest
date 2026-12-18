import type {MarketSectorStructureSnapshot as Board} from '../domain/types';
import {evaluateBarLimitState,type InstrumentShortTermMeta as Meta,type MarketDailyRow as Bar} from './shortTermLeaderEngine.ts';
import type {MarketSectorStructureInput as Input} from './marketSectorEngine.ts';

export const round=(n:number)=>Math.round(n*100)/100;
export const riskName=(n:string)=>/^S?\*?ST/i.test(n);
export const ipoName=(n:string)=>/^[NC][\u4e00-\u9fa5]/.test(n);
export const sum=(values:number[])=>values.reduce((a,b)=>a+b,0);
export const mean=(values:number[])=>values.length?round(sum(values)/values.length):null;
export function compound(rows:Bar[],dates:string[],length:number){
  const bars=rows.slice(-length),keys=dates.slice(-length);
  if(bars.length!==length||bars.some((x,i)=>x.tradeDate!==keys[i]||x.preClose<=0))return null;
  return round((bars.reduce((p,x)=>p*x.close/x.preClose,1)-1)*100);
}
// On an exchange price grid one tick away is not a hit. A missing band
// must not be repaired by guessing a limit from a percentage threshold.
export function closeLimit(bar:Bar,board:Meta['board'],st:Meta['stStatus']){
  const estimate=evaluateBarLimitState(bar,board,st);
  const upper=bar.limits===undefined?estimate.upperLimitPrice:bar.limits?.upper;
  const lower=bar.limits===undefined?estimate.lowerLimitPrice:bar.limits?.lower;
  const at=(n:number,level?:number)=>level!=null&&level>0&&Math.round(n*100)===Math.round(level*100);
  const up=at(bar.close,upper);
  return {...estimate,isLimitUp:up,isLimitDown:at(bar.close,lower),
    isBrokenLimitUp:!up&&at(bar.high,upper),isOneWordLimitUp:up&&at(bar.low,upper)&&at(bar.high,upper)};
}
export function limitExclusions(data:Opportunity){
  return data.rows.filter(x=>{
    const d=x.days.at(-2);
    return (x.risk||x.ipo)&&d?.limits&&d.close===d.limits.upper;
  }).map(x=>x.name);
}
export function previousGroups(rows:readonly Bar[],meta:Record<string,Meta>){
  const eligible=rows.filter(x=>{
    const m=meta[x.symbol];
    return m&&m.industry!=='市场基准指数'&&!ipoName(m.name)&&!riskName(m.name)&&m.stStatus==='NORMAL';
  });
  const top=(side:number)=>eligible.filter(x=>side*x.pctChg>0)
    .sort((a,b)=>side*(b.pctChg-a.pctChg)||b.amountCny-a.amountCny||a.symbol.localeCompare(b.symbol)).slice(0,20);
  const limit=eligible.filter(x=>closeLimit(x,meta[x.symbol].board,meta[x.symbol].stStatus).isLimitUp);
  return [limit,top(1),top(-1)];
}

export type Point={limits?:Bar['limits'];open:number;high:number;low:number;close:number;pre:number;pct:number;volume:number;amount:number};
export type Equity={symbol:string;industry:string;name:string;risk:boolean;ipo:boolean;rate:number|null;ratio:number|null;
  pct:number;amount:number;three:number|null;five:number|null;days:(Point|null)[]};
export type Opportunity={snapshotId:string;dates:string[];rows:Equity[];groups:{symbol:string;name:string;prior:number;next:number|null;repeat:boolean|null}[][];
  directory:number;missing:string[];suspended:string[];history:Record<string,(number|null)[]>};
export function buildOpportunity(input:Input,board:Board,suspended:string[]):Opportunity{
  const {marketDailyByDate:daily,instrumentMetaMap:meta,recentTradeDates:dates,tradeDate}=input;
  if(dates.at(-1)!==tradeDate||dates.some((v,i)=>i>0&&v<=dates[i-1])||input.snapshotId!==board.snapshotId||tradeDate!==board.tradeDate)throw Error('收盘批次不一致');
  const industries=new Set<string>();
  const grouped=dates.map(date=>{
    const bySymbol=new Map<string,Bar>(),bySector=new Map<string,number[]>();
    for(const x of daily[date]){
      if(x.tradeDate!==date||bySymbol.has(x.symbol))throw Error('日期或代码重复');
      if(!(x.preClose>0&&x.close>0&&Number.isFinite(x.pctChg))||Math.abs(100*(x.close/x.preClose-1)-x.pctChg)>.005001)
        throw Error(date+' '+x.symbol+' 涨跌幅与收盘、参考昨收不符');
      bySymbol.set(x.symbol,x);
      const industry=meta[x.symbol]?.industry||'未分类';
      industries.add(industry);
      if(!bySector.has(industry))bySector.set(industry,[]);
      bySector.get(industry)!.push(x.pctChg);
    }
    return {bySymbol,bySector};
  });
  const last=grouped.at(-1)!.bySymbol;
  const rows:Equity[]=[...last.values()].map(x=>{
    const m=meta[x.symbol],name=m?.name||x.symbol;
    const bars=grouped.flatMap(g=>g.bySymbol.get(x.symbol)??[]);
    const prior=bars.slice(0,-1);
    const volume=sum(prior.map(b=>b.volumeLots));
    return {symbol:x.symbol,name,industry:m?.industry||'未分类',risk:riskName(name)||!!m&&m.stStatus!=='NORMAL',ipo:ipoName(name),
      rate:input.dailyBasicMap[x.symbol]?.turnoverRatePct??null,pct:x.pctChg,amount:x.amountCny,
      three:compound(bars,dates,3),five:compound(bars,dates,5),ratio:volume>0?round(x.volumeLots*prior.length/volume):null,
      days:grouped.map(g=>{
        const b=g.bySymbol.get(x.symbol);
        return b?{limits:b.limits,open:b.open,high:b.high,low:b.low,close:b.close,pre:b.preClose,pct:b.pctChg,volume:b.volumeLots,amount:b.amountCny}:null;
      })};
  });
  const breadth=board.marketBreadth;
  if(rows.length!==breadth.universeCount||rows.filter(x=>x.pct>0).length!==breadth.advancingCount||
    rows.filter(x=>x.pct<0).length!==breadth.decliningCount||Math.abs(sum(rows.map(x=>x.amount))-(breadth.totalTurnoverCny??0))>.01)
    throw Error('全市场明细与收盘统计不一致');
  const history=Object.fromEntries([...industries].map(k=>[k,grouped.map(g=>mean(g.bySector.get(k)??[]))]));
  for(const s of board.allSectors){
    if(history[s.industry]?.at(-1)!==s.avgPctChg||grouped.at(-1)!.bySector.get(s.industry)?.length!==s.stockCount)throw Error('行业明细与收盘统计不一致');
  }
  const groups=previousGroups(daily[dates.at(-2)!]??[],meta).map(list=>list.map(b=>{
    const m=meta[b.symbol],today=last.get(b.symbol);
    return {symbol:b.symbol,name:m.name,prior:b.pctChg,next:today?.pctChg??null,repeat:!today||today.limits===null?null:closeLimit(today,m.board,m.stStatus).isLimitUp};
  }));
  return {snapshotId:board.snapshotId,dates,rows,groups,directory:Object.keys(meta).length,history,suspended,
    missing:Object.keys(meta).filter(k=>!last.has(k)&&!suspended.includes(k))};
}

export const priceEdges=[-10,-5,-2,0,2,5,10],volumeEdges=[.5,.8,1,1.5,2,3];
export function bucket(n:number,edges:number[]){
  const i=edges.findIndex(v=>n<v);
  return i<0?edges.length:i;
}
export function rankSide(rows:Equity[],side:number,sort:string){
  return rows.filter(x=>x.pct*side>0).sort((a,b)=>
    (sort==='成交额'?b.amount-a.amount:sort==='相对量'?(b.ratio??-1)-(a.ratio??-1):0)||
    side*(b.pct-a.pct)||b.amount-a.amount||a.symbol.localeCompare(b.symbol));
}
