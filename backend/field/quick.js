'use strict';
async function quickForm(){
 const t=await api('templates'),m=t.motor,o=t.operation;
 const recent=(k,label,items)=>field(k,label,'','text','list="'+k+'List" placeholder="选择或首次填写"')+'<datalist id="'+k+'List">'+items.map(a=>'<option value="'+esc(a)+'"></option>').join('')+'</datalist>';
 const motor=m.kw+' kW　'+m.volts+' V　'+m.amps+' A　'+m.hz+' Hz　'+m.rpm+' r/min';
 $('badge').textContent='技术员后台';
 $('tabs').innerHTML='<button class="active" disabled>新建电机档案</button>';
 $('root').innerHTML=''+
 form('<label>变频器厂家与型号<select name="vendor">'+['C','A','B'].map(k=>'<option value="'+k+'">'+esc(t.vendors[k].name)+'</option>').join('')+'</select></label>'+
 '<small id="hint"></small><div id="xml"><label>电机配置 XML<select name="version"><option value="1.0">海南 7.5 kW　1.0 基础版</option><option value="1.1">海南 7.5 kW　1.1 含 A9 空项</option></select></label>'+
 grid(btn('download','下载所选 XML'),'<label class="button">识别已有模板<input type="file" id="match" accept=".xml"></label>')+'<small>仅支持随包模板，A9 空项不计为零。</small></div>'+
 '<div class="card"><b>铭牌核对参考</b><p>'+motor+'</p><details><summary>运行与保护参数</summary><p>预置 '+o.presetHz+' Hz，最大 / 上限 '+o.maxHz+' / '+o.upperHz+' Hz，加速 / 减速 '+o.accelSeconds+' / '+o.decelSeconds+' 秒。</p><p>旧验收项仅供对照，不映射到新版 A9。</p>'+Object.entries(t.legacy).map(([k,v])=>'<div class="line">'+k+'<b>'+esc(v)+'</b></div>').join('')+'<p>交货另核 GPS 精度和常闭温度保护开关。</p></details></div>'+
 grid(field('serial','电机出厂号'),'<label>平台编号（可选）<input name="id" placeholder="自动生成"></label>')+
 grid(field('drive','变频器编号'),field('gateway','4G 模块编号'))+
 grid(recent('tech','技术员',t.tech),recent('address','安装塘口',t.address))+
 '<div id="comm">'+grid(recent('port','电脑串口，如 COM3',t.ports),select('station','站号','1',Array.from({length:247},(_,i)=>String(i+1))))+
 grid(select('baud','波特率','9600',['1200','2400','4800','9600','19200','38400','57600','115200']),select('format','串口格式','8N1',['8N1','8N2','8E1','8O1']))+'</div>'+
 check('confirm','已确认实际铭牌与所选模板一致，并核对厂家与通信信息'),'保存档案');

 const f=$('form'),e=f.elements;
 f.className='preset';
 const left=document.createElement('div'),right=document.createElement('div');
 left.className='left';right.className='right';
 const parts=[...f.children];
 left.append(...parts.slice(0,4));right.append(...parts.slice(4,-2));left.append(right.querySelector('#comm'));
 parts.at(-2).className='bottom';f.prepend(left,right);
 right.insertAdjacentHTML('afterbegin',grid(recent('customer','购买客户',t.customer),recent('tenant','租户',t.tenant))+grid(recent('farm','养殖场',t.farm),field('name','电机名称')));
 right.insertAdjacentHTML('beforeend','<label>市县行政代码（选填）<input name="cityCode" pattern="46[0-9]{4}" placeholder="未登记归入未分区"></label>');
 const update=()=>{
  const v=e.vendor.value,c=v==='C';
  $('hint').textContent=t.vendors[v].note;
  for(const id of ['comm','xml']){
   $(id).hidden=!c;
   $(id).querySelectorAll('input,select,button').forEach(a=>a.disabled=!c);
  }
  $('confirm').checked=false;
 };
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
  values.mode='site';
  if(values.vendor==='C'&&!values.version)return notice('请选择 XML 版本');
  if(!$('confirm').checked)return notice('请先核对铭牌和配置');
  run(async()=>{d=await api('quick',{...values,assigned:true,confirm:true});dirty=false;await sidebar();showPreset()});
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
 b.archive?'仅建档，通信协议待核。':values([['电脑串口',b.port],['站号',b.station],['波特率',b.baud],['串口格式',b.format]]),
 t?rows([['配置来源',t.source],['电机模板',t.motor.name],['XML',t.xml?.file||(isA?'A-7.5kW.xml（仅核对）':'该厂家暂无核定 XML')],['参考频率（预置 / 最大 / 上限）',[t.operation.presetHz,t.operation.maxHz,t.operation.upperHz].join(' / ')+' Hz'],['加速 / 减速',t.operation.accelSeconds+' / '+t.operation.decelSeconds+' 秒'],['旧版验收项',Object.entries(t.legacy).map(([k,v])=>k+' '+v).join('　')]]):'手工档案，无关联 XML。',
 d.assignment&&!b.archive?'<div id="tag"></div>':d.svg+(b.archive?'':'<p>安装任务码请在扫码台生成</p>'),
 '<div id="history">正在读取…</div>','<div id="review"></div>'
 ];
 $('root').innerHTML='<h2>'+esc(d.id)+'　'+esc(p.name)+'</h2><p>'+esc(d.status)+'</p>'+content[tab]+
 (b.archive&&!isA?'<p class="warn">该厂家仅登记档案，不生成检测任务。</p>':'')+
 '<div class="actions">'+(!b.archive?btn('edit','详细安装单','solid'):'')+btn('export','导出档案与照片')+btn('back','新建下一台')+'</div>';
 if(d.assignment&&!b.archive&&tab===0){
  $('root').querySelector('.actions').insertAdjacentHTML('afterbegin',btn('flow',d.work?.done?'调试验收':'查看标签与派工','solid'));
  $('flow').onclick=()=>showPreset(d.work?.done?6:4);
 }
 if(tab===4&&d.assignment&&!b.archive)taskLabel();
 if(tab===6)isA?reviewDriveA($('review')):review();
 if(tab===5)api('history',{id:d.id}).then(a=>{
  if($('history')&&d.id===a.id)$('history').innerHTML=rows(a.log.map(l=>['V'+l.ver+'　'+when(l.at),({new:'建档',quick:'模板建档',profile:'修改档案',bind:'绑定',site:'现场记录',read:'检测',photo:'存照片',removePhoto:'移除照片',finish:'签认',submitWork:'工人提交',refreshSite:'现场只读',review:'验收复核'})[l.op]||l.op]));
 }).catch(e=>notice(e.message));
 $('back').onclick=()=>go(-1);
 if($('edit'))$('edit').onclick=()=>render(d.work?.done||d.signed?5:tab===2||tab===1?1:0);
 $('export').onclick=()=>run(exportArchive);
}


