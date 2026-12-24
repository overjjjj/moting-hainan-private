'use strict';
const net=require('node:net'),{randomBytes}=require('node:crypto');
const {voltages}=require('../uplink/frames.cjs');
const str=s=>Buffer.concat([Buffer.from([0,Buffer.byteLength(s)]),Buffer.from(s)]);
function packet(type,...parts){
 const b=Buffer.concat(parts);
 if(b.length>127)throw Error('主题过长');
 return Buffer.concat([Buffer.from([type,b.length]),b]);
}
function listen({host,port,topic,heartbeat,station},onEvent){
 const name=str(topic),sub=packet(130,Buffer.from([0,1]),name,Buffer.from([0]));
 const socket=net.connect({host,port});
 let pending=Buffer.alloc(0),phase=0,ping;
 const stop=()=>{clearInterval(ping);socket.destroy()};
 socket.once('error',stop).once('close',()=>{stop();onEvent('closed')});
 socket.setTimeout(22000,stop);
 socket.once('connect',()=>socket.write(packet(16,str('MQTT'),Buffer.from([4,2,0,30]),str(randomBytes(10).toString('hex')))));
 socket.on('data',chunk=>{
  pending=Buffer.concat([pending,chunk]);
  while(pending.length>=2){
   const h=pending[0],long=pending[1]>=128;
   if(long&&pending.length<3)return;
   const n=long?pending[1]-128+128*pending[2]:pending[1],offset=long?3:2;
   if(n>640)return stop();
   if(pending.length<n+offset)return;
   const b=pending.subarray(offset,n+offset);pending=pending.subarray(n+offset);
   if(!phase&&h===32&&b.toString('hex')==='0000'){phase=1;socket.write(sub)}
   else if(phase===1&&h===144&&b.toString('hex')==='000100'){
    phase=2;onEvent('ready');ping=setInterval(()=>socket.write(Buffer.from([192,0])),5000);
   }else if(phase===2&&h===208&&!n)onEvent('watch');
   else if(phase===2&&h===48&&b.subarray(0,name.length).equals(name)){
    const payload=b.subarray(name.length);
    if(payload.equals(Buffer.from(heartbeat)))onEvent('heartbeat');
    else{
     let values;
     try{values=voltages(payload.toString('hex'),station).at(-1)}catch{continue}
     if(values)onEvent('voltage',values);
    }
   }else if(h!==49)return stop();
  }
 });
 return {kill:stop};
}
module.exports={listen};
