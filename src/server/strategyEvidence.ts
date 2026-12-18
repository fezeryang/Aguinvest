import {limitExclusions} from '../core/opportunity.ts';
import {checkClaims} from '../core/reportFacts.ts';
import {themeStudy} from './strategyThemes.ts';
import {freezeStudy} from './themeEvidence.ts';
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { InvestmentStore } from './storage.ts';
import type { SectorConstituentMove, MarketSectorStructureSnapshot } from '../domain/types.ts';
import { materialMentions, comparisonSet, frontRow, topics, type Finding, type SourceRow, type StrategyResearch } from '../core/strategyResearch.ts';
import { publicLink } from './intelligenceGatewaySources.ts';
import { labels, type Evidence } from './radarSources.ts';
import { detectPromptInjection } from '../core/harnessGuard.ts';

const amount=(n:number)=>+(n/1e8).toFixed(3);
const move=(x:SectorConstituentMove)=>[x.name,x.symbol,x.industry,x.pctChg,x.threeDayPctChg,x.fiveDayPctChg,
  amount(x.turnoverCny),x.volExpansionRatio,x.turnoverRatePct,x.consecutiveLimitUps,x.consecutiveLimitDowns,x.isOneWordLimitUp,x.isBrokenLimitUp].map(v=>v??'—').join(' / ');
const columns='名称 / 代码 / 行业 / 日% / 3日% / 5日% / 成交亿 / 相对前几日均量 / 换手% / 连涨停 / 连跌停 / 一字涨停 / 曾触涨停未封';
const safe=(s:string)=>!detectPromptInjection(s).detected;

export function radarAt(db:DatabaseSync, asOf:string, terms:string[]) {
  const cutoff=Date.parse(asOf);
  const rows=db.prepare(`SELECT evidence FROM radar_items i WHERE julianday(available)<=julianday(?)
    AND version=(SELECT max(version) FROM radar_items WHERE source=i.source AND url=i.url AND julianday(available)<=julianday(?))
    ORDER BY julianday(available) DESC LIMIT 1200`).all(asOf,asOf);
  const result:SourceRow[]=[];
  const seen=new Set<string>();
  for (const row of rows) {
    const e:Evidence=JSON.parse(String(row.evidence));
    const published=Date.parse(e.published??''), known=Date.parse(e.available);
    const url=publicLink(e.url);
    const details=(e.title+' '+(e.excerpt??'').slice(0,320)).trim();
    if(e.blocked||!url||!Object.hasOwn(labels,e.source)||seen.has(e.title)||!safe(details)||
       !(published<=known && known<=cutoff && cutoff-published<=7*86400000)) continue;
    const hit=terms.find(t=>t.length>1 && details.includes(t));
    const official=['gov','ndrc','pbc','nbs'].includes(e.source);
    if(!hit&&!official)continue;
    seen.add(e.title);
    result.push({id:'',source:labels[e.source],label:hit?'关键词 · '+hit:'宏观背景',details,url,
      published:e.published!,available:e.available,hash:e.hash});
  }
  return [...result.filter(x=>x.label!=='宏观背景').slice(0,10),...result.filter(x=>x.label==='宏观背景').slice(0,3)]
    .map((s,i)=>({...s,id:'N'+(i+1)}));
}

