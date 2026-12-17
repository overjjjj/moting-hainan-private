'use strict';
const {chromium,browserOptions}=require('../../tools/test-runtime.cjs');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch(browserOptions());
 try{
  const page=await browser.newPage();
  await page.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.abort());
  await page.goto(require('node:url').pathToFileURL(path.resolve(process.argv[2],'现场验收表.html')).href);
  assert.equal(await page.locator('section').count(),3);
  assert.equal(await page.locator('tbody b').count(),16);
  const out=path.resolve(process.argv[3]);fs.mkdirSync(out,{recursive:true});
  const pdf=await page.pdf({path:path.join(out,'A01-A16待现场验收表.pdf'),preferCSSPageSize:true,printBackground:true});
  const pages=pdf.toString('latin1').match(/\/Type\s*\/Page\b/g).length;
  assert.equal(pages,3);
  console.log('PASS A4 print 3 pages, 16 items');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
