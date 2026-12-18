import type {CrossReport,CrossScan,Topic} from '../core/crossThemes.ts';
import type {ResearchPlan} from '../core/strategyResearch.ts';
import {ensure,hash,sourceWindow} from './strategyVerification.ts';
import {parsePlans,type Unit} from './strategyPublication.ts';

type Choice={focus:string|null;picks:{id:string;symbol:string|null}[];plans:ResearchPlan[]};
type Sources=CrossReport['sources'];
const name=(s:CrossScan,code:string)=>s.hot.find(x=>x.symbol===code)?.name;
const share=(d:Topic['days'][number])=>(100*d.up/d.count).toFixed(2)+'%';
const metric=(v:number|null,unit:string)=>v==null?'不可用':v+' '+unit;

// The five days printed by the report must be the same observations that drive the chart.
export function crossInputs(scan:CrossScan,sources:Sources){
  const byId=new Map(sources.map(x=>[x.id,x]));
  ensure(byId.size===sources.length&&byId.has('M'),'跨行业输入重复或缺失');
  const m=JSON.parse(byId.get('M')!.text);
  ensure(m.收盘===scan.date&&m.采集截止===scan.at&&hash(m.资金截面)===hash(scan.funds),'跨行业时点或资金数据不匹配');
  const units:Unit[]=scan.topics.map(t=>{
    const src=JSON.parse(byId.get(t.id)?.text??'{}');
    const full=(k:string)=>name(scan,k)+' '+k;
    ensure(src.概念===t.name&&src.来源===t.origin&&src.行业数===t.industries&&
      t.days.length===5&&t.days.at(-1)?.date===scan.date&&new Set(t.members).size===t.members.length&&
      src.轨迹?.length===t.days.length&&t.days.every((d,i)=>d.count>0&&d.count<=t.members.length&&d.up>=0&&d.up<=d.count&&
        d.amount>0&&Number.isFinite(d.avg)&&(!i||d.date>t.days[i-1].date)&&[d.price,d.cash].every(k=>t.members.includes(k)&&!!name(scan,k))&&
        src.轨迹[i]===[d.date,d.up+'/'+d.count,d.avg,d.amount,full(d.price),full(d.cash)].join('|')),t.name+' 轨迹与归档不符');
    const last=t.days.at(-1)!,prev=t.days.at(-2)!;
    const carry=t.days.filter(d=>d.cash===last.cash).length;
    const events=t.events.filter(e=>byId.get(e.id)?.text.includes(e.title)&&e.id.startsWith(t.id+'E')).map(e=>({
      id:e.id,...sourceWindow({id:e.id,label:e.kind,details:e.title,source:e.source,published:e.published,available:e.available},scan.date,scan.at)
    })).filter(e=>e.valid);
    const lead=t.days.map(x=>name(scan,x.price)).join(' → ');
    const change=(last.amount/prev.amount-1)*100;
    const alternative=scan.topics.filter(x=>x!==t).map(x=>({id:x.id,common:x.members.filter(k=>t.members.includes(k)).length})).sort((a,b)=>b.common-a.common)[0];
    const compare=alternative?.common?'与 '+alternative.id+' 重合 '+alternative.common+' 只，两组不能当作独立验证。':'当前对照中未见成分重合。';
    return {subject:t.id,refs:[t.id,...(alternative?.common?[alternative.id]:[]),...events.map(x=>x.id)],
      facts:['五日涨幅首位依次为'+lead+'。末日成交首位为'+name(scan,last.cash)+'，五日中有 '+carry+' 日居首。',
        '上涨占比从 '+share(prev)+' 变为 '+share(last)+'，等权涨跌从 '+prev.avg+'% 变为 '+last.avg+'%。成交额 '+last.amount+' 亿元，较前日 '+change.toFixed(2)+'%。'],
      contrast:compare+'以本批成分回看，成分和有效家数变化可能影响比较。',
      gap:events.length?'同组材料 '+events.length+' 条，收盘前有精确时点且已采集 '+events.filter(x=>x.before).length+' 条。'+
        events.slice(0,2).map(x=>x.id+'（'+x.usage+'）').join('、')+'。词面匹配不能证明涨跌原因。':'本组没有时点与来源可核对的事件，无法验证催化。',
      tests:[
        {label:'广度延续',confirm:'后续同成分样本上涨过半且等权收涨。',invalidate:'后续同成分样本上涨不足半数且等权收跌。'},
        {label:'成交延续',confirm:'后续可比成交额高于本日 '+last.amount+' 亿元且等权收涨。',invalidate:'后续可比成交额低于本日 '+last.amount+' 亿元且等权收跌。'},
        {label:'成交首位',confirm:'后续成交首位仍为'+name(scan,last.cash)+'，且样本过半收涨。',invalidate:'成交首位更换且样本过半收跌。'}
      ]};
  });
  ensure(units.length&&new Set(units.map(u=>u.subject)).size===units.length,'概念范围为空或重复');
  return units;
}

