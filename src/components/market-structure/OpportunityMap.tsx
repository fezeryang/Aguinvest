import React,{useMemo,useState} from 'react';
import {bucket,priceEdges,volumeEdges,rankSide,mean,sum,type Opportunity,type Equity} from '../../core/opportunity';
import {color,pct,money,type StockActions} from './StrategyCharts';
import {Inspector,Segments,Tint,heat} from './OpportunityPlot';

type Props={data:Opportunity;actions:StockActions;industry:(s:string)=>void};
function Distribution({rows,active,change}:{rows:Equity[];active:number;change:(n:number)=>void}){
  const counts=Array.from({length:8},(_,i)=>rows.filter(x=>bucket(x.pct,priceEdges)===i).length);
  const max=Math.max(...counts,1);
  return <div className="op-distribution" aria-label="成分股涨跌分布">{counts.map((n,i)=><button key={i} disabled={!n} onClick={()=>change(i===active?-1:i)} aria-pressed={active===i}>
    <b>{n}</b><i><i style={{background:color(i-3.5),height:100*n/max+'%'}}/></i><small>{ranges[i]}</small>
  </button>)}</div>
}
const ranges=['<−10','−10~−5','−5~−2','−2~0','0~2','2~5','5~10','≥10'];
const ratios=['<0.5','0.5~0.8','0.8~1','1~1.5','1.5~2','2~3','≥3','缺量'];
export function Directory({data,actions,sector,industry,ask}:{sector:string;ask:(v:string)=>void}&Props){
  const [q,set]=useState(''),[order,sort]=useState('成交额'),[name,select]=useState('');
  const groups=useMemo(()=>{
    const map=new Map<string,Equity[]>();
    for(const x of data.rows){
      if(!map.has(x.industry))map.set(x.industry,[]);
      map.get(x.industry)!.push(x);
    }
    return [...map].map(([label,rows])=>({label,rows:rows.sort((a,b)=>b.amount-a.amount),avg:mean(rows.map(x=>x.pct))!,amount:sum(rows.map(x=>x.amount)),up:rows.filter(x=>x.pct>0).length}));
  },[data]);
  const term=q.trim().toUpperCase();
  const shown=groups.filter(g=>g.label.toUpperCase().includes(term)||g.rows.some(x=>(x.name+x.symbol).toUpperCase().includes(term))).sort((a,b)=>
    order==='成交额'?b.amount-a.amount:order==='上涨率'?b.up/b.rows.length-a.up/a.rows.length:order==='成分数'?b.rows.length-a.rows.length:b.avg-a.avg);
  const maxAmount=Math.max(1,...shown.map(z=>z.amount));
  const g=shown.find(y=>y.label===sector)??shown[0];
  return <div className="op-directory">
    <section className="op-pane">
      <header><h3>行业目录</h3><small>stock_basic · {shown.length}/{groups.length} 组</small></header>
      <input aria-label="检索全部行业与成分" value={q} onChange={e=>{set(e.target.value);select('')}} placeholder="输入行业、股票或代码"/>
      <Segments label="目录排序" values={['成交额','等权涨幅','上涨率','成分数']} value={order} change={sort}/>
      {!q&&sector&&!shown.some(y=>y.label===sector)&&<small className="st-warn">本批无{sector}，当前显示{g?.label??'空列表'}。</small>}
      <div className="op-catalog st-scroll" key={q+order}>{shown.map(y=><button key={y.label} aria-pressed={g===y} onClick={()=>{industry(y.label);select('')}}>
        <b>{y.label}</b><small>{y.rows.length} 家</small><Tint n={y.avg}/>
        <i><i style={{width:100*y.amount/maxAmount+'%'}}/></i><small>涨 {Math.round(100*y.up/y.rows.length)}%</small><small>{money(y.amount)} 亿</small>
      </button>)}</div>
      <small>目录 {data.directory} 家 · 停牌 {data.suspended.length} · 缺日线 {data.missing.length} · 有日线 {data.rows.length}。条长为成交额。{data.missing.join('、')}</small>
    </section>
    {g?<Members key={g.label+term} {...{g,data,actions,ask,name,select,term}}/>:<p>未找到匹配行业或成分。</p>}
  </div>
}
function Members({g,data,actions,ask,name,select,term}:{g:{label:string;rows:Equity[];amount:number;avg:number;up:number};data:Opportunity;actions:StockActions;ask:(s:string)=>void;name:string;select:(s:string)=>void;term:string}){
  const [bin,choose]=useState(-1),[mode,sort]=useState('成交额');
  const all=g.rows;
  const list=all.filter(x=>(bin===-1||bucket(x.pct,priceEdges)===bin)&&(g.label.toUpperCase().includes(term)||(x.name+x.symbol).toUpperCase().includes(term)))
    .sort((a,b)=>mode==='涨幅'?b.pct-a.pct:mode==='跌幅'?a.pct-b.pct:mode==='偏离行业'?Math.abs(b.pct-g.avg)-Math.abs(a.pct-g.avg):b.amount-a.amount);
  const active=list.find(x=>x.symbol===name)??list[0];
  const share=g.amount?100*sum(all.slice(0,3).map(x=>x.amount))/g.amount:null;
  const eligible=all.length>=3&&g.label!=='未分类';
  return <section className="op-pane">
    <header><h3>{g.label} · 成交集中度与分化</h3>{eligible?<button className="op-right" onClick={()=>ask(g.label)}>研究该行业 →</button>:<small className="st-warn">小样本或未分类，未纳入主线比较</small>}</header>
    <div className="op-stats"><span>等权涨跌<Tint n={g.avg}/></span><span>上涨家数<b>{g.up} / {all.length}</b></span>
      <span>成交额<b>{money(g.amount)} 亿</b></span><span>成交前三占比<b>{share==null?'—':share.toFixed(1)+'%'}</b></span>
      <span>剔除成交前三<Tint n={mean(all.slice(3).map(x=>x.pct))}/></span><span>涨跌极差<b>{(Math.max(...all.map(x=>x.pct))-Math.min(...all.map(x=>x.pct))).toFixed(2)} 点</b></span>
    </div>
    <div className="op-split">
      <div className="op-flow">
        <Distribution rows={all} active={bin} change={choose}/>
        <small>按日涨跌幅分组（%），区间含左端。点柱筛选，再点还原。</small>
        <div className="st-tools"><Segments values={['成交额','涨幅','跌幅','偏离行业']} label="成分排序" value={mode} change={sort}/><small>{list.length} 家</small></div>
        <div className="op-tiles st-scroll" key={bin+mode}>{list.map(x=><button key={x.symbol} style={heat(x.pct,8)} aria-pressed={active===x} onClick={()=>select(x.symbol)} title={x.symbol+' · '+money(x.amount)+' 亿'}>
          <b>{x.name}</b><Tint n={x.pct}/><i style={{width:Math.sqrt(x.amount/(all[0]?.amount||1))*100+'%'}}/></button>)}</div>
        <small>颜色为日涨跌，底线按成交额平方根缩放。</small>
      </div>
      {active?<Inspector x={active} data={data} actions={actions}/>:<button onClick={()=>choose(-1)}>当前条件无匹配，清除涨跌区间</button>}
    </div>
  </section>
}

