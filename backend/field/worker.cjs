'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {randomBytes,randomInt}=require('node:crypto');
const {spawn}=require('node:child_process');
const {start,qr,addresses}=require('./server.cjs');
const {create}=require('./store.cjs');
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const token=()=>randomBytes(20).toString('hex');
const listen=async(server,ip,port=0)=>{
 await new Promise((ok,no)=>server.once('error',no).listen(port,ip,ok));
 return 'http://'+ip+':'+server.address().port;
};
async function launch(file,ip,read){
 fs.mkdirSync(path.dirname(file),{recursive:true});
 const store=create(file,require('./book.json'),read);
 const admin=await start('127.0.0.1',file,read,store);
 let base,local,task;
 store.label=d=>{if(!base)throw Error('请先选网卡');return base+'/device#'+d.code};
 const invites=new Map(),phones=new Map();
 const valid=(t,d)=>t&&t.end>Date.now()&&t.ver===d.ver&&t.id===d.id;
 store.invite=d=>{
  if(!base||d.template?.vendor!=='C'||!d.assignment||!d.b||d.b.archive||!d.site?.address||d.work?.done||d.review||d.closed||d.signed||d.running)return;
  for(const [k,t] of phones)if(t.end<=Date.now())phones.delete(k);
  if([...phones.values()].some(t=>valid(t,d))||valid(task,d))return;
  let i=invites.get(d.id);
  if(!valid(i,d)){
   i={id:d.id,ver:d.ver,code:'I-'+token(),end:Date.now()+900000};
   invites.set(d.id,i);
  }
  return base+'/device#'+i.code;
 };
 store.pair=d=>d.work?.done&&!d.review?[...phones.values()].find(t=>valid(t,d)&&t.number&&t.installer===d.work.installer):undefined;
 const files={'/jsQR.js':'jsQR.js','/mobile':'mobile.html','/mobile.js':'mobile.js','/mobile.css':'mobile.css','/layout.js':'layout.js','/lucide.min.js':'lucide.min.js','/device':'device.html','/device.js':'device.js','/':'worker.html','/worker.js':'worker.js','/worker.css':'worker.css'};
 const phone=http.createServer(async(req,res)=>{
  const send=(code,o)=>{res.setHeader('X-Sample-Clock',Date.now());res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(o))};
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src data: blob:; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('Referrer-Policy','no-referrer');
  if('http://'+req.headers.host!==base||req.headers.origin&&req.headers.origin!==base)return send(403,{});
  if(req.method==='GET'&&Object.hasOwn(files,req.url)){
   res.setHeader('Content-Type',(req.url.endsWith('.js')?'text/javascript':req.url.endsWith('.css')?'text/css':'text/html')+'; charset=utf-8');
   return res.end(fs.readFileSync(path.join(__dirname,files[req.url])));
  }
  if(req.method!=='POST'||!['/work','/current','/access'].includes(req.url))return send(404,{});
  try{
   let body='';req.setEncoding('utf8');
   for await(const part of req){body+=part;if(body.length>3500000)return send(413,{error:'照片太大，请重拍'})}
   if(req.url==='/access'){
    try{return send(200,store.extra.mobile((req.headers.authorization||'').replace(/^Bearer /,''),JSON.parse(body||'{}')))}
    catch{return send(403,{error:'授权无效或已过期'})}
   }
   const t=phones.get(req.headers.authorization?.slice(7))||task;
   if(req.url==='/current'){
    const {code,pin,installer,exclusive}=JSON.parse(body);
    if(typeof code!=='string'||code.length>50)return send(400,{error:'标签无效'});
    if(code.startsWith('I-')){
     const i=[...invites.values()].find(v=>v.code===code);
     const d=i&&store.get(i.id);
     if(!i||!valid(i,d)||d.review||d.work?.done||d.closed||d.signed||d.running)return send(403,{error:'安装码已使用或过期，请在后台刷新'});
     if(installer===undefined)return send(200,store.phoneState(d.code));
     if(typeof installer!=='string'||!installer.trim()||installer.length>100||exclusive!==true)return send(400,{error:'请填写安装人并确认轮询主站'});
     invites.delete(i.id);
     if(task?.id===i.id)task=null;
     const key=token();
     phones.set(key,{id:i.id,ver:i.ver,key,installer:installer.trim(),used:true,confirmedAt:Date.now(),end:Date.now()+28800000});
     return send(200,{key});
    }
    const view=store.phoneState(code);
    if(pin!==undefined){
     if(t!==task)return send(403,{error:'请使用安装口令'});
     if(!t||t.used||t.id!==view.id||t.end<=Date.now()||t.tries>=5||store.get(t.id).ver!==t.ver||view.active||store.get(t.id).work?.done)return send(403,{error:'任务已失效，请联系技术员'});
     if(pin!==t.pin){t.tries++;return send(403,{error:'安装口令不正确'})}
     if(typeof installer!=='string'||!installer.trim()||installer.length>100)return send(400,{error:'请填写安装人'});
     invites.delete(t.id);t.installer=installer.trim();t.used=true;
     return send(200,{key:t.key});
    }
    return send(200,view);
   }
   if(!t||Date.now()>=t.end||req.headers.authorization!=='Bearer '+t.key)return send(403,{error:'任务已失效，请联系技术员重新派工'});
   const {op,ver,slot,jpeg,location}=JSON.parse(body);
   let d=store.get(t.id);
   if(op==='get'&&t.number&&d.review&&d.work?.done===t.submitted){
    phones.delete(t.key);
    return send(200,{id:d.id,reviewed:true,access:t.access});
   }
   if(d.ver!==t.ver||op!=='get'&&ver!==t.ver)throw Error('任务已更新，请重新扫码');
   if(op!=='get'){
    if(t.busy||d.work?.done||d.closed||d.signed)throw Error('任务已提交或正在保存，请刷新');
    const arg={id:t.id,ver};
    t.busy=true;
    try{
     if(op==='detect'){
      d=await store.act('read',{...arg,worker:true,exclusive:true,confirmedAt:t.confirmedAt,installer:t.installer,location});
     }else if(op==='photo'&&['motor','cabinet'].includes(slot)&&typeof jpeg==='string'){
      d=await store.act('photo',{...arg,slot,jpeg});
     }else if(op==='finish')d=await store.act('submitWork',arg);
     else return send(403,{error:'无法执行此操作'});
     t.ver=d.ver;
     if(op==='finish'&&phones.has(t.key)){
      t.number=String(randomInt(100000,1000000));t.submitted=d.work.done;
     }
    }finally{t.busy=false}
   }
   const w=d.work||{};
   const view={number:t.number,id:d.id,name:d.p.name,place:d.site.address,ver:d.ver,
    located:!!w.installation,checked:!!w.readAt,done:!!w.done,motor:!!w.motor,cabinet:!!w.cabinet,
    issue:d.failure?'未收到完整的变频器读数，请检查网关上报':d.reading&&!w.readAt?'设备状态需要技术员核对，暂不能完成安装':''};
   if(op==='get'&&!w.done)for(const k of ['motor','cabinet'])if(w[k])view[k+'Image']=store.photo(d.id,w[k]);
   send(200,view);
  }catch(e){send(400,{error:e.message})}
 });
 const choose=d=>{
  if(d.review||d.work?.done||!d.b||d.b.archive||!d.site?.address||d.signed||d.closed||d.running)throw Error('请先完成建档、绑定及塘口登记，核对任务状态');
  invites.delete(d.id);
  for(const [k,t] of phones)if(t.id===d.id)phones.delete(k);
  task={id:d.id,ver:d.ver,pin:String(randomInt(100000,1000000)),tries:0,key:token(),confirmedAt:Date.now(),end:Date.now()+28800000};
 };
 const list=[...addresses(),{name:'仅本电脑',ip:'127.0.0.1'}];
 async function bind(addr){
  if(!list.some(a=>a.ip===addr))throw Error('请重新选择网卡');
  base=await listen(phone,addr,addr==='127.0.0.1'?0:38177);
  
 }
 if(ip)await bind(ip);
 const panel=http.createServer(async(req,res)=>{
  if('http://'+req.headers.host!==local||req.method==='POST'&&req.headers.origin!==local){res.writeHead(403);return res.end()}
  res.setHeader('Cache-Control','no-store');
  if(req.url==='/board-data'&&req.method==='GET'){
   res.setHeader('Content-Type','application/json');res.setHeader('X-Sample-Clock',Date.now());return res.end(JSON.stringify(store.board()));
  }
  const assets={'/board':'board.html','/board.css':'board.css','/board.js':'board.js','/screen.css':'screen.css'};
  if(Object.hasOwn(assets,req.url)){
   res.setHeader('Content-Type',(req.url.endsWith('.js')?'text/javascript':req.url.endsWith('.css')?'text/css':'text/html')+'; charset=utf-8');
   return res.end(fs.readFileSync(path.join(__dirname,assets[req.url])));
  }
  res.setHeader('Content-Type','text/html;charset=utf-8');
  res.setHeader('Content-Security-Policy',"default-src 'none';style-src 'unsafe-inline';frame-ancestors 'none';form-action 'self'");
  const form=(action,label,extra='')=>'<form method="post" action="/'+action+'">'+extra+'<button>'+esc(label)+'</button></form>';
  let msg='';
  if(req.method==='POST')try{
   if(task?.busy)throw Error('手机正在保存，请稍后再试');
   const [,op,id,v]=req.url.split('/');
   if(!base&&op==='net')await bind(id);
   else if(op==='demo'){res.writeHead(403);return res.end()}
   else if(base&&op==='pick'){
    const d=store.get(id);
    if(String(d.ver)!==v)throw Error('请刷新核对最新任务');
    let body='';
    for await(const chunk of req){body+=chunk;if(body.length>128)throw Error('派工参数无效')}
    if(body!=='soleMaster=yes')throw Error('请先确认网关为唯一轮询主站');
    choose(d);
   }else if(op==='cancel')task=null;
   res.writeHead(303,{Location:'/'});return res.end();
  }catch(e){msg=esc(e.message)}
  let html='<meta charset="utf-8"><meta name="referrer" content="same-origin"><title>安装扫码台</title><style>body{font:16px/1.6 Microsoft YaHei;background:#eff6f5;color:#132923;max-width:760px;margin:24px auto;text-align:center}section{background:white;border-radius:20px;padding:16px;margin:12px}svg{max-width:100%;width:300px;display:block;margin:auto}h2,p{margin:4px}button,a{display:inline-block;padding:10px 16px;font:inherit;color:#006653;background:white;border:1px solid #8bb5ad;border-radius:10px;margin:6px}form{display:inline}strong{color:#974700}</style><h2>安装派工</h2><strong>'+msg+'</strong>';
  if(!base)html+='<p>选择手机所在专用 WiFi 的电脑地址</p>'+list.map(a=>form('net/'+a.ip,a.name+' '+a.ip)).join('');
  else{
   if(task){
    const d=store.get(task.id);
    const valid=d.ver===task.ver&&Date.now()<task.end&&task.tries<5&&!d.work?.done;
    html+='<section><strong>'+'设备只读'+'</strong><h2>'+esc(d.p.name)+'　'+esc(d.id)+'</h2>'+
     (valid?(task.used?'安装中':d.assignment?qr(store.label(d))+'<p>安装口令 <b id="pin">'+task.pin+'</b>　仅交给安装员</p>':qr(base+'/#'+task.key))+'<p>连接现场 Wi-Fi 后扫码</p><small>'+base+'　仅限本单，请勿转发</small>':d.work?.done?'安装已提交，请到电脑后台刷新并选择调试验收':'任务已变更或过期，请重新选单')+
     '<p>'+esc(d.status)+'</p>'+form('cancel','关闭任务码')+'</section>';
   }
   html+='<a href="'+admin.url+'" target="_blank" rel="noopener">管理后台</a><a href="/board" target="_blank">运行监控大屏</a><a href="/">刷新进度</a><a href="'+base+'/mobile" target="_blank">手机设备页</a><p>切换任务后，原口令失效。</p>';
   for(const row of store.summary()){
    const d=store.get(row.id);
    if(d.closed||d.signed||d.b?.archive||d.work?.done||d.review)continue;
    const ok=d.b&&d.site?.address&&!d.running;
    html+='<section>'+esc(d.id+'　'+d.p.name+'　'+d.status)+'<br>'+
     (ok?esc(d.site.address+' / '+d.b.drive+' / '+d.b.gateway)+'<br>'+form('pick/'+d.id+'/'+d.ver,d.assignment?'分配安装口令':'生成工人码','<label><input type="checkbox" name="soleMaster" value="yes" required>已确认本设备只有一个轮询主站</label>'):'待补充绑定或现场地址')+'</section>';
   }
  }
  res.end(html);
 });
 local=await listen(panel,'127.0.0.1');store.panel=local;
 return {local,base,close(){for(const s of [panel,phone]){s.close();s.closeAllConnections()}admin.close()}};
}
module.exports={launch};
if(require.main===module)launch(path.resolve(__dirname,'../../安装数据/field.sqlite'),process.argv[2]).then(({local,close})=>{
 console.log('本机扫码台（浏览器未打开时请复制到本机浏览器）',local);
 console.log('请保持窗口开启。结束前等待保存完成并封存采集，按 Ctrl+C 退出本实例。');
 process.once('SIGINT',()=>{close();console.log('本实例已停止，数据库已关闭。')});
 spawn('explorer.exe',[local],{windowsHide:true}).on('error',()=>{});
});
