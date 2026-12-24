'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const dir=path.resolve(process.argv[2],'backend/field');
const {summary}=require(path.join(dir,'energy.cjs'));
const {create}=require(path.join(dir,'store.cjs'));
const H=3600000,B=Date.parse('2024-01-01T00:00:00+08:00');
const point=(n,k=4,x)=>({kind:'power',source:'module-live',retained:false,time:B+n*H,method:'功率积分',valid:true,profile:'v',side:'进线',uid:String(n),maxGap:3600,watts:k*1000,...x});
const day=(p,method='自动',hours=1)=>summary(p,{period:'day',now:B+hours*H,method,admin:true});
test('A17.6 同小时优先、指定缺失、实测零优先',()=>{
 const p=[point(0,2),point(1,6)];
 const meter=(n,wh)=>({kind:'meter',time:B+n*H,wh,side:'进线',binding:'b',range:'单机',ref:'隔离',forward:true});
 assert.equal(day(p).selected.total,4);assert.equal(day(p,'实测').rows[0].kwh,null);
 p.push(meter(0,0),meter(1,5250));
 assert.equal(day(p).selected.total,5.25);assert.equal(day(p,'功率积分').selected.total,4);
 p[3].wh=0;assert.equal(day(p).selected.total,0);
 assert.throws(()=>day(p,'百分比'));
 const mixed=[meter(0,0),meter(1,5250),point(1,6,{range:'共用'}),point(2,2,{range:'共用'})];
 const auto=day(mixed,'自动',2);assert.equal(auto.selected.kwh,5.25);assert.match(auto.rows[1].reason,/范围/);
 const conflict=day([point(0),point(1),point(1,6,{profile:'新'}),point(2),point(3)],'自动',3);
 assert.deepEqual(conflict.rows.map(r=>r.kwh),[null,null,4]);assert.match(conflict.rows[0].reason,/冲突/);
 assert.match(conflict.rows[1].reason,/冲突/);
});
test('A17.7 分段插值守恒，间隔、无效、换绑、换版本、复位和缺口',()=>{
 const p=[point(0,2),point(.75,3.5),point(1.25,4.5),point(2,6)];
 const a=day(p.reverse(),'自动',2);
 assert.deepEqual(a.rows.map(r=>r.kwh),[3,5]);assert.equal(a.selected.total,8);
 for(const x of [{maxGap:5},{valid:false},{reset:true},{binding:'b'},{profile:'新'},{side:'输出'},{source:'demo'}]){
  const v=day([point(0),point(.5,4,x),point(1,4,{maxGap:1800})].map((p,i)=>i===0?{...p,maxGap:1800}:p));
  assert.equal(v.selected.kwh,null);
 }
 assert.equal(day([point(.1),point(1)]).selected.total,null);
 assert.equal(day([point(0,0),point(1,0)]).selected.total,0);
 const many=Array.from({length:3601},(_,i)=>point(i/3600,.001));
 assert.ok(Math.abs(day(many).selected.total-.001)<1e-12);
});
test('A17.9 积分整日、缺失、自然周、闰月与闰年',()=>{
 const p=Array.from({length:8785},(_,i)=>point(i));
 for(const [period,date,expected] of [['day','2024-01-01',96],['week','2024-01-01',672],['month','2024-02-29',2784],['year','2024-12-31',35136]]){
  const r=summary(p,{now:B+8784*H,period,date});assert.equal(r.selected.total,expected);assert.equal(r.selected.average,4);
 }
 const s=summary(p.slice(2,23),{now:B+24*H}).last24;
 assert.deepEqual([s.kwh,s.expected,s.valid,s.total,s.average,s.effective],[80,24,20,null,null,4]);
});
test('A17.8–10 非 C 厂模板、真实接口、校准边界、补报、分享与撤权',async t=>{
 t.mock.timers.enable({apis:['Date'],now:B});
 const s=create(':memory:',require(path.join(dir,'book.json')),()=>{throw Error('禁止读取')});
 try{
  const {admin,mobile,capture}=s.extra,id='A',by='隔离',tenant='隔离',drive='D',gateway='G';
  await s.act('quick',{id,tenant,assigned:true,customer:tenant,farm:'场',tech:'测试',address:'塘',vendor:'A',confirm:true,serial:'S',name:'测试',drive,gateway});
  const grant=admin('grant',{id,tenant,expires:B+10*H});
  const shared=admin('grant',{id,tenant,parent:grant.uid,person:'分享',expires:B+8*H});
  const conf={id,by,side:'进线',range:'单机',vendor:'A',model:'隔离',version:'1',method:'估算',unit:'V/A',scale:1,maxGap:3600,balanced:true,confirm:true,ref:'测试依据'};
  const profile=x=>admin('powerProfile',{...conf,...x});
  for(const x of [{balanced:false},{side:'输出'},{source:'demo'},{method:'参考估算'},{unit:'kVA'},{method:'功率积分',unit:'W'}])assert.throws(()=>profile(x));
  const ref={method:'参考估算',load:'L',pf:.75,start:B,end:B+3*H,calibration:'对表'};
  for(const x of [{calibration:''},{pf:1.1},{pf:-1},{correction:1.1},{end:B}])assert.throws(()=>profile({...ref,...x}));
  const p=profile(),r=profile(ref),w=profile({method:'功率积分',active:true,unit:'W',scale:2,side:'输出',pwm:true});
  const {key,uid}=admin('beginRun',{id,by,gateway,ver:1,stage:'G',period:60,duration:86400,conditions:'隔离'});
  t.mock.timers.tick(4*H);
  const v=(i,value)=>({time:B+i*H,side:'进线',value});
  const send=(a,i,x)=>capture.feed(key,{uid,type:'power',profile:a.uid,binding:a.binding,method:a.method,side:a.side,range:a.range,unit:a.unit,scale:a.scale,drive,gateway,source:'module-live',seq:'S'+i,time:B+i*H,ref:'样本'+i,valid:true,reset:false,retained:false,backfill:true,quantity:'line-rms',balanced:true,voltage:v(i,380),current:v(i,10),factor:{...v(i,.8),kind:'measured-total'},load:'L',...x});
  for(const x of [{source:'replay'},{source:'assistant'},{retained:true},{unit:'A'},{quantity:'dc'},{current:{...v(0,10),side:'输出'}},{voltage:v(1,380)},{factor:{...v(0,1.5),kind:'measured-total'}},{factor:undefined},{binding:'其他'}])assert.throws(()=>send(p,0,x));
  for(const raw of [-1,NaN,Infinity])assert.throws(()=>send(w,0,{quantity:'active',raw}));
  for(const i of [1,0]){send(p,i);send(r,i);send(w,i,{quantity:'active',raw:1000})}
  assert.throws(()=>send(p,1));assert.throws(()=>send(p,1.5,{seq:'S1'}));
  send(r,2,{load:'另一工况'});send(r,3);send(r,4);
  const report=(method,side='进线')=>admin('energy',{id,period:'day',method,side});
  assert.equal(report('估算').selected.kwh.toFixed(3),'5.265');
  assert.equal(report('参考估算').selected.kwh.toFixed(3),'4.936');
  assert.equal(report('参考估算').selected.valid,1);
  assert.equal(report('自动','输出').selected.kwh,2);
  const ask=()=>mobile(shared.key,{op:'energy',id,period:'day'});
  assert.equal(ask().today.kwh,s.board()[0].energy.today.kwh);
  assert.equal(ask().today.label,'估算');assert.ok(!JSON.stringify(ask()).includes('样本0'));
  assert.ok(!s.phoneState(s.get(id).code).energy);
  assert.throws(()=>mobile(shared.key,{op:'energy',id,side:'共表'}));
  send(p,4);
  const next=profile({version:'2'});
  assert.throws(()=>send(next,4),/重复/);
  assert.equal(s.board()[0].energy.today.label,'估算');
  admin('revoke',{id,grant:grant.uid});assert.throws(ask);
 }finally{s.close()}
});
