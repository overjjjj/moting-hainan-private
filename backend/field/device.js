'use strict';
const $=id=>document.getElementById(id),code=location.hash.slice(1);
const invited=code.startsWith('I-');
if(invited){
 $('install').open=true;$('password').hidden=true;$('pin').disabled=true;
 $('master').hidden=false;$('exclusive').required=true;
 $('install').querySelector('summary').textContent='扫码安装';
}
let current;
async function get(pin){
 const started=performance.now();
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),4500);
 try{
  const r=await fetch('/current',{method:'POST',body:JSON.stringify({code,pin:invited?undefined:pin,exclusive:$('exclusive').checked,installer:pin!==undefined?$('installer').value:undefined}),signal:ctrl.signal});
  const data=await r.json();
  if(!r.ok)throw Error(data.error);
  if(pin===undefined){
   current=data;
   watchSamples(r,started,[data],()=>{
    if(current!==data)return;
    $('metrics').replaceChildren();$('time').textContent='';$('state').textContent='暂无有效现场读数';$('source').textContent='通信状态待更新';
   });
  }
  return data;
 }finally{clearTimeout(timer)}
}
async function refresh(){
 try{
  const d=await get(),v=d.values;
  $('title').textContent=d.name;$('id').textContent=d.id;
  $('source').textContent=d.link||'现场只读';
  $('install').hidden=d.active||!['待安装','安装中'].includes(d.status);
  $('state').textContent=v?({1:'正转运行',2:'反转运行',3:'停机'})[v.state]||'状态待核':d.active?'暂无有效现场读数':d.status;
  $('time').textContent=v?'最近读数 '+new Date(d.time).toLocaleString('zh-CN'):'';
  $('metrics').replaceChildren();
  if(v)for(const [label,value] of [['母线电压',Number.isFinite(v.bus)?v.bus.toFixed(1)+' V':'未知'],['故障状态',d.fault||'未知'],['运行频率','原值 '+(v.hz??'未知')+'（倍率待核）']]){
   const row=document.createElement('section');const reading=document.createElement('b');reading.textContent=value;row.append(label,reading);$('metrics').append(row);
  }
 }catch(err){
  current=null;$('source').textContent='通信状态未知';$('state').textContent=invited&&err.message.includes('安装码')?err.message:'无法获取状态，请核对标签与网络';$('metrics').replaceChildren();$('time').textContent='';$('install').hidden=true;
 }
 setTimeout(refresh,2500);
}
document.querySelector('form').onsubmit=async e=>{
 e.preventDefault();
 const b=e.target.querySelector('button');if(b.disabled)return;b.disabled=true;
 try{const r=await get($('pin').value);sessionStorage.work=r.key;location.replace('/')}
 catch(err){$('message').textContent=err instanceof TypeError||err.name==='TimeoutError'?'连接中断，请核对网络和任务状态':err.message;b.disabled=false}
};
window.onhashchange=()=>location.reload();
refresh();
