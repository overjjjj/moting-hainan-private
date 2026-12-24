'use strict';
const $=id=>document.getElementById(id);
const points=[];
let faultUntil=0,expires=0,last=0,breakLine=false;
function clock(t){return new Date(t+28800000).toISOString().slice(11,19)}
function clear(title){
 expires=0;
 $('bus').textContent=$('out').textContent='—';
 $('state').textContent=title;
 $('state').className='';
 breakLine=true;
}
function tick(){
 $('clock').textContent='北京时间　'+clock(Date.now());
 if(faultUntil&&Date.now()>=faultUntil){$('faults').textContent='故障信息已过期';faultUntil=0}
 if(expires&&Date.now()>=expires)clear('数据已过期');
}
function update(data){
 const {received,expires:until,title}=data;
 faultUntil=data.faultUntil||0;
 const panel=$('faults');
 panel.textContent='故障信息未采集或已过期';
 if(faultUntil>Date.now()&&data.faults?.length){
  panel.replaceChildren(...data.faults.map(f=>{
   const box=document.createElement('div'),note=document.createElement('small');
   box.className=f.kind;box.textContent=f.title;note.textContent=f.detail;box.append(note);return box;
  }));
 }
 if(data.stamp)$('stamp').textContent=data.stamp;
 if(!until||until<=Date.now()||received<last){
  clear(until?'数据已过期':title);return;
 }
 expires=until;
 $('state').textContent=title;
 $('state').className='ok';
 $('bus').textContent=data.bus;
 $('out').textContent=data.out;
 if(received>last){
  points.push({t:received,v:Number(data.bus),gap:breakLine||received-last>10000});
  last=received;breakLine=false;
  while(points[0].t<last-300000)points.shift();
  draw();
 }
}
const canvas=$('graph');
function draw(){
 const w=canvas.clientWidth,h=canvas.clientHeight,s=devicePixelRatio;
 canvas.width=Math.round(w*s);canvas.height=Math.round(h*s);
 const c=canvas.getContext('2d');
 c.scale(s,s);c.font='13px Arial';c.fillStyle='#9db4c7';
 if(!points.length){c.textAlign='center';c.fillText('等待云端电压样本',w/2,h/2);return}
 const vals=points.map(p=>p.v),low=Math.min(...vals),high=Math.max(...vals);
 const step=Math.max(0.1,Math.ceil((high-low)*10/3)/10),mid=(low+high)/2;
 const span=Math.max(30000,last-points[0].t),start=last-span;
 const x=t=>56+(w-90)*(t-start)/span,y=v=>10+(h-40)*(0.5-(v-mid)/(4*step));
 c.textAlign='right';c.lineWidth=1;c.strokeStyle='#284150';
 for(let i=-2;i<=2;i++){
  const v=mid+step*i;
  c.fillText(v.toFixed(1),46,y(v)+4);
  c.beginPath();c.moveTo(56,y(v));c.lineTo(w-34,y(v));c.stroke();
 }
 c.textAlign='center';
 for(let i=0;i<=4;i++){const t=start+span*i/4;c.fillText(clock(t),x(t),h-5)}
 c.lineWidth=2;c.lineJoin='round';c.strokeStyle='#51e5c6';c.fillStyle='#51e5c6';
 c.beginPath();
 points.forEach((p,i)=>{if(!i||p.gap)c.moveTo(x(p.t),y(p.v));else c.lineTo(x(p.t),y(p.v))});
 c.stroke();
 points.forEach((p,i)=>{
  c.beginPath();c.arc(x(p.t),y(p.v),i===points.length-1?4:2,0,2*Math.PI);c.fill();
 });
 $('points').textContent='最多 5 分钟　'+points.length+' 个样本';
 $('range').textContent='最低 '+low.toFixed(1)+' V　　　 最高 '+high.toFixed(1)+' V　　　 末次 '+clock(last);
}
$('refresh').onclick=()=>window.cloud301.refresh();
function full(){if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen()}
$('full').onclick=full;
document.addEventListener('fullscreenchange',()=>{$('full').textContent=document.fullscreenElement?'退出全屏　F11':'全屏　F11'});
window.addEventListener('keydown',e=>{if(e.key==='F11'){e.preventDefault();full()}});
let rows=[],key='',generation=0;
function select(){
 const current=rows.find(r=>r.id===$('motor').value);
 if(!current)return;
 const identity=current.id+'|'+current.binding+'|'+current.code;
 if(identity!==key){
  key=identity;points.length=0;last=0;clear('等待读数');draw();
  $('points').textContent='本次选择后开始记录';$('range').textContent='等待有效上报';$('stamp').textContent='—';
  $('link').textContent=current.gateway?current.gateway+' / 站 '+current.station:'未接入';
  $('label').textContent=current.id;
  const qr=$('qr'),version=++generation;
  qr.width=qr.height=410;
  window.cloud301.qr(current.code).then(matrix=>{
   if(version!==generation)return;
   const ctx=qr.getContext('2d');
   ctx.fillStyle='white';ctx.fillRect(0,0,410,410);ctx.fillStyle='black';
   matrix.forEach((row,y)=>row.forEach((v,x)=>{if(v)ctx.fillRect(40+x*10,40+y*10,10,10)}));
  });
 }
 update(current);
}
$('motor').onchange=select;
window.cloud301.listen(data=>{
 if(!data.rows){
  rows=[];$('motor').disabled=true;
  update(data);return;
 }
 if(data.simulation){
  document.body.classList.add('sim');
  document.querySelector('.tag').textContent='离线模拟 · 只读';
  $('transport').textContent='本地样本';$('origin').textContent='模拟数据';
  $('timeLabel').textContent='模拟时间';$('hint').textContent='每 3 秒重复显示离线测试样本，不连接现场。';
 }
 rows=data.rows;
 const menu=$('motor'),id=menu.value;
 menu.disabled=false;
 if(rows.map(r=>r.id).join()!==Array.from(menu.options,o=>o.value).join()){
  menu.replaceChildren(...rows.map(r=>new Option(r.id,r.id)));
  if(rows.some(r=>r.id===id))menu.value=id;
 }
 select();
});
new ResizeObserver(draw).observe(canvas);
tick();setInterval(tick,500);
