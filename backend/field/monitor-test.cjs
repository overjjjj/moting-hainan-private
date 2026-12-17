'use strict';
const {chromium,browserOptions}=require('../../tools/test-runtime.cjs');
const path=require('node:path'),assert=require('node:assert/strict');
const dir=path.resolve(process.argv[2],'backend/field');
async function test(){
 const browser=await chromium.launch(browserOptions());
 try{
  const p=await browser.newPage({viewport:{width:1600,height:900}});p.setDefaultTimeout(4000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,120))});

  await p.route('**/*',r=>{
   const f=new URL(r.request().url()).pathname.slice(1);
   if(f==='board-data')return r.fulfill({json:[]});
   return r.fulfill({path:path.join(dir,f==='board'?'board.html':f)});
  });
  const shot=name=>p.screenshot({path:path.join(dir,'../../'+name+'.png')});
  try{
   await p.goto('http://127.0.0.1/board#sample');await p.waitForSelector('.mon-map');
   await p.getByText('暂无设备',{exact:true}).first().waitFor();await shot('实机调试空库');
   assert.equal(await p.locator('#switch,.mon-map-pin,.mon-aggregate-chart').count(),0);
   assert.doesNotMatch(await p.locator('body').innerText(),/演示|模拟|合成|样例/);
   await p.locator('.mon-map-region').first().dispatchEvent('click');await p.waitForSelector('.mm-drilldown');
   await p.click('[data-mon-nav=overview]');await p.click('[data-mon-nav=region]');
   assert.equal(await p.locator('[data-mon-card]').count(),0);
   await p.click('[data-mon-nav=alarms]');await p.waitForSelector('.mp-alarm-page');
   await p.click('#progress');await p.waitForSelector('#fleet');await p.getByText('等待建档',{exact:true}).waitFor();
   assert.deepEqual(errors,[]);console.log('PASS empty database, old sample hash, original map, region, alarms, progress');
  }catch(e){console.log(errors,(await p.locator('body').innerText()).slice(0,280));throw e}
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e.message.slice(0,350));process.exitCode=1});
