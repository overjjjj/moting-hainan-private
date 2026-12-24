'use strict';
const { _electron }=require('../../tools/test-runtime.cjs');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const assert=require('node:assert/strict');
const dir=path.resolve(process.argv[2]);
const live=process.argv.includes('--live');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'hn-display-'));
const env={...process.env};
delete env.ELECTRON_RUN_AS_NODE;
if(!live)env.USERPROFILE=env.HOME=profile;
(async()=>{
 const app=await _electron.launch({executablePath:path.join(dir,'海南电机监控.exe'),args:['--user-data-dir='+profile],env});
 try{
  const p=await app.firstWindow(),errors=[];
  p.on('pageerror',err=>errors.push(err.message));
  await p.waitForSelector('#state');
  const show=()=>p.evaluate(()=>['state','bus','out','stamp','points'].map(id=>document.getElementById(id).textContent));
  if(live){
   await p.waitForFunction(()=>document.querySelector('#state').textContent!=='正在连接云端…');
   console.log(await show());
   await p.waitForFunction(()=>document.querySelector('#points').textContent.includes('3 个样本'),null,{timeout:16000});
   console.log(await show());
   assert.equal((await show())[0],'收到电压上报');
  }else{
   await p.waitForFunction(()=>document.querySelector('#state').textContent.includes('缺少'),null,{timeout:4000});
   assert.equal((await show())[1],'—');
   await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.send('reading',
     {title:'离线样本',bus:'502.3',out:'0',stamp:'离线测试',received:12345,expires:Date.now()+1200}));
   await p.getByText('502.3',{exact:true}).waitFor();
   await p.getByText('数据已过期').waitFor({timeout:3500});
   assert.deepEqual((await show()).slice(1,3),['—','—']);
   await app.evaluate(({BrowserWindow})=>{
    const web=BrowserWindow.getAllWindows()[0].webContents;
    web.send('reading',{title:'离线样本',bus:'504.2',out:'1',stamp:'离线测试',received:14567,expires:Date.now()+30000});
    web.send('reading',{title:'云端连接中断，10 秒后重试'});
   });
   await p.getByText('云端连接中断，10 秒后重试').waitFor({timeout:2500});
   assert.deepEqual((await show()).slice(1,3),['—','—']);
   console.log('PASS missing key / expiry');
  }
  for(const [width,height] of [[960,600],[1366,700],[1440,900],[1920,1080]]){
   await p.setViewportSize({width,height});
   const layout=await p.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.scrollHeight,document.querySelector('footer').getBoundingClientRect().bottom,...['header','.headline','.meter','aside','.plot','footer'].map(s=>document.querySelector(s).offsetHeight)]);
   console.log(width,height,layout);
   if(live&&width===1366)await p.screenshot({path:path.resolve(dir,'../电脑监控验收.png'),fullPage:true});
   assert.ok(layout[0]<=width&&layout[2]<=height);
  }
  assert.deepEqual(errors,[]);
 }finally{await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
