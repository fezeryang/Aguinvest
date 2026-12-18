import {createHash} from 'node:crypto';
import type {MarketSectorAiAnalysisRecord as RecordItem} from '../domain/types.ts';
import {checkedSectors,sourceStocks,verifiedPaths,type FrozenStock} from '../core/reportFacts.ts';
import type {StrategyResearch as Research,SourceRow} from '../core/strategyResearch.ts';
import type {Opportunity} from '../core/opportunity.ts';

export type Packet=Omit<Research,'findings'|'review'>;
export const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function ensure(ok:unknown,message:string):asserts ok{
  if(!ok)throw Error('研究校验未通过 · '+message);
}
export const pct=(x:number|null|undefined)=>x==null?'缺数据':x+'%';
export const round=(x:number)=>Number(x.toFixed(2));
export const closeEnough=(a:number,b:number,tolerance=.005001)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=tolerance;
export const avg=(values:number[])=>values.length?round(values.reduce((a,b)=>a+b,0)/values.length):null;
export const shanghai=(time:number)=>new Date(time+28800000).toISOString().slice(0,19).replace('T',' ');
const withZone=(time?:string)=>!!time&&/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(time);
const stamp=(time?:string)=>!time?NaN:/^\d{4}-\d\d-\d\d$/.test(time)?Date.parse(time+'T00:00:00+08:00'):withZone(time)?Date.parse(time):NaN;
export function sourceWindow(x:SourceRow,day:string,asOf:string){
  const p=stamp(x.published),a=stamp(x.available),cut=stamp(asOf),close=stamp(day+'T15:00:00+08:00');
  const precise=!!x.published&&/(?:Z|[+-]\d\d:\d\d)$/.test(x.published)&&Number.isFinite(p)&&(p+28800000)%86400000!==0;
  const valid=withZone(x.available)&&Number.isFinite(a)&&a<=cut&&Number.isFinite(p)&&p<=a&&p<=cut;
  const before=valid&&precise&&a<close&&p<close&&!!x.available&&x.available.length>10;
  const released=!Number.isFinite(p)?'披露日缺失':precise?shanghai(p):shanghai(p).slice(0,10)+'（具体发布时间未知）';
  return {valid,before,released,received:Number.isFinite(a)?shanghai(a):'未知',
    usage:!valid?'时点不可核，排除':before?'收盘前已采集，不能证明因果':a>=close?'收盘后采集，仅供后续跟踪':'发布时间不精确，仅供背景'};
}
const json=(row:SourceRow|undefined)=>{
  const raw=row?.details.split('\n').find(x=>x.startsWith('{'));
  return raw?JSON.parse(raw) as Record<string,number|null>:{};
};
export function unpack(record:RecordItem):Packet{
  const {findings,review,candidateReviews,firstPass,decision,publication,...packet}=record.research!;
  if(!packet.protocol)delete packet.limits;
  return packet;
}
function checkRows(rows:FrozenStock[],detail?:Opportunity){
  const actual=new Map(detail?.rows.map(x=>[x.symbol,x]));
  const seen=new Map<string,FrozenStock>();
  for(const x of rows){
    const prior=seen.get(x.symbol);
    const {source,...values}=x;
    if(prior)ensure(Object.entries(values).every(([k,v])=>prior[k as keyof FrozenStock]===v),x.name+' 在不同来源中的行情不一致');
    seen.set(x.symbol,x);
    if(!detail)continue;
    const d=actual.get(x.symbol);
    ensure(d&&d.industry===x.industry&&d.name===x.name&&closeEnough(d.pct,x.day)&&d.three===x.three&&d.five===x.five&&
      closeEnough(d.amount/1e8,x.amount,.000501)&&x.ratio===d.ratio&&(x.turnover===d.rate||x.turnover!=null&&d.rate!=null&&closeEnough(x.turnover,d.rate)),x.symbol+' 与同批日线不符');
  }
  return seen;
}
function feedback(p:Packet,stats:Record<string,number|null>,h?:SourceRow){
  const lists=h?.details.split('\n').filter((_,i)=>i%2===1).map(line=>line?line.split('，').map(row=>{
    const m=row.match(/^(.+) (\d{6}\.(?:SH|SZ|BJ)) ([+\-.\d]+) \/ ([+\-.\d]+|缺)$/);
    ensure(m,'强弱组逐股材料格式错误');
    return {symbol:m[2],name:m[1],prior:Number(m[3]),next:m[4]==='缺'?null:Number(m[4])};
  }):[]);
  if(!lists)return [];
  ensure(lists.length===3,'次日样本分组缺失');
  const specs=[['prevLimitUp','Count','PromotionRatePct'],['prevTop20','SampleCount','PositiveRatePct'],['prevBottom20','SampleCount','StabilizeRatePct']];
  return lists.map((list,i)=>{
    const [key,count,rate]=specs[i];
    ensure(new Set(list.map(x=>x.symbol)).size===list.length,'次日样本重复');
    const points=list.filter(x=>x.next!=null).map(x=>x.next!);
    if(p.feedbackRows){
      const frozen=p.feedbackRows[i];
      ensure(frozen?.length===list.length&&list.every((x,j)=>x.symbol===frozen[j].symbol&&x.next===frozen[j].next&&x.prior===frozen[j].prior&&x.name===frozen[j].name),'次日样本与冻结明细不符');
    }
    ensure(points.length===stats[key+count],'次日样本数不一致');
    if(points.length){
      const expected=stats[key+'NextDayAvgPct'];
      ensure(expected!=null&&closeEnough(points.reduce((a,b)=>a+b,0)/points.length,expected),'次日均值不一致');
      const hits=i===0?p.feedbackRows?.[0].filter(x=>x.next!=null&&x.repeat).length:points.filter(x=>i===1?x>0:x>=-1.5).length;
      const prop=stats[key+rate];
      const count=i===0&&p.feedbackRows?p.feedbackRows[0].filter(x=>x.next!=null&&x.repeat!=null).length:points.length;
      if(hits!=null)ensure(count?prop!=null&&closeEnough(100*hits/count,prop):prop==null,'次日分组比例不一致');
    }
    return points.sort((a,b)=>a-b);
  });
}

