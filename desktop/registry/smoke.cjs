const {_electron}=require('../../tools/test-runtime.cjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const qr=require('jsqr'),png=require('pngjs').PNG;
const dir=path.resolve(process.argv[2]),qa=process.argv.includes('--qa');
const root=path.dirname(dir);
const file=path.join(dir,'resources/app/main.cjs');
const code=fs.readFileSync(file,'utf8');
assert.equal(code.includes('/opt/hainan-registry/check.cjs'),qa);
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
(async()=>{
 const app=await _electron.launch({executablePath:path.join(dir,'海南管理后台.exe'),args:['--user-data-dir='+fs.mkdtempSync(path.join(os.tmpdir(),'registry-'))],env});
 try{
  const page=await app.firstWindow(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(22000);
  const ready=async()=>{await page.waitForSelector('body:not(.busy) #devices button');assert.equal(await page.locator('#notice.error').count(),0,await page.locator('#notice').innerText())};
  const click=t=>page.getByRole('button',{name:t,exact:true}).click();
  const write=(n,v)=>page.fill('[name="'+n+'"]',v);
  const save=async()=>{await page.click('button[type=submit]');await ready()};
  const decode=async()=>{
   await page.waitForSelector('#code[src]');
   const img=png.sync.read(Buffer.from((await page.getAttribute('#code','src')).split(',')[1],'base64'));
   return qr(img.data,img.width,img.height).data;
  };
  await ready();
  assert.equal(await decode(),'PILOT-301');
  if(qa){
   const id='TEST-'+Date.now();
   await page.click('#create');await write('id',id);await write('name','验收电机');await write('kw','3.5');await save();
   const token=await decode();assert.match(token,/^HN1-[a-f0-9]{32}$/);
   await click('设备配置');await write('expires','45');await save();
   await click('通信绑定');await write('gateway',id);await write('topic','qa/status');await save();
   await click('参数模板');await click('＋ 新建模板');await write('manufacturer','离线测试厂');await write('model',id);await save();
   await click('设备配置');await page.selectOption('[name=selected]',{label:'离线测试厂 / '+id+'　V1'});await save();
   await page.reload();await ready();
   await page.locator('[data-id="'+id+'"]').click();
   assert.equal(await decode(),token);assert.equal(await page.inputValue('[name=kw]'),'3.5');
   await click('设备配置');assert.equal(await page.inputValue('[name=expires]'),'45');
   assert.ok((await page.locator('option:checked').innerText()).includes(id));
   await click('通信绑定');assert.equal(await page.inputValue('[name=gateway]'),id);
   console.log('PASS cloud QA edits + reload + stable QR');
  }else{
   await page.setViewportSize({width:1366,height:810});
   await page.screenshot({path:path.join(root,'管理后台.png')});
   for(const tab of ['设备配置','通信绑定','参数模板','变更记录']){
    await click(tab);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   }
  }
  await click('设备二维码');
  const expected=await decode();
  const dest=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'label-')),'code.png');
  await app.evaluate(({session},dest)=>{
   session.defaultSession.once('will-download',(_,item)=>item.setSavePath(dest));
  },dest);
  await page.click('#download');
  for(let i=0;i<50&&!fs.existsSync(dest);i++)await new Promise(r=>setTimeout(r,100));
  const img=png.sync.read(fs.readFileSync(dest));
  assert.equal(qr(img.data,img.width,img.height).data,expected);
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('nav').isVisible(),false);assert.ok(await page.locator('#label img').isVisible());
  if(!qa)fs.writeFileSync(path.join(root,'C-301设备标签.pdf'),await app.evaluate(async({BrowserWindow})=>{
   const pdf=await BrowserWindow.getAllWindows()[0].webContents.printToPDF({pageSize:'A4',printBackground:true});
   return pdf.toString('base64');
  }),'base64');
  assert.deepEqual(errors,[]);console.log('PASS: label, PNG scan, print');
 }finally{await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
