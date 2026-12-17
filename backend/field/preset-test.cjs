'use strict';
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const dest=path.resolve(process.argv[2]),dir=path.join(dest,'backend/field');
const {start}=require(path.join(dir,'server.cjs'));
const {chromium,browserOptions}=require('../../tools/test-runtime.cjs');
async function run(){
 let browser,reads=0;
 const s=await start('127.0.0.1',path.join(fs.mkdtempSync(path.join(os.tmpdir(),'preset-')),'t.sqlite'),async()=>{reads++});
 const call=async(op,x={})=>{
  const r=await fetch(s.base+'/field',{method:'POST',headers:{authorization:'Bearer '+s.url.split('#')[1]},body:JSON.stringify({op,...x})});
  return [r.status,await r.json()];
 };
 try{
  browser=await chromium.launch(browserOptions());
  const p=await browser.newPage();p.setDefaultTimeout(4000);
  p.on('pageerror',err=>console.log(err.message));
  await p.goto(s.url.replace('/#','/archive#'));
  for(const vendor of ['C','A','B']){
   await p.waitForSelector('#form');await p.selectOption('[name=vendor]',vendor);
   assert.equal(await p.locator('#sample,[name=mode],#demoNew').count(),0);
   if(vendor==='C'){
    await p.setInputFiles('#match',{name:'bad.xml',mimeType:'text/xml',buffer:Buffer.from('<bad/>')});
    await p.getByText(/文件与两份/).waitFor();
    await p.setInputFiles('#match',path.join(dir,'profiles/ISF100B-7.5kW-A9.xml'));
    await p.getByText(/已匹配 XML 1.1/).waitFor();
    await p.fill('[name=port]','COM7');
    assert.equal(await p.inputValue('[name=version]'),'1.1');
    const download=p.waitForEvent('download');await p.click('#download');
    assert.deepEqual(fs.readFileSync(await (await download).path()),fs.readFileSync(path.join(dir,'profiles/ISF100B-7.5kW-A9.xml')));
   }else assert.ok(await p.isHidden('#xml'));
   for(const [k,v] of Object.entries({customer:'客户',tenant:'租户',farm:'基地',name:'增氧机',serial:vendor+'1234',drive:vendor+'D',gateway:vendor+'G',tech:'测试员',address:'一号塘'}))await p.fill('[name='+k+']',v);
   await p.check('#confirm');
   if(vendor==='C')await p.screenshot({path:path.join(os.tmpdir(),'hn-test-profile.png'),fullPage:true});
   await p.click('#form .primary');await p.waitForSelector('#export');
   const id=(await call('list'))[1][0].id;
   const d=(await call('get',{id}))[1];assert.equal(d.template.vendor,vendor);assert.equal(d.p.hz,93.33);
   if(vendor==='C')assert.equal(d.template.xml.version,'1.1');
   else{
    assert.equal(d.template.xml,undefined);
    assert.equal((await call('read',{id,ver:1,exclusive:true}))[0],400);
   }
   await p.click('#tab5');
   await p.waitForSelector('#history .row');
   await p.click('#tab0');
   if(vendor==='C')await p.screenshot({path:path.join(os.tmpdir(),'hn-test-job.png'),fullPage:true});
   await p.click('#back');await p.waitForSelector('#form');
  }
  assert.equal(reads,0);console.log('PASS ABC, C XML recognition / rejection / export, stored snapshot, AB serial block');
 }finally{await browser?.close();s.close()}
}
run().catch(e=>{console.error(e.message.slice(0,350));process.exitCode=1});
