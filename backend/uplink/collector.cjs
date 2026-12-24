const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {Client}=require('pg');
const {routes,ingest,mini}=require('./routes.cjs');
const {operator}=require('./history.cjs');

async function start(test=false){
 const source=test?'local-test':'public-mqtt';
 const db=new Client({host:'/var/run/postgresql',database:'hainan_uplink',user:'hainan_uplink',statement_timeout:4000});
 await db.connect();
 const map=await routes(db);
 const topics=[...map.keys()].flatMap(topic=>['-t',topic]);
 const server=mini(db,source);
 server.requestTimeout=5000;
 if(!test)operator(db,source).listen('/run/hainan-uplink/trend.sock');
 server.listen(test?3011:3010,'127.0.0.1',()=>console.log('loopback ready',source));
 if(!topics.length)return;
 const sub=spawn('/usr/bin/mosquitto_sub',['-V','mqttv311','-h',test?'127.0.0.1':'test.mosquitto.org','-p','1883',...topics,'-R','-F','%t %x'],{stdio:['ignore','pipe','inherit']});
 const lines=createInterface({input:sub.stdout});
 let ignored=0,accepted=0;
 const pump=async()=>{
  for await(const line of lines){
   const received=Date.now();
   const count=await ingest(db,map,source,line,received);
   if(!count){ignored++;continue}
   accepted+=count;
   if(accepted===count)console.log('first voltage frame',source);
  }
  throw Error('subscriber stopped');
 };
 pump().catch(e=>{console.error(e.message);process.exit(1)});
 setInterval(()=>console.log({source,accepted,ignored}),60000).unref();

}
if(require.main===module)start(process.argv.includes('--local-test'));
