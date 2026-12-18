export type Sample=number|null|undefined;
export function valid(x:Sample):x is number{return x!=null&&Number.isFinite(x)}
const minute=(label:string)=>Number(label.slice(0,2))*60+Number(label.slice(3));

// Use actual time intervals with the lunch break compressed to one step.
// Gaps are separate strokes, never a synthetic quote or an interactive node.
export function positions(labels:string[],sourceIndices?:number[]){
  const intraday=labels.every(s=>/^\d\d:\d\d$/.test(s));
  const times=intraday?labels.map(minute):sourceIndices??labels.map((_,i)=>i);
  const coords=times.map(t=>intraday&&t>=780?t-89:t);
  const span=coords.at(-1)!-coords[0];
  const xs=coords.map(c=>span?(c-coords[0])/span:.5);
  return {xs,times,intraday};
}
export function strokes(values:Sample[],times:number[],xs:number[],y:(v:number)=>number){
  let line='',gaps='',prev=-1;
  const points:number[]=[];
  values.forEach((v,i)=>{
    if(!valid(v))return;
    points.push(i);
    const to=xs[i]+','+y(v);
    if(prev<0)line+='M'+to;
    else{
      const from=xs[prev]+','+y(values[prev]!);
      if(times[i]-times[prev]===1&&i===prev+1){
        line+='L'+to;
      }else{
        line+='M'+to;
        gaps+='M'+from+'L'+to;
      }
    }
    prev=i;
  });
  const area=points.length>1&&!gaps?line+'V100H'+xs[points[0]]+'Z':'';
  return {line,gaps,points,area};
}
export function closest(xs:number[],fraction:number){
  let index=0;
  for(let i=1;i<xs.length;i++)if(Math.abs(xs[i]-fraction)<Math.abs(xs[index]-fraction))index=i;
  return index;
}
