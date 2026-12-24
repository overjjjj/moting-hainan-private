'use strict';
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const dest=path.resolve(process.argv[2]);
const {launch}=require(path.join(dest,'backend/field/worker.cjs'));
const {chromium,browserOptions}=require('../../tools/test-runtime.cjs');
const png=require('pngjs').PNG,decode=require('jsqr');
async function run(){
 let calls=0;
 const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'work-test-')),'worker.sqlite');
 const s=await launch(file,'127.0.0.1',async()=>{calls++;return {time:Date.now(),values:{state:3,fault:99}}});
 let browser;
 try{
  browser=await chromium.launch(browserOptions());
  const pc=await browser.newPage();pc.setDefaultTimeout(4500);await pc.goto(s.local);
  const code=async()=>{
   const img=png.sync.read(await pc.locator('svg').screenshot());
   return decode(img.data,img.width,img.height).data;
  };
  assert.equal((await fetch(s.local+'/demo',{method:'POST',headers:{Origin:s.local}})).status,403);
  const call=async(url,op,x={},route='/work')=>{
   const [base,key]=url.split('#');
   const r=await fetch(new URL(route,base),{method:'POST',headers:{authorization:'Bearer '+key},body:JSON.stringify({op,...x})});
   return [r.status,r.status===404?{}:await r.json()];
  };
  const admin=await pc.locator('a').first().getAttribute('href');
  const db=async(op,x)=>{const [status,r]=await call(admin,op,x,'/field');assert.equal(status,200);return r};
  assert.deepEqual(await db('list'),[]);
  const id='TEST01';
  await db('new',{id,mode:'site',name:'Test',maker:'X',model:'X',tech:'A',serial:'S',kw:3,volts:380,amps:5});
  await db('bind',{id,ver:1,drive:'D',gateway:'G',format:'8N1',baud:'9600',station:'1'});
  await db('site',{id,ver:2,address:'TEST',lat:'',lon:''});
  await pc.reload();await pc.check('[name=soleMaster]');await pc.locator('form[action*="TEST01"] button').click();
  const url=await code();
  assert.equal((await call(url,'control',{ver:3}))[0],403);
  assert.equal((await call(url,'list',{},'/field'))[0],404);
  await pc.check('[name=soleMaster]');await pc.locator('form[action*="TEST01"] button').click();
  const site=await code();assert.equal((await call(url,'get'))[0],403);
  const r=(await call(site,'detect',{ver:3}))[1];assert.ok(!r.checked&&r.issue);
  assert.equal((await call(site,'detect',{ver:3}))[0],400);
  assert.equal((await call(site,'finish',{ver:4}))[0],400);assert.equal(calls,1);
  console.log('PASS task rotation, stale version rejection, reject unverified reading');
 }finally{await browser?.close();s.close()}
}
run().catch(e=>{console.error(e.message.replace(/#[a-f0-9]{40,}/g,'#...'),e.stack.split('\n').filter(x=>x.includes('worker-test.cjs')).slice(-2));process.exitCode=1});
