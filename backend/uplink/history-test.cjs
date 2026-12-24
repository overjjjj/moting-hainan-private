// Run only on the restored QA copy. All test writes roll back.
const assert=require('node:assert/strict');
const {trend,operator}=require('./history.cjs');
const {once}=require('node:events');
async function check(db){
 const source='local-test',t=Math.floor(Date.now()/180000)*180000+90000;
 const {binding_id,topic,station}=(await db.query("SELECT * FROM registry.routes WHERE id='C-301'")).rows[0];
 const save=(...args)=>require('./routes.cjs').save(...args,binding_id,topic,station);
 const snap=async()=>(await db.query('SELECT bus_raw,out_raw,count(*) OVER () AS frames FROM voltage_samples WHERE source=$1 AND binding_id=$2 ORDER BY received DESC,sample_id DESC LIMIT 1',[source,binding_id])).rows[0];
 const server=operator(db,source);
 try{
  await db.query('BEGIN');
  assert.equal((await db.query('SELECT count(*) FROM voltage_samples')).rows[0].count.toString(),'0');
  await save(db,source,t,[[5100,19],[5200,20]]);
  await save(db,source,t,[[5300,21]]);
  await save(db,source,t-1,[[5000,10]]);
  await save(db,'public-mqtt',t,[[1000,1]]);
  await save(db,source,t+1000,[[5300,21]]);
  await save(db,source,t-120*30000,[[5100,5]]);
  const s=await snap();
  assert.equal(s.bus_raw,5300);assert.equal(s.out_raw,21);
  assert.equal(Number(s.frames),6);
  await db.query('SAVEPOINT invalid');
  await assert.rejects(save(db,source,t+2000,[[5010,20],[6000,65536]]),{code:'23514'});
  await db.query('ROLLBACK TO invalid');
  assert.deepEqual(await snap(),s);
  assert.equal((await db.query('SELECT count(*) FROM voltage_samples')).rows[0].count.toString(),'7');
  const bus=await trend(db,source,'bus',30,t);
  assert.deepEqual(bus.buckets,[
   {bucket_at:t-30000,min_value:500,max_value:500,avg_value:500,sample_count:1},
   {bucket_at:t,min_value:510,max_value:530,avg_value:520,sample_count:3}
  ]);
  const out=await trend(db,source,'out',180,t);
  assert.equal(out.unit,'原值');assert.equal(out.buckets.at(-1).sample_count,4);
  assert.equal(out.buckets.at(-1).avg_value,17.5);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port+'/api/v1/devices/C-301/trend';
  for(const [suffix,status] of [['',200],['?sec=180&metric=out',200],['?sec=1',400],['?metric=state',400],['/other',404]])
   assert.equal((await fetch(url+suffix)).status,status);
  console.log('PASS: multi-frame, same ms, late, rollback, sources, time bounds, 30/180, routes');
 }finally{
  server.close();await db.query('ROLLBACK');
 }
}
module.exports=check;
if(require.main===module){
 const db=new (require('pg').Client)({host:'/var/run/postgresql',database:'hainan_uplink_check_1215',user:'hainan_uplink'});
 db.connect().then(()=>check(db)).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.end());
}
