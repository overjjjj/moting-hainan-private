'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const dir=path.resolve(process.argv[2],'backend/field');
const {create}=require(path.join(dir,'store.cjs'));
const {parseRadio}=require(path.join(dir,'capture.cjs'));
const job=(id,tenant='甲')=>({id,tenant,assigned:true,customer:'客户',farm:'场',tech:'技术员',address:'塘',vendor:'C',version:'1.0',confirm:true,serial:'S'+id,name:'电机'+id,drive:'D'+id,gateway:'G'+id,station:'1',format:'8N1',baud:'9600',port:'COM8'});
const noSerial=()=>{throw Error('禁止使用串口')};
test('模块原文、基站、99、非法值',()=>{
 assert.deepEqual(parseRadio('+CSQ:25,0;GPS=e78a,588b833;GPSINFO=19.2381,110.451'),{csq:25,cell:'E78A,588B833',lat:19.2381,lon:110.451});
 assert.equal(parseRadio('CSQ=99').csq,99);
 for(const s of ['GPSINFO=0,0','CSQ=32','CSQ=1\x00','GPSINFO=110,19','GPS=G,foo','OK'])assert.throws(()=>parseRadio(s));
});
test('按台绑定、被动采集、去重、缺字段、封存、恢复与重开',async t=>{
 t.mock.timers.enable({apis:['Date'],now:1000000});
 const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'batch2-')),'field.sqlite');
 let s=create(file,[],noSerial);
 try{
  await s.act('quick',job('A'));
  const x={id:'A',gateway:'GA',ver:1,stage:'F',duration:120,period:60,by:'测试',conditions:'隔离'};
  const {key,uid}=s.extra.admin('beginRun',x);
  const feed=(type,raw,extra={})=>s.extra.capture.feed(key,{type,raw,source:'module-live',gateway:'GA',drive:'DA',uid,...extra});
  assert.throws(()=>s.extra.admin('beginRun',x));
  assert.throws(()=>feed('radio','CSQ=1',{gateway:'GB'}));
  assert.throws(()=>feed('radio','CSQ=1',{source:'assistant'}));
  assert.throws(()=>feed('restore'));
  const fresh=seq=>({seq,time:Date.now(),retained:false,backfill:false});
  feed('radio','CSQ=25;GPS=e78a,588b833;GPSINFO=19.2381,110.451',fresh('r1'));
  t.mock.timers.tick(10000);
  feed('radio','CSQ=99;GPSINFO=19.2381,110.451',fresh('r2'));feed('timeout',undefined,fresh('r3'));
  const hex='01030413bd00006e93',meta={seq:'a',time:Date.now(),backfill:false,retained:false};
  assert.throws(()=>feed('push',hex,{...meta,retained:true}));
  assert.throws(()=>feed('push',hex.slice(0,-2)+'00',meta));
  feed('query',hex,meta);feed('push',hex,{retained:false});feed('push',hex,meta);feed('push',hex,meta);
  t.mock.timers.tick(110000);
  feed('disconnect');t.mock.timers.tick(5000);feed('restore');t.mock.timers.tick(7000);
  feed('push',hex,{...meta,seq:'b',time:Date.now()});
  s.extra.admin('endRun',{...x,uid});assert.throws(()=>feed('timeout'));
  s.close();s=create(file,[],noSerial);
  const pack=s.pack('A'),r=pack.runs[0];
  await assert.rejects(s.act('customer',{...job('A','乙'),ver:1,by:'经办',reason:'资料更正'}));
  await s.act('customer',{...job('A'),ver:1,by:'经办',reason:'资料更正',address:'核对后塘口'});
  assert.equal(s.history('A').at(-1).address,'核对后塘口');
  assert.equal(pack.location.state,'定位未知');assert.equal(r.unchangedSince,1000000);
  assert.equal(r.lastCell.cell,'E78A,588B833');
  assert.deepEqual(r.summary,{min:25,median:25,unknown:1,timeout:1,expected:2,received:1,missed:1,extra:0,duplicates:1,overrun:false,rate:.5,gapSeconds:110,reconnectSeconds:7,result:'待复验'});
  assert.ok(!JSON.stringify(pack).includes(key));
 }finally{s.close()}
});
test('多设备原子授权、租期、禁止越权分享与按台撤销',async t=>{
 t.mock.timers.enable({apis:['Date'],now:1000000});
 const s=create(':memory:',[],noSerial);
 try{
  for(const id of ['A','B','C'])await s.act('quick',job(id,id==='C'?'乙':'甲'));
  const {admin,mobile}=s.extra;
  const x={id:'A',tenant:'甲',expires:1040000,ids:['A','B']};
  assert.throws(()=>admin('grant',{...x,ids:['A','C']}));
  assert.equal(admin('evidence',x).grants.length,0);
  admin('lease',{id:'B',tenant:'甲',start:990000,end:1040000,by:'李',owner:'王',ref:'L1'});
  assert.throws(()=>admin('grant',{...x,expires:1050000}));
  const {key}=admin('grant',{...x,geo:true});
  assert.ok(mobile(key)[0].geo);
  assert.deepEqual(mobile(key).map(g=>g.id).sort(),['A','B']);
  const share={op:'share',id:'A',person:'赵',expires:1030000};
  assert.throws(()=>mobile(key,{...share,id:'C'}));
  const child=mobile(key,share);
  assert.equal(mobile(child.key).length,1);assert.equal(mobile(child.key)[0].geo,undefined);
  assert.throws(()=>mobile(child.key,share));
  assert.throws(()=>mobile(key,{op:'revoke',id:'B',grant:child.uid}));
  mobile(key,{op:'revoke',id:'A',grant:child.uid});assert.throws(()=>mobile(child.key));
  const c=mobile(key,share);
  admin('revoke',{id:'A',grant:admin('evidence',x).grants[0].id});
  assert.throws(()=>mobile(c.key));assert.deepEqual(mobile(key).map(g=>g.id),['B']);
  const limited=mobile(key,{...share,id:'B',expires:1010000});
  const lease={id:'B',tenant:'甲',start:990000,end:1020000,by:'李',owner:'王',ref:'L2'};
  assert.throws(()=>admin('lease',{...lease,ids:['B','C']}));
  assert.ok(mobile(limited.key).length);
  admin('lease',{...lease,ids:['B','A']});
  assert.throws(()=>mobile(limited.key));assert.throws(()=>mobile(key));
  const renewed=admin('grant',{...x,expires:1020000});
  t.mock.timers.tick(20000);assert.throws(()=>mobile(renewed.key));
  t.mock.timers.tick(40000);assert.throws(()=>mobile(key));
 }finally{s.close()}
});
test('故障知识库预览、冲突与版本重开',()=>{
 const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'dict-')),'field.sqlite');
 const book=require(path.join(dir,'book.json'));
 let s=create(file,book,noSerial);
 try{
  const profile=book.find(e=>e.vendor==='C');
  const values={vendor:'C',model:profile.model,address:'8000',code:'FFFE',review:'待核实',title:'隔离测试',source:'隔离文件'};
  const items=[{line:6,values}],x={by:'测试',action:'import',items};
  const [p]=s.library('bookPreview',x);
  assert.equal(p.kind,'新增');items[0].expected=p.expected;
  assert.equal(s.library('bookSave',x).count,1);
  assert.throws(()=>s.library('bookSave',x));
  assert.equal(s.library('bookPreview',{...x,items:[{values},{values}]})[1].kind,'错误');
  s.close();s=create(file,book,noSerial);
  assert.equal(s.library('bookList').book.length,94);
  assert.equal(s.library('bookLog')[0].by,'测试');
 }finally{s.close()}
});

