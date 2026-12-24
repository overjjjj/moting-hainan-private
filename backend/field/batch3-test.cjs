'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const dir=path.resolve(process.argv[2],'backend/field');
const {create}=require(path.join(dir,'store.cjs'));
const {restore}=require(path.join(dir,'transfer.cjs'));
const {reading,hourly}=require(path.join(dir,'energy.cjs'));
const {polygon,polygonDistance}=require(path.join(dir,'geometry.cjs'));
const job={id:'A',tenant:'甲',assigned:true,customer:'客户',farm:'场',tech:'技术员',address:'塘',vendor:'C',version:'1.0',confirm:true,serial:'S',name:'隔离测试电机',drive:'D',gateway:'G',station:'1',format:'8N1',baud:'9600',port:'COM8'};
const password='temporary-12345',id='A',by='记录人',H=3600000;
const meter={id,by,side:'进线',range:'隔离单机',forward:true,meter:'电表1',raw:100,scale:0.01,unit:'kWh',time:H,confirm:true,ref:'原件'};
const point={lat:19,lon:110,limit:10,accuracy:3,crs:'WGS84'};
const vertices=[[18.998,109.998],[18.998,110.002],[19,110.002],[19,110.001],[19.002,110.001],[19.002,109.998]].map(([lat,lon])=>({lat,lon}));
function store(file=':memory:'){return create(file,require(path.join(dir,'book.json')),()=>{throw Error('禁止串口')})}
test('整点、倍率、缺口、换表、回退、复位及真实零值',async()=>{
 const s=store();
 try{
  await s.act('quick',job);
  const add=(i,raw,x)=>s.extra.admin('meter',{...meter,time:i*H,raw,...x});
  add(2,180);add(1,100);add(3,180);add(5,190);add(6,1);add(7,30,{reset:true});add(8,50,{meter:'更换'});
  assert.deepEqual(s.extra.admin('evidence',{id}).hours.map(r=>r.kwh),[.8,0,null,null,null,null]);
  assert.throws(()=>add(1,100));assert.throws(()=>reading({...meter,time:H+1}));
  assert.throws(()=>reading({...meter,confirm:false}));assert.deepEqual(hourly([]),[]);
 }finally{s.close()}
});
test('凹多边形、重复顶点、交叉及边界',()=>{
 const shape={...point,vertices};
 polygon(shape);
 assert.ok(polygonDistance(point,shape)<0);
 assert.ok(polygonDistance({lat:19.001,lon:110.0015},shape)>0);
 assert.ok(Math.abs(polygonDistance(vertices[2],shape))<1e-6);
 assert.throws(()=>polygon({...point,vertices:[...vertices,vertices[0]]}));
 assert.throws(()=>polygon({...point,vertices:[vertices[0],vertices[4],vertices[1],vertices[5]]}));
});
test('账号登录、授权隔离、越界和恢复通知、已读与退出',async t=>{
 const s=store();
 t.mock.timers.enable({apis:['Date'],now:1000000});
 try{
  await s.act('quick',job);
  const {admin,mobile}=s.extra;
  const grant={id,ids:[id],tenant:'甲',expires:10000000,login:'tenant01',password,geo:true};
  assert.deepEqual(admin('grant',grant),{login:grant.login});
  const login=()=>mobile('',{op:'login',login:grant.login,password}).key;
  assert.throws(()=>mobile('',{op:'login',login:grant.login,password:'no'}));
  const key=login(),child=mobile(key,{op:'share',id,person:'乙',expires:8000000}).key;
  for(const login of ['tech1','tech2'])s.extra.technicians('techAdd',{login,name:login,password});
  const proposal=admin('propose',{id,techLogin:'tech1',techPassword:password,...point,vertices,reason:'独立测试'}).uid;
  admin('approve',{id,techLogin:'tech2',techPassword:password,proposal});
  for(const lat of [19.004,19.005,19.006,19.0001,19.0002,19.0003]){
   t.mock.timers.tick(15000);
   admin('position',{...point,id,by,lat,time:Date.now(),seq:String(lat),method:'GNSS',valid:true,drive:'D',gateway:'G',ver:1,ref:'隔离'});
  }
  const notices=mobile(key)[0].notices;
  assert.equal(notices.length,2);assert.equal(notices[0].event,notices[1].event);
  assert.deepEqual(mobile(child)[0].notices,[]);
  assert.throws(()=>mobile(child,{op:'mark',id,uid:notices[0].uid}));
  mobile(key,{op:'mark',id,uid:notices[0].uid});assert.ok(mobile(key)[0].notices[0].read);
  mobile(key,{op:'logout'});assert.throws(()=>mobile(key));
  const next=login();assert.ok(mobile(next)[0].notices[0].read);
  admin('revoke',{id,grant:admin('evidence',{id}).grants[0].id});
  assert.throws(()=>mobile(next));assert.throws(()=>login());
 }finally{s.close()}
});
test('整库备份、照片、篡改、非覆盖恢复、旧授权失效',async()=>{
 const s=store(),file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'hn-restore-')),'restore.sqlite');
 try{
  const d=await s.act('quick',job);
  const jpeg=Buffer.concat([Buffer.from([255,216]),Buffer.alloc(120),Buffer.from([255,217])]).toString('base64');
  await s.act('photo',{id,ver:d.ver,jpeg});
  s.extra.admin('meter',meter);
  const {key}=s.extra.admin('grant',{id,tenant:'甲',expires:Date.now()+60000});
  const {blob}=s.transfer('backup',{password});
  assert.throws(()=>restore(file,blob,'bad'));
  assert.throws(()=>restore(file,(blob[0]==='A'?'B':'A')+blob.slice(1),password));
  assert.equal(fs.existsSync(file),false);
  assert.equal(restore(file,blob,password).photos,1);
  assert.throws(()=>restore(file,blob,password));
  const r=store(file);
  try{
   assert.equal(r.pack(id).photos[0].jpeg,jpeg);
   assert.equal(r.extra.history(id)[0].raw,100);
   assert.throws(()=>r.extra.mobile(key));
  }finally{r.close()}
 }finally{s.close()}
});
test('离线副本、重发、错误回执、旧版本冲突及待同步',async()=>{
 const s=store(),peer=store();
 try{
  await s.act('quick',job);
  const send=()=>s.transfer('sendPack',{id,password});
  const receive=p=>peer.transfer('receive',{...p,password});
  const first=send(),a=receive(first);
  assert.deepEqual(receive(first),a);
  assert.equal(s.transfer('syncState',{id}).current,false);
  assert.throws(()=>s.transfer('ack',{...a,receipt:'bad'}));
  assert.ok(s.transfer('ack',a).current);
  s.extra.admin('meter',meter);
  assert.equal(s.transfer('syncState',{id}).current,false);
  const b=receive(send());assert.ok(s.transfer('ack',b).current);
  assert.throws(()=>receive(first),/冲突/);
  assert.equal(peer.transfer('replica',{id,password}).evidence[0].raw,100);
  assert.equal(peer.summary().length,0);
 }finally{s.close();peer.close()}
});
test('自动电表上行须核定，拒绝错表、重复与错倍率',async t=>{
 t.mock.timers.enable({apis:['Date'],now:H});
 const s=store();
 try{
  await s.act('quick',job);
  const {uid,key}=s.extra.admin('beginRun',{id,by,ver:1,gateway:'G',stage:'G',duration:7200,period:60,conditions:'隔离'});
  const feed=x=>s.extra.capture.feed(key,{...meter,type:'meter',time:2*H,raw:220,source:'module-live',uid,gateway:'G',drive:'D',retained:false,reset:false,...x});
  assert.throws(()=>feed());s.extra.admin('meter',meter);
  t.mock.timers.tick(H);
  assert.throws(()=>feed({scale:1}));assert.throws(()=>feed({meter:'其他表'}));
  feed();assert.throws(()=>feed());
  assert.equal(s.pack(id).hours[0].kwh,1.2);
 }finally{s.close()}
});
