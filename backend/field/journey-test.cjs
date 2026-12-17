'use strict';
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const dest=path.resolve(process.argv[2]);
const {launch}=require(path.join(dest,'backend/field/worker.cjs'));
const {chromium,browserOptions}=require('../../tools/test-runtime.cjs');
const png=require('pngjs').PNG,decode=require('jsqr');
async function run(){
 let browser;
 const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'demo-check-')),'demo.sqlite');
 // Isolated protocol fixture. No serial or production database access.
 const {parse}=require(path.join(dest,'backend/field/serial.cjs'));
 let reads=0;
 const s=await launch(file,'127.0.0.1',async()=>{
  if(reads++)throw Error('串口断开');
  return parse('01-03-0E-00-00-13-EB-00-00-00-00-00-00-00-00-00-00-58-09\n01-03-02-00-03-F8-45\n01-03-02-00-00-B8-44',1);
 });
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
  await formPage.fill('[name=port]','COM8');
  for(const [k,v] of Object.entries({id:'TEST-301',customer:'演示客户',tenant:'演示租户',farm:'海南示范基地',name:'一号增氧机',serial:'M301',drive:'D301',gateway:'G301',tech:'陈工',address:'一号塘'}))await formPage.fill('[name='+k+']',v);
  await formPage.check('#confirm');await shot(a,'01建档');await formPage.click('#form .primary');
  await formPage.click('#flow');await formPage.waitForSelector('#label svg');
  const img=png.sync.read(await formPage.locator('#label svg').screenshot());
  const url=decode(img.data,img.width,img.height).data;
  await shot(a,'02标签');await guest.goto(url);await guest.getByText('待安装',{exact:true}).waitFor();
  await desk.reload();await desk.check('input[name=exclusive]');await desk.getByRole('button',{name:'分配安装口令'}).click();const pin=await desk.locator('#pin').innerText();
  const post=async extra=>(await fetch(s.base+'/current',{method:'POST',body:JSON.stringify({code:url.split('#')[1],...extra})})).json();
  assert.ok(!(await post({pin:'wrong'})).key);
  await w.goto(url);await w.click('summary');await w.fill('#installer','安装甲');await w.fill('#pin',pin);await w.click('button');
  await w.getByText('一键检测',{exact:true}).click();assert.ok(!(await post({pin,installer:'乙'})).key);
  await w.waitForSelector('#motor',{state:'attached'});
  const photo=await shot(w,'03检测');
  for(const slot of ['motor','cabinet']){
   await w.setInputFiles('#'+slot,{name:'test.png',mimeType:'image/png',buffer:photo});
   await w.waitForSelector('#actions:not([aria-busy])');
  }
  await w.click('button');await w.locator('aside').waitFor();
  assert.ok(!(await post({pin})).key);
  await formPage.click('#reload');await formPage.click('#tab6');
  assert.equal(await formPage.locator('#trial,#scene').count(),0);
  await formPage.fill('[name=sign]','chen');await formPage.fill('[name=techPassword]',techPassword);await formPage.check('#panel');await shot(a,'04验收');await formPage.click('#approve');await formPage.click('dialog .primary');
  await formPage.waitForSelector('#refreshSite');
  await guest.getByText('停机',{exact:true}).waitFor();
  await board.getByText('TEST-301',{exact:false}).first().waitFor();
  const view=await post({});assert.equal(view.id,'TEST-301');assert.ok(view.active&&view.source==='usb-rs485'&&view.values.state===3);assert.ok(!view.assignment&&!view.photos&&!view.log&&!view.tech&&!view.key);
  await formPage.check('#exclusiveAgain');await formPage.click('#refreshSite');await guest.getByText('暂无有效现场读数',{exact:true}).waitFor();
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
