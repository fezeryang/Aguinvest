import type {CandidateReview,Finding,SourceRow,StrategyResearch} from './strategyResearch';
export function sourceName(x:SourceRow){
  if(/^[ANPBX]\d/.test(x.id)){
    const title=x.details.split(' · ')[0].split('\n')[0];
    return (x.id.startsWith('A')?x.label.replace(/^公告 · /,'')+' · ':'')+title;
  }
  if(/^T\d/.test(x.id))return x.details.split('。')[0]+'（行业组合）';
  return x.label;
}
export type FrozenStock={name:string;symbol:string;industry:string;day:number;three:number|null;five:number|null;amount:number;streak:number|null;ratio:number|null;turnover:number|null;source:string};
const val=(v:string)=>v?.trim()&&Number.isFinite(Number(v))?Number(v):null;
export function sourceStocks(rows:SourceRow[]){
  const result:FrozenStock[]=[];
  for(const row of rows.filter(x=>/^(S\d+|G|L)$/.test(x.id))){
    for(const line of row.details.split('\n')){
      const [name,symbol,industry,one,three,five,amt,ratio,turnover,streak]=line.split(' / ');
      const day=val(one),amount=val(amt);
      if(!/^\d{6}\.(SH|BJ|SZ)$/.test(symbol)||day==null||amount==null||amount<0)continue;
      if(row.id.startsWith('S')&&row.label!==industry)continue;
      result.push({name,symbol,industry,day,three:val(three),five:val(five),amount,streak:val(streak),ratio:val(ratio),turnover:val(turnover),source:row.id});
    }
  }
  return result;
}
type Packet=Pick<StrategyResearch,'sources'|'paths'>;

