'use strict';
if(window.self!==window.top){
 document.body.classList.add('embedded');
 document.querySelector('aside .pair').insertBefore(document.getElementById('reload'),document.getElementById('quick'));
}
const $=id=>document.getElementById(id),esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const token=location.hash.slice(1)||sessionStorage.field;
if(token){sessionStorage.field=token;history.replaceState(null,'','/archive')}
let d,step=0,dirty=false,pending=false,expiry,sequence=0;
const steps=['档案','绑定','检测','调试','现场','验收'];
const btn=(id,label,cls='')=>'<button type="button" id="'+id+'" class="'+cls+'">'+label+'</button>';
const field=(k,label,v='',type='text',extra='')=>'<label>'+label+'<input required name="'+k+'" value="'+esc(v)+'" type="'+type+'" '+extra+'></label>';
const num=(k,label,v)=>field(k,label,v,'number','min="0.001" step="any"');
const select=(k,label,v,opts)=>'<label>'+label+'<select name="'+k+'">'+opts.map(t=>'<option '+(v===t?'selected':'')+'>'+t+'</option>').join('')+'</select></label>';
const form=(html,label)=>'<form id="form">'+html+'<button class="primary">'+label+'</button></form>';
const check=(id,label)=>'<label><input type="checkbox" id="'+id+'">'+label+'</label>';
const grid=(a,b)=>'<div class="grid">'+a+b+'</div>';
const scan=(k,label)=>'<label class="button">'+label+'<input type="file" data-scan="'+k+'" accept="image/*"></label>';

