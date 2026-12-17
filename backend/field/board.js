'use strict';
const $=id=>document.getElementById(id),motor=$('motor');
let list=[],pinned='';
const state=d=>!d?.active?'未接入':!d.values?'暂无有效读数':({1:'正转运行',2:'反转运行',3:'停机'})[d.values.state]||'待核实';
const src=d=>d.source==='usb-rs485'?'USB 直读':'暂无新读数';
function draw(){
 const d=list.find(r=>r.id===pinned)||list[0],v=d?.values;
 $('progress').innerHTML=['档案已建','分配安装','检测通过','工人提交','技术复核'].map((k,i)=>'<div class="'+(d&&i<d.stage?'complete':'')+'">0'+(i+1)+'　'+k+'</div>').join('');
 $('counts').innerHTML=['全部设备','待安装 / 复核','现场已复核','有新读数'].map((k,i)=>'<div>'+k+'<b>'+[list.length,list.filter(x=>!x.active).length,list.filter(x=>x.active).length,list.filter(x=>x.values).length][i]+'</b></div>').join('');
 if(motor.options.length!==list.length||list.some((x,i)=>motor.options[i].value!==x.id||motor.options[i].text!==x.name+'　'+x.id))motor.replaceChildren(...list.map(x=>new Option(x.name+'　'+x.id,x.id)));
 motor.value=d?.id||'';motor.disabled=!d;
 $('state').textContent=d?state(d):'等待建档';$('state').className=v?'ok':'';
 $('where').textContent=d?[d.farm,d.pond].filter(Boolean).join(' / '):'';
 $('source').textContent=d?src(d):'';
 $('bus').textContent=Number.isFinite(v?.bus)?v.bus.toFixed(1):'—';$('stamp').textContent=v?'最近读数 '+new Date(d.time).toLocaleString('zh-CN'):d?.status||'';
 $('metrics').replaceChildren();
 for(const [key,val] of [...(d?.rated||[]),['运行频率',v?('原值 '+(v.hz??'未知')+'（倍率待核）'):'—'],['转速',v?('原值 '+(v.rpm??'未知')):'—'],['故障状态',d?.fault||'—']]){
  const k=document.createElement('dt'),a=document.createElement('dd');k.textContent=key;a.textContent=val;$('metrics').append(k,a);
 }
 const body=document.querySelector('tbody');body.replaceChildren();
 for(const r of list){
  const tr=body.insertRow();if(d===r)tr.className='selected';tr.onclick=()=>{pinned=r.id;draw()};
  for(const val of [r.name+'　'+r.id,[r.farm,r.pond].filter(Boolean).join(' / '),src(r),r.status,state(r)])tr.insertCell().textContent=val;
 }
}
motor.onchange=()=>{pinned=motor.value;draw()};
$('full').onclick=async()=>{
 try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
 catch{$('full').textContent='无法全屏';setTimeout(()=>$('full').textContent='全屏',2500)}
};
async function poll(){
 try{
  list=(await (await fetch('/board-data',{signal:AbortSignal.timeout(4000)})).json()).filter(r=>!r.demo).map(r=>r.source==='usb-rs485'?r:{...r,values:null,fault:null});
  list.sort((a,b)=>b.updated-a.updated);draw();$('clock').textContent=new Date().toLocaleString('zh-CN');
 }catch{list=[];draw();document.querySelectorAll('#counts b').forEach(b=>b.textContent='—');$('state').textContent='网关连接中断'}
 setTimeout(poll,2000);
}
poll();
