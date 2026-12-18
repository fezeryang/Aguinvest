import {useMemo,useState} from 'react';
import {Star,Trash2} from 'lucide-react';
import {archiveMatches,afterBars,scanBars,scans,stageProfile,type Scan,similarWindows,studyNames,summarizeStage,type Bar} from '../../core/terminalStudies';
import type {TerminalRange} from '../../core/terminalChart';
import type {TerminalWorkspacePreset} from '../../domain/types';
import {useSaved,type Style} from './chartPrefs';
import {compact,percent} from './TerminalChart';

type Indicators=TerminalWorkspacePreset['indicators'];
export function StudyTools({style,change,indicators,set}:{style:Style;change:(s:Style)=>void;indicators:Indicators;set:(i:Indicators)=>void}){
  const [q,search]=useState('');
  const [category,chooseCategory]=useState('全部');
  const categories:Record<string,string[]>={趋势:['MACD','ADX'],动量:['RSI','KDJ','CCI','ROC'],波动:['波动率','ATR'],成交:['OBV','相对量'],结构:['价格位置','回撤','前高','前低']};
  const ma=style.periods??[5,20,60];
  const fast=style.fast??12,slow=style.slow??26;
  const param=(name:string,value:number,set:(v:number)=>void,min=2,max=250,step=1)=>
    <label>{name} <input type="number" aria-label={name} key={name+value} defaultValue={value} min={min} max={max} step={step}
      onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} onBlur={e=>{
        const input=e.currentTarget;
        if(input.value&&input.validity.valid)set(+input.value);else input.value=String(value);
      }}/></label>;
  const [saved,save]=useSaved<{name:string;style:Style;indicators:Indicators}[]>('templates',[]);
  const patch=(v:Partial<Style>)=>change({...style,...v});
  return <div className="m02-settings">
    <div className="tc-tools">
      <select aria-label="指标分类" value={category} onChange={e=>chooseCategory(e.target.value)}>
        {['全部','收藏',...Object.keys(categories)].map(v=><option key={v}>{v}</option>)}</select>
      <input aria-label="搜索指标" value={q} placeholder="搜索副图指标" onChange={e=>search(e.target.value)}/>
      {studyNames.filter(n=>n==='关闭'||n.includes(q.toUpperCase())&&(category==='全部'||(category==='收藏'?style.favorites:categories[category]).includes(n))).sort((a,b)=>Number(style.favorites.includes(b))-Number(style.favorites.includes(a))).map(s=>
        <button key={s} aria-pressed={style.study===s} onClick={()=>patch({study:s,n:s==='KDJ'?9:14})}>{s}</button>)}
      <button title="收藏当前副图" aria-pressed={style.favorites.includes(style.study)} onClick={()=>patch({favorites:style.favorites.includes(style.study)?
        style.favorites.filter(v=>v!==style.study):[...style.favorites,style.study]})}><Star size={14}/></button>
    </div>
    <div className="tc-tools">
      {ma.map((v,i)=><span key={i}>{param('均线 '+(i+1),v,n=>patch({periods:ma.map((old,j)=>i===j?n:old)}))}</span>)}
      {param('布林周期',style.bands??20,bands=>patch({bands}))}
      {param('标准差倍数',style.deviation??2,deviation=>patch({deviation}),.1,10,.1)}
      {style.study==='MACD'&&<>{param('快线',fast,fast=>patch({fast}),2,slow-1)}{param('慢线',slow,slow=>patch({slow}),fast+1)}{param('信号线',style.signal??9,signal=>patch({signal}))}</>}
      <button onClick={()=>patch({periods:[5,20,60],bands:20,deviation:2,fast:12,slow:26,signal:9,n:style.study==='KDJ'?9:14})}>重置参数</button>
    </div>
    <div className="tc-tools">副图周期<input type="number" aria-label="副图周期" min={2} max={250} value={style.n}
      disabled={['MACD','OBV','关闭'].includes(style.study)} onChange={e=>patch({n:Math.max(2,Math.min(250,Math.round(+e.target.value)))})}/>
      EMA<input type="number" aria-label="EMA 周期" title="0 关闭" min={0} max={250} value={style.ema} onChange={e=>patch({ema:Math.min(250,Math.max(0,Math.round(+e.target.value)))})}/>
      <input type="color" aria-label="线色" value={style.color} onChange={e=>patch({color:e.target.value})}/>
      线宽<select aria-label="线宽" value={style.width} onChange={e=>patch({width:+e.target.value as 1|2|3})}>{[1,2,3].map(n=><option key={n}>{n}</option>)}</select>
      透明度<input aria-label="透明度" type="range" min={0} max={85} value={100-style.opacity} onChange={e=>patch({opacity:100-Number(e.target.value)})}/>
      量窗<input aria-label="成交面板高度" type="range" min={12} max={40} value={style.volumeHeight} onChange={e=>patch({volumeHeight:+e.target.value})}/>
    </div>
    <div className="tc-tools"><button onClick={()=>{const name=prompt('指标模板名称')?.trim();if(name)save([{name,style,indicators},...saved.filter(v=>v.name!==name)])}}>＋ 保存模板</button>
      {saved.map(v=><span key={v.name}><button onClick={()=>{change(v.style);set(v.indicators)}}>{v.name}</button><button onClick={()=>save(saved.filter(s=>s!==v))}><Trash2 size={12}/></button></span>)}
      <small>相对量与价格位置使用此前 N 根作基准 · 波动率为单周期对数收益标准差 (%)</small>
    </div>
  </div>;
}