export function Movers({data,industry,actions}:Props){
  const [q,set]=useState(''),[exclude,risk]=useState(false),[ipo,toggle]=useState(false),[sort,order]=useState('涨跌幅');
  const [cell,filter]=useState(''),[symbol,select]=useState(''),[limit,expand]=useState(20);
  const {sample,cells}=useMemo(()=>{
    const sample=data.rows.filter(x=>(!exclude||!x.risk)&&(!ipo||!x.ipo)&&(x.name+x.symbol+x.industry).toUpperCase().includes(q.trim().toUpperCase()));
    const cells:Record<string,Equity[]>={};
    for(const x of sample){
      const id=bucket(x.pct,priceEdges)+'-'+(x.ratio==null?7:bucket(x.ratio,volumeEdges));
      (cells[id]??=[]).push(x);
    }
    return {sample,cells};
  },[data,q,exclude,ipo]);
  const rows=cell?cells[cell]??[]:sample;
  const sides=[rankSide(rows,1,sort),rankSide(rows,-1,sort)];
  const active=rows.find(x=>x.symbol===symbol)??sides[0][0]??sides[1][0]??rows[0];
  const flat=rows.filter(x=>x.pct===0);
  const peak=Math.max(...Object.values(cells).map(x=>x.length),1);
  const scale=Math.max(1,...rows.map(x=>Math.abs(x.pct)));
  const reset=()=>{filter('');select('')};
  const [y,v]=cell.split('-').map(Number);
  return <>
    <section className="op-pane">
      <header><h3>量价分布</h3><small>全样本 {data.rows.length} · 当前 {sample.length} · 缺相对量 {sample.filter(x=>x.ratio==null).length}</small>
        <input className="op-right" value={q} aria-label="搜索榜单" placeholder="名称、代码或行业" onChange={e=>{set(e.target.value);reset()}}/>
        <button aria-pressed={exclude} onClick={()=>{risk(!exclude);reset()}}>排除风险警示</button>
        <button aria-pressed={ipo} onClick={()=>{toggle(!ipo);reset()}}>排除 N / C</button>
      </header>
      <div className="op-split">
        <div className="op-flow">
          <div className="op-density" aria-label="全市场量价分布">
            <small>涨跌 %</small>{ratios.map(r=><small key={r}>{r==='缺量'?r:r+'×'}</small>)}
            {ranges.map((_,k)=>7-k).map(i=><React.Fragment key={i}><small>{ranges[i]}</small>
              {ratios.map((r,j)=>{
                const id=i+'-'+j,n=cells[id]?.length??0;
                return <button key={id} disabled={!n} aria-pressed={cell===id} title={ranges[i]+'% · '+r+' · '+n+' 家'} style={heat((i>=4?1:-1)*Math.log1p(n),Math.log1p(peak))}
                  onClick={()=>{filter(cell===id?'':id);select('')}}>{n||'·'}</button>
              })}
            </React.Fragment>)}
          </div>
          <small>横轴为成交量 ÷ 前四日内有效均量。区间含左端，0~2 含平盘。色深按家数对数缩放。点格子筛选双榜。</small>
          <div className="st-tools"><b>{cell?ranges[y]+'% · '+ratios[v]+(v===7?'':'×'):'全部区间'}</b>
            <span>上涨 {sides[0].length} · 下跌 {sides[1].length} · 平盘 {rows.length-sides[0].length-sides[1].length}</span>
            {cell&&<button onClick={reset}>清除区间 ×</button>}</div>
        </div>
        {active?<Inspector x={active} data={data} actions={actions} industry={industry}/>:<button onClick={()=>{reset();set('');toggle(false);risk(false)}}>没有匹配证券，重置筛选</button>}
      </div>
      {flat.length>0&&<details key={cell+q+exclude+ipo}>
        <summary>平盘 {flat.length} 只 · 点选查看量价</summary>
        <div className="op-tiles st-scroll">{flat.map(x=><button key={x.symbol} onClick={()=>select(x.symbol)} aria-pressed={active===x}>
          <b>{x.name}</b><small>{money(x.amount)} 亿</small></button>)}</div>
      </details>}
      <div className="st-tools"><Segments label="榜单排序" values={['涨跌幅','成交额','相对量']} value={sort} change={order}/>
        {[20,50,100,Infinity].map(n=><button key={n} onClick={()=>expand(n)} aria-pressed={limit===n}>{isFinite(n)?'前 '+n:'全部'}</button>)}
        <small>筛选后重排，涨跌幅并列按成交额、代码排序。AI 读取原始双榜各前 12 只。</small>
      </div>
      <div className="op-split">{sides.map((side,i)=><div key={i}>
        <header><h3>{i?'领跌榜':'领涨榜'}</h3><small>{Math.min(limit,side.length)} / {side.length} 只 · 线长为涨跌幅绝对值</small></header>
        <div className="op-rank st-scroll" key={cell+sort+limit+q+ipo+exclude}>
          {side.slice(0,limit).map((x,k)=><button key={x.symbol} aria-pressed={x===active} onClick={e=>{select(x.symbol);if(e.currentTarget.closest('.op-pane')!.getBoundingClientRect().top< -210)e.currentTarget.closest('.op-pane')!.scrollIntoView()}}>
            <small>{k+1}</small><span><b>{x.name}</b><small>{x.industry} · {x.symbol}</small></span>
            <i><i style={{background:color(x.pct),width:100*Math.abs(x.pct)/scale+'%'}}/></i>
            <Tint n={x.pct}/><small>{money(x.amount)} 亿<br/>{x.ratio==null?'—':x.ratio+'×'}</small></button>)}
          {!side.length&&<small>所选范围内没有{i?'下跌':'上涨'}股票。</small>}
        </div>
      </div>)}</div>
    </section>
  </>
}
