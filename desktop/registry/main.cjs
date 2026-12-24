'use strict';
const {app,BrowserWindow,ipcMain,Menu}=require('electron');
const {execFile}=require('node:child_process');
const path=require('node:path'),os=require('node:os');
const QR=require('./QRCode');
const simulation=false;
const {preview}=require('./book.cjs');
function invoke(request){
 if(simulation)return require('./offline.cjs')(app.getPath('userData'),require('./admin.json'),request);
 return new Promise(resolve=>{
  const command='sudo -n -u hainan_registry env NODE_PATH=/usr/share/nodejs /usr/local/bin/node /opt/hainan-registry/registry.cjs';
  const proc=execFile('D:\\Git\\usr\\bin\\ssh.exe',['-T','-i',path.join(os.homedir(),'.ssh','hainan-motor-test-20261215'),
   '-o','StrictHostKeyChecking=yes','-o','IdentitiesOnly=yes','-o','ForwardAgent=no','-o','BatchMode=yes','-o','ConnectTimeout=8',
   'ubuntu@119.29.20.209',command],{timeout:20000,maxBuffer:8*1024*1024,windowsHide:true},(err,stdout)=>{
    if(!err)try{return resolve(JSON.parse(stdout))}catch{}
    resolve({ok:false,error:'连接中断或未获授权。请先刷新确认云端记录，再决定是否重试。'});
   });
  proc.stdin.on('error',()=>{});
  proc.stdin.end(JSON.stringify(request));
 });
}
let win;
if(!app.requestSingleInstanceLock())app.quit();
else{
 app.on('second-instance',()=>{win?.restore();win?.focus()});
 app.whenReady().then(()=>{
  Menu.setApplicationMenu(null);
  win=new BrowserWindow({width:1350,height:870,minWidth:980,minHeight:640,backgroundColor:'#ffffff',
   webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
  win.webContents.on('will-navigate',e=>e.preventDefault());
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  ipcMain.handle('preview',(_,book,items,mode)=>preview(book,items,mode));
  ipcMain.handle('registry',(_,request)=>invoke(request));
  ipcMain.handle('qr',(_,code)=>{
   if(!/^(PILOT-301|HN1-[0-9a-f]{32})$/.test(code))throw Error('设备码无效');
   const qr=new QR(4,3);qr.addData(code);qr.make();return qr.modules;
  });
  win.loadFile(path.join(__dirname,'index.html'));
  win.on('closed',()=>app.quit());
 });
}
