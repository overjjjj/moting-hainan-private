'use strict';
async function quickForm(previous){
 const t=await api('templates'),m=t.motor,o=t.operation;
 const recent=(k,label,items)=>field(k,label,'','text','list="'+k+'List" placeholder="输入或选择"')+'<datalist id="'+k+'List">'+items.map(a=>'<option value="'+esc(a)+'"></option>').join('')+'</datalist>';
 const motor=m.kw+' kW　'+m.volts+' V　'+m.amps+' A　'+m.hz+' Hz　'+m.rpm+' r/min';
 $('badge').textContent='技术员后台';
 $('tabs').innerHTML='<button class="active" disabled>新建电机档案</button>';
 $('root').innerHTML=''+
 form('<label>变频器厂家与型号<select name="vendor">'+['C','A','B'].map(k=>'<option value="'+k+'">'+esc(t.vendors[k].name)+'</option>').join('')+'</select></label>'+
 '<small id="hint"></small><div id="xml"><label>电机配置 XML<select name="version"><option value="1.0">海南 7.5 kW　1.0 基础版</option><option value="1.1">海南 7.5 kW　1.1 含 A9 空项</option></select></label>'+
 grid(btn('download','下载所选 XML'),'<label class="button">识别已有模板<input type="file" id="match" accept=".xml"></label>')+'<small>仅支持随包模板，A9 空项不计为零。</small></div>'+
 '<div class="card"><b>铭牌核对参考</b><p>'+motor+'</p><details><summary>运行与保护参数</summary><p>预置 '+o.presetHz+' Hz，最大 / 上限 '+o.maxHz+' / '+o.upperHz+' Hz，加速 / 减速 '+o.accelSeconds+' / '+o.decelSeconds+' 秒。</p><p>旧验收项仅供对照，不映射到新版 A9。</p>'+Object.entries(t.legacy).map(([k,v])=>'<div class="line">'+k+'<b>'+esc(v)+'</b></div>').join('')+'<p>交货另核 GPS 精度和常闭温度保护开关。</p></details></div>'+
 grid(field('serial','电机出厂号'),'<label>电机名称<input name="name" maxlength="100" placeholder="默认使用出厂号"></label>')+
 grid(field('drive','变频器编号'),field('gateway','4G 模块编号'))+
 recent('tech','技术员',t.tech)+
 '<div id="comm">'+grid('<span>网关网络接入</span>',select('station','变频器站号','1',Array.from({length:247},(_,i)=>String(i+1))))+
 grid(select('baud','波特率','9600',['1200','2400','4800','9600','19200','38400','57600','115200']),select('format','网关侧数据格式','8N1',['8N1','8N2','8E1','8O1']))+'</div>'+
 check('confirm','已核对铭牌、模板和通信参数'),'保存并查看设备码');

 const f=$('form'),e=f.elements;
 f.className='preset';
 const left=document.createElement('div'),right=document.createElement('div');
 left.className='left';right.className='right';
 const parts=[...f.children];
 left.append(...parts.slice(0,4));right.append(...parts.slice(4,-2));left.append(right.querySelector('#comm'));
 parts.at(-2).className='bottom';f.prepend(left,right);
 right.insertAdjacentHTML('afterbegin',grid(recent('customer','购买客户',t.customer),recent('tenant','租户',t.tenant))+
  check('sameTenant','租户与购买客户相同')+grid(recent('farm','养殖场',t.farm),recent('address','安装塘口',t.address)));
 right.insertAdjacentHTML('beforeend','<details id="moreFields"><summary>平台编号与市县代码（选填）</summary>'+
  grid('<label>平台编号<input name="id" maxlength="40" placeholder="自动生成"></label>','<label>市县代码<input name="cityCode" pattern="46[0-9]{4}" placeholder="46 开头的 6 位代码"></label>')+'</details>');
 const syncTenant=()=>{if($('sameTenant').checked)e.tenant.value=e.customer.value};
 e.customer.addEventListener('input',syncTenant);
 $('sameTenant').onchange=()=>{
  e.tenant.readOnly=$('sameTenant').checked;
  syncTenant();
  if(!e.tenant.readOnly)e.tenant.focus();
 };
 e.serial.oninput=()=>{e.namedItem('name').placeholder=e.serial.value.trim()||'默认使用出厂号'};
 const update=()=>{
  const v=e.vendor.value,c=v==='C';
  $('hint').textContent=t.vendors[v].note;
  f.querySelector('.primary').textContent=c?'保存并查看设备码':'保存档案';
  for(const id of ['comm','xml']){
   $(id).hidden=!c;
   $(id).querySelectorAll('input,select,button').forEach(a=>a.disabled=!c);
  }
  $('confirm').checked=false;
 };
 if(previous){
  const a=previous.assignment;
  for(const key of ['customer','tenant','farm','cityCode'])e[key].value=a[key]||'';
  e.address.value=previous.site.address;e.tech.value=previous.p.tech;
  e.vendor.value=previous.template.vendor;
  if(previous.template.xml)e.version.value=previous.template.xml.version;
  $('moreFields').open=!!a.cityCode;
  $('badge').textContent='同场新增';
  e.serial.focus();
 }
 e.vendor.onchange=update;update();
 f.oninput=ev=>{dirty=true;if(ev.target.id!=='confirm')$('confirm').checked=false};
 $('download').onclick=()=>{
  const x=t.files[e.version.value],a=document.createElement('a');
  a.href='data:application/xml;base64,'+x.xml;a.download=x.file;a.click();
 };
 $('match').onchange=async ev=>{
  const file=ev.target.files[0];if(!file)return;
  ev.target.value='';$('confirm').checked=false;
  const bytes=file.size<=65536?new Uint8Array(await file.arrayBuffer()):[];
  const key=Object.keys(t.files).find(k=>t.files[k].xml===btoa(String.fromCharCode(...bytes)));
  if(!key){e.version.selectedIndex=-1;return notice('文件与两份已核对的原版模板不符，请重新选择。')}
  e.version.value=key;notice('已匹配 XML '+key,true);
 };
 f.onsubmit=ev=>{
  ev.preventDefault();
  const values=Object.fromEntries(new FormData(f));
  values.name=values.name.trim()||values.serial.trim();
  values.mode='site';
  if(values.vendor==='C'&&!values.version)return notice('请选择 XML 版本');
  if(!$('confirm').checked)return notice('请先核对铭牌和配置');
  run(async()=>{d=await api('quick',{...values,assigned:true,confirm:true});dirty=false;await sidebar();showPreset(values.vendor==='C'?4:0)});
 };
}
function showPreset(tab=0){
 clearTimeout(expiry);sequence++;dirty=false;notice();window.scrollTo(0,0);
 const t=d.template,p=d.p,b=d.b||{};
 $('badge').textContent='设备档案';
 const tabs=['电机档案','设备配置','通信绑定','参数模板','设备二维码','变更记录','调试验收'];
 const isA=t?.vendor==='A';
 if(isA)tabs[6]='A厂参数核对';
 $('tabs').innerHTML=tabs.map((v,i)=>btn('tab'+i,v,i===tab?'active':'')).join('');
 tabs.forEach((_,i)=>$('tab'+i).onclick=()=>showPreset(i));
 const rows=a=>a.map(([k,v])=>'<div class="row"><span style="flex:0 0 140px">'+k+'</span><b>'+esc(v??'待补充')+'</b></div>').join('');
 const values=a=>'<div class="fields three">'+a.map(([k,v])=>'<label>'+k+'<input disabled value="'+esc(v??'待补充')+'"></label>').join('')+'</div>';
 const content=[
 values([['购买客户',d.assignment?.customer],['租户',d.assignment?.tenant],['养殖场',d.assignment?.farm],['平台电机编号',d.id],['安装塘口',d.site?.address],['技术员',p.tech],['电机厂家',p.maker],['铭牌型号',p.model],['出厂编号',p.serial],['功率（kW）',p.kw],['电压（V）',p.volts],['电流（A）',p.amps],['频率（Hz）',p.hz],['转速（r/min）',p.rpm]]),
 rows([['变频器',t?.driver||b.driver],['变频器编号',b.drive],['4G 模块编号',b.gateway],['安装照片',d.photos.length+' 张']]),
 b.archive?'仅建档，通信协议待核。':values([['接入方式','网关网络上报'],['站号',b.station],['波特率',b.baud],['网关侧数据格式',b.format]]),
 t?rows([['配置来源',t.source],['电机模板',t.motor.name],['XML',t.xml?.file||(isA?'A-7.5kW.xml（仅核对）':'该厂家暂无核定 XML')],['参考频率（预置 / 最大 / 上限）',[t.operation.presetHz,t.operation.maxHz,t.operation.upperHz].join(' / ')+' Hz'],['加速 / 减速',t.operation.accelSeconds+' / '+t.operation.decelSeconds+' 秒'],['旧版验收项',Object.entries(t.legacy).map(([k,v])=>k+' '+v).join('　')]]):'手工档案，无关联 XML。',
 d.assignment&&!b.archive?'<div id="tag"></div>':d.svg+(b.archive?'':'<p>安装任务码请在扫码台生成</p>'),
 '<div id="history">正在读取…</div>','<div id="review"></div>'
 ];
 $('root').innerHTML='<h2>'+esc(d.id)+'　'+esc(p.name)+'</h2><p>'+esc(d.status)+'</p>'+content[tab]+
 (b.archive&&!isA?'<p class="warn">该厂家仅登记档案，不生成检测任务。</p>':'')+
 '<div class="actions">'+(!b.archive?btn('edit','详细安装单','solid'):'')+btn('export','导出档案与照片')+btn('back','新建下一台')+'</div>';
 if(d.assignment&&!b.archive&&tab===0){
  $('root').querySelector('.actions').insertAdjacentHTML('afterbegin',btn('flow',d.work?.done?'调试验收':'扫码安装','solid'));
  $('flow').onclick=()=>showPreset(d.work?.done?6:4);
 }
 if(tab===4&&d.assignment&&!b.archive)taskLabel();
 if(t?.vendor==='C'&&b.gateway&&d.assignment&&[0,2,4,6].includes(tab))commissionPanel(d);
 if(tab===6)isA?reviewDriveA($('review')):review();
 if(tab===5)api('history',{id:d.id}).then(a=>{
  if($('history')&&d.id===a.id)$('history').innerHTML=rows(a.log.map(l=>['V'+l.ver+'　'+when(l.at),({new:'建档',quick:'模板建档',profile:'修改档案',bind:'绑定',site:'现场记录',read:'检测',photo:'存照片',removePhoto:'移除照片',finish:'签认',submitWork:'工人提交',refreshSite:'现场只读',review:'验收复核'})[l.op]||l.op]));
 }).catch(e=>notice(e.message));
 if(d.assignment&&t&&!d.closed){
  $('back').insertAdjacentHTML('beforebegin',btn('sameSite','同场新增'));
  $('sameSite').onclick=()=>run(async()=>{
   const previous=d;
   clearTimeout(expiry);sequence++;notice();
   await quickForm(previous);d=null;dirty=false;
  });
 }
 $('back').onclick=()=>go(-1);
 if($('edit'))$('edit').onclick=()=>render(d.work?.done||d.signed?5:tab===2||tab===1?1:0);
 $('export').onclick=()=>run(exportArchive);
}


