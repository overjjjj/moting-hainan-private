'use strict';
const hour=3600000;
function reading(x){
 if(!Number.isSafeInteger(x.time)||x.time<=0||x.time>Date.now()||x.time%hour)throw Error('请使用已测得的整点读数');
 if(!['Wh','kWh'].includes(x.unit)||!Number.isSafeInteger(x.raw)||x.raw<0||!Number.isFinite(x.scale)||x.scale<=0||x.confirm!==true)throw Error('需确认非负累计原码、单位与正倍率');
 const wh=x.raw*x.scale*(x.unit==='kWh'?1000:1);
 if(!Number.isSafeInteger(Math.round(wh))||Math.abs(wh-Math.round(wh))>1e-6)throw Error('换算结果须精确到整数 Wh');
 return {time:x.time,raw:x.raw,scale:x.scale,unit:x.unit,wh:Math.round(wh),reset:x.reset===true};
}
function hourly(entries){
 const points=entries.filter(e=>e.kind==='meter').sort((a,b)=>a.time-b.time);
 return points.slice(1).map((b,i)=>{
  const a=points[i];
  const reason=b.time-a.time!==hour?'缺整点读数':b.meter!==a.meter||b.gateway!==a.gateway||b.drive!==a.drive?'换表或换绑':a.scale!==b.scale||a.unit!==b.unit?'换算变化':b.reset||b.wh<a.wh?'复位或倒退':'';
  return {begin:a.time,end:b.time,meter:b.meter,kwh:reason?null:(b.wh-a.wh)/1000,reason,refs:[a.ref,b.ref]};
 });
}
module.exports={reading,hourly};
