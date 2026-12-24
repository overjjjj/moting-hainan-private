const assert=require('node:assert/strict');
const {Client}=require('pg');
const {execute}=require('./registry.cjs');
(async()=>{
 const db=new Client({user:'hainan_registry',host:'/var/run/postgresql',database:'hainan_registry_check'});
 await db.connect();
 try{
  async function call(action,data,ok=true){
   const r=await execute(db,{action,data});
   assert.equal(r.ok,ok,action+': '+r.error);
   return r.data;
  }
  const {templates:[t]}=await call('list');
  const id='QA-'+Date.now(),get=r=>r.motors.find(m=>m.id===id);
  const a={id,name:'离线验收',profile:{kw:3},family:t.family,version:t.version};
  const first=get(await call('create',a));
  assert.match(first.code,/^HN1-[a-f0-9]{32}$/);
  await call('create',a,false);
  await call('profile',{...a,revision:1,profile:{kw:-1}},false);
  await call('profile',{...a,revision:1,name:'已编辑'});
  await call('profile',{...a,revision:1},false);
  const v=get(await call('template',t));assert.equal(v.version,t.version);
  await call('config',{id,revision:2,family:t.family,version:t.version+1,configuration:{metrics:['bus'],expires:45}});
  const b={gateway:id,port:1,station:1,baud:9600,framing:'8N1',topic:'qa/up',drive_sn:''};
  await call('bind',{id,revision:3,binding:b});
  await call('bind',{id,revision:4,binding:{...b,gateway:'G301',topic:'isf/301/up'}},false);
  assert.equal(get(await call('list')).binding.gateway,id);
  await call('bind',{id,revision:4,binding:{...b,station:248}},false);
  await call('bind',{id,revision:4,binding:{...b,station:2}});
  const end=get(await call('unbind',{id,revision:5}));
  assert.equal(end.code,first.code);assert.equal(end.binding,null);assert.equal(end.configuration.expires,45);
  assert.equal((await db.query('SELECT count(*) FROM registry.bindings WHERE motor=$1 AND ended_at IS NOT NULL',[id])).rows[0].count,'2');
  await assert.rejects(db.query('DELETE FROM registry.motors WHERE false'),{code:'42501'});
  await assert.rejects(db.query('UPDATE voltage_snapshot SET frames=1 WHERE false'),{code:'42501'});
  console.log('PASS create/edit, validation, optimistic lock, template pinning, config, station conflict rollback, rebind history, stable code, no delete/telemetry edit');
 }finally{await db.end()}
})().catch(e=>{console.error(e);process.exitCode=1});
