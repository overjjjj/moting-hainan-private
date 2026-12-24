'use strict';
const {methods,integrate}=require('./power.cjs');
const hour=3600000;
function reading(x){
 if(!Number.isSafeInteger(x.time)||x.time<=0||x.time>Date.now()||x.time%hour)throw Error('请使用已测得的整点读数');
 if(!['Wh','kWh'].includes(x.unit)||!Number.isSafeInteger(x.raw)||x.raw<0||!Number.isFinite(x.scale)||x.scale<=0||x.confirm!==true)throw Error('需确认非负累计原码、单位与正倍率');
 const [decimal,exponent='0']=String(x.scale).split('e');
 const places=(decimal.split('.')[1]||'').length-Number(exponent)-(x.unit==='kWh'?3:0);
 const numerator=BigInt(x.raw)*BigInt(decimal.replace('.',''))*10n**BigInt(Math.max(0,-places));
 const divisor=10n**BigInt(Math.max(0,places));
 const wh=Number(numerator/divisor);
 if(numerator%divisor||!Number.isSafeInteger(wh))throw Error('换算结果须精确到整数 Wh');
 return {time:x.time,raw:x.raw,scale:x.scale,unit:x.unit,wh,reset:x.reset===true};
}
function hourly(entries){
 const sides=new Set(entries.filter(e=>e.kind==='meter').map(e=>e.side));
 if(sides.size>1)return [...sides].flatMap(side=>hourly(entries.filter(e=>e.kind==='meter'&&e.side===side))).sort((a,b)=>a.begin-b.begin);
 const points=entries.filter(e=>e.kind==='meter').sort((a,b)=>a.time-b.time);
 return points.slice(1).map((b,i)=>{
  const a=points[i];
  const reason=b.time-a.time!==hour?'缺整点读数':b.meter!==a.meter||b.gateway!==a.gateway||b.drive!==a.drive||a.binding!==b.binding||a.side!==b.side||a.range!==b.range?'换表或换绑':a.scale!==b.scale||a.unit!==b.unit?'换算变化':b.reset||b.wh<a.wh?'复位或倒退':'';
  return {begin:a.time,end:b.time,meter:b.meter,side:b.side,wh:reason?null:b.wh-a.wh,kwh:reason?null:(b.wh-a.wh)/1000,reason,refs:[a.ref,b.ref]};
 });
}

