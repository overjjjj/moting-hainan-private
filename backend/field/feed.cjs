'use strict';
// A one-way bridge for a local receiver. Never opens serial ports or network listeners.
const readline=require('node:readline');
// The receiver must attach the observed request to each reply. A one-word
// reply on its own cannot distinguish state (3000H) from fault (8000H).
function assembler(){
 let cycle;
 return p=>{
  if(p.type!=='exchange')return p;
  const {tx,rx,seq,time}=p;
  const fail=()=>{cycle=null;throw Error('C 厂上报缺帧、顺序错误或来源不符')};
  if(p.backfill!==false||p.retained!==false||typeof seq!=='string'||!seq.trim()||seq.length>200||
     !Number.isSafeInteger(time)||time>Date.now()||Date.now()-time>=30000||
     typeof tx!=='string'||!/^[a-f0-9]{16}$/i.test(tx)||typeof rx!=='string'||!/^(?:[a-f0-9]{2}){7,20}$/i.test(rx))fail();
  const station=parseInt(tx.slice(0,2),16);
  if(!station||station>247)fail();
  const i=require('./serial.cjs').requests(station).findIndex(q=>q.toString('hex')===tx.toLowerCase());
  if(i===0)cycle={seq,time,last:time,station,gateway:p.gateway,drive:p.drive,topic:p.topic,exchanges:[]};
  if(!cycle||cycle.gateway!==p.gateway||cycle.drive!==p.drive||cycle.topic!==p.topic||i!==cycle.exchanges.length||station!==cycle.station||seq!==cycle.seq||time<cycle.last||time-cycle.time>=30000)fail();
  cycle.exchanges.push({tx,rx});cycle.last=time;
  if(i!==2)return null;
  const full={type:'drive',source:p.source,gateway:p.gateway,drive:p.drive,topic:p.topic,seq,time:cycle.time,exchanges:cycle.exchanges,retained:false,backfill:false};
  cycle=null;return full;
 };
}
async function run(){
 const assemble=assembler();
 const [url,uid,gateway,drive,topic]=process.argv.slice(2);
 const key=process.env.HN_FEED_KEY;
 if(!/^http:\/\/127\.0\.0\.1:\d+\/feed$/.test(url)||!key||!uid||!gateway||!drive)throw Error('需要本机采集地址、轮次、模块、变频器及 HN_FEED_KEY');
 for await(const line of readline.createInterface({input:process.stdin})){
  try{
   let p;
   if(line.length>8192)throw Error('载荷过长');
   if(topic&&line.startsWith(topic+' {')){
    p=JSON.parse(line.slice(topic.length+1));
    if(p.type!=='exchange'||p.topic!==topic)throw Error('主题或记录类型不匹配');
   }else if(topic){
    const match=line.match(/^(\S+) ((?:[0-9a-fA-F]{2}){1,512})$/);
    if(!match||match[1]!==topic)throw Error('主题或载荷不匹配');
    const bytes=Buffer.from(match[2],'hex');
    const text=bytes.toString('latin1'),radio=/^[\x09\x0a\x0d\x20-\x7e]+$/.test(text);
    p={gateway,drive,topic,source:'module-live',type:radio?'radio':'push',raw:radio?text:match[2],retained:null};
   }else p=JSON.parse(line);
   if(p.gateway!==gateway||p.drive!==drive||p.source!=='module-live')throw Error('来源不符');
   p=assemble(p);if(!p)continue;
   const r=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(4000),headers:{Authorization:'Bearer '+key},body:JSON.stringify({...p,uid})});
   const result=await r.json();if(!r.ok)throw Error(result.error);
   console.log(JSON.stringify(result));
  }catch(e){process.exitCode=1;console.error('未采纳，不自动重发',e.message)}
 }
}
module.exports={assembler};
if(require.main===module)run().catch(e=>{process.exitCode=1;console.error(e.message)});

