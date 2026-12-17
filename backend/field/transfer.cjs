'use strict';
const {randomBytes,randomUUID,scryptSync,createCipheriv,createDecipheriv,createHash,createHmac}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),path=require('node:path');
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function check(ok,msg='文件无效或口令错误'){if(!ok)throw Error(msg)}
function seal(data,password){
 check(typeof password==='string'&&password.length>=12&&password.length<=128,'请使用 12–128 位备份口令');
 const salt=randomBytes(16),iv=randomBytes(12);
 const c=createCipheriv('aes-256-gcm',scryptSync(password,salt,32),iv);
 const b=Buffer.concat([c.update(JSON.stringify(data),'utf8'),c.final()]);
 return Buffer.concat([salt,iv,c.getAuthTag(),b]).toString('base64');
}
function open(blob,password){
 try{
  const b=Buffer.from(blob,'base64');
  const c=createDecipheriv('aes-256-gcm',scryptSync(password,b.subarray(0,16),32),b.subarray(16,28));
  c.setAuthTag(b.subarray(28,44));
  return JSON.parse(Buffer.concat([c.update(b.subarray(44)),c.final()]).toString('utf8'));
 }catch{throw Error('文件无效或口令错误')}
}
const tables=['jobs','photos','audit','dictionary','evidence','grants','bundles','geo_access','runs','packets','accounts','seen_alerts'];
function dump(db){
 const data={};
 for(const table of tables){
  data[table]=db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all().map(r=>Object.values(r).map(v=>v instanceof Uint8Array?{bytes:Buffer.from(v).toString('base64')}:v));
 }
 return data;
}
function restore(file,blob,password){
 const data=open(blob,password);
 check(data.kind==='hn-field-3'&&data.hash===hash(data.rows));
 check(!fs.existsSync(file)&&!fs.existsSync(file+'-wal')&&!fs.existsSync(file+'-shm'),'仅允许恢复至新文件');
 const tmp=path.join(path.dirname(file),randomUUID()+'.sqlite');
 const {create}=require('./store.cjs');
 create(tmp,[],()=>{throw Error('禁止设备访问')}).close();
 const db=new DatabaseSync(tmp);
 try{
  db.exec('BEGIN IMMEDIATE');
  for(const t of tables){
   const columns=db.prepare('PRAGMA table_info('+t+')').all();
   const stmt=db.prepare('INSERT INTO '+t+' VALUES('+columns.map(()=>'?').join(',')+')');
   for(const r of data.rows[t])stmt.run(...r.map(v=>v?.bytes!==undefined?Buffer.from(v.bytes,'base64'):v));
  }
  check(hash(dump(db))===data.hash,'恢复内容校验失败');
  for(const row of db.prepare('SELECT id,ver,data FROM jobs').all()){
   const j=JSON.parse(row.data);
   check(j.id===row.id&&j.ver===row.ver&&j.mode==='site'&&j.photos.every(pid=>db.prepare('SELECT 1 FROM photos WHERE id=? AND job=?').get(pid,j.id)),'档案或照片不完整');
  }
  // A stale backup must never reinstate permissions that were revoked after it was made.
  db.exec("UPDATE grants SET revoked=coalesce(revoked,unixepoch()*1000); DELETE FROM accounts; DELETE FROM bundles; COMMIT; PRAGMA wal_checkpoint(TRUNCATE)");
  check(db.prepare('PRAGMA integrity_check').get().integrity_check==='ok');
  db.close();
  fs.copyFileSync(tmp,file,fs.constants.COPYFILE_EXCL);
  return {jobs:data.rows.jobs.length,photos:data.rows.photos.length,evidence:data.rows.evidence.length};
 }finally{
  if(db.isOpen)db.close();
  for(const suffix of ['','-wal','-shm'])fs.rmSync(tmp+suffix,{force:true});
 }
}
const receipt=(secret,uid,digest)=>createHmac('sha256',secret).update(uid+':'+digest).digest('hex');
function transfer(db,pack,get,file){
 db.exec(`CREATE TABLE IF NOT EXISTS outbox(uid TEXT PRIMARY KEY,job TEXT,base TEXT,digest TEXT,secret TEXT,created INTEGER,acked INTEGER);
 CREATE TABLE IF NOT EXISTS replicas(job TEXT PRIMARY KEY,uid TEXT,digest TEXT,blob TEXT,received INTEGER);`);
 const last=id=>db.prepare('SELECT * FROM outbox WHERE job=? AND acked IS NOT NULL ORDER BY rowid DESC LIMIT 1').get(id);
 function state(id){
  const prior=last(id);
  return {at:prior?.acked,current:!!prior&&prior.digest===hash(pack(id))};
 }
 function act(op,x){
  if(op==='restore'){
   check(file&&file!==':memory:','请使用独立本机库');
   const dest=path.resolve(path.dirname(file),'恢复-'+randomUUID()+'.sqlite');
   return {...restore(dest,x.blob,x.password),dest};
  }
  if(op==='backup'){
   check(!db.prepare('SELECT 1 FROM runs WHERE closed IS NULL').get(),'请先封存采集轮次');
   const rows=dump(db);
   return {blob:seal({kind:'hn-field-3',at:Date.now(),hash:hash(rows),rows},x.password)};
  }
  if(op==='receive'){
   const p=open(x.blob,x.password);
   check(p.kind==='hn-sync-3'&&p.digest===hash(p.body)&&p.body.job.id===p.id);
   const current=db.prepare('SELECT * FROM replicas WHERE job=?').get(p.id);
   if(current?.uid!==p.uid){
    check((current?.digest||null)===p.base,'副本版本冲突，请人工核对，未覆盖');
    db.prepare('INSERT OR REPLACE INTO replicas VALUES(?,?,?,?,?)').run(p.id,p.uid,p.digest,x.blob,Date.now());
   }else check(current.digest===p.digest);
   return {id:p.id,uid:p.uid,digest:p.digest,receipt:receipt(p.secret,p.uid,p.digest)};
  }
  if(op==='replicas')return db.prepare('SELECT job,uid,digest,received FROM replicas').all();
  if(op==='replica'){
   const r=db.prepare('SELECT blob FROM replicas WHERE job=?').get(x.id);check(r);
   return open(r.blob,x.password).body;
  }
  get(x.id);
  if(op==='syncState')return state(x.id);
  if(op==='sendPack'){
   check(!db.prepare('SELECT 1 FROM runs WHERE job=? AND closed IS NULL').get(x.id),'请先封存本台采集轮次');
   const body=pack(x.id),digest=hash(body),uid=randomUUID(),secret=randomBytes(32).toString('hex'),base=last(x.id)?.digest||null;
   const blob=seal({kind:'hn-sync-3',id:x.id,uid,base,digest,secret,body},x.password);
   check(blob.length<=63*1024*1024,'同步包超过页面 63 MiB 上限，请保留整库备份');
   db.prepare('INSERT INTO outbox VALUES(?,?,?,?,?,?,NULL)').run(uid,x.id,base,digest,secret,Date.now());
   return {blob};
  }
  check(op==='ack');
  const r=db.prepare('SELECT * FROM outbox WHERE job=? AND uid=?').get(x.id,x.uid);
  check(r&&r.digest===x.digest&&receipt(r.secret,r.uid,r.digest)===x.receipt,'回执不匹配');
  if(!r.acked){
   check((last(r.job)?.digest||null)===r.base,'回执版本已过期');
   db.prepare('UPDATE outbox SET acked=? WHERE uid=?').run(Date.now(),r.uid);
  }
  return state(r.job);
 }
 return act;
}
module.exports={transfer,restore,open,seal};
if(require.main===module){
 const [src,dest]=process.argv.slice(2);
 if(!src||!dest||!process.env.HN_BACKUP_PASSWORD)throw Error('需要备份文件、新数据库路径和 HN_BACKUP_PASSWORD');
 console.log(restore(dest,fs.readFileSync(src,'utf8'),process.env.HN_BACKUP_PASSWORD));
}
