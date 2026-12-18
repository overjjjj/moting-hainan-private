'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium,browserOptions}=require('../../tools/test-runtime.cjs');
(async()=>{
 const browser=await chromium.launch(browserOptions());
 try{
  const p=await browser.newPage({viewport:{width:1440,height:900}});
  p.setDefaultTimeout(5000);
  const errors=[];
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  const url=(process.env.DRIVE_HTTP?'http://127.0.0.1:4173/':pathToFileURL(path.resolve(__dirname,'../dist/index.html')).href)+'?view=monitor';
  await p.goto(url);
  await p.click('[data-mon-nav="driveA"]');
  assert.match(await p.innerText('#da-count'),/13 \/ 82/);
  assert.match(await p.innerText('#da-readings'),/567.2 V/);
  assert.match(await p.innerText('#da-values'),/7.5 kW/);
  assert.match(await p.innerText('#da-values'),/3.0 bar/);
  await p.click('#da-tab-motor');
  assert.match(await p.innerText('#da-progress'),/1 \/ 6/);
  assert.equal(await p.isVisible('#da-block'),false);
  if(process.env.FIELD_SAMPLE){
    await p.setInputFiles('#da-upload',process.env.FIELD_SAMPLE);
    await p.waitForFunction(()=>document.querySelector('#da-count').textContent.includes('25 / 82'));
    assert.match(await p.innerText('#da-six'),/7.5 kW/);
    assert.match(await p.innerText('#da-readings'),/568.2 V/);
    assert.match(await p.innerText('#da-readings'),/停机/);
    await p.click('#da-tab-param');
    assert.match(await p.innerText('#da-values'),/倍率待核/);
    assert.match(await p.innerText('#da-values'),/操作面板/);
    await p.click('#da-filter');
    await p.screenshot({path:process.env.FIELD_SAMPLE+'.png',fullPage:true});
    await p.click('#da-filter');
    await p.click('#da-tab-motor');
    await p.click('#da-go');
    console.log('PASS 45 s field capture');
  }
  if(process.env.MOTOR_SAMPLE){
    await p.setInputFiles('#da-upload',process.env.MOTOR_SAMPLE);
    await p.waitForFunction(()=>document.querySelector('#da-count').textContent.includes('5 / 24'));
    assert.match(await p.innerText('#da-six'),/7.5 kW/);
    assert.equal(await p.getByText('未采集',{exact:true}).and(p.locator('#da-six b')).count(),5);
    const [download]=await Promise.all([p.waitForEvent('download'),p.click('#da-report')]);
    await download.saveAs(process.env.MOTOR_SAMPLE+'.csv');
    await p.click('#da-filter');
    await p.screenshot({path:process.env.MOTOR_SAMPLE+'.png',fullPage:true});
    await p.click('#da-filter');
    await p.click('#da-go');
  }
  if(process.env.REVIEW_SAMPLE){
    await p.setInputFiles('#da-upload',process.env.REVIEW_SAMPLE);
    await p.waitForFunction(()=>document.querySelector('#da-count').textContent.includes('70 / 88'));
    assert.match(await p.innerText('#da-scale'),/93.33 Hz 无法精确表示/);
    assert.match(await p.innerText('#da-six'),/≈ 100.0 Hz/);
    assert.match(await p.innerText('#da-progress'),/分次读取/);
    await p.screenshot({path:process.env.REVIEW_SAMPLE+'.png',fullPage:true});
    await p.click('#da-go');
    assert.equal(await p.isVisible('#da-scale'),false);
  }
  await p.click('#da-tab-book');
  await p.fill('#da-query','FD-10');
  assert.match(await p.innerText('#da-list'),/FD0AH · RAM 0D0AH/);
  await p.fill('#da-query','A91B');
  assert.match(await p.innerText('#da-list'),/变频器模式选择/);
  await p.click('#da-tab-param');
  await p.click('#da-filter');
  assert.equal(await p.locator('#da-trace tr').count(),13);
  if(process.env.DRIVE_SCREEN)await p.screenshot({path:process.env.DRIVE_SCREEN,fullPage:true});
  if(process.env.DRIVE_CAPTURE){
    await p.setInputFiles('#da-upload',process.env.DRIVE_CAPTURE);
    await p.waitForFunction(()=>document.querySelector('#da-count').textContent.includes('2 / 37'));
    assert.match(await p.innerText('#da-readings'),/无故障/);
    assert.doesNotMatch(await p.innerText('#da-readings'),/567.2 V/);
    console.log('PASS new COM7 file import');
    await p.click('#da-go');
  }
  if(process.env.DRIVE_R3_DIR){
    for(const [file,count,expected] of [['R3-F0-08-模拟读写.txt','4 / 4','50.00 Hz'],['R3-F1-01-模拟读写.txt','4 / 4','7.5 kW'],['test.csv','59 / 61','正转']]){
      await p.setInputFiles('#da-upload',path.join(process.env.DRIVE_R3_DIR,file));
      await p.waitForFunction(count=>document.querySelector('#da-count').textContent.includes(count),count);
      await p.getByText(expected,{exact:false}).first().waitFor();
      assert.ok((await p.innerText('.da')).includes(expected));
      assert.match(await p.innerText('#da-info'),/R3 助手.*模拟/);
      console.log('PASS R3 '+file);
    }
    await p.click('#da-go');
  }
  await p.fill('#da-value','5000');
  await p.click('#da-draft button:first-child');
  await p.reload();
  assert.equal(await p.inputValue('#da-value'),'5000');
  assert.match(await p.innerText('#da-values'),/目标 5000 · 待采集/);
  await p.selectOption('#da-mode','sim');await p.click('#da-go');
  await p.click('#da-tab-motor');await p.click('#da-block');
  assert.match(await p.innerText('#da-progress'),/6 \/ 6/);
  assert.match(await p.innerText('#da-progress'),/同帧/);
  assert.match(await p.innerText('#da-six'),/15.80 A/);
  await p.click('#da-tab-param');
  assert.equal(await p.getAttribute('#da-value','max'),'24000');
  await p.fill('#da-value','24001');
  assert.match(await p.innerText('#da-hint'),/模拟 F0-10/);
  await p.selectOption('#da-address',String(0xf002));
  assert.equal(await p.getAttribute('#da-value','max'),'2');
  await p.selectOption('#da-address',String(0xf008));
  assert.match(await p.innerText('#da-values'),/目标 5000 · 有差异/);
  await p.fill('#da-value','5000');await p.click('#da-write button');
  assert.match(await p.innerText('#da-values'),/目标 5000 · 一致/);
  assert.match(await p.innerText('#da-result'),/0 → 5000 回读一致/);
  assert.match(await p.innerText('#da-trace'),/01 06 00 08 13 88 05 5E/);
  assert.equal(await p.isDisabled('#da-config button'),true);
  await p.click('#da-stop');await p.click('#da-tab-local');
  await p.fill('[name="stale"]','5');await p.click('#da-config button');
  await p.reload();assert.equal(await p.inputValue('[name="stale"]'),'5');
  await p.evaluate(()=>{
    let controller;
    const port={open:async()=>{},close:async()=>{window.closedPort=true},
      readable:new ReadableStream({start(c){controller=c}})};
    Object.defineProperty(navigator,'serial',{value:{requestPort:async()=>port}});
    window.sendSample=()=>controller.enqueue(Uint8Array.from([...DriveA.request(1,0x3000),...DriveA.frame(1,3,2,0,3)]));
  });
  await p.selectOption('#da-mode','listen');await p.click('#da-go');
  await p.evaluate(()=>sendSample());
  await p.getByText('停机',{exact:true}).waitFor();
  assert.equal(await p.isVisible('#da-write'),false);
  await p.waitForFunction(()=>document.querySelector('#da-source').textContent.includes('已过期'),null,{timeout:7500});
  assert.doesNotMatch(await p.innerText('#da-readings'),/停机/);
  await p.click('[data-mon-nav="overview"]');await p.waitForFunction(()=>window.closedPort);
  await p.click('[data-mon-nav="driveA"]');
  for(const width of [1280,920,375]){
    await p.setViewportSize({width,height:820});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'overflow '+width);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS drive A navigation, capture, simulation, configuration, stale status, release, responsive layout');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