const day=24*hour,offset=8*hour;
const floorDay=t=>Math.floor((t+offset)/day)*day-offset;
function calendar(t){
 const stamp=new Date(t+offset),year=stamp.getUTCFullYear(),month=stamp.getUTCMonth();
 const today=floorDay(t),week=today-((stamp.getUTCDay()+6)%7)*day;
 return {today,week,month:Date.UTC(year,month,1)-offset,year:Date.UTC(year,0,1)-offset};
}
function summary(entries,{now=Date.now(),since=0,side='进线',method='自动',period,date,admin=false}={}){
 const cutoff=Math.floor(now/hour)*hour,firstAllowed=Math.ceil(since/hour)*hour;
 const points=entries.filter(p=>p.kind==='meter'&&p.side===side&&p.forward===true&&p.binding&&p.ref&&p.range&&p.time>=firstAllowed&&p.time<=cutoff)
  .sort((a,b)=>a.time-b.time);
 if(!['自动',...methods].includes(method))throw Error('计量方法无效');
 const byTime=new Map(points.map(p=>[p.time,p]));
 const samples=entries.filter(p=>p.kind==='power'&&p.source==='module-live'&&p.side===side&&p.time>=firstAllowed&&p.time<=now&&p.retained===false);
 const available=method==='自动'?methods:[method];
 const candidates=new Map(),index=new Map();
 // One physical scope per automatic report. Meter registration takes precedence.
 const latest=samples.reduce((a,b)=>!a||a.time<b.time?b:a,null);
 const range=method==='自动'?points.at(-1)?.range||latest?.range:null;
 let first=cutoff;
 for(const name of available){
  let rows;
  if(name==='实测'){
   first=Math.min(first,points[0]?.time??cutoff);
   rows=hourly(points).map(h=>{
    const a=byTime.get(h.begin),b=byTime.get(h.end);
    return {...h,method:name,binding:a.binding,range:a.range,revision:!!(a.revision||b?.revision),ids:[a.uid,b?.uid]};
   });
  }else{
   const series=samples.filter(p=>p.method===name);
   rows=integrate(series,cutoff).values();
   if(series.length)first=Math.min(first,Math.floor(series[0].time/hour)*hour);
  }
  for(const h of rows){
   if(range&&h.range!==range){h.wh=null;h.reason='计量范围不一致'}
   if(!candidates.has(h.begin))candidates.set(h.begin,[]);
   candidates.get(h.begin).push(h);
   if(h.wh!=null&&!index.has(h.begin))index.set(h.begin,h);
  }
 }
 const hours=[...index.values()].sort((a,b)=>a.begin-b.begin);
 const empty=method==='实测'&&!points.length||method==='自动'&&!points.length&&!samples.length?'未核表':'未采集';
 function total(begin,end){
  const allowedStart=Math.min(end,Math.max(firstAllowed,begin));
  const expected=(end-begin)/hour;
  let wh=0,valid=0;
  const sources=Object.fromEntries(methods.map(k=>[k,{hours:0,kwh:null}]));
  for(const h of hours)if(h.begin>=allowedStart&&h.end<=end&&h.wh!=null){
   wh+=h.wh;valid++;
   const s=sources[h.method];s.hours++;s.kwh=(s.kwh??0)+h.wh/1000;
  }
  if(!Number.isFinite(wh)||wh>Number.MAX_SAFE_INTEGER)throw Error('累计电量超出安全范围');
  const complete=valid>0&&valid===expected;
  const status=since&&end<=firstAllowed?'无授权时段':empty==='未核表'?empty:!expected?'待结算':!valid?empty:complete?'完整':'不完整';
  const used=methods.filter(k=>sources[k].hours);
  const label=used.length<2?used[0]||'':used.some(k=>k.includes('估算'))?'混合来源（含估算）':'混合来源';
  return {begin,end,sources,label,measured:sources.实测.kwh,allowedStart,expected,valid,complete,status,wh:valid?wh:null,kwh:valid?wh/1000:null,
   total:complete?wh/1000:null,average:complete?wh/1000/expected:null,effective:valid?wh/1000/valid:null};
 }
 const {today,week,month,year}=calendar(cutoff);
 const result={side,method,range,cutoff,runAverage:null,today:total(today,cutoff),week:total(week,cutoff),
  lastWeek:total(week-7*day,week),month:total(month,cutoff),year:total(year,cutoff),
  last24:total(cutoff-day,cutoff),yesterday:total(today-day,today),cumulative:total(first,cutoff)};
 function slot(t){
  const h=index.get(t),a=byTime.get(t),b=byTime.get(t+hour);
  const wh=h?.wh??null;
  const choices=candidates.get(t)||[];
  const reason=wh!==null?'':choices[0]?.reason||(empty==='未核表'?empty:available.includes('实测')&&points.length?'缺整点读数':'缺完整功率样本');
  const row={begin:t,end:t+hour,method:h?.method||'',wh,kwh:wh===null?null:wh/1000,reason};
  if(admin){
   if(available.includes('实测'))row.readings=[a,b].map(p=>p?.side===side?p:null);
   row.basis=choices.map(c=>({method:c.method,profile:c.profile,range:c.range,binding:c.binding,ids:[...c.ids].filter(Boolean),
    revision:!!c.revision,coveredMs:c.covered??(c.wh!=null?hour:0),reason:c.reason||'',kwh:c.wh==null?null:c.wh/1000}));
   if(h)Object.assign(row,{meter:h.meter,range:h.range,revision:!!h.revision});
  }
  return row;
 }
 result.recent=Array.from({length:24},(_,i)=>cutoff-(24-i)*hour).filter(t=>t>=firstAllowed).map(slot);
 if(period){
  const t=date?Date.parse(date+'T00:00:00+08:00'):today;
  if(!Number.isSafeInteger(t)||t<0||t>today||date&&new Date(t+offset).toISOString().slice(0,10)!==date)throw Error('统计日期无效');
  const c=calendar(t),start={day:t,yesterday:today-day,rolling:cutoff-day,week:c.week,previous:week-7*day,seven:t-6*day,month:c.month,year:c.year}[period];
  if(!Number.isFinite(start))throw Error('周期无效');
  const next=(v,yearly=false)=>{
   const d=new Date(v+offset);
   return Date.UTC(d.getUTCFullYear()+(yearly?1:0),d.getUTCMonth()+(yearly?0:1),1)-offset;
  };
  const daily=['day','rolling','yesterday'].includes(period);
  const end=Math.min(cutoff,period==='year'?next(start,true):period==='month'?next(start):start+(daily?1:7)*day);
  result.selected=total(start,end);result.rows=[];
  for(let v=start;v<end;){
   const until=Math.min(end,period==='year'?next(v):v+(daily?hour:day));
   if(until>firstAllowed)result.rows.push(daily?slot(v):total(v,until));
   v=until;
  }
  if(admin){
   const detail=daily?result.rows:Array.from({length:(end-start)/hour},(_,i)=>slot(start+i*hour));
   if(!daily)result.hours=detail;
   result.missing=detail.filter(r=>r.reason).map(({begin,reason})=>({begin,reason}));
   const ids=new Set(detail.flatMap(r=>r.basis.flatMap(b=>b.ids)));
   result.samples=samples.filter(p=>ids.has(p.uid)).map(({topic,...p})=>p);
  }
 }
 return result;
}
module.exports={reading,hourly,summary};
