import test from 'node:test';
import assert from 'node:assert/strict';
import {byNumber,heatColor,pct,treemap} from './boardView.ts';
import {marketReturnBuckets} from './marketReturnBuckets.ts';

test('heatmap partitions wide and compact plots without overlap or area distortion',()=>{
  for(const ratio of [.8,1,2.6,4.1]){
    const data=[120,37,20,16,12,5,4,2,2,0,-2,NaN];
    const mapped=treemap(data,n=>n,ratio);
    assert.equal(mapped.length,9);
    const total=mapped.reduce((sum,r)=>sum+r.item,0);
    for(const [i,r] of mapped.entries()){
      assert.ok(r.w>0&&r.h>0&&r.x>=0&&r.y>=0&&r.x+r.w<100.00001&&r.y+r.h<100.00001);
      assert.ok(Math.abs(r.w*r.h/10000-r.item/total)<1e-8);
      for(const p of mapped.slice(0,i)){
        assert.ok(Math.min(p.x+p.w,r.x+r.w)-Math.max(p.x,r.x)<1e-8||
          Math.min(p.y+p.h,r.y+r.h)-Math.max(p.y,r.y)<1e-8);
      }
    }
  }
  assert.deepEqual(treemap([],()=>1,1),[]);
});
test('heatmap uses symmetric sign bands and keeps absent values last in both sort directions',()=>{
  assert.equal(pct(-.001),'-0.0010%');
  assert.equal(pct(0),'0.00%');
  assert.equal(pct(null),'—');
  assert.equal(heatColor(null),heatColor(0));
  for(const [i,x] of [.01,.3,.8,1.5,2.5].entries()){
    assert.equal(heatColor(x),'var(--map-up-'+(i+1)+')');
    assert.equal(heatColor(-x),'var(--map-down-'+(i+1)+')');
  }
  for(const desc of [true,false]){
    const result=[null,-1,0,2,null].sort(byNumber(n=>n,desc));
    assert.deepEqual(result,desc?[2,0,-1,null,null]:[-1,0,2,null,null]);
  }
});
test('market breadth selection has a single exact interval at every boundary',()=>{
  for(const x of [-8,-7,-5,-3,-1,-.1,0,.1,1,3,5,7,8]){
    const hits=marketReturnBuckets.filter(b=>b.test(x));
    assert.equal(hits.length,1);
    assert.equal(hits[0].tone,x>0?'up':x<0?'down':'flat');
  }
  assert.equal(marketReturnBuckets.find(b=>b.test(-1))?.id,'drop_1_3');
  assert.equal(marketReturnBuckets.find(b=>b.test(7))?.id,'rise_gt7');
});
