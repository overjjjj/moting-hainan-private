'use strict';
const $=id=>document.getElementById(id);
if(location.hash){sessionStorage.field=location.hash.slice(1);history.replaceState(null,'','/')}
async function api(op,data={},onExpire){
 const started=performance.now();
 const r=await fetch('/field',{method:'POST',headers:{Authorization:'Bearer '+sessionStorage.field},body:JSON.stringify({...data,op})});
 const body=await r.json();
 if(!r.ok)throw Error(body.error);
 if(onExpire)watchSamples(r,started,body,onExpire);
 return body;
}
const date=t=>t?new Date(t).toLocaleString('zh-CN'):'未知';
const button=(action,label)=>'<button class="btn" data-action="'+action+'">'+label+'</button>';
const input=(name,label,type='text')=>'<label class="field">'+label+'<input required name="'+name+'" type="'+type+'" step="any"></label>';
const form=(op,fields,title)=>'<form class="panel-body" data-op="'+op+'">'+fields+'<button class="btn primary">'+title+'</button></form>';
const json=v=>'<pre>'+E(JSON.stringify(v,null,2))+'</pre>';
const categories=[
 ['待安装',d=>d.stage<=3,'clipboard-list'],['待复核',d=>d.stage===4,'clipboard-check'],
 ['已复核',d=>d.active,'check'],['设备异常',d=>d.linkAlert||!!d.values?.fault,'bell']];
