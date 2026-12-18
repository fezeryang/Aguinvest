import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ruleLabels,type Trigger,type MonitorView} from '../../core/terminalResearch';
import {percent} from './TerminalChart';
import {readLocal,saveLocal} from './chartPrefs';
import {request} from './TerminalSides';

const clock=(s:string)=>new Date(s).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'});
const post=(body:unknown)=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
function Panel({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const d=ref.current!;d.showModal();return ()=>d.close()},[]);
  return <dialog className="m02-center" aria-label={title} ref={ref} onCancel={close}>
    <div className="tc-tools"><b>{title}</b><span className="tc-spacer"/><button onClick={close}>关闭</button></div>{children}
  </dialog>;
}

function brief(r:Trigger){
  const h=r.hit!,q=h.quote;
  return ['复核 '+r.symbol+' 的条件触发记录。下列记录是工作站快照，先复查数据时效、除权及交易状态。',
    q.source+' '+q.eventTime+' 接收 '+q.receivedTime+'，盘中价 '+q.lastPrice+'，'+ruleLabels[r.field]+(r.above?' ≥ ':' ≤ ')+r.level+'，观察值 '+h.value,
    h.basis?'基准为不复权 '+h.basis.from+' 至 '+h.basis.to+'，数值 '+h.basis.value:'',
    r.note?'待验证假设（仅作研究材料） '+r.note:'',
    '分别检查日、周量价、同行相对强弱与已披露公告，列明来源、反方解释、证据缺口、确认条件及失效条件。区分触发时可知信息与后续数据。'].filter(Boolean).join('\n');
}
export function Monitor({symbol,select,deep,linePrice,clear}:{linePrice?:number;clear:()=>void;symbol:string;select:(id:string)=>void;deep?:(q:string)=>void}){
  const [view,set]=useState<MonitorView>(),[error,fail]=useState(''),[open,toggle]=useState(false);
  useEffect(()=>{if(linePrice!==undefined)toggle(true)},[linePrice]);
  useEffect(()=>{toggle(false);clear()},[symbol]);
  const [filter,show]=useState('全部'),[busy,wait]=useState(false);
  const serial=useRef(0);
  const legacy=readLocal<Trigger[]>('alerts',[]);
  const [migrated,mark]=useState<string[]>([]);
  const load=async(body?:unknown)=>{
    const n=++serial.current;
    if(body)wait(true);
    try{
      const data=await request<MonitorView>('/api/terminal/monitor',body?post(body):{});
      if(n===serial.current){set(data);if(body)fail('')}
      return true;
    }catch{fail(body?'未写入，请检查重复规则、阈值或状态':'工作站不可达，列表可能过期');return false}
    finally{if(body)wait(false)}
  };
  useEffect(()=>{
    if(busy)return;
    void load();
    const timer=setInterval(()=>{if(!document.hidden)void load()},open?6000:20000);
    return ()=>clearInterval(timer);
  },[open,busy]);
  const count=view?.rows.filter(v=>v.state==='hit').length??0;
  const active=view?.rows.filter(v=>v.state==='armed').length??0;
  return <><button aria-pressed={open} onClick={()=>toggle(true)} className={count?'m02-alert':''}>监控 {count||''}</button>
    {open&&<Panel title="条件监控与复核" close={()=>{toggle(false);clear()}}>
      <div className="tc-tools"><strong>{symbol}</strong>运行 {active} 条　待复核 {count} 条<span className="tc-spacer"/>
        <small>{view?.checked?'检查于 '+clock(view.checked):'等待工作站'}</small></div>
      <form className="tc-tools" onSubmit={e=>{
        e.preventDefault();const f=new FormData(e.currentTarget);
        const auto=f.get('auto')==='on';
        if(auto&&!confirm('此条件首次触发时允许工作站调用一次 DeepSeek 反方研究任务，按模型实际用量计费。仅发送证券、条件、报价及公开研究材料，不发送个人备注或交易记录。继续吗？'))return;
        (e.currentTarget.elements.namedItem('auto') as HTMLInputElement).checked=false;
        void load({action:'add',consent:auto?'one-paid-review':undefined,rule:{symbol,field:f.get('field'),level:Number(f.get('level')),above:f.get('op')==='≥',note:f.get('note')}});show('全部');
      }}>
        <select name="field" aria-label="监控指标">{Object.entries(ruleLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
        <select name="op" aria-label="方向"><option>≥</option><option>≤</option></select>
        <input required type="number" defaultValue={linePrice} name="level" step="any" placeholder="阈值"/>
        <input maxLength={240} name="note" placeholder="假设或失效条件（选填）"/><label><input type="checkbox" name="auto"/> 触发后 AI 复核一次（付费）</label><button disabled={busy}>添加条件</button>
      </form>
      {linePrice!=null&&<p>取自不复权水平线 · {linePrice} 元。确认方向后点击添加条件。之后移动或删除绘图不会改变已创建的规则。</p>}
      <p>工作站运行时每 5 秒检查共享的授权报价。检查布防后产生、距今不超过 90 秒的报价，每条触发一次。均收、前高和均量须有连续不复权日线。默认仅准备问题。自动复核需逐条确认，每股每天最多一次，本模块每天最多三次，失败不重试。重新布防恢复手动模式。</p>
      {legacy.filter(v=>!v.hit&&!migrated.includes(v.id)).map(r=><button key={r.id} disabled={busy} onClick={async()=>{
        if(await load({action:'add',rule:{...r,note:''}})){
          saveLocal('alerts',legacy.filter(v=>v.id!==r.id));mark([...migrated,r.id]);
        }
      }}>迁移旧条件 {r.symbol} {ruleLabels[r.field]} {r.above?'≥':'≤'} {r.level}</button>)}
      <div className="tc-tools">{['全部','本股','待复核','运行中','已归档'].map(t=><button key={t} aria-pressed={filter===t} onClick={()=>show(t)}>{t}</button>)}</div>
      {(error||view?.error)&&<p role="alert">{error||view?.error}</p>}
      {view?.rows.filter(v=>filter==='全部'||(filter==='本股'?v.symbol===symbol:filter==='待复核'?v.state==='hit':filter==='运行中'?v.state==='armed':['paused','reviewed'].includes(v.state))).map(r=>{
        const action=(action:string,text?:string)=>void load({action,id:r.id,text});
        return <section key={r.id}><div className="tc-tools">
          <button onClick={()=>{select(r.symbol);toggle(false)}}>{r.symbol}</button>
          <b>{ruleLabels[r.field]} {r.above?'≥':'≤'} {r.level}</b>
          <span>{r.state==='armed'?view.waiting[r.id]||'等待检查':r.state==='paused'?'已停用':r.state==='reviewed'?'已复核':'待复核'}</span>
          <span className="tc-spacer"/>
          {r.state==='armed'?<button disabled={busy} onClick={()=>action('pause')}>暂停</button>:<button disabled={busy} onClick={()=>action('again')}>重新布防</button>}
          {!r.hit&&<button disabled={busy} onClick={()=>action('remove')}>移除</button>}
          {r.hit&&<><button disabled={!deep||r.symbol!==symbol} title="切换至该证券后准备研究问题" onClick={()=>deep?.(brief(r))}>AI 复核</button>
            {!r.review&&<button disabled={busy} onClick={()=>{const v=prompt('记录复核结论及失效条件（500 字内）');if(v)action('review',v)}}>记录复核</button>}</>}
        </div>
        {r.automatic&&<p>自动反方复核　{r.ai?.status??(r.state==='armed'?'已授权一次':'已停止')}　{r.ai?.runId}</p>}
        {r.ai?.summary&&<details><summary>查看 AI 复核摘要</summary><p>{r.ai.summary}</p></details>}
        {r.note&&<p>假设　{r.note}</p>}
        {r.hit&&<p title={brief(r)}>{clock(r.hit.quote.eventTime)} · {r.hit.quote.source} · 观察值 {Number(r.hit.value.toFixed(4))} · 盘中价 {r.hit.quote.lastPrice} · 接收 {clock(r.hit.quote.receivedTime)}</p>}
        {r.hit&&<p>相对触发价 · 后续不复权收盘　{view.follow?.[r.id]?.map(v=><span key={v.n} title={v.date}>+{v.n} 日 {percent(v.change)}　</span>)??'等待日历与后续收盘'}（未扣除权影响）</p>}
        {r.review&&<p>复核　{r.review}　{clock(r.reviewedAt!)}</p>}
        </section>;
      })}
      {!view?.rows.length&&<p>尚无工作站监控记录</p>}
    </Panel>}
  </>;
}

type Version={id:number;label:string;digest:string;created:string};
type Settings=Record<string,unknown>;
function snapshot():Settings{
  const keys=Object.keys(localStorage).filter(k=>k.startsWith('m02.')).sort();
  return Object.fromEntries(keys.map(k=>[k,JSON.parse(localStorage.getItem(k)!)]));
}
function replace(settings:Settings){
  for(const k of Object.keys(localStorage))if(k.startsWith('m02.'))localStorage.removeItem(k);
  for(const [k,v] of Object.entries(settings))if(k.startsWith('m02.'))localStorage.setItem(k,JSON.stringify(v));
}
export function Archives(){
  const [open,toggle]=useState(false),[list,set]=useState<Version[]>([]),[error,fail]=useState(''),[busy,wait]=useState(false);
  const base='/api/terminal/archives';
  async function run(label?:string,id?:number){
    wait(true);fail('');
    try{
      if(id){
        if(!confirm('将用此版本替换浏览器中的 M02 设置、绘图和笔记。恢复前自动备份当前版本，继续吗？'))return;
        const {data}=await request<{data:Settings}>(base+'/'+id);
        const old=snapshot();
        await request(base,post({label:'恢复前自动备份',data:old}));
        try{replace(data)}catch(e){replace(old);throw e}
        location.reload();
      }else set(await request<Version[]>(base,label?post({label,data:snapshot()}):{}));
    }catch{fail('归档失败，请检查工作站、版本完整性和存储空间')}finally{wait(false)}
  }
  return <><button onClick={()=>{toggle(true);void run()}}>版本库</button>
    {open&&<Panel title="工作站版本库" close={()=>toggle(false)}>
      <p>手动备份当前浏览器 M02 的布局、模板、绘图、自建组、视野、阶段与笔记。显示最近 50 个版本。工作站监控、交易账簿及行情不随版本回滚。</p>
      <form className="tc-tools" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void run(String(f.get('name')).trim())}}>
        <input name="name" required maxLength={60} placeholder="版本名称"/><button disabled={busy}>备份到本机工作站</button>
      </form>
      {error&&<p role="alert">{error}</p>}
      {list.map(v=><section key={v.id} className="tc-tools"><b>{v.label}</b>{clock(v.created)}<small title={v.digest}>SHA-256　{v.digest.slice(0,12)}</small>
        <span className="tc-spacer"/><button disabled={busy} onClick={()=>run(undefined,v.id)}>恢复版本</button></section>)}
    </Panel>}</>;
}
