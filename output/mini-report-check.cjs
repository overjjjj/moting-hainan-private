const {_electron}=require('../tools/test-runtime.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const app=await _electron.launch({executablePath:path.resolve(process.argv[2],'海南变频器演示.exe'),args:['--user-data-dir='+fs.mkdtempSync(path.join(os.tmpdir(),'admin-ui-'))],env});
try{
const p=await app.firstWindow();p.setDefaultTimeout(5000);
const errors=[];p.on('pageerror',e=>errors.push(e.message));
await p.waitForFunction(()=>globalThis.App&&globalThis.Demo);
await p.context().setOffline(true);
const snap=name=>p.screenshot({path:path.join(__dirname,'light-'+name+'.png'),fullPage:true});

const go=(v,n)=>p.evaluate(([v,n])=>App.navigate(v,n),[v,n]);
for(const width of [1440,1100]){
 await p.setViewportSize({width,height:width===1440?950:750});
 await go('mini','devices');
 await snap('phone'+width);
 await p.locator('.mini-device-card').first().click();
 await snap('detail'+width);
 await go('mini','messages');await snap('messages'+width);
 await go('mini','profile');await snap('profile'+width);
 await go('mini','devices');await p.click('.mini-quick-scan');await p.waitForSelector('.modal-card');await snap('scan'+width);await p.evaluate(()=>App.closeModal());
 await go('admin','reports');
 await p.click('[data-admin=report-tab][data-id=device]');
 await snap('stats'+width);
 assert.equal(await p.locator('.report-bars button').count(),6);
 assert.equal(await p.locator('.bar-total').last().innerText(),'5,300.00');
 await p.locator('.report-bars button').last().click();
 assert.match(await p.locator('.modal-card .banner').innerText(),/5,300.00/);
 await p.evaluate(()=>App.closeModal());
 for(const tab of ['customer','month']){
 await p.click('[data-admin=report-tab][data-id='+tab+']');await snap(tab+width);
 assert.equal(await p.locator('.report-legend b').evaluateAll(els=>els.reduce((a,e)=>a+Number(e.textContent.replaceAll(',','')),0)),5300);
 }
 await p.evaluate(()=>{const e=document.querySelector('#report-month');e.value='2026-07';e.dispatchEvent(new Event('change',{bubbles:true}))});
 await p.waitForSelector('.report-none');
 await p.evaluate(()=>{App.ui.reportMonth='2026-10';App.render()});
}
await go('admin','reports');
await p.evaluate(()=>{const a=Demo.state.receipts.find(r=>r.paidAt.startsWith('2026-10'));Demo.state.receipts.push({...a,id:'sim-renew',type:'renewal',amountCents:120000});App.render()});
assert.equal(await p.locator('.bar-total').last().innerText(),'6,500.00');
assert.equal(await p.locator('.report-legend b').count(),2);
assert.ok(await p.locator('.renew').last().evaluate(e=>e.offsetHeight>0));
await snap('renewals');
await go('monitor','overview');assert.notEqual(await p.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgb(255, 255, 255)');
assert.deepEqual(errors,[]);console.log('PASS light mini, scan modal, 6 bars, 3 report groups, totals, transaction details, empty month, dark monitor');
}finally{await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
