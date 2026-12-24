'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function verify({a,b,m,api,base,link,s,id,start,H,grant,shot,out}){
 const fixture={start,templates:[],samples:[],meters:[]};
 const save=(name,data)=>fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(data,null,2));
 const common={by:'隔离复核',range:'=1+2',side:'进线',vendor:'隔离',model:'Test',version:'1',maxGap:3600,confirm:true,ref:'隔离证据'};
 await a.goto(link);await a.click('[data-page=reports]');
 await a.locator('#powerSetup summary').first().click();
 const f=a.locator('#powerSetup form');
 for(const [k,v] of Object.entries({...common,scale:1})){
  if(['side','confirm'].includes(k))continue;
  await f.locator('[name="'+k+'"]').fill(String(v));
 }
 await f.locator('[name=unit]').selectOption('kW');
 for(const k of ['active','confirm'])await f.locator('[name='+k+']').check();
 await f.scrollIntoViewIfNeeded();await shot(a,'10-template');
 await f.locator('button').click();
 await a.locator('#powerSetup td').filter({hasText:'功率积分'}).first().waitFor();
 const p=(await api('evidence')).history.find(e=>e.kind==='powerProfile');
 const rms={...common,unit:'V/A',scale:1,balanced:true};
 const q=await api('powerProfile',{...rms,method:'估算'});
 const ref=await api('powerProfile',{...rms,method:'参考估算',pf:.75,load:'L',calibration:'测试表',start,end:start+24*H});
 fixture.templates=[p,q,ref];
 const run=await api('beginRun',{by:common.by,ver:1,gateway:'G',stage:'G',duration:86400,period:60,conditions:'离线测试'});
 Date.now=()=>start+6*H;
 async function feed(t,n,raw){
  const time=start+n*H;
  const read=value=>({time,side:t.side,value});
  const sample={uid:run.uid,type:'power',source:'module-live',gateway:'G',drive:'D',binding:t.binding,profile:t.uid,method:t.method,side:t.side,range:t.range,unit:t.unit,scale:t.scale,seq:'s'+n,time,valid:true,reset:false,retained:false,backfill:true,ref:'fixture-'+n,
   ...t===p?{raw,quantity:'active'}:{quantity:'line-rms',balanced:true,voltage:read(380),current:read(10),...t===q?{factor:{...read(.8),kind:'measured-total'}}:{load:'L'}}};
  const r=await fetch(base+'/feed',{method:'POST',headers:{Authorization:'Bearer '+run.key},body:JSON.stringify(sample)});
  assert.ok(r.ok,await r.text());fixture.samples.push(sample);
 }
 for(const [i,kw] of [[0,2],[2,2],[1,6],[4,0],[5,0]])await feed(p,i,kw);
 for(const n of [2,3])await feed(q,n);
 for(const n of [3,4])await feed(ref,n);
 const before=await api('energy',{period:'day'});assert.equal(before.rows[0].kwh,4);save('before',before);
 for(const i of [0,1]){
  const x={time:start+i*H,raw:100000+i*5250,scale:1,unit:'Wh',ref:'表照'+i,by:common.by,meter:'000021',side:p.side,range:p.range,forward:true,confirm:true};
  await api('meter',x);fixture.meters.push(x);
 }
 save('inputs',fixture);
 await a.click('[data-action=refresh]');
 await a.locator('[data-energy-total]').filter({hasText:'含估算'}).waitFor();
 const expected=5.25+4+Math.sqrt(3)*3.8*1.55;
 const file=async(btn,name)=>{
  const d=a.waitForEvent('download');await a.click(btn);await (await d).saveAs(path.join(out,name));
 };
 for(const [name,method,amount] of [['auto','自动',expected],['meter','实测',5.25],['power','功率积分',8],['estimate','估算',Math.sqrt(3)*3.8*.8],['reference','参考估算',Math.sqrt(3)*3.8*.75]]){
  await a.locator('[name=energyMethod]').selectOption(method);
  const total=a.locator('[data-energy-total]');await total.filter({hasText:amount.toFixed(3)}).waitFor();
  await file('#saveEnergy',name+'.json');await file('#saveExcel',name+'.xlsx');
  const r=JSON.parse(fs.readFileSync(path.join(out,name+'.json')));
  assert.equal(r.method,method);assert.ok(Math.abs(r.selected.kwh-amount)<1e-9);
  if(name==='auto'){
   assert.deepEqual(r.rows.map(e=>e.method),['实测','功率积分','估算','参考估算','功率积分','']);
   assert.equal(r.rows[4].kwh,0);assert.equal(r.rows[5].kwh,null);assert.ok(r.rows[0].revision);
  }
  await a.locator('#energyView').scrollIntoViewIfNeeded();
  await a.locator('#energyView').screenshot({path:path.join(out,name+'-fixture.png')});
  console.log('PASS',method,amount,await total.textContent());
 }
 await a.fill('input[type=search]','绝无匹配');
 assert.equal(await a.locator('#saveEnergy,#saveExcel,[data-energy-total]').count(),0);
 assert.ok(await a.locator('#pick').isDisabled());await shot(a,'14-filter');
 await a.fill('input[type=search]',id);assert.equal(await a.locator('#pick').inputValue(),'');
 assert.equal(await a.locator('#saveEnergy,#saveExcel').count(),0);
 await a.selectOption('#pick',id);await a.locator('[data-energy-total]').filter({hasText:'含估算'}).waitFor();
 await m.goto(s.base+'/mobile');await m.click('.entry [data-mini=profile]');await m.fill('#login input',grant.key);await m.click('#login button');await m.click('.mini-device-card');await m.click('[data-mini=energy]');
 await m.locator('[data-energy-total]').filter({hasText:expected.toFixed(3)}).waitFor();await shot(m,'11-mobile');
 await m.locator('[name=energyMethod]').selectOption('实测');await m.locator('[data-energy-total]').filter({hasText:'5.250'}).waitFor();
 await b.goto(s.local+'/board');await b.click('#energySwitch');await b.getByText(new RegExp(expected.toFixed(3))).first().waitFor();await shot(b,'12-board');
 await b.click('[data-mon-nav=region]');await b.locator('[data-mon-card]').first().click();await b.click('#energyTab');
 await b.locator('#energyChart').filter({hasText:expected.toFixed(3)}).waitFor();await shot(b,'13-detail');
 await api('revoke',{grant:grant.uid});await m.getByText(/访问失败/).waitFor();
 console.log('PASS admin, mobile, monitor, revoke');
};