async function taskLabel(){
 const el=$('tag'),job=d;
 try{
  const data=await api('label',{id:job.id});
  if(!el.isConnected)return;
  el.innerHTML=(data.installSvg?'<div id="installCode"><b>扫码安装</b>'+data.installSvg+'<p>一次性安装码，有效期 15 分钟</p></div>':'')+
   (!job.review?btn('reviewNow','刷新并复核','solid')+' ':'')+
   (data.installSvg?btn('toggleLabel','查看设备码'):'')+
   '<div id="label"'+(data.installSvg?' hidden':'')+'>'+data.svg+'<b>'+esc(job.p.name)+'</b><p>'+esc(job.id)+'　设备状态</p></div>'+
   '<div id="labelTools"'+(data.installSvg?' hidden':'')+'>'+btn('printTag','打印设备码')+
   ' <a class="download" target="_blank" href="'+esc(data.panel)+'">口令派工</a> <a class="download" target="_blank" href="'+esc(data.panel)+'/board">监控大屏</a></div>';
  $('printTag').onclick=()=>window.print();
  if($('toggleLabel'))$('toggleLabel').onclick=()=>{
   const state=$('label').hidden;
   $('label').hidden=$('labelTools').hidden=!state;$('installCode').hidden=state;
   $('toggleLabel').textContent=state?'查看安装码':'查看设备码';
  };
  if($('reviewNow'))$('reviewNow').onclick=()=>run(async()=>{
   const latest=await api('get',{id:job.id});
   if(!latest.work?.done)return notice('等待手机提交安装');
   d=latest;showPreset(6);
  });
 }catch(e){el.textContent=e.message}
}
function review(){
 const el=$('review'),job=d;
 if(!d.assignment||!d.work?.done){el.textContent='请先完成模板建档、任务分配及手机安装，再刷新复核。';return}
 const reading=d.reading||d.review?.reading;
 if(!reading){el.textContent='未取得有效读数，请重新检测';return}
 const v=reading.values,pos=d.work.installation;
 const locationText=pos?[pos.source,pos.crs,pos.lat,pos.lon,'±'+pos.accuracy+' m',when(pos.time)].join('　'):'定位未知，请补录';
 el.innerHTML='<p>'+esc(d.assignment.farm)+'　'+esc(d.site.address)+'</p>'+
 '<p>安装人 '+esc(d.work.installer||'未知')+'　'+esc(locationText)+'</p><div class="photos"><div>电机全景<img id="motorPic"></div><div>控制柜外观<img id="cabinetPic"></div></div>'+
 (d.failure?'<p class="warn">本次读取失败，以下仅为复核时记录</p>':'')+'<div class="card">'+when(reading.time)+'　'+esc(({1:'正转',2:'反转',3:'停机'})[v.state])+'　母线电压 '+(Number.isFinite(v.bus)?v.bus.toFixed(1)+' V':'未知')+'　'+esc(reading.fault.title)+('　频率原值 '+(v.hz??'未知')+'（倍率待核）')+'</div>'+
 '<dl class="ratings">'+job.rated.map(([k,value])=>'<div><dt>'+k+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>'+
 (d.review?'<p>'+esc(d.review.source)+'　'+esc(d.review.by)+'　'+when(d.review.at)+'</p>'+ (btn('refreshSite','刷新网关读数','solid')):
 field('sign','技术员账号')+field('techPassword','技术员密码','','password','autocomplete="off"')+check('panel','已核对设备铭牌、照片与现场面板读数')+
 (job.pairNumber?check('pairPhone','配对号 '+esc(job.pairNumber)+'　授权此手机申请启停和给定（仅此设备，最长 1 小时）'):'')+btn('approve','提交复核','solid'));
 const pics=['motor','cabinet'].map(async slot=>{
  const data=await api('photoGet',{id:job.id,photo:job.work[slot]});
  const img=el.querySelector('#'+slot+'Pic');img.src='data:image/jpeg;base64,'+data.jpeg;await img.decode();
 });
 const action=async(op,x)=>{
  if(!await confirmAction(job.id+'　'+(x.pairNumber?'确认复核并授权手机 '+x.pairNumber:'确认提交复核结果')+'？'))return;
  run(async()=>{d=await api(op,{id:job.id,ver:job.ver,confirm:true,...x});await sidebar();showPreset(6)});
 };
 const button=el.querySelector('button');
 if(button)button.disabled=true;
 Promise.all(pics).then(()=>{if(button)button.disabled=false}).catch(()=>{if(el.isConnected)notice('照片加载失败，请刷新后复核')});
 if($('refreshSite'))$('refreshSite').onclick=()=>{
  run(async()=>{d=await api('refreshSite',{id:job.id,ver:job.ver});showPreset(6)});
 };
 if($('pairPhone'))$('pairPhone').onchange=()=>$('approve').textContent=$('pairPhone').checked?'复核并授权':'提交复核';
 if($('approve'))$('approve').onclick=()=>$('panel').checked?action('review',{pairNumber:$('pairPhone')?.checked?job.pairNumber:undefined,techLogin:document.querySelector('[name=sign]').value.trim(),techPassword:document.querySelector('[name=techPassword]').value,panel:true}):notice('请先核对照片和记录');
}

function commissionPanel(job){
 const el=document.createElement('section'),id=job.id;
 el.className='card';el.id='commission';
 $('root').insertBefore(el,$('root').querySelector('.actions'));
 let prev='',working=false;
 const draw=s=>{
  if(!el.isConnected)return;
  const state=JSON.stringify(s);if(state===prev)return;prev=state;
  const p=s.pending,action=p&&({start:'正转启动',stop:'减速停机',set:'给定 '+p.value/100+'%'})[p.action];
  el.innerHTML='<h3>C 厂现场调试</h3><p>'+esc([id,job.b.gateway,job.b.drive,'站号 '+job.b.station].join(' / '))+'</p>'+
   (!s.connected?'<details><summary>MQTT 双向调试</summary><div class="grid">'+
    field('host','服务器')+field('portNumber','TLS 端口',8883,'number')+field('user','账号')+field('password','密码','','password','autocomplete="off"')+
    field('up','上行主题')+field('down','下行主题')+'<label>协议<select name="protocol"><option value="">核对 Fd-05</option><option value="standard">标准 1</option><option value="wide">非标准 0</option></select></label></div>'+
    check('exclusive','已核对设备、主题访问权限并停止其他轮询')+btn('isfOpen','连接并采集','solid')+'</details><details open><summary>301 MQTT 监听</summary>'+
    field('listenHost','服务器',sessionStorage.getItem('listenHost-'+id)||'test.mosquitto.org')+field('listenPort','端口',sessionStorage.getItem('listenPort-'+id)||1883,'number')+
    field('topic','推送主题 1',sessionStorage.getItem('up-'+id)||s.preset?.topic||'')+field('heartbeat','心跳内容',sessionStorage.getItem('hb-'+id)||s.preset?.heartbeat||'')+btn('listen301','开始监听','solid')+'</details>':
    s.monitor?'<p>'+(s.monitor.ready?'订阅成功':'正在订阅')+'　匹配心跳 '+s.monitor.count+' 次　'+(s.monitor.heartbeat?when(s.monitor.heartbeat):'等待心跳')+'</p>'+
    (s.monitor.voltage?'<p>未认证上报　母线 '+s.monitor.voltage.bus.toFixed(1)+' V　输出原值 '+s.monitor.voltage.out+'　'+when(s.monitor.voltage.time)+'</p>':'')+btn('isfClose','停止监听'):
    '<p>'+(s.writing?'正在等待回读':s.ready?'已收到完整读数':'正在连接或等待读数')+'</p>'+
    (p&&!s.writing?'<strong>手机申请 '+esc(action)+'</strong>'+btn('isfApprove','现场确认')+btn('isfReject','拒绝'):'')+
    (!s.writing?btn('isfClose','断开调试连接'):'') )+
    (s.last?'<p>'+when(s.last.at)+' '+esc(s.last.result)+'</p>':'');
  el.querySelectorAll('button').forEach(button=>button.onclick=()=>run(async()=>{
   working=true;
   try{
    const op=button.id,x={id,ver:job.ver};
    if(op==='listen301'){
     const topic=el.querySelector('[name=topic]').value.trim(),heartbeat=el.querySelector('[name=heartbeat]').value.trim();
     const host=el.querySelector('[name=listenHost]').value.trim(),port=Number(el.querySelector('[name=listenPort]').value);
     const result=await api('isfOpen',{...x,listenOnly:true,host,port,topic,heartbeat});
     sessionStorage.setItem('listenHost-'+id,host);sessionStorage.setItem('listenPort-'+id,port);
     sessionStorage.setItem('up-'+id,topic);sessionStorage.setItem('hb-'+id,heartbeat);draw(result);return;
    }
    if(op==='isfOpen'){
     const val=k=>el.querySelector('[name="'+k+'"]').value;
     for(const k of ['host','user','password','up','down'])x[k]=val(k);
     Object.assign(x,{format:val('protocol'),port:Number(val('portNumber')),sole:$('exclusive').checked});
    }
    if(p)x.token=p.token;
    if(op==='isfApprove'){
     if(!await confirmAction(id+' / '+job.b.drive+' / 站号 '+job.b.station+'　'+action+'。请确认现场许可、人员安全、急停联锁和给定基准。执行写入？'))return;
     Object.assign(x,{confirm:true,station:job.b.station,gateway:job.b.gateway,drive:job.b.drive});
    }
    draw(await api(op,x));
   }finally{working=false}
  }));
 };
 async function refresh(){
  if(!el.isConnected)return;
  if(!working)try{const data=await api('isfView',{id});if(!working)draw(data)}catch(e){if(el.isConnected)notice(e.message)}
  if(el.isConnected)setTimeout(refresh,1500);
 }
 refresh();
}
