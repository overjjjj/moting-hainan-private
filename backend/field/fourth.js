'use strict';
function techFields(){
 return input('techLogin','技术员账号')+'<label class="field">独立密码<input type="password" name="techPassword" required autocomplete="off"></label>';
}
function techPanel(list){
 return '<h2>技术员账号</h2><p>姓名须与工单一致。围栏申请和审批须由不同技术员完成。</p>'+
 form('techAdd',input('name','技术员姓名')+input('login','技术员登录名')+input('password','独立密码（12–128 位）','password'),'建立技术员账号')+
 table(['账号','姓名','登记时间','状态'],list.map(t=>row([E(t.login),E(t.name),date(t.created),t.disabled?'停用　'+date(t.disabled):'<button class="btn" data-disable="'+E(t.login)+'">停用</button>'])));
}
function mergePanel(root,id){
 if(!id)return;
 root.insertAdjacentHTML('beforeend','<section class="panel-body"><h2>档案双向合并</h2><p>限同一原始档案的两份工作库。使用上方文件口令。合并后回传新档案包，由另一端预览并确认。权限、采样、设备绑定和审批不随档案修改。</p><div class="row"><button class="btn" id="mergeExport">导出档案包</button><button class="btn" id="mergePick">选择对方档案包</button><input type="file" id="mergeFile" hidden></div><div id="mergeView"></div></section>');
 const pass=root.querySelector('#passphrase'),file=root.querySelector('#mergeFile'),view=root.querySelector('#mergeView');
 const names={customer:'购买客户',farm:'养殖场',address:'塘口',cityCode:'市县代码'};
 const kinds={same:'一致',local:'保留本机新版本',remote:'采用对方新版本',join:'值相同，合并版本'};
 root.querySelector('#mergeExport').onclick=async()=>{
  try{
   const r=await api('mergeExport',{id,password:pass.value});
   downloadData(id+'-'+Date.now()+'.hnp',r.blob);pass.value='';
  }catch(e){$('feedback').textContent=e.message}
 };
 root.querySelector('#mergePick').onclick=()=>{file.value='';file.click()};
 file.onchange=async()=>{
  view.replaceChildren();
  try{
   if(!file.files[0])return;
   if(file.files[0].size>4*1024*1024)throw Error('档案包过大');
   const data={id,password:pass.value,blob:await file.files[0].text()};
   const {rows,stamp,ver}=await api('mergePreview',data);
   pass.value='';
   const choose=r=>'<select required name="'+r.key+'"><option value="">选择保留版本</option><option value="local">保留本机</option><option value="remote">采用对方</option></select>';
   const body=table(['字段','本机','对方','处理'],rows.map(r=>row([names[r.key],E(r.local),E(r.remote),kinds[r.kind]||choose(r)])));
   if(!rows.some(r=>['conflict','join','remote'].includes(r.kind))){view.innerHTML=body+'<p>本机已包含全部变更</p>';return}
   view.innerHTML='<form id="resolve">'+body+techFields()+input('reason','合并依据')+'<button class="btn primary">签认并合并</button></form>';
   const f=view.querySelector('form');
   f.onsubmit=async e=>{
    e.preventDefault();
    const {techLogin,techPassword,reason,...choices}=Object.fromEntries(new FormData(f));
    f.elements.techPassword.value='';
    try{
     const r=await api('mergeApply',{...data,stamp,ver,choices,techLogin,techPassword,reason});
     view.textContent='已合并 '+r.changes.length+' 项　档案版本 '+r.ver+'。请导出新档案包回传。';
    }catch(err){$('feedback').textContent=err.message}
   };
  }catch(e){$('feedback').textContent=e.message}
 };
}
function livePosition(d,h){
 const pending=h.history.findLast(v=>['propose','approve'].includes(v.kind));
 return '<h2>设备位置　'+E(h.state)+'</h2>'+fenceView(pending?.kind==='propose'?pending:h.center,h.latest)+positionTable(d,h,pending);
}
function eventTable(h){
 return '<h2>定位事件　'+E(h.state)+'</h2>'+table(['事件编号','首次越界','最近外点','确认','恢复'],h.events.map(e=>row([E(e.id),date(e.opened),date(e.last),e.ackAt?E(e.ackBy)+'　'+date(e.ackAt):'待确认',e.recovered?date(e.recovered):'未恢复'])));
}
