'use strict';

const {saveBook,BookError}=require('./book.cjs');
const {randomUUID}=require('node:crypto');
class Input extends Error{}
function requireThat(ok,msg='参数格式不正确'){if(!ok)throw new Input(msg)}
function text(v,max=80,optional=false){
 requireThat(typeof v==='string'&&!/[\x00-\x1f]/.test(v)&&v.trim().length<=max&&(optional||v.trim()));
 return v.trim();
}
function number(v,max){
 requireThat(Number.isFinite(v)&&v>0&&v<=max,'数值必须为正且在允许范围内');return v;
}
function integer(v,max){requireThat(Number.isInteger(v),'请输入整数');return number(v,max)}
const keys=['bus','out','hz','current','rpm','state','fault'];
const id=v=>{requireThat(typeof v==='string'&&/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(v),'编号仅使用大写字母、数字、短横线或下划线');return v};
const family=v=>{requireThat(typeof v==='string'&&/^[0-9a-f-]{36}$/.test(v));return v};
async function read(db){
 const rows=async q=>(await db.query(q)).rows;
 return {
  book:await rows('SELECT * FROM registry.fault_book ORDER BY vendor,address,code'),
  alarms:await rows('SELECT * FROM registry.alarms ORDER BY last_seen DESC LIMIT 100'),
  templates:await rows('SELECT * FROM registry.templates ORDER BY manufacturer,model,version DESC'),
  motors:await rows(`SELECT m.*,to_jsonb(b) AS binding,
   CASE WHEN b.active_feed THEN (SELECT received FROM registry.last_report WHERE binding_id=b.binding_id) END AS received
   FROM registry.motors m LEFT JOIN registry.bindings b ON b.motor=m.id AND b.ended_at IS NULL ORDER BY m.id`),
  changes:await rows('SELECT changed_at,kind,target FROM registry.changes ORDER BY seq DESC LIMIT 50'),
  now:Date.now()
 };
}
async function write(db,a,x){
 const run=(q,args)=>db.query(q,args);
 let target,detail;
 if(a==='template'){
  const f=x.family?family(x.family):randomUUID();
  const v=x.family?integer(x.version,99999)+1:1;
  const maker=text(x.manufacturer),model=text(x.model);
  if(x.family){
   const old=(await run('SELECT * FROM registry.templates WHERE family=$1 ORDER BY version DESC LIMIT 1',[f])).rows[0];
   requireThat(old&&old.version===v-1&&old.manufacturer===maker&&old.model===model,'模板已更新，请刷新后再试');
  }
  requireThat(Array.isArray(x.metrics)&&x.metrics.length===keys.length);
  const metrics=x.metrics.map((row,i)=>{
   requireThat(Array.isArray(row)&&row[0]===keys[i]&&typeof row[2]==='string'&&/^[0-9A-F]{4}$/.test(row[2]),'寄存器地址应为四位十六进制数');
   return [keys[i],text(row[1],20),row[2],text(row[3],12,true),row[4]===null?null:number(row[4],100000)];
  });
  requireThat(new Set(metrics.map(m=>m[2])).size===keys.length,'寄存器地址不能重复');
  await run('INSERT INTO registry.templates VALUES($1,$2,$3,$4,$5,$6)',[f,v,maker,model,text(x.protocol),JSON.stringify(metrics)]);
  target=maker+' '+model+' V'+v;detail={family:f,version:v};
 }else{
  target=id(x.id);
  const before=(await run('SELECT * FROM registry.motors WHERE id=$1 FOR UPDATE',[target])).rows[0];
  requireThat(a==='create'?!before:before&&x.revision===before.revision,'编号重复或档案已变更，请刷新');
  if(a==='create'||a==='profile'){
   const p=x.profile;
   requireThat(p&&typeof p==='object');
   const data={};
   for(const k of ['maker','model','serial','location'])data[k]=text(p[k]??'',120,true);
   for(const k of ['kw','volts','amps','hz','rpm'])if(p[k]!=null)data[k]=number(p[k],1000000);
   const args=[target,text(x.name),data];
   if(a==='create'){
    const cfg={mode:'被动上报',expires:30,metrics:['bus','out']};
    await run('INSERT INTO registry.motors(id,name,profile,family,version,configuration) VALUES($1,$2,$3,$4,$5,$6)',[...args,family(x.family),integer(x.version,99999),cfg]);
   }else await run('UPDATE registry.motors SET name=$2,profile=$3 WHERE id=$1',args);
  }else if(a==='config'){
   const c=x.configuration;
   requireThat(c&&Array.isArray(c.metrics)&&c.metrics.length>0&&c.metrics.every(k=>keys.includes(k)),'至少选择一个采集项');
   const cfg={mode:'被动上报',metrics:[...new Set(c.metrics)],expires:integer(c.expires,86400)};
   await run('UPDATE registry.motors SET family=$2,version=$3,configuration=$4 WHERE id=$1',[target,family(x.family),integer(x.version,99999),cfg]);
  }else if(a==='bind'||a==='unbind'){
   const ended=await run('UPDATE registry.bindings SET ended_at=clock_timestamp() WHERE motor=$1 AND ended_at IS NULL RETURNING binding_id',[target]);
   if(a==='unbind')requireThat(ended.rowCount,'没有在用绑定');
   else{
    const b=x.binding;
    requireThat(b&&['8N1','8N2','8E1','8O1'].includes(b.framing)&&[1200,2400,4800,9600,19200,38400,57600,115200].includes(b.baud),'请核对串口参数');
    const topic=text(b.topic,160);
    requireThat(!/[+#\s]/.test(topic),'上行主题不能包含通配符或空格');
    const gateway=id(b.gateway),port=integer(b.port,65535);
    const collision=await run('SELECT 1 FROM registry.bindings WHERE ended_at IS NULL AND topic=$1 AND station=$2',[topic,integer(b.station,247)]);
    requireThat(!collision.rows.length,'上行主题和站号已被其他电机占用');
    const conflicts=await run(`SELECT 1 FROM registry.bindings WHERE ended_at IS NULL AND gateway=$1 AND port=$2
      AND (baud<>$3 OR framing<>$4 OR topic<>$5)`,[gateway,port,b.baud,b.framing,topic]);
    requireThat(!conflicts.rowCount,'同一网关通道的串口和主题必须一致');
    await run('INSERT INTO registry.bindings(motor,gateway,port,station,drive_sn,baud,framing,topic) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
     [target,gateway,port,integer(b.station,247),text(b.drive_sn,60,true).toUpperCase(),b.baud,b.framing,topic]);
   }
  }else throw new Input('不支持该操作');
  if(before)await run('UPDATE registry.motors SET revision=revision+1 WHERE id=$1',[target]);
  detail=(await run(`SELECT (to_jsonb(m)-'code') AS motor,to_jsonb(b) AS binding FROM registry.motors m
   LEFT JOIN registry.bindings b ON b.motor=m.id AND b.ended_at IS NULL WHERE m.id=$1`,[target])).rows[0];
 }
 await run('INSERT INTO registry.changes(kind,target,detail) VALUES($1,$2,$3)',[a,target,detail]);
}
async function execute(db,request){
 await db.query('BEGIN');
 try{
  await db.query('SELECT pg_advisory_xact_lock(301,1216)');
  if(request.action==='book')await saveBook(db,request.data);
  else if(request.action!=='list')await write(db,request.action,request.data);
  const data=await read(db);
  await db.query('COMMIT');
  return {ok:true,data};
 }catch(e){
  await db.query('ROLLBACK');
  const errors={'23505':'编号、型号版本、变频器序列号或通道站号已占用','23503':'模板不存在','40001':'档案已变更，请刷新重试'};
  return {ok:false,error:e instanceof Input||e instanceof BookError?e.message:errors[e.code]||'保存失败，请核对输入并刷新'};
 }
}
if(require.main===module)(async()=>{
 let input='';
 process.stdin.setEncoding('utf8');
 for await(const chunk of process.stdin){input+=chunk;if(input.length>2000000)throw Error('request too large')}
 const db=new (require('pg').Client)({host:'/var/run/postgresql',database:'hainan_uplink',user:'hainan_registry',statement_timeout:5000});
 await db.connect();
 try{console.log(JSON.stringify(await execute(db,JSON.parse(input))))}finally{await db.end()}
})().catch(()=>process.exitCode=1);
module.exports={execute};
