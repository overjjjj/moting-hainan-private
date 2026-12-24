const assert=require('node:assert/strict');
const fs=require('node:fs');
const {once}=require('node:events');
const {create}=require('./api.cjs');
const state='/devices/C-301/state',trend='/devices/C-301/trend';
async function check(port,keys,copy){
 async function call(user,path,status=200,body){
  const r=await fetch('http://127.0.0.1:'+port+'/api/v1'+path,{
   headers:{Authorization:'Bearer '+keys[user]},method:body===undefined?'GET':'POST',body,signal:AbortSignal.timeout(5000)});
  assert.equal(r.status,status,user+' '+path+' '+r.status);
  return r.json();
 }
 await call('unknown',state,403);
 const s=await call('monitor',state);
 assert.equal(s.source,'replay');assert.equal(s.live,false);
 assert.equal(s.connection_state,'unknown');assert.equal(s.measured,null);
 assert.equal(s.received,1797248328541);assert.equal(s.revision,24);
 assert.deepEqual(s.values,{bus:509.9,out:0,hz:0,current:0,rpm:0,state:3,fault:99});
 assert.equal(s.times.bus,s.received);assert.equal(s.times.state,s.received);
 assert.deepEqual(await call('admin',state),s);
 const list=await call('monitor','/overview');
 assert.equal(list.devices.length,1);assert.equal(list.metrics.length,7);
 assert.equal(list.metrics.find(m=>m.id==='fault').verified,false);
 const buckets=await call('monitor',trend);
 assert.deepEqual(buckets.map(b=>b.sample_count),[5,19]);
 assert.ok(Math.abs(buckets[0].avg_value-509.44)<1e-8);
 const [b]=await call('admin',trend+'?sec=180');
 assert.equal(b.sample_count,24);assert.ok(Math.abs(b.avg_value-509.75)<1e-8);
 await call('monitor',trend+'?metric=fault',400);
 await call('monitor','/audit',403);
 await call('admin','/commands',405,'test');
 await call('mini','/audit',403);
 await call('mini',trend,403);
 assert.equal((await call('mini','/me/devices')).devices.length,0);
 await call('mini',state,403);
 if(copy){
  await call('mini','/scans',404,'bad');
  await call('monitor','/scans',403,'PILOT-301');
  await Promise.all([1,2].map(()=>call('mini','/scans',200,'PILOT-301')));
  assert.deepEqual(await call('mini',state),s);
  const mini=await call('mini','/me/devices');
  assert.deepEqual(mini.access,{view:true,history:false,audit:false});
  assert.deepEqual(Object.keys(mini.devices[0]).sort(),['device_id','device_name']);
  await call('mini',trend,403);await call('mini','/audit',403);
  assert.equal((await call('admin','/audit')).filter(e=>e.actor_id==='mini').length,1);
 }
 console.log('PASS',copy?'isolated scan and permissions':'nginx on loopback',s.source,s.revision,b.avg_value);
}
async function main(){
 if(process.argv[2]==='--copy'){
  const {keys,server}=create('hainan_replay_verify');
  server.listen(0,'127.0.0.1');await once(server,'listening');
  try{await check(server.address().port,keys,true)}finally{server.close()}
 }else await check(8080,JSON.parse(fs.readFileSync('/run/hainan-api/keys.json')),false);
}
main().catch(e=>{console.error(e);process.exitCode=1});
