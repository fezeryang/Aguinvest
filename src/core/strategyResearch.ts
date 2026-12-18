import {checkClaims} from './reportFacts.ts';
import type { SectorStructureItem, SectorConstituentMove } from '../domain/types';

export const strategyModel = 'deepseek-v4-pro';
export const topics = ['市场与双环','行业主线','龙头与梯队','领涨榜','领跌榜'] as const;
export type Topic = typeof topics[number] | '题材与催化';
export interface Finding {
  topic: Topic;
  judgment: string;
  evidence: string[];
  counter: string;
  confirm: string;
  invalidate: string;
  gap: string;
}
export interface SourceRow {
  id: string;
  label: string;
  source: string;
  details: string;
  url?: string;
  published?: string;
  available?: string;
  hash?: string;
}
export type CandidateReview={symbol:string;day:number;amount:number;caseFor:string;against:string;confirm:string;invalidate:string};
export type ResearchPlan={subject:string;primary:string;rival:string;mechanism:string;alternative:string};
export interface StrategyResearch {
  protocol?:'bounded-v1';
  decision?:{plans:ResearchPlan[];draft:ResearchPlan[];corrections:string[];seal:string};
  publication?:{mode:'model'|'recomputed';changes:string[];issuedFor:string;checkedRows:number;excluded:number};
  priorExcluded?:string[];
  feedbackRows?:{symbol:string;name:string;prior:number;next:number|null;repeat:boolean|null}[][];
  focusIndustry?:string|null;
  tradeDate?:string;
  limits?:{day:string;covered:number;total:number;up:number;down:number;broken:number;rows:{symbol:string;name:string;upper:number|null;close:number;streak:number|null}[]};
  anchors?:Record<string,{close:number;previous:number;peak:number;low:number}>;
  paths?:{dates:string[];industry:string;averages:(number|null)[];stocks:{symbol:string;name:string;pct:(number|null)[];amount:(number|null)[];cashRank:number}[]};
  firstPass?:Pick<Finding,'topic'|'judgment'>[];
  candidates?:{symbol:string;name:string;day:number;amount:number;three:number|null;five:number|null;share:number;spread:number}[];
  candidateReviews?:CandidateReview[];
  version: 2;
  study?: import('./strategyThemes').ThemeStudy;
  theme?:string;
  coverage?:{financial:number;monitored:number;events:number;notices:number;pdf:number};
  marketAsOf?:string;
  review: string;
  snapshotId: string;
  status: string;
  asOf: string;
  digest: string;
  findings: Finding[];
  sources: SourceRow[];
  gaps: string[];
  // Frozen chart coordinates, never rederived from the current market.
  industries: {id:string; name:string; day:number; three:number|null; five:number|null; breadth:number}[];
  movers: {name:string; symbol:string; day:number; amount:number}[];
}

// Equal eligibility in each window. The union is a sampling rule, not a leadership score.
export function comparisonSet(sectors: SectorStructureItem[], count=5) {
  const selected=new Set<SectorStructureItem>();
  for(const field of ['avgPctChg','threeDayAvgPctChg','fiveDayAvgPctChg','totalTurnoverCny'] as const) {
    sectors.filter(s=>s[field]!=null).sort((a,b)=>b[field]!-a[field]!).slice(0,count).forEach(s=>selected.add(s));
  }
  return [...selected];
}
export function frontRow(s:SectorStructureItem) {
  const rows=s.topGainers.filter(x=>x.pctChg>0);
  const largest=(field:'turnoverCny'|'threeDayPctChg'|'consecutiveLimitUps')=>
    rows.filter(x=>x[field]!=null).sort((a,b)=>b[field]!-a[field]!)[0];
  return [...new Set([rows[0],largest('turnoverCny'),largest('threeDayPctChg'),largest('consecutiveLimitUps'),rows[1]])]
    .filter((x):x is SectorConstituentMove=>!!x);
}

// Keep the model response intact. These checks travel with the exported report.
export function auditFinding(f:Finding,packet:StrategyResearch){
  const text=[f.judgment,f.counter,f.confirm,f.invalidate,f.gap].join('\n');
  if(packet.publication)return {topic:f.topic,notes:[] as string[],extra:[] as string[]};
  const notes=checkClaims(packet,f);
  const ids=materialMentions(text);
  const extra=ids.filter(id=>!f.evidence.includes(id)&&packet.sources.some(x=>x.id===id));
  if(extra.length)notes.push('正文另提及 '+extra.map(id=>packet.sources.find(x=>x.id===id)?.label).join('、')+'，请核对原文。');
  const unknown=ids.filter(id=>!packet.sources.some(x=>x.id===id));
  if(unknown.length)notes.push('输入中找不到 '+unknown.join('、')+'，相关表述无法核实。');
  if(f.topic==='市场与双环'&&f.evidence.includes('D')&&!/(?:前日|昨日|前一日)?跌幅前|抄底|弱势组|跌幅居前/.test(text)){
    const raw=packet.sources.find(x=>x.id==='D')?.details.split('\n')[0];
    try{
      const d=JSON.parse(raw??'{}');
      if(d.prevBottom20SampleCount&&d.prevBottom20NextDayAvgPct!=null&&d.prevBottom20StabilizeRatePct!=null)
        notes.push('模型未充分比较前日跌幅组。'+d.prevBottom20SampleCount+' 只次日均值 '+d.prevBottom20NextDayAvgPct+'%，止跌比例 '+d.prevBottom20StabilizeRatePct+'%（涨跌 ≥ −1.5%）。');
    }catch{/* Earlier archives may not contain structured feedback. */}
  }
  if(f.topic==='市场与双环'&&/(?:5|五)\s*(?:个)?(?:有效)?日均量/.test(text))
    notes.push('下文均量口径有误。相对成交额的分母为五日窗口内本日之前的有效日平均成交额，最多四天。');
  if(/无(?:匹配|公司|相关)*公告|与行情无关/.test(text))
    notes.push('公告只覆盖入选样本。未匹配无法证明没有公告，标题不足以判断与行情无关。');
  const midnight=packet.study?.events.filter(x=>x.symbol&&f.evidence.includes(x.id)&&/T16:00:00(?:\.000)?Z$/.test(x.published));
  if(midnight?.length)notes.push('按上海时间，'+midnight.map(x=>x.title+' 记录于 '+new Date(Date.parse(x.published)+28800000).toISOString().slice(0,10)+' 零点').join('，')+'。无法据此确定前晚发布的具体时刻。');
  return {topic:f.topic,notes,extra};
}

// Company names such as ST南都 or *ST晶华, T+1 and common model names
// are not evidence IDs. Standalone identifiers use an exact token boundary.
export function materialMentions(text:string){
  return [...new Set(text.match(/(?<![A-Za-z0-9])[TSFANPBXR]\d+(?![A-Za-z0-9])/g)??[])];
}
