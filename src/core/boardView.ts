import type {MarketSectorStructureSnapshot, SectorStructureItem} from '../domain/types';
import type {LivePacket} from '../server/liveMarket';

type LiveBoard=NonNullable<LivePacket['board']>;
export type BoardData=LiveBoard|MarketSectorStructureSnapshot;
export type Sector=LiveBoard['allSectors'][number]|SectorStructureItem;
export type Mover=Sector['topGainers'][number];
export type Period=1|3|5;
export const pct=(n?:number|null)=>{
  if(n==null||!Number.isFinite(n))return '—';
  if(n!==0&&Math.abs(n)<.00005)return n<0?'微跌':'微涨';
  return (n>0?'+':'')+n.toFixed(n!==0&&Math.abs(n)<.005?4:2)+'%';
};
export const amount=(n?:number|null)=>n==null||!Number.isFinite(n)?'—':(n/1e8).toLocaleString('zh-CN',{maximumFractionDigits:1});
export const tone=(n?:number|null)=>!n?'var(--muted)':n>0?'var(--up)':'var(--down)';
export const sectorChange=(s:Sector,p:Period)=>p===1?s.avgPctChg:p===3?s.threeDayAvgPctChg:'fiveDayAvgPctChg' in s?s.fiveDayAvgPctChg:null;
export const moveChange=(s:Mover,p:Period)=>p===1?s.pctChg:'threeDayPctChg' in s?p===3?s.threeDayPctChg:s.fiveDayPctChg:null;
export const advance=(s:Sector)=>100*s.advancingCount/s.stockCount;
export const members=(s:Sector):Mover[]=>[...s.topGainers,...s.topLosers];
export const heatColor=(value:number|null)=>{
  if(!value||!Number.isFinite(value))return 'var(--map-flat)';
  const n=Math.abs(value);
  return `var(--map-${value>0?'up':'down'}-${n<.3?1:n<.8?2:n<1.5?3:n<2.5?4:5})`;
};
// Missing observations sort last in both directions.
export function byNumber<T>(read:(item:T)=>number|null,desc:boolean){
  return (a:T,b:T)=>{
    const x=read(a),y=read(b);
    if(x===null||y===null)return Number(x===null)-Number(y===null);
    return desc?y-x:x-y;
  };
}

type Cell<T>={item:T;x:number;y:number;w:number;h:number};
// Squarify contiguous strips using the actual pixel aspect ratio of the plot.
// The area of every rectangle stays proportional to its weight.
export function treemap<T>(items:T[],weight:(s:T)=>number,ratio:number):Cell<T>[]{
  const rows=items.map(item=>({item,size:weight(item)})).filter(r=>Number.isFinite(r.size)&&r.size>0)
    .sort((a,b)=>b.size-a.size);
  const total=rows.reduce((sum,r)=>sum+r.size,0);
  const result:Cell<T>[]=[];
  if(!total||ratio<=0)return result;
  for(const r of rows)r.size*=ratio/total;
  let x=0,y=0,w=ratio,h=1;
  for(let i=0;i<rows.length;){
    const vertical=w>=h,short=Math.min(w,h);
    const worst=(sum:number,min:number)=>Math.max(short**2*rows[i].size/sum**2,sum**2/(short**2*min));
    let j=i+1,sum=rows[i].size;
    while(j<rows.length&&worst(sum+rows[j].size,rows[j].size)<=worst(sum,rows[j-1].size)){
      sum+=rows[j++].size;
    }
    const thickness=sum/short;
    let offset=0;
    for(let k=i;k<j;k++){
      const length=rows[k].size/thickness;
      result.push({item:rows[k].item,x:100*(x+(vertical?0:offset))/ratio,y:100*(y+(vertical?offset:0)),
        w:100*(vertical?thickness:length)/ratio,h:100*(vertical?length:thickness)});
      offset+=length;
    }
    if(vertical){x+=thickness;w-=thickness}else{y+=thickness;h-=thickness}
    i=j;
  }
  return result;
}