async function taskLabel(){
 const el=$('tag'),job=d;
 try{
  const data=await api('label',{id:job.id});
  el.innerHTML='<div id="label">'+data.svg+'<b>'+esc(job.p.name)+'</b><p>'+esc(job.id)+'　'+'局域网标签'+'</p></div>'+
   '<p>用系统相机扫此标签。普通用户只看状态，工人凭单独口令安装。更换局域网地址后请重打。</p>'+
   btn('printTag','打印标签')+' <a class="download" target="_blank" href="'+esc(data.panel)+'">分配安装口令</a> <a class="download" target="_blank" href="'+esc(data.panel)+'/board">监控大屏</a>';
  el.querySelector('button').onclick=()=>window.print();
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
 (d.review?'<p>'+esc(d.review.source)+'　'+esc(d.review.by)+'　'+when(d.review.at)+'</p>'+ (check('exclusiveAgain','确认其他主站停止轮询且电脑仍独占串口')+btn('refreshSite','重新读取','solid')):
 field('sign','技术员账号')+field('techPassword','技术员密码','','password','autocomplete="off"')+check('panel','已核对设备铭牌、照片与现场面板读数')+btn('approve','提交复核','solid'));
 const pics=['motor','cabinet'].map(async slot=>{
  const data=await api('photoGet',{id:job.id,photo:job.work[slot]});
  const img=el.querySelector('#'+slot+'Pic');img.src='data:image/jpeg;base64,'+data.jpeg;await img.decode();
 });
 const action=async(op,x)=>{
  if(!await confirmAction(job.id+'　'+({review:'确认提交复核结果'})[op]+'？'))return;
  run(async()=>{d=await api(op,{id:job.id,ver:job.ver,confirm:true,...x});await sidebar();showPreset(6)});
 };
 const button=el.querySelector('button');
 if(button)button.disabled=true;
 Promise.all(pics).then(()=>{if(button)button.disabled=false}).catch(()=>{if(el.isConnected)notice('照片加载失败，请刷新后复核')});
 if($('refreshSite'))$('refreshSite').onclick=()=>{
  if(!$('exclusiveAgain').checked)return notice('先核对串口独占');
  run(async()=>{d=await api('refreshSite',{id:job.id,ver:job.ver,exclusive:true});showPreset(6)});
 };
 if($('approve'))$('approve').onclick=()=>$('panel').checked?action('review',{techLogin:document.querySelector('[name=sign]').value.trim(),techPassword:document.querySelector('[name=techPassword]').value,panel:true}):notice('请先核对照片和记录');
}