let selected='',generation=0,meterSetup=false;
function decide(title,note,action,withName=false){
 const dialog=$('decision'),f=dialog.querySelector('form'),by=f.elements.by;
 $('decisionTitle').textContent=title;
 dialog.querySelector('p').textContent=note;
 by.parentElement.hidden=!withName;by.required=withName;by.disabled=!withName;by.value='';
 f.querySelector('.primary').textContent=action;
 f.querySelector('[type=button]').onclick=()=>dialog.close('no');
 dialog.returnValue='no';dialog.showModal();
 return new Promise(resolve=>dialog.onclose=()=>resolve(dialog.returnValue==='yes'?(withName?by.value.trim():true):false));
}
async function render(page,filter){
 const seq=++generation;
 ui.page=page;ui.filter=filter;shell($('app'));
 const root=$('admin-root');
 root.innerHTML=head('',nav.find(a=>a[0]===page)[1],'',button('refresh','刷新'))+'<div id="feedback" role="status"></div><div id="view"></div>';
 const view=$('view');
 lucide.createIcons();
 if(page==='devices'&&filter===undefined){
  root.innerHTML='<div class="row">'+button('devices','档案与安装')+button('library','故障知识库')+button('meterSetup','电表绑定与核表')+button('powerSetup','功率采集与估算')+'</div><iframe title="设备档案与安装复核" id="archive" src="/archive"></iframe>';return;
 }
 const all=await api('fleet',{},()=>{if(seq===generation&&['overview','devices'].includes(page))openPage(page,filter)});
 if(seq!==generation)return;
 if(['overview'].includes(page))setTimeout(()=>{if(seq===generation)openPage(page,filter)},5000);
 let list=all;
 if(filter!==undefined&&filter!=='labels')list=list.filter(categories[filter][1]);
 const devices=(rows,tab=0)=>table(['设备编号','名称','塘口','阶段','通信状态','母线电压','最近有效采样'],rows.map(d=>row(['<button class="btn" data-archive="'+E(d.id)+'" data-tab="'+tab+'">'+E(d.id)+'</button>',E(d.name),E(d.pond||'未知'),E(d.status),'<span data-link class="'+(d.linkAlert?'danger':'')+'">'+E(d.link||'未知')+'</span>',Number.isFinite(d.values?.bus)?d.values.bus.toFixed(1)+' V':'未知',date(d.time)])));
 if(page==='overview'){
  view.innerHTML='<div class="metric-grid">'+categories.map(([label,test,i],k)=>'<button data-filter="'+k+'">'+stat(label,all.filter(test).length,'查看清单',i)+'</button>').join('')+'</div>'+
   '<div class="split"><div class="stack"><section class="panel"><div class="panel-head"><h2>安装待办</h2></div>'+devices(all.filter(d=>!d.active),6)+'</section><section class="panel"><div class="panel-head"><h2>设备监测</h2></div>'+devices(all.filter(d=>d.active))+'</section></div>'+
   '<section class="panel"><div class="panel-head"><h2>快捷办理</h2></div><div class="panel-body quick-grid">'+[['devices','设备建档'],['labels','打印标签'],['reviews','安装复核'],['settings','围栏设置']].map(([k,l])=>button(k,l)).join('')+'</div></section></div>';
 }else if(page==='devices')view.innerHTML=button('devices','新建档案')+devices(list,filter==='labels'?4:Number(filter)===1?6:0);


 else if(page==='backup'&&!all.length)await transferPanel(view);
 else if(!all.length){
  view.innerHTML='<div class="empty"><strong>尚未建档</strong>'+button('devices','新建设备档案')+'</div>';
  if(page==='permissions'){
   const techs=await api('techList');
   if(seq!==generation)return;
   view.insertAdjacentHTML('beforeend','<section class="panel" id="details">'+techPanel(techs)+'</section>');
   $('details').onsubmit=async e=>{
    e.preventDefault();const f=e.target,b=f.querySelector('button');if(b.disabled)return;b.disabled=true;
    try{await api('techAdd',Object.fromEntries(new FormData(f)));if(seq===generation)openPage(page)}
    catch(err){if(seq===generation)$('feedback').textContent=err.message}finally{b.disabled=false}
   };
  }
 }
 else{
  if(!all.some(d=>d.id===selected))selected=all[0].id;
  const id=selected,[d,h]=await Promise.all([api('get',{id}),api('evidence',{id})]);
  if(seq!==generation)return;
  view.innerHTML='<label class="field">设备<select id="pick">'+all.map(r=>'<option value="'+r.id+'" '+(r.id===id?'selected':'')+'>'+E(r.name)+'　'+r.id+'</option>').join('')+'</select></label><section class="panel" id="details"></section>';
  $('pick').onchange=e=>{selected=e.target.value;openPage(page)};
  const section=$('details');
  const scope='<fieldset><legend>同租户设备（分享仅限当前设备）</legend>'+all.filter(r=>r.tenant&&r.tenant===d.assignment?.tenant).map(r=>'<label><input type="checkbox" name="ids" value="'+r.id+'" '+(r.id===id?'checked disabled':'')+'>'+E(r.name)+'　'+r.id+'</label>').join('')+'</fieldset>';
  if(page==='users'){
   section.innerHTML=table(['设备','购买客户','所有人','租户','养殖场','塘口','市县代码'],all.map(r=>row([r.id,E(r.customer),E(r.lease?.owner||'待登记'),E(r.tenant),E(r.farm),E(r.pond),E(r.cityCode||'未分区')])))+
    form('customer',input('customer','购买客户')+input('farm','养殖场')+input('address','塘口')+'<label class="field">市县代码<input name="cityCode" pattern="46[0-9]{4}"></label>'+input('by','经办人')+input('reason','档案更正依据'),'保存本台档案更正');
   const f=section.querySelector('form').elements;
   for(const k of ['customer','farm','cityCode'])f[k].value=d.assignment?.[k]||'';
   f.address.value=d.site?.address||'';
  }else if(page==='leases')section.innerHTML=leasePanel(d,h,scope);
  else if(page==='reports'){
   const samples=await api('samples',{id});
   if(seq!==generation)return;
   const filter=document.createElement('input');
   filter.type='search';filter.placeholder='客户、租户、养殖场、塘口或电机';
   $('pick').before(filter);
   const pick=$('pick'),options=Array.from(pick.options);
   const placeholder=new Option('请选择设备','');placeholder.disabled=true;pick.prepend(placeholder);
   filter.oninput=()=>{
    options.forEach((o,i)=>{
     const r=all[i];o.hidden=![r.customer,r.tenant,r.farm,r.pond,r.name,r.id].join(' ').includes(filter.value.trim());
     o.disabled=o.hidden;
    });
    pick.disabled=options.every(o=>o.hidden);
    if(!pick.value||pick.selectedOptions[0]?.hidden){
     placeholder.textContent=pick.disabled?'没有匹配设备':'请选择设备';
     pick.value='';
     section.textContent=placeholder.textContent;
    }
   };
   section.innerHTML=energyPanel(h)+'<h2>采样记录</h2><p>频率和电流倍率待核</p>'+
    table(['时间','状态码','母线 V','频率原值','电流原值','故障码'],samples.map(s=>row([date(s.time),s.values.state,Number.isFinite(s.values.bus)?s.values.bus.toFixed(1):'未知',s.values.hz,s.values.current,s.values.fault])))+
    '<h2>A16 分工况统计</h2>'+runTable(h.runs);
   energyView($('energyView'),id,x=>api('energy',x),(params,r)=>downloadData(id+'-用电统计.json',JSON.stringify({
    ...params,customer:d.assignment?.customer,tenant:d.assignment?.tenant,farm:d.assignment?.farm,pond:d.site?.address,
    timezone:'Asia/Shanghai',unit:'kWh',...r},null,2)));
   setupFields();
   if(meterSetup){const panel=$(meterSetup);meterSetup=false;panel.open=true;panel.scrollIntoView()}
  }else if(page==='permissions'){
   section.innerHTML='<p>当前租户 '+E(d.assignment?.tenant||'未分配')+'　分享期限不得超过授权期限</p>'+
    form('grant',scope+'<label class="field">租户账号（选填）<input name="login" autocomplete="off"></label><label class="field">登录密码（至少12位）<input name="password" type="password" autocomplete="new-password"></label><label><input type="checkbox" name="geo"> 仅租户可查看位置与围栏</label><label><input type="checkbox" name="preflight"> 启停条件检查</label><label><input type="checkbox" name="requestControl"> 允许申请启停与给定（需现场确认）</label><label class="field">授权对象<select name="parent"><option value="">租户本人</option>'+h.grants.filter(g=>!g.parent&&!g.revoked&&g.expires>Date.now()).map(g=>'<option value="'+g.id+'">分享自 '+E(g.person)+'　'+date(g.expires)+'</option>').join('')+'</select></label><label class="field">分享对象<input name="person" placeholder="分享时必填"></label>'+input('expires','授权截止','datetime-local'),'创建授权')+
    table(['对象','截止','状态'],h.grants.map(g=>row([E(g.person),date(g.expires),g.revoked?'已撤销':g.expires<=Date.now()?'已到期':button(g.id,'撤销')])));
   const grant=section.querySelector('[data-op=grant]'),g=grant.elements;
   (g.parent.onchange=()=>{
    const shared=!!g.parent.value;
    for(const el of [g.login,g.password,g.geo,g.preflight,g.requestControl,grant.querySelector('fieldset')]){
     el.disabled=shared;(el.closest('label')||el).hidden=shared;
    }
    g.person.required=shared;g.person.parentElement.hidden=!shared;
   })();
   section.insertAdjacentHTML('beforeend',techPanel(await api('techList')));
  }else if(page==='settings'){
   const pending=h.history.findLast(v=>['propose','approve'].includes(v.kind));
   section.innerHTML='<div id="geoStatus">'+eventTable(h)+'</div>'+capturePanel(d,h.runs)+form('threshold',input('seconds','回传超时秒数　当前 '+(h.history.findLast(e=>e.kind==='threshold')?.seconds||180),'number')+input('by','设置人'),'保存本设备阈值')+'<div id="livePosition">'+livePosition(d,h)+'</div>'+
    form('propose',techFields()+input('reason','校正或移机原因、参考点证据')+'<label class="field">坐标系<select name="crs"><option>WGS84</option><option>GCJ-02</option><option>BD-09</option></select></label>'+[['lat','纬度'],['lon','经度'],['accuracy','参考精度 m'],['limit','允许定位误差 m']].map(([k,l])=>input(k,l,'number')).join('')+'<label class="field">圆形半径 m<input type="number" name="radius" step="any"></label><label class="field">多边形顶点（每行纬度,经度，留空使用圆形）<textarea name="vertices" placeholder="与参考点相同坐标系，按边界顺序输入，首尾无需重复"></textarea></label>','申请位置与围栏修订')+
    (pending?.kind==='propose'?json(pending)+form('approve',techFields()+'<input type="hidden" name="proposal" value="'+pending.uid+'">','审批并生效'):'')+
    '<h2>登记现场记录</h2>'+form('import','<label class="field">记录类型<select name="kind"><option value="position">模块位置</option><option value="radio">A16 地下 4G</option></select></label>'+input('by','记录人')+input('ref','原报文或日志编号')+'<label class="field">现场记录（JSON）<textarea required name="data"></textarea></label>','保存记录')+'<details><summary>原始记录</summary>'+json(h.history)+'</details>';
   {
    const refresh=async()=>{
     if(seq!==generation)return;
     try{
      const next=await api('evidence',{id});
      if(seq===generation){
       $('runStats').innerHTML=stats(next.runs);
       $('geoStatus').innerHTML=eventTable(next);
       $('livePosition').innerHTML=livePosition(d,next);
      }
     }catch{if(seq===generation){$('runStats').textContent='连接中断，当前状态未知';$('geoStatus').textContent='连接中断，定位未知';$('livePosition').textContent='请刷新后核对定位'}}
     if(seq===generation)setTimeout(refresh,3000);
    };
    setTimeout(refresh,3000);
   }
  }else if(page==='logs')section.innerHTML=logs(h,[...(await api('history',{id})).log,...await api('bookLog')]);
  else if(page==='backup'){await transferPanel(section,id);return}
  else{
   section.innerHTML='<div id="alerts" role="status">'+notifyPanel(h)+'</div>'+reminders(all.find(r=>r.id===id),h);
   const poll=async()=>{
    if(seq!==generation)return;
    try{
     const [next,fleet]=await Promise.all([api('evidence',{id}),api('fleet')]);
     if(seq!==generation)return;
     $('alerts').innerHTML=notifyPanel(next);
     const temp=document.createElement('div');
     temp.innerHTML=reminders(fleet.find(r=>r.id===id),next);
     const menu=section.querySelector('[name=event]'),value=menu.value;
     if(menu.innerHTML!==temp.querySelector('select').innerHTML){
      menu.innerHTML=temp.querySelector('select').innerHTML;menu.value=value;
     }
     $('eventList').innerHTML=temp.querySelector('#eventList').innerHTML;
    }catch{if(seq===generation)$('alerts').textContent='告警服务不可用，状态未知'}
    if(seq===generation)setTimeout(poll,5000);
   };
   setTimeout(poll,5000);
  }
  section.onsubmit=async e=>{
   e.preventDefault();
   const submit=e.target.querySelector('button[type=submit],button:not([type])');
   if(submit?.disabled)return;
   if(submit)submit.disabled=true;
   try{
    const f=e.target,x=Object.fromEntries(new FormData(f));
    let op=f.dataset.op;
    if(f.elements.techPassword)f.elements.techPassword.value='';
    if(op==='powerProfile'){
     for(const k of ['confirm','active','balanced','pwm'])x[k]=x[k]==='on';
     if(x.method!=='功率积分'){x.unit='V/A';x.scale=1}
     for(const k of ['maxGap','scale','pf','correction'])if(k in x){if(x[k]==='')delete x[k];else x[k]=Number(x[k])}
     for(const k of ['start','end'])if(k in x)x[k]=Date.parse(x[k]+'+08:00');
     meterSetup='powerSetup';
    }
    if(op==='meter'){
     x.forward=x.forward==='on';x.time=Date.parse(x.time+'+08:00');x.raw=Number(x.raw);x.scale=Number(x.scale);x.confirm=x.confirm==='on';x.reset=x.reset==='on';
    }
    if(op==='grant'){
     if(x.parent&&(x.login||x.password))throw Error('仅租户本人可以设置账号');
     x.requestControl=x.requestControl==='on';x.preflight=x.requestControl||x.preflight==='on';x.geo=x.geo==='on';x.tenant=d.assignment?.tenant;x.expires=Date.parse(x.expires);
     if(!x.parent)x.ids=[id,...new FormData(f).getAll('ids')];else delete x.ids;
    }
    if(op==='customer'){x.tenant=d.assignment?.tenant;x.ver=d.ver}
    if(op==='threshold')x.seconds=Number(x.seconds);
    if(op==='lease'){x.ids=[id,...new FormData(f).getAll('ids')];x.tenant=d.assignment?.tenant;x.start=Date.parse(x.start);x.end=Date.parse(x.end)}
    if(op==='beginRun'){x.heartbeatOnly=x.heartbeatOnly==='on';x.gateway=d.b?.gateway;x.ver=d.ver;x.duration=Number(x.duration);x.period=Number(x.period)}
    if(op==='propose'&&x.vertices.trim()){
     if(x.radius)throw Error('圆形和多边形请只选一种');
     x.vertices=x.vertices.trim().split(/\r?\n/).map(line=>{
      const pair=line.split(/[,，]/);
      if(pair.length!==2||pair.some(s=>!s.trim()))throw Error('每行填写纬度,经度');
      return {lat:Number(pair[0]),lon:Number(pair[1])};
     });
    }
    if(op==='propose')for(const k of ['lat','lon','radius','accuracy','limit'])x[k]=Number(x[k]);
    let data=x;
    if(op==='import'){if(!['radio','position'].includes(x.kind))throw Error('记录类型无效');op=x.kind;data={...JSON.parse(x.data),by:x.by,ref:x.ref}}
    const result=await api(op,{...data,id});
    if(seq!==generation)return;
    await render(page);
    $('feedback').textContent=result.login?'已创建账号 '+result.login:result.uid&&result.key&&op==='beginRun'?'本机接收地址 '+location.origin+'/feed　轮次 '+result.uid+'　本轮密钥（仅显示一次） '+result.key:result.key?'仅显示一次，请单独保管密钥 '+result.key:'已保存';
   }catch(err){if(seq===generation){$('feedback').textContent=err instanceof SyntaxError?'请检查 JSON 格式':err.message;$('feedback').scrollIntoView({block:'nearest'})}}
   finally{if(submit)submit.disabled=false}
  };
 }
 lucide.createIcons();
}
function openPage(page,filter){render(page,filter).catch(e=>{$('feedback').textContent=e.message})}
document.onclick=async e=>{
 const b=e.target.closest('button');
 if(!b)return;
 const {action,page,filter}=b.dataset;
 if(b.dataset.archive){
  window.archiveTarget={id:b.dataset.archive,tab:b.dataset.tab};return openPage('devices');
 }
 if(page)return openPage(page);
 if(filter!==undefined)return openPage('devices',filter);
 if(b.dataset.disable){
  if(!await decide('停用技术员账号',b.dataset.disable+' 将无法登录或签认。','停用'))return;
  try{await api('techDisable',{login:b.dataset.disable});openPage('permissions')}catch(err){$('feedback').textContent=err.message}
  return;
 }
 if(!action)return;
 try{
  if(action==='meterSetup'||action==='powerSetup'){
   const frame=$('archive').contentWindow;
   selected=frame.document.querySelector('#root h2')?.textContent.split('　')[0]||selected;
   meterSetup=action==='meterSetup'?'meterForm':'powerSetup';return openPage('reports');
  }
  if(action==='library'){$('archive').src='/library';return}
  if(action==='export'||action==='brief'){
   const brief=action==='brief',id=selected;
   const by=await decide(brief?'导出脱敏摘要':'导出内部原件',brief?'仅含统计和索引。':'含照片、位置及个人资料，请勿外发。','导出',true);
   if(!by?.trim())return;
   const pack=await api(brief?'brief':'pack',{id,by});
   const {day,uid,scope}=pack.meta;
   downloadData([day,brief?'摘要':id,'A01-A16',scope,uid].join('_')+'.json',JSON.stringify(pack,null,2));
   if(ui.page==='backup'&&selected===id)await transferPanel($('details'),id);
   $('feedback').textContent='已生成'+scope+'，请核对下载文件　'+uid;
  }else if(action.includes('-')){
   if(!await decide('撤销授权',selected+' 的该项授权及其下属分享将立即失效。','撤销'))return;
   await api('revoke',{id:selected,grant:action});openPage('permissions');
  }else if(action==='labels'||action==='reviews')openPage('devices',action==='labels'?'labels':1);
  else if(action==='refresh')openPage(ui.page,ui.filter);
  else openPage(action);
 }catch(err){$('feedback').textContent=err.message}
};
openPage('overview');
