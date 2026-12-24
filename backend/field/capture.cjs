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
function capture(db,get,radio,point){
 db.exec(`CREATE TABLE IF NOT EXISTS runs(uid TEXT PRIMARY KEY,job TEXT,meta TEXT,closed INTEGER);
 CREATE TABLE IF NOT EXISTS packets(run TEXT,body TEXT);
 CREATE INDEX IF NOT EXISTS by_run ON packets(run);
 CREATE UNIQUE INDEX IF NOT EXISTS power_time ON packets(json_extract(body,'$.profile'),json_extract(body,'$.time')) WHERE json_extract(body,'$.type')='power';
 CREATE UNIQUE INDEX IF NOT EXISTS power_seq ON packets(json_extract(body,'$.profile'),json_extract(body,'$.seq')) WHERE json_extract(body,'$.type')='power';
 CREATE INDEX IF NOT EXISTS power_device ON packets(json_extract(body,'$.deviceId'),json_extract(body,'$.side'),json_extract(body,'$.time')) WHERE json_extract(body,'$.type')='power';`);
 const keys=new Map(),live=new Map();
 function binding(d){return JSON.stringify([d.assignment?.tenant,d.b?.gateway,d.b?.drive,d.b?.station,d.b?.baud,d.b?.format,d.b?.transport,d.b?.driver,d.b?.archive])}
 function advance(d){
  const s=live.get(d.id);
  if(s&&s.ver===d.ver-1&&s.binding===binding(d))s.ver=d.ver;
 }
 function reading(d){
  const s=live.get(d.id),now=Date.now();
  if(!link(d)?.values||!s.full||s.full.time!==s.data||now-s.full.time>=30000)return null;
  return structuredClone(s.full);
 }
 function link(d){
  const s=live.get(d.id);
  if(!s||s.ver!==d.ver||s.gateway!==d.b?.gateway||s.drive!==d.b?.drive)return null;
  const now=Date.now(),fresh=t=>t!=null&&now>=t&&now-t<s.ttl;
  const data=fresh(s.data)&&now-s.data<30000,heartbeat=fresh(s.heartbeat);
  const offline=!data&&!heartbeat&&s.heartbeat!=null&&fresh(s.watch)&&now-s.since>=s.ttl;
  const abnormal=!s.heartbeatOnly&&heartbeat&&!data&&now-(s.data??s.first)>=s.ttl;
  return {label:s.publicMonitor?(heartbeat?'公共心跳已收到，485 未验证':'公共心跳未确认，485 未验证'):data?'网关在线，485 正常':offline?'网关离线，485 未知':abnormal?'网关在线，485 通信异常':heartbeat?(s.heartbeatOnly?'网关在线，485 未验证':'网关在线，485 待确认'):'网关未知，485 未知',
   alert:offline||abnormal,time:data?s.data:null,values:data?s.values:null};
 }
 const save=e=>db.prepare('INSERT INTO evidence VALUES(?,?)').run(e.id,JSON.stringify(e));
 const runs=id=>db.prepare('SELECT * FROM runs WHERE job=? ORDER BY rowid DESC').all(id);
 function snapshot(row){
  const m=JSON.parse(row.meta),packets=db.prepare('SELECT body FROM packets WHERE run=? ORDER BY rowid').all(row.uid).map(p=>JSON.parse(p.body));
  const {begin,end,period,stage,drive,gateway}=m;
  const restore=packets.find(p=>p.type==='restore')?.at;
  const verified=packets.filter(p=>p.valid===true);
  const record={begin,end,period,stage,drive,gateway,restore,
   signals:verified.filter(p=>p.csq!=null&&p.at<end).map(({at,csq})=>({at,csq})),
   reports:packets.filter(p=>p.voltages||p.type==='drive')};
  const until=Math.min(row.closed||Date.now(),end);
  const summary=!m.commission&&!m.heartbeatOnly&&until>begin?radio({...record,end:until}):null;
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
   check(!active&&d.b&&(!d.b.archive||!x.commission&&!x.publicMonitor&&!x.heartbeatOnly&&db.prepare("SELECT 1 FROM evidence WHERE job=? AND json_extract(entry,'$.kind') IN ('powerProfile','meter') AND json_extract(entry,'$.binding')=?").get(d.id,d.meterBinding||d.uid))&&d.assignment&&d.b.gateway===x.gateway&&d.ver===x.ver,'已有任务或绑定已变化');
   check(['G','U','F','E'].includes(x.stage)&&[x.period,x.duration].every(n=>Number.isInteger(n)&&n>0&&n<=86400)&&x.period<=x.duration);
   check(typeof x.conditions==='string'&&x.conditions.trim()&&x.conditions.length<=1500,'请填写安装条件和证据编号');
   const fields=['operator','carrier','simId','moduleDepth','cover','antennaPosition','photoRefs','logRef','closureState'];
   for(const key of fields)if(x[key]!==undefined)check(typeof x[key]==='string'&&x[key].length<=300,`${key} 记录过长`);
   const m={uid:randomUUID(),id:d.id,ver:d.ver,drive:d.b.drive,gateway:d.b.gateway,station:+d.b.station,
    begin:now,end:now+x.duration*1000,period:x.period,stage:x.stage,commission:x.commission===true,source:'module-live',conditions:x.conditions,by:x.by,
    operator:x.operator||'',carrier:x.carrier||'',simId:x.simId||'',moduleDepth:x.moduleDepth||'',cover:x.cover||'',antennaPosition:x.antennaPosition||'',photoRefs:x.photoRefs||'',logRef:x.logRef||'',closureState:x.closureState||'',publicMonitor:x.publicMonitor===true,heartbeatOnly:x.heartbeatOnly===true};
   db.prepare('INSERT INTO runs VALUES(?,?,?,NULL)').run(m.uid,d.id,JSON.stringify(m));
   const key=randomBytes(32).toString('hex');keys.set(m.uid,key);
   live.set(d.id,{...m,binding:binding(d),ttl:Math.max(30000,m.period*3000),seen:new Set()});
   save({...m,kind:op,at:now});return {key,uid:m.uid};
  }
  check(active&&x.uid===active.uid,'采集已结束或编号不符');
  db.prepare('UPDATE runs SET closed=? WHERE uid=?').run(now,x.uid);
  keys.delete(x.uid);live.delete(d.id);
  save({kind:'endRun',uid:x.uid,id:d.id,at:now,by:x.by});
  return {ok:true};
 }
 function feed(key,x){
  check(key&&keys.get(x.uid)===key,'采集凭证无效');
  const m=JSON.parse(db.prepare('SELECT meta FROM runs WHERE uid=? AND closed IS NULL').get(x.uid).meta);
  const d=get(m.id),at=Date.now();
  check(x.source==='module-live'&&x.gateway===m.gateway&&x.drive===m.drive&&d.b?.drive===m.drive&&d.b.gateway===m.gateway&&live.get(m.id)?.ver===d.ver&&at>=m.begin,'来源或绑定不匹配');
  const p={at,type:x.type,gateway:m.gateway,drive:m.drive,deviceId:m.id,bindingVersion:m.ver,uid:randomUUID(),topic:x.topic,source:'module-live',run:m.uid,ver:m.ver,retained:false,backfill:false};
  const s=live.get(m.id);
  if(d.b.archive)check(['power','meter'].includes(x.type),'该档案仅采集已核计量字段');
  if(x.type==='heartbeat'||x.type==='watch'){
   check(x.retained===false&&x.backfill===false&&Number.isSafeInteger(x.time)&&x.time>=m.begin&&x.time<=at&&at-x.time<s.ttl&&x.time>(s[x.type]??0),'无效或过期心跳');
   if(x.type==='watch'&&(!s.watch||x.time-s.watch>=s.ttl))s.since=x.time;
   if(x.type==='heartbeat'){
    s.first??=x.time;s.count=(s.count||0)+1;
    if(s.heartbeat)s.gap=Math.max(s.gap||0,x.time-s.heartbeat);
   }
   s[x.type]=x.time;
   return {at,uid:p.uid};
  }
  if(s.heartbeatOnly)throw Error('本轮仅验证心跳');
  if(x.type==='gnss'){
   check(x.method==='GNSS'&&x.valid===true&&x.backfill===false&&x.retained===false&&Number.isSafeInteger(x.time)&&x.time>=m.begin&&x.time<=at&&at-x.time<=60000,'定位来源或时间无效');
   check(typeof x.seq==='string'&&x.seq.trim()&&x.seq.length<=200&&typeof x.ref==='string'&&x.ref.trim()&&x.ref.length<=200,'缺少定位序号或原始证据');
   check(!db.prepare("SELECT 1 FROM packets WHERE run=? AND json_extract(body,'$.type')='gnss' AND json_extract(body,'$.seq')=?").get(x.uid,x.seq.trim()),'重复定位');
   Object.assign(p,point(x),{seq:x.seq.trim(),time:x.time,valid:true,ref:x.ref.trim()});
  }else if(x.type==='drive'){
   check(x.retained===false&&x.backfill===false&&Number.isSafeInteger(x.time)&&x.time>=m.begin&&x.time<=at&&at-x.time<30000&&x.time>(s.data??0),'读数过期');
   const seq=typeof x.seq==='string'?x.seq.trim():'';
   check(seq&&seq.length<=200,'重复或缺少采集序号');
   const seqKey=(x.boot===undefined?'':String(x.boot)+'/')+seq;
   check(!s.seen.has(seqKey),'重复或缺少采集序号');
   const previous=s.lastSeq;
   if(x.boot===undefined&&/^\d+$/.test(seq)&&/^\d+$/.test(previous||'')&&Number(seq)<=Number(previous))throw Error('序号复用风险，请补充模块启动代次后复验');
   const protocol=require('./serial.cjs'),requests=protocol.requests(m.station);
   check(Array.isArray(x.exchanges)&&x.exchanges.length===3,'需要同轮三组请求和响应');
   const frames=x.exchanges.map(({tx,rx},i)=>{
    check(typeof tx==='string'&&tx.toLowerCase()===requests[i].toString('hex')&&typeof rx==='string'&&/^(?:[0-9a-f]{2}){7,20}$/i.test(rx),'C 厂寄存器或响应格式不符');
    return rx.match(/../g).join('-');
   });
   const {values}=protocol.parse(frames.join('\n'),m.station);
   Object.assign(p,{time:x.time,sampleAt:x.time,receiveAt:at,seq,boot:x.boot===undefined?null:String(x.boot),valid:true,backfill:false,retained:false,exchanges:x.exchanges,values,frames});
  }else if(x.type==='power'){
   Object.assign(p,require('./power.cjs').sample(db,d,x,at,m.begin));
   check(!db.prepare("SELECT 1 FROM packets WHERE json_extract(body,'$.type')='power' AND json_extract(body,'$.deviceId')=? AND json_extract(body,'$.side')=? AND json_extract(body,'$.time')=? AND json_extract(body,'$.method')=?").get(d.id,p.side,p.time,p.method)&&!db.prepare("SELECT 1 FROM packets WHERE json_extract(body,'$.type')='power' AND json_extract(body,'$.profile')=? AND json_extract(body,'$.seq')=?").get(p.profile,p.seq),'重复功率样本');
  }else if(x.type==='meter'){
   check(Number.isSafeInteger(x.time),'采样时间无效');
   const profile=db.prepare(`SELECT entry FROM evidence WHERE job=? AND json_extract(entry,'$.kind')='meter'
    AND json_extract(entry,'$.source')='核表登记' AND json_extract(entry,'$.side')=(
     SELECT json_extract(entry,'$.side') FROM evidence WHERE job=? AND json_extract(entry,'$.kind')='meter'
     AND json_extract(entry,'$.meter')=? AND json_extract(entry,'$.forward')=1 LIMIT 1)
    AND json_extract(entry,'$.time')<=? ORDER BY json_extract(entry,'$.time') DESC LIMIT 1`).get(d.id,d.id,x.meter,x.time);
   check(profile,'请先登记已核表计与倍率');
   const a=JSON.parse(profile.entry);
   check((x.valid===undefined||x.valid===true)&&(x.forward===undefined||x.forward===true)&&
    (x.range===undefined||x.range===a.range),'表计有效性、方向或范围不符');
   check((x.side===undefined||x.side===a.side)&&(x.binding===undefined||x.binding===a.binding)&&a.forward===true&&
    a.binding===(d.meterBinding||d.uid)&&a.drive===m.drive&&a.gateway===m.gateway&&a.meter===x.meter&&a.unit===x.unit&&
    a.scale===x.scale&&x.time>a.time&&(x.time>=m.begin||x.backfill===true&&x.binding===a.binding)&&
    x.retained===false&&typeof x.reset==='boolean','表计或换算版本不符');
   check(typeof x.ref==='string'&&x.ref.trim()&&x.ref.length<=200,'缺少报文索引');
   const later=db.prepare("SELECT min(json_extract(entry,'$.time')) AS t FROM evidence WHERE job=? AND json_extract(entry,'$.kind')='meter' AND json_extract(entry,'$.side')=? AND json_extract(entry,'$.time')>=?").get(d.id,a.side,x.time);
   check(later.t!==x.time,'该整点已采集');
   Object.assign(p,require('./energy.cjs').reading({...x,confirm:true}),{ref:x.ref,meter:x.meter,profile:a.uid,side:a.side,
    range:a.range,forward:true,binding:a.binding,backfill:x.backfill===true,revision:x.backfill===true||later.t!=null});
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
   if(p.type==='gnss')save({...m,...p,kind:'position',seq:m.uid+'/'+p.seq,method:'GNSS',source:'网关定位',sampleAt:p.time,receiveAt:at});
   else if(p.valid&&p.lat!=null)save({...m,kind:'position',uid:p.uid,seq:p.uid,ref:x.uid,at:at,time:null,sampleAt:null,receiveAt:at,method:'GPSINFO',crs:'GCJ-02',accuracy:null,valid:false,
    lat:p.lat,lon:p.lon,cell:p.cell,clock:'仅接收时刻，定位时间未知',source:'模块上行（基站估位）'});
   db.exec('COMMIT');
  }catch(err){db.exec('ROLLBACK');throw err}
  if(p.valid&&p.csq!=null)s.signal={csq:p.csq,at:p.at};
  if(p.type==='drive'){
   s.seen.add((p.boot?String(p.boot)+'/':'')+p.seq);s.lastSeq=p.seq;s.data=p.time;s.values=p.values;
   s.full={source:'module-live',run:m.uid,seq:p.seq,time:p.time,values:p.values,frames:p.frames,exchanges:p.exchanges};
  }
  if(p.type==='push'&&p.valid&&!s.seen.has(p.seq.trim())){
   s.seen.add(p.seq.trim());
   if(at-p.time<30000&&p.time>(s.data??0)){
    s.data=p.time;s.full=null;
    const [bus,out]=p.voltages.at(-1);
    s.values={bus:bus/10,out};
   }
  }
  return {at,uid:p.uid};
 }
 function diagnostics(d){
  const s=live.get(d.id);
  if(!link(d))return null;
  return {begin:s.begin,commission:s.commission,heartbeatOnly:s.heartbeatOnly,heartbeat:s.heartbeat,count:s.count||0,gap:s.gap,signal:s.signal,
   sample:reading(d)?'完整采集':link(d).values?'双电压':'未收到有效读数'};
 }
 function report(d){
  const s=live.get(d.id);
  if(!link(d)||s.heartbeatOnly||s.commission)return null;
  const row=db.prepare('SELECT * FROM runs WHERE uid=? AND closed IS NULL').get(s.uid);
  if(!row)return null;
  const {stage,summary}=snapshot(row);
  return {begin:s.begin,stage,summary,at:Date.now()};
 }
 return {list,action,feed,link,advance,reading,diagnostics,report};
}
module.exports={capture,parseRadio};
