const {_electron}=require('../../tools/test-runtime.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const jsqr=require('jsqr'),{PNG}=require('pngjs');
const root=path.resolve(process.argv[2]),dir=path.join(root,'电脑监控'),mini=path.join(root,'微信小程序');
const entry=path.join(dir,'resources/app/main.cjs');
assert.ok(fs.readFileSync(entry,'utf8').includes('const simulation=true;'));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'offline-motor-'));
const env={...process.env,USERPROFILE:profile,HOME:profile};delete env.ELECTRON_RUN_AS_NODE;
async function run(){
 global.window=global;
 const {wxmlToJs,wxssToJs}=require('miniprogram-compiler');
 const draw=new Function('global',wxmlToJs(mini))({})('pages/status/index.wxml');
 assert.ok(wxssToJs(mini));
 let phone,token;
 global.Page=obj=>phone=obj;global.wx={scanCode:cb=>cb.success({result:token})};
 require(path.join(mini,'pages/status/index.js'));
 phone.setData=data=>Object.assign(phone.data,data);
 phone.onShow();
 const app=await _electron.launch({executablePath:path.join(dir,'海南电机监控.exe'),args:['--user-data-dir='+profile],env,timeout:150000});
 try{
  const p=await app.firstWindow();p.setDefaultTimeout(5000);
  await p.setViewportSize({width:1366,height:810});
  const cases=process.argv.includes('--faults')?
   [['A-101','500.0','驱动器过载'],['B-201','501.0','轴控制报警'],['C-301','502.0','电机过载'],['C-302','503.0','未收录'],['A-101','500.0','驱动器过载']]:
   [['C-301','505.3'],['C-302','505.8'],['C-301','505.3']];
  for(const [id,bus,title] of cases){
   await p.selectOption('#motor',id);
   await p.getByText(bus,{exact:true}).waitFor();
   await p.waitForFunction(()=>document.querySelector('#qr').getContext('2d').getImageData(0,0,1,1).data[3]===255);
   const png=await p.evaluate(()=>document.querySelector('#qr').toDataURL().split(',')[1]);
   const img=PNG.sync.read(Buffer.from(png,'base64'));
   token=jsqr(img.data,img.width,img.height).data;
   phone.scan();
   assert.equal(phone.data.device,id);assert.equal(phone.data.reading.bus,bus);
   const page=JSON.stringify(draw(phone.data));
   assert.ok(page.includes(id)&&page.includes(bus)&&page.includes('离线模拟'));
   if(title){
    assert.ok(page.includes(title)&&!page.includes('A.46'));
    assert.ok((await p.innerText('#faults')).includes(title));
    assert.equal(phone.data.reading.faults.length,id==='A-101'?2:1);
    if(id==='A-101')assert.ok(page.includes('通信无异常')&&(await p.innerText('#faults')).includes('通信无异常'));
   }
   assert.equal(await p.innerText('#label'),id);
   assert.ok((await p.innerText('#range')).includes('最低 '+bus+' V　　　 最高 '+bus+' V'));
   fs.writeFileSync(path.join(root,id+'-模拟码.png'),Buffer.from(png,'base64'));
   await p.screenshot({path:path.join(root,id+'-大屏.png')});
   console.log('PASS',id,bus,'QR -> scan -> compiled WXML');
  }
  for(const [width,height] of [[960,640],[1366,700],[1920,1080]]){
   await p.setViewportSize({width,height});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('footer').getBoundingClientRect().bottom<=innerHeight));
  }
 }finally{phone.onUnload();await app.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
