(function(){
'use strict';

const root=document.getElementById('app');
document.body.dataset.productView='monitor';
const ui={view:'monitor',monitorPage:'overview'};
const e=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
const state={devices:[],alarms:[],commands:[],now:new Date().toISOString()};
const toast=text=>{const t=document.getElementById('toasts');const note=document.createElement('div');note.className='toast';note.setAttribute('role','status');note.textContent=text;t.replaceChildren(note);setTimeout(()=>note.remove(),2600)};
const device=id=>state.devices.find(x=>x.id===id);
const samples=new Map();
// SVG label sizes are in viewBox units. Keep the rendered text on the same scale as the panels.
function fitLabels(){
 for(const label of root.querySelectorAll('.mon-map text,.mon-map tspan,.mp-history-chart text')){
  const scale=label.getScreenCTM()?.a;
  if(scale>0)label.style.fontSize=((label.matches('.mon-city-name')?18:14)/scale)+'px';
 }
}
window.addEventListener('resize',fitLabels);
globalThis.Demo={state,device,contract:()=>null,lease:()=>({label:'未接入租约'}),history:(id,key)=>(samples.get(id)||[]).map(s=>({time:s.time,value:s[key]}))};
const App=globalThis.App={ui,e,toast,icon:(n,size)=>'<i data-lucide="'+e(n)+'" width="'+size+'" height="'+size+'"></i>',
 time:v=>v?new Date(v).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}).slice(0,16):'—',
 navigate(view,page,id){
  if(page==='detail')ui.monitorDetailReturn=['map','alarms','overview'].includes(ui.monitorPage)?ui.monitorPage:'region';
  if(id)ui.deviceId=id;
  ui.monitorPage=page;App.render();window.scrollTo(0,0);
 },
 render(){
  Monitor.render(root);
  const find=q=>root.querySelector(q);
  const meta=find('.mon-footer-meta');
  const back=find('.mp-return');
  if(back&&['alarms','overview'].includes(ui.monitorDetailReturn)){
   back.dataset.monNav=ui.monitorDetailReturn;
   back.textContent=ui.monitorDetailReturn==='alarms'?'返回报警记录':'返回全域总览';
  }
  root.querySelectorAll('.mp-alarm-table tr').forEach(row=>row.lastElementChild?.remove());
  root.querySelectorAll('.mp-alarm-note,.mp-alarm-footer span,.mp-alarm-empty p,.mp-sidebar-warning,.mp-last-seen').forEach(x=>x.remove());
  if(find('.mp-table-scroll-note'))find('.mp-table-scroll-note').textContent='横向滑动查看时间和状态';
  if(!device(ui.deviceId)?.online)find('.mp-chart-caption strong')?.remove();
  const empty=find('.mp-empty h2');
  if(empty&&lost)empty.textContent='网关连接中断';
  else if(empty&&!state.devices.length)empty.textContent='尚未建档';
  else if(empty&&find('.mp-alarm-empty')&&!state.alarms.length)empty.textContent='暂无报警记录';
  if(empty)empty.parentElement.querySelector('p')?.remove();
  if(lost)root.querySelectorAll('.mp-alarm-counts strong,.mon-health-current strong,.mon-head-numbers strong').forEach(n=>n.textContent='—');
  if(!state.devices.some(d=>d.online)&&find('.mon-health-current .coral'))find('.mon-health-current .coral').textContent='—';
  meta.innerHTML='<button class="mon-button" id="progress">安装进度</button>';
  find('#progress').onclick=()=>location.hash='install';
  root.querySelectorAll('[data-mon-workspace],[data-mon-lease],[data-mon-inventory],[data-mon-ack],[data-mon-manage]').forEach(x=>x.remove());
  {
   const server=find('.mon-server-state span:nth-child(2)');
   server.textContent=lost?'网关断开':'本机网关';
   find('.mon-data-tag').textContent=lost?'无数据':'USB 只读';
   if(!state.devices.length&&!lost)find('.mon-data-tag').textContent='暂无设备';
   const lastRead=Math.max(0,...state.devices.map(d=>d.time||0));
   find('.mon-update').textContent=lastRead?'最近采集 '+new Date(lastRead).toLocaleTimeString('zh-CN'):'暂无有效现场读数';
   if(!state.devices.some(d=>d.online)){
    const ratio=find('.mon-donut strong');if(ratio)ratio.textContent='—';
    const counts=root.querySelectorAll('.mon-head-numbers strong');for(const value of Array.from(counts).slice(1))value.textContent='—';
   }
   if(lost)find('.mon-server-dot').style.background='#ff7d75';
   if(find('.mon-main-trend'))find('.mon-main-trend').innerHTML='<h2 class="mon-section-title">最近更新</h2>'+(state.devices.length?'':lost?'连接中断':'暂无设备')+state.devices.slice(0,3).map(d=>'<button class="mon-button" data-mon-detail="'+e(d.id)+'">'+e(d.id+'　'+d.status)+'</button>').join(' ') ;
   find('.mon-health-caption span')?.remove();
   if(find('.mon-health-note p'))find('.mon-health-note p').textContent='未复核或读数超过 30 秒，状态未知。';
   if(find('.mp-device-connection')&&device(ui.deviceId)?.online)find('.mp-device-connection').textContent='读数有效';
   const detail=find('.mp-device-info'),loc=device(ui.deviceId)?.location;
   if(detail&&loc){
    const active=loc.events.filter(a=>!a.recovered);
    detail.insertAdjacentHTML('beforeend','<dt>定位来源</dt><dd>'+e(loc.method==='GPSINFO'?'基站估位':loc.method||'未知')+'</dd><dt>最近记录</dt><dd>'+e(App.time(loc.time))+'</dd><dt>围栏</dt><dd>'+e(loc.state)+'</dd><dt>未恢复</dt><dd>'+active.length+' 条</dd>');
   }
   for(const el of root.querySelectorAll('[data-mon-alarm-id]')){
    const alarm=state.alarms.find(a=>a.id===el.dataset.monAlarmId);
    if(alarm?.kind==='fault'){
     el.cells[2].prepend('采样 ');
     el.cells[3].textContent='—';el.cells[4].textContent='当前故障';
    }
    if(alarm?.kind==='电子围栏'){
     const title=el.querySelector('strong');
     if(alarm.ackAt&&!alarm.resolvedAt)el.cells[4].textContent='已确认，待恢复';
     title.title=alarm.id;
    }
   }
   for(const el of root.querySelectorAll('[data-mon-card]')){
    const l=device(el.dataset.monCard)?.location;
    if(l)el.querySelector('.mp-card-state small').textContent+='　'+l.state;
   }
   root.querySelectorAll('.mp-lease-summary').forEach(x=>x.remove());
   root.querySelectorAll('dd').forEach(x=>{if(x.textContent==='待出租')x.textContent='未接入'});
  }
  lucide.createIcons();fitLabels();
 }};