export function strategyEvidence(store:InvestmentStore, snap:MarketSectorStructureSnapshot & {dataStatus:string}, focus:string|null, db?:DatabaseSync, live=false, theme?:string) {
  const asOf=live?new Date().toISOString():snap.syncedAt, cutoff=Date.parse(snap.syncedAt);
  if(!Number.isFinite(cutoff)||cutoff>Date.now()) throw Error('收盘快照缺少可靠的同步时间，请重新同步。');
  const sectors=snap.allSectors;
  const selected=sectors.find(s=>s.industry===focus);
  if(focus&&!selected)throw Error('当前截面没有此行业，请重新选择。');
  const sample=new Set([...comparisonSet(sectors),...sectors.slice(-5)]);
  if(selected)sample.add(selected);
  const sources:SourceRow[]=[], gaps:string[]=[];
  const add=(id:string,label:string,details:string,source='Tushare · daily / stock_basic')=>
    sources.push({id,label,details,source});
  add('M','全市场宽度与覆盖',snap.coverageNote+'\n'+snap.recentTradeDates.join(' · ')+'\n'+JSON.stringify(snap.marketBreadth));
  const indices=snap.indices.filter(x=>x.changePct!=null&&x.tradeDate===snap.tradeDate);
  if(indices.length)add('I','宽基指数 · 日 / 5日 / 20日（%）',indices.map(i=>[i.name,i.changePct,i.fiveDayPctChg??'—',i.twentyDayPctChg??'—'].join(' / ')).join('\n'),'Tushare · index_daily');
  const d=snap.dualFeedback;
  if(d){
    const {chasingLoopState,dipBuyingLoopState,strongStockCatchDownRisk,oversoldConditionDetails,oversoldFourConditionsMetCount,...stats}=d;
    add('D','前一交易日样本在本日的表现',JSON.stringify(stats)+'\nmarketVolumeRatioVs5d 为当日成交额/窗口内此前有效日均成交额，禁止表述为5日均量。止跌口径 ≥ −1.5%，涨跌停按规则估算，样本可能重叠。');
  }
  const up=snap.marketTopGainers,down=snap.marketTopLosers;
  add('G','全市场领涨榜 · '+up.length,columns+'\n'+(up.map(move).join('\n')||'无样本'));
  add('L','全市场领跌榜 · '+down.length,columns+'\n'+(down.map(move).join('\n')||'无样本'));
  const stocks=[...up,...down];
  const namedST=stocks.filter(x=>/^(?:S)?\*?ST/i.test(x.name));
  if(namedST.length)gaps.push('榜单内有 '+namedST.length+' 只名称含 ST 前缀，状态字段可能不一致，不能据此确定涨跌停制度或风险成因。');
  const industries=sectors.map((s,i)=>{
    const id='S'+(i+1);
    const rows=sample.has(s)?(s===selected?[...s.topGainers,...s.topLosers]:[...frontRow(s),...s.topLosers.slice(0,2)]):[];
    stocks.push(...rows);
    add(id,s.industry,
      `等权日/3日/5日% ${s.avgPctChg} / ${s.threeDayAvgPctChg??'—'} / ${s.fiveDayAvgPctChg??'—'} · 中位% ${s.medianPctChg} · 上涨 ${s.advancingCount}/${s.stockCount} · 涨停/跌停/日线触及涨停未封 ${s.limitUpCount}/${s.limitDownCount}/${s.brokenLimitUpCount} · 成交亿 ${amount(s.totalTurnoverCny)} · 额变化% ${s.turnoverDeltaPct??'—'}`+
      (rows.length?'\n'+columns+'\n'+rows.map(move).join('\n'):''));
    return {id,name:s.industry,day:s.avgPctChg,three:s.threeDayAvgPctChg,five:s.fiveDayAvgPctChg,breadth:s.advancingPct};
  });
  const detail=store.opportunity(snap.snapshotId);
  const candidates=selected&&detail?frontRow(selected).map(x=>({
    symbol:x.symbol,name:x.name,day:x.pctChg,amount:amount(x.turnoverCny),three:x.threeDayPctChg,five:x.fiveDayPctChg,
    share:+(100*x.turnoverCny/(selected.totalTurnoverCny||1)).toFixed(2),spread:+(x.pctChg-selected.avgPctChg).toFixed(2)
  })):[];
  let paths:StrategyResearch['paths'];
  if(detail){
    if(d)add('H','前日强弱组逐股表现',detail.groups.map((list,i)=>['估算涨停','涨幅前20','跌幅前20'][i]+'（前日% / 本日%）\n'+list.map(x=>x.name+' '+x.symbol+' '+x.prior+' / '+(x.next??'缺')).join('，')).join('\n'));
    if(selected&&candidates.length){
      const peers=detail.rows.filter(x=>x.industry===selected.industry).sort((a,b)=>b.amount-a.amount||a.symbol.localeCompare(b.symbol));
      const symbols=new Set([...frontRow(selected),...selected.topLosers.slice(0,2),...peers.slice(0,3)].map(x=>x.symbol));
      paths={dates:detail.dates,industry:selected.industry,averages:detail.history[selected.industry],
        stocks:peers.flatMap((x,i)=>symbols.has(x.symbol)?[{
          symbol:x.symbol,name:x.name,pct:x.days.map(v=>v?.pct??null),amount:x.days.map(v=>v?amount(v.amount):null),cashRank:i+1
        }]:[])};
      add('K',selected.industry+'逐日量价与同行对照',detail.dates.join(' → ')+'\n行业等权% '+paths.averages.map(x=>x??'缺').join(' → ')+
        '\n按末日全行业成交额排名（仅列出前三、龙头候选和两只下跌对照）\n'+paths.stocks.map(x=>
          x.name+' '+x.symbol+' 第'+x.cashRank+'名 '+x.pct.map((p,i)=>p==null?'缺':p+'% / '+x.amount[i]+'亿').join(' → ')).join('\n'));
    }
  }
  const symbols=new Set([...candidates.map(x=>x.symbol),...stocks.map(x=>x.symbol)]);
  if(live&&!db)throw Error('情报库不可用，未启动六项研究。');
  const frozen=live&&db?freezeStudy(themeStudy(store,db,snap,asOf,focus),focus,theme,[...(selected?frontRow(selected):[]),up[0],down[0],up[1],down[1]].filter(Boolean).map(x=>x.symbol)):null;
  if(frozen){
    sources.push(...frozen.sources);
    gaps.push(...frozen.study.issues,
      '行情时间 '+snap.syncedAt+'。研究材料截至 '+asOf+'，晚于收盘的材料只供后续核查。',
      '财报覆盖 '+frozen.coverage.financial+'/'+frozen.coverage.monitored+'，实际选入 '+frozen.study.accounts.length+' 份。负基期或缺失不算同比。题材用当前行业近似，不能等同于公司业务。');
  }else{
  const terms=[...sample].map(x=>x.industry).concat(stocks.map(x=>x.name));
  const events=store.listIntelligenceEvents({limit:100,asOf:cutoff}).filter(e=>symbols.has(e.symbol)&&
    Date.parse(e.availableTime??'')<=cutoff&&cutoff-Date.parse(e.disclosedTime)<=30*86400000&&safe(e.title)).slice(0,8);
  for(const [i,e] of events.entries())sources.push({id:'A'+(i+1),source:'已归档公告标题',label:e.symbol,details:e.title+' · '+e.announcementId,
    available:e.availableTime,published:e.disclosedTime});
  if(!events.length)gaps.push('近期归档公告未匹配样本');
  const financial=[...symbols].flatMap(symbol=>store.getFinancialStatementsAsKnown(symbol,asOf).slice(0,1)).slice(0,10);
  financial.forEach((f,i)=>add('F'+(i+1),f.symbol+' · '+f.reportDate,
    `披露 ${f.disclosedDate} · 修订 ${f.revisedDate??'—'} · 营业总收入(元) ${f.totalOperateIncomeCny??'—'} · 归母净利(元) ${f.parentNetProfitCny??'—'}`,f.source));
  if(financial.length<symbols.size)gaps.push(`财报样本 ${financial.length}/${symbols.size}，不推断未覆盖公司的基本面`);
  const news=db?radarAt(db,asOf,terms):[];
  sources.push(...news);
  if(!news.some(n=>n.label!=='宏观背景'))gaps.push('无匹配的行业或个股新闻');
  }
  gaps.push('仅收盘截面。无盘中先后顺序、逐笔资金和完整题材映射。行业样本优先按连板数选取，公告和媒体摘要不能证明因果。');
  const anchors=Object.fromEntries(candidates.map(c=>{
    const series=detail!.rows.find(x=>x.symbol===c.symbol)!.days;
    const last=series.at(-1)!;
    return [c.symbol,{close:last.close,previous:last.pre,peak:last.high,low:last.low}];
  }));
  const limits=detail&&snap.priceLimits?{
    day:snap.tradeDate,covered:snap.priceLimits.covered,total:snap.priceLimits.total,up:snap.marketBreadth.limitUpCount,
    down:snap.marketBreadth.limitDownCount,broken:snap.marketBreadth.brokenLimitUpCount,
    rows:detail.rows.filter(x=>symbols.has(x.symbol)).map(x=>{
      const last=x.days.at(-1)!;
      let streak:number|null=0;
      for(const bar of [...x.days].reverse()){
        if(!bar)break;
        if(!bar.limits){streak=null;break}
        if(bar.close!==bar.limits.upper)break;
        streak++;
      }
      return {symbol:x.symbol,name:x.name,upper:last.limits?.upper??null,close:last.close,streak};
    })}:undefined;
  if(limits){
    if(limits.covered!==limits.total)gaps.push('当日 '+(limits.total-limits.covered)+' 只股票没有可用限价。保留涨跌幅和成交排名，不计入涨跌停或触板统计。');
    for(const row of stocks){
      const check=limits.rows.find(x=>x.symbol===row.symbol);
      if(!check||check.streak!=null&&check.streak!==row.consecutiveLimitUps)
        throw Error('涨停梯队与逐日限价不一致，停止研究。');
    }
    for(const row of sources.filter(x=>x.id==='D'||x.id==='H'))row.details=row.details.replace('按规则估算','按当日限价').replace('估算涨停','按日限价涨停');
  }
  const packet={version:2 as const,limits,protocol:'bounded-v1' as const,tradeDate:snap.tradeDate,focusIndustry:focus,
    anchors,priorExcluded:detail?limitExclusions(detail):undefined,feedbackRows:detail?.groups,candidates,paths,...(frozen?{study:frozen.study,theme:frozen.theme,coverage:frozen.coverage,marketAsOf:snap.syncedAt}:{}),snapshotId:snap.snapshotId,asOf,status:snap.dataStatus,sources,gaps,industries,
    movers:[...up,...down].map(x=>({name:x.name,symbol:x.symbol,day:x.pctChg,amount:amount(x.turnoverCny)}))};
  return {...packet,digest:createHash('sha256').update(JSON.stringify(packet)).digest('hex')};
}

