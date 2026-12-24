'use strict';
const net=require('node:net'),{randomBytes}=require('node:crypto');
const str=s=>Buffer.concat([Buffer.from([0,Buffer.byteLength(s)]),Buffer.from(s)]);
function packet(h,...fields){
 const b=Buffer.concat(fields);
 if(b.length>=128)throw Error('packet too large');
 return Buffer.concat([Buffer.from([h,b.length]),b]);
}
// One clean MQTT 3.1.1 session. Only publish a non-retained random nonce to a fresh test topic.
function probe(mark){
 return new Promise(resolve=>{
  const id=randomBytes(10).toString('hex'),topic=str('sim/'+id+'/check');
  const nonce=randomBytes(12).toString('hex');
  const socket=net.connect(1883,'test.mosquitto.org');
  let stage=0,buf=Buffer.alloc(0),ack=false,echo=false;
  const timeout=setTimeout(()=>finish(false),12000);
  function finish(ok){
   if(stage===4)return;
   stage=4;clearTimeout(timeout);socket.destroy();resolve(ok);
  }
  socket.on('error',()=>finish(false)).on('close',()=>finish(false));
  socket.on('connect',()=>socket.write(packet(16,str('MQTT'),Buffer.from([4,2,0,30]),str(id))));
  socket.on('data',chunk=>{
   buf=Buffer.concat([buf,chunk]);
   while(buf.length>=2&&stage!==4){
    const [h,n]=buf;
    if(n>127)return finish(false);
    if(buf.length<n+2)return;
    const b=buf.subarray(2,n+2);buf=buf.subarray(n+2);
    if(stage===0&&h===32&&b.toString('hex')==='0000'){
     stage=1;socket.write(packet(130,Buffer.from([0,1]),topic,Buffer.from([0])));
    }else if(stage===1&&h===144&&b.toString('hex')==='000100'){
     stage=2;mark('sent');socket.write(packet(50,topic,Buffer.from([0,2]),Buffer.from(nonce)));
    }else if(stage===2&&h===64&&b.toString('hex')==='0002'){
     ack=true;mark('ack');
    }else if(stage===2&&h===48&&b.equals(Buffer.concat([topic,Buffer.from(nonce)]))){
     echo=true;mark('echo');
    }else if(h!==49)return finish(false);
    if(ack&&echo)finish(true);
   }
  });
 });
}
module.exports=probe;