let lost=false,last='';
async function update(){
 try{
  const rows=(await (await fetch('/board-data',{signal:AbortSignal.timeout(4500)})).json()).filter(r=>!r.demo);
  const signature=JSON.stringify(rows)+Math.floor(Date.now()/60000);
  if(signature===last&&!lost)return;
  lost=false;state.now=new Date().toISOString();
  state.devices=rows.sort((a,b)=>b.updated-a.updated).map(r=>{
   const v=r.source==='usb-rs485'?r.values:null,place=[r.farm,r.pond].filter(Boolean).join(' / ');
   const city=HainanMapData.regions.find(c=>String(c.code)===r.cityCode);
   const d={...r,region:city?.name||'未分区',place,
    online:!!v,run:v?.state===3?false:[1,2].includes(v?.state)?true:null,
    fault:v?.fault?r.fault:null,lastSeen:r.time?new Date(r.time).toISOString():null,
    hz:null,bus:v?.bus,voltage:null,current:null};
   if(v){
    const history=samples.get(r.id)||[];
    if(history.at(-1)?.time!==d.lastSeen)history.push({time:d.lastSeen,bus:d.bus,hz:d.hz,current:d.current,voltage:d.voltage});
    samples.set(r.id,history.slice(-500));
   }
   return d;
  });
  state.alarms=state.devices.filter(d=>d.fault).map(d=>({id:d.id,deviceId:d.id,message:d.fault,kind:'fault',createdAt:d.lastSeen}));
  for(const d of state.devices)for(const event of d.location?.events||[]){
   state.alarms.push({id:event.id,deviceId:d.id,message:'越界　'+event.id.slice(0,8),kind:'电子围栏',createdAt:new Date(event.opened).toISOString(),
    ackAt:event.ackAt?new Date(event.ackAt).toISOString():null,resolvedAt:event.recovered?new Date(event.recovered).toISOString():null});
  }
  App.render();last=signature;
 }catch(err){
  lost=true;state.devices=[];state.alarms=[];App.render();console.error(err);
 }finally{setTimeout(update,2000)}
}
update();
})();
