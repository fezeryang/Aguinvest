import type {Unit} from './strategyPublication.ts';
export function localPlans(units:Unit[]){
  const groups=['样本均值','行业广度','成交梯队','上涨样本','下跌样本','组合轮动','前排量能','同业承接','低位反弹','强势持续','分化强度','波动幅度'];
  return {plans:units.map((x,i)=>({subject:x.subject,primary:x.tests[0].label,rival:x.tests[1].label,
    mechanism:'若'+groups[i]+'受极端样本扰动，则中位表现可能与整体均值背离。',
    alternative:'若'+groups[i]+'反映的是普遍修复，则其他样本可能同步改善。'}))};
}
