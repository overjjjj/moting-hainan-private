'use strict';
const { _electron }=require('../../tools/test-runtime.cjs');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os'), assert=require('node:assert/strict');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'hn-live-'));
const data=path.join(tmp,'HainanMotor');
fs.mkdirSync(data);
const executablePath=path.resolve(process.argv[2],'海南变频器演示.exe');
const env={...process.env,LOCALAPPDATA:tmp};
delete env.ELECTRON_RUN_AS_NODE;
(async()=>{
 const app=await _electron.launch({executablePath,args:['--user-data-dir='+path.join(tmp,'profile')],env});
 try{
  const p=await app.firstWindow(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(6000);
  await p.context().setOffline(true);
  const expect=async t=>p.getByText(t,{exact:false}).first().waitFor();
  await expect('可看实测回放');
  const shot=async name=>p.screenshot({path:path.join(__dirname,'../../output/'+name+'.png'),fullPage:true});
  await shot('overview301');
  for(const [width,height] of [[1366,768],[1920,1080],[1100,700]]){
   await p.setViewportSize({width,height});
   assert.ok(await p.evaluate(()=>['.mon-all-devices','.mon-main-trend svg','.mon-small-note'].every(s=>document.querySelector(s).getBoundingClientRect().bottom<=document.querySelector('.mon-alarm-strip').getBoundingClientRect().top)),'alarm strip overlaps at '+width);
  }
  await p.setViewportSize({width:1440,height:900});
  await p.click('.l301entry button');await expect('等待完整回读');
  assert.equal(await p.isDisabled('#export'),true);
  await p.click('#record');await expect('509.9 V');
  assert.equal(await p.locator('tbody tr').count(),3);
  await shot('archive301');
  await p.selectOption('select','3');
  assert.equal(await p.locator('#trend svg').getAttribute('aria-label'),'运行频率趋势');
  const file=path.join(tmp,'export.csv');
  await app.evaluate(({session},file)=>{
    session.defaultSession.once('will-download',(_,item)=>item.setSavePath(file));
  },file);
  await p.click('#export');
  for(let i=0;i<50&&!fs.existsSync(file);i++)await p.waitForTimeout(100);
  assert.ok(fs.readFileSync(file,'utf8').includes('实测回放,2026-12-14T11:38:48.541Z,509.9'));
  const write=(active,t)=>fs.writeFileSync(path.join(data,'isf301.json'),JSON.stringify({active,rows:[[t,5088,0,0,0,0,3,0]]}));
  write(true,Date.now());await p.waitForTimeout(1250);assert.equal(await p.locator('tbody tr').count(),3);
  await p.click('#actual');await expect('回读更新中');await expect('508.8 V');
  write(true,Date.now()-16000);await expect('回读已过期');
  write(false,Date.now());await expect('采集已结束');
  await p.click('[data-mon-nav=overview]');await expect('采集已结束');
  await p.click('nav [data-mon-nav=live301]');await expect('采集已结束');
  assert.deepEqual(errors,[]);
  console.log('PASS isolated snapshot: missing, replay, switch metric, CSV, fresh, stale, stopped, overview navigation');
 }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
