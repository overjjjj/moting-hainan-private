'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomBytes}=require('node:crypto');
const {spawn}=require('node:child_process');
const {create}=require('./store.cjs');
const QR=require('./QRCode');
function qr(value){
 const q=new QR(5,1);q.addData(value);q.make();
 const n=q.modules.length+8;
 const cells=q.modules.flatMap((row,y)=>row.map((v,x)=>v?'M'+(x+4)+' '+(y+4)+'h1v1h-1z':'')).join('');
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+n+' '+n+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="'+cells+'"/></svg>';
}
function addresses(){
 return Object.entries(os.networkInterfaces()).flatMap(([name,arr])=>arr.filter(n=>n.family==='IPv4'&&/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address)).map(n=>({name,ip:n.address})));
}
async function start(ip,file,read,store=create(file,require('./book.json'),read)){
 const key=randomBytes(24).toString('hex'),end=Date.now()+8*3600000;
 const files={'/fourth.js':'fourth.js','/third.js':'third.js','/library':'library.html','/library.js':'library.js','/maintenance.js':'maintenance.js','/import.xlsx':'import.xlsx','/read-xlsx.js':'read-xlsx.js','/exceljs.min.js':'exceljs.min.js','/registry.css':'registry.css','/quick.js':'quick.js','/':'console.html','/archive':'index.html','/operations.js':'operations.js','/console.js':'console.js','/console.css':'console.css','/lucide.min.js':'lucide.min.js','/layout.js':'layout.js','/app.js':'app.js','/app.css':'app.css','/jsQR.js':'jsQR.js'};
 let base;
 const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'self'; base-uri 'none'");
  res.setHeader('X-Content-Type-Options','nosniff');
  const send=(status,body,type='application/json')=>{res.writeHead(status,{'Content-Type':type+'; charset=utf-8'});res.end(type==='application/json'?JSON.stringify(body):body)};
  if('http://'+req.headers.host!==base||req.headers.origin&&req.headers.origin!==base)return send(403,{error:'地址不匹配'});
  if(req.method==='GET'&&Object.hasOwn(files,req.url))return send(200,fs.readFileSync(path.join(__dirname,files[req.url])),['/','/archive','/library'].includes(req.url)?'text/html':req.url.endsWith('.xlsx')?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':req.url.endsWith('.css')?'text/css':'text/javascript');
  if(req.method==='POST'&&req.url==='/feed'&&ip==='127.0.0.1'){
   try{
    let body='';for await(const part of req){body+=part;if(body.length>8192)return send(413,{})}
    return send(200,store.extra.capture.feed((req.headers.authorization||'').replace(/^Bearer /,''),JSON.parse(body)));
   }catch(e){return send(400,{error:e.message})}
  }
  if(req.method!=='POST'||req.url!=='/field')return send(404,{});
  if(Date.now()>end||req.headers.authorization!=='Bearer '+key)return send(403,{error:'请重新扫描电脑上的安装入口码'});
  try{
   let data='';req.setEncoding('utf8');
   for await(const part of req){data+=part;if(data.length>64*1024*1024)return send(413,{error:'附件太大'})}
   const {op,...x}=JSON.parse(data);
   if(['trial','scene','control','demo'].includes(op)||x.mode!==undefined&&x.mode!=='site')return send(403,{error:'实机调试仅支持现场只读'});
   if(op==='submitWork'||x.worker||x.slot)return send(403,{error:'请使用工人入口'});
   if(['mergePreview','mergeExport','mergeApply'].includes(op)){
    if(ip!=='127.0.0.1')return send(403,{error:'仅本机可以合并'});
    const merge=require('./merge.cjs');
    if(op==='mergeExport')return send(200,merge.exportFields(store.get(x.id),x.password));
    if(op==='mergePreview')return send(200,merge.preview(store.get(x.id),x));
    const d=await store.act(op,x);
    return send(200,{ver:d.ver,changes:d.correction.changes});
   }
   if(['techList','techAdd','techDisable'].includes(op)){
    if(ip!=='127.0.0.1')return send(403,{error:'账号管理仅限本机'});
    return send(200,store.extra.technicians(op,x));
   }
   if(['restore','backup','receive','replicas','replica','syncState','sendPack','ack'].includes(op)){
    if(ip!=='127.0.0.1')return send(403,{error:'仅本机可操作'});
    return send(200,store.transfer(op,x));
   }
   if(['energy','powerProfile','meter','threshold','beginRun','endRun','lease','handle','grant','revoke','evidence','propose','approve','position','radio'].includes(op))return send(200,store.extra.admin(op,x));
   if(['bookList','bookLog','bookPreview','bookSave'].includes(op))return send(200,store.library(op,x));
   if(op==='samples')return send(200,store.samples(x.id));
   if(op==='fleet'){res.setHeader('X-Sample-Clock',Date.now());return send(200,store.board())}
   if(['isfOpen','isfClose','isfApprove','isfReject','isfView'].includes(op)){
    if(ip!=='127.0.0.1')return send(403,{error:'仅限本机'});
    return send(200,store.extra.isf.admin(op,x));
   }
   if(op==='label'){
    const d=store.get(x.id);
    if(!store.label)throw Error('请启动工人网关');
    const invite=ip==='127.0.0.1'&&store.invite?.(d);
    return send(200,{svg:qr(store.label(d)),installSvg:invite?qr(invite):undefined,panel:store.panel});
   }
   if(op==='history')return send(200,{id:x.id,log:store.history(x.id)});
   if(op==='templates')return send(200,store.templates());
   if(op==='list')return send(200,store.summary());
   if(op==='photoGet')return send(200,{jpeg:store.photo(x.id,x.photo)});
   if(op==='pack'||op==='brief'){
    if(ip!=='127.0.0.1')return send(403,{error:'仅本机可导出'});
    return send(200,require('./evidence.cjs').issue(store,x,op==='brief'));
   }
   let pair;
   if(op==='review'&&x.pairNumber!==undefined){
    pair=ip==='127.0.0.1'&&store.pair?.(store.get(x.id));
    if(!pair||pair.number!==x.pairNumber)throw Error('手机配对已失效，请刷新核对');
   }
   const job=op==='get'?store.get(x.id):await store.act(op,x,pair);
   send(200,{...job,pairNumber:ip==='127.0.0.1'?store.pair?.(job)?.number:undefined,rated:store.ratings(job),serverTime:Date.now(),svg:qr(job.code)});
  }catch(e){send(400,{error:e.message})}
 });
 server.requestTimeout=20000;
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,ip,resolve));
 base='http://'+ip+':'+server.address().port;
 return {base,url:base+'/#'+key,close:()=>{server.close();server.closeAllConnections();store.close()}};
}
async function main(file=path.join(__dirname,'..','..','安装数据','field.sqlite'),open=true){
 const list=addresses();
 fs.mkdirSync(path.dirname(file),{recursive:true});
 const local=http.createServer(async(req,res)=>{
  const reply=(body)=>{res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none';style-src 'unsafe-inline';frame-ancestors 'none'"});res.end('<meta name="referrer" content="same-origin"><title>海南安装网关</title><style>body{font:18px/1.7 Microsoft YaHei;background:#eff6f5;color:#112b32;margin:5% auto;text-align:center;max-width:800px}svg{width:300px}a,button{font:inherit;color:#006459;display:block;margin:12px auto;padding:10px}small{color:#865000}</style><h1>海南电机安装网关</h1>'+body)};
  if(req.headers.host!=='127.0.0.1:'+local.address().port){res.writeHead(403);res.end();return}
  const i=list.findIndex((a,j)=>req.url==='/network/'+j);
  if(!current&&req.method==='POST'&&i>=0&&req.headers.origin==='http://'+req.headers.host){
   current=start(list[i].ip,file);
  }
  if(!current)return reply('<p>手机与电脑接入同一个专用 WiFi，选择对应的电脑地址。</p>'+list.slice(0,-1).map((a,j)=>'<form method="post" action="/network/'+j+'"><button>'+a.name.replace(/[<>&]/g,'')+'　'+a.ip+'</button></form>').join('')+'<small>没有对应地址时请先开启热点再重启。不要选择公共网络或 VPN。</small><form method="post" action="/network/'+(list.length-1)+'"><button>仅本电脑查看</button></form>');
  try{
   const {url,base}=await current;
   reply('<p>手机用系统相机扫码打开安装向导。此码具有安装权限，请勿转发。</p>'+qr(url)+'<a href="'+url+'" target="_blank">在电脑打开安装向导</a><p>'+base+'</p><small>仅限专用局域网，有效期 8 小时，请保持服务窗口开启<br>关闭服务后原入口失效。真实设备仅开放只读检测。</small>');
  }catch{current=null;reply('启动失败，请检查网络及目录权限后重启。')}
 });
 let current;
 list.push({ip:'127.0.0.1',name:'仅本机'});
 await new Promise((resolve,reject)=>local.once('error',reject).listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+local.address().port;
  if(open)console.log('Open on this PC: '+url+'\nKeep this window open. Ctrl+C to stop.');
  if(open)spawn('explorer.exe',[url],{windowsHide:true}).on('error',()=>{});
 return {url,close:async()=>{local.close();local.closeAllConnections();if(current)(await current).close()}};
}
module.exports={start,qr,main,addresses};
if(require.main===module)main();
