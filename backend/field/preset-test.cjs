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
    assert.equal(await p.locator('[name=port]').count(),0);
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
   if(vendor==='A'){
    const records=path.resolve(__dirname,'../../tools/drive-a-r3/docs/drive-a-records');
    await p.click('#tab6');
    const report=p.locator('#review section');
    await p.setInputFiles('#aFile',path.join(records,'read/COM7-review.csv'));
    await report.getByText(/有效报文 70 \/ 88/).waitFor();
    const rows=report.locator('tr:has(td)');
    assert.equal(await rows.count(),15);
    assert.equal(await rows.filter({hasText:'倍率待核'}).count(),3);
    assert.equal(await rows.filter({hasText:'目标精度不符'}).count(),1);
    assert.equal(await rows.filter({hasText:'一致'}).count(),4);
    assert.equal(await rows.filter({hasText:'差异'}).count(),7);
    if(process.env.HN_A_SCREEN)await p.screenshot({path:process.env.HN_A_SCREEN,fullPage:true});
    await p.setInputFiles('#aFile',path.join(records,'F0-18/20261216-003614-158-COM7-读取.csv'));
    await report.getByText(/稳定读数 15 \/ 15.*0033H/).waitFor();
    assert.match(await rows.filter({hasText:'F0-17'}).innerText(),/10 s.*一致/);
    assert.match(await rows.filter({hasText:'F0-18'}).innerText(),/40 s.*差异/);
    await p.setInputFiles('#aFile',path.join(records,'monitor/COM7-report.csv'));
    await report.getByText(/请使用按时间排列/).waitFor();
    assert.equal(await rows.count(),0);
    const after=(await call('get',{id}))[1];
    assert.deepEqual(after,{...d,serverTime:after.serverTime});
   }
   await p.click('#tab5');
   await p.waitForSelector('#history .row');
   await p.click('#tab0');
   if(vendor==='C')await p.screenshot({path:path.join(os.tmpdir(),'hn-test-job.png'),fullPage:true});
   await p.click('#back');await p.waitForSelector('#form');
  }
  await p.fill('[name=customer]','同场客户');
  await p.check('#sameTenant');
  await p.fill('[name=customer]','同场客户甲');
  assert.equal(await p.inputValue('[name=tenant]'),'同场客户甲');
  for(const [k,v] of Object.entries({farm:'二场',tech:'陈工',address:'二塘',serial:'M191',drive:'D191',gateway:'G191'}))await p.fill('[name='+k+']',v);
  await p.check('#confirm');await p.click('#form .primary');
  await p.waitForSelector('#sameSite');
  const first=(await call('list'))[1][0];
  assert.equal(first.name,'M191');
  await p.click('#sameSite');
  for(const [k,v] of Object.entries({customer:'同场客户甲',tenant:'同场客户甲',farm:'二场',tech:'陈工',address:'二塘',id:'',serial:'',drive:'',gateway:'',name:''}))assert.equal(await p.inputValue('[name='+k+']'),v);
  assert.ok(!await p.isChecked('#confirm'));
  for(const [k,v] of Object.entries({serial:'M192',drive:'D192',gateway:'G192'}))await p.fill('[name='+k+']',v);
  await p.screenshot({path:path.join(os.tmpdir(),'hn-quick19.png'),fullPage:true});
  await p.check('#confirm');await p.click('#form .primary');await p.waitForSelector('#sameSite');
  const second=(await call('list'))[1][0];
  assert.notEqual(first.id,second.id);assert.equal(second.name,'M192');
  console.log('PASS linked tenant, same farm, unique identifiers, automatic name and platform ID');
  assert.equal(reads,0);console.log('PASS ABC, C XML recognition / rejection / export, stored snapshot, AB serial block');
 }finally{await browser?.close();s.close()}
}
run().catch(e=>{console.error(e.message.slice(0,350));process.exitCode=1});
