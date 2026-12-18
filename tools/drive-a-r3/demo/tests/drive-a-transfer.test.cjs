'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const A=require('../dist/drive-a.js'),T=require('../dist/drive-a-transfer.js');
const targets=[70,100,100,10,20,7.5,380,12,93.33,2800,42,1,5,600,150];
function sample(){
  const values=new Map([[0x3000,3],[0x8000,0],[0xf002,0],[0xf100,2],[0xf00b,0],[0xf00d,0],[0xf00e,0],[0xf013,1],[0xf016,2],
    [0xf008,1000],[0xf00a,24000],[0xf00c,24000],[0xf011,50],[0xf012,50],[0xf101,75],[0xf102,360],[0xf103,1580],[0xf104,10000],
    [0xf105,2900],[0xa916,200],[0xa91c,0],[0xa91d,10],[0xa918,6000],[0xf617,120]]);
  return {values,samples:new Map()};
}
function mock(run,hook=()=>{}){
  const data=new Map(run.values),writes=[];
  function exchange(q){
    const a=q[2]*256+q[3];
    assert.equal(A.crc(q),0);assert.equal(q[0],1);
    if(q[1]===6){
      assert.ok(a<4096);writes.push(a);data.set(a|0xf000,q[4]*256+q[5]);
      return hook(q,data,writes)??q;
    }
    assert.equal(q[1],3);assert.equal(q[4]*256+q[5],1);
    const r=hook(q,data,writes),n=data.get(a);
    assert.ok(Number.isInteger(n));
    return r??A.frame(1,3,2,n>>8,n&255);
  }
  return {data,writes,exchange};
}
test('RAM differences, read each, final audit, zero writes on second pass',async()=>{
  const run=sample(),bus=mock(run);
  const result=await T.execute(run,targets,null,bus.exchange);
  assert.ok(result.ok,result.error);
  assert.deepEqual(bus.writes,[0x102,0x103,0x104,0x105,8,17,18,12,10]);
  assert.equal(result.immediate.get(0xf104),9333);
  assert.equal(result.actual.size,24);
  assert.equal(result.actual.get(0xa91c),0);
  assert.equal(run.values.get(0xf104),10000);
  const again=await T.execute({...run,values:result.actual},targets,null,bus.exchange);
  assert.ok(again.ok);assert.equal(again.sent.length,0);assert.equal(bus.writes.length,9);
});
test('guard changes, invalid XML values, forbidden groups and precision stop before transmission',async()=>{
  let calls=0;
  const denied=()=>{calls++;};
  for(const [a,v] of [[0xf016,1],[0xf013,3],[0xf002,2],[0x3000,1],[0x8000,1],[0xa91c,1],[0xf100,0],[0xf00b,undefined]]){
    const run=sample();run.values.set(a,v);
    await assert.rejects(T.execute(run,targets,null,denied));
  }
  for(const addr of [0xa91c,0xa916,0xf617,0xf002,0x3000,0xf00a])
    await assert.rejects(T.execute(sample(),targets,[addr],denied));
  await assert.rejects(T.execute(sample(),targets.slice(1),null,denied));
  assert.equal(calls,0);
});
test('increase ceilings first and preserve unselected values',async()=>{
  const run=sample();
  for(const a of [0xf00a,0xf00c,0xf104])run.values.set(a,6000);
  const bus=mock(run),out=await T.execute(run,targets,[0xf00c,0xf008,0xf00a],bus.exchange);
  assert.ok(out.ok);assert.deepEqual(bus.writes,[10,12,8]);assert.equal(out.actual.get(0xf104),6000);
});
test('pre-read drift stops before writing',async()=>{
  const run=sample(),bus=mock(run);bus.data.set(0xf103,1500);
  const out=await T.execute(run,targets,null,bus.exchange);
  assert.match(out.error,/F1-03 整组预读不一致/);assert.equal(bus.writes.length,0);
});
test('timeout, CRC error, bad echo and false success never trigger another write',async()=>{
  for(const type of ['timeout','crc','echo','readback']){
    const run=sample(),bus=mock(run,(q,data)=>{
      if(q[1]!==6)return;
      if(type==='timeout')throw Error('超时');
      if(type==='crc')return Uint8Array.from([...q.slice(0,7),q[7]^1]);
      if(type==='echo')return A.frame(1,6,1,2,0,1);
      data.set(0xf102,360);
    });
    const out=await T.execute(run,targets,null,bus.exchange);
    assert.equal(out.ok,false);assert.deepEqual(bus.writes,[0x102]);
    assert.match(out.error,/超时|CRC|回显|逐项回读不一致/);
  }
});
test('final verification catches a side effect on an audit-only field',async()=>{
  const run=sample(),bus=mock(run,(q,data)=>{if(q[1]===6)data.set(0xf617,150);});
  const out=await T.execute(run,targets,[0xf103],bus.exchange);
  assert.match(out.error,/F6-23 整组复核不一致/);
  assert.equal(out.ok,false);assert.equal(out.immediate.size,1);
});
test('cancellation stops the queue without resending',async()=>{
  const run=sample(),bus=mock(run),controller=new AbortController();
  const out=await T.execute(run,targets,null,bus.exchange,{signal:controller.signal,onStep:(_,n)=>{if(n===1)controller.abort();}});
  assert.equal(out.ok,false);assert.match(out.error,/取消/);assert.equal(bus.writes.length,1);
});
