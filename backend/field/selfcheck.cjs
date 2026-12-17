'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const root=__dirname;
async function check(){
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
 assert.equal(process.versions.node,manifest.node,'Node 版本不符');
 for(const [file,hash] of Object.entries(manifest.files)){
  const actual=createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex');
  assert.equal(actual,hash,'文件校验失败 '+file);
 }
 console.log('文件校验通过',Object.keys(manifest.files).length);
 const {launch}=require('./backend/field/worker.cjs');
 assert.equal(require('./backend/field/book.json').length,93);
 const tmp=fs.mkdtempSync(path.join(root,'解压目录写入自检-'));
 let s;
 const get=async url=>{
  assert.equal(new URL(url).hostname,'127.0.0.1');
  const r=await fetch(url,{redirect:'error'});
  assert.equal(r.status,200);return r.text();
 };
 try{
  s=await launch(path.join(tmp,'check.sqlite'),undefined,()=>{throw Error('禁止访问设备')});
  assert.match(await get(s.local),/仅本电脑/);
  const res=await fetch(s.local+'/net/127.0.0.1',{method:'POST',redirect:'manual',headers:{Origin:s.local}});
  assert.equal(res.status,303);
  const html=await get(s.local);
  const admin=html.match(/href="(http:\/\/127\.0\.0\.1:\d+\/#\w+)"/)[1];
  const phone=html.match(/href="(http:\/\/127\.0\.0\.1:\d+\/mobile)"/)[1];
  for(const url of [admin,phone,s.local+'/board'])assert.ok((await get(url)).length>100);
  assert.deepEqual(JSON.parse(await get(s.local+'/board-data')),[]);
  const list=await fetch(new URL('/field',admin),{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+admin.split('#')[1]},body:'{"op":"list"}'});
  assert.equal(list.status,200);assert.deepEqual(await list.json(),[]);
  console.log('解压目录写入、临时库、仅本电脑、后台、手机、大屏、空档案检查通过。未测试现场设备。');
 }finally{
  s?.close();
  fs.rmSync(tmp,{recursive:true,force:true});
 }
}
check().catch(e=>{console.error('自检失败',e.message);process.exitCode=1});
