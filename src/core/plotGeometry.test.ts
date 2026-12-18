import test from 'node:test';
import assert from 'node:assert/strict';
import {closest,positions,strokes} from './plotGeometry.ts';

test('sparse real minutes use a time axis and only observed points can be selected',()=>{
  const {times,xs}=positions(['13:52','13:53','13:55']);
  assert.deepEqual(xs,[0,1/3,1]);
  const path=strokes([8,10,9],times,xs.map(x=>x*3),v=>v);
  assert.equal(path.line,'M0,8L1,10M3,9');
  assert.equal(path.gaps,'M1,10L3,9');
  assert.equal(closest(xs,.58),1);
  assert.equal(closest(xs,.95),2);
  assert.equal(closest(xs,-1),0);
});
test('market lunch break is compressed and has no fictitious hourly path',()=>{
  const {times,xs}=positions(['11:29','11:30','13:00','13:01']);
  assert.deepEqual(xs,[0,1/3,2/3,1]);
  assert.equal(strokes([1,2,3,4],times,[0,1,2,3],v=>v).gaps,'M1,2L2,3');
});
test('a flat or partially missing series has no invalid SVG coordinates',()=>{
  assert.deepEqual(positions(['12-17']).xs,[.5]);
  const {times,xs}=positions(['a','b','c','d','e']);
  const p=strokes([null,2,NaN,undefined,2],times,xs,v=>v);
  assert.deepEqual(p.points,[1,4]);
  assert.equal(p.gaps,'M0.25,2L1,2');
  assert.equal(p.area,'');
});
test('missing whole sessions keep their space and cannot be mistaken for consecutive closes',()=>{
  const {times,xs}=positions(['12-10','12-11','12-15'],[0,1,3]);
  assert.deepEqual(xs,[0,1/3,1]);
  const path=strokes([2,3,4],times,[0,1,3],v=>v);
  assert.equal(path.line,'M0,2L1,3M3,4');
  assert.equal(path.gaps,'M1,3L3,4');
});
