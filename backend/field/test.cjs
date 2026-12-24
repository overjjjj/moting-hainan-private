'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const dest=path.resolve(process.argv[2]),dir=path.join(dest,'backend/field');
const {parse,requests}=require(path.join(dir,'serial.cjs'));
const {start,qr,main}=require(path.join(dir,'server.cjs'));
const {chromium,browserOptions}=require('../../tools/test-runtime.cjs');
const png=require('pngjs').PNG,decode=require('jsqr');
const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'field-test-')),'check.sqlite');
const replies='01-03-0E-00-00-13-EB-00-00-00-00-00-00-00-00-00-00-58-09\n01-03-02-00-03-F8-45\n01-03-02-00-63-F8-6D';
async function run(){
 assert.deepEqual(requests(1).map(r=>r.toString('hex')),['0103100100075108','0103300000018b0a','010380000001adca']);
 assert.equal(parse(replies,1).values.bus,509.9);
 assert.throws(()=>parse(replies,2));assert.throws(()=>parse(replies.slice(0,-2)+'00',1));
 let count=0;
 const read=async()=>{if(++count===2)throw Error('测试断线');return parse(replies,1)};
 let srv=await start('127.0.0.1',file,read);
 const call=async(op,x={},auth=srv.url.split('#')[1])=>{
  const r=await fetch(srv.base+'/field',{method:'POST',headers:{authorization:'Bearer '+auth},body:JSON.stringify({op,...x})});
  return [r.status,await r.json()];
 };
 let browser,p;
 try{
  assert.equal((await call('list',{},'bad'))[0],403);
  const profile={id:'C-301',mode:'site',name:'一号塘',maker:'测试',tech:'测试员',model:'M1',serial:'SN1',kw:'3',volts:'380',amps:'6'};
  const b={drive:'D1',gateway:'G1',station:'1',format:'8N1',baud:'9600'};
  const id=profile.id;
  assert.equal((await call('new',profile))[0],200);
  assert.equal((await call('new',profile))[0],400);
  assert.equal((await call('bind',{...b,id,ver:1}))[0],200);
  assert.equal((await call('read',{id,ver:1}))[0],400);
  assert.equal((await call('control',{id,ver:2,cmd:'start',confirm:true}))[0],403);
  const r=(await call('read',{id,ver:2}))[1];assert.equal(r.reading.fault.kind,'unknown');
  assert.equal((await call('bind',{...b,id,ver:2}))[0],400);
  assert.equal((await call('read',{id,ver:3}))[1].reading,undefined);
  assert.equal((await call('new',{...profile,id:'C-302',serial:'SN2'}))[0],200);
  assert.equal((await call('bind',{...b,id:'C-302',ver:1}))[0],400);
  assert.equal(count,2);
  console.log('PASS access, role boundary, frames, CRC, unknown 99, disconnect, stale edit, one gateway');
  browser=await chromium.launch(browserOptions());
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true});
  const errors=[];p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
  await ctx.route('**/*',route=>route.request().url().startsWith('http://127.0.0.1:')?route.continue():route.abort());
  const decodeSvg=async content=>{
   const tab=await ctx.newPage();await tab.setContent('<div style="width:310px">'+content+'</div>');
   const img=await tab.locator('svg').screenshot();await tab.close();const px=png.sync.read(img);
   return {value:decode(px.data,px.width,px.height).data,img};
  };
  const launcher=await main(file,false);
  try{
   await p.goto(launcher.url);
   await p.getByText('仅本电脑查看').click();
   const href=await p.locator('a').getAttribute('href');
   assert.equal((await decodeSvg(await p.locator('svg').evaluate(e=>e.outerHTML))).value,href);
   await p.goto(href);await p.goto(href.split('#')[0]+'archive');await p.waitForSelector('#siteNew');
   await p.click('[data-open="1"]');await p.click('#edit');await p.click('#s2');await p.waitForSelector('#read');assert.equal(await p.locator('#exclusive').count(),0);
   await p.click('#s3');await p.getByText(/现场写入锁定/).waitFor();
   assert.equal(await p.locator('#start,#stop,#speedBtn').count(),0);
   console.log('PASS launcher, QR login, site control lock');
  }finally{await launcher.close()}
  for(const op of ['new','quick','control','trial','scene']){
   assert.equal((await call(op,{mode:'demo',id:'SIM-301'}))[0],403);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS demo entries rejected');
 }catch(e){if(p)console.error((await p.locator('body').innerText()).slice(0,350));throw e}
 finally{if(browser)await browser.close();srv.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
