'use strict';
const {chromium,browserOptions}=require('../../tools/test-runtime.cjs');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const dir=path.resolve(process.argv[2],'backend/field'),out=path.resolve(process.argv[3]);
const {launch}=require(path.join(dir,'worker.cjs'));
async function run(){
 const clock=Date.now;
 const s=await launch(':memory:','127.0.0.1',()=>{throw Error('禁止读设备')});
 let browser;
 try{
  browser=await chromium.launch(browserOptions());fs.mkdirSync(out,{recursive:true});
  const errors=[];
  async function page(width,height){
   const p=await browser.newPage({viewport:{width,height},acceptDownloads:true});
   p.setDefaultTimeout(9000);p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
   await p.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
   return p;
  }
  const a=await page(1440,900),m=await page(390,844),b=await page(1920,1080);
  const shot=async(p,k)=>{
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),k);
   await p.screenshot({path:path.join(out,k+'-fixture.png')});
  };
  await a.goto(s.local);
  const link=await a.locator('a').first().getAttribute('href'),base=new URL(link).origin,id='A17';
  const api=async(op,x={})=>{
   const r=await fetch(base+'/field',{method:'POST',headers:{Authorization:'Bearer '+link.split('#')[1]},body:JSON.stringify({op,id,...x})});
   const data=await r.json();assert.ok(r.ok,data.error);return data;
  };
  const start=Date.parse('2024-12-31T00:00:00+08:00'),H=3600000;
  Date.now=()=>start;
  const tenant='隔离租户';
  await api('quick',{tenant,assigned:true,customer:'本机测试',farm:'隔离场',cityCode:'460100',tech:'甲',address:'测试塘',vendor:'C',version:'1.0',confirm:true,serial:'S',name:'A17 隔离测试电机',drive:'D',gateway:'G',station:'1',format:'8N1',baud:'9600'});
  const grant=await api('grant',{tenant,expires:start+48*H});
  if(process.argv.includes('--power')){
   await require('./power-browser.cjs')({a,b,m,api,base,link,s,id,start,H,grant,shot,out});assert.deepEqual(errors,[]);return;
  }
  Date.now=()=>start+36*H;
  await a.goto(link);await a.click('[data-page=reports]');
  await a.locator('[data-energy-total]').filter({hasText:'未核表'}).waitFor();await shot(a,'01-empty');
  for(let i=0;i<=36;i++)await api('meter',{by:'隔离',unit:'Wh',side:'进线',range:'A17 单机',forward:true,meter:'TEST',scale:1,ref:'隔离表照'+i,confirm:true,time:start+i*H,raw:1200400+i*4000});
  await a.click('[data-action=refresh]');await a.getByText(/48.000 度.*12\/12/).first().waitFor();
  await a.locator('[name=period]').selectOption('rolling');
  await a.locator('[data-energy-total]').filter({hasText:'96.000 度'}).waitFor();
  await shot(a,'02-admin');
  const download=a.waitForEvent('download');await a.click('#saveEnergy');
  const json=await download;await json.saveAs(path.join(out,'full.json'));
  const excel=a.waitForEvent('download');await a.click('#saveExcel');await (await excel).saveAs(path.join(out,'full.xlsx'));
  const data=JSON.parse(fs.readFileSync(await json.path(),'utf8'));
  assert.equal(data.today.total,48);assert.equal(data.last24.total,96);assert.equal(data.selected.average,4);assert.equal(data.rows[0].readings[0].raw,1248400);
  await m.goto(s.base+'/mobile');await m.click('.entry [data-mini=profile]');await m.fill('#login input',grant.key);await m.click('#login button');await m.click('.mini-device-card');
  await m.click('[data-mini=energy]');await m.locator('[data-energy-total]').filter({hasText:'48.000'}).waitFor();await shot(m,'03-mobile');
  await b.goto(s.local+'/board');await b.click('#energySwitch');await b.getByText(/48.000 度/).first().waitFor();await b.getByText(/96.000 度/).first().waitFor();await shot(b,'04-board');
  await b.click('[data-mon-nav=region]');await b.locator('[data-mon-card]').first().waitFor();await shot(b,'05-region');
  await b.locator('[data-mon-card]').first().click();await b.click('#energyTab');
  await b.locator('#energyChart').filter({hasText:'48.000'}).waitFor();await shot(b,'06-detail');
  await b.click('[data-mp-tab=live]');await b.locator('.mp-live-table').waitFor();
  await api('revoke',{grant:grant.uid});await m.getByText(/访问失败/).waitFor();assert.equal(await m.locator('#energyView').count(),0);
  assert.deepEqual(errors,[]);console.log('PASS 48 kWh, 4 kWh/h, admin export / mobile / region / board / revocation');
 }finally{Date.now=clock;await browser?.close();s.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
