'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const A=require('../dist/drive-a.js');
test('F1-00 through F1-05: full reply required, 7.5 kW scaling, no fabricated fields',()=>{
  const q=A.motorRequest(1),r=A.simulator(1)(q);
  assert.equal(A.hex(q),'01 03 F1 00 00 06 F7 34');
  const {values}=A.observe([...q,...r],1);
  const m=new Map(values.map((value,i)=>[0xf100+i,{value,at:1}]));
  assert.deepEqual(A.motorFields(m,Date.now(),Infinity,true).map(x=>x.display),['永磁同步电机','7.5 kW','360 V','15.80 A','100.00 Hz','2900 rpm']);
  assert.match(A.motorFields(m)[4].display,/倍率待核/);
  assert.ok(A.motorFields(m,30100,30000).every(x=>x.raw===null));
  assert.equal(A.motorFields(new Map([[0xf101,m.get(0xf101)]])).filter(x=>x.raw!==null).length,1);
  assert.throws(()=>A.observe([...q,...A.frame(1,3,2,0,75)],1));
  assert.throws(()=>A.observe([...q,...A.frame(1,0x83,2)],1),/异常码 2/);
  assert.throws(()=>A.observe([...q,...r],2));
  r[5]^=1;assert.throws(()=>A.observe([...q,...r],1),/CRC/);
});
test('81 manual entries, decimal suffixes, ambiguous codes and conditional scales',()=>{
  const c=A.catalog;
  assert.equal(c.rows.length,81);
  assert.equal(new Set(c.rows.map(r=>r.code)).size,81);
  assert.equal(c.byAddress.size,76);
  assert.equal(c.byAddress.get(0xfd0a).ram,0x0d0a);
  assert.equal(c.byAddress.get(0xa91b).code,'A9-27');
  assert.equal(c.byAddress.get(0xa91b).ram,null);
  assert.equal(c.describe(0xa91b,1),'通用模式');
  assert.equal(c.describe(0xa900,30),'3.0 bar');
  assert.equal(c.describe(0xf101,75),'7.5 kW');
  assert.equal(c.describe(0xf008,5000,undefined,'sim'),'50.00 Hz');
  assert.match(c.describe(0xf008,1000),/倍率待核/);
  assert.equal(c.describe(0xf008,1000,undefined,1),'≈ 100.0 Hz');
  assert.equal(c.describe(0xf104,1000,undefined,2),'≈ 10.00 Hz');
  assert.match(c.describe(0xa918,6000),/原值 6000 · 待核/);
  assert.equal(c.describe(0xf103,1700),'17.00 A');
  assert.match(c.describe(0xf002,3),/待核实/);
  assert.equal(c.describe(0xf011,30),'原值 30');
  assert.equal(c.describe(0xf011,30,1),'3.0 s');
  assert.equal(c.describe(0xf011,30,2),'0.30 s');
  assert.equal(c.csv().trim().split('\n').length,82);
});
test('R3 F1-01 simulated write matches logged frame and enforces limits',()=>{
  assert.equal(A.hex(A.request(1,0xf101,75)),'01 06 01 01 00 4B 99 C1');
  for(const [a,v] of [[0xf002,3],[0xf101,0],[0xf101,10001],[0xf008,24001],[0xa91b,1],[0xfd02,2]])
    assert.throws(()=>A.request(1,a,v));
});
require('../dist/drive-a-sample.js');
globalThis.DriveA=A;
require('../dist/drive-a-serial.js');
test('active COM7 review checks frames, delay, raw data, chronology and agreement',()=>{
  const head='Time,Pass,Address,TX,DelayMs,RX,Status,Raw\n';
  const line='2026-12-15 23:09:12.380,1,F016H,01-03-F0-16-00-01-56-CE,31,01-03-02-00-01-79-84,OK,1';
  const row=line.replace('12.380','13.381');
  const pairs=r=>A.parseLog(head+line+'\n'+r);
  assert.ok(pairs(row).every(g=>g.stable));
  for(const s of [row.replace('79-84','79-85'),row.replace(',31,',',121,'),row.replace('OK,1','OK,2'),row.replace('01-79-84','00-B8-44').replace('OK,1','OK,0')])
    assert.ok(pairs(s).every(g=>!g.stable));
  assert.throws(()=>pairs(line));
  assert.throws(()=>pairs(row.replace('F016H','F006H')));
  const points=new Map([[0xf104,{at:80,value:1000}],[0xf016,{at:10,value:1}]]);
  assert.match(A.motorFields(points,90,50)[4].display,/倍率待核/);
  assert.equal(A.motorFields(points,90,100)[4].display,'≈ 100.0 Hz');
});
test('manual frames for station 01 and F0-08',()=>{
  assert.equal(A.hex(A.request(1,0xf008)),'01 03 F0 08 00 01 36 C8');
  assert.equal(A.hex(A.request(1,0xf008,5000,'eeprom')),'01 06 F0 08 13 88 36 5E');
  assert.equal(A.hex(A.request(1,0xf008,5000)),'01 06 00 08 13 88 05 5E');
  assert.equal(A.decode(A.request(1,0xf008),[1,3,2,19,136,181,18]),5000);
});
test('R3 simulated RAM transaction matches desktop trace and replay order',async()=>{
  const sim=A.simulator(1),lines=[];
  await A.configure(q=>{
    const r=sim(q);
    for(const [dir,bytes] of [['TX',q],['RX',r]])
      lines.push('[22:06:39.508] '+dir+' '+A.hex(bytes).replaceAll(' ','-'));
    return r;
  },1,0xf008,5000);
  const expected=['01-03-F0-08-00-01-36-C8','01-03-02-00-00-B8-44','01-06-00-08-13-88-05-5E','01-06-00-08-13-88-05-5E','01-03-F0-08-00-01-36-C8','01-03-02-13-88-B5-12'];
  assert.deepEqual(lines.map(x=>x.split(' ').pop()),expected);
  for(const order of [lines,lines.slice().reverse()]){
    const groups=A.parseLog(order.join('\n'));
    assert.deepEqual(groups.map(g=>A.decode(g.bytes.slice(0,8),g.bytes.slice(8))),[0,5000,5000]);
  }
});
test('field sample pairs only adjacent CRC-valid requests and responses',()=>{
  const g=A.parseLog(DriveASample);
  assert.equal(g.length,82);
  const pairs=g.flatMap(x=>{try{return [A.observe(x.bytes,1)]}catch{return []}});
  assert.equal(pairs.length,13);
  assert.deepEqual(pairs.find(x=>x.address===0x1001&&x.values).values,[0,5672,0,0,0]);
  // The following live sample had a damaged current word. Reject the entire block.
  const noisy=Buffer.from('010310010005d0c901030a000016390000800000000c93','hex');
  assert.throws(()=>A.observe(noisy,1),/CRC/);
  for(const [a,v] of [[0x3000,3],[0x8000,0],[0x1002,5676]])assert.ok(pairs.some(p=>p.address===a&&p.value===v));
  assert.equal(A.format(0x1002,5676,A.config()),'567.6 V');
  assert.equal(A.format(0x1004,70,A.config()),'70');
  assert.equal(A.format(0x1004,70,A.config({amps:0.01})),'0.70 A');
  assert.throws(()=>A.parseLog('invalid'));
});
test('reject broadcast, out-of-range values and commands',()=>{
  for(const id of [0,248,1.5])assert.throws(()=>A.request(id,0x1002));
  for(const v of [-1,65536,1.5,NaN])assert.throws(()=>A.request(1,0xf008,v));
  for(const a of [0x1001,0x2000,0x1000])assert.throws(()=>A.request(1,a,5));
  assert.throws(()=>A.config({baudRate:1}));
});
test('bad CRC, exception, mismatched station, missing or surplus response',()=>{
  const q=A.request(1,0x3000),r=A.frame(1,3,2,0,3);
  assert.throws(()=>A.observe([...q,...r],2));
  assert.throws(()=>A.observe([...q,...r,...r],1));
  assert.throws(()=>A.observe([...q],1));
  assert.throws(()=>A.decode(q,A.frame(1,0x83,2)),/异常码 2/);
  r[3]^=1;assert.throws(()=>A.decode(q,r),/CRC/);
});
test('parameter pre-read, write, verify, unchanged value skips write',async()=>{
  const sim=A.simulator(1), sent=[];
  const exchange=q=>{sent.push(q[1]);return sim(q)};
  assert.equal(await A.configure(exchange,1,0xf008,5000),0);
  assert.equal(await A.configure(exchange,1,0xf008,5000),5000);
  assert.deepEqual(sent,[3,6,3,3]);
});
test('lost write echo, wrong echo, wrong readback are never retried',async()=>{
  for(const reply of [null,A.request(1,0xf008,999),'echo']){
    let writes=0;
    await assert.rejects(A.configure(q=>{
      if(q[1]===3)return A.frame(1,3,2,0,1);
      writes++;return reply==='echo'?q:reply;
    },1,0xf008,5000),/待核实/);
    assert.equal(writes,1);
  }
});
function fake(){
  let input;
  const sent=[];
  const port={open:async()=>{},close:async()=>{},
    readable:new ReadableStream({start(c){input=c}}),
    writable:new WritableStream({write(q){sent.push(q);input.enqueue(A.frame(1,3,2,0,3));}})};
  return {port,input,sent};
}
test('passive serial joins fragmented reads and transmits nothing',async()=>{
  const {port,input,sent}=fake(),seen=[];
  const s=new DriveASerial(port,A.config(),b=>seen.push(A.observe(b,1)),assert.fail);
  await s.open();assert.equal(s.queueMotorRead(),false);
  const q=A.request(1,0x3000);
  input.enqueue(q.slice(0,2));input.enqueue(q.slice(2));input.enqueue(A.frame(1,3,2,0,3));
  await new Promise(r=>setTimeout(r,200));await s.close();
  assert.equal(seen[0].value,3);assert.equal(sent.length,0);
});
test('exclusive reader queues one six-word request between polls without overlap',async()=>{
  const {port,input,sent}=fake(),seen=[],device=A.simulator(1);
  port.writable=new WritableStream({write(q){
    sent.push(q);const r=device(q);input.enqueue(r.slice(0,4));input.enqueue(r.slice(4));
  }});
  const s=new DriveASerial(port,A.config(),b=>seen.push(A.observe(b,1)),assert.fail);
  await s.open(true);
  assert.equal(s.queueMotorRead(),true);
  assert.equal(s.queueMotorRead(),false);
  await new Promise(r=>setTimeout(r,680));await s.close();
  assert.deepEqual(sent,[A.request(1,0x3000),A.motorRequest(1)]);
  assert.equal(seen[1].values[1],75);
});
test('active reader exits without sending on a busy bus',async()=>{
  const {port,input,sent}=fake(),errors=[];
  const s=new DriveASerial(port,A.config(),assert.fail,e=>errors.push(e));
  input.enqueue(A.request(1,0x1004));await s.open(true);
  assert.equal(sent.length,0);assert.match(errors[0],/其他总线活动/);
});
test('exclusive serial transmits only a read and validates reply',async()=>{
  const {port,sent}=fake(),seen=[];
  const s=new DriveASerial(port,A.config(),b=>seen.push(A.observe(b,1)),assert.fail);
  await s.open(true);await new Promise(r=>setTimeout(r,230));await s.close();
  assert.deepEqual(sent,[A.request(1,0x3000)]);assert.equal(seen[0].value,3);
});
