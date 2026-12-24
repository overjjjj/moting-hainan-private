'use strict';
const {app,BrowserWindow,ipcMain,Menu}=require('electron');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const path=require('node:path');
const fs=require('node:fs');
const {present}=require('./status.js');
const key=path.join(require('node:os').homedir(),'.ssh','hainan-motor-test-20261215');
const ssh='D:\\Git\\usr\\bin\\ssh.exe';
const QR=require('./QRCode');
const simulation=false;
const fixtures=simulation?require('./offline.json'):null;
function fleet(packets,begin){
 if(!Array.isArray(packets)||!packets.length)throw Error('empty');
 return packets.map(packet=>{
  const {device_id:id,scan_code:code,binding,gateway,station}=packet;
  if(!/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(id)||!(id==='C-301'?code==='PILOT-301':/^HN1-[0-9a-f]{32}$/.test(code)))throw Error('identity');
  const device={id,code,binding,gateway,station};
  if(!binding&&packet.source==='registry'&&packet.status==='unlinked')return {...device,title:'尚未接入采集'};
  if(!binding)throw Error('binding');
  const row=present(packet,false,id,simulation);
  return {...device,faults:row.faults,faultUntil:begin+row.faultTTL,title:simulation?'离线模拟':row.ttl?'收到电压上报':row.title,stamp:row.stamp,received:packet.received,
   bus:row.bus,out:row.output,expires:row.ttl?begin+row.ttl:0};
 });
}
const command='while read -r line; do sudo -n -u hainan_uplink curl --max-time 4 -fsS --unix-socket /run/hainan-uplink/trend.sock http://localhost/api/v1/fleet || exit 1; echo; done';
let win,client,next,timeout,started=0,closing=false;
function send(data){
 if(win&&!win.isDestroyed())win.webContents.send('reading',data);
}
function end(reason){
 clearTimeout(next);
 clearTimeout(timeout);
 if(client){const old=client;client=null;old.kill()}
 started=0;
 if(!closing){
  send({title:reason});
  next=setTimeout(read,10000);
 }
}
function read(){
 if(closing||started)return;
 clearTimeout(next);
 if(simulation){
  const now=Date.now();
  send({simulation,rows:fleet(fixtures.map(p=>({...p,received:now,server_time:now,faults:(p.faults||[]).map(f=>({...f,seen:now}))})),now)});
  next=setTimeout(read,3000);
  return;
 }
 if(!fs.existsSync(key)||!fs.existsSync(ssh))return end('本机缺少联调授权或 SSH 客户端');
 started=Date.now();
 if(!client){
  const proc=spawn(ssh,['-T','-i',key,'-o','IdentitiesOnly=yes','-o','BatchMode=yes',
   '-o','StrictHostKeyChecking=yes','-o','ForwardAgent=no','-o','ConnectTimeout=7',
   'ubuntu@119.29.20.209',command],{windowsHide:true,stdio:['pipe','pipe','ignore']});
  client=proc;
  const fail=()=>{if(client===proc)end('云端连接中断，10 秒后重试')};
  proc.on('error',fail);proc.on('close',fail);proc.stdin.on('error',fail);
  createInterface({input:proc.stdout}).on('line',line=>{
   if(client!==proc||!started)return;
   clearTimeout(timeout);
   try{
    const rows=fleet(JSON.parse(line),started);
    if(Date.now()-started>=10000)throw Error('timeout');
    send({rows,simulation});
    started=0;
    next=setTimeout(read,3000);
   }catch{end('无法核实读数，10 秒后重试')}
  });
 }
 timeout=setTimeout(()=>end('云端响应超时，10 秒后重试'),10000);
 client.stdin.write('read\n');
}
if(!app.requestSingleInstanceLock())app.quit();
else{
 app.on('second-instance',()=>{win?.restore();win?.focus()});
 app.whenReady().then(()=>{
  Menu.setApplicationMenu(null);
  win=new BrowserWindow({width:1320,height:850,minWidth:960,minHeight:640,backgroundColor:'#081520',
   webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  ipcMain.handle('qr',(_,code)=>{
   if(!/^(PILOT-301|HN1-[a-f0-9]{32})$/.test(code))throw Error('code');
   const qr=new QR(4,3);qr.addData(code);qr.make();return qr.modules;
  });
  ipcMain.on('refresh',event=>{if(event.sender===win.webContents)read()});
  win.webContents.on('did-finish-load',read);
  win.on('closed',()=>{closing=true;end();app.quit()});
  win.loadFile(path.join(__dirname,'index.html'));
 });
}
