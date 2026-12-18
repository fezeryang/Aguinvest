import {useState,useEffect} from 'react';
import type {Study} from '../../core/terminalStudies';

export function readLocal<T>(key:string,value:T):T{
  try{return JSON.parse(localStorage.getItem('m02.'+key)??'null')??value}catch{return value}
}
export function saveLocal(key:string,value:unknown){
  try{localStorage.setItem('m02.'+key,JSON.stringify(value))}
  catch{window.dispatchEvent(new Event('m02-store-error'))}
}
export function useSaved<T>(key:string,initial:T){
  const [state,set]=useState<T>(()=>readLocal(key,initial));
  useEffect(()=>saveLocal(key,state),[key,state]);
  return [state,set] as const;
}
export const defaults={
  kind:'K 线',axis:'普通',flow:'成交量',study:'关闭' as Study,n:14,ema:0,color:'#368df5',width:2 as 1|2|3,
  opacity:90,volumeHeight:22,events:'公告',favorites:[] as string[],
};
export type Style=typeof defaults&{periods?:number[];bands?:number;deviation?:number;fast?:number;slow?:number;signal?:number};
export type Point={date:string;price:number};
export type Sketch={id:string;kind:string;a:Point;b:Point;label:string;locked?:boolean;hidden?:boolean};
export type ChartEvent={date:string;title:string;kind:string};
export type Link={id:string;date?:string;from?:string;to?:string};
export type LinkBus={listeners:Set<(msg:Link)=>void>;cursor:boolean;range:boolean;current?:Link};
