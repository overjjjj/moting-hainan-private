'use strict';
// Local Windows adapter. No caller-provided port, frame, script, or register.
const path=require('node:path');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
let busy=false;
module.exports=function review(req,res,port){
  const host='127.0.0.1:'+port;
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Type','text/plain; charset=utf-8');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  function reject(code,msg){res.writeHead(code);res.end(msg);}
  if(req.headers.host!==host||req.headers.origin!=='http://'+host||req.method!=='POST'||
    req.headers['x-drive-a-review']!=='read-15'||req.headers['sec-fetch-site']!=='same-origin'||
    req.headers['content-length']!=='0'||req.headers['transfer-encoding'])return reject(403,'仅支持本机监控中心发起只读核对');
  if(process.platform!=='win32')return reject(400,'此入口需要 Windows 和 PowerShell 7');
  if(busy)return reject(409,'已有采集任务，请等待本轮结束');
  busy=true;
  const proc=spawn('pwsh.exe',['-NoProfile','-NonInteractive','-File',path.resolve(__dirname,'../tools/drive-a-review.ps1')],
    {windowsHide:true,stdio:['ignore','pipe','pipe'],timeout:225000});
  let error='',file='';
  proc.on('error',()=>{error='PowerShell 7 未启动';});
  proc.stderr.on('data',b=>{error=(error+b).slice(-2000);});
  createInterface({input:proc.stdout}).on('line',line=>{
    if(/^Review-\d+-\d+\.csv$/.test(line)){file=line;return;}
    if(/^\d{4}-\d\d-\d\d /.test(line)&&!res.destroyed)res.write(line+'\n');
  });
  res.on('close',()=>{if(!res.writableEnded)proc.kill();});
  proc.on('close',code=>{
    busy=false;
    if(res.destroyed)return;
    if(code===0&&file)return res.end('END '+file+'\n');
    const reason=/status changed|not stopped|fault/.test(error)?'设备状态变化，已停止':
      /verified idle|unexpected|busy|continuous/.test(error)?'未取得可用间隔或有其他通信，已停止':
      /FTDI/.test(error)?'未检测到 FTDI COM7':'采集中止，请检查 COM7 占用、连接和 PowerShell 7';
    res.end('ERROR '+reason+'\n');
  });
};
