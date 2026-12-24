'use strict';
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),os=require('node:os');
const {randomBytes}=require('node:crypto'),probe=require('./probe.cjs');
const root=path.resolve(process.argv[2]),ip=process.argv[3];
const {qr}=require(path.join(root,'net301-live/field/server.cjs'));
if(!/^192\.168\.\d+\.\d+$/.test(ip)||!os.networkInterfaces().WLAN?.some(a=>a.address===ip))throw Error('请核对无线网卡地址');
const local='127.0.0.1',port=38180,secret=randomBytes(16).toString('hex');
const url='http://'+ip+':'+port+'/#'+secret;
const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
const assets={'/ui.js':['text/javascript','ui.js'],'/ui.css':['text/css','ui.css']};
let records=[],lastPhone=0,seq=0;
const log=()=>fs.appendFileSync(path.join(root,'phone-test.jsonl'),JSON.stringify(records[0])+'\n');
function state(){
 let hb=0,watch=0;
 try{
  const status=JSON.parse(fs.readFileSync(path.join(root,'net301-state.json'),'utf8'));
  hb=status.last;watch=status.watch;
 }catch{}
 return {hb,watch,now:Date.now(),lastPhone,records};
}
function serve(addr){
 const desktop=addr===local,host=addr+':'+port;
 const server=http.createServer(async(req,res)=>{
  const send=(code,body,type='application/json')=>{
   res.writeHead(code,{'Content-Type':type+';charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
    'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",'X-Content-Type-Options':'nosniff'});
   res.end(type==='application/json'?JSON.stringify(body):body);
  };
  if(req.headers.host!==host||req.headers.origin&&req.headers.origin!=='http://'+host)return send(403,{});
  if(req.method==='GET'&&req.url==='/'){
   const pairing=desktop?'<aside><h2>手机扫码测试</h2>'+qr(url)+'<p>连接电脑所在的 Wi-Fi</p><b id="presence">等待手机连接</b></aside>':'';
   return send(200,html.replace('<!--pair-->',pairing).replace('data-key=""','data-key="'+(desktop?secret:'')+'"'),'text/html');
  }
  if(req.method==='GET'&&Object.hasOwn(assets,req.url)){
   const [type,file]=assets[req.url];return send(200,fs.readFileSync(path.join(__dirname,file)),type);
  }
  if(req.headers.authorization!=='Bearer '+secret)return send(403,{});
  if(req.method==='GET'&&req.url==='/status'){
   if(!desktop&&req.socket.remoteAddress!==ip)lastPhone=Date.now();
   return send(200,state());
  }
  if(req.method!=='POST'||req.headers.origin!=='http://'+host||req.headers['transfer-encoding']||Number(req.headers['content-length']||0)!==0)return send(403,{});
  const kinds={'/test':'通信测试','/start-preview':'启动演练','/stop-preview':'停止演练'};
  if(!Object.hasOwn(kinds,req.url))return send(404,{});
  const previous=records[0],now=Date.now();
  if(previous&&(previous.busy||now-previous.at<2500))return send(429,{});
  const test=req.url==='/test';
  const item={id:++seq,name:kinds[req.url],at:now,from:desktop||req.socket.remoteAddress===ip?'电脑':'局域网',busy:test};
  records=[item,...records.slice(0,4)];log();send(200,state());
  if(test){
   item.ok=await probe(k=>{item[k]=Date.now()});
   item.busy=false;item.end=Date.now();log();
  }
 });
 server.listen(port,addr,()=>console.log('http://'+host));
 return server;
}
const servers=[serve(local),serve(ip)];
setTimeout(()=>servers.forEach(s=>s.close()),4*3600000);
