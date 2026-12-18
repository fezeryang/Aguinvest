import type {Equity} from './opportunity';
type Day={symbol:string;close:number;preClose:number;high:number;low:number;volumeLots:number;amountCny:number};
export type RepairArchive={snapshotId:string;dates:string[];daily:Record<string,Day[]>};
export function repairSeries(archive:RepairArchive,x:Equity,dates:string[],window:number){
  const days=archive.dates.slice(-window);
  if(days.length!==window||days.slice(-dates.length).join()!==dates.join())return null;
  let factor=1,peak=0;
  const points=[];
  for(const [i,date] of days.entries()){
    const hits=archive.daily[date]?.filter(v=>v.symbol===x.symbol);
    if(hits?.length!==1)return null;
    const d=hits[0],k=i+dates.length-days.length;
    const ref=x.days[k];
    if(k>=0&&(!ref||ref.close!==d.close||ref.pre!==d.preClose||ref.high!==d.high||ref.low!==d.low||
      ref.volume!==d.volumeLots||Math.abs(ref.amount-d.amountCny)>.01))return null;
    if(!(d.preClose>0&&d.close>0&&d.high>=d.close&&d.low>0&&d.low<=d.close))return null;
    const high=factor*d.high/d.preClose;
    factor*=d.close/d.preClose;
    peak=Math.max(peak,high);
    points.push({date,drawdown:100*(factor/peak-1),change:100*(factor-1),high});
  }
  const peakIndex=points.findIndex(p=>p.high===peak);
  const worst=points.reduce((a,b)=>a.drawdown<b.drawdown?a:b);
  return {points,peakIndex,worst};
}
