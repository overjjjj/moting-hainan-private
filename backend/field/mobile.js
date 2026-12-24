'use strict';
const content=document.getElementById('content');
let devices=[],selected='',search='',filter='all',revision=0,secret='';
const time=t=>t?new Date(t).toLocaleString('zh-CN'):'未知';
const running=d=>[1,2].includes(d.values?.state);
const attention=d=>!d.values||d.values.fault!==0||!([1,2,3].includes(d.values.state));
const results=new Map(),reports=new Map();
function diagnostics(d){
 const f=d.field;
 if(!f)return '';
 const r=f.run,signal=r?.signal;
 const saved=reports.get(d.id+'@'+r?.begin);
 const stages=[['检测',f.detected],['照片 '+f.photos+'/2',f.photos===2],['提交',f.submitted],['复核',f.reviewed]];
 return '<section class="panel panel-body"><div class="field-head"><h3>现场检测</h3><span>'+E(d.status)+'</span></div><div class="steps">'+
 stages.map(([k,ok])=>'<span class="'+(ok?'done':'')+'">'+(ok?'✓ ':'')+k+'</span>').join('')+'</div>'+
 metrics([['变频器','ISF100B　'+f.drive],['参数模板','XML '+(f.xml||'待核')],['网关',f.gateway],['站号 / 通信参数',f.station+' / '+f.baud+' '+f.format]])+'</section>'+
 '<section class="panel panel-body"><div class="field-head"><h3>4G 通信</h3><span>'+(r?.commission?'现场调试':r?.heartbeatOnly?'仅测心跳':r?'采集中':'未采集')+'</span></div>'+
 metrics([['最近心跳',time(r?.heartbeat)],['本轮心跳',(r?.count??0)+' 次'],['最长心跳间隔',r?.gap?(r.gap/1000).toFixed(1)+' 秒':'未知'],
 ['最近信号 CSQ',signal?(signal.csq===99?'未知':signal.csq==='timeout'?'超时':signal.csq)+' / '+time(signal.at):'未知'],['变频器上报',r?.sample||'未知']])+
 '<button class="btn" data-probe>测试手机到电脑</button><p role="status">'+E(results.get(d.id)||'')+'</p>'+
 (r&&!r.commission&&!r.heartbeatOnly?'<button class="btn" data-report="'+r.begin+'">核对 4G 回传</button><div role="status">'+(saved||'')+'</div>':'')+'</section>';
}
function readings(d){
 const v=d.values;
 const rows=[['母线电压',Number.isFinite(v?.bus)?v.bus.toFixed(1)+' V':'未知'],['频率原值',v?.hz??'未知']];
 if(d.field)rows.push(['输出电压原值',v?.out??'未知'],['输出电流原值',v?.current??'未知'],['转速原值',v?.rpm??'未知'],
 ['运行状态码',v?.state??'未知'],['故障码',v?.fault??'未知']);
 return '<section class="panel panel-body"><div class="field-head"><h3>实时读数</h3><span>原值倍率待核</span></div>'+metrics(rows)+'</section>';
}
function card(d,detail=false){
 const v=d.values;
 const status=v?.fault?E(d.fault):running(d)?(v.state===1?'正转运行':'反转运行'):v?.state===3?'停机':d.active?'状态未知':E(d.status);
 const active=d.geo?.events.filter(e=>!e.recovered).length;
 const head='<div class="mini-device-card-head"><span class="mini-device-symbol">'+icon('cpu',22)+'</span><div class="mini-device-title"><h3>'+E(d.name)+'</h3><span>'+E(d.id)+'</span></div><span class="mini-state '+(v?.fault?'danger':running(d)?'success':'muted')+'">'+status+'</span></div>'+
  (d.link?'<div data-link class="mini-device-foot '+(d.linkAlert?'danger':'')+'">'+E(d.link)+'</div>':'')+'<div class="mini-device-place">'+icon('map-pin',14)+E(d.place||'位置未知')+'</div><div class="mini-device-foot">采样时间<span>'+time(d.time)+'</span></div>';
 if(detail)return '<section class="mini-device-card">'+head+'</section>';
 return '<button class="mini-device-card" data-mini="detail" data-id="'+E(d.id)+'">'+head+
  (d.geo?'<div class="mini-device-foot">'+E(d.geo.state)+(active?'<span>未恢复 '+active+' 条</span>':'')+'</div>':'')+'</button>';
}
function metrics(rows){
 return '<dl class="readings">'+rows.map(([k,value])=>'<div><dt>'+E(k)+'</dt><dd>'+E(value)+'</dd></div>').join('')+'</dl>';
}
function locations(geo){
 if(!geo)return '';
 const line=(label,p)=>'<div><dt>'+label+'</dt><dd>'+(p?E(p.crs)+' '+p.lat+'，'+p.lon+'<br><small>'+time(p.time)+'　'+(p.accuracy?'±'+p.accuracy+' m':'精度未知')+'</small>':'未知')+'</dd></div>';
 return '<section class="panel panel-body"><h3>'+E(geo.state)+'</h3><dl class="readings">'+line('手机安装点',geo.installation)+line('审批校正点',geo.corrected)+line(geo.latest?.method==='GPSINFO'?'基站估位（接收时间）':'设备最近记录',geo.latest)+'</dl></section>'+geo.events.slice().sort((a,b)=>Number(!!a.recovered)-Number(!!b.recovered)||b.opened-a.opened).map(e=>'<section class="panel panel-body alert-card"><b>越界　'+(e.recovered?'已恢复':e.ackAt?'已确认，未恢复':'待确认，未恢复')+'</b><p>事件 '+E(e.id)+'</p><p>发生 '+time(e.opened)+'<br>最近越界 '+time(e.last)+'<br>确认 '+(e.ackAt?time(e.ackAt):'待确认')+'<br>恢复 '+(e.recovered?time(e.recovered):'未恢复')+'</p></section>').join('');
}
function show(page){
 ui.miniPage=page;
 document.getElementById('tabs').innerHTML=bottom();
 const count=devices.reduce((sum,a)=>sum+a.notices.filter(n=>!n.read).length,0);
 if(count)document.querySelector('[data-mini="messages"] small').textContent='消息 ('+count+')';
 const d=devices.find(a=>a.id===selected),v=d?.values;
 if(page==='profile'){
  content.innerHTML='<div class="account-head"><h2>我的</h2>'+(devices.length?'<button class="btn" id="logout">退出登录</button>':'')+'</div>'+
   (devices.length?'':'<form id="login"><label class="field">设备访问密钥<input required type="password" autocomplete="off"></label><button class="btn primary">验证授权</button></form><details open><summary>租户账号登录</summary><form id="account"><label class="field">账号<input name="login" required autocomplete="username"></label><label class="field">密码<input type="password" name="password" required autocomplete="current-password"></label><button class="btn primary">登录</button></form></details>')+'<p id="notice" role="status"></p>'+
   devices.map(a=>'<section class="panel panel-body"><b>'+E(a.name)+'　'+E(a.id)+'</b><p>'+E(a.person)+(a.paired?'　安装调试':a.shared?'　被分享人':'　租户')+'　到期 '+time(a.expires)+'</p>'+
   (a.paired?'':a.shared?'不可再次分享':'<form data-job="'+E(a.id)+'"><label class="field">分享对象<input name="person" required maxlength="100"></label><label class="field">截止时间<input type="datetime-local" name="expires" required></label><button class="btn">分享此设备</button></form>'+
    a.shares.map(s=>'<p>'+E(s.person)+'　'+time(s.expires)+' <button class="btn" data-job="'+E(a.id)+'" data-revoke="'+s.id+'">撤销</button></p>').join(''))+'</section>').join('');
  document.getElementById('notice').textContent=secret;
 }else if(page==='scan'){
  content.innerHTML='<h2>扫码查看</h2><label class="btn primary">拍摄设备码<input hidden type="file" accept="image/*" capture="environment" id="scan"></label><p id="scanError" role="alert"></p>';
  document.getElementById('scan').onchange=async ev=>{
   const file=ev.target.files[0];if(!file)return;
   const error=document.getElementById('scanError');
   try{
    const img=await createImageBitmap(file),canvas=document.createElement('canvas');
    const scale=Math.min(1,1600/Math.max(img.width,img.height));
    canvas.width=img.width*scale;canvas.height=img.height*scale;
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,canvas.width,canvas.height);img.close();
    const code=jsQR(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height)?.data;
    const url=new URL(code);
    if(url.origin!==location.origin||url.pathname!=='/device'||!url.hash.slice(1)||url.search)throw Error();
    if(error.isConnected)location.assign('/device'+url.hash);
   }catch{error.textContent='未识别本站设备码，请重新拍摄'}finally{ev.target.value=''}
  };
 }
 else if(page==='messages')content.innerHTML='<h2>消息</h2>'+(devices.flatMap(a=>a.notices.map(n=>({...n,id:a.id,name:a.name}))).sort((a,b)=>b.at-a.at).map(n=>'<section class="panel panel-body alert-card"><b>'+E(n.name)+'　'+E(n.text)+'</b><p>事件 '+E(n.event)+'</p><p>'+time(n.at)+'</p><button class="btn" data-mini="detail" data-id="'+E(n.id)+'">查看设备</button>'+(n.read?'<span class="read">已读</span>':'<button class="btn" data-mark="'+E(n.uid)+'" data-job="'+E(n.id)+'">标为已读</button>')+'</section>').join('')||'暂无消息');
 else if(page==='energy'&&d&&!d.paired){
  content.innerHTML='<button class="btn" data-mini="detail" data-id="'+E(d.id)+'">返回设备详情</button><section class="panel panel-body" id="energyView"></section>';
  energyView(document.getElementById('energyView'),d.id,x=>request({...x,op:'energy'}));
 }
 else if(page==='detail'&&d){
  const priority=d.geo?.events.some(e=>!e.recovered);
  const locationPanel=locations(d.geo),rated='<section class="panel panel-body ratings"><h3>铭牌参数</h3>'+metrics(d.rated)+'</section>';
  content.innerHTML='<button class="btn" data-mini="devices">返回设备</button><div class="device-detail">'+card(d,true)+
  (d.paired?'':'<button class="btn" data-mini="energy" data-id="'+E(d.id)+'">用电统计</button>')+controlPanel(d)+diagnostics(d)+readings(d)+
  (d.preflight&&!d.field?.control?'<section class="panel panel-body"><h3>启停条件检查</h3><span class="locked">实机控制锁定</span><p>'+E(d.preflight.reason||'实机控制已锁定')+'</p>'+
   (d.preflight.action?'<button class="btn" data-check="'+d.preflight.action+'" data-time="'+d.preflight.time+'">'+(d.preflight.action==='start'?'检查启动条件':'检查停止条件')+'</button><p role="status"></p>':'')+'</section>':'')+
  (priority?locationPanel+rated:rated+locationPanel)+'</div>';
 }
 else{
  ui.miniPage='devices';
  content.innerHTML='<h2>我的设备</h2><section class="mini-welcome"><div><h2>'+E(devices[0]?.person||'访客')+'</h2><p>'+ (devices.some(d=>d.field?.control)?'可申请现场调试':'设备只读')+'</p></div><span class="mini-welcome-icon">'+icon('radio-tower',36)+'</span><div class="mini-overview"><div><strong>'+devices.length+'</strong><span>全部设备</span></div><div><strong>'+devices.filter(running).length+'</strong><span>运行中</span></div><div><strong>'+devices.filter(attention).length+'</strong><span>需关注</span></div></div></section>'+
   '<div class="mini-content-pad"><label class="mini-search">'+icon('search',17)+'<input id="mini-search" placeholder="搜索名称、编号或位置" value="'+E(search)+'"></label><div class="mini-filter">'+[['all','全部'],['running','运行中'],['attention','需关注']].map(([k,l])=>'<button data-filter="'+k+'" class="'+(filter===k?'active':'')+'">'+l+'</button>').join('')+'</div><div class="mini-list"></div></div>';
  if(!devices.length){
   content.innerHTML='<div class="entry"><span class="mini-device-symbol">'+icon('radio-tower',22)+'</span><h2>海南电机监控</h2><button class="btn primary" data-mini="profile">登录或验证授权</button><button class="btn" data-mini="scan">扫描设备码</button></div>';
   lucide.createIcons();return;
  }
  const update=()=>{content.querySelector('.mini-list').innerHTML=!devices.length?'<button class="btn primary" data-mini="profile">登录或验证授权</button>':devices.filter(a=>(a.name+a.id+a.place).includes(search)&&(filter==='all'||(filter==='running'?running(a):attention(a)))).map(d=>card(d)).join('')||'没有匹配设备';lucide.createIcons()};
  document.getElementById('mini-search').oninput=e=>{search=e.target.value;update()};update();
 }
 lucide.createIcons();
}
async function request(body){
 const started=performance.now();
 const r=await fetch('/access',{method:'POST',headers:{Authorization:'Bearer '+sessionStorage.access},body:JSON.stringify(body),signal:AbortSignal.timeout(4000)});
 if(!r.ok)throw Object.assign(Error(r.status===403?'访问失败，请核对授权或期限':'连接中断，请重试'),{status:r.status});
 const result=await r.json();
 if(Array.isArray(result))watchSamples(r,started,result,()=>{
  if(devices===result&&['devices','detail'].includes(ui.miniPage))show(ui.miniPage);
 });
 return result;
}
async function load(login=false){
 if(!sessionStorage.access)return;
 const seq=++revision;
 try{
  const next=await request({});
  if(seq!==revision)return;
  document.getElementById('connection').textContent='';
  if(!login&&content.childElementCount&&JSON.stringify(devices)===JSON.stringify(next))return;
  const profile=rows=>rows.map(({id,name,person,expires,shared,shares})=>({id,name,person,expires,shared,shares}));
  const keep=!login&&(ui.miniPage==='energy'&&next.some(a=>a.id===selected)&&content.childElementCount||ui.miniPage==='scan'||ui.miniPage==='profile'&&JSON.stringify(profile(next))===JSON.stringify(profile(devices)));
  devices=next;
  if(sessionStorage.targetJob&&next.some(a=>a.id===sessionStorage.targetJob)){
   selected=sessionStorage.targetJob;delete sessionStorage.targetJob;show('detail');return;
  }
  if(!keep)show(login?'devices':ui.miniPage);
 }catch(err){
  if(seq!==revision)return;
  if(err.status!==403){
   document.getElementById('connection').textContent='连接中断，正在重试';
   if(ui.miniPage!=='profile'&&ui.miniPage!=='scan'){devices=[];content.replaceChildren()}
   return;
  }
  document.getElementById('connection').textContent='';
  reports.clear();results.clear();delete sessionStorage.access;devices=[];secret=err.message;show('profile');
 }
}
async function manage(x){
 const key=sessionStorage.access;
 try{
  const result=await request(x);
  if(key!==sessionStorage.access)return;
  secret=x.op==='mark'?'':result.key?'分享密钥（仅显示一次） '+result.key:'分享已撤销';
  if(document.getElementById('notice'))document.getElementById('notice').textContent=secret;
  await load();
 }catch(e){
  if(key!==sessionStorage.access)return;
  secret=e.status===403?'请核对分享权限和截止时间':'连接中断，请核对操作结果';
  const notice=document.getElementById('notice');if(notice)notice.textContent=secret;
  if(e.status===403)await load();
 }
}
document.onsubmit=async e=>{
 e.preventDefault();
 const f=e.target;
 if(f.id==='account'){
  delete sessionStorage.access;devices=[];secret='';
  const seq=++revision;
  try{
   const r=await request({op:'login',login:f.elements.login.value.trim(),password:f.elements.password.value});
   if(seq!==revision)return;
   sessionStorage.access=r.key;devices=[];secret='';search='';filter='all';show('devices');load(true);
  }catch{secret='账号、密码或授权无效';show('profile')}
 }else if(f.id==='login'){
  sessionStorage.access=f.querySelector('input').value.trim();devices=[];secret='';search='';filter='all';show('devices');load(true);
 }else{
  const b=f.querySelector('button');if(b.disabled)return;b.disabled=true;
  try{await manage({op:'share',id:f.dataset.job,person:f.elements.person.value.trim(),expires:Date.parse(f.elements.expires.value)})}
  finally{b.disabled=false}
 }
};
document.onclick=async e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.drive){
  const job=devices.find(row=>row.id===selected),action=b.dataset.drive;
  const percent=action==='set'?prompt('输入相对给定百分比（0.01 至 100）'):null;
  if(action==='set'&&percent===null)return;
  if(action==='set'&&(!/^\d{1,3}(?:\.\d{1,2})?$/.test(percent)||Number(percent)<=0||Number(percent)>100)){alert('请输入有效百分比');return}
  b.disabled=true;
  try{
   await request({op:'isfRequest',id:job.id,time:job.time,action,value:Math.round(Number(percent)*100)});
   await load();
  }catch{alert('未确认申请，请刷新核对设备状态和权限')}
  finally{b.disabled=false}
  return;
 }
 if(b.hasAttribute('data-report')){
  const id=selected,key=sessionStorage.access,stamp=id+'@'+b.dataset.report;
  b.disabled=true;
  try{
   const {report}=await request({op:'fieldReport',id});
   if(key!==sessionStorage.access)return;
   const s=report?.begin===Number(b.dataset.report)?report.summary:null;
   reports.set(stamp,s?metrics([['统计时间',time(report.at)],['工况',({G:'地面',U:'地下未封闭',F:'最终封闭',E:'外置天线'})[report.stage]],
    ['有效 / 应收',s.received+' / '+s.expected],['回传率',(s.rate*100).toFixed(1)+'%'],['漏报周期',s.missed],['额外包',s.extra],['重复包',s.duplicates],
    ['最长空窗',s.gapSeconds+' 秒'],['恢复耗时',s.reconnectSeconds==null?'未知':s.reconnectSeconds+' 秒']]):'暂无业务统计');
  }catch{reports.delete(stamp)}
  finally{b.disabled=false;if(b.isConnected)b.nextElementSibling.innerHTML=reports.get(stamp)||'未获取统计'}
  return;
 }
 if(b.hasAttribute('data-probe')){
  const id=selected,start=performance.now(),key=sessionStorage.access;
  b.disabled=true;
  try{
   const rows=await request({});
   if(key!==sessionStorage.access||!rows.some(d=>d.id===id))return;
   results.set(id,'电脑已响应　'+Math.round(performance.now()-start)+' ms');
  }catch{results.set(id,'请求失败，请核对网络和授权')}
  finally{b.disabled=false;if(b.isConnected)b.nextElementSibling.textContent=results.get(id)||''}
  return;
 }
 if(b.dataset.check){
  const line=b.nextElementSibling;
  b.disabled=true;
  request({op:'preflight',id:selected,action:b.dataset.check,time:Number(b.dataset.time)})
   .then(result=>{line.textContent=result.reason+'，未下发'})
   .catch(()=>{line.textContent='检查失败，未下发';load()})
   .finally(()=>{b.disabled=false});
  return;
 }
 if(b.dataset.mark)manage({op:'mark',id:b.dataset.job,uid:b.dataset.mark});
 if(b.id==='logout'){reports.clear();results.clear();request({op:'logout'}).catch(()=>{});revision++;delete sessionStorage.access;devices=[];secret='';show('devices')}
 if(b.dataset.revoke)manage({op:'revoke',id:b.dataset.job,grant:b.dataset.revoke});
 if(b.dataset.filter){filter=b.dataset.filter;show('devices')}
 if(b.dataset.mini){secret='';selected=b.dataset.id||'';show(b.dataset.mini)}
};
show('devices');load();setInterval(()=>load(),3000);

function controlPanel(d){
 const c=d.field?.control;if(!c)return '';
 const v=d.values,p=c.pending;
 const button=(key,label)=>'<button class="btn" data-drive="'+key+'">'+label+'</button>';
 const can=c.ready&&d.active&&v;
 const buttons=!can||p?'':(v.state===3&&v.fault===0?button('start','申请正转启动'):'')+
  ([1,2].includes(v.state)?button('stop','申请减速停机'):'')+
  ([1,3].includes(v.state)&&v.fault===0?button('set','申请修改给定'):'');
 const state=c.monitor?'公共监听，仅接收':c.writing?'正在等待设备回读':p?'待电脑确认 '+({start:'正转启动',stop:'减速停机',set:'给定 '+p.value/100+'%'})[p.action]:
  !c.connected?'请在电脑连接现场调试':!d.active?'安装尚未复核':!can?'等待读数':v.fault?'故障待核':'需现场电脑确认';
 return '<section class="panel panel-body"><div class="field-head"><h3>电机调试</h3><span>'+E(state)+'</span></div>'+buttons+
  (c.last?'<p role="status">'+time(c.last.at)+' '+E(c.last.result)+'</p>':'')+'</section>';
}