// Reconcile the serialized model input against chart coordinates before display.
export function verifiedPaths(r:Packet){
  const p=r.paths,k=r.sources.find(x=>x.id==='K');
  if(!p||!k||!k.label.startsWith(p.industry)||p.dates.length!==p.averages.length)return;
  const lines=k.details.split('\n');
  if(lines[0]!==p.dates.join(' → ')||lines[1]!=='行业等权% '+p.averages.map(x=>x??'缺').join(' → '))return;
  if(!p.stocks.every(x=>x.pct.length===p.dates.length&&x.amount.length===p.dates.length&&
    lines.includes(x.name+' '+x.symbol+' 第'+x.cashRank+'名 '+x.pct.map((v,i)=>v==null?'缺':v+'% / '+x.amount[i]+'亿').join(' → '))))return;
  return p;
}
export function candidateIssues(r:Packet,c:CandidateReview){
  const rows=sourceStocks(r.sources.filter(x=>/^S\d+$/.test(x.id)));
  const own=rows.find(x=>x.symbol===c.symbol);
  const issues:string[]=[];
  if(!own||c.day!==own.day||c.amount!==own.amount)issues.push('候选的当日涨跌或成交额与行业材料不一致。');
  if(own?.streak===0&&/(?:次日|明日|下一交易日)[^。；]*(?:出现|形成|实现|继续|晋级|走出|完成|再度)?(?:连板|二连板|两连板|2连板)/.test(c.confirm)
    &&!/(?:无法|未能|没有|不能|难以|不再)连板/.test(c.confirm))
    issues.push(own.name+'当日未涨停，次日涨停只计首板。“次日连板”条件无法成立。');
  for(const clause of [c.caseFor,c.against].join('。').split(/[。；，,]/)){
    if(!/(?:同样|同为|均为|均|也|已|实现|连续|双双)?连板(?!仅?1|一|数|溢价|概率|强度|高度|空间|率|股)/.test(clause)||/未|无|不|难|若|可能|假如/.test(clause))continue;
    for(const x of rows.filter(x=>x.streak!=null&&x.streak<2&&clause.includes(x.name))){
      if(!clause.slice(clause.indexOf(x.name)+x.name.length).match(/^(?:、[^，。；]{2,8})*?(?:同样|同为|均为|均|也|已|实现|连续|双双)?连板/))continue;
      issues.push(x.name+'在五日窗口内估算'+(x.streak===1?'仅首板':'当日未涨停')+'，与连板描述不一致。');
    }
  }
  return [...new Set(issues)];
}
export function chapterStocks(r:Packet,f:Finding){
  const selected=f.topic==='领涨榜'?['G']:f.topic==='领跌榜'?['L']:f.evidence.filter(x=>/^S\d+$/.test(x));
  const rows=sourceStocks(selected.flatMap(id=>r.sources.find(x=>x.id===id)??[]));
  const paths=f.topic==='龙头与梯队'&&f.evidence.includes('K')?verifiedPaths(r):undefined;
  for(const x of paths?.stocks??[]){
    const day=x.pct.at(-1),amount=x.amount.at(-1);
    if(!paths||day==null||amount==null||rows.some(y=>y.symbol===x.symbol))continue;
    rows.push({name:x.name,symbol:x.symbol,industry:paths.industry,day,amount,streak:null,ratio:null,turnover:null,three:null,five:null,source:'K'});
  }
  const body=f.judgment+f.counter;
  const order=(x:FrozenStock)=>body.includes(x.name)?body.indexOf(x.name):Infinity;
  return rows.sort((a,b)=>order(a)-order(b));
}
export function checkClaims(r:Packet,f:Finding){
  const rows=chapterStocks(r,f);
  const messages=new Set<string>();
  if(f.topic==='龙头与梯队'&&f.evidence.includes('K')&&r.paths&&!verifiedPaths(r))messages.add('行业量价路径与研究材料不一致，已隐藏。');
  if(!rows.length)return [...messages];
  for(const clause of f.judgment.split(/[。；\n]/)){
    const named=rows.filter(x=>clause.includes(x.name));
    for(const x of named){
      const local=clause.slice(clause.indexOf(x.name)+x.name.length);
      const match=local.match(/^(?:当日|今日|日|三日|五日|3日|5日)?(?:上涨|下跌|涨|跌)(\d+(?:\.\d+)?)%/);
      if(!match)continue;
      const expected=/^[五5]/.test(local)?x.five:/^[三3]/.test(local)?x.three:x.day;
      const num=Number(match[1])*(match[0].includes('跌')?-1:1);
      if(expected!=null&&Math.abs(num-expected)>.5*10**(-(match[1].split('.')[1]??'').length)+.000001)
        messages.add(x.name+match[0]+' 与归档值 '+expected+'% 不一致。');
    }
    if(named.length!==1)continue;
    const x=named[0],tail=clause.slice(clause.indexOf(x.name)+x.name.length);
    const short=tail.split(/但|行业|板块|同行|假如|若|如能|预计|次日/)[0].slice(0,94);
    for(const m of short.matchAll(/(?:^|[、，,）)\s])(当日涨跌幅|当日涨幅|当日|日|3日|5日|成交额|成交)\s*([+\-−]?\d+(?:\.\d+)?)(%|％|亿元|亿)/g)){
      const [,label,num,unit]=m;
      if(label.startsWith('成交')!==unit.startsWith('亿'))continue;
      const expected=unit.startsWith('亿')?x.amount:label==='3日'?x.three:label==='5日'?x.five:x.day;
      const precision=(num.split('.')[1]??'').length;
      if(expected==null||Math.abs(+num.replace('−','-')-expected)>.5*10**(-precision)+1e-6)
        messages.add(x.name+' '+m[0].replace(/^[、，,）)\s]/,'')+' 与归档值 '+(expected==null?'缺失':expected+unit)+' 不一致。');
    }
  }
  return [...messages];
}
export function checkedSectors(r:StrategyResearch){
  const sources=new Map(r.sources.map(x=>[x.id,x]));
  return r.industries.filter(s=>{
    const row=sources.get(s.id);
    if(!row||row.label!==s.name)return false;
    const m=row.details.match(/^等权日\/3日\/5日% (\S+) \/ (\S+) \/ (\S+) .*?上涨 (\d+)\/(\d+)/);
    return !!m&&val(m[1])===s.day&&val(m[2])===s.three&&val(m[3])===s.five&&Math.abs(+m[4]/+m[5]*100-s.breadth)<.00501;
  });
}
