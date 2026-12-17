'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const dir=path.resolve(process.argv[2],'backend/field');
const {create}=require(path.join(dir,'store.cjs'));
const merge=require(path.join(dir,'merge.cjs'));
const {restore}=require(path.join(dir,'transfer.cjs'));
const id='T4',password='{{SECRET_bcprl6lo}}',sign={techLogin:'tech01',techPassword:password};
const job={id,tenant:'甲',assigned:true,customer:'客户',farm:'场',tech:'陈工',address:'塘',vendor:'C',version:'1.0',confirm:true,serial:'S',name:'隔离测试电机',drive:'D',gateway:'G',station:'1',format:'8N1',baud:'9600',port:'COM8'};
const store=(file=':memory:')=>create(file,require(path.join(dir,'book.json')),()=>{throw Error('禁止访问设备')});
const setup=s=>{for(const [login,name] of [['tech01','陈工'],['tech02','李工']])s.extra.technicians('techAdd',{login,name,password})};
const position={id,lat:19,lon:110,accuracy:3,limit:10,crs:'WGS84',radius:100,reason:'测试'};
test('实名字段不可代签，租户、错误密码、自审、停用、口令泄露检查',async()=>{
 const s=store();
 try{
  await s.act('quick',job);setup(s);
  const {admin,sign:verify,technicians}=s.extra;
  admin('grant',{id,tenant:'甲',ids:[id],login:'tenant',password,expires:Date.now()+50000});
  assert.throws(()=>verify({...sign,techLogin:'tenant'}));
  assert.throws(()=>verify(sign,'李工'));
  assert.throws(()=>admin('propose',{...position,by:'陈工'}));
  assert.throws(()=>admin('propose',{...position,...sign,techPassword:'wrong'}));
  const p=admin('propose',{...position,...sign,by:'冒名'});
  assert.equal(p.by,'陈工');
  assert.throws(()=>admin('approve',{id,proposal:p.uid,by:'李工',...sign}));
  const other={...sign,techLogin:'tech02'};
  assert.equal(admin('approve',{id,proposal:p.uid,...other}).by,'李工');
  technicians('techDisable',{login:'tech02'});
  assert.throws(()=>verify(other));assert.throws(()=>verify({techLogin:'tech01'}));
  assert.ok(!JSON.stringify(s.pack(id)).includes(password));
 }finally{s.close()}
});
test('两个同源库双向冲突、并行更正、回传收敛、旧包、跨库与预览竞态',async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'duplex-')),file=path.join(tmp,'B.sqlite');
 const a=store(),wrong=store();let b;
 const edit=(s,x)=>s.act('customer',{...job,ver:s.get(id).ver,by:'测试',reason:'核对',...merge.values(s.get(id)),...x});
 const send=s=>merge.exportFields(s.get(id),password).blob;
 const preview=(s,blob)=>({id,password,blob,...merge.preview(s.get(id),{blob,password}),...sign,reason:'隔离核对'});
 try{
  await a.act('quick',job);await wrong.act('quick',job);setup(a);
  restore(file,a.transfer('backup',{password}).blob,password);
  b=store(file);assert.throws(()=>b.extra.sign(sign));setup(b);
  const initial=send(a);
  await edit(a,{farm:'甲场',address:'塘A'});await edit(b,{cityCode:'460100',address:'塘B'});
  const fromA=send(a),x=preview(b,fromA);
  assert.throws(()=>preview(wrong,fromA));assert.throws(()=>merge.preview(b.get(id),{blob:fromA,password:'bad'}));
  assert.deepEqual(x.rows.map(r=>r.kind),['same','remote','conflict','local']);
  await assert.rejects(b.act('mergeApply',x));assert.equal(b.get(id).assignment.farm,'场');
  await assert.rejects(b.act('mergeApply',{...x,techPassword:'bad',choices:{address:'remote'}}));
  await edit(b,{customer:'乙方'});await assert.rejects(b.act('mergeApply',{...x,choices:{address:'local'}}));
  const next=preview(b,fromA);
  await b.act('mergeApply',{...next,choices:{address:'local'}});
  const merged=send(b);
  await a.act('mergeApply',preview(a,merged));
  assert.deepEqual(merge.snapshot(a.get(id)),merge.snapshot(b.get(id)));
  assert.equal(a.get(id).site.address,'塘B');assert.equal(a.get(id).assignment.farm,'甲场');
  assert.equal(a.get(id).assignment.customer,'乙方');assert.equal(a.get(id).assignment.cityCode,'460100');
  for(const blob of [initial,fromA,merged])await assert.rejects(a.act('mergeApply',preview(a,blob)));
  assert.equal(a.history(id).at(-1).login,'tech01');
  assert.equal(a.get(id).review,undefined);assert.equal(a.get(id).b.drive,'D');
 }finally{a.close();b?.close();wrong.close()}
});
test('定位失效不自动恢复，三端事件号、确认、恢复与撤权一致',async t=>{
 const s=store();t.mock.timers.enable({apis:['Date'],now:100000});
 try{
  await s.act('quick',job);setup(s);
  const {admin,mobile}=s.extra;
  const auth=admin('grant',{id,tenant:'甲',geo:true,expires:999999});
  const proposal=admin('propose',{...position,...sign}).uid;
  admin('approve',{id,proposal,...sign,techLogin:'tech02'});
  const push=lat=>{t.mock.timers.tick(15000);admin('position',{...position,lat,by:'记录',seq:String(Date.now()),time:Date.now(),method:'GNSS',valid:true,ref:'测试',drive:'D',gateway:'G',ver:1})};
  const views=()=>[admin('evidence',{id}),s.board()[0].location,mobile(auth.key)[0].geo];
  [19.003,19.004,19.005].forEach(push);
  const event=views()[0].events[0].id;
  assert.throws(()=>admin('handle',{id,event,note:'处理',by:'陈工'}));
  admin('handle',{id,event,note:'核对中',...sign});
  t.mock.timers.tick(61000);
  for(const v of views()){
   assert.equal(v.state,'定位未知');assert.equal(v.events[0].id,event);
   assert.ok(v.events[0].ackAt);assert.ok(!v.events[0].recovered);
  }
  [19.0001,19.0002,19.0003].forEach(push);
  for(const v of views()){assert.equal(v.events.length,1);assert.equal(v.events[0].recovered,Date.now())}
  const guest=s.phoneState(s.get(id).code);assert.ok(!guest.geo&&!guest.location);
  admin('revoke',{id,grant:auth.uid});assert.throws(()=>mobile(auth.key));
 }finally{s.close()}
});