export type Stage=ReturnType<typeof summarizeStage>&{id:string;name:string;scope:string;at:string;bars:Bar[];note?:string};
export function Stages({rows,range,scope,stages,save,select,blocked,reopen,deep,play}:{reopen?:(s:Stage)=>void;deep?:(text:string)=>void;play?:()=>void;rows:Bar[];range?:TerminalRange;scope:string;stages:Stage[];save:(v:Stage[])=>void;select:(r:TerminalRange)=>void;blocked:boolean}){
  const [name,set]=useState('');
  const [note,write]=useState(''),[compare,pair]=useState<string[]>([]);
  const [kind,choose]=useState<Scan>('放量'),[threshold,limit]=useState('2'),[period,span]=useState(20);
  const hits=useMemo(()=>threshold?scanBars(rows,kind,period,+threshold):[],[rows,kind,period,threshold]);
  const matches=useMemo(()=>range?similarWindows(rows,range.from,range.to):[],[rows,range]);
  const picked=range?rows.filter(b=>b.date>=range.from&&b.date<=range.to):[];
  const valid=picked.length>1&&picked[0].date===range?.from&&picked.at(-1)?.date===range?.to;
  const others=useMemo(()=>valid?archiveMatches(picked,scope,stages):[],[rows,range,scope,stages]);
  const summary=valid?summarizeStage(picked):null;
  const profile=summary&&stageProfile(picked);
  const selected=stages.filter(v=>compare.includes(v.id));
  const [a,b]=selected;
  return <div className="m02-settings m02-stages">
    <div className="tc-tools">
      <b>历史扫描</b>
      <select aria-label="异动类型" value={kind} onChange={e=>{const k=e.target.value as Scan;choose(k);limit(String(scans[k]))}}>
        {Object.keys(scans).map(v=><option key={v}>{v}</option>)}
      </select>
      前<select aria-label="扫描周期" value={period} onChange={e=>span(+e.target.value)}>{[5,10,20,30,60,120].map(n=><option key={n}>{n}</option>)}</select>根
      <input aria-label="异动阈值" type="number" min={0} step="any" value={threshold} onChange={e=>limit(e.target.value)}/>
      {['放量','缩量','波动扩张','波动收缩'].includes(kind)?'倍':'%'} · {hits.length} 处
      <select aria-label="扫描结果" value="" onChange={e=>{
        const h=hits[+e.target.value];if(!h)return;
        select({from:h.from,to:h.to});set(kind+' · '+h.to);write('对前 '+period+' 根，'+kind+' '+h.value.toFixed(2)+h.unit);
      }}><option disabled value="">定位异动</option>{hits.map((h,i)=><option key={h.to} value={i}>{h.to}　{h.value.toFixed(2)}{h.unit}</option>)}</select>
      <button disabled={!valid||!play} onClick={play}>回放选区</button>
    </div>
    <small>按已载入柱扫描，涨跌和开盘跳变比前收，回撤比前最高收盘，突破破位比前高低，量与振幅比前均值。缺口与除权可能影响结果。</small>
    <form className="tc-tools" onSubmit={e=>{
      e.preventDefault();
      if(!summary||!name.trim()||blocked)return;
      save([{...summary,note,name:name.trim(),id:crypto.randomUUID(),scope,at:new Date().toISOString(),bars:picked},...stages]);set('');write('');
    }}><input value={name} maxLength={40} placeholder="阶段名称 / 标签" onChange={e=>set(e.target.value)}/>
      <input value={note} maxLength={240} placeholder="阶段假设和验证条件" onChange={e=>write(e.target.value)}/>
      <button disabled={!valid||!name.trim()||blocked}>保存阶段</button>
      {summary&&profile&&deep&&<button type="button" disabled={blocked} onClick={()=>deep([scope+' '+summary.from+' 至 '+summary.to+' '+summary.count+' 根 Tushare 已载入行情',
        '涨跌 '+percent(summary.change)+' 回撤 '+percent(summary.drawdown)+' 成交 '+compact(summary.volume,'手')+' 末柱 '+profile.relation,
        '用户假设（待核） '+note,'请核验区间、比较多周期结构与同行，查公告与行业信息，列出支持、反证、触发与失效条件。区分当时可知信息和事后结果。'].join('\n'))}>阶段研究 ↗</button>}
      {summary?<span>振幅 {percent(summary.amplitude)}（首收基准） · 成交 {compact(summary.amount,'元')} · {compact(summary.volume,'手')}</span>:'请先选取至少两根'}
    </form>
    {profile&&<p title="路径效率为首尾净变动绝对值除以逐柱绝对变动之和，低于 25% 归为震荡。速度比较前后半段每根平均涨跌。末量 ≥ 前 5 根均量 1.5 倍为放量，≤ 0.7 倍为缩量。">结构　{profile.trend} · {profile.speed}　路径效率 {profile.efficiency?.toFixed(1)??'—'}%　末柱 {profile.relation}　回撤修复 {profile.recovery}</p>}
    {a&&b&&<p>{a.name} 相对 {b.name}　涨跌差 {(a.change-b.change).toFixed(2)} 个百分点　最大回撤差 {(a.drawdown-b.drawdown).toFixed(2)} 个百分点　{a.scope.split(' ').slice(1).join()!==b.scope.split(' ').slice(1).join()||a.count!==b.count?'周期、样本数或复权口径不同，谨慎比较':''}</p>}
    {stages.length>0&&<table><thead><tr>{['阶段 / 冻结口径','区间','涨跌','回撤','成交额','成交量',''].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>
      {stages.map(s=>{
        const current=scope===s.scope?rows.filter(b=>b.date>=s.from&&b.date<=s.to):[];
        const can=current[0]?.date===s.from&&current.at(-1)?.date===s.to;
        const revised=can&&(current.length!==s.bars.length||current.some((b,i)=>(['date','open','close','high','low','volumeLots','amountCny'] as const).some(k=>b[k]!==s.bars[i][k])));
        return <tr key={s.id}><td title={s.at+' '+(s.note??'')}><input type="checkbox" aria-label={'对照 '+s.name} checked={compare.includes(s.id)} onChange={e=>pair(e.target.checked?[...compare.slice(-1),s.id]:compare.filter(id=>id!==s.id))}/> {s.name} · {s.scope}
          {revised&&<b> · 行情已变</b>}{s.note&&<small>　{s.note}</small>}</td>
        <td><button disabled={!can&&(!reopen||!['day','week','month'].includes(s.scope.split(' ')[1]))} title="定位至当前数据相同区间" onClick={()=>can?select({from:s.from,to:s.to}):reopen?.(s)}>{s.from} → {s.to}</button></td>
        <td>{percent(s.change)}</td><td>{percent(s.drawdown)}</td><td>{compact(s.amount)}</td><td>{compact(s.volume)}</td>
        <td><button aria-label={'删除阶段 '+s.name} onClick={()=>save(stages.filter(v=>v.id!==s.id))}><Trash2 size={13}/></button></td></tr>})}
    </tbody></table>}
    {others.length>0&&<div className="tc-tools">跨股相似 · 同周期同复权 · 仅选区前的冻结样本
      {others.map(({stage:s,value,from,to})=><button key={s.id} disabled={!reopen||!['day','week','month'].includes(s.scope.split(' ')[1])}
        onClick={()=>reopen?.({...s,from,to})}>{s.scope.split(' ')[0]}　{s.name} · {from} → {to}　{value.toFixed(3)}</button>)}</div>}
    <div className="tc-tools">历史相似区间 · 同长度逐柱收益相关性 · 后 1 / 3 / 5 根（仅选区前）
      {matches.length?matches.map(s=><button key={s.from} onClick={()=>select({from:s.from,to:s.to})}>{s.from}　{(s.value).toFixed(3)}　{afterBars(rows,s.to,range?.from).map(percent).join(" / ")}</button>):'（选区及其之前各需至少 5 根可比样本）'}
    </div>
  </div>;
}

