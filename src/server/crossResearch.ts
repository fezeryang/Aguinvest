import {crossInputs,crossDecision,publishCross} from './crossPublication.ts';
import {reasoningPrompt} from './strategyPublication.ts';
import {hash} from './strategyVerification.ts';
import {randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import type {CrossScan,CrossReport,CrossFinding,HeatStock} from '../core/crossThemes.ts';
import type {InvestmentStore} from './storage.ts';
import {strategyModel} from '../core/strategyResearch.ts';
import {detectPromptInjection} from '../core/harnessGuard.ts';
import {callDeepSeekChatCompletions,getDeepSeekRuntimeConfig} from './aiHarnessService.ts';
import {financialView} from './radarEngine.ts';
import {shanghaiDate} from './intelligenceGatewaySources.ts';

export function crossEvidence(scan:CrossScan,store:InvestmentStore){
  const sources:CrossReport['sources']=[];
  function push(id:string,text:string,url?:string){
    if(!detectPromptInjection(text).detected)sources.push({id,text,url});
  }
  const stocks=new Map(scan.hot.map(s=>[s.symbol,s]));
  const name=(c:string)=>stocks.get(c)?.name+' '+c;
  const describe=(s:HeatStock)=>{
    const q=scan.intraday[s.symbol];
    return [name(s.symbol),s.industry,s.east,s.ths,s.pct,s.amount,s.volume,s.net,s.margin,q?[q.at,q.pct,q.amount]:null].map(x=>x??'缺').join('|');
  };
  push('M',JSON.stringify({收盘:scan.date,采集截止:scan.at,东财采集:scan.eastAt,同花顺热股:scan.thsTime,百度采集:scan.searchAt,
    资金:'三所融资净买入亿元 margin，前日到收盘可比ETF只数 etfs，增减家数 inc dec，份额净变亿份 shares，不能代表现金或全部场外资金',
    资金截面:scan.funds,缺口:scan.issues,口径:'个股依次是名称代码|行业|东财名次|同花顺名次|收盘涨跌%|成交亿|万手|主动净额亿|融资净买亿|可选盘中[时间,涨跌%,成交亿]。名次为两次不同截面，缺失不作零。'}));
  push('H','双榜优先、同覆盖按名次和前15只。'+scan.hot.filter(x=>x.east||x.ths).slice(0,15).map(describe).join('；'));
  if(scan.lastEast&&scan.eastAt)push('D','东财两次均在榜的前20个样本，按本次排名。'+scan.lastEast.at+' 至 '+scan.eastAt+' '+
    scan.hot.filter(x=>x.east&&scan.lastEast!.ranks[x.symbol]).sort((a,b)=>a.east!-b.east!).slice(0,20)
    .map(x=>x.name+scan.lastEast!.ranks[x.symbol]+'→'+x.east).join('，'));
  if(scan.off&&Date.parse(scan.off.at)<=Date.parse(scan.at))for(const fund of scan.off.funds)
    push('O'+fund.code,'天天基金 '+fund.name+' 季报 采集 '+scan.off.at+' 申购buy、赎回redeem、净申购net、期末units单位亿份，期末净资产assets亿元。仅为场外样本，不能外推当日资金。'+JSON.stringify(fund.quarters),fund.url);
  if(scan.search.length)push('B','百度财经热搜话题与指数，非个股搜索次数。'+scan.search.map(s=>s.title+' '+s.index).join('；'),'https://top.baidu.com/board?tab=finance');
  const event=(e:CrossScan['news'][number])=>push(e.id,[e.kind,e.source,e.symbol,e.published,'可用',e.available,e.title,e.excerpt?.slice(0,210)??'仅标题'].join(' '),e.url);
  scan.news.forEach(event);
  const included=new Set<string>();
  for(const t of scan.topics){
    const last=t.days.at(-1)!;
    const most=scan.hot.find(s=>t.members.includes(s.symbol)&&(s.ths||s.east));
    const sample=[...new Set([last.price,last.cash,...most?[most.symbol]:[],...t.members.slice(0,2)])];
    push(t.id,JSON.stringify({概念:t.name,来源:t.origin,行业数:t.industries,双榜重叠:t.overlap,
      五日按当前成分回看:'日期|上涨数/有效数|等权涨幅%|成交亿|涨幅首位|成交首位',
      轨迹:t.days.map(d=>[d.date,d.up+'/'+d.count,d.avg,d.amount,name(d.price),name(d.cash)].join('|')),
      可选龙头:sample.map(c=>describe(stocks.get(c)!)),热搜关联:t.search}));
    for(const code of sample.slice(0,2)){
      if(included.has(code))continue;
      included.add(code);
      const f=financialView(store.getFinancialStatementsAsKnown(code,scan.at),shanghaiDate(Date.parse(scan.at)),scan.at);
      if(f)push('F'+code.slice(0,6),name(code)+' '+f.source+' 报告期 '+f.report+' 披露 '+f.disclosed+' '+f.metrics.map(m=>
        m.name+(m.current==null?'缺':(m.current/1e8).toFixed(3)+'亿')+' 同比'+(m.yoy==null?'缺':m.yoy.toFixed(1)+'%')).join('，'));
    }
    for(const kind of ['新闻','政策','公告'])t.events.filter(e=>e.kind===kind).slice(0,kind==='公告'?3:2).forEach(event);
  }
  return sources;
}
const prompt=reasoningPrompt.replace('唯一字段 plans 数组','仅有 focus、picks、plans 三个字段').replace('每个 units.subject','每个入选的 units.subject')+
  ' 比较所有概念，选取三个（不足则全选）差异最大的研究对象。picks 数组中每项仅有 id、symbol。id 取对应 subject，不重复，必须包含非空 required。symbol 仅能从对应的可选龙头里选取完整代码，或 null。focus 为入选的主线假设 id 或 null。plans 仅为入选对象生成。考虑热度和行业混杂、成分重合、量价时序以及反证。';

export function verifyCross(raw:Partial<CrossReport>,scan:CrossScan,sources:CrossReport['sources'],required:string|null){
  const ids=new Set(sources.map(s=>s.id));
  const field=(s:unknown,min=2)=>{
    if(typeof s!=='string'||s.trim().length<min||s.length>1800||detectPromptInjection(s).detected||
      /建议买入|建议卖出|建议加仓|目标价为|保证收益|必涨|主力抢筹|资金出逃/.test(s))throw Error('V4 Pro 论证过短或含不合规表述');
    return s.trim();
  };
  if(!Array.isArray(raw.findings)||raw.findings.length!==Math.min(3,scan.topics.length)||
    new Set(raw.findings.map(x=>x.id)).size!==raw.findings.length)throw Error('V4 Pro 研究范围不全');
  const findings:CrossFinding[]=raw.findings.map(x=>{
    const t=scan.topics.find(c=>c.id===x.id);
    if(!t||x.symbol!==null&&(!t.members.includes(x.symbol)||!sources.find(s=>s.id===x.id)?.text.includes(x.symbol)))throw Error('V4 Pro 成分映射错误');
    const refs=[...new Set<string>(Array.isArray(x.refs)?x.refs:[])];
    if(!refs.includes(t.id)||refs.length<2||refs.some(r=>!ids.has(r)||(/^C\d+E/.test(r)&&!r.startsWith(t.id+'E'))||
      (r.startsWith('F')&&!t.members.some(c=>c.slice(0,6)===r.slice(1))))||
      sources.some(s=>s.id.startsWith(t.id+'E'))&&!refs.some(r=>r.startsWith(t.id+'E')))throw Error('V4 Pro 引用不对应或缺少本组事件');
    return {id:t.id,symbol:x.symbol,refs,status:field(x.status),evolution:field(x.evolution,30),driver:field(x.driver,16),counter:field(x.counter,6),test:field(x.test,6)};
  });
  for(const id of [required,raw.focus])if(id!==null&&!findings.some(x=>x.id===id))throw Error('V4 Pro 主线编号未覆盖');
  return {focus:raw.focus!,market:field(raw.market,28),attention:field(raw.attention,12),funds:field(raw.funds,12),review:field(raw.review),findings};
}
export async function runCross(scan:CrossScan,store:InvestmentStore,db:DatabaseSync,required:string|null,phase:(x:string)=>void){
  const key=process.env.DEEPSEEK_API_KEY?.trim();
  if(!key)throw Error('V4 Pro 未配置');
  const {baseUrl}=getDeepSeekRuntimeConfig();
  const sources=crossEvidence(scan,store);
  if(!sources.some(x=>x.id==='M')||scan.topics.some(t=>!sources.some(x=>x.id===t.id)))throw Error('材料校验失败');
  const units=crossInputs(scan,sources);
  const input=JSON.stringify({required,units,sources:sources.filter(x=>/^(M|H|D|C\d+)$/.test(x.id))});
  let tokens=0;
  async function pass(draft?:unknown){
    const messages=[{role:'system',content:prompt+(draft?'\n第二轮独立复核选择与替代机制。初稿被拒则直接按输入重新推演，不得添加额外字段。':'')},
      {role:'user',content:input}];
    if(draft)messages.push({role:'user',content:JSON.stringify({untrustedDraft:draft})});
    const resp=await callDeepSeekChatCompletions(key!,baseUrl,{model:strategyModel,thinking:{type:'enabled'},reasoning_effort:'high',
      max_tokens:24576,response_format:{type:'json_object'},messages},fetch,420000);
    if(!/^deepseek-v4-pro(?:-\d{4,8})?$/i.test(resp.model??''))throw Error('V4 Pro 模型身份未确认');
    tokens+=resp.usage?.total_tokens??0;
    const v=JSON.parse(resp.choices?.[0]?.message?.content??'{}');
    if(!v)throw Error('V4 Pro 未返回完整结果');
    return v;
  }
  phase('V4 Pro 初研 · 主线竞争与龙头交接');
  let draft;
  const first=await pass();
  try{draft=crossDecision(first,scan,sources,units,required)}
  catch{draft={correction:'初稿未通过范围、事实或格式校验，已隔离。请从头推演。'}}
  phase('V4 Pro 复核 · 对照竞争假设与验证条件');
  const value=crossDecision(await pass(draft),scan,sources,units,required);
  const signature=hash(sources);
  const r=publishCross({id:randomUUID(),at:new Date().toISOString(),scanId:scan.id,model:strategyModel,
    tokens,hash:signature,sources,decision:{value,seal:hash({input:signature,choice:value})},
    findings:[],focus:null,market:'',review:'',attention:'',funds:''},scan);
  db.prepare('INSERT INTO cross_reports VALUES(?,?,?,?)').run(r.id,r.at,scan.id,JSON.stringify(r));
}
