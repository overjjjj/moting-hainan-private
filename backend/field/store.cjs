'use strict';
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const {decode}=require('../faults/record.cjs');
const defaults=require('./profiles/defaults.json');
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {acceptance,phonePoint}=require('./acceptance.cjs');
const merge=require('./merge.cjs');
const serial=require('./serial.cjs');
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const text=(x,n=100)=>{check(typeof x==='string'&&x.trim()&&x.length<=n&&!/[\x00-\x1f]/.test(x),'请填写完整，单项不超过 '+n+' 字');return x.trim()};
function number(x,max,min=0.001){
 check((typeof x==='number'||typeof x==='string'&&x.trim())&&Number.isFinite(+x)&&+x>=min&&+x<=max,'数值范围为 '+min+' 至 '+max);
 return +x;
}
function profile(x){
 const p={};
 for(const k of ['name','tech','maker','model','serial'])p[k]=text(x[k]);
 for(const k of ['kw','volts','amps'])p[k]=number(x[k],100000);
 return p;
}
function binding(x){
 const b={};
 for(const k of ['drive','gateway','format','baud','station'])b[k]=text(x[k]).toUpperCase();
 check(['8N1','8N2','8E1','8O1'].includes(b.format)&&['1200','2400','4800','9600','19200','38400','57600','115200'].includes(b.baud)&&/^[1-9]\d{0,2}$/.test(b.station)&&+b.station<=247,'请核对网关侧通信参数及站号');
 check(b.drive!==b.gateway,'变频器和模块不能共用同一个编号');
 return {...b,transport:'gateway',driver:'C厂 ISF100B'};
}
function site(x){
 const v={address:text(x.address,180),note:String(x.note||'').slice(0,1000)};
 check((x.lat==='')===(x.lon===''),'请同时填写经纬度，或一并留空暂存');
 if(x.lat!==''&&x.lon!==''){
  v.lat=number(x.lat,90,-90);v.lon=number(x.lon,180,-180);
  check(v.lat||v.lon,'请核对坐标');
  v.method=x.method==='手机定位'?x.method:'手填';
  if(v.method==='手机定位')v.accuracy=number(x.accuracy,100000,0);
 }
 return v;
}
// 快速建档须确认铭牌与模板一致；复核后逐项对照建档快照，不从实时值推算额定值。
function ratings(d){
 const motor=d.template?.motor;
 const fields=[['kw','功率','kW'],['volts','电压','V'],['amps','电流','A'],['hz','频率','Hz'],['rpm','转速','r/min']];
 return fields.map(([key,label,unit])=>{
  const value=d.p[key];
  const checked=d.review&&Number.isFinite(value)&&value>0&&motor?.[key]===value;
  return ['额定'+label,checked?value+' '+unit:'待核'];
 });
}
function create(file,book,read){
 const db=new DatabaseSync(file);
 db.exec(`PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;
 CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,mode TEXT,ver INTEGER,data TEXT,drive TEXT,gateway TEXT,motor TEXT,
 UNIQUE(mode,drive),UNIQUE(mode,gateway),UNIQUE(mode,motor));
 CREATE TABLE IF NOT EXISTS photos(job TEXT,id TEXT PRIMARY KEY,bytes BLOB);
 CREATE TABLE IF NOT EXISTS audit(job TEXT,ver INTEGER,at INTEGER,op TEXT,body TEXT,PRIMARY KEY(job,ver));`);
 db.exec('CREATE TABLE IF NOT EXISTS dictionary(at INTEGER,actor TEXT,edits TEXT)');
 const rules=require('../registry/book.cjs');
 book=[...book];
 function applyEdits(edits){
  for(const {id,after} of edits){
   const i=book.findIndex(r=>rules.identity(r)===id);
   if(i<0)book.push(after);else book[i]=after;
  }
 }
 const dictionaryLog=()=>db.prepare('SELECT * FROM dictionary ORDER BY rowid').all().map(r=>({at:r.at,by:r.actor,kind:'故障知识库',edits:JSON.parse(r.edits)}));
 for(const row of dictionaryLog())applyEdits(row.edits);
 function library(op,x){
  if(op==='bookList')return {book};
  if(op==='bookLog')return dictionaryLog();
  if(op==='bookPreview')return rules.preview(book,x.items,x.action);
  check(op==='bookSave'&&!busy,'请稍后重试');
  const edits=rules.changes(book,{mode:x.action,items:x.items});
  db.prepare('INSERT INTO dictionary VALUES(?,?,?)').run(Date.now(),text(x.by),JSON.stringify(edits));
  applyEdits(edits);
  return {count:edits.length};
 }
 const siteRows="SELECT data FROM jobs WHERE mode='site' AND json_extract(data,'$.mode')='site' AND json_extract(data,'$.code') LIKE 'HN1-%'";
 const readDevice=async d=>{
  const binding=d.b;
  if(!read){
   const result=extra.capture.reading(d);
   check(result,'未收到完整的 C 厂变频器上报');
   return result;
  }
  const result=await read(binding);
  check(result.source==='usb-rs485'&&Array.isArray(result.frames),'现场读取缺少原始通信帧');
  const parsed=serial.parse(result.frames.join('\n'),+binding.station);
  parsed.time=result.time;
  check(Number.isSafeInteger(parsed.time)&&Date.now()>=parsed.time&&Date.now()-parsed.time<30000,'读数时间无效');
  return parsed;
 };
 const get=id=>{const row=db.prepare(siteRows+' AND id=?').get(id);check(row,'未找到安装单');return JSON.parse(row.data)};
 const summary=()=>db.prepare(siteRows+' ORDER BY rowid DESC').all().map(({data})=>{
  const d=JSON.parse(data);return {id:d.id,name:d.p.name,address:d.site?.address,mode:d.mode,status:d.status,code:d.code};
 });
 function templates(){
  const files={};
  for(const [version,meta] of Object.entries(defaults.files)){
   const xml=fs.readFileSync(path.join(__dirname,'profiles',meta.file));
   check(createHash('sha256').update(xml).digest('hex')===meta.sha256,'模板文件与核定版本不符');
   files[version]={...meta,xml:xml.toString('base64')};
  }
  const recent=db.prepare(siteRows+' ORDER BY rowid DESC LIMIT 100').all().map(({data})=>JSON.parse(data));
  const choices=fn=>[...new Set(recent.map(fn).filter(Boolean))];
  return {...defaults,files,customer:choices(d=>d.assignment?.customer),tenant:choices(d=>d.assignment?.tenant),farm:choices(d=>d.assignment?.farm),tech:choices(d=>d.p.tech),address:choices(d=>d.site?.address)};
 }
 let busy=false;
 async function act(op,x,pair){
  check(x.mode===undefined||x.mode==='site','实机版仅接受现场档案');
  check(!busy,'其他操作进行中，请稍后刷新');busy=true;
  try{
   let d,blob,removed;
   if(op==='new'||op==='quick'){
    const quick=op==='quick';
    if(quick){
     check(typeof x.vendor==='string'&&Object.hasOwn(defaults.vendors,x.vendor),'请选择厂家');
     check(x.confirm===true,'请核对铭牌和模板');
     const m=defaults.motor;
     x={...x,mode:'site',id:x.id||'HN-'+randomUUID().slice(0,8),maker:'待核铭牌',model:'待核铭牌',name:text(x.name),kw:m.kw,volts:m.volts,amps:m.amps};
    }
    const id=text(x.id,40).toUpperCase();
    check(/^[A-Z0-9][A-Z0-9_-]*$/.test(id),'编号仅用字母、数字、短横线和下划线');
    check(!db.prepare('SELECT 1 FROM jobs WHERE id=?').get(id),'该编号已有安装单，请从首页继续');
    check(x.mode==='site'&&!id.startsWith('SIM-'),'请使用现场设备编号');
    d={id,mode:x.mode,ver:0,uid:randomUUID(),code:'HN1-'+randomUUID().replaceAll('-',''),p:profile(x),status:'安装中',photos:[],log:[]};
    if(quick){
     const vendor=defaults.vendors[x.vendor];
     const drive=text(x.drive).toUpperCase(),gateway=text(x.gateway).toUpperCase();
     check(drive!==gateway,'请核对变频器和模块编号');
     d.site=site({address:x.address,lat:'',lon:''});
     if(x.assigned){
      d.assignment={customer:text(x.customer),tenant:text(x.tenant),farm:text(x.farm)};
      if(x.cityCode){check(/^46[0-9]{4}$/.test(x.cityCode),'市县代码无效');d.assignment.cityCode=x.cityCode}
      d.status='待安装';
     }
     d.p.hz=defaults.motor.hz;d.p.rpm=defaults.motor.rpm;
     d.template={vendor:x.vendor,driver:vendor.name,source:'交货验收项 20261016',motor:defaults.motor,operation:defaults.operation,legacy:defaults.legacy};
     if(x.vendor==='C'){
      check(typeof x.version==='string'&&Object.hasOwn(defaults.files,x.version),'请选择 C 厂 XML 版本');
      templates();
      d.template.xml={version:x.version,...defaults.files[x.version]};
      d.b=binding(x);
     }else{
      check(!x.version,'其他厂家不能使用 C 厂 XML');
      d.b={drive,gateway,driver:vendor.name,archive:true};
      d.status='已建档，协议待核';
     }
    }
   }else{
    d=get(x.id);check(d.ver===x.ver,'安装单已变化，请刷新后核对，操作不会自动重发');
    check(!d.closed,'该记录已归档');
    if(['bind','profile','site','customer','mergeApply'].includes(op)&&extra.isf.view(d.id).connected)throw Error('修改档案前请先断开现场调试');
    if(d.b?.archive&&!['customer','mergeApply'].includes(op))throw Error('该厂家仅支持档案登记，不能检测或改绑为 C 厂');
    if(op==='mergeApply'){
     check(!db.prepare('SELECT 1 FROM runs WHERE job=? AND closed IS NULL').get(d.id),'请先封存采集轮次');
     merge.apply(d,x,extra.sign);
    }else if(op==='customer'){
     const before=d.assignment&&merge.snapshot(d);
     check(d.assignment&&x.tenant===d.assignment.tenant,'请核对租户，换租须重新办理授权');
     d.assignment={...d.assignment,customer:text(x.customer),farm:text(x.farm)};
     d.site.address=text(x.address,180);
     check(!x.cityCode||/^46[0-9]{4}$/.test(x.cityCode),'请核对市县代码');
     d.assignment.cityCode=x.cityCode||null;
     merge.update(d,before);
     d.correction={by:text(x.by),reason:text(x.reason),at:Date.now()};
    }else if(op==='refreshSite'){
     check(d.mode==='site'&&d.review&&d.b,'请先完成复核');
     try{
      const r=await readDevice(d);
      r.fault=decode(book,book.find(k=>k.vendor==='C'),{address:'8000',raw:r.values.fault,seen:r.time});
      d.reading=r;delete d.failure;
     }catch(e){delete d.reading;d.failure=e.message}
    }else if(op==='review'){
     check(x.confirm===true&&d.assignment&&d.b&&d.work?.done&&d.photos.includes(d.work.motor)&&d.photos.includes(d.work.cabinet)&&d.reading?.fault?.kind==='clear','请先完成分配、检测与两张安装照片');
     const signer=extra.sign(x,d.p.tech);
     check(!d.review&&d.work.installer!==signer.by,'本单已复核或安装人不能自审');
     check(x.panel===true&&d.reading.time===d.work.readAt,'请核对本次面板读数');
     if(d.reading.source==='module-live'){
      const current=extra.capture.reading(d);
      check(current&&d.work.run===current.run&&d.work.seq===d.reading.seq&&current.values.fault===0&&[1,2,3].includes(current.values.state),'请确认同一采集轮次仍有有效、无故障的变频器上报');
     }
     d.review={reading:d.reading,at:Date.now(),...signer,source:'现场只读复核'};
     d.status='已复核，真机待验收';
    }else if(op==='submitWork'){
     check(d.work?.motor&&d.work.cabinet&&d.reading?.fault.kind==='clear'&&d.work.readAt===d.reading.time,'请先检测并拍齐两张照片');
     d.work.done=Date.now();
     d.status=d.assignment?'待调试复核':'安装已提交，待复核';
    }else if(op==='finish'&&d.assignment)throw Error('请在调试验收页复核');
    else if(op==='profile'){
     const next=profile(x);
     check(next.serial===d.p.serial,'出厂编号已锁定，更换电机请新建档案');
     if(next.model!==d.p.model||next.maker!==d.p.maker){
      
      delete d.b;delete d.reading;delete d.failure;d.log=[];
     }
     if(d.template){
      check(['kw','volts','amps'].every(k=>next[k]===d.template.motor[k]),'额定参数与模板不符，请核对铭牌');
      next.hz=d.p.hz;next.rpm=d.p.rpm;
     }
     d.p=next;
    }else if(op==='bind'){
     const b=binding(x);
     if(JSON.stringify(b)!==JSON.stringify(d.b)){d.meterBinding=randomUUID();d.bindingAt=Date.now();d.b=b;delete d.reading;delete d.failure;d.log=[]}
    }else if(op==='read'){
     check(d.b,'请先绑定设备');
     check(!d.work?.readAt&&!d.work?.done&&!d.review&&!d.signed,'本单已检测，不能重复使用安装读数');
     if(x.worker)check(x.exclusive===true,'请先确认唯一轮询主站');
     delete d.failure;
     try{d.reading=await readDevice(d)}catch(e){delete d.reading;d.failure=e.message}
     if(d.reading){
      const {time,values}=d.reading;
      d.reading.fault=decode(book,book.find(r=>r.vendor==='C'),{address:'8000',raw:values.fault,seen:time});
      if(x.worker&&d.reading.fault.kind==='clear'&&[1,2,3].includes(values.state)){
       d.work={...d.work,confirmedAt:x.confirmedAt??Date.now(),run:d.reading.run,seq:d.reading.seq,readAt:time,installer:d.assignment?text(x.installer):null,installation:phonePoint(x.location)};
      }
     }
    }else if(op==='site')d.site=site(x);
    else if(op==='photo'){
     if(x.slot){
      check(['motor','cabinet'].includes(x.slot)&&d.work?.readAt,'请先检测');
      removed=d.work[x.slot];
      if(removed)d.photos=d.photos.filter(p=>p!==removed);
     }
     check(d.photos.length<6,'每单最多 6 张照片');
     blob=Buffer.from(x.jpeg||'','base64');
     check(blob.length>100&&blob.length<=2500000&&blob.readUInt16BE()===65496&&blob.readUInt16BE(blob.length-2)===65497,'请使用有效的 JPEG 照片');
     d.photos.push(randomUUID());
     if(x.slot)d.work[x.slot]=d.photos.at(-1);
    }else if(op==='removePhoto'){
     check(d.photos.includes(x.photo),'照片不存在');d.photos=d.photos.filter(p=>p!==x.photo);
    }else if(op==='finish'){
     check(d.b&&d.reading&&d.site?.lat!=null&&d.photos.length&&x.confirm===true,'请完成绑定、通信核对、坐标、照片和签认');
     const signer=extra.sign(x,d.p.tech);
     check(!d.signed&&d.reading.fault?.kind==='clear'&&[1,2,3].includes(d.reading.values.state),'故障、未知状态或重复签认');
     check(x.panel===true,'请对照面板核实本次读数');
     d.status='现场待核验';
     d.signed={tech:signer.by,login:signer.login,at:Date.now(),readingAt:d.reading.time,panel:d.mode==='site'};
    }else throw Error('不支持的操作');
    if(op==='bind'||op==='profile'||op==='site')delete d.work;
    if(op==='removePhoto'&&d.work)for(const slot of ['motor','cabinet'])if(d.work[slot]===x.photo)delete d.work[slot];
    if(!['mergeApply','customer','refreshSite','review','finish','submitWork'].includes(op)){
     delete d.review;
     if(d.work)delete d.work.done;delete d.signed;d.status='安装中'}
   }
   d.ver++;d.updated=Date.now();
   let access;
   const json=JSON.stringify(d);
   db.exec('BEGIN IMMEDIATE');
   try{
    db.prepare('INSERT INTO jobs VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET ver=excluded.ver,data=excluded.data,drive=excluded.drive,gateway=excluded.gateway,motor=excluded.motor').run(d.id,d.mode,d.ver,json,d.b?.drive||null,d.b?.gateway||null,d.p.serial.toUpperCase());
    if(removed)db.prepare('DELETE FROM photos WHERE job=? AND id=?').run(d.id,removed);
    if(blob)db.prepare('INSERT INTO photos VALUES(?,?,?)').run(d.id,d.photos.at(-1),blob);
    if(op==='removePhoto')db.prepare('DELETE FROM photos WHERE job=? AND id=?').run(d.id,x.photo);
    db.prepare('INSERT INTO audit VALUES(?,?,?,?,?)').run(d.id,d.ver,d.updated,op,json);
    if(op==='review'&&pair)access=extra.authorizePhone(d);
    db.exec('COMMIT');
    if(access)pair.access=access;
   }catch(e){db.exec('ROLLBACK');throw Error(e.message.includes('UNIQUE')?'电机出厂编号、变频器或模块已被其他设备占用':'本机写入失败，请检查磁盘')}
   if(['read','photo','submitWork','review','refreshSite','finish','removePhoto','site','profile','customer','bind'].includes(op))extra.capture.advance(d);
   return d;
  }finally{busy=false}
 }
 function photo(job,id){get(job);return Buffer.from(db.prepare('SELECT bytes FROM photos WHERE job=? AND id=?').get(job,id).bytes).toString('base64')}
 function samples(id){
  const d=get(id);
  return db.prepare("SELECT body FROM audit WHERE job=? AND op IN ('read','refreshSite') ORDER BY ver DESC").all(id)
   .map(r=>JSON.parse(r.body)).filter(j=>['module-live','usb-rs485'].includes(j.reading?.source)&&j.b.drive===d.b?.drive&&j.b.gateway===d.b?.gateway)
   .map(j=>({time:j.reading.time,values:j.reading.values}));
 }
 const history=id=>{
  get(id);
  return db.prepare('SELECT ver,at,op,body FROM audit WHERE job=? ORDER BY ver').all(id).map(({body,...log})=>{
   const j=JSON.parse(body);
   if(['quick','bind','profile','customer','mergeApply'].includes(log.op))Object.assign(log,{assignment:j.assignment,address:j.site?.address,binding:j.b,serial:j.p.serial,template:j.template?.xml?.version});
   if(log.op==='customer'||log.op==='mergeApply')Object.assign(log,j.correction);
   if(log.op==='review'||log.op==='finish'){log.by=j.review?.by||j.signed?.tech;log.login=j.review?.login||j.signed?.login}
   if(log.op==='read'||log.op==='refreshSite')Object.assign(log,{reading:j.reading,failure:j.failure,drive:j.b?.drive,gateway:j.b?.gateway});
   if(log.op==='submitWork')log.by=j.work?.installer;
   return log;
  });
 };
 function pack(id){
  const d=get(id);
  return {schema:4,hours:require('./energy.cjs').hourly(extra.history(id)),samples:samples(id),runs:extra.capture.list(id),evidence:extra.history(id),location:extra.location(d),job:d,upload:'未同步',photos:d.photos.map(p=>({id:p,jpeg:photo(id,p)})),history:history(id)};
 }
 function status(d){
  const r=d.reading;
  const active=!!d.review;
  const live=extra.capture.link(d);
  if(live)return {id:d.id,name:d.p.name,source:active&&live.values?'module-live':null,status:d.status,active,
   link:live.label,linkAlert:live.alert,time:active?live.time:null,values:active?live.values:null,fault:active&&live.values?.fault!=null?decode(book,book.find(k=>k.vendor==='C'),{address:'8000',raw:live.values.fault,seen:live.time}).title:null};
  const fresh=active&&read&&r&&r.source==='usb-rs485'&&Date.now()-r.time>=0&&Date.now()-r.time<30000;
  return {id:d.id,name:d.p.name,source:fresh?r.source:null,status:d.status,active,
   time:fresh?r.time:null,values:fresh?r.values:null,fault:fresh?r.fault.title:null};
 }
 function phoneState(code){
  const row=db.prepare(siteRows+" AND json_extract(data,'$.code')=?").get(code);
  check(row,'本机没有此设备');return status(JSON.parse(row.data));
 }
 function board(){
  return summary().map(({id})=>{const d=get(id);return {...status(d),energy:extra.energy(d),lease:extra.lease(id),customer:d.assignment?.customer,location:extra.location(d),cityCode:d.assignment?.cityCode,stage:d.review?5:d.work?.done?4:d.work?.readAt?3:d.assignment?2:1,farm:d.assignment?.farm,pond:d.site?.address,kw:d.p.kw,volts:d.p.volts,rated:ratings(d),model:d.p.model,vendor:d.p.maker,module:d.b?.gateway,tenant:d.assignment?.tenant,updated:d.updated}});
 }
 const extra=acceptance(db,get,d=>({...status(d),rated:ratings(d)}));
 const transfer=require('./transfer.cjs').transfer(db,pack,get,file);
 return {extra,transfer,library,ratings,samples,board,phoneState,history,templates,get,summary,act,photo,pack,close:()=>{extra.isf.close();db.close()}};
}
module.exports={create};
