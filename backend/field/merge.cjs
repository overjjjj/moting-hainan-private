'use strict';
const {createHash}=require('node:crypto');
const {seal,open}=require('./transfer.cjs');
const keys=['customer','farm','address','cityCode'];
const checksum=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function check(ok,message='同步档案无效'){if(!ok)throw Error(message)}
function binding(d){
 check(d.assignment&&d.b&&!d.closed,'仅支持已分配且未归档的设备');
 return checksum([d.uid,d.id,d.p.serial,d.b.drive,d.b.gateway,d.assignment.tenant]);
}
function values(d){
 return {customer:d.assignment.customer,farm:d.assignment.farm,address:d.site.address,cityCode:d.assignment.cityCode||''};
}
// Each field keeps only revision digests of its ancestors, never wall-clock ordering.
function revision(key,value,parents=[]){
 const prior=[...new Set(parents.flatMap(p=>[p.rev,...p.prior]))].sort();
 return {value,prior,rev:checksum([key,value,prior])};
}
function snapshot(d){
 const data=values(d);
 return Object.fromEntries(keys.map(k=>{
  const old=d.versions?.[k];
  return [k,old?.value===data[k]?old:revision(k,data[k],old?[old]:[])];
 }));
}
function update(d,before){
 d.versions=before;
 d.versions=snapshot(d);
}
function exportFields(d,password){
 return {blob:seal({kind:'hn-profile-4',binding:binding(d),fields:snapshot(d)},password)};
}
function plan(d,x){
 const p=open(x.blob,x.password);
 check(p.kind==='hn-profile-4'&&p.binding===binding(d),'档案来源、设备绑定或租户不一致');
 const local=snapshot(d);
 const rows=keys.map(key=>{
  const a=local[key],b=p.fields[key];
  check(typeof b?.value==='string'&&b.value===b.value.trim()&&!/[\x00-\x1f]/.test(b.value));
  check(key==='cityCode'?/^(46\d{4})?$/.test(b.value):b.value.length>0&&b.value.length<=(key==='address'?180:100));
  check(Array.isArray(b.prior)&&b.prior.every(h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h))&&b.rev===checksum([key,b.value,b.prior]));
  const kind=a.rev===b.rev?'same':a.prior.includes(b.rev)?'local':b.prior.includes(a.rev)?'remote':a.value===b.value?'join':'conflict';
  return {key,kind,local:a.value,remote:b.value};
 });
 return {rows,local,remote:p.fields,stamp:checksum([d.ver,p.binding,local,p.fields])};
}
function preview(d,x){
 const {rows,stamp}=plan(d,x);
 return {rows,stamp,ver:d.ver};
}
function apply(d,x,sign){
 const {rows,local,remote,stamp}=plan(d,x);
 check(x.stamp===stamp,'预览已变化，请重新核对');
 check(typeof x.reason==='string'&&x.reason.trim()&&x.reason.length<=200,'请填写合并依据');
 const signer=sign(x);
 const changes=[];
 for(const row of rows){
  const {key,kind}=row;
  if(kind==='same'||kind==='local')continue;
  const choice=kind==='conflict'?x.choices?.[key]:'remote';
  check(['local','remote'].includes(choice),'每个冲突字段都需明确选择');
  const next=kind==='remote'?remote[key]:revision(key,row[choice],[local[key],remote[key]]);
  local[key]=next;
  if(key==='address')d.site.address=next.value;
  else d.assignment[key]=next.value||null;
  changes.push({...row,choice});
 }
 check(changes.length,'本机已包含全部变更，无需重复导入');
 d.versions=local;
 d.correction={...signer,at:Date.now(),reason:x.reason.trim(),stamp,changes};
}
module.exports={values,snapshot,update,exportFields,preview,apply};
