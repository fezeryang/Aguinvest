import type {MinuteSeries} from '../../server/minuteMarket';
export function validMinutes(s:MinuteSeries){
  return Array.isArray(s.bars)&&s.bars.length&&s.bars.every((b,i)=>
    b.date.startsWith(s.tradeDate+' ')&&/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(b.date)&&
    (!i||b.date>s.bars[i-1].date)&&[b.open,b.high,b.low,b.close,b.volumeLots,b.amountCny].every(Number.isFinite)&&
    b.volumeLots>=0&&b.amountCny>=0&&b.low>0&&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close));
}
