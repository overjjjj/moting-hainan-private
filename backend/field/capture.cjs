'use strict';
const {randomBytes,randomUUID}=require('node:crypto');
const {voltages}=require('../uplink/frames.cjs');
const check=(ok,message='采集字段无效')=>{if(!ok)throw Error(message)};
function parseRadio(raw){
 check(typeof raw==='string'&&raw.length<=512&&!/[^\x09\x0a\x0d\x20-\x7e]/.test(raw));
 const result={};
 for(const [,name,value] of raw.matchAll(/(?:^|[\s;|])\+?(CSQ|GPSINFO|GPS)\s*[:=]\s*([^;\r\n|]+)/gi)){
  const k=name.toUpperCase(),s=value.trim();
  if(k==='CSQ'){
   const n=s.split(',')[0].trim();
   check(/^\d{1,2}$/.test(n)&&(+n<=31||+n===99),'CSQ 无效');
   result.csq=+n;
  }else if(k==='GPS'){
   const m=s.match(/^(?:(?:lac|tac)\s*[:=]\s*)?(?:0x)?([a-f0-9]{1,6})\s*,\s*(?:cellid\s*[:=]\s*)?(?:0x)?([a-f0-9]{1,8})$/i);
   check(m,'基站格式无效');result.cell=m.slice(1).join(',').toUpperCase();
  }else{
   const parts=s.split(',');
   check(parts.length>=2&&parts.slice(0,2).every(a=>/^[+-]?\d+(\.\d+)?$/.test(a.trim())));
   const [lat,lon]=parts.map(Number);
   check(Math.abs(lat)<=90&&Math.abs(lon)<=180&&(lat||lon),'定位无效');
   Object.assign(result,{lat,lon});
  }
 }
 check(Object.keys(result).length,'没有可识别的模块字段');return result;
}
function capture(db,get,radio){
 db.exec(`CREATE TABLE IF NOT EXISTS runs(uid TEXT PRIMARY KEY,job TEXT,meta TEXT,closed INTEGER);
 CREATE TABLE IF NOT EXISTS packets(run TEXT,body TEXT);
 CREATE INDEX IF NOT EXISTS by_run ON packets(run);`);
 const keys=new Map();
 const save=e=>db.prepare('INSERT INTO evidence VALUES(?,?)').run(e.id,JSON.stringify(e));
 const runs=id=>db.prepare('SELECT * FROM runs WHERE job=? ORDER BY rowid DESC').all(id);
 function snapshot(row){
  const m=JSON.parse(row.meta),packets=db.prepare('SELECT body FROM packets WHERE run=? ORDER BY rowid').all(row.uid).map(p=>JSON.parse(p.body));
  const {begin,end,period,stage,drive,gateway}=m;
  const restore=packets.find(p=>p.type==='restore')?.at;
  const verified=packets.filter(p=>p.valid===true);
  const record={begin,end,period,stage,drive,gateway,restore,
   signals:verified.filter(p=>p.csq!=null&&p.at<end).map(({at,csq})=>({at,csq})),
   reports:packets.filter(p=>p.voltages)};
  const until=Math.min(row.closed||Date.now(),end);
  const summary=until>begin?radio({...record,end:until}):null;
  if(summary&&until<end)summary.result='未满观察期，待复验';
  const last=key=>verified.findLast(p=>p[key]!=null);
  const fix=last('lat');
  const firstFix=fix&&verified.findLastIndex(p=>p.lat!=null&&(p.lat!==fix.lat||p.lon!==fix.lon));
  const since=fix&&verified.slice(firstFix+1).find(p=>p.lat!=null).at;
  return {...m,closed:row.closed,interrupted:!row.closed&&!keys.has(row.uid),record,summary,packets,
   lastSignal:last('csq'),lastCell:last('cell'),fix,unchangedSince:since,
   unverified:packets.filter(p=>['push','radio','timeout'].includes(p.type)&&!p.valid).length,queries:record.reports.filter(p=>p.type==='query').length};
 }
 function list(id){return runs(id).map(snapshot)}
 function action(op,x){
  const d=get(x.id),now=Date.now(),active=runs(d.id).find(r=>!r.closed);
  check(typeof x.by==='string'&&x.by.trim()&&x.by.length<=100,'请填写记录人');
  if(op==='beginRun'){
   check(!active&&d.b&&!d.b.archive&&d.assignment&&d.b.gateway===x.gateway&&d.ver===x.ver,'已有任务或绑定已变化');
   check(['G','U','F','E'].includes(x.stage)&&[x.period,x.duration].every(n=>Number.isInteger(n)&&n>0&&n<=86400)&&x.period<=x.duration);
   check(typeof x.conditions==='string'&&x.conditions.trim()&&x.conditions.length<=1500,'请填写安装条件和证据编号');
   const m={uid:randomUUID(),id:d.id,ver:d.ver,drive:d.b.drive,gateway:d.b.gateway,station:+d.b.station,
    begin:now,end:now+x.duration*1000,period:x.period,stage:x.stage,conditions:x.conditions,by:x.by};
   db.prepare('INSERT INTO runs VALUES(?,?,?,NULL)').run(m.uid,d.id,JSON.stringify(m));
   const key=randomBytes(32).toString('hex');keys.set(m.uid,key);
   save({...m,kind:op,at:now});return {key,uid:m.uid};
  }
  check(active&&x.uid===active.uid,'采集已结束或编号不符');
  db.prepare('UPDATE runs SET closed=? WHERE uid=?').run(now,x.uid);
  keys.delete(x.uid);
  save({kind:'endRun',uid:x.uid,id:d.id,at:now,by:x.by});
  return {ok:true};
 }
 function feed(key,x){
  check(key&&keys.get(x.uid)===key,'采集凭证无效');
  const m=JSON.parse(db.prepare('SELECT meta FROM runs WHERE uid=? AND closed IS NULL').get(x.uid).meta);
  const d=get(m.id),at=Date.now();
  check(x.source==='module-live'&&x.gateway===m.gateway&&x.drive===m.drive&&d.b?.drive===m.drive&&d.b.gateway===m.gateway&&d.ver===m.ver&&at>=m.begin,'来源或绑定不匹配');
  const p={at,type:x.type,gateway:m.gateway,uid:randomUUID(),topic:x.topic};
  if(x.type==='meter'){
   const profile=db.prepare("SELECT entry FROM evidence WHERE job=? AND json_extract(entry,'$.kind')='meter' AND json_extract(entry,'$.source')='核表登记' ORDER BY rowid DESC LIMIT 1").get(d.id);
   check(profile,'请先登记已核表计与倍率');
   const a=JSON.parse(profile.entry);
   check(a.drive===m.drive&&a.gateway===m.gateway&&a.meter===x.meter&&a.unit===x.unit&&a.scale===x.scale&&x.time>a.time&&x.time>=m.begin&&x.retained===false&&typeof x.reset==='boolean','表计或换算版本不符');
   check(typeof x.ref==='string'&&x.ref.trim()&&x.ref.length<=200,'缺少报文索引');
   check(!db.prepare("SELECT 1 FROM evidence WHERE job=? AND json_extract(entry,'$.kind')='meter' AND json_extract(entry,'$.time')=?").get(d.id,x.time),'该整点已采集');
   Object.assign(p,require('./energy.cjs').reading({...x,confirm:true}),{ref:x.ref,meter:x.meter,profile:a.uid});
  }else if(x.type==='radio'||x.type==='timeout'){
   check(x.retained!==true&&x.backfill!==true,'保留或补报信号不采纳');
   if(x.type==='radio')Object.assign(p,parseRadio(x.raw),{raw:x.raw});
   else p.csq='timeout';
   const valid=x.retained===false&&x.backfill===false&&Number.isSafeInteger(x.time)&&x.time>=m.begin&&x.time<=at&&typeof x.seq==='string'&&!!x.seq.trim()&&x.seq.length<=200;
   if(valid)check(!db.prepare("SELECT 1 FROM packets WHERE run=? AND json_extract(body,'$.type') IN ('radio','timeout') AND json_extract(body,'$.valid')=1 AND json_extract(body,'$.seq')=?").get(x.uid,x.seq.trim()),'重复信号序号');
   Object.assign(p,{seq:valid?x.seq.trim():x.seq,time:x.time,retained:x.retained,backfill:x.backfill,valid});
  }else if(['push','query'].includes(x.type)){
   check(x.retained===false||x.retained===null,'保留消息不采纳');
   p.voltages=voltages(x.raw,m.station);check(p.voltages.length);
   Object.assign(p,{raw:x.raw,seq:x.seq,time:x.time,backfill:x.backfill,
    valid:x.type==='push'&&x.retained===false&&x.backfill===false&&typeof x.seq==='string'&&!!x.seq.trim()&&x.seq.length<=200&&Number.isSafeInteger(x.time)&&x.time>=m.begin&&x.time<=at});
  }else if(x.type==='restore'||x.type==='disconnect'){
   const previous=db.prepare("SELECT json_extract(body,'$.type') AS type FROM packets WHERE run=? AND json_extract(body,'$.type') IN ('disconnect','restore') ORDER BY rowid DESC LIMIT 1").get(x.uid);
   check(at>=m.end&&(x.type==='disconnect'?!previous:previous?.type==='disconnect'),'稳态结束后仅记录一轮断开和恢复');
  }else throw Error('不支持的上行记录');
  db.exec('BEGIN IMMEDIATE');
  try{
   db.prepare('INSERT INTO packets VALUES(?,?)').run(x.uid,JSON.stringify(p));
   if(p.type==='meter')save({...p,id:d.id,kind:'meter',source:'模块上行',drive:m.drive,by:m.by,run:m.uid});
   if(p.valid&&p.lat!=null)save({...m,kind:'position',uid:p.uid,seq:p.uid,ref:x.uid,at,time:at,method:'GPSINFO',crs:'GCJ-02',accuracy:null,valid:false,
    lat:p.lat,lon:p.lon,cell:p.cell,clock:'接收时刻，定位时间未知',source:'模块上行（基站估位）'});
   db.exec('COMMIT');
  }catch(err){db.exec('ROLLBACK');throw err}
  return {at,uid:p.uid};
 }
 return {list,action,feed};
}
module.exports={capture,parseRadio};
