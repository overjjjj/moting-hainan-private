'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {acceptance,radio,fence,phonePoint}=require('./acceptance.cjs');
test('按设备授权、期限、跨租户与撤销',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE audit(job,op,ver,body)');
 const a=acceptance(db,id=>({id,b:{},assignment:{tenant:id},site:{address:id}}),d=>({id:d.id}));
 const x={id:'A',tenant:'A',expires:Date.now()+60000};
 assert.throws(()=>a.admin('grant',{...x,tenant:'B'}));
 const first=a.admin('grant',x),parent=a.admin('evidence',x).grants[0].id;
 const child={...x,parent,person:'工人'};
 assert.throws(()=>a.admin('grant',{...child,expires:x.expires+1}));
 assert.throws(()=>a.admin('grant',{...child,id:'B',tenant:'B'}));
 const second=a.admin('grant',child);
 assert.equal(a.access(second.key).id,'A');
 a.admin('revoke',{id:'A',grant:parent});
 for(const g of [first,second])assert.throws(()=>a.access(g.key));
 db.close();
});
test('位置质量、审批与原值留存',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE audit(job,op,ver,body)');
 const a=acceptance(db,()=>({id:'A',assignment:{},ver:1,b:{drive:'D',gateway:'G'}}));
 const p={id:'A',by:'甲',lat:19,lon:110,accuracy:3,crs:'WGS84',reason:'现场记录',radius:100,limit:15,time:Date.now()};
 assert.equal(phonePoint(null),null);assert.equal(phonePoint(p).source,'手机定位');
 const techPassword='isolated-tech-01';
 for(const [login,name] of [['aa','甲'],['bb','乙']])a.technicians('techAdd',{login,name,password:techPassword});
 const proposal=a.admin('propose',{...p,techLogin:'aa',techPassword}).uid;
 assert.throws(()=>a.admin('approve',{...p,proposal}));
 a.admin('approve',{...p,proposal,techLogin:'bb',techPassword});
 const report={...p,gateway:'G',drive:'D',ver:1,seq:'1',time:Date.now(),ref:'日志',method:'GPSINFO',valid:true,accuracy:null};
 assert.throws(()=>a.admin('position',{...report,gateway:'X'}));
 a.admin('position',report);
 const h=a.admin('evidence',p);
 assert.equal(h.state,'定位未知');assert.equal(h.latest.method,'GPSINFO');assert.equal(h.history.length,3);
 db.close();
});
test('边缘清计数、外点去重、过期保留、恢复与重开',()=>{
 const h=[{kind:'approve',uid:'V',at:0,lat:19,lon:110,radius:100,limit:20,crs:'WGS84'}];
 const push=(t,m,seq=String(t),extra={})=>{
  h.push({kind:'position',uid:seq,seq,time:t*1000,at:t*1000,lat:19+m/111195,lon:110,accuracy:5,method:'GNSS',valid:true,crs:'WGS84',...extra});
  return fence(h,t*1000);
 };
 push(1,140);push(16,141);assert.equal(push(31,100).state,'边界待定');
 push(46,145);push(61,146);assert.equal(push(76,146).events.length,0);
 assert.equal(push(77,148,'61').events.length,0);
 push(91,150);push(106,151);assert.equal(push(121,152).events.length,1);
 push(136,153);push(140,5,'旧',{time:1000});
 assert.equal(fence(h,197000).state,'定位未知');
 assert.equal(fence(h,197000).events[0].recovered,undefined);
 push(200,1);push(215,2);assert.equal(push(230,3).events[0].recovered,230000);
 push(245,140);push(260,141);assert.equal(push(275,142).events.length,2);
});
test('A16 绑定、导出与重开数据库',()=>{
 const {create}=require('./store.cjs');
 const path=require('node:path'),fs=require('node:fs');
 const file=path.join(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'a16-')),'test.sqlite');
 let s=create(file,[],()=>{throw Error('禁止读设备')});
 const id='T1';
 return s.act('quick',{id,assigned:true,customer:'甲',tenant:'乙',farm:'场',tech:'丙',address:'塘',vendor:'A',confirm:true,serial:'S',name:'测试',drive:'D',gateway:'G'}).then(()=>{
  const x={id,drive:'D',gateway:'G',ver:1,by:'甲',ref:'日志',record:{drive:'D',gateway:'G',stage:'F',begin:1000,end:61000,period:60,signals:[{at:1000,csq:99}],reports:[]}};
  assert.throws(()=>s.extra.admin('radio',{...x,ver:2}));
  s.extra.admin('radio',x);s.close();
  s=create(file,[],()=>{throw Error('禁止读设备')});
  const [r]=s.pack(id).evidence;
  assert.deepEqual(r.record,x.record);assert.equal(r.summary.gapSeconds,60);assert.equal(r.summary.result,'待复验');
 }).finally(()=>s.close());
});
test('四种工况分开计算、首尾空窗、去重及恢复',()=>{
 const push=(at,seq,extra={})=>({at,time:at,seq,type:'push',gateway:'G',valid:true,backfill:false,...extra});
 const x={gateway:'G',begin:10000,end:190000,period:60,restore:200000,signals:[10,20,99,'timeout'].map((csq,i)=>({at:10000+i*30000,csq})),
 reports:[push(30000,'1'),push(40000,'1'),push(50000,'2',{type:'query'}),push(60000,'3',{gateway:'X'}),push(70000,'4',{backfill:true}),push(100000,'5'),push(201000,'6',{time:180000}),push(215000,'7')]};
 for(const stage of ['G','U','F','E'])assert.deepEqual(radio({...x,stage}),{min:10,median:15,unknown:1,timeout:1,expected:3,received:2,missed:1,extra:0,duplicates:1,overrun:false,rate:2/3,gapSeconds:90,reconnectSeconds:1,result:'待复验'});
 assert.throws(()=>radio({...x,stage:'X'}));
 assert.equal(radio({...x,stage:'G',signals:[],reports:[]}).median,null);
});
test('同次采样 30 秒边界与普通扫码脱敏',async t=>{
 const {create}=require('./store.cjs'),{parse}=require('./serial.cjs');
 const book=require(require('node:path').resolve(process.argv[2],'backend/field/book.json'));
 t.mock.timers.enable({apis:['Date'],now:1000000});
 const store=create(':memory:',book,async()=>parse('01-03-0E-00-00-13-EB-00-00-00-00-00-00-00-00-00-00-58-09\n01-03-02-00-03-F8-45\n01-03-02-00-00-B8-44',1));
 try{
  const id='T2';
  let d=await store.act('quick',{id,assigned:true,customer:'甲',tenant:'乙',farm:'场',tech:'丙',address:'塘',vendor:'C',version:'1.0',confirm:true,serial:'S',name:'测试',drive:'D',gateway:'G',station:'1',format:'8N1',baud:'9600',port:'COM8'});
  const act=async(op,x)=>{d=await store.act(op,{id,ver:d.ver,...x})};
  await act('read',{worker:true,exclusive:true,installer:'丁'});
  assert.equal(store.phoneState(d.code).values,null);
  const jpeg=Buffer.concat([Buffer.from([255,216]),Buffer.alloc(128),Buffer.from([255,217])]).toString('base64');
  await act('photo',{slot:'motor',jpeg});
  await assert.rejects(act('submitWork',{}));
  await act('photo',{slot:'cabinet',jpeg});
  await act('submitWork',{});
  const techPassword='isolated-tech-02';
  store.extra.technicians('techAdd',{login:'cc',name:'丙',password:techPassword});
  await assert.rejects(act('review',{tech:'丙',panel:true,confirm:true}));
  await act('review',{techLogin:'cc',techPassword,panel:true,confirm:true});
  assert.throws(()=>store.phoneState('未知'));
  t.mock.timers.tick(29999);
  const v=store.phoneState(d.code);
  assert.equal(v.time,store.board()[0].time);assert.equal(v.values.bus,509.9);
  for(const k of ['assignment','work','location','photos','site'])assert.ok(!(k in v));
  t.mock.timers.tick(1);
  assert.equal(store.phoneState(d.code).values,null);assert.equal(store.board()[0].values,null);
 }finally{store.close()}
});

