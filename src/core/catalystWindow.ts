import type {Driver} from './strategyThemes';
export function catalystWindow(e:Driver,dates:string[],asOf:string){
  const time=(v:string)=>Date.parse(v.length===10?v+'T00:00:00+08:00':v);
  const available=time(e.available),published=time(e.published),start=time(dates[0]??'');
  const unknown=!Number.isFinite(available+published+start+time(asOf))||available>time(asOf)||published>available||
    e.published.length===10||e.available.length===10||(published+28800000)%86400000===0;
  const old=published<start||available<start;
  const index=dates.findIndex(x=>available<Date.parse(x+'T15:00:00+08:00'));
  const status=unknown?'时间待核':old?'窗口前':index<0?'待收盘':'可对照';
  return {status,index:status==='可对照'?index:-1};
}
