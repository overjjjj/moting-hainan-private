'use strict';
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const commissioning=process.argv[3]==='--commission';
const scan=commissioning||process.argv[3]==='--review-only';
let dest=path.resolve(process.argv[2]);
if(commissioning){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'isf-only-'));
 function copy(src,out){
  fs.mkdirSync(out);
  for(const name of fs.readdirSync(src)){
   const a=path.join(src,name),b=path.join(out,name);
   if(fs.statSync(a).isDirectory())copy(a,b);else fs.copyFileSync(a,b);
  }
 }
 copy(path.join(dest,'backend'),path.join(temp,'backend'));
 require('node:child_process').execFileSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'compile-isf.ps1'),path.join(temp,'backend/field/isf'),'-Fixture'],{windowsHide:true});
 dest=temp;
}
const {launch}=require(path.join(dest,'backend/field/worker.cjs'));
const {chromium,browserOptions}=require('../../tools/test-runtime.cjs');
const png=require('pngjs').PNG,decode=require('jsqr');
async function run(){
 let browser;
 const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'demo-check-')),'demo.sqlite');
 const s=await launch(file,'127.0.0.1');
 try{
  browser=await chromium.launch(browserOptions());
  const page=async mobile=>{
   const p=await browser.newPage(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1440,height:900}});
   p.setDefaultTimeout(6500);p.on('pageerror',e=>console.error(e.message));return p;
  };
  const shot=async(p,name)=>p.screenshot({path:path.join(path.dirname(file),name+'.png'),fullPage:true});
  const desk=await page(),a=await page(),w=await page(true),guest=await page(true),board=await page();
  await desk.goto(s.local);await board.goto(s.local+'/board#gateway');
  await a.goto(await desk.locator('a').first().getAttribute('href'));
  assert.equal(await a.locator('.nav-btn').count(),10);
  const techPassword='isolated-review-password';
  await a.evaluate(password=>api('techAdd',{login:'chen',name:'陈工',password}),techPassword);
  await a.click('[data-page=devices]');
  const frame=a.frameLocator('#archive');
  await frame.locator('#form').waitFor();
  const formPage=await (await a.locator('#archive').elementHandle()).contentFrame();
  assert.equal(await formPage.locator('[name=port]').count(),0);
  await formPage.click('#moreFields summary');
  for(const [k,v] of Object.entries({id:'TEST-301',customer:'演示客户',tenant:'演示租户',farm:'海南示范基地',name:'一号增氧机',serial:'M301',drive:'D301',gateway:'G301',tech:'陈工',address:'一号塘'}))await formPage.fill('[name='+k+']',v);
  await formPage.check('#confirm');await shot(a,'01建档');await formPage.click('#form .primary');
  await formPage.waitForSelector('#installCode svg');
  const invite=png.sync.read(await formPage.locator('#installCode svg').screenshot());
  const installUrl=decode(invite.data,invite.width,invite.height).data;
  await formPage.click('#toggleLabel');
  await formPage.waitForSelector('#label svg');
  const img=png.sync.read(await formPage.locator('#label svg').screenshot());
  const url=decode(img.data,img.width,img.height).data;
  await shot(a,'02标签');await guest.goto(url);await guest.getByText('待安装',{exact:true}).waitFor();
  let pin;
  if(!scan){await desk.reload();await desk.check('[name=soleMaster]');await desk.getByRole('button',{name:'分配安装口令'}).click();pin=await desk.locator('#pin').innerText()}
  const post=async extra=>(await fetch(s.base+'/current',{method:'POST',body:JSON.stringify({code:url.split('#')[1],...extra})})).json();
  assert.ok(!(await post({pin:'wrong'})).key);
  const id='TEST-301',gateway='G301';
  let run;
  if(commissioning){
   await formPage.click('#commission details:first-of-type summary');
   for(const [name,value] of Object.entries({host:'127.0.0.1',user:'fixture',password:'isolated-password',up:'fixture/up',down:'fixture/down'}))await formPage.fill('#commission [name='+name+']',value);
   await formPage.selectOption('#commission select','standard');
   await formPage.check('#exclusive');await formPage.click('#isfOpen');
   await formPage.getByText('已收到完整读数',{exact:true}).waitFor({timeout:18000});
  }else{
  run=await a.evaluate(x=>api('beginRun',x),{id,ver:1,gateway,by:'测试',stage:'G',period:6,duration:600,conditions:'隔离'});
  const exchanges=['01030e000013eb000000000000000000005809','0103020003f845','0103020000b844'].map((rx,i)=>({rx,tx:['0103100100075108','0103300000018b0a','010380000001adca'][i]}));
  const send=async x=>(await fetch(new URL('/feed',a.url()),{method:'POST',headers:{authorization:'Bearer '+run.key},body:JSON.stringify({uid:run.uid,gateway,drive:'D301',source:'module-live',type:'drive',seq:'1',retained:false,backfill:false,time:Date.now(),exchanges,...x})})).status;
  assert.equal(await send({gateway:'wrong'}),400);
  assert.equal(await send({exchanges:exchanges.slice().reverse()}),400);
  assert.equal(await send({retained:true}),400);
  assert.equal(await send({exchanges:[{...exchanges[0],rx:'01030000000000'},...exchanges.slice(1)]}),400);
  assert.equal(await send({}),200);
  assert.equal(await send({}),400);
  }
  await w.goto(scan?installUrl:url);
  if(scan){
   await w.check('#exclusive');assert.ok(!await w.isVisible('#pin'));
  }else{await w.click('summary');await w.fill('#pin',pin)}
  await w.fill('#installer','安装甲');await shot(w,'扫码安装');await w.click('button');
  await w.waitForSelector('#actions button');
  if(scan)assert.ok(!(await post({code:installUrl.split('#')[1],installer:'乙',exclusive:true})).key);
  await w.getByText('一键检测',{exact:true}).click();assert.ok(!(await post({pin,installer:'乙'})).key);
  await w.waitForSelector('#motor',{state:'attached'});
  const photo=await shot(w,'03检测');
  for(const slot of ['motor','cabinet']){
   await w.setInputFiles('#'+slot,{name:'test.png',mimeType:'image/png',buffer:photo});
   await w.waitForSelector('#actions:not([aria-busy])');
  }
  await w.click('button');await w.locator('aside').waitFor();
  assert.ok(!(await post({pin})).key);
  if(scan){
   await w.reload();await w.locator('aside').waitFor();await shot(w,'等待复核');
   await formPage.click('#reviewNow');await formPage.waitForSelector('#pairPhone');
   assert.ok(!await formPage.isChecked('#pairPhone'));
   assert.ok((await formPage.locator('#pairPhone').locator('..').innerText()).includes((await w.locator('aside').innerText()).slice(-6)));
   if(commissioning)await formPage.check('#pairPhone');
  }else{await formPage.click('#reload');await formPage.click('#tab6')}
  assert.equal(await formPage.locator('#trial,#scene').count(),0);
  await formPage.fill('[name=sign]','chen');await formPage.fill('[name=techPassword]',techPassword);await formPage.check('#panel');await shot(a,'04验收');await formPage.click('#approve');await formPage.click('dialog .primary');
  await formPage.waitForSelector('#refreshSite');
  await guest.getByText('停机',{exact:true}).waitFor();
  await board.getByText('TEST-301',{exact:false}).first().waitFor();
  const view=await post({});assert.equal(view.id,'TEST-301');assert.ok(view.active&&view.source==='module-live'&&view.values.state===3);assert.ok(!view.assignment&&!view.photos&&!view.log&&!view.tech&&!view.key);
  if(commissioning){
   const phone=w;
   await phone.waitForSelector('[data-drive=set]');await shot(phone,'授权后控制页');
   assert.ok(await phone.evaluate(()=>devices.length===1&&devices[0].paired&&!sessionStorage.work));
   assert.ok(await phone.evaluate(async id=>{
    try{await request({id,op:'share',person:'乙',expires:Date.now()+60000});return false}catch{return true}
   },id));
   const unauth=await a.evaluate(x=>api('grant',x),{id,tenant:'演示租户',expires:Date.now()+3600000});
   const deny=await fetch(s.base+'/access',{method:'POST',headers:{authorization:'Bearer '+unauth.key},body:JSON.stringify({id,op:'isfRequest',action:'start',time:view.time})});
   assert.equal(deny.status,403);
   phone.on('dialog',dlg=>dlg.accept('20'));
   for(const [action,result] of [['set','已收到给定应答'],['start','回读为正转运行'],['stop','回读为停机']]){
    await phone.click('[data-drive='+action+']');
    await formPage.waitForSelector('#isfApprove');
    const blocked=await phone.evaluate(async id=>{
     try{await request({id,op:'isfRequest',action:'start',time:devices[0].time});return false}catch{return true}
    },id);
    assert.ok(blocked);
    await formPage.click('#isfApprove');await formPage.click('dialog .primary');
    await phone.getByText(new RegExp(result)).first().waitFor({timeout:14000});
    const observed=(await post({})).values;
    assert.equal(observed.state,action==='start'?1:3);
    if(action==='start')assert.equal(observed.hz,1000);
    console.log('PASS isolated MQTT',action,observed.state);
    await shot(phone,'手机-'+action);
   }
   await phone.click('[data-drive=start]');
   await formPage.waitForSelector('#isfApprove');
   const evidence=await a.evaluate(id=>api('evidence',{id}),id);
   const grantId=evidence.history.find(e=>e.kind==='preflightGrant'&&e.requestControl).grant;
   await a.evaluate(x=>api('revoke',x),{id,grant:grantId});
   await formPage.click('#isfApprove');await formPage.click('dialog .primary');
   await formPage.locator('#notice').filter({hasText:/权限|过期/}).waitFor();
   assert.equal((await post({})).values.state,3);
   await formPage.click('#isfReject');
   await formPage.click('#isfClose');
   await formPage.waitForSelector('#commission details:first-of-type summary');
   assert.equal((await post({})).values,null);
   const brief=await a.evaluate(id=>api('brief',{id,by:'测试'}),id);
   assert.equal(brief.index.A16.length,0);
   assert.equal(brief.index.A15.现场确认,3);
   console.log('PASS installation, review, three control requests, readback, disconnect',path.dirname(file));return;
  }
  if(scan){
   await w.getByText('未授权手机调试').waitFor();
   assert.ok(await w.evaluate(()=>!sessionStorage.access&&!sessionStorage.work));
   assert.equal((await a.evaluate(id=>api('evidence',{id}),id)).grants.length,0);
   console.log('PASS review without authorization');
  }
  await a.evaluate(x=>api('endRun',x),{uid:run.uid,id,by:'测试'});await formPage.click('#refreshSite');await guest.getByText('暂无有效现场读数',{exact:true}).waitFor();
  assert.equal((await post({})).values,null);
  const mobile=await page(true);
  await mobile.goto(s.base+'/mobile');
  await a.click('[data-page=permissions]');
  await a.fill('[name=expires]',new Date(Date.now()+86400000).toISOString().slice(0,16));
  await a.click('[data-op=grant] button');
  await a.getByText(/仅显示一次/).waitFor();
  const key=(await a.locator('#feedback').innerText()).split(' ').pop();
  await mobile.click('[data-mini=profile]');await mobile.fill('input',key);await mobile.click('form button');
  await mobile.locator('.mini-device-card').waitFor();
  assert.equal(await mobile.locator('.mini-tabbar button').count(),4);
  await mobile.click('.mini-device-card');await mobile.getByText('返回设备').waitFor();
  await a.getByText('撤销',{exact:true}).click();await a.click('#decision .primary');
  await mobile.getByText(/访问失败/).waitFor();
  assert.equal(await mobile.locator('.mini-device-card').count(),0);
  console.log('PASS mobile access and revocation');
  console.log('PASS isolated frame parser, QR authorization, site review, status, disconnect clearing');
 }finally{await browser?.close();s.close()}
}
run().catch(e=>{console.error(e.message.slice(0,300),e.stack.split('\n').filter(x=>x.includes('journey-test.cjs')).slice(-2));process.exitCode=1});