export function verifyPacket(p:Packet,day:string,focus:string|null,detail?:Opportunity){
  const {digest,...core}=p;
  ensure(hash(core)===digest,'冻结输入指纹不一致');
  const sources=new Map(p.sources.map(x=>[x.id,x]));
  ensure(sources.size===p.sources.length&&['M','G','L'].every(id=>sources.has(id)),'材料缺失或编号重复');
  if(p.protocol)ensure(day===p.tradeDate&&focus===p.focusIndustry,'报告日期或行业与冻结范围不一致');
  const dates=sources.get('M')!.details.split('\n').find(x=>/^\d{4}-\d\d-\d\d/.test(x))?.split(' · ')??[];
  ensure(day===dates.at(-1)&&dates.every((d,i)=>!i||d>dates[i-1])&&stamp(day+'T15:00:00+08:00')<=stamp(p.asOf),'收盘日期不一致');
  if(detail)ensure(detail.snapshotId===p.snapshotId&&dates.join()===detail.dates.join(),'行情明细批次不一致');
  const market=json(sources.get('M')),dual=json(sources.get('D'));
  const n=market.universeCount;
  ensure(n!=null&&n>0&&market.advancingCount!=null&&market.decliningCount!=null&&market.flatCount!=null&&market.advancingCount+market.decliningCount+market.flatCount===n,'市场宽度与总数不符');
  ensure(market.advanceRatioPct!=null&&closeEnough(market.advanceRatioPct,100*market.advancingCount/n),'市场上涨占比不一致');
  if(detail){
    const changes=detail.rows.map(x=>x.pct).sort((a,b)=>a-b);
    ensure(market.avgPctChg!=null&&market.medianPctChg!=null&&closeEnough(market.avgPctChg,changes.reduce((a,b)=>a+b,0)/n)&&
      closeEnough(market.medianPctChg,(changes[Math.floor((n-1)/2)]+changes[Math.floor(n/2)])/2),'市场均值或中位数不符');
    ensure(n===detail.rows.length&&market.advancingCount===detail.rows.filter(x=>x.pct>0).length&&market.decliningCount===detail.rows.filter(x=>x.pct<0).length,'市场涨跌家数与逐股数据冲突');
    if(market.totalTurnoverCny!=null)ensure(closeEnough(market.totalTurnoverCny,detail.rows.reduce((sum,x)=>sum+x.amount,0),.02),'市场成交与逐股明细不符');
  }
  const groups=feedback(p,dual,sources.get('H'));
  const industries=checkedSectors(p as Research);
  ensure(industries.length===p.industries.length&&industries.length>0,'行业等权和上涨家数不符');
  if(detail){
    const buckets=new Map<string,typeof detail.rows>();
    for(const row of detail.rows){
      const group=buckets.get(row.industry)??[];
      group.push(row);buckets.set(row.industry,group);
    }
    for(const x of industries){
      const group=buckets.get(x.name)??[];
      const text=sources.get(x.id)!.details;
      const [up,total]=text.match(/上涨 (\d+)\/(\d+)/)!.slice(1).map(Number);
      const amounts=group.reduce((sum,y)=>sum+y.amount,0);
      const match=(k:'pct'|'three'|'five',value:number|null)=>{
        const sample=group.flatMap(y=>y[k]??[]);
        return sample.length?value!=null&&closeEnough(sample.reduce((a,b)=>a+b,0)/sample.length,value):value==null;
      };
      const sorted=group.map(y=>y.pct).sort((a,b)=>a-b);
      const mid=(sorted[Math.floor((total-1)/2)]+sorted[Math.floor(total/2)])/2;
      ensure(total===group.length&&group.filter(y=>y.pct>0).length===up&&match('pct',x.day)&&match('three',x.three)&&match('five',x.five)&&
        closeEnough(mid,Number(text.match(/中位% (\S+)/)?.[1]))&&closeEnough(amounts/1e8,Number(text.match(/成交亿 ([\d.]+)/)?.[1]),.000501),
        x.name+' 等权、广度、中位数或成交额与成分不符');
    }
    if(p.feedbackRows)ensure(hash(p.feedbackRows)===hash(detail.groups),'次日组与收盘批次不符');
  }
  const stocks=sourceStocks(p.sources);
  const unique=checkRows(stocks,detail);
  if(p.limits){
    const l=p.limits;
    ensure(l.day===day&&l.up===market.limitUpCount&&l.down===market.limitDownCount&&l.broken===market.brokenLimitUpCount&&l.total===market.universeCount,'市场涨跌停价核对失败');
    ensure(new Set(l.rows.map(x=>x.symbol)).size===unique.size&&l.rows.length===unique.size,'逐股限价覆盖与行情不符');
    const bars=new Map(detail?.rows.map(x=>[x.symbol,x.days.at(-1)]));
    if(detail){
      const covered=detail.rows.filter(x=>x.days.at(-1)?.limits);
      const valid=covered.filter(x=>!x.ipo).map(x=>x.days.at(-1)!);
      ensure(covered.length===l.covered&&l.up===valid.filter(x=>x.close===x.limits!.upper).length&&
        l.down===valid.filter(x=>x.close===x.limits!.lower).length&&l.broken===valid.filter(x=>x.high===x.limits!.upper&&x.close!==x.high).length,'全市场限价与日线不符');
    }
    for(const x of l.rows){
      const bar=bars.get(x.symbol);
      if(detail)ensure(bar&&bar.close===x.close&&(bar.limits?.upper??null)===x.upper,'限价与日线不一致 '+x.symbol);
      const row=unique.get(x.symbol);
      ensure(row&&x.name===row.name&&(x.streak==null||row.streak===x.streak&&(x.streak>0)===(x.close===x.upper)),'证券涨停价与梯队不一致 '+x.symbol);
    }
  }
  const sector=industries.find(x=>x.name===focus)??(!focus?industries.find(x=>stocks.some(y=>y.source===x.id)):undefined);
  ensure(sector,'缺少研究行业');
  for(const id of ['G','L']){
    const side=stocks.filter(x=>x.source===id);
    const sign=id==='G'?1:-1;
    ensure(new Set(side.map(x=>x.symbol)).size===side.length&&side.every((x,i)=>x.day*sign>=0&&(!i||x.day*sign<=side[i-1].day*sign)),'双榜方向或顺序错误');
    if(detail){
      const top=detail.rows.filter(x=>sign*x.pct>0).sort((a,b)=>sign*(b.pct-a.pct)||b.amount-a.amount||a.symbol.localeCompare(b.symbol)).slice(0,12);
      ensure(top.length===side.length&&top.every((x,i)=>x.symbol===side[i].symbol),'双榜与逐股重排结果不符');
    }
  }
  const paths=verifiedPaths(p);
  if(p.paths||p.candidates?.length||sources.has('K')){
    ensure(paths&&paths.industry===sector.name&&dates.join()===paths.dates.join()&&paths.averages.at(-1)===sector.day,'行业量价图与研究输入不符');
    if(detail)ensure(hash(detail.history[paths.industry])===hash(paths.averages),'行业逐日等权路径不一致');
    const members=detail?.rows.filter(x=>x.industry===sector.name).sort((a,b)=>b.amount-a.amount||a.symbol.localeCompare(b.symbol));
    ensure(new Set(paths.stocks.map(x=>x.symbol)).size===paths.stocks.length,'逐日量价出现重复证券');
    for(const [i,x] of paths.stocks.entries()){
      const row=unique.get(x.symbol);
      const end=x.pct.at(-1),money=x.amount.at(-1);
      ensure(end!=null&&money!=null&&(!i||x.cashRank>paths.stocks[i-1].cashRank)&&
        (!row||row.name===x.name&&row.industry===paths.industry&&closeEnough(end,row.day)&&money===row.amount),'个股路径或排名冲突 '+x.symbol);
      if(members){
        const y=members[x.cashRank-1];
        ensure(y?.symbol===x.symbol&&y.name===x.name&&y.days.every((v,j)=>v?x.pct[j]===v.pct&&x.amount[j]!=null&&closeEnough(x.amount[j]!,v.amount/1e8,.000501):x.pct[j]==null&&x.amount[j]==null),'逐日行情与同行成交排名不符 '+x.symbol);
      }
    }
    const amount=Number(sources.get(sector.id)!.details.match(/成交亿 ([\d.]+)/)?.[1]);
    for(const x of p.candidates??[]){
      const row=stocks.find(y=>y.source===sector.id&&y.symbol===x.symbol);
      ensure(row&&x.name===row.name&&x.day===row.day&&x.amount===row.amount&&x.three===row.three&&x.five===row.five&&row.streak!=null&&
        closeEnough(x.spread,x.day-sector.day)&&paths.stocks.some(y=>y.symbol===x.symbol),'候选缺少同股、同行业和同日行情 '+x.symbol);
      if(p.protocol){
        const a=p.anchors?.[x.symbol];
        const bar=members?.find(y=>y.symbol===x.symbol)?.days.at(-1);
        ensure(a&&a.peak>=a.close&&a.close>=a.low&&a.low>0&&a.previous>0&&closeEnough(100*(a.close/a.previous-1),x.day)&&
          (!members||bar&&bar.close===a.close&&bar.high===a.peak&&bar.low===a.low&&bar.pre===a.previous),'突破条件与原日线不符 '+x.symbol);
      }
      if(amount>0)ensure(Math.abs(x.share*amount/100-x.amount)<=.001+amount*.000051,'成交占比不一致 '+x.symbol);
    }
  }
  if(p.study){
    ensure(p.study.closeDate===day&&p.study.snapshotId===p.snapshotId,'行业组合批次不一致');
    for(const a of p.study.accounts){
      const row=sources.get(a.id);
      ensure(row?.label===a.name+' · '+a.report&&row.details.startsWith(a.symbol+' '+a.name+' '+a.industry+' ')&&
        row.available===a.available&&row.published===a.disclosed&&stamp(a.available)<=stamp(p.asOf)&&
        stamp(a.report)<=stamp(a.disclosed)&&stamp(a.disclosed)<=stamp(a.available)&&(!a.revised||stamp(a.revised)<=stamp(a.available)),
        a.name+' 财报日期或归属与材料不符');
      for(const m of a.metrics){
        const expected=m.prior!=null&&m.prior>0&&m.current!=null?100*(m.current/m.prior-1):null;
        const line=m.name+' 本期元 '+(m.current??'缺')+' 同期元 '+(m.prior??'缺')+' 同比% '+(m.yoy?.toFixed(2)??'不可比');
        ensure((expected==null?m.yoy==null:m.yoy!=null&&closeEnough(m.yoy,expected))&&row.details.split('\n').includes(line),a.name+' '+m.name+' 同比或金额不符');
      }
    }
    for(const e of p.study.events){
      const row=sources.get(e.id);
      ensure(row&&row.available===e.available&&row.published===e.published&&row.url===e.url&&row.source===e.source&&
        row.label===e.kind+' · '+(e.symbol??e.source)&&row.details===[e.title,e.basis,e.flag,e.excerpt??'仅标题'].join(' · '),'事件标题、正文、时点或出处不一致 '+e.id);
    }
    for(const b of p.study.baskets){
      const row=sources.get(b.id);
      ensure(row?.label===b.name&&b.days.map(x=>x.date).join()===dates.join()&&b.days.every(d=>
        row.details.split('\n').includes([d.date,d.average,d.rank,d.advance+'/'+d.count,d.amount,d.lead,d.cash].join(' / '))),'组合图与材料冲突 '+b.name);
    }
  }
  const timed=p.sources.filter(x=>/^[ANPXRB]\d/.test(x.id)).map(row=>({row,...sourceWindow(row,day,p.asOf)}));
  return {sources,market,dual,groups,stocks,unique,sector,industries,paths,timed,day};
}
export type Verified=ReturnType<typeof verifyPacket>;

