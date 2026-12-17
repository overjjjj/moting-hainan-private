'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const root=path.resolve(process.argv[2]),dir=path.join(root,'backend/field');
const {create}=require(path.join(dir,'store.cjs'));
const {restore}=require(path.join(dir,'transfer.cjs'));
const {issue}=require(path.join(dir,'evidence.cjs'));
const {parse}=require(path.join(dir,'serial.cjs'));
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'海南 测试-'));
const id='T5',password=require('node:crypto').randomBytes(16).toString('hex');
const job={id,tenant:'甲',assigned:true,customer:'客户',farm:'场',tech:'陈工',address:'塘',vendor:'C',version:'1.0',confirm:true,serial:'S',name:'隔离测试电机',drive:'D',gateway:'G',station:'1',format:'8N1',baud:'9600',port:'COM8'};
test('同单安装、过期、复读、三轮进出、四工况、关库恢复及旧授权失效',async t=>{
 t.mock.timers.enable({apis:['Date'],now:1800000000000});
 const tick=ms=>t.mock.timers.tick(ms),folder=tmp();
 const open=name=>create(path.join(folder,name),require(path.join(dir,'book.json')),()=>parse('01-03-0E-00-00-13-EB-00-00-00-00-00-00-00-00-00-00-58-09\n01-03-02-00-03-F8-45\n01-03-02-00-00-B8-44',1));
 let s=open('原库.sqlite');
 try{
  await s.act('quick',job);
  const {admin,mobile,technicians,capture}=s.extra;
  const sign={techLogin:'t1',techPassword:password};
  for(const [login,name] of [['t1','陈工'],['t2','李工']])technicians('techAdd',{login,name,password});
  const act=(op,x)=>s.act(op,{id,ver:s.get(id).ver,...x});
  const point={lat:19,lon:110,crs:'WGS84',accuracy:3};
  const d=await act('read',{worker:true,exclusive:true,installer:'工人',location:{...point,time:Date.now()}});
  const photo=slot=>act('photo',{slot,jpeg:Buffer.concat([Buffer.from([255,216]),Buffer.alloc(120,slot==='motor'?1:2),Buffer.from([255,217])]).toString('base64')});
  await photo('motor');await assert.rejects(act('submitWork'));
  await photo('cabinet');
  const ver=s.get(id).ver;
  await act('submitWork');await assert.rejects(s.act('submitWork',{id,ver}));
  assert.equal(s.phoneState(d.code).values,null);
  assert.ok(s.board()[0].rated.every(([,v])=>v==='待核'));
  await act('review',{...sign,panel:true,confirm:true});
  const approved=s.get(id),rated=s.ratings(approved);
  assert.equal(rated.length,5);
  assert.ok(rated.every(([,v])=>v!=='待核'));
  assert.ok(s.ratings({...approved,template:null}).every(([,v])=>v==='待核'));
  const mismatch=s.ratings({...approved,p:{...approved.p,kw:approved.p.kw+1,volts:null}});
  assert.deepEqual(mismatch.slice(0,2).map(x=>x[1]),['待核','待核']);
  assert.deepEqual(mismatch.slice(2),rated.slice(2));
  const expires=Date.now()+86400000;
  const owner=admin('grant',{id,tenant:job.tenant,expires,geo:true});
  const child=mobile(owner.key,{op:'share',id,person:'乙',expires});
  function compare(fresh){
   const r=s.get(id).reading;
   assert.deepEqual(s.board()[0].rated,rated);
   assert.deepEqual(mobile(owner.key)[0].rated,rated);
   assert.ok(!('rated' in s.phoneState(d.code)));
   for(const v of [s.board()[0],mobile(owner.key)[0],mobile(child.key)[0],s.phoneState(d.code)]){
    assert.equal(v.id,id);assert.equal(v.time,fresh?r.time:null);assert.deepEqual(v.values,fresh?r.values:null);
   }
  }
  tick(29999);compare(true);tick(1);compare(false);
  await act('refreshSite',{exclusive:true});compare(true);
  assert.equal(s.get(id).reading.time,d.reading.time+30000);
  const proposal=admin('propose',{...point,id,limit:10,radius:100,reason:'隔离',...sign}).uid;
  admin('approve',{id,proposal,...sign,techLogin:'t2'});
  const push=lat=>{tick(15000);admin('position',{id,...point,lat,by:'隔离',seq:String(Date.now()),time:Date.now(),method:'GNSS',valid:true,ref:'隔离',drive:'D',gateway:'G',ver:s.get(id).ver})};
  for(let n=1;n<=3;n++){
   [19,19.0009,19.003,19.004,19.005,19.006].forEach(push);
   const events=s.board()[0].location.events;
   assert.equal(events.length,n);
   admin('handle',{id,event:events.at(-1).id,note:'隔离',...sign});
   tick(61000);assert.equal(mobile(owner.key)[0].geo.state,'定位未知');
   [19.0001,19.0002,19.0003].forEach(push);
   const view=mobile(owner.key)[0];
   assert.equal(view.geo.events.at(-1).recovered,Date.now());
   assert.equal(view.notices.length,2*n);
   assert.equal(mobile(child.key)[0].notices.length,0);
  }
  let old;
  for(const stage of 'GUFE'){
   const x={id,stage,period:60,duration:120,by:'隔离',conditions:'仅测试',gateway:'G',ver:s.get(id).ver};
   const {key,uid}=admin('beginRun',x);old={key,uid};
   assert.throws(()=>s.transfer('backup',{password}));
   assert.throws(()=>s.transfer('sendPack',{id,password}),/封存/);
   assert.throws(()=>issue(s,{id,by:'导出人'}),/封存/);
   const feed=(type,extra={})=>capture.feed(key,{uid,drive:'D',gateway:'G',source:'module-live',type,time:Date.now(),seq:String(Date.now()),retained:false,backfill:false,raw:'01030413bd00006e93',...extra});
   const signal={raw:'CSQ=25;GPSINFO=19.1,110.2'};
   for(const bad of [{retained:true},{backfill:true}])assert.throws(()=>feed('radio',{...signal,...bad}));
   feed('radio',{raw:'CSQ=1;GPSINFO=19.9,110.9',seq:undefined});
   feed('radio',{raw:'CSQ=2',time:Date.now()-1});
   feed('timeout',{retained:undefined});
   assert.equal(capture.list(id)[0].fix,undefined);
   feed('radio',signal);assert.throws(()=>feed('radio',signal));
   feed('push');tick(60000);feed('push');tick(60000);
   feed('disconnect');tick(2000);feed('restore');tick(3000);feed('push');
   admin('endRun',{...x,uid});
   const r=capture.list(id)[0];
   assert.equal(r.unverified,3);assert.equal(r.summary.min,25);assert.equal(r.summary.timeout,0);
   assert.equal(r.summary.reconnectSeconds,3);assert.equal(r.summary.received,2);
   assert.equal(r.summary.result,'待复验');
  }
  assert.throws(()=>issue(s,{id}),/导出人/);
  assert.throws(()=>issue(s,{id,ver:1,by:'导出人'}),/版本/);
  const original=issue(s,{id,by:'导出人'}),brief=issue(s,{id,by:'导出人'},true);
  assert.deepEqual(original.index,brief.index);
  assert.equal(brief.index.A16.length,4);assert.equal(brief.index.A11.恢复数,3);
  assert.equal(original.history.filter(e=>e.reading?.frames.length===3).length,2);
  assert.equal(original.photos.length,2);
  assert.doesNotMatch(JSON.stringify(brief),/T5|陈工|导出人|工人|19\.1|WGS84|GPSINFO|CSQ=|jpeg/);
  assert.ok(!JSON.stringify(original).includes(d.code));
  assert.ok(!JSON.stringify(original).includes(password));
  const file=path.join(folder,'内部原件.json');
  const verify=()=>require('node:child_process').spawnSync(path.join(root,'node.exe'),[path.join(dir,'evidence.cjs'),file],{windowsHide:true,encoding:'utf8',timeout:15000});
  fs.writeFileSync(file,JSON.stringify(original,null,2));
  const checked=verify();assert.equal(checked.status,0,checked.stderr);assert.ok(checked.stdout.includes(original.sha256));
  fs.writeFileSync(file,JSON.stringify({...original,photos:[]}));
  assert.equal(verify().status,1);
  const before=s.pack(id);
  assert.equal(before.photos.length,2);assert.equal(before.job.review.login,'t1');
  assert.equal(before.location.events.length,3);assert.equal(before.runs.length,4);
  const {blob}=s.transfer('backup',{password});
  s.close();s=null;
  restore(path.join(folder,'新库.sqlite'),blob,password);
  s=open('新库.sqlite');
  const after=s.pack(id);
  for(const k of ['job','photos','history','location','runs','samples'])assert.deepEqual(after[k],before[k]);
  for(const item of [brief,original])assert.ok(after.evidence.some(e=>e.uid===item.meta.uid&&e.sha256===item.sha256));
  for(const token of [owner.key,child.key])assert.throws(()=>s.extra.mobile(token));
  assert.throws(()=>s.extra.sign(sign));
  assert.throws(()=>s.extra.capture.feed(old.key,{uid:old.uid}));
  const renewed=s.extra.admin('grant',{id,tenant:job.tenant,expires});
  assert.equal(s.extra.mobile(renewed.key)[0].geo,undefined);
 }finally{s?.close();fs.rmSync(folder,{recursive:true,force:true})}
});
test('独立中文空格路径自检、缺件和内容变更拦截',()=>{
 const folder=tmp();
 try{
  const manifest=require(path.join(root,'manifest.json'));
  for(const file of [...Object.keys(manifest.files),'manifest.json']){
   assert.doesNotMatch(file,/sqlite|fixture|安装数据|[/-]test\.cjs/i);
   const dest=path.join(folder,file);fs.mkdirSync(path.dirname(dest),{recursive:true});
   fs.copyFileSync(path.join(root,file),dest);
  }
  const check=()=>require('node:child_process').spawnSync(path.join(folder,'node.exe'),['--no-global-search-paths','selfcheck.cjs'],{cwd:folder,env:{...process.env,NODE_PATH:'',NODE_OPTIONS:''},windowsHide:true,encoding:'utf8',timeout:20000});
  const first=check();assert.ifError(first.error);assert.equal(first.status,0,first.stderr);
  const file=path.join(folder,'backend/field/board.js');
  fs.appendFileSync(file,' ');assert.equal(check().status,1);
  fs.unlinkSync(file);assert.equal(check().status,1);
 }finally{fs.rmSync(folder,{recursive:true,force:true})}
});
