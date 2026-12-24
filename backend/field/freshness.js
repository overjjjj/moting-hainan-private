'use strict';
// Use server time, not the phone's wall clock. Never wait for the next poll to hide a stale value.
function watchSamples(response,started,rows,redraw){
 const stamp=Number(response.headers.get('X-Sample-Clock'))||Date.now();
 const deadlines=rows.filter(d=>d.values&&Number.isSafeInteger(d.time)).map(d=>({d,at:started+30000-(stamp-d.time)}));
 function expire(initial){
  const now=performance.now();
  let next=Infinity,changed=false;
  for(const {d,at} of deadlines){
   if(!d.values)continue;
   if(now<at){next=Math.min(at,next);continue}
   d.values=null;d.fault=null;d.source=null;d.time=null;
   if(d.link)d.link='通信状态待更新';
   if(d.preflight)d.preflight={reason:'缺少有效的变频器读数'};
   changed=true;
  }
  if(changed&&!initial)redraw();
  if(next!==Infinity)setTimeout(()=>expire(false),Math.max(1,next-performance.now()));
 }
 expire(true);
}
