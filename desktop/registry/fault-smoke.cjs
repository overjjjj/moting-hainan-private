const {_electron}=require('../../tools/test-runtime.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]),dir=path.join(root,'管理后台');
assert.ok(fs.readFileSync(path.join(dir,'resources/app/main.cjs'),'utf8').includes('const simulation=true;'));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'fault-book-'));
const env={...process.env,USERPROFILE:profile,HOME:profile};delete env.ELECTRON_RUN_AS_NODE;
(async()=>{
 const app=await _electron.launch({executablePath:path.join(dir,'海南管理后台.exe'),args:['--user-data-dir='+profile],env,timeout:150000});
 try{
  const p=await app.firstWindow({timeout:90000});
  await p.setViewportSize({width:1366,height:835});
  await p.waitForSelector('#manual');
  const search=p.locator('[name=search]');
  for(const [v,n] of [['A',38],['C',50],['B',5]]){
   await p.selectOption('[name=vendor]',v);
   assert.equal(await p.locator('tbody tr').count(),n);
  }
  await p.screenshot({path:path.join(root,'故障知识库.png')});
  await search.fill('A.46');assert.ok((await p.innerText('#results')).includes('零点检测超时'));
  await p.selectOption('[name=vendor]','C');await search.fill('0063');
  assert.ok((await p.innerText('#results')).includes('未收录'));
  await p.click('[data-page="7"]');
  assert.ok((await p.innerText('#body')).includes('共 2 次'));
  await p.screenshot({path:path.join(root,'故障事件.png')});
  console.log('PASS admin filter, source, search and events');
  const doc=path.join(root,'厂家故障资料确认单.html');
  if(fs.existsSync(doc)){
   await app.evaluate(async({BrowserWindow},file)=>BrowserWindow.getAllWindows()[0].loadFile(file),doc);
   for(const [name,range] of [['厂家故障资料确认单','1-3'],['A厂-PFC25M','1'],['B厂-北京伺服驱动器','2'],['C厂-ISF100B','3']]){
    const pdf=await app.evaluate(async({BrowserWindow},pageRanges)=>(await BrowserWindow.getAllWindows()[0].webContents.printToPDF({printBackground:true,pageSize:'A4',pageRanges,preferCSSPageSize:true})).toString('base64'),range);
    fs.writeFileSync(path.join(root,name+'.pdf'),pdf,'base64');
   }
  }
 }finally{await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
