'use strict';
const $=id=>document.getElementById(id),esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const tabs=['电机档案','设备配置','通信绑定','参数模板','设备二维码','变更记录','故障知识库','故障事件'];
const kinds={book:'故障知识库维护',create:'新建档案',profile:'编辑档案',bind:'通信绑定',unbind:'解除绑定',config:'配置更新',template:'模板建版'};
let db,current,page=0,busy=false,dirty=false,editing,template,serial=0;
const field=(name,label,value='',type='text',extra='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const pick=(name,label,items,value)=>`<label>${label}<select name="${name}">${items.map(([id,title])=>`<option value="${esc(id)}" ${String(value)===String(id)?'selected':''}>${esc(title)}</option>`).join('')}</select></label>`;
const option=v=>[v,v];
const key=t=>t.family+'/'+t.version;
const templates=()=>db.templates.map(t=>[key(t),t.manufacturer+' / '+t.model+'　V'+t.version]);
const heading=(title,note)=>`<h2>${esc(title)}</h2><p class="hint">${esc(note)}</p>`;
const button=(name,label)=>`<button type="button" id="${name}">${label}</button>`;
const submit=(label,extra='')=>`<div class="actions"><button class="solid" type="submit">${label}</button>${extra}</div>`;
const status=m=>!m.binding?'未绑定':!m.binding.active_feed?'绑定待核验':m.received&&db.now>=m.received&&db.now-m.received<30000?'刷新时有上报':'无近期上报';
function notice(message,error=false){$('notice').className=error?'error':'';$('notice').textContent=message}
function leave(){return !busy&&(!dirty||confirm('有未保存的内容，确认放弃？'))}
function list(){
 const q=$('filter').value.toLowerCase();
 $('devices').innerHTML=db.motors.filter(m=>[m.id,m.name,m.profile.location].join(' ').toLowerCase().includes(q)).map(m=>
  `<button data-id="${esc(m.id)}" class="${m===current?'active':''}"><b>${esc(m.id)}　${esc(m.name)}</b><small>${status(m)}　${esc(m.profile.location||'位置待填')}</small></button>`).join('')||'没有匹配设备';
}
async function refresh(action='list',data){
 if(busy)return;
 busy=true;document.body.classList.add('busy');document.querySelector('main').inert=true;
 notice(action==='book'?'正在保存故障资料…':action==='list'?'正在读取云端档案…':'正在提交，等待云端确认…');
 try{
  const result=await window.registry.send(action,data);
  if(!result.ok){$('cloud').textContent='请核对保存结果';return notice(result.error,true)}
  if(!db&&result.data.simulation)page=6;
  db=result.data;
  current=db.motors.find(m=>m.id===(data?.id||current?.id))||db.motors[0];
  template=action==='template'?db.templates.find(t=>t.model===data.model&&t.manufacturer===data.manufacturer):null;
  $('cloud').textContent=db.simulation?'离线维护 · 保存在本机':'广州测试库　'+new Date(db.now).toLocaleTimeString('zh-CN',{hour12:false})+' 已同步';
  document.querySelector('main').hidden=false;
  $('filter').value='';
  render();
  if(action==='book')notice(db.simulation?'故障知识库已保存到本机。':'故障知识库已保存。');
  else if(action!=='list')notice(action==='create'?'档案已保存，设备二维码已生成。':'已保存到云端。未向现场下发参数。');
 }catch{notice('加载失败，请刷新后核对。',true)}
 finally{busy=false;document.body.classList.remove('busy');document.querySelector('main').inert=false}
}
function render(){
 dirty=false;notice('管理端仅保存档案和配置，不下发设备指令。');serial++;
 list();
 if(db.simulation){
  notice('故障知识库可在本机维护。设备和事件为只读模拟样本。');
  $('create').hidden=true;
 }
 $('tabs').innerHTML=tabs.map((t,i)=>db.simulation&&i<6&&i!==4?'':`<button data-page="${i}" class="${page===i?'active':''}">${t}</button>`).join('');
 const m=current||{},b=m.binding||{},p=m.profile||{};
 const title=m.id+'　'+m.name;
 const t=db.templates.find(x=>key(x)===key(m))||db.templates[0];
 const form=html=>{$('body').innerHTML='<form id="editor">'+html+'</form>'};
 if(page===0){
  form(heading(m.id?title:'新建电机档案','电机编号保存后固定。铭牌可稍后补录，空白代表尚未核实。')+
   '<div class="fields">'+field('id','电机编号 *',m.id,'text',m.id?'disabled':'required maxlength="40" pattern="[A-Za-z0-9][A-Za-z0-9_\\-]*" placeholder="例如 C-302"')+
   field('name','电机名称 *',m.name,'text','required maxlength="80"')+
   field('location','安装位置',p.location)+(m.id?field('selected','参数模板',t.manufacturer+' / '+t.model+' V'+t.version,'text','disabled'):pick('selected','初始模板',templates(),key(t)))+
   '</div><h3>电机铭牌</h3><div class="fields three">'+field('maker','电机厂家',p.maker)+field('model','电机型号',p.model)+field('serial','出厂编号',p.serial)+
   [['kw','功率（kW）'],['volts','电压（V）'],['amps','电流（A）'],['hz','频率（Hz）'],['rpm','转速（r/min）']].map(([k,n])=>field(k,n,p[k],'number','step="any" min="0.000001"')).join('')+
   '</div>'+submit(m.id?'保存档案':'保存并生成二维码',m.id?'<span>换绑后继续使用原标签</span>':button('cancel','取消')));
  if(m.id){
   $('body').insertAdjacentHTML('beforeend','<div class="qrbox"><img id="code" alt="生成中"><div><b>设备二维码</b><p class="hint">仅识别设备和查看当前状态，不授予操作权限。</p>'+button('labelPage','下载或打印标签')+'</div></div>');
   $('labelPage').onclick=()=>go(4);qr(m,serial);
  }else $('cancel').onclick=()=>go(0);
 }else if(page===1){
  form(heading(title,'以下为计划配置。设备端仍按原方案上报，选用模板版本不会改变现场参数。')+
   '<div class="fields">'+pick('selected','应用的参数模板',templates(),key(t))+
   field('expires','计划过期时间（秒）',m.configuration.expires,'number','min="1" max="86400" required')+
   '</div><h3>计划采集项</h3><div id="metrics" class="fields three"></div>'+
   '<p class="hint">当前采集方式为被动上报。已接入的 C-301 仅返回母线电压和输出电压。</p>'+submit('保存设备配置'));
  const show=(tpl,selected)=>{$('metrics').innerHTML=tpl.metrics.map(([k,n])=>`<label class="check"><input type="checkbox" name="metric" value="${esc(k)}" ${selected.includes(k)?'checked':''}>${esc(n)}</label>`).join('')};
  show(t,m.configuration.metrics);
  $('editor').elements.selected.onchange=e=>show(db.templates.find(x=>key(x)===e.target.value),new FormData($('editor')).getAll('metric'));
 }else if(page===2){
  form(heading(title,status(m)+'。网关、通道和站号共同定位一台设备。换绑将封存旧记录，新绑定需另行核验。')+
   '<div class="fields">'+field('gateway','4G 网关编号 *',b.gateway,'text','required')+field('port','网关通道 *',b.port??1,'number','min="1" max="65535" required')+
   field('station','站号 *',b.station??1,'number','min="1" max="247" required')+field('drive_sn','变频器序列号',b.drive_sn)+
   pick('baud','波特率',[1200,2400,4800,9600,19200,38400,57600,115200].map(option),b.baud??9600)+
   pick('framing','串口格式',['8N1','8N2','8E1','8O1'].map(option),b.framing)+
   field('topic','MQTT 上行主题 *',b.topic,'text','required maxlength="160"')+'</div>'+
   submit(m.binding?'保存换绑':'建立绑定',m.binding?button('unbind','解除绑定'):''));
  if(m.binding)$('unbind').onclick=()=>{if(confirm('解除当前绑定后将停止显示该电机的当前读数，确认解除？'))refresh('unbind',{id:m.id,revision:m.revision})};
 }else if(page===3){
  const base=template?.copy||template||t;
  editing=template?.copy?null:base;
  form(heading('参数模板','新版本需在设备配置中手动选用。地址填写四位十六进制数，倍率未核实请留空，保留原值。')+
   '<div class="pair">'+pick('base','',templates(),key(base))+button('newTemplate','＋ 新建模板')+'</div><h3>'+(editing?'基于 V'+base.version+' 创建新版本':'新型号，复制当前参数作为草稿')+'</h3>'+
   '<div class="fields three">'+field('manufacturer','变频器厂家',editing?base.manufacturer:'','text',editing?'disabled':'required')+
   field('model','变频器型号',editing?base.model:'','text',editing?'disabled':'required')+field('protocol','协议',base.protocol,'text','required')+
   '</div><table><thead><tr><th>采集项</th><th>地址</th><th>单位</th><th>倍率</th></tr></thead><tbody>'+
   base.metrics.map(([k,n,addr,u,s])=>`<tr><td>${esc(n)}</td><td>${field('addr'+k,'',addr,'text','required maxlength="4" pattern="[0-9A-Fa-f]{4}"')}</td><td>${field('unit'+k,'',u)}</td><td>${field('scale'+k,'',s??'','number','step="any" min="0.000001"')}</td></tr>`).join('')+
   '</tbody></table>'+submit(editing?'保存为新版本':'保存模板'));
  $('editor').elements.base.onchange=e=>{
   if(leave()){template=db.templates.find(x=>key(x)===e.target.value);render()}else e.target.value=key(base);
  };
  $('newTemplate').onclick=()=>{if(leave()){template={copy:base};render()}};
 }else if(page===4){
  $('body').innerHTML=heading('设备二维码','每台电机使用固定识别码。在小程序内扫码查看当前状态，换绑无需换标签。')+
   `<div id="label"><img id="code" alt="生成中"><b>${esc(m.id)}</b><p>${esc(m.name)}</p><small>海南电机监控　扫码查看</small></div>`+
   '<div class="actions"><a id="download" class="download solid" hidden>下载二维码 PNG</a>'+button('print','打印设备标签')+'</div>';
  $('print').disabled=true;$('print').onclick=()=>window.print();qr(m,serial);
 }else if(page===6){
  showBook(t);
 }else if(page===7){
  showEvents(m);
 }else{
  $('body').innerHTML=heading('变更记录','最近 50 条云端档案变更，按保存时间倒序。')+
   '<table><thead><tr><th>北京时间</th><th>操作</th><th>对象</th></tr></thead><tbody>'+db.changes.map(c=>`<tr><td>${new Date(c.changed_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</td><td>${kinds[c.kind]}</td><td>${esc(c.target)}</td></tr>`).join('')+'</tbody></table>';
 }
 if($('editor')){
  $('editor').oninput=e=>{if(e.target.name!=='base')dirty=true};
  $('editor').onsubmit=save;
 }
}
async function qr(m,version){
 const grid=await window.registry.qr(m.code);
 if(serial!==version)return;
 const canvas=document.createElement('canvas');canvas.width=canvas.height=(grid.length+8)*12;
 const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='black';
 grid.forEach((row,y)=>row.forEach((black,x)=>{if(black)ctx.fillRect((x+4)*12,(y+4)*12,12,12)}));
 $('code').src=canvas.toDataURL();
 if($('download')){
  $('download').href=$('code').src;$('download').download='电机-'+m.id+'.png';
  $('download').hidden=false;$('print').disabled=false;
 }
}
function save(e){
 e.preventDefault();
 const f=new FormData(e.target),v=n=>String(f.get(n)||'').trim();
 const data={id:current?.id||v('id').toUpperCase(),revision:current?.revision};
 if(page<2&&v('selected')){const [family,version]=v('selected').split('/');Object.assign(data,{family,version:Number(version)})}
 if(page===0){
  data.name=v('name');data.profile={};
  for(const k of ['maker','model','serial','location'])data.profile[k]=v(k);
  for(const k of ['kw','volts','amps','hz','rpm'])if(v(k))data.profile[k]=Number(v(k));
  refresh(current?'profile':'create',data);
 }else if(page===1){
  data.configuration={metrics:f.getAll('metric'),expires:Number(v('expires'))};refresh('config',data);
 }else if(page===2){
  const b=data.binding={gateway:v('gateway').toUpperCase(),port:+v('port'),station:+v('station'),drive_sn:v('drive_sn').toUpperCase(),baud:+v('baud'),framing:v('framing'),topic:v('topic')};
  if(current.binding){
   if(Object.keys(b).every(k=>b[k]===current.binding[k]))return notice('绑定信息没有变化');
   if(!confirm('确认封存原绑定？新绑定核验前该设备将不再显示原通道读数。'))return;
  }
  refresh('bind',data);
 }else if(page===3){
  const base=db.templates.find(t=>key(t)===v('base'));
  const metrics=base.metrics.map(([k,n])=>[k,n,v('addr'+k).toUpperCase(),v('unit'+k),v('scale'+k)?Number(v('scale'+k)):null]);
  refresh('template',{family:editing?.family,version:editing?.version,manufacturer:editing?.manufacturer||v('manufacturer'),model:editing?.model||v('model'),protocol:v('protocol'),metrics});
 }
}
function showEvents(m){
 const when=n=>new Date(Number(n)+28800000).toISOString().slice(5,19).replace('T',' ');
 const events=(db.alarms||[]).filter(a=>a.motor===m.id);
 $('body').innerHTML=heading(m.id+'　故障事件','从最近 100 条事件中筛选。未确认恢复不代表当前仍在报警。时间为北京时间。')+
  (events.map(a=>{
   const r=a.report,s=a.snapshot,v=s.voltage;
   return '<article class="event"><b>'+esc(r.title)+'　'+esc(a.address)+'H / '+esc(a.code)+'</b><span class="tag">'+
    (a.recovered?'恢复于 '+when(a.recovered):'未确认恢复')+'</span><p>'+esc(r.vendor+'厂 · '+r.model+'　'+(s.location||'位置待填')+'　'+s.gateway+' / 通道 '+s.port+' / 站 '+s.station)+'</p><p>首次 '+when(a.started)+'　末次 '+when(a.last_seen)+'　共 '+a.hits+' 次</p><p>'+
    (v?'首次快照　母线 '+(v.bus_raw/10).toFixed(1)+' V　输出原值 '+v.out_raw:'首次快照无近期电压')+'　'+(a.source==='local-test'?'模拟样本':'公共 MQTT · 来源待核实')+'</p></article>';
  }).join('')||'暂无该电机的事件记录。');
}
function go(n,m=current||db.motors[0]){if(leave()){page=n;current=m;template=null;render()}}
$('create').onclick=()=>go(0,null);
$('filter').oninput=list;
$('devices').onclick=e=>{const btn=e.target.closest('[data-id]');if(btn)go(page===3||page===5?0:page,db.motors.find(m=>m.id===btn.dataset.id))};
$('tabs').onclick=e=>{if(e.target.dataset.page)go(Number(e.target.dataset.page))};
$('reload').onclick=()=>{if(leave())refresh()};
refresh();
