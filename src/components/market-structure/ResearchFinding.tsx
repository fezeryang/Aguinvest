import {sourceName,sourceStocks} from '../../core/reportFacts';
import React,{useState} from 'react';
import {auditFinding,type StrategyResearch,type Finding,type SourceRow} from '../../core/strategyResearch';
import {ExternalLink, X} from 'lucide-react';
import {time} from './StrategyCharts';

const fieldNames:Record<string,string>={
  universeCount:'覆盖家数',advancingCount:'上涨',decliningCount:'下跌',flatCount:'平盘',advanceRatioPct:'上涨率 %',
  limitUpCount:'涨停估算',limitDownCount:'跌停估算',brokenLimitUpCount:'触及涨停未封',bigRiseCount:'涨幅 ≥ 5%',bigDropCount:'跌幅 ≥ 5%',
  medianPctChg:'中位涨跌 %',avgPctChg:'平均涨跌 %',totalTurnoverCny:'成交额（元）',turnoverDeltaPct:'成交额变化 %',
  prevTop20SampleCount:'前日涨幅前 20 样本',prevTop20NextDayAvgPct:'次日平均涨跌 %',prevTop20PositiveRatePct:'次日收涨比例 %',
  prevLimitUpCount:'前日涨停样本',prevLimitUpNextDayAvgPct:'次日平均涨跌 %',prevLimitUpPromotionRatePct:'次日再涨停比例 %',
  prevBottom20SampleCount:'前日跌幅前 20 样本',prevBottom20NextDayAvgPct:'次日平均涨跌 %',prevBottom20StabilizeRatePct:'次日止跌比例 %',
  prevLaggingSectorsNextDayAvgPct:'前日后五行业次日均值 %',tailDropP05Pct:'涨跌幅第 5 百分位 %',bigDropRatioPct:'大跌占比 %',
  marketVolumeRatioVs5d:'相对成交额（倍）',indexMa5BiasPct:'指数偏离 5 日均线 %',
};
function displayDetails(id:string,details:string,packet?:StrategyResearch){
  const limits=packet?.limits;
  if(packet?.publication?.mode==='recomputed'&&/^(S\d+|G|L)$/.test(id)){
    // Historical sector totals and inferred flags have no audited full component breakdown.
    return details.split('\n').map(line=>{
      if(line.startsWith('等权'))return line.replace(/ · 涨停\/跌停\/炸板 [\d/]+/,'');
      const fields=line.split(' / ');
      if(fields.length<10)return line;
      const check=limits?.rows.find(x=>x.symbol===fields[1]);
      const label=fields[1]==='代码'?'收盘元 / 涨停价元 / 窗口内连续涨停日数':
        check?[check.close,check.upper??'缺',check.streak??'缺'].join(' / '):'未补核限价';
      return [...fields.slice(0,9),label].join(' / ');
    }).join('\n');
  }
  if(id!=='M'&&id!=='D')return details;
  return details.split('\n').map(line=>{
    if(!line.startsWith('{'))return line;
    try{
      const values=JSON.parse(line);
      if(id==='M'&&limits)Object.assign(values,{limitUpCount:limits.up,limitDownCount:limits.down,brokenLimitUpCount:limits.broken});
      const titles:Record<string,string>=limits?{limitUpCount:'涨停',limitDownCount:'跌停',brokenLimitUpCount:'日线触及涨停未封'}:{};
      return Object.entries(values).map(([k,v])=>(titles[k]??fieldNames[k]??k)+'　'+(v??'—')).join('\n')
    }
    catch{return line}
  }).join('\n');
}
export function SourceDetail({entry,close,packet}:{entry:SourceRow;packet?:StrategyResearch;close?:()=>void}){
  const dateOnly=entry.published&&(/^d{4}-dd-dd$/.test(entry.published)||(Date.parse(entry.published)+28800000)%86400000===0);
  const released=!entry.published?'未标明':dateOnly?(entry.published.length===10?entry.published:new Date(Date.parse(entry.published)+28800000).toISOString().slice(0,10))+'（具体发布时间未知）':time(entry.published);
  return <div key={entry.id} className="st-source" tabIndex={-1}>
    <div className="st-tools"><b>{sourceName(entry)}</b>
      {close&&<button className="sr-dismiss" aria-label="关闭材料" title="关闭材料" onClick={close}><X size={16}/></button>}
    </div>
    <p>{entry.source}　{entry.url&&/^https?:\/\//i.test(entry.url)&&<a href={entry.url} target="_blank" rel="noreferrer">查看原文 <ExternalLink size={13}/></a>}</p>
    {(entry.published||entry.available)&&<small>发布 {released}　可用 {entry.available?time(entry.available):'未标明'}</small>}
    {packet?.limits&&/^(M|S\d+|G|L)$/.test(entry.id)&&<small>当日限价 · Tushare stk_limit · 覆盖 {packet.limits.covered}/{packet.limits.total} 只</small>}
    <pre>{displayDetails(entry.id,entry.details,packet)}</pre>
    {entry.hash&&<details><summary>材料指纹</summary><small>{entry.hash}</small></details>}
  </div>
}

type Inspector={inspect?:(id:string)=>void;selected?:string};
export function Citations({packet,ids,inspect,selected}:{packet:StrategyResearch;ids:string[]}&Inspector){
  const [id,set]=useState('');
  const entry=packet.sources.find(x=>x.id===id);
  return <><div className="st-tools">{ids.map(key=>{
    const r=packet.sources.find(x=>x.id===key);
    return r?<button aria-pressed={(inspect?selected:id)===key} key={key} onClick={()=>inspect?inspect(key):set(id===key?'':key)}>{sourceName(r)}</button>:<span className="st-warn" key={key}>{key} 未找到</span>;
  })}</div>
  {entry&&<SourceDetail packet={packet} entry={entry} close={()=>set('')}/>}</>
}

// Break only at sentence or clause boundaries. Keep qualifiers, signs and decimals intact.
export function readingParagraphs(text:string){
  const rows:string[]=[];
  for(const block of text.split(/\n+/)){
    let row='';
    for(const sentence of block.split(/(?<=[。！？；])/u)){
      if(row&&(row.length+sentence.length>110||/^[\u4e00-\u9fff]{2,9}[：:]/.test(sentence))){
        rows.push(row); row='';
      }
      row+=sentence;
    }
    if(row)rows.push(row);
  }
  return rows;
}

export function Section({finding:f,packet,inspect,selected}:{finding:Finding;packet:StrategyResearch}&Inspector){
  const {notes,extra}=auditFinding(f,packet);
  const parts=readingParagraphs(f.judgment);
  const [local,show]=useState('');
  const visit=inspect??show;
  const link=sourceLinks(packet,f,visit,selected??local);
  const selectedRow=packet.sources.find(x=>x.id===local);
  return <div className="st-finding">{notes.length>0&&<details className="st-notice" open={notes.some(x=>/有误|找不到|不一致|零点/.test(x))}>
      <summary>需核查 {notes.length} 项 · {notes[0].split('。')[0]}</summary>
      {notes.map(note=><p key={note}>{note}</p>)}
    </details>}
    {parts.map((s,i)=>{
      const head=s.match(/^([\u4e00-\u9fff]{2,8})[：:]/);
      return head?<p key={i}><strong className="th-subtitle">{head[1]}</strong>{link(s.slice(head[0].length))}</p>:<p key={i}>{link(s)}</p>;
    })}
    <div className="st-pair">{[['确认条件',f.confirm],['失效条件',f.invalidate],['反证',f.counter],['尚待核实',f.gap]].map(([label,v])=>
      <div key={label}><strong>{label}</strong>{link(v)}</div>)}</div>
    {selectedRow&&<SourceDetail packet={packet} entry={selectedRow} close={()=>show('')}/>}
    <div className="op-sources"><Citations packet={packet} ids={[...f.evidence,...extra]} inspect={visit} selected={selected??local}/></div>
  </div>
}
export function sourceLinks(packet:StrategyResearch,f:Finding,visit:(id:string)=>void,selected?:string){
  const stocks=sourceStocks(packet.sources.filter(x=>f.evidence.includes(x.id)));
  const names=new Map<string,string>();
  if(f.evidence.includes('K'))for(const x of packet.paths?.stocks??[])names.set(x.name,'K');
  for(const x of stocks)if(x.name.length>=2)names.set(x.name,x.source);
  for(const x of packet.sources)if(/^S\d+$/.test(x.id)&&f.evidence.includes(x.id))names.set(x.label,x.id);
  for(const x of packet.sources.filter(x=>f.evidence.includes(x.id))){
    if(x.id==='H')for(const m of x.details.matchAll(/([^\s，]+) \d{6}\.(?:SH|SZ|BJ)/g))names.set(m[1],x.id);
    if(/^[ANPXB]\d/.test(x.id)){
      const title=x.details.split(' · ')[0];
      if(title.length>=4)names.set(title,x.id);
      if(x.id.startsWith('A'))names.set(x.label.replace(/^公告 · /,'')+'《'+title+'》',x.id);
    }
    if(/^F\d/.test(x.id)){
      const name=x.details.match(/^\d{6}\.(?:SH|SZ|BJ) (\S+) /)?.[1];
      if(name&&!names.has(name))names.set(name,x.id);
      if(name)names.set(x.label,x.id);
    }
  }
  const escaped=[...names.keys()].sort((a,b)=>b.length-a.length).map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
  const regex=new RegExp('('+[...escaped,'(?<![a-zA-Z0-9])[A-Z]\\d*(?![a-zA-Z0-9])'].join('|')+')','g');
  return (text:string)=>text.split(regex).map((v,i,arr)=>{
    if(!(i%2))return v;
    const id=names.get(v)??v;
    const item=packet.sources.find(x=>x.id===id);
    if(!item)return v;
    const label=names.has(v)?v:sourceName(item);
    if(!names.has(v)&&arr[i+1]?.startsWith(item.label))return null;
    return <button key={i} className="sr-ref" aria-pressed={selected===id} title={sourceName(item)} onClick={()=>visit(id)}>{label}</button>;
  });
}
