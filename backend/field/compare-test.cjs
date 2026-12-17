'use strict';
const {chromium,browserOptions}=require('../../tools/test-runtime.cjs');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const dest=path.resolve(process.argv[2]),out=path.resolve(process.argv[3]);
const {launch}=require(path.join(dest,'backend/field/worker.cjs'));
async function run(){
 fs.mkdirSync(out,{recursive:true});
 const gateway=await launch(':memory:','127.0.0.1',()=>{throw Error('禁止读取')});
 let browser;
 try{
  browser=await chromium.launch(browserOptions());
  const desk=await browser.newPage();
  await desk.goto(gateway.local);
  const admin=await desk.locator('a').first().getAttribute('href');
  const demo=pathToFileURL(path.resolve(__dirname,'../../demo/dist/index.html')).href;
  for(const [view,url,width,height,selector] of [['admin',admin,1440,900,'.metric-grid'],['mini',gateway.base+'/mobile',390,844,'.mini-tabbar'],['monitor',gateway.local+'/board',1920,1080,'.mon-map']]){
   for(const original of [true,false]){
    const p=await browser.newPage({viewport:{width,height}});
    p.setDefaultTimeout(7000);
    await p.route('**/*',r=>{
     const u=new URL(r.request().url());
     if(original?u.protocol==='file:':u.origin===new URL(url).origin)return r.continue();
     return r.abort();
    });
    await p.goto(original?demo+'?view='+view:url);
    await p.locator(selector).first().waitFor();
    if(!original){
     assert.doesNotMatch(await p.locator('body').innerText(),/演示|模拟|样例|合成/);
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await p.screenshot({path:path.join(out,view+(original?'-demo':'-field')+'.png')});
    await p.close();
   }
   console.log('PASS',view,width,height);
  }
 }finally{await browser?.close();gateway.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
