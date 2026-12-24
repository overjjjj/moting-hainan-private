'use strict';
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {present}=require('../../miniprogram/status.js');
const {record,decode}=require('./record.cjs');
const {execute}=require('../registry/registry.cjs');
const {states,save}=require('../uplink/routes.cjs');
const db=new PGlite();
async function run(){
 await db.exec('CREATE ROLE hainan_uplink; CREATE ROLE hainan_registry');
 for(const file of ['../uplink/schema.sql','../uplink/history.sql','../registry/schema.sql','../uplink/routes.sql','schema.sql','maintenance.sql'])
  await db.exec(fs.readFileSync(path.join(__dirname,file),'utf8'));
 const query=async(q,p)=>(await db.query(q,p)).rows;
 const book=await query('SELECT * FROM registry.fault_book');
 assert.deepEqual(['A','B','C'].map(v=>book.filter(c=>c.vendor===v).length),[38,5,50]);
 for(const [id,gateway,topic,v] of [['A-101','G101','sim/a','A'],['B-201','G201','sim/b','B'],['C-302','G302','sim/c','C']]){
  const profile=book.find(c=>c.vendor===v);
  const family=v==='C'?'30100000-0000-4000-8000-000000000001':require('node:crypto').randomUUID();
  if(v!=='C'){
   await query("INSERT INTO registry.templates VALUES($1,1,$2,$3,'离线故障模拟','[]')",[family,v+'厂',profile.model]);
   await query('INSERT INTO registry.fault_mapping VALUES($1,1,$2)',[family,v]);
  }
  await query("INSERT INTO registry.motors(id,name,profile,configuration,family,version) VALUES($1,$2,$3,'{}',$4,1)",[id,'模拟电机',JSON.stringify({location:'模拟区 '+id}),family]);
  await query("INSERT INTO registry.bindings(motor,gateway,port,station,drive_sn,baud,framing,topic,active_feed) VALUES($1,$2,1,1,'',9600,'8N1',$3,true)",[id,gateway,topic]);
 }
 await db.exec('SET ROLE hainan_uplink');
 const [a,b,c,d]=await query('SELECT * FROM registry.fault_routes ORDER BY id');
 const source='local-test',start=Date.now()-5000;
 let seq=start;
 const sample=(r,raw,address='8000',extra={})=>({binding:r.binding_id,id:r.id,revision:r.revision,source,raw,address,seen:++seq,...extra});
 const emit=(...args)=>record(db,sample(...args));
 const events=()=>query('SELECT * FROM registry.alarms ORDER BY event_id');
 assert.equal(decode(book,a,{address:'8000',raw:8}).kind,'unknown');
 assert.equal(decode(book,c,{address:'8000',raw:8}).title,'缓冲电阻过载故障');
 assert.equal(decode(book,c,{address:'8001',raw:8}).title,'正在EEPROM操作');
 assert.equal(decode(book,c,{address:'8000',raw:1}).kind,'unknown');
 assert.throws(()=>decode(book,b,{address:'2821',raw:0x146}));
 await assert.rejects(emit(a,10,'8000',{revision:c.revision}));
 await assert.rejects(emit(a,10,'8000',{binding:d.binding_id}));
 for(const [i,r] of [a,b,c,d].entries())await save(db,source,start,[[5000+10*i,0]],r.binding_id,r.topic,1);
 await emit(a,10);await emit(a,10);
 assert.equal((await events()).length,1);assert.equal((await events())[0].hits,2);
 assert.equal((await events())[0].snapshot.voltage.bus_raw,5000);
 assert.equal(await emit(a,0,'8000',{seen:start}),false);
 await emit(a,3,'8001');await emit(a,0,'8001');
 assert.equal((await events())[0].recovered,null);
 await emit(a,0);await emit(a,10);
 assert.ok((await events())[0].recovered);assert.equal((await events()).length,3);
 await emit(b,0x0146,'2821',{status:128});
 assert.equal((await events()).at(-1).report.kind,'unknown');
 await emit(b,null,'2821',{status:0});
 assert.ok((await events()).at(-1).recovered);
 const [cleared]=await states(db,source,b.code);
 assert.equal(present(cleared,false,b.id,true).faults[0].address,'2820');
 assert.equal(present({...cleared,server_time:cleared.server_time+30000},false,b.id,true).faults.length,0);
 await emit(b,0x0146,'2821',{status:128});
 await emit(c,11);await emit(d,99);
 await emit(c,3,'8001',{seen:start-31000});
 const rows=await states(db,source);
 assert.equal(rows[2].faults.length,1);
 assert.equal((await events()).at(-1).recovered,null);
 assert.equal((await states(db,'public-mqtt')).every(r=>!r.faults.length),true);
 for(const row of rows){
  const [packet]=await states(db,source,row.scan_code);
  assert.deepEqual(packet.faults,row.faults);assert.ok(!packet.snapshot&&!packet.alarms);
 }
 assert.equal(rows[3].faults[0].kind,'unknown');assert.equal(rows[3].faults[0].code,'0063');
 await db.exec('RESET ROLE; SET ROLE hainan_registry');
 const {ok,data}=await execute(db,{action:'list'});assert.ok(ok);
 assert.equal(data.book.length,93);
 const values={vendor:'B厂',model:'北京伺服驱动器',address:'2821',code:'0146',title:'测试回函',source:'模拟回函',review:'待核实',cause:'模拟原因'};
 const batch=(...items)=>execute(db,{action:'book',data:{mode:'import',items}});
 const add={expected:0,values};
 const added=await batch(add);
 assert.ok(added.ok,added.error);
 assert.equal(added.data.book.length,94);
 const context={address:'2821',status:128,raw:0x146};
 assert.equal(decode(added.data.book,b,context).kind,'unknown');
 assert.equal((await batch(add)).ok,false);
 const update={expected:1,values:{...values,cause:'',review:'已核实'}};
 const wrong={expected:0,values:{...values,code:'Q'}};
 assert.equal((await batch(update,wrong)).ok,false);
 const updated=await batch(update);
 assert.ok(updated.ok,updated.error);
 assert.equal(updated.data.book.find(r=>r.code==='0146').extra.cause,'模拟原因');
 assert.equal(decode(updated.data.book,b,context).title,values.title);
 assert.equal((await batch(update)).ok,false);
 assert.equal(updated.data.alarms.find(e=>e.motor===b.id).report.kind,'unknown');
 console.log('PASS PostgreSQL import, review gating, rollback, stale version, retained fields and immutable past alarm');
 await db.exec('RESET ROLE');
 await query("UPDATE registry.bindings SET ended_at=now() WHERE motor='C-301'");
 assert.deepEqual((await states(db,source,c.code))[0].faults,[]);
 if(process.argv[2]){
  const dir=process.argv[2];
  fs.writeFileSync(path.join(dir,'fleet.json'),JSON.stringify(rows));
  fs.writeFileSync(path.join(dir,'admin.json'),JSON.stringify({...data,simulation:true}));
 }
 console.log('PASS 93 records, manufacturer/address isolation, B status, reserved, unknown 99, dedup, recovery, recurrence, stale, source, binding, snapshot, admin and scan');
}
run().catch(e=>{console.error(e.message,e.stack?.slice(0,500));process.exitCode=1}).finally(()=>db.close());
