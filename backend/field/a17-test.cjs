'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const dir=path.resolve(process.argv[2],'backend/field');
const {create}=require(path.join(dir,'store.cjs'));
const {reading,summary}=require(path.join(dir,'energy.cjs'));
const H=3600000,D=24*H,B=Date.parse('2024-01-01T00:00:00+08:00');
const point=(time,wh,x)=>({kind:'meter',forward:true,meter:'A',binding:'b',side:'进线',range:'单机',wh,time,ref:'隔离',unit:'Wh',scale:1,...x});
const line=(n,t=B)=>Array.from({length:n+1},(_,i)=>point(t+i*H,i*4000));
test('A17.1 无表、倍率与相邻整点',()=>{
 assert.equal(summary([]).today.status,'未核表');
 const read=(time,raw)=>reading({time,raw,scale:.001,unit:'kWh',confirm:true}).wh;
 const a=summary([point(B,read(B,1200400)),point(B+H,read(B+H,1205650))],{now:B+H});
 assert.throws(()=>reading({time:B,raw:1,scale:.0000001,unit:'Wh',confirm:true}));
 assert.equal(a.today.total,5.25);assert.equal(a.today.wh,5250);
 assert.equal(summary(line(1),{now:B+1}).today.status,'待结算');
});
test('A17.2 真实零值、停机、首尾与整日缺失',()=>{
 const s=rows=>summary(rows,{now:B+D,period:'day',date:'2024-01-01'}).selected;
 assert.equal(s(line(24)).average,4);
 const complete=summary(line(24),{now:B+D,period:'rolling'});
 assert.equal(complete.last24.total,96);assert.equal(complete.last24.average,4);
 assert.equal(complete.yesterday.total,96);assert.equal(complete.rows.length,24);
 assert.equal(complete.today.status,'待结算');
 const a=s(line(24).slice(2,23));
 assert.deepEqual([a.kwh,a.total,a.average,a.effective,a.expected,a.valid],[80,null,null,4,24,20]);
 assert.equal(s(line(24).map(r=>({...r,wh:10}))).total,0);
 assert.equal(s([point(B,1)]).kwh,null);
 assert.equal(summary(line(24)).runAverage,null);
});
test('A17.3 北京时间自然周、跨月跨年和闰日',()=>{
 const days=line(366*24);
 const period=(date,period)=>summary(days,{now:B+366*D,date,period}).selected.total;
 assert.equal(period('2024-02-01','week'),672);
 assert.equal(period('2024-04-30','month'),2880);
 assert.equal(period('2024-02-29','month'),2784);
 assert.equal(period('2024-12-31','year'),35136);
 const c=summary(line(365*24,B-365*D),{now:B,date:'2023-12-31',period:'year'});
 assert.equal(c.selected.total,35040);
 assert.equal(c.lastWeek.total,672);
 const y=summary(line(7*24,B+364*D),{now:B+371*D,date:'2025-01-01',period:'week'});
 assert.equal(y.selected.total,672);assert.equal(y.year.total,480);
});
test('A17.4 缺测、断点、倒退和变更',()=>{
 for(const x of [{meter:'B'},{binding:'c'},{scale:2},{unit:'kWh'},{drive:'D'},{wh:0},{reset:true},{range:'另一台'},{side:'输出'}]){
  const a=summary([point(B,1),point(B+H,3,x)],{now:B+H});assert.equal(a.today.wh,null);
 }
 const a=summary([point(B,10),point(B+2*H,50)],{now:B+2*H,period:'day',admin:true});
 assert.equal(a.missing.length,2);assert.equal(a.today.average,null);
});
test('A17.4–5 模块补报、证据、授权边界、撤权和共表',async t=>{
 t.mock.timers.enable({apis:['Date'],now:B});
 const s=create(':memory:',require(path.join(dir,'book.json')),()=>{throw Error('禁止读设备')});
 try{
  const {admin,mobile,capture}=s.extra,id='A',tenant='隔离',by='测试';
  for(const k of ['A','B','C'])await s.act('quick',{id:k,tenant,assigned:true,customer:'隔离',farm:'场',tech:'技师',address:'塘',vendor:'C',version:'1.0',confirm:true,serial:'S'+k,name:'测试'+k,drive:'D'+k,gateway:'G'+k,station:'1',format:'8N1',baud:'9600'});
  const x={id,by,meter:'M',range:'单机',side:'进线',unit:'Wh',time:B,scale:1,raw:0,forward:true,confirm:true,ref:'隔离证据'};
  assert.throws(()=>admin('meter',{...x,side:undefined}));
  const p=admin('meter',x);
  const {key,uid}=admin('beginRun',{id,by,ver:1,gateway:'GA',stage:'G',duration:7200,period:60,conditions:'隔离'});
  t.mock.timers.tick(H/2);
  const g=admin('grant',{id,tenant,expires:B+D});
  t.mock.timers.tick(2*H);
  const feed=(n,extra)=>capture.feed(key,{...x,uid,time:B+n*H,raw:n*4000,reset:false,retained:false,type:'meter',source:'module-live',drive:'DA',gateway:'GA',...extra});
  for(const conflict of [{valid:false},{forward:false},{range:'不同范围'}])assert.throws(()=>feed(2,conflict),/范围/);
  feed(2);assert.equal(admin('energy',{id}).today.wh,null);
  feed(1,{backfill:true});assert.throws(()=>feed(1));assert.throws(()=>feed(1,{source:'demo'}));
  const a=admin('energy',{id,period:'day'});assert.equal(a.today.wh,8000);assert.equal(a.rows[0].readings[1].revision,true);
  assert.equal(a.rows[0].readings[1].binding,p.binding);
  assert.equal(s.board().find(d=>d.id===id).energy.today.wh,8000);
  const ask=()=>mobile(g.key,{op:'energy',id,period:'day'});
  assert.equal(ask().today.wh,4000);assert.ok(!JSON.stringify(ask()).includes('隔离证据'));
  assert.ok(!s.phoneState(s.get(id).code).energy);
  assert.throws(()=>mobile(g.key,{op:'energy',id:'B'}));
  const shared={...x,meter:'POOL',range:'B+C',side:'共表',id:'B'};
  admin('meter',shared);admin('meter',{...shared,time:B+H,raw:1500});
  assert.throws(()=>admin('meter',{...shared,id:'C'}));
  assert.equal(admin('energy',{id:'B',side:'共表'}).today.wh,1500);
  assert.equal(admin('energy',{id:'B'}).today.wh,null);
  admin('revoke',{id,grant:g.uid});assert.throws(ask);
  admin('endRun',{id,uid,by});
  for(const gateway of ['NEW','GA'])await s.act('bind',{id,ver:s.get(id).ver,drive:'DA',gateway,station:'1',format:'8N1',baud:'9600'});
  const second=admin('beginRun',{id,by,ver:s.get(id).ver,gateway:'GA',stage:'G',duration:7200,period:60,conditions:'换绑'});
  t.mock.timers.tick(H);
  assert.throws(()=>capture.feed(second.key,{...x,type:'meter',uid:second.uid,drive:'DA',gateway:'GA',source:'module-live',time:B+3*H,raw:12000,retained:false,reset:false}),/版本/);
  admin('meter',{...x,time:B+3*H,raw:12000});assert.equal(admin('energy',{id}).today.wh,8000);
 }finally{s.close()}
});
test('A17.5 微信授权页 JS 与本地授权接口一致，退租清空',async t=>{
 t.mock.timers.enable({apis:['Date'],now:B});
 const s=create(':memory:',require(path.join(dir,'book.json')),()=>{throw Error('禁止读设备')});
 let page;
 try{
  const tenant='隔离',id='WX',by='隔离',login='wx17',password=require('node:crypto').randomUUID();
  await s.act('quick',{id,tenant,assigned:true,customer:tenant,farm:'场',tech:'技师',address:'塘',vendor:'C',version:'1.0',confirm:true,serial:'SW',name:'测试',drive:'D',gateway:'G',station:'1',format:'8N1',baud:'9600'});
  const {admin,mobile}=s.extra;
  admin('grant',{id,ids:[id],tenant,login,password,expires:B+2*D});
  t.mock.timers.tick(D);
  for(let i=0;i<=24;i++)admin('meter',{id,by,meter:'M',range:'单机',side:'进线',unit:'Wh',time:B+i*H,scale:1,raw:4000*i,forward:true,confirm:true,ref:'隔离'});
  require('../../miniprogram/config').origin='https://offline.invalid';
  global.wx={request:o=>{
   assert.equal(o.url,'https://offline.invalid/access');
   try{o.success({statusCode:200,data:mobile(o.header.Authorization.slice(7),o.data)})}
   catch{o.success({statusCode:403})}
  }};
  const access=require('../../miniprogram/access');
  await access.request({op:'login',login,password});
  global.Page=p=>{page=p;page.setData=x=>Object.assign(page.data,x)};
  require('../../miniprogram/pages/devices/index');
  page.visible=true;await page.refresh();assert.equal(page.data.devices[0].id,id);
  page.data.id=id;await page.refresh();
  assert.equal(page.data.items.find(x=>x.name==='近 24 小时').amount,'96.000 度');
  assert.equal(page.data.items.find(x=>x.name==='近 24 小时').source,'实测');
  const checkPending=async pending=>{
   assert.deepEqual([page.data.items,page.data.rows,page.data.average,page.data.cutoff],[[],[],'','']);await pending;
  };
  for(const [key,value] of [['method',1],['date','2024-01-01'],['period',1]]){
   assert.ok(page.data.items.length);await checkPending(page.change({currentTarget:{dataset:{key}},detail:{value}}));
  }
  await checkPending(page.choose({currentTarget:{dataset:{id,name:'隔离'}}}));
  page.data.method=2;await page.refresh();assert.equal(page.data.items.find(x=>x.name==='近 24 小时').amount,'未采集');
  admin('lease',{id,tenant,owner:'测试',ref:'退租',start:B,end:B+D,by});
  await page.refresh();assert.equal(page.data.items.length,0);assert.equal(page.data.rows.length,0);
  assert.ok(!access.logged());
 }finally{page?.onHide();s.close();delete global.wx;delete global.Page}
});
