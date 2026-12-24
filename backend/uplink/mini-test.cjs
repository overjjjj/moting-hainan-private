const assert=require('node:assert/strict'),test=require('node:test');
const {present,replay}=require('../../miniprogram/status');
const fresh={device_id:'C-301',source:'public-mqtt',verified:false,received:1000,server_time:2000,
 status:'unverified',values:{bus:505.3,out:0}};
test('replay, new, stale, missing and incorrect sources',()=>{
 assert.equal(present(replay,true).stamp,'2026-12-14 19:38:48');
 assert.equal(present(fresh,false).output,'0');
 assert.equal(present(fresh,false).rows.length,0);
 assert.equal(present({...fresh,server_time:31000},false).bus,'—');
 assert.equal(present({...fresh,status:'waiting',received:null},false).bus,'—');
 for(const data of [replay,{...fresh,received:9999},{...fresh,device_id:'C-302'},{...fresh,source:'local-test'}])
  assert.throws(()=>present(data,false));
});
function page(origin){
 const file=require.resolve('../../miniprogram/pages/status/index');
 delete require.cache[file];
 require('../../miniprogram/config').origin=origin;
 let app;
 global.Page=obj=>{app=obj};
 global.wx={scanCode:cb=>{app.scanResult=cb},request:cb=>{app.req=cb;return {abort(){cb.fail()}}}};
 require(file);
 app.setData=data=>Object.assign(app.data,data);
 app.onShow();
 return app;
}
test('offline scan cannot return history, explicit preview and camera cancel',()=>{
 const p=page('');
 p.scan();p.scanResult.success({result:'PILOT-301'});
 assert.equal(p.data.reading,null);assert.equal(p.data.history,false);
 assert.ok(p.data.message.includes('未接通'));
 p.preview();assert.equal(p.data.reading,null);
 p.scan();p.scanResult.fail({errMsg:'cancel'});
 p.preview();p.onHide();p.onShow();
 assert.equal(p.data.reading.bus,'509.9');
 p.scan();p.scanResult.fail({errMsg:'scanCode:fail cancel'});
 assert.equal(p.data.reading,null);assert.equal(p.data.message,'已取消扫码');
 assert.equal(p.req,undefined);
});
test('registry codes never show pilot telemetry or history',()=>{
 const result='HN1-'+'a'.repeat(32);
 const offline=page('');
 offline.scan();offline.scanResult.success({result});offline.preview();
 assert.equal(offline.data.registered,true);assert.equal(offline.data.reading,null);
 const p=page('https://example.invalid');
 try{
  p.scan();p.scanResult.success({result});
  p.req.success({statusCode:200,data:fresh});assert.equal(p.data.reading,null);
  p.refresh();p.req.success({statusCode:200,data:{scan_code:result,source:'registry',device_id:'B-2',received:null,measured:null,verified:false,status:'unlinked',values:{}}});
  assert.equal(p.data.device,'B-2');assert.match(p.data.message,/尚未接入/);
  const packet={...fresh,device_id:'B-2',scan_code:result,values:{bus:501,out:3}};
  p.refresh();p.req.success({statusCode:200,data:packet});assert.equal(p.data.reading.bus,'501.0');
  for(const bad of [{scan_code:'PILOT-301'},{device_id:'B-3'},{source:'local-test'}]){
   p.refresh();p.req.success({statusCode:200,data:{...packet,...bad}});assert.equal(p.data.reading,null);
  }
 }finally{p.onUnload()}
});
test('server returns, stale request, bad QR, offline, access revoked',()=>{
 const p=page('https://example.invalid');
 try{
  const scan=()=>{p.scan();p.scanResult.success({result:'PILOT-301'})};
  scan();assert.equal(p.req.url,'https://example.invalid/api/v1/mini/state');
  p.req.success({statusCode:200,data:fresh});
  assert.equal(p.data.reading.bus,'505.3');
  p.refresh();const prior=p.req;
  p.scan();p.scanResult.success({result:'wrong'});
  prior.success({statusCode:200,data:fresh});
  assert.equal(p.data.reading,null);assert.equal(p.data.selected,false);
  scan();p.req.fail();assert.equal(p.data.reading,null);
  p.refresh();p.req.success({statusCode:403});assert.equal(p.code,'');
  scan();p.onHide();p.req.success({statusCode:200,data:fresh});assert.equal(p.data.reading,null);
 }finally{p.onUnload()}
});
