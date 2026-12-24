'use strict';
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {routes,ingest,states,mini}=require('./routes.cjs');
const {operator}=require('./history.cjs');
const {execute}=require('../registry/registry.cjs');
const {once}=require('node:events');
const db=new PGlite();
const sql=q=>db.exec(q);
const tx={query:async(...args)=>{
 const r=await db.query(...args);
 return {...r,rowCount:r.affectedRows||r.rows.length};
}};
const a='01030413bd00006e93',b='01030413c200005f4b';
async function start(server){
 server.listen(0,'127.0.0.1');await once(server,'listening');
 return 'http://127.0.0.1:'+server.address().port+'/api/v1/';
}
async function run(){
 await sql('CREATE ROLE hainan_uplink; CREATE ROLE hainan_registry');
 for(const file of ['schema.sql','history.sql','../registry/schema.sql','routes.sql','../faults/schema.sql'])
  await sql(fs.readFileSync(path.join(__dirname,file),'utf8'));
 async function admin(action,data,ok=true){
  await sql('SET ROLE hainan_registry');
  const result=await execute(tx,{action,data});
  await sql('RESET ROLE');
  assert.equal(result.ok,ok,action+': '+result.error);
  return result.data;
 }
 await require('./history-test.cjs')(db);
 const id='C-302',t=(await admin('list')).templates[0];
 const m=(await admin('create',{id,name:'二号机',family:t.family,version:1,profile:{}})).motors[1];
 const binding={gateway:'G302',port:1,station:1,baud:9600,framing:'8N1',topic:'isf/302/up',drive_sn:''};
 const bind=(revision,x,ok)=>admin('bind',{id,revision,binding:{...binding,...x}},ok);
 await bind(1,{topic:'isf/301/up'},false);
 await bind(1,{});
 const confirm=(r)=>db.query('SELECT registry.confirm_voltage_feed($1,$2,$3,$4,$5,$6)',[id,r.binding_id,r.gateway,r.port,r.station,r.topic]);
 const current=async()=>(await admin('list')).motors[1].binding;
 const original=await current();
 await assert.rejects(confirm({...original,station:2}),/mismatch/);
 await sql('SET ROLE hainan_registry');
 await assert.rejects(confirm(original),/permission denied/);
 await sql('RESET ROLE');
 await confirm(original);
 await sql('SET ROLE hainan_uplink');
 let map=await routes(db);
 const now=Date.now();
 const input=(line,time=now,source='local-test')=>ingest(tx,map,source,line,time);
 assert.equal(await input('isf/301/up '+a),1);
 assert.equal(await input('isf/302/up '+b),1);
 assert.equal(await input('isf/302/up '+a,now-1000),1);
 assert.equal(await input('isf/302/up '+a,now,'public-mqtt'),1);
 for(const line of ['unknown '+a,'isf/301/up '+b+'00','isf/302/up 02030413bd00006e93'])
  assert.equal(await input(line),0);
 const screen=operator(db,'local-test'),phone=mini(db,'local-test');
 try{
  const op=await start(screen),url=await start(phone)+'mini/state';
  const scan=async body=>(await fetch(url,{method:'POST',body})).json();
  const fleet=async()=>(await fetch(op+'fleet')).json();
  const trend=async()=>(await fetch(op+'devices/C-302/trend')).json();
  const rows=await fleet();
  assert.deepEqual(rows.map(r=>r.values.bus),[505.3,505.8]);
  for(const r of rows){
   const packet=await scan(r.scan_code);
   assert.equal(packet.device_id,r.device_id);assert.deepEqual(packet.values,r.values);
   assert.ok(!('binding' in packet||'gateway' in packet));
  }
  assert.equal((await fetch(url,{method:'POST',body:'wrong'})).status,404);
  assert.equal((await fetch(url,{method:'GET'})).status,404);
  assert.equal((await trend()).buckets.at(-1).max_value,505.8);
  const online=mini(db,'public-mqtt');
  try{
   const local=await start(online)+'mini/state';
   require('../../miniprogram/config').origin='https://offline.invalid';
   let page,pending;
   global.Page=p=>page=p;
   global.wx={scanCode:cb=>cb.success({result:m.code}),request:cb=>{
    assert.equal(cb.url,'https://offline.invalid/api/v1/mini/state');
    pending=fetch(local,{method:cb.method,body:cb.data}).then(async res=>cb.success({statusCode:res.status,data:await res.json()}));
   }};
   require('../../miniprogram/pages/status/index.js');
   page.setData=obj=>Object.assign(page.data,obj);
   page.onShow();
   try{
    page.scan();await pending;
    assert.equal(page.data.device,id);assert.equal(page.data.reading.bus,'505.3');
    await input('isf/302/up '+b,Date.now(),'public-mqtt');
    page.refresh();await pending;assert.equal(page.data.reading.bus,'505.8');
    console.log('PASS: mini request -> loopback -> PostgreSQL -> fresh update');
   }finally{page.onUnload()}
  }finally{online.close()}
  if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(rows));
  console.log('PASS: admin, topic, CRC, late packets, source, fleet, QR, trend');
  await sql('RESET ROLE');
  assert.ok((await admin('list')).motors[1].received>=now);
  await bind(2,{gateway:'G301',topic:'isf/301/up',station:2});
  assert.equal((await scan(m.code)).status,'unlinked');
  await assert.rejects(confirm(original),/mismatch/);
  await confirm(await current());
  assert.equal(await input('isf/302/up '+a),0);
  assert.equal((await scan(m.code)).status,'waiting');
  assert.equal((await trend()).buckets.length,0);
  map=await routes(db);
  const frame=Buffer.from('02030413bd00000000','hex');
  let crc=65535;
  for(const byte of frame.subarray(0,-2)){
   crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xa001:0);
  }
  frame.writeUInt16LE(crc,7);
  const msg='isf/301/up '+frame.toString('hex');
  assert.equal(await input(msg+a),0);
  assert.equal(await input(msg,now-31000),1);
  assert.equal((await scan(m.code)).status,'stale');
  assert.deepEqual((await scan(m.code)).values,{});
  assert.equal(await input(msg),1);
  assert.equal((await scan(m.code)).values.bus,505.3);
  await admin('unbind',{id,revision:3});
  assert.equal(await input(msg),0);
  assert.equal((await scan(m.code)).status,'unlinked');
  console.log('PASS: binding generation, shared topic, mixed-station rejection, expiry, unbind');
 }finally{screen.close();phone.close()}
}
run().catch(e=>{console.error(e.message,e.stack?.slice(0,400),e.query?.slice(0,300));process.exitCode=1}).finally(()=>db.close());
