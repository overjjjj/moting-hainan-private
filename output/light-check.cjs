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
await p.evaluate(()=>App.navigate('admin','overview'));
const pages=await p.locator('.nav-btn').evaluateAll(es=>es.map(e=>e.dataset.page));
assert.equal(pages.length,10);
for(const width of [1440,1100,1280]){
await p.setViewportSize({width,height:900});
for(const name of pages){
await p.click('[data-page="'+name+'"]');
const info=await p.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,getComputedStyle(document.body).backgroundColor,...[...document.querySelectorAll('.table-wrap')].map(x=>x.scrollWidth-x.clientWidth)]);
assert.equal(info[1],'rgb(255, 255, 255)');if(info[0]>0||info.slice(2).some(Boolean))console.log(width,name,info);
if(width===1440||width===1100&&['devices','overview','reports'].includes(name))await snap(name+width);
if(width===1440&&name==='overview'){
await p.click('[data-admin=renew]');await p.waitForSelector('.modal-card');await snap('renew');await p.evaluate(()=>App.closeModal());
}
}
}
for(const view of ['mini','monitor']){
await p.evaluate(view=>App.navigate(view),view);
assert.notEqual(await p.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgb(255, 255, 255)');
}
assert.deepEqual(errors,[]);console.log('PASS admin 10 pages, modal, switching to mini and monitor');
}finally{await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