export function crossDecision(raw:unknown,scan:CrossScan,sources:Sources,units:Unit[],required:string|null):Choice{
  const c=raw as Choice;
  ensure(c&&Object.keys(c).sort().join()==='focus,picks,plans'&&Array.isArray(c.picks)&&c.picks.length===Math.min(3,units.length)&&
    new Set(c.picks.map(x=>x?.id)).size===c.picks.length,'概念选择重复或数量有误');
  const selected=c.picks.map(x=>{
    const t=scan.topics.find(t=>t.id===x?.id);
    const options:string[]=JSON.parse(sources.find(y=>y.id===x?.id)?.text??'{}').可选龙头??[];
    ensure(t&&Object.keys(x).sort().join()==='id,symbol'&&(x.symbol===null||t.members.includes(x.symbol)&&
      options.some(line=>line.split('|')[0].endsWith(' '+x.symbol))),'龙头不在本组可选范围');
    return units.find(u=>u.subject===x.id)!;
  });
  for(const id of [required,c.focus])ensure(id===null||selected.some(x=>x.subject===id),'观察范围不符');
  const plans=parsePlans({plans:c.plans},selected,{stocks:scan.hot,industries:scan.topics});
  return {focus:c.focus,picks:c.picks,plans};
}

export function publishCross(raw:CrossReport,scan:CrossScan):CrossReport{
  ensure(raw.scanId===scan.id&&hash(raw.sources)===raw.hash,'跨行业研究批次或指纹不一致');
  const units=crossInputs(scan,raw.sources);
  const choice=raw.decision;
  if(choice){
    ensure(hash({input:raw.hash,choice:choice.value})===choice.seal,'跨行业判断指纹不一致');
    crossDecision(choice.value,scan,raw.sources,units,null);
  }
  const picks=choice?.value.picks??raw.findings;
  const findings=picks.map(x=>{
    const u=units.find(y=>y.subject===x.id),t=scan.topics.find(y=>y.id===x.id);
    ensure(u&&t&&(!x.symbol||t.members.includes(x.symbol)),'概念归属不一致');
    const p=choice?.value.plans.find(y=>y.subject===x.id);
    const test=u.tests.find(y=>y.label===p?.primary)??u.tests[1];
    const last=t.days.at(-1)!;
    return {id:t.id,symbol:x.symbol,refs:u.refs,status:'末日上涨 '+last.up+'/'+last.count+' 只 · '+test.label,
      evolution:t.id+'　'+u.facts.join('')+(p?' 模型假设　'+p.mechanism:''),
      driver:u.gap,counter:u.contrast+(p?' 竞争假设（'+p.rival+'）　'+p.alternative:''),
      test:'按相同成分核对下一交易日。确认条件为'+test.confirm+'失效条件为'+test.invalidate+'样本不可比时不判定。'};
  });
  const focus=choice?choice.value.focus:raw.focus;
  ensure(!focus||findings.some(x=>x.id===focus),'概念研究范围不符');
  const comparable=!!scan.eastAt&&!!scan.thsTime;
  const funds=scan.funds;
  const off=scan.off?.funds.filter(x=>raw.sources.some(y=>y.id==='O'+x.code))??[];
  return {...raw,focus,findings,mode:choice?'model':'recomputed',
    market:scan.date+' 收盘，'+scan.topics.length+' 个入围概念中，'+findings.map(x=>x.id+' 等权 '+scan.topics.find(t=>t.id===x.id)!.days.at(-1)!.avg+'%').join('、')+'。观察对象沿用本批研究选择，不能由此确认带动关系。',
    attention:comparable?'同批双榜均出现 '+scan.hot.filter(x=>x.east&&x.ths).length+' 只。榜单时点不同，人气不能推断买入意愿。':'双榜缺乏可比记录。',
    funds:'三所融资净买入 '+metric(funds.margin,'亿元')+'，ETF 可比份额变化 '+metric(funds.shares,'亿份')+'。'+
      (off.length?off.map(f=>f.name+' '+f.quarters[0].end+' 期间申购 '+f.quarters[0].buy+' 亿份、赎回 '+f.quarters[0].redeem+' 亿份').join('。')+'。':'')+'季度场外样本不能外推当日现金流。',
    review:choice?'模型选择对照对象和竞争假设，事实和观察条件来自同一份采集记录。':'归档重算只沿用原稿选择的观察对象，重算五日轨迹、事件时点和验证条件。未重调模型。'};
}