const when=t=>new Date(t).toLocaleString('zh-CN',{hour12:false});
function notice(s='',ok=false){$('notice').className=ok?'ok':'';$('notice').textContent=s}
async function api(op,x={}){
 const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),23000);
 try{
  const r=await fetch('/field',{method:'POST',signal:ac.signal,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({op,...x})});
  const v=await r.json();if(!r.ok)throw Error(v.error||'请求失败');if(v.serverTime)v.received=performance.now();return v;
 }catch(e){
  if($('reading')){clearTimeout(expiry);$('reading').textContent='请重新检测';delete d.reading}
  throw e.name==='AbortError'||e instanceof TypeError?Error('连接中断，结果未知。请恢复局域网并刷新核实，不会自动重发。'):e}
 finally{clearTimeout(timer)}
}
async function run(fn){
 if(pending)return;
 pending=true;document.body.classList.add('pending');notice();
 try{await fn()}catch(e){notice(e.message)}finally{pending=false;document.body.classList.remove('pending')}
}
function confirmAction(s){
 $('question').textContent=s;const dialog=$('dialog');dialog.returnValue='no';dialog.showModal();
 return new Promise(resolve=>dialog.onclose=()=>resolve(dialog.returnValue==='yes'));
}
function go(n){
 if(dirty&&!confirm('本页尚未保存，确定离开？'))return;
 if(n===-1)return run(home);
 if(n>0&&!d?.ver)return notice('请先保存电机档案');
 render(n);
}
async function save(op,x,n=step){
 const job=await api(op,{...x,mode:d.mode,id:d.id||x.id,ver:d.ver});
 d=job;render(n);notice(job.failure||'已保存到电脑',!job.failure);
}
async function sidebar(){
 const list=await api('list');
 const leave=()=>!dirty||confirm('本页尚未保存，确定离开？');
 const open=v=>run(async()=>{
  if(!v)throw Error('本机没有此码，请核对设备');
  if(!leave())return;
  d=await api('get',{id:v.id});dirty=false;draw();showPreset();
 });
 function draw(){
  const q=$('filter').value.trim().toLowerCase();
  $('devices').innerHTML=list.map((v,i)=>[v.id,v.name,v.address].join(' ').toLowerCase().includes(q)?
   '<button data-open="'+i+'" class="'+(d?.id===v.id?'active':'')+'"><b>'+esc(v.id)+'　'+esc(v.name)+'</b><small>'+''+esc(v.status)+'　'+esc(v.address||'位置待填')+'</small></button>':'').join('')||(list.length?'<small>没有匹配的设备</small>':'<small>尚未建档</small>');
  document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>open(list[+b.dataset.open]));
 }
 $('filter').oninput=draw;draw();
 $('quick').onclick=()=>{if(leave())run(home)};
 $('reload').onclick=()=>{if(!leave())return;const v=list.find(a=>a.id===d?.id);dirty=false;if(v)run(async()=>{d=await api('get',{id:v.id});await sidebar();showPreset($('review')?6:0)});else run(home)};
 $('siteNew').onclick=()=>{if(leave()){d={mode:'site'};draw();render(0)}};
 scans(code=>open(list.find(v=>v.code===code||v.id===code)));
}
async function home(){
 clearTimeout(expiry);sequence++;dirty=false;d=null;notice();
 await sidebar();await quickForm();
}
async function canvas(file,width){
 const image=new Image(),url=URL.createObjectURL(file);
 try{
  image.src=url;await image.decode();const s=Math.min(1,width/Math.max(image.width,image.height));
  const c=document.createElement('canvas');c.width=Math.round(image.width*s);c.height=Math.round(image.height*s);
  c.getContext('2d').drawImage(image,0,0,c.width,c.height);return c;
 }finally{URL.revokeObjectURL(url)}
}
function scans(open){
 document.querySelectorAll(open?'aside [data-scan]':'#root [data-scan]').forEach(input=>input.onchange=async()=>{
  const f=input.files[0];if(!f)return;
  try{
   const c=await canvas(f,1800);
   const code=jsQR(c.getContext('2d').getImageData(0,0,c.width,c.height).data,c.width,c.height)?.data;
   if(!code)throw Error('未识别二维码，请重拍或手填');
   if(input.dataset.scan==='open')open(code);
   else{document.querySelector('[name="'+input.dataset.scan+'"]').value=code;dirty=true;notice('已识别，请核对编号',true)}
  }catch(e){notice(e.message)}finally{input.value=''}
 });
}
function render(n){
 $('tabs').innerHTML=d?.ver?btn('detailBack','‹ 档案详情'):btn('detailBack','‹ 模板建档');
 $('detailBack').onclick=()=>{if(!dirty||confirm('放弃本页修改？')){dirty=false;if(d.ver)showPreset();else run(home)}};
 if(d.closed)n=5;
 step=n;clearTimeout(expiry);dirty=false;notice();window.scrollTo(0,0);const version=++sequence;
 $('badge').textContent='设备只读';
 $('root').innerHTML='<div class="line">'+btn('back','‹ 安装单','link')+'<small>'+esc(d.id||'新建')+'　'+(d.ver?'版本 '+d.ver:'')+'</small></div><nav>'+steps.map((t,i)=>btn('s'+i,t,i===n?'active':'')).join('')+'</nav><div id="page"></div>';
 $('back').onclick=()=>go(-1);steps.forEach((_,i)=>$('s'+i).onclick=()=>go(i));
 const page=$('page'),p=d.p||{},b=d.b||{},s=d.site||{},v=d.reading?.values;
 const bind=(label,html,op,next)=>{
  page.innerHTML='<h1>'+label+'</h1>'+form(html,'保存并继续');
  const f=$('form');f.oninput=()=>dirty=true;
  f.onsubmit=e=>{e.preventDefault();const values=Object.fromEntries(new FormData(f));run(()=>save(op,values,next))};
  scans();
 };
 if(n===0){
  
  bind('电机档案',(d.id?'<p>电机编号和出厂编号已锁定。修改型号或厂家后需重新绑定、检测。</p>':field('id','平台电机编号','','text','placeholder="如 HN-000001"'))+
   grid(field('name','设备名称',p.name),field('tech','安装人员',p.tech))+
   grid(field('maker','电机厂家',p.maker),field('model','铭牌型号',p.model))+field('serial','电机出厂编号',p.serial,'text',d.id?'readonly':'')+
   grid(num('kw','额定功率 kW',p.kw),num('volts','额定电压 V',p.volts))+num('amps','额定电流 A',p.amps),d.ver?'profile':'new',1);
 }else if(n===1){
  bind('绑定设备','<p>C 厂 ISF100B　每台电机独占变频器和 4G 模块。换绑后重新检测。</p>'+
   field('drive','变频器序列号',b.drive)+field('gateway','4G 模块编号或 IMEI',b.gateway)+grid(scan('drive','识别变频器码'),scan('gateway','识别模块码'))+
   grid(field('port','电脑 USB 串口',b.port||''),field('station','站号',b.station||'1','number','min="1" max="247"'))+
   grid(select('baud','波特率',b.baud||'9600',['1200','2400','4800','9600','19200','38400','57600','115200']),select('format','串口格式',b.format||'8N1',['8N1','8N2','8E1','8O1']))+
   '<small>预填值仅供核对，请按现场实际值填写。绑定只登记编号。</small>','bind',2);
  page.insertAdjacentHTML('beforeend',label());
 }else if(n===2||n===3){
  const control=n===3;
  page.innerHTML='<h1>'+(control?'单机调试':'通信检测')+'</h1><p>'+esc(b.drive||'尚未绑定')+'　'+esc(b.port)+'　站 '+esc(b.station)+'</p>'+
   (control?'<div class="warn">现场写入锁定。实体许可、检修状态及调速范围尚未核验。</div>':check('exclusive','已核对串口及站号，确认没有其他主站或 4G 模块轮询'))+
   '<div id="reading"></div>'+
   (!control?btn('read','读取一次现场数据','primary'):'')+
   btn('next',control?'填写安装记录':'进入单机调试');
  const r=d.reading;
  const age=()=>d.serverTime-r?.time+performance.now()-d.received;
  function show(){
   if(version!==sequence)return;
   if(!r||age()>=30000||age()<0){
    $('reading').innerHTML='<div class="card">'+esc(d.failure||(r?'读数已过期，请重新检测':'等待读取'))+'</div>';return;
   }
   const v=r.values;
   $('reading').innerHTML='<p>'+when(r.time)+'　'+'USB 直读'+'</p><div class="data">'+
    [['运行状态',({1:'正转',2:'反转',3:'停机'})[v.state]||'未知'],['母线电压 V',Number.isFinite(v.bus)?v.bus.toFixed(1):'未知'],['频率原值',v.hz],['电流原值',v.current],['输出电压原值',v.out],['转速原值',v.rpm]].map(([k,a])=>'<div><small>'+k+'</small><b>'+a+'</b></div>').join('')+
    '</div><small>原值倍率待核</small><div class="card">8000H / '+r.fault.code+'　'+esc(r.fault.title)+'</div>';
   expiry=setTimeout(show,30010-age());
  }
  show();
  if($('read'))$('read').onclick=()=>run(()=>save('read',{exclusive:!!$('exclusive')?.checked}));
  $('next').onclick=()=>go(n+1);
 }else if(n===4){
  bind('安装记录',field('address','安装地址 / 塘口',s.address)+
   grid(field('lat','纬度',s.lat,'number','step="any"'),field('lon','经度',s.lon,'number','step="any"'))+
   '<input type="hidden" name="method" value="'+esc(s.method||'手填')+'"><input type="hidden" name="accuracy" value="'+esc(s.accuracy)+'">'+
   btn('locate','尝试手机定位')+'<small>无法定位可手填。经纬度一起留空可保存草稿，签认前须补齐。</small>'+
   '<label>安装备注<textarea name="note" maxlength="1000">'+esc(s.note)+'</textarea></label>','site',5);
  const f=$('form').elements;
  f.lat.required=f.lon.required=false;
  f.lat.oninput=f.lon.oninput=()=>f.method.value='手填';
  $('locate').onclick=()=>{
   if(!navigator.geolocation||!isSecureContext)return notice('当前浏览器不允许定位，请手填坐标。');
   navigator.geolocation.getCurrentPosition(({coords})=>{
    if(sequence!==version)return;
    f.lat.value=coords.latitude;f.lon.value=coords.longitude;f.method.value='手机定位';f.accuracy.value=coords.accuracy;dirty=true;
    notice('定位精度约 '+Math.round(coords.accuracy)+' 米，请核对',true)
   },()=>notice('定位失败，请手填经纬度'),{timeout:10000,enableHighAccuracy:true});
  };
  $('form').lastElementChild.insertAdjacentHTML('beforebegin','<h2>安装照片</h2><div id="photos" class="photos"></div><label class="button">拍照或从相册选择<input type="file" accept="image/*" id="photo"></label>');
  const draw=()=>{
   $('photos').innerHTML=d.photos.map((id,i)=>'<div><img id="img'+i+'" alt="现场照片">'+btn('rm'+i,'移除')+'</div>').join('');
   d.photos.forEach((id,i)=>{
    api('photoGet',{id:d.id,photo:id}).then(v=>{if(version===sequence&&d.photos[i]===id&&$('img'+i))$('img'+i).src='data:image/jpeg;base64,'+v.jpeg}).catch(()=>notice('照片加载失败'));
    $('rm'+i).onclick=async()=>{if(await confirmAction('移除这张照片？'))run(async()=>{d=await api('removePhoto',{id:d.id,ver:d.ver,photo:id});draw()})};
   });
  };draw();
  $('photo').onchange=e=>run(async()=>{
   const file=e.target.files[0];if(!file)return;
   const c=await canvas(file,1600);d=await api('photo',{id:d.id,ver:d.ver,jpeg:c.toDataURL('image/jpeg',0.8).split(',')[1]});draw();notice('照片已保存，请继续保存地址和备注',true);
  });
 }else{
  page.innerHTML='<h1>'+esc(d.status)+'</h1><p>'+esc(p.name)+'　'+esc(d.id)+'　'+'现场记录'+'</p>'+
   [['铭牌',p.model+' / '+p.serial],['变频器',b.drive],['4G 模块',b.gateway],['最近一次检测',d.reading&&when(d.reading.time)],['安装地址',s.address],['坐标',s.lat!=null?s.lat+', '+s.lon+'　'+s.method:''],['照片',d.photos.length+' 张'],['调试','真机控制待核验']].map(([k,v])=>'<div class="row">'+k+'　'+esc(v||'待补充')+'</div>').join('')+
   (v?'<h2>检测记录（非实时）</h2><p>'+esc(b.port)+' / 站 '+esc(b.station)+'　母线 '+(Number.isFinite(v.bus)?v.bus.toFixed(1)+' V':'未知')+'　状态码 '+v.state+'<br>频率原值 '+v.hz+'　电流原值 '+v.current+'<br>故障 '+esc(d.reading.fault.code)+'　'+esc(d.reading.fault.title)+'</p>'+(d.signed?'':check('panel','已对照面板核对设备和检测记录')):'')+
   (d.signed?'<p>签认人 '+esc(d.signed.tech)+'　'+when(d.signed.at)+'</p>':field('techLogin','指定技术员账号')+field('techPassword','独立密码','','password','autocomplete="off"')+check('checked','已核对本单档案、读数和安装记录')+btn('finish','提交现场签认','primary'))+
   label()+btn('export','下载安装单及照片（JSON）')+'<p>仅保存在本机，未同步。请勿将安装资料或入口码转发。</p>';
  if($('finish'))$('finish').onclick=()=>run(()=>save('finish',{techLogin:document.querySelector('[name=techLogin]').value.trim(),techPassword:document.querySelector('[name=techPassword]').value,panel:!!$('panel')?.checked,confirm:$('checked').checked}));
  $('export').onclick=()=>run(exportArchive);
 }
}
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
function label(){return '<details><summary>查看固定设备码</summary>'+d.svg+'<p>'+esc(d.id)+'　'+('仅标识本机档案，待云端登记')+'</p></details>'}
run(async()=>{
 const target=window.parent!==window&&parent.archiveTarget;
 if(!target)return home();
 delete parent.archiveTarget;
 d=await api('get',{id:target.id});await sidebar();showPreset(Number(target.tab));
});

async function exportArchive(){
 const {id,ver}=d;
 const by=window.parent!==window?await parent.decide('导出内部原件','含照片、位置及个人资料，请勿外发。','导出',true):prompt('请输入导出人姓名（内部原件请勿外发）');
 if(!by?.trim())return;
 const data=await api('pack',{id,ver,by});
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
 a.download=[data.meta.day,id,'A01-A16','内部原件',data.meta.uid].join('_')+'.json';
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
