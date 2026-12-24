'use strict';
const $=id=>document.getElementById(id);
const key=document.body.dataset.key||location.hash.slice(1)||sessionStorage.probe;
if(key)sessionStorage.probe=key;
if(location.hash)history.replaceState(null,'','/');
const clock=t=>new Date(t).toLocaleTimeString('zh-CN',{hour12:false});
function show(id,text,css=''){if($(id)){$(id).textContent=text;$(id).className=css}}
const buttons=Array.from(document.querySelectorAll('button'));
function disable(on){for(const b of buttons)b.disabled=on}
function render({now,watch,hb,records,lastPhone}){
 show('pc','电脑已连接','good');
 const fresh=watch&&now-watch<16000&&now>=watch;
 const alive=hb&&now-hb<30000&&now>=hb;
 show('online',!fresh?'监听中断':alive?'网关在线':hb?'心跳超时':'等待心跳',fresh&&alive?'good':'bad');
 show('hb',hb?'最近心跳 '+clock(hb):'暂无心跳');
 show('presence',now-lastPhone<6000?'局域网终端已连接':'等待手机连接',now-lastPhone<6000?'good':'');
 const t=records.find(r=>r.name==='通信测试'),p=records.find(r=>r.name!=='通信测试');
 const head=records[0];
 disable(!!head&&(head.busy||now-head.at<2500));
 if(t){
  const flag=t.busy?'等待中':'未收到';
  show('test',t.busy?'测试中…':'再次测试通信');
  show('feedback',t.busy?'电脑已收到，正在验证 MQTT':t.ok?'MQTT 往返成功　'+(Math.max(t.ack,t.echo)-t.sent)+' ms':'MQTT 往返未完成',t.busy?'':t.ok?'good':'bad');
  show('received',clock(t.at),'good');
  for(const k of ['ack','echo'])show(k,t[k]?clock(t[k]):flag,t[k]?'good':'');
 }
 if(p)show('preview',clock(p.at)+'　电脑已收到'+p.name+'，未下发');
 if(head)$('log').replaceChildren(...records.map(r=>{
  const li=document.createElement('li'),span=document.createElement('span');
  li.append(clock(r.at)+'　'+r.name,span);
  span.textContent=r.from+' / '+(r.busy?'测试中':r.ok?'往返成功':r.end?'未完成':'未下发');
  return li;
 }));
}
let generation=0;
async function request(route='status'){
 const v=++generation;
 if(route!=='status')disable(true);
 try{
  const r=await fetch('/'+route,{method:route==='status'?'GET':'POST',headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(4000)});
  if(v!==generation)return;
  if(r.status===429)return;
  if(!r.ok)throw Error(r.status===403?'请重新扫描电脑上的二维码':'电脑连接中断');
  const state=await r.json();if(v===generation)render(state);
 }catch(e){
  if(v!==generation)return;
  disable(true);show('online','网关状态未知');show('pc',e.message.includes('二维码')?e.message:'电脑连接中断','bad');
 }
}
buttons.forEach(b=>b.onclick=()=>request(b.id));
async function refresh(){await request();setTimeout(refresh,1000)}
refresh();
