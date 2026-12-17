'use strict';
// A one-way bridge for a local receiver. Never opens serial ports or network listeners.
const readline=require('node:readline');
async function run(){
 const [url,uid,gateway,drive,topic]=process.argv.slice(2);
 const key=process.env.HN_FEED_KEY;
 if(!/^http:\/\/127\.0\.0\.1:\d+\/feed$/.test(url)||!key||!uid||!gateway||!drive)throw Error('需要本机采集地址、轮次、模块、变频器及 HN_FEED_KEY');
 for await(const line of readline.createInterface({input:process.stdin})){
  try{
   let p;
   if(topic){
    const match=line.match(/^(\S+) ((?:[0-9a-fA-F]{2}){1,512})$/);
    if(!match||match[1]!==topic)throw Error('主题或载荷不匹配');
    const bytes=Buffer.from(match[2],'hex');
    const text=bytes.toString('latin1'),radio=/^[\x09\x0a\x0d\x20-\x7e]+$/.test(text);
    p={gateway,drive,topic,source:'module-live',type:radio?'radio':'push',raw:radio?text:match[2],retained:null};
   }else p=JSON.parse(line);
   if(p.gateway!==gateway||p.drive!==drive||p.source!=='module-live')throw Error('来源不符');
   const r=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(4000),headers:{Authorization:'Bearer '+key},body:JSON.stringify({...p,uid})});
   const result=await r.json();if(!r.ok)throw Error(result.error);
   console.log(JSON.stringify(result));
  }catch(e){process.exitCode=1;console.error('未采纳，不自动重发',e.message)}
 }
}
run().catch(e=>{process.exitCode=1;console.error(e.message)});

