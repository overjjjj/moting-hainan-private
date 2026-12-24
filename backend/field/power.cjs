'use strict';
const {randomUUID}=require('node:crypto');
const methods=['实测','功率积分','估算','参考估算'],H=3600000;
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const text=v=>{check(typeof v==='string'&&v.trim()&&v.length<=160,'缺少模板或证据字段');return v.trim()};
const factor=v=>Number.isFinite(v)&&v>=0&&v<=1;
function profile(x,d,at){
 check(methods.slice(1).includes(x.method)&&['进线','输出'].includes(x.side)&&x.confirm===true&&
  (!x.source||x.source==='现场核对'),'请确认计量方法与计量侧');
 const p={id:d.id,kind:'powerProfile',uid:randomUUID(),at,drive:d.b.drive,gateway:d.b.gateway,binding:d.meterBinding||d.uid,
  method:x.method,side:x.side,range:text(x.range),vendor:text(x.vendor),model:text(x.model),version:text(x.version),
  ref:text(x.ref),by:text(x.by),unit:x.unit,scale:x.scale,maxGap:x.maxGap,source:'现场核对'};
 check(Number.isInteger(x.maxGap)&&x.maxGap>0&&x.maxGap<=3600&&Number.isFinite(x.scale)&&x.scale>0,'请核对倍率与采样间隔（1 至 3600 秒）');
 if(x.side==='输出'){check(x.pwm===true,'请确认 PWM 测量适用性');p.pwm=true}
 if(x.method==='功率积分'){
  check(x.active===true&&['W','kW'].includes(x.unit),'仅支持实际有功功率');p.active=true;
 }else{
  check(x.unit==='V/A'&&x.scale===1&&x.balanced===true,'需已换算的平衡三相线电压、线电流有效值');
  p.balanced=true;
  if(x.method==='参考估算'){
   check(factor(x.pf)&&Number.isSafeInteger(x.start)&&Number.isSafeInteger(x.end)&&x.end>Math.max(at,x.start)&&x.start>0,'请核对校准因数和有效期');
   Object.assign(p,{pf:x.pf,load:text(x.load),start:x.start,end:x.end,calibration:text(x.calibration)});
   if(x.correction!=null){
    check(Number.isFinite(x.correction)&&x.correction>0,'修正系数无效');
    p.correction=x.correction;p.correctionRef=text(x.correctionRef);
   }
  }
 }
 return p;
}
function sample(db,d,x,at,begin){
 check(typeof x.profile==='string'&&Number.isSafeInteger(x.time)&&x.time<=at&&(x.time>=begin||x.backfill===true)&&
  x.retained===false&&typeof x.backfill==='boolean'&&typeof x.valid==='boolean'&&typeof x.reset==='boolean','采样时间或质量标记无效');
 check(typeof x.side==='string'&&methods.slice(1).includes(x.method),'方法或计量侧无效');
 const record=db.prepare(`SELECT entry FROM evidence WHERE job=? AND json_extract(entry,'$.kind')='powerProfile'
  AND json_extract(entry,'$.method')=? AND json_extract(entry,'$.side')=? AND json_extract(entry,'$.at')<=? ORDER BY rowid DESC LIMIT 1`).get(d.id,x.method,x.side,x.time);
 const p=record&&JSON.parse(record.entry);
 check(p&&p.uid===x.profile&&p.binding===x.binding&&p.binding===(d.meterBinding||d.uid)&&p.drive===x.drive&&p.gateway===x.gateway&&
  p.unit===x.unit&&p.scale===x.scale&&p.range===x.range,'模板、单位或绑定不符');
 const {method,side,range,binding,unit,scale,version,maxGap}=p;
 const a={method,side,range,binding,unit,scale,version,maxGap,profile:p.uid,kind:'power',time:x.time,seq:text(x.seq),ref:text(x.ref),valid:x.valid,reset:x.reset,backfill:x.backfill};
 const prev=db.prepare("SELECT max(json_extract(body,'$.time')) AS t FROM packets WHERE json_extract(body,'$.profile')=? AND json_extract(body,'$.type')='power'").get(p.uid);
 a.revision=x.backfill||prev.t>x.time;
 if(!a.valid){a.reason='无效样本';return a}
 if(method==='功率积分'){
  check(x.quantity==='active'&&Number.isFinite(x.raw)&&x.raw>=0,'需要非负实际有功功率');
  a.raw=x.raw;a.watts=x.raw*scale*(unit==='kW'?1000:1);
 }else{
  const read=k=>{
   const v=x[k];
   check(v?.side===side&&v.time===x.time&&Number.isFinite(v.value)&&v.value>=0,'需同侧同时刻有效值');
   return v.value;
  };
  check(x.quantity==='line-rms'&&x.balanced===true,'需平衡三相线电压和线电流有效值');
  a.volts=read('voltage');a.amps=read('current');
  if(method==='估算'){
   a.pf=read('factor');check(x.factor.kind==='measured-total'&&factor(a.pf),'总功率因数无效');
  }else{
   a.load=text(x.load);a.pf=p.pf;
   if(a.load!==p.load||x.time<p.start||x.time>=p.end){a.valid=false;a.reason='校准过期或工况不符';return a}
  }
  a.watts=Math.sqrt(3)*a.volts*a.amps*a.pf*(p.correction??1);
 }
 check(Number.isFinite(a.watts)&&a.watts<=Number.MAX_SAFE_INTEGER,'功率超出范围');
 return a;
}
// Split only covered intervals. A partial hour is never combined with another method or template.
function integrate(points,cutoff){
 const slots=new Map();
 points.sort((a,b)=>a.time-b.time);
 let a;
 for(let i=0;i<points.length;i++){
  let b=points[i];
  if(points[i+1]?.time===b.time){
   const duplicates=[b.uid];
   while(points[i+1]?.time===b.time)duplicates.push(points[++i].uid);
   b={...b,valid:false,reason:'同一时刻样本冲突',duplicates};
  }
  if(a&&a.time<cutoff){
   const dt=b.time-a.time;
   const reason=!a.valid||!b.valid?a.reason||b.reason||'无效样本':b.reset?'复位':
    ['profile','binding','gateway','drive','side','range'].some(k=>a[k]!==b[k])?'模板或绑定变化':dt>a.maxGap*1000?'采样间隔过长':'';
   for(let t=a.time;t<Math.min(b.time,cutoff);){
    const begin=Math.floor(t/H)*H,end=begin+H,to=Math.min(end,b.time);
    const h=slots.get(begin)||{begin,end,method:a.method,covered:0,sum:0,wh:null,profile:a.profile,range:a.range,binding:a.binding,ids:new Set(),revision:false};
    if(reason){if(h.reason!=='同一时刻样本冲突')h.reason=reason}
    else{
     const w=a.watts+(b.watts-a.watts)*((t-a.time)+(to-a.time))/(2*dt);
     h.sum+=w*(to-t)/H;h.covered+=to-t;
    }
    for(const id of [...(a.duplicates||[a.uid]),...(b.duplicates||[b.uid])])h.ids.add(id);h.revision||=a.revision||b.revision;
    slots.set(begin,h);t=reason&&b.time-to>H?Math.floor((b.time-1)/H)*H:to;
   }
  }
  a=b;
 }
 for(const h of slots.values()){
  if(h.covered===H&&!h.reason)h.wh=h.sum;
  else h.reason||='小时覆盖不足';
 }
 return slots;
}
module.exports={methods,profile,sample,integrate};