export function validateFindings(raw:unknown, packet:Pick<StrategyResearch,'sources'|'study'|'theme'|'paths'>,focus:string|null):Finding[]{
  const ids=new Map(packet.sources.map(s=>[s.id,s]));
  const requested=packet.study?[...topics,'题材与催化' as const]:topics;
  if(!Array.isArray(raw)||raw.length!==requested.length) throw Error('报告缺少完整的分项研究，已拒绝归档。');
  const errors:string[]=[];
  const findings:Finding[]=[];
  for(const topic of requested){
    try{
    const entry=raw.find(x=>x?.topic===topic);
    const text=(k:string)=>{
      const v=entry?.[k];
      if(typeof v!=='string'||!v.trim()||(k==='judgment'&&v.trim().length<48))throw Error(topic+'缺少充分论证或验证条件，已拒绝归档。');
      return v.trim();
    };
    const refs:unknown[]=Array.isArray(entry?.evidence)?[...new Set(entry.evidence)]:[];
    const evidence=refs.filter((r):r is string=>typeof r==='string'&&ids.has(r));
    const required=topic===topics[0]?['M',...(ids.has('D')?['D']:[])]:topic===topics[3]?['G']:topic===topics[4]?['L']:[];
    if(topic==='题材与催化'){
      if(packet.theme)required.push(packet.theme);
      for(const cat of ['T','F','A','P','N']){
        if(packet.sources.some(s=>s.id.startsWith(cat))&&!evidence.some(id=>id.startsWith(cat)))
          throw Error('题材与催化缺少 '+cat+' 类证据，未生成报告。');
      }
    }
    if(topic==='龙头与梯队'&&ids.has('K'))required.push('K');
    if(topic==='市场与双环'&&ids.has('H'))required.push('H');
    const sectorRef=evidence.some(id=>id.startsWith('S')&&(!focus||ids.get(id)?.label===focus));
    if(evidence.length<2||evidence.length!==refs.length||required.some(id=>!evidence.includes(id))||
      ((topic==='行业主线'||topic==='龙头与梯队')&&!sectorRef))throw Error(topic+'引用与本次证据不匹配，已拒绝归档。');
    const finding={topic,judgment:text('judgment'),evidence,counter:text('counter'),confirm:text('confirm'),invalidate:text('invalidate'),gap:text('gap')};
    const body=JSON.stringify(finding);
    const codes=body.match(/\d{6}\.(?:SZ|SH|BJ)/ig)??[];
    const cited=evidence.map(id=>ids.get(id)!.label+' '+ids.get(id)!.details).join('\n');
    if(codes.some(code=>!cited.includes(code.toUpperCase())))throw Error(topic+'包含引用材料以外的证券代码，未生成诊断。');
    const mentioned=materialMentions([finding.judgment,finding.confirm,finding.counter,finding.invalidate,finding.gap].join(' '));
    const omitted=mentioned.filter(id=>!evidence.includes(id));
    if(omitted.length)throw Error(topic+'正文提到未绑定的材料 '+omitted.map(id=>id+'（'+(ids.get(id)?.label??'本批不存在')+'）').join('、')+'，拒绝归档。');
    const issues=checkClaims(packet,finding);
    if(issues.length)throw Error(topic+' '+issues.join(' ')+'未归档。');
    findings.push(finding);
    }catch(e){errors.push(e instanceof Error?e.message:topic+'格式错误')}
  }
  if(errors.length)throw Error(errors.join(' '));
  return findings;
}
