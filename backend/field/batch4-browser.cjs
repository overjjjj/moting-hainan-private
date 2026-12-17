'use strict';
const {chromium,browserOptions}=require('../../tools/test-runtime.cjs');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const dir=path.resolve(process.argv[2],'backend/field'),out=path.resolve(process.argv[3]);
const {launch}=require(path.join(dir,'worker.cjs'));
const {restore}=require(path.join(dir,'transfer.cjs'));
const password='{{SECRET_331acfwv}}',techPassword='{{SECRET_8mq8scs3}}';
async function run(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'hn4-'));
 const gateways=[],errors=[];
 let browser;
 async function start(name){
  const file=path.join(tmp,name+'.sqlite');
  const s=await launch(file,'127.0.0.1',()=>{throw Error('禁止串口')});
  gateways.push(s);
  const p=await browser.newPage({viewport:{width:1440,height:900}});
  p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
  await p.goto(s.local);await p.goto(await p.locator('a').first().getAttribute('href'));
  return p;
 }
 const api=(p,op,data={})=>p.evaluate(([op,data])=>api(op,data),[op,data]);
 const nav=async(p,k)=>{await p.click('[data-page='+k+']');await p.locator('#details').waitFor()};
 async function change(p,fields){
  await nav(p,'users');
  for(const [key,v] of Object.entries({...fields,by:'测试',reason:'离线更正'}))await p.fill('[data-op=customer] [name='+key+']',v);
  await p.click('[data-op=customer] button');await p.getByText('已保存',{exact:true}).waitFor();
 }
 async function send(p){
  await nav(p,'backup');await p.fill('#passphrase',password);
  const downloaded=p.waitForEvent('download');await p.click('#mergeExport');
  return (await downloaded).path();
 }
 async function receive(p,source,conflict){
  await nav(p,'backup');await p.fill('#passphrase',password);
  await p.setInputFiles('#mergeFile',source);
  await p.locator('#resolve').waitFor();
  if(conflict){
   await p.selectOption('#resolve [name=address]','local');
   await p.locator('#resolve').scrollIntoViewIfNeeded();
   await p.screenshot({path:path.join(out,'merge-fixture.png')});
  }else assert.equal(await p.locator('#resolve select').count(),0);
  await p.fill('#resolve [name=techLogin]','tech04');
  await p.fill('#resolve [name=techPassword]',techPassword);
  await p.fill('#resolve [name=reason]','核对双方纸质记录');
  await p.click('#resolve button');await p.getByText(/已合并/).waitFor();
 }
 try{
  fs.mkdirSync(out,{recursive:true});
  browser=await chromium.launch(browserOptions());
  const a=await start('A');
  await api(a,'quick',{id:'S4',tenant:'隔离租户',assigned:true,customer:'隔离测试',farm:'测试场',cityCode:'460100',tech:'技术员甲',address:'测试塘',vendor:'C',version:'1.0',confirm:true,serial:'S',name:'隔离测试电机',drive:'D',gateway:'G',station:'1',format:'8N1',baud:'9600',port:'COM8'});
  restore(path.join(tmp,'B.sqlite'),(await api(a,'backup',{password})).blob,password);
  const b=await start('B');
  for(const p of [a,b])await api(p,'techAdd',{name:'技术员甲',login:'tech04',password:techPassword});
  await change(a,{customer:'甲方核对客户',address:'一号塘'});
  await change(b,{farm:'乙方核对养殖场',address:'二号塘'});
  await receive(b,await send(a),true);
  await receive(a,await send(b),false);
  for(const p of [a,b]){
   const d=await api(p,'get',{id:'S4'});
   assert.equal(d.assignment.customer,'甲方核对客户');assert.equal(d.assignment.farm,'乙方核对养殖场');
   assert.equal(d.site.address,'二号塘');assert.equal(d.correction.login,'tech04');
  }
  await nav(a,'permissions');await a.locator('[data-disable]').waitFor();
  await a.locator('[data-disable]').scrollIntoViewIfNeeded();
  await a.screenshot({path:path.join(out,'tech-fixture.png')});
  await a.click('[data-disable]');await a.click('#decision .primary');await a.getByText(/停用\s/).waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS two isolated gateways, encrypted exchange, manual choice, reverse update, technician disable');
 }finally{await browser?.close();for(const g of gateways)g.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
