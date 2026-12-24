'use strict';
const {randomBytes,createHash,randomUUID}=require('node:crypto');
const {polygon,polygonDistance}=require('./geometry.cjs');
const {reading,hourly,summary}=require('./energy.cjs');
const hash=s=>createHash('sha256').update(s).digest('hex');
function check(ok,msg='请核对记录'){if(!ok)throw Error(msg)}
function required(s){check(typeof s==='string'&&s.trim()&&s.length<=200);return s.trim()}
function point(p,optional=false){
 check(Number.isFinite(p.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p.lon)&&Math.abs(p.lon)<=180&&(p.lat||p.lon)&&['WGS84','GCJ-02','BD-09'].includes(p.crs)&&(optional&&p.accuracy==null||Number.isFinite(p.accuracy)&&p.accuracy>0),'位置或精度无效');
 return {lat:p.lat,lon:p.lon,accuracy:p.accuracy,crs:p.crs};
}
function phonePoint(p){
 if(!p)return null;
 try{
  check(Number.isSafeInteger(p.time)&&p.time<=Date.now()&&Date.now()-p.time<=60000&&p.crs==='WGS84');
  return {...point(p),time:p.time,source:'手机定位'};
 }catch{return null}
}
function distance(a,b){
 const r=Math.PI/180;
 return 6371000*r*Math.hypot(a.lat-b.lat,(a.lon-b.lon)*Math.cos((a.lat+b.lat)*r/2));
}
function fence(history,now){
 let last,latest,side,count=0,start,previous,event,state='定位未知';
 const events=[],seen=new Set();
 for(const x of history){
  if(x.kind==='approve'){
   if(event){
    event.migratedAt=x.at;event.migration=x.uid;event.migrationReason='围栏版本更新';event=null;
   }
   last=x;latest=null;count=0;seen.clear();state='定位未知';continue;
  }
  if(x.kind!=='position'||seen.has(x.seq))continue;
  seen.add(x.seq);
  if(x.time<(last?.at||0)||x.time<=(latest?.time||0)||x.time>x.at||x.at-x.time>60000)continue;
  const valid=!!last&&x.valid===true&&x.method==='GNSS'&&x.crs===last.crs&&Number.isFinite(x.accuracy)&&x.accuracy<=last.limit;
  if(!valid){
   latest=x;count=0;state='定位未知';continue;
  }
  if(latest&&latest.valid&&x.lat===latest.lat&&x.lon===latest.lon&&x.crs===latest.crs)continue;
  latest=x;
  const delta=last.vertices?polygonDistance(x,last):distance(x,last)-last.radius,buffer=Math.max(20,x.accuracy);
  if(Math.abs(delta)<=buffer){state='边界待定';count=0;continue}
  const outside=delta>0;
  if(!count||outside!==side||x.time-previous>25000){start=x.time;count=0}
  previous=x.time;side=outside;count++;
  const confirmed=count>=3&&x.time-start>=30000;
  if(outside&&confirmed&&!event){
   event={id:x.uid,version:last.uid,opened:x.time};events.push(event);
  }
  if(event&&outside)event.last=x.time;
  if(event&&!outside&&confirmed){event.recovered=x.time;event.recovery=x.uid;event=null}
  state=outside?(event?'越界报警':'疑似越界'):(event?'待恢复':'围栏内');
 }
 if(!latest||now-latest.time>60000)state='定位未知';
 return {center:last,latest,state,events};
}
function radio(x){
 const {begin,end,period,stage,signals,reports,restore}=x;
 check(['G','U','F','E'].includes(stage)&&[begin,end,period].every(Number.isSafeInteger)&&begin>0&&end>begin&&end<=Date.now()&&period>0);
 check(Array.isArray(signals)&&Array.isArray(reports));
 const valid=[],seen=new Set(),slots=new Set(),times=[];
 let duplicates=0;
 let unknown=0,timeout=0,reconnect=null;
 for(const {at,csq} of signals){
  check(Number.isSafeInteger(at)&&at>=begin&&at<end);
  if(csq===99)unknown++;
  else if(csq==='timeout')timeout++;
  else {check(Number.isInteger(csq)&&csq>=0&&csq<=31);valid.push(csq)}
 }
 valid.sort((a,b)=>a-b);
 if(restore!=null)check(Number.isSafeInteger(restore)&&restore>=end&&restore<=Date.now());
 for(const r of [...reports].sort((a,b)=>a.at-b.at)){
  if(!['push','drive'].includes(r.type)||r.gateway!==x.gateway||(x.drive&&r.drive&&r.drive!==x.drive)||r.valid!==true||r.backfill!==false||r.retained===true||r.source&&r.source!=='module-live')continue;
  const seq=required(r.seq);
  check(Number.isSafeInteger(r.time)&&Number.isSafeInteger(r.at)&&r.at<=Date.now());
  if(r.time>r.at||r.time<begin)continue;
  if(seen.has(seq)){if(r.at<end)duplicates++;continue}
  seen.add(seq);
  if(r.at<end){
   slots.add(Math.floor((r.at-begin)/(period*1000)));
   times.push(r.at);
  }
  if(restore!=null&&r.at>=restore&&reconnect===null)reconnect=(r.at-restore)/1000;
 }
 let prev=begin,gap=0;
 for(const at of [...times,end]){gap=Math.max(gap,at-prev);prev=at}
 const n=valid.length,expected=Math.ceil((end-begin)/(period*1000));
 const overrun=times.length>expected;
 return {min:valid[0]??null,median:n?(valid[Math.floor(n/2)]+valid[Math.floor((n-1)/2)])/2:null,unknown,timeout,
  expected,received:slots.size,rate:Math.min(1,slots.size/expected),missed:Math.max(0,expected-slots.size),extra:Math.max(0,times.length-slots.size),duplicates,overrun,gapSeconds:gap/1000,reconnectSeconds:reconnect,result:overrun?'超出计划窗口，待复验':'待复验'};
}
function acceptance(db,get,status){
 db.exec('CREATE TABLE IF NOT EXISTS evidence(job TEXT,entry TEXT); CREATE TABLE IF NOT EXISTS grants(id TEXT PRIMARY KEY, digest TEXT UNIQUE,job TEXT,tenant TEXT,person TEXT,expires INTEGER,parent TEXT,revoked INTEGER)');
 const auth=require('./identity.cjs').identity(db),alerts=require('./alerts.cjs').alerts(db);
 const capture=require('./capture.cjs').capture(db,get,radio,point);
 db.exec('CREATE TABLE IF NOT EXISTS geo_access(grant_id TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS bundles(digest TEXT,member TEXT UNIQUE)');
 const history=id=>db.prepare('SELECT entry FROM evidence WHERE job=? ORDER BY rowid').all(id).map(r=>JSON.parse(r.entry));
 function energy(d,x={},since=0,admin=false){
  const side=x.side??'进线';
  check(['进线','输出','共表'].includes(side)&&(admin||side!=='共表'),'计量范围无效');
  const entries=db.prepare("SELECT entry FROM evidence WHERE job=? AND json_extract(entry,'$.kind')='meter'").all(d.id).map(r=>JSON.parse(r.entry));
  const now=Date.now();
  const samples=x.method==='实测'?[]:db.prepare("SELECT body FROM packets WHERE json_extract(body,'$.type')='power' AND json_extract(body,'$.deviceId')=? AND json_extract(body,'$.side')=? AND json_extract(body,'$.time')>=?").all(d.id,side,since);
  const report=summary(entries.concat(samples.map(r=>JSON.parse(r.body))),{now,side,method:x.method,period:x.period,date:x.date,since,admin});
  if(admin&&report.samples?.length){
   const used=new Set(report.samples.map(p=>p.profile));
   report.profiles=history(d.id).filter(p=>p.kind==='powerProfile'&&used.has(p.uid));
  }
  return report;
 }
 function location(d){
  const h=history(d.id).filter(e=>e.drive===d.b?.drive&&e.gateway===d.b?.gateway);
  const {state,latest,events}=fence(h,Date.now());
  for(const event of events){
   const handled=h.find(e=>e.kind==='handle'&&e.event===event.id);
   if(handled){event.ackAt=handled.at;event.ackBy=handled.by}
  }
  return {state,time:latest?.time,method:latest?.method,events};
 }
 const grants=id=>db.prepare('SELECT id,tenant,person,expires,parent,revoked FROM grants WHERE job=?').all(id);
 const save=e=>db.prepare('INSERT INTO evidence VALUES(?,?)').run(e.id,JSON.stringify(e));
 const lease=id=>history(id).findLast(e=>e.kind==='lease');
 const pairing=g=>history(g.job).find(e=>e.kind==='preflightGrant'&&e.grant===g.id&&e.paired);
 function authorizePhone(d){
  const at=Date.now(),expires=Math.min(at+3600000,lease(d.id)?.end??Infinity);
  const {key,uid}=admin('grant',{id:d.id,tenant:d.assignment.tenant,expires});
  const {baud,format,drive,gateway,station}=d.b;
  save({kind:'preflightGrant',id:d.id,at,grant:uid,requestControl:true,baud,format,drive,gateway,station,
   paired:true,review:d.review.at,by:d.review.login,installer:d.work.installer});
  return auth.session(hash(key),expires);
 }
 function allowed(g){
  const d=get(g.job),l=lease(g.job),now=Date.now();
  const p=pairing(g);
  if(p&&(p.review!==d.review?.at||p.gateway!==d.b?.gateway||p.drive!==d.b?.drive||p.station!==d.b?.station))return false;
  return !g.revoked&&g.expires>now&&d.assignment?.tenant===g.tenant&&(!l||l.start<=now&&now<l.end&&g.expires<=l.end);
 }
 function members(key){
  const digest=auth.scope(key);
  const rows=db.prepare('SELECT * FROM grants WHERE digest=? OR id IN (SELECT member FROM bundles WHERE digest=?)').all(digest,digest).filter(allowed);
  check(rows.length,'未授权或已过期');return rows;
 }
 const eligible=(g,d)=>canCheck(g,d)&&history(d.id).some(e=>e.kind==='preflightGrant'&&e.grant===g.id&&e.requestControl===true&&e.baud===d.b.baud&&e.format===d.b.format);
 const isf=require('./commission.cjs').commission({get,capture,save,members,eligible});
 function admin(op,x){
  if(op==='endRun')check(!isf.owns(x.uid),'请在现场调试中断开连接');
  const d=get(x.id),at=Date.now(),h=history(d.id);
  if(op==='evidence')return {notices:alerts.list(d.id,location(d).events),hours:hourly(h),runs:capture.list(d.id),history:h,...fence(h.filter(e=>e.drive===d.b?.drive&&e.gateway===d.b?.gateway),at),events:location(d).events,grants:grants(d.id)};
  check(d.b&&d.assignment,'请先完成模板建档和分配');
  if(['beginRun','endRun'].includes(op))return capture.action(op,x);
  if(op==='energy')return energy(d,x,0,true);
  if(op==='powerProfile'||op==='meter'){
   check(!h.some(p=>['meter','powerProfile'].includes(p.kind)&&p.side===x.side&&p.binding===(d.meterBinding||d.uid)&&p.range!==x.range?.trim()),'同一绑定和计量侧请使用相同计量范围');
  }
  if(op==='powerProfile'){
   const e=require('./power.cjs').profile(x,d,at);
   check(!h.some(p=>p.kind===op&&p.side===e.side&&p.method===e.method&&p.binding===e.binding&&p.version===e.version),'请更新模板版本');
   save(e);return e;
  }
  if(op==='meter'){
   check(['进线','输出','共表'].includes(x.side)&&x.forward===true,'请核对计量侧与正向累计有功电能');
   check(!x.source||x.source==='核表登记','仅接受已核实表计');
   check(!d.bindingAt||x.time>=d.bindingAt,'早于当前绑定');
   const meter=required(x.meter).toUpperCase(),range=required(x.range);
   check(!db.prepare("SELECT 1 FROM evidence WHERE job<>? AND json_extract(entry,'$.kind')='meter' AND upper(json_extract(entry,'$.meter'))=?").get(d.id,meter),'该表已有登记设备，共表只登记一次');
   check(!h.some(p=>p.kind==='meter'&&p.meter===meter&&p.side&&(p.side!==x.side||p.range!==range)),'同一表计范围不一致');
   const e={id:d.id,kind:op,uid:randomUUID(),at,by:required(x.by),source:'核表登记',meter,side:x.side,range,forward:true,binding:d.meterBinding||d.uid,revision:h.some(p=>p.kind==='meter'&&p.side===x.side&&p.time>x.time)||!!db.prepare("SELECT 1 FROM packets WHERE json_extract(body,'$.type')='power' AND json_extract(body,'$.deviceId')=? AND json_extract(body,'$.side')=? AND json_extract(body,'$.time') BETWEEN ? AND ?").get(d.id,x.side,x.time-3600000,x.time+3600000),ref:required(x.ref),drive:d.b.drive,gateway:d.b.gateway,...reading(x)};
   check(!h.some(p=>p.kind==='meter'&&p.side===e.side&&p.time===e.time),'该整点已有读数，请复核');
   save(e);return e;
  }
  if(op==='threshold'){
   check(Number.isInteger(x.seconds)&&x.seconds>0&&x.seconds<=86400,'请填写 1 至 86400 秒');
   const entry={id:d.id,kind:op,at,by:required(x.by),seconds:x.seconds};save(entry);return entry;
  }
  if(op==='lease'&&x.ids){
   check(Array.isArray(x.ids)&&x.ids.includes(d.id)&&x.ids.length<=100);
   db.exec('BEGIN IMMEDIATE');
   try{
    for(const id of new Set(x.ids))admin(op,{...x,id,ids:null});
    db.exec('COMMIT');return {ok:true};
   }catch(err){db.exec('ROLLBACK');throw err}
  }
  if(op==='lease'){
   check(x.tenant===d.assignment.tenant&&Number.isSafeInteger(x.start)&&Number.isSafeInteger(x.end)&&x.end>x.start,'请核对租户与起止时间');
   const entry={kind:op,id:d.id,uid:randomUUID(),at,by:required(x.by),owner:required(x.owner),tenant:x.tenant,start:x.start,end:x.end,ref:required(x.ref)};
   db.exec('SAVEPOINT apply_lease');
   try{
    save(entry);
    db.prepare('UPDATE grants SET revoked=? WHERE job=? AND revoked IS NULL AND (expires>? OR ? > ? OR parent IN (SELECT id FROM grants WHERE job=? AND expires>?))').run(at,d.id,x.end,x.start,at,d.id,x.end);
    db.exec('RELEASE apply_lease');
   }catch(err){db.exec('ROLLBACK TO apply_lease; RELEASE apply_lease');throw err}
   return entry;
  }
  if(op==='handle'){
   const e={id:d.id,drive:d.b.drive,gateway:d.b.gateway,kind:op,at,...auth.sign(x),event:required(x.event),note:required(x.note)};
   save(e);return e;
  }
  if(op==='grant'&&x.ids){
   if(x.requestControl)check(x.preflight===true,'请同时授权启停条件检查');
   if(x.preflight)check(x.login&&x.password,'启停检查需使用租户账号');
   check(!x.parent&&Array.isArray(x.ids)&&x.ids.includes(d.id)&&x.ids.length<=100);
   const key=randomBytes(24).toString('hex');
   db.exec('BEGIN IMMEDIATE');
   try{
    for(const id of new Set(x.ids)){
     const result=admin('grant',{id,tenant:x.tenant,expires:x.expires,geo:x.geo});
     if(x.preflight===true){
      const job=get(id);
      check(job.template?.vendor==='C'&&!job.b.archive,'仅支持 C 厂已绑定设备');
      save({id,at,kind:'preflightGrant',requestControl:x.requestControl===true,baud:job.b.baud,format:job.b.format,grant:result.uid,drive:job.b.drive,gateway:job.b.gateway,station:job.b.station});
     }
     db.prepare('INSERT INTO bundles VALUES(?,?)').run(hash(key),result.uid);
    }
    if(x.login||x.password)auth.add(x.login,x.password,hash(key));
    db.exec('COMMIT');return x.login?{login:x.login}:{key};
   }catch(err){db.exec('ROLLBACK');throw err}
  }
  if(op==='grant'){
   const parent=x.parent||null,tenant=d.assignment.tenant;
   check(Number.isSafeInteger(x.expires)&&x.expires>at&&x.tenant===tenant,'租户或期限不符');
   if(parent)check(grants(d.id).some(g=>g.id===parent&&!pairing({...g,job:d.id})&&!g.revoked&&!g.parent&&g.tenant===tenant&&g.expires>=x.expires),'分享不得超过租户授权');
   const l=lease(d.id);
   check(!l||l.start<=at&&x.expires<=l.end,'授权须在有效租期内');
   const key=randomBytes(24).toString('hex'),uid=randomUUID(),person=parent?required(x.person):tenant;
   db.prepare('INSERT INTO grants VALUES(?,?,?,?,?,?,?,NULL)').run(uid,hash(key),d.id,tenant,person,x.expires,parent);
   const geo=x.geo===true&&!parent;
   if(geo)db.prepare('INSERT INTO geo_access VALUES(?)').run(uid);
   save({id:d.id,kind:op,at,uid,person,parent,expires:x.expires,geo});
   return {key,uid};
  }
  if(op==='revoke'){
   check(db.prepare('UPDATE grants SET revoked=? WHERE job=? AND (id=? OR parent=?) AND revoked IS NULL').run(at,d.id,x.grant,x.grant).changes);
   save({id:d.id,kind:op,at,grant:x.grant});return {ok:true};
  }
  const signer=['approve','propose'].includes(op)?auth.sign(x):{by:required(x.by)};
  const e={uid:randomUUID(),kind:op,at,...signer,gateway:d.b.gateway,drive:d.b.drive,ver:d.ver};
  if(op==='propose'){
   check(Number.isFinite(x.limit)&&x.limit>0);
   Object.assign(e,point(x),{reason:required(x.reason),limit:x.limit});
   if(x.vertices)e.vertices=polygon(x);
   else {check(Number.isFinite(x.radius)&&x.radius>Math.max(20,x.limit,x.accuracy),'半径须大于缓冲区');e.radius=x.radius}
  }else if(op==='approve'){
   const p=h.findLast(v=>['propose','approve'].includes(v.kind));
   check(p?.kind==='propose'&&p.uid===x.proposal&&p.login&&p.login!==e.login&&p.by!==e.by&&p.gateway===e.gateway&&p.drive===e.drive,'请由另一人复核最新申请');
   Object.assign(e,point(p),{proposal:p.uid,radius:p.radius,vertices:p.vertices,limit:p.limit});
  }else if(op==='position'||op==='radio'){
   check(x.gateway===e.gateway&&x.drive===e.drive&&x.ver===d.ver,'绑定不符');
   e.ref=required(x.ref);
   if(op==='radio'){
    e.record=x.record;check(x.record.gateway===e.gateway&&x.record.drive===e.drive);e.summary=radio(x.record);
   }else{
    check(!['demo','replay','assistant'].includes(x.source)&&['GPSINFO','基站','GNSS'].includes(x.method)&&Number.isSafeInteger(x.time)&&x.time>0&&typeof x.valid==='boolean');
    Object.assign(e,point(x,true),{accuracy:x.accuracy??null,time:x.time,seq:required(x.seq),method:x.method,valid:x.valid&&x.accuracy!=null,cell:x.cell??null});
   }
  }else throw Error('不支持的记录');
  db.prepare('INSERT INTO evidence VALUES(?,?)').run(d.id,JSON.stringify(e));
  return e;
 }
 function canCheck(g,d){
  return !g.parent&&d.b&&!d.b.archive&&d.template?.vendor==='C'&&history(d.id).some(e=>e.kind==='preflightGrant'&&e.grant===g.id&&e.gateway===d.b?.gateway&&e.drive===d.b?.drive&&e.station===d.b?.station);
 }
 function interlocks(d){
  const r=capture.reading(d);
  if(d.closed||!d.review||!d.work?.done)return {reason:'安装尚未复核'};
  if(!r)return {reason:'缺少有效的变频器读数'};
  if(r.values.fault!==0)return {reason:'变频器故障待核'};
  if(![1,2,3].includes(r.values.state))return {reason:'运行状态未知'};
  return {time:r.time,action:r.values.state===3?'start':'stop'};
 }
 function mobile(key,x={}){
  if(x.op==='login'){
   const session=auth.login(x.login,x.password);
   members(session.key);return session;
  }
  if(x.op==='logout'){auth.logout(key);return {ok:true}}
  const rows=members(key);
  if(x.op==='energy'){
   const g=rows.find(r=>r.job===x.id);
   check(g&&!pairing(g),'无用电查看权限');
   const grant=history(g.job).find(e=>e.kind==='grant'&&e.uid===g.id);
   check(grant,'缺授权生效记录');
   return energy(get(g.job),x,Math.max(grant.at,lease(g.job)?.start||0));
  }
  if(x.op==='isfRequest'){
   const grant=rows.find(g=>g.job===x.id&&!g.parent);
   check(grant&&eligible(grant,get(x.id)));
   return isf.request(key,grant,x);
  }
  if(x.op==='fieldReport'){
   const g=rows.find(r=>r.job===x.id&&!r.parent);
   check(g&&canCheck(g,get(g.job)),'无检查权限');
   return {report:capture.report(get(g.job))};
  }
  if(x.op==='preflight'){
   const g=rows.find(r=>r.job===x.id&&!r.parent);
   check(g&&['start','stop'].includes(x.action)&&Object.keys(x).every(k=>['id','op','action','time'].includes(k)),'无检查权限');
   const d=get(g.job);
   check(canCheck(g,d),'无检查权限');
   const current=interlocks(d);
   const reason=current.reason||(x.time!==current.time?'读数已更新，请重新核对':current.action!==x.action?'当前状态不符':'现场许可与硬件联锁未确认');
   save({kind:'preflight',id:d.id,at:Date.now(),grant:g.id,action:x.action,time:current.time,reason,sent:false});
   return {sent:false,reason};
  }
  if(x.op==='mark'){
   const g=rows.find(r=>r.job===x.id);
   check(g);
   const events=db.prepare('SELECT 1 FROM geo_access WHERE grant_id=?').get(g.id)?location(get(g.job)).events:[];
   check(alerts.inbox(g,events).some(n=>n.uid===x.uid));
   alerts.mark(g,x.uid);return {ok:true};
  }
  if(x.op){
   const g=rows.find(r=>r.job===x.id&&!r.parent);
   check(g&&!pairing(g),'仅租户可管理名下设备');
   if(x.op==='share')return admin('grant',{id:g.job,tenant:g.tenant,person:x.person,parent:g.id,expires:x.expires});
   check(x.op==='revoke'&&grants(g.job).some(c=>c.parent===g.id&&c.id===x.grant),'无权撤销');
   return admin('revoke',{id:g.job,grant:x.grant});
  }
  return rows.map(g=>{
   const d=get(g.job);
   let geo;
   if(!g.parent&&db.prepare('SELECT 1 FROM geo_access WHERE grant_id=?').get(g.id)){
    const h=history(d.id).filter(e=>e.drive===d.b?.drive&&e.gateway===d.b?.gateway);
    const {state,latest,center}=fence(h,Date.now());
    const {events}=location(d);
    const publicPoint=p=>p&&({lat:p.lat,lon:p.lon,time:p.time||p.at,accuracy:p.accuracy,crs:p.crs,method:p.method});
    geo={state,latest:publicPoint(latest),installation:publicPoint(d.work?.installation),corrected:publicPoint(center),events:events.map(({id,opened,last,ackAt,recovered})=>({id,opened,last,ackAt,recovered}))};
   }
   const allowed=canCheck(g,d);
   const field=allowed?{control:eligible(g,d)?isf.view(d.id):undefined,xml:d.template.xml?.version,station:d.b.station,baud:d.b.baud,format:d.b.format,
    gateway:d.b.gateway,drive:d.b.drive,run:capture.diagnostics(d),detected:!!d.work?.readAt,
    photos:Number(!!d.work?.motor)+Number(!!d.work?.cabinet),submitted:!!d.work?.done,reviewed:!!d.review}:undefined;
   return {...status(d),field,preflight:allowed?interlocks(d):undefined,notices:alerts.inbox(g,geo?.events||[]),geo,place:d.site.address,person:g.person,expires:g.expires,shared:!!g.parent,paired:!!pairing(g),
    shares:g.parent?[]:grants(g.job).filter(c=>c.parent===g.id&&!c.revoked).map(({id,person,expires})=>({id,person,expires}))};
  });
 }
 function recordExport(id,by,meta){get(id);save({id,kind:'生成验收证据',...meta,by:required(by)})}
 const access=key=>mobile(key)[0];
 return {isf,energy,authorizePhone,admin,access,mobile,history,location,capture,lease,recordExport,sign:auth.sign,technicians:auth.manage};
}
module.exports={acceptance,phonePoint,fence,radio};
