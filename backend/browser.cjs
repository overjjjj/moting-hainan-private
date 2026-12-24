const {chromium,browserOptions}=require('../tools/test-runtime.cjs');
const {create}=require('./server.cjs'),a=require('node:assert/strict');
(async()=>{
 const app=create({file:':memory:',source:'replay'});
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
 let browser;
 try{
  browser=await chromium.launch(browserOptions());
  for(const [user,key] of [...app.keys].reverse()){
   const page=await browser.newPage({viewport:{width:user==='mini'?390:1320,height:890}});
   page.setDefaultTimeout(5000);
   await page.goto('http://127.0.0.1:'+app.server.address().port+'/#'+key);
   if(user==='mini'){await page.fill('input','PILOT-301');await page.click('button')}
   await page.waitForSelector('#cards strong');
   a.equal(await page.locator('strong').count(),7);
   a.equal(await page.locator('strong').first().innerText(),'509.9');
   a.equal(await page.locator('article').isVisible(),user!=='mini');
   a.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
   if(user==='admin')a.match(await page.innerText('#log'),/扫码查看/);
   if(user!=='mini'){
    a.equal(await page.locator('tbody tr').count(),2);
    await page.selectOption('#sec','180');
    await page.waitForFunction(()=>document.querySelectorAll('tbody tr').length===1);
   }
   console.log(user,'OK');
   await page.close();
  }
 }finally{await browser?.close();app.server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
