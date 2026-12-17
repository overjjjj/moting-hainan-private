'use strict';
const {execFile}=require('node:child_process');
const path=require('node:path');
const {words,sample}=require('../isf.cjs');
const shell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
function requests(station){
 if(!Number.isInteger(station)||station<1||station>247)throw Error('站号错误');
 return [[16,1,7],[48,0,1],[128,0,1]].map(([hi,lo,n])=>{
  const frame=Buffer.from([station,3,hi,lo,0,n,0,0]);
  let crc=65535;
  for(const byte of frame.subarray(0,6)){
   crc^=byte;
   for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xa001:0);
  }
  frame.writeUInt16LE(crc,6);return frame;
 });
}
function parse(output,station){
 const frames=output.trim().split(/\r?\n/);
 if(frames.length!==3)throw Error('帧数不符');
 const [v,s,f]=frames.map((r,i)=>words(r,i?1:7,station));
 return {...sample([Date.now(),v[1],v[2],v[0],v[3],v[6],s[0],f[0]]),frames,source:'usb-rs485'};
}
function read(b){
 const frames=requests(+b.station).map(r=>r.toString('base64')).join(',');
 return new Promise((resolve,reject)=>{
  execFile(shell,['-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',path.join(__dirname,'read.ps1'),b.port,String(b.baud),b.format,frames],
   {timeout:10500,windowsHide:true},(err,out)=>{
    if(err)return reject(Error('串口未返回完整数据，请检查端口、占用、通信参数和设备响应'));
    try{resolve(parse(out,+b.station))}catch{reject(Error('帧校验失败，不采用本次数据'))}
   });
 });
}
module.exports={requests,parse,read};
