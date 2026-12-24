'use strict';
const {chromium,browserOptions}=require('../../tools/test-runtime.cjs');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const dir=path.resolve(process.argv[2],'backend/field'),out=path.resolve(process.argv[3]);
const {launch}=require(path.join(dir,'worker.cjs'));
async function run(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'hn3-'));
 const s=await launch(path.join(tmp,'test.sqlite'),'127.0.0.1',()=>{throw Error('禁止串口')});
 let browser;
 const clock=Date.now;
 try{
  browser=await chromium.launch(browserOptions());fs.mkdirSync(out,{recursive:true});
  const errors=[];
  async function page(width,height){
   const p=await browser.newPage({viewport:{width,height}});
   p.setDefaultTimeout(8000);p.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
   await p.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
   return p;
  }
  const a=await page(1440,900),m=await page(390,844),b=await page(1920,1080);
  const shot=(p,k)=>p.screenshot({path:path.join(out,k+'-fixture.png')});
  await a.goto(s.local);
  const link=await a.locator('a').first().getAttribute('href'),base=new URL(link).origin;
  const api=async(op,x={})=>{
   const r=await fetch(base+'/field',{method:'POST',headers:{Authorization:'Bearer '+link.split('#')[1]},body:JSON.stringify({op,id:'T3',...x})});
   const data=await r.json();assert.ok(r.ok,data.error);return data;
  };
  await api('quick',{tenant:'隔离租户',assigned:true,customer:'隔离测试',farm:'测试场',cityCode:'460100',tech:'测试',address:'测试塘',vendor:'C',version:'1.0',confirm:true,serial:'S',name:'隔离测试电机',drive:'D',gateway:'G',station:'1',format:'8N1',baud:'9600',port:'COM8'});
  await a.goto(link);
  const nav=async k=>{await a.click('[data-page='+k+']');await a.locator('#details').waitFor()};
  const form=async(op,values)=>{
   for(const [k,v] of Object.entries(values)){
    const el=a.locator('[data-op='+op+'] [name='+k+']');
    if(v===true)await el.check();else await el.fill(v);
   }
   await a.click('[data-op='+op+'] button');
   await a.locator('#feedback').filter({hasText:/已保存|已创建/}).waitFor();
  };
  const password='{{SECRET_jfu76pwt}}',login='tenant3',by='测试甲';
  const begin=clock()-50000;
  Date.now=()=>begin;
  await nav('permissions');
  await form('techAdd',{login:'tech01',name:'测试甲',password});
  await form('techAdd',{login:'tech02',name:'测试乙',password});
  await form('grant',{login,password,geo:true,expires:new Date(clock()+86400000).toISOString().slice(0,16)});
  await nav('settings');
  await form('propose',{lat:'19',lon:'110',accuracy:'3',limit:'10',reason:'隔离验证',techLogin:'tech01',techPassword:password,vertices:'18.998,109.998\n18.998,110.002\n19,110.002\n19,110.001\n19.002,110.001\n19.002,109.998'});
  await form('approve',{techLogin:'tech02',techPassword:password});
  for(let i=1;i<=3;i++){
   Date.now=()=>begin+i*15000;
   await api('position',{by,lat:19.002+i*.0005,lon:110,accuracy:3,crs:'WGS84',method:'GNSS',valid:true,seq:String(i),time:Date.now(),ref:'隔离',drive:'D',gateway:'G',ver:1});
  }
  Date.now=clock;
  await nav('settings');await a.locator('figure').scrollIntoViewIfNeeded();await shot(a,'polygon');
  await m.goto(s.base+'/mobile');await m.click('[data-mini=profile]');if(!await m.isVisible('#account'))await m.click('summary');
  await m.fill('[name=login]',login);await m.fill('[name=password]',password);await m.click('#account button');
  await m.locator('.mini-device-card').waitFor();await m.click('[data-mini=messages]');
  await m.locator('[data-mark]').waitFor();await shot(m,'mini');await m.click('[data-mark]');await m.getByText('已读',{exact:true}).waitFor();assert.equal(await m.locator('[data-mark]').count(),0);
  await b.goto(s.local+'/board');await b.locator('.mon-map').waitFor();await b.click('[data-mon-nav=alarms]');await b.locator('[data-mon-alarm-id]').first().waitFor();await shot(b,'monitor');
  const event=(await api('evidence')).events[0];
  assert.ok(event&&!event.recovered);
  await m.click('[data-mini=detail]');await m.getByText(/待确认，未恢复/).waitFor();
  await api('handle',{event:event.id,note:'隔离确认',techLogin:'tech02',techPassword:password});
  await m.getByText(/已确认，未恢复/).waitFor();await shot(m,'mobile-detail');
  await b.getByText(/已确认，待恢复/).first().waitFor();
  await b.locator('[data-mon-alarm-id] [data-mon-detail]').first().click();
  await b.locator('.mp-device-info').first().getByText('越界报警',{exact:true}).waitFor();
  assert.equal(await b.getByText('无新数据',{exact:true}).count(),0);
  await shot(b,'board-detail');
  await nav('reminders');await a.getByText(event.id,{exact:true}).first().waitFor();await shot(a,'event');
  await nav('reports');
  const H=3600000,start=Math.floor(clock()/H)*H-6*H;
  const meter={by,side:'进线',range:'隔离单机',forward:true,unit:'Wh',meter:'隔离表',scale:1,ref:'隔离记录',confirm:true};
  for(const [k,raw] of [[0,1000],[1,2300],[2,3100],[4,5000],[5,5000]])await api('meter',{...meter,time:start+k*H,raw});
  await a.click('#meterForm summary');await a.selectOption('[data-op=meter] [name=side]','进线');
  await form('meter',{meter:meter.meter,by,range:meter.range,forward:true,scale:'1',ref:meter.ref,raw:'5680',confirm:true,time:new Date(start+14*H).toISOString().slice(0,16)});
  await a.getByText('缺整点读数').first().waitFor();await shot(a,'admin');
  await nav('backup');await a.fill('#passphrase',password);
  const download=a.waitForEvent('download');await a.click('[data-transfer=backup]');
  const src=await (await download).path();
  await a.fill('#passphrase',password);await a.click('[data-transfer=restore]');await a.setInputFiles('#packet',src);
  await a.getByText(/已校验并恢复/).waitFor();
  assert.equal(fs.readdirSync(tmp).filter(v=>v.endsWith('.sqlite')).length,2);
  await a.fill('#passphrase',password);
  const bundle=a.waitForEvent('download');await a.click('[data-transfer=sendPack]');
  const payload=await (await bundle).path();
  await a.fill('#passphrase',password);const receipt=a.waitForEvent('download');await a.click('[data-transfer=receive]');await a.setInputFiles('#packet',payload);
  const ack=await (await receipt).path();await a.getByText(/已接收副本/).waitFor();
  await a.click('[data-transfer=ack]');await a.setInputFiles('#packet',ack);await a.getByText(/副本已回执/).waitFor();
  await shot(a,'backup');
  await a.locator('[data-action=brief]').scrollIntoViewIfNeeded();
  await shot(a,'exports');
  for(const action of ['brief','export']){
   const download=a.waitForEvent('download');
   await a.click('[data-action='+action+']');
   await a.fill('#decision input','导出测试员');await a.click('#decision .primary');
   const f=await download;
   const {sha256,...body}=JSON.parse(fs.readFileSync(await f.path(),'utf8'));
   assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(body)).digest('hex'),sha256);
   assert.equal(body.index.A11.越界数,1);
   assert.equal(body.index.A11.确认数,1);
   assert.equal(Object.keys(body.index).length,16);
   if(action==='brief'){
    assert.deepEqual(Object.keys(body).sort(),['index','meta']);
    assert.doesNotMatch(f.suggestedFilename(),/T3/);
    assert.doesNotMatch(JSON.stringify(body),/导出测试员|隔离租户|测试塘|WGS84|T3/);
   }else{
    assert.equal(body.job.id,'T3');assert.equal(body.job.code,undefined);
    assert.equal(body.location.events[0].id,event.id);
   }
   await a.getByText(new RegExp('已生成'+body.meta.scope)).waitFor();
   assert.ok((await api('evidence')).history.some(e=>e.uid===body.meta.uid&&e.sha256===sha256&&e.by==='导出测试员'));
  }
  await nav('logs');
  await a.getByText('生成验收证据',{exact:true}).first().waitFor();
  assert.equal(await a.getByText('生成验收证据',{exact:true}).count(),2);
  await a.locator('#details details').first().locator('summary').click();
  await a.locator('#details details[open] pre').filter({hasText:'sha256'}).waitFor();
  await shot(a,'audit');
  console.log('PASS internal and redacted A01-A16 browser downloads, checksum and audit');
  assert.deepEqual(errors,[]);console.log('PASS login, polygon, alarm, read, dashboard, hourly gaps, download, isolated restore, encrypted transfer, receipt');
 }finally{Date.now=clock;await browser?.close();s.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
