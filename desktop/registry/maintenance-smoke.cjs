'use strict';
const {_electron}=require('../../tools/test-runtime.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]),work=path.resolve(process.argv[3]),dir=path.join(root,'管理后台');
assert.ok(fs.readFileSync(path.join(dir,'resources/app/main.cjs'),'utf8').includes('const simulation=true;'));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'book-admin-'));
const env={...process.env,USERPROFILE:profile,HOME:profile};delete env.ELECTRON_RUN_AS_NODE;
const stored=()=>JSON.parse(fs.readFileSync(path.join(profile,'fault-library.json'),'utf8'));
async function run(second){
 const app=await _electron.launch({executablePath:path.join(dir,'海南管理后台.exe'),args:['--user-data-dir='+profile],env,timeout:120000});
 try{
  const p=await app.firstWindow({timeout:60000});p.setDefaultTimeout(6000);
  p.on('pageerror',e=>console.error(e.message));p.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,300))});
  await p.setViewportSize({width:1366,height:835});
  const fill=(name,v)=>p.fill('[name="'+name+'"]',v);
  const ready=()=>p.waitForSelector('body:not(.busy) #manual');
  const upload=async file=>{
   await p.setInputFiles('#xlsx',file);
   await p.waitForSelector('#commit,#notice.error');
   if(!await p.locator('#commit').count())throw Error(await p.innerText('#notice'));
  };
  await ready();
  if(second){
   await fill('search','0FAB');assert.match(await p.innerText('#results'),/手工编辑/);
   await upload(path.join(work,'valid.xlsx'));assert.ok(await p.isDisabled('#commit'));
   assert.match(await p.innerText('#body'),/不变 3/);
   console.log('PASS restart, repeat import, backup');return;
  }
  await p.screenshot({path:path.join(root,'故障知识库.png')});
  const target=path.join(profile,'template.xlsx');
  await app.evaluate(({session},dest)=>{session.defaultSession.once('will-download',(_,item)=>item.setSavePath(dest))},target);
  await p.click('a[download]');
  for(let i=0;i<80&&!fs.existsSync(target);i++)await new Promise(r=>setTimeout(r,100));
  assert.ok(fs.readFileSync(target).equals(fs.readFileSync(path.join(root,'故障导入模板.xlsx'))));
  await p.setInputFiles('#xlsx',target);await p.waitForSelector('#notice.error');
  assert.match(await p.innerText('#notice'),/第 6 行/);
  console.log('PASS download and parse empty template');
  await p.click('#addFault');
  await fill('code','0fab');await fill('title','手工新增');await fill('source','离线验收');
  await fill('cause','样本');await p.click('#faultForm [type=submit]');await ready();
  assert.equal(stored().book.length,94);
  await p.click('#results button');
  await fill('title','手工编辑');await p.click('#faultForm [type=submit]');await ready();
  assert.equal(stored().book.length,94);
  await p.click('#addFault');await fill('code','0FAB');await fill('title','重复');await fill('source','测试');
  await p.click('#faultForm [type=submit]');await p.waitForSelector('#notice.error');
  assert.match(await p.innerText('#notice'),/已存在/);
  p.once('dialog',d=>d.accept());await p.click('#back');
  await upload(path.join(work,'invalid.xlsx'));
  assert.ok(await p.isDisabled('#commit'));assert.match(await p.innerText('#body'),/错误 3/);
  await p.click('#cancelImport');
  await upload(path.join(work,'valid.xlsx'));
  assert.match(await p.innerText('#body'),/新增 2\s+更新 1/);
  await p.screenshot({path:path.join(root,'导入预览.png')});
  await p.click('#cancelImport');assert.equal(stored().history.length,2);
  await upload(path.join(work,'valid.xlsx'));await p.click('#commit');await ready();
  assert.equal(stored().book.length,96);assert.equal(stored().history.length,3);
  assert.ok(fs.existsSync(path.join(profile,'fault-library.json.bak')));
  console.log('PASS add, edit, duplicate, reject formula/numeric/duplicate, cancel, atomic import');
 }finally{await app.close()}
}
run(false).then(()=>run(true)).catch(e=>{console.error(e);process.exitCode=1});
