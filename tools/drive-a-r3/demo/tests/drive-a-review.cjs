'use strict';
// Offline browser regression only. The hardware route is intercepted.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium,browserOptions}=require('../../tools/test-runtime.cjs');
const path=require('node:path');
const A=require('../dist/drive-a.js');
function synthetic(){
 const values=[[0x3000,3],[0x8000,0],[0xf100,2],[0xf013,1],[0xf016,1],
  [0xf008,1000],[0xf00a,1000],[0xf00c,1000],[0xf011,400],[0xf012,400],[0xf101,75],[0xf102,380],[0xf103,1500],
  [0xf104,1000],[0xf105,3000],[0xa916,200],[0xa91c,0],[0xa91d,10],[0xa918,6000],[0xf617,100]];
 const lines=['Time,Pass,Address,TX,DelayMs,RX,Status,Raw'];
 const hex=q=>A.hex(q).replaceAll(' ','-');
 for(const pass of [1,2])for(const [a,v] of values){
   const q=A.frame(1,3,a>>8,a&255,0,1),r=A.frame(1,3,2,v>>8,v&255);
   lines.push(['2026-12-15 10:00:'+String(lines.length).padStart(2,'0')+'.000',pass,A.catalog.hex(a),hex(q),25,hex(r),'OK',v].join(','));
 }
 return lines.join('\n');
}
(async()=>{
 const csv=process.env.REVIEW_SAMPLE?fs.readFileSync(process.env.REVIEW_SAMPLE,'utf8').trim():synthetic();
 const xml=fs.readFileSync(path.resolve(__dirname,'../../tools/drive-a-acceptance/A-7.5kW.xml'),'utf8');
 const browser=await chromium.launch(browserOptions());
 try{
  const p=await browser.newPage({viewport:{width:1400,height:1000}});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(6000);
  let requests=0;
  await p.addInitScript(()=>Object.defineProperty(navigator,'serial',{value:undefined}));
  await p.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!=='http://127.0.0.1:4174'||route.request().method()!=='GET')return route.abort();
    if(url.pathname==='/drive-a/template.xml')return route.fulfill({body:xml});
    if(url.pathname==='/drive-a/review-ready')return route.fulfill({body:'COM7-03'});
    const file=path.resolve(__dirname,'../dist','.'+(url.pathname==='/'?'/index.html':url.pathname));
    return fs.existsSync(file)?route.fulfill({path:file}):route.fulfill({status:404});
  });
  await p.route('**/drive-a/read-15',route=>{
    assert.equal(route.request().method(),'POST');requests++;
    const lines=csv.split(/\r?\n/).slice(1);
    const data=requests===1?lines:lines.filter(l=>!l.includes(',F104H,'));
    return route.fulfill({contentType:'text/plain',body:data.join('\n')+'\nEND synthetic.csv\n'});
  });
  await p.goto('http://127.0.0.1:4174/?view=monitor&device=a&panel=review');
  await p.waitForSelector('#da-readall:enabled');
  assert.equal(requests,0);assert.equal(await p.locator('#da-checks tr').count(),15);
  p.on('dialog',d=>d.accept());
  await p.click('#da-readall');
  await p.waitForFunction(()=>document.querySelector('#da-run').textContent.includes('synthetic.csv'));
  assert.match(await p.innerText('#da-badge'),/15 \/ 15.*(70 \/ 88|40 \/ 40|40 \/ 49)/);
  assert.match(await p.innerText('#da-checks'),/目标精度不符/);
  await p.click('#da-dry');
  await p.waitForSelector('#da-simreport:visible');
  assert.match(await p.innerText('#da-run'),/通过 5 \/ 5.*复核 15 \/ 15.*F1-04.*不可下发/);
  assert.equal(await p.isDisabled('#da-dry'),true);
  await p.click('#da-restore');
  await p.click('#da-only');
  assert.equal(await p.locator('#da-checks tr').count(),10);
  await p.uncheck('#da-all');
  assert.equal(await p.isDisabled('#da-dry'),true);
  await p.check('[aria-label="选择 F1-03"]');
  await p.click('#da-dry');
  await p.waitForSelector('#da-simreport:visible');
  assert.match(await p.innerText('#da-run'),/通过 1 \/ 1.*仍有 9 项/);
  assert.equal(await p.locator('#da-checks td:text-is("回读一致")').count(),1);
  await p.click('#da-fixture');
  assert.equal(await p.isDisabled('#da-raw'),true);
  await p.click('#da-dry');
  await p.click('#da-abort');
  await p.waitForFunction(()=>document.querySelector('#da-run').textContent.includes('已取消'));
  await p.click('#da-restore');
  await p.click('#da-dry');
  await p.waitForSelector('#da-simreport:visible');
  assert.match(await p.innerText('#da-run'),/通过 9 \/ 9.*仍有 4 项/);
  assert.equal(requests,1);
  for(const change of [xml.replace('A厂','C厂'),xml.replace('93.33','93.3'),xml.replace('150','151'),
    xml.replace('93.33','93.330000000000001'),xml.replace('unit="Hz"','unit="V"'),xml.replace('<Motor>','<Motor>unexpected')]){
    await p.setInputFiles('#da-xml',{name:'foreign.xml',mimeType:'text/xml',buffer:Buffer.from(change)});
    await p.waitForFunction(()=>document.querySelector('#da-template').textContent.includes('未加载'));
    assert.equal(await p.isVisible('#da-simreport'),false);
    assert.equal(await p.isDisabled('#da-dry'),true);
  }
  await p.setInputFiles('#da-xml',{name:'A.xml',mimeType:'text/xml',buffer:Buffer.from(xml)});
  await p.waitForSelector('#da-dry:enabled');
  await p.click('#da-readall');
  await p.waitForFunction(()=>document.querySelector('#da-run').textContent.includes('未确认 F1-04'));
  assert.match(await p.innerText('#da-badge'),/14 \/ 15/);
  assert.equal(await p.isDisabled('#da-dry'),true);
  await p.click('#da-go');assert.match(await p.innerText('#da-badge'),/0 \/ 15/);
  await p.setViewportSize({width:375,height:800});
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  assert.deepEqual(errors,[]);console.log('PASS monitor review: offline, XML validation, precision, partial run, reset, mobile');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
