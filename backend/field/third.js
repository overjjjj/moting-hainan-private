'use strict';
function powerSetup(h){
 const select=(key,label,list)=>'<label class="field">'+label+'<select name="'+key+'">'+list.map(k=>'<option>'+k+'</option>').join('')+'</select></label>';
 const tick=(k,l)=>'<label><input type="checkbox" required name="'+k+'"> '+l+'</label>';
 const block=(key,body)=>'<fieldset data-part="'+key+'">'+body+'</fieldset>';
 return '<details id="powerSetup"><summary>功率采集与估算配置</summary>'+
 form('powerProfile',select('method','计量方法',['功率积分','估算','参考估算'])+select('side','计量侧',['进线','输出'])+
 input('range','单机计量范围')+input('vendor','厂家')+input('model','型号')+input('version','模板版本')+input('maxGap','最大间隔（秒）','number')+
 block('active',select('unit','功率单位',['W','kW'])+input('scale','原码倍率','number')+tick('active','已核实际有功功率'))+
 block('rms',tick('balanced','已核平衡三相及同侧线电压 V、线电流 A 有效值'))+
 block('pwm',tick('pwm','已核 PWM 输出测量适用性'))+
 block('ref',input('pf','校准总功率因数','number')+input('load','适用工况编号')+input('start','生效时间（北京）','datetime-local')+input('end','失效时间（北京）','datetime-local')+input('calibration','对表证据')+
 '<label class="field">修正系数（选填）<input type="number" step="any" name="correction"></label><label class="field">修正依据<input name="correctionRef"></label>')+
 input('ref','测量证据编号')+input('by','复核人')+tick('confirm','已核对设备绑定、采样间隔与计量方法'),'启用模板')+
 table(['生效时间','方法','计量侧及范围','版本','模板编号','绑定编号'],h.history.filter(p=>p.kind==='powerProfile').reverse().map(p=>row([bjStamp(p.at),p.method,E(p.side+' '+p.range),E(p.version),E(p.uid),E(p.binding)])))+'</details>';
}
function setupFields(){
 const f=document.querySelector('#powerSetup form');
 f.onchange=()=>{
  const method=f.elements.method.value;
  const enabled={active:method==='功率积分',rms:method!=='功率积分',pwm:f.elements.side.value==='输出',ref:method==='参考估算'};
  for(const part of f.querySelectorAll('fieldset'))part.disabled=part.hidden=!enabled[part.dataset.part];
 };
 f.onchange();
}
function energyPanel(h){
 const hour=bjStamp;
 return '<div class="panel-body" id="energyView"></div>'+powerSetup(h)+'<details id="meterForm"><summary>电表绑定与核表</summary>'+
 form('meter',input('meter','表号')+'<label class="field">计量侧<select name="side" required><option value="">请选择</option><option>进线</option><option>输出</option><option>共表</option></select></label>'+input('range','计量范围及其他负载')+'<label><input required type="checkbox" name="forward">已核对正向累计有功电能</label>'+input('time','整点时间（北京）','datetime-local')+input('raw','累计原码（整数）','number')+
 '<label class="field">单位<select name="unit"><option>Wh</option><option>kWh</option></select></label>'+input('scale','倍率','number')+input('ref','证据编号')+input('by','记录人')+
 '<label><input type="checkbox" name="reset"> 本段有复位</label><label><input type="checkbox" name="confirm" required> 已核对表号、时间、单位和倍率</label>','保存整点读数')+
 table(['时刻','表号','计量侧及范围','原码','倍率','单位','来源','证据'],h.history.filter(e=>e.kind==='meter').map(e=>row([hour(e.time),E(e.meter),E(e.side?e.side+' '+e.range:'待核表'),e.raw,e.scale,e.unit,E(e.source),E(e.ref)])))+'</details>';
}
function notifyPanel(h){
 return eventTable(h)+'<h2>告警通知</h2>'+table(['发生时间','事件','内容'],h.notices.map(n=>row([date(n.at),E(n.event),E(n.text)])));
}
function downloadData(name,value){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([value],{type:'application/octet-stream'}));
 a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
async function transferPanel(root,id){
 const replicas=await api('replicas'),state=id?await api('syncState',{id}):null;
 root.innerHTML='<h2>加密备份与离线同步</h2><p>恢复至新库后须重新授权。同步副本仅供查看。</p>'+
 '<label class="field">文件口令（至少 12 位）<input type="password" id="passphrase" autocomplete="new-password"></label>'+
 '<div class="row"><button class="btn primary" data-transfer="backup">整库加密备份</button><button class="btn" data-transfer="restore">恢复至新库</button>'+
 (id?'<button class="btn" data-transfer="sendPack">导出本台同步包</button><button class="btn" data-transfer="ack">导入回执</button>':'')+
 '<button class="btn" data-transfer="receive">接收同步包并下载回执</button><input hidden type="file" id="packet"></div>'+
 (id?'<p>当前设备　'+E(id)+'　'+(state.current?'副本已回执':'本机未同步')+'　最近回执 '+date(state.at)+'</p>':'')+
 table(['只读副本','接收时间','操作'],replicas.map(r=>row([E(r.job),date(r.received),'<button class="btn" data-transfer="replica" data-id="'+E(r.job)+'">解密导出</button>'])))+
 (id?'<h2>验收证据 A01–A16</h2><p>导出前请封存采集记录。签字表、截图和原始报文另行归档。</p>'+button('export','内部原件 JSON（含照片和位置）')+button('brief','脱敏摘要 JSON'):'');
 mergePanel(root,id);
 root.onclick=async e=>{
  const op=e.target.dataset.transfer;if(!op)return;
  try{
   const password=root.querySelector('#passphrase').value;
   if(op!=='ack'&&password.length<12)throw Error('口令至少 12 位');
   if(['receive','ack','restore'].includes(op)){
    const picker=root.querySelector('#packet');
    picker.value='';
    picker.onchange=async()=>{
     try{
      const f=picker.files[0];if(!f)return;
      if(f.size>63*1024*1024)throw Error('同步文件过大');
      const text=await f.text();
      if(op==='restore'){
       const r=await api(op,{blob:text,password});
       root.querySelector('#passphrase').value='';
       $('feedback').textContent='已校验并恢复至 '+r.dest+'　'+r.jobs+' 台 / '+r.photos+' 张照片　未切换当前库';
       return;
      }
      if(op==='receive'){
       const receipt=await api(op,{blob:text,password});
       downloadData(receipt.uid+'.receipt',JSON.stringify(receipt));
      }else{
       const ack=JSON.parse(text);
       if(ack.id!==id)throw Error('回执设备不匹配');
       await api(op,ack);
      }
      await transferPanel(root,id);
      $('feedback').textContent=op==='receive'?'已接收副本并生成回执':'已校验回执';
     }catch(err){$('feedback').textContent=err.message}
    };
    picker.click();return;
   }
   const job=e.target.dataset.id||id;
   const result=await api(op,{id:job,password});
   if(op==='backup'&&result.blob.length>63*1024*1024)$('feedback').textContent='备份超过 63 MiB，须用离线命令行恢复至新库';
   downloadData((op==='backup'?'海南整库':job)+'-'+Date.now()+({backup:'.hnb',sendPack:'.hns',replica:'.json'})[op],result.blob||JSON.stringify(result));
   root.querySelector('#passphrase').value='';
  }catch(err){$('feedback').textContent=err.message}
 };
}
function fenceView(c,p){
 if(!c)return '';
 const local=v=>[(v.lon-c.lon)*111195*Math.cos(c.lat*Math.PI/180),(c.lat-v.lat)*111195];
 const points=c.vertices?.map(local)||[];
 const visible=p?.valid&&p.method==='GNSS'&&p.crs===c.crs&&p.accuracy<=c.limit&&Date.now()-p.time<=60000;
 const at=visible?local(p):null;
 const extent=Math.max(c.radius||0,...points.flat().map(Math.abs),...(at||[]).map(Math.abs));
 const scale=90/extent;
 const project=([x,y])=>[210+x*scale,116+y*scale];
 const shape=points.length?'<polygon points="'+points.map(a=>project(a).join(',')).join(' ')+'"/>':'<circle cx="210" cy="116" r="'+c.radius*scale+'"/>';
 return '<figure><figcaption>'+(c.kind==='propose'?'待审批边界':'已审批边界')+'　'+E(c.crs)+'　黑点为参考点'+(visible?'，橙点为最近定位':'，无有效设备定位')+'</figcaption>'+
 '<svg width="100%" height="240" viewBox="0 0 420 240" aria-label="场区相对位置图"><rect width="420" height="240" fill="#f4f7fa"/><g fill="#e8f1ff" stroke="#1255bc" stroke-width="2">'+shape+'</g><circle cx="210" cy="116" r="4"/>'+
 (at?'<circle cx="'+project(at)[0]+'" cy="'+project(at)[1]+'" r="5" fill="#bf4e15"/>':'')+
 '<text x="20" y="30">↑ 北</text><path d="M18 210v6h60v-6" stroke="#101318" fill="none"/><text x="18" y="204">'+(60/scale).toFixed(1)+' m</text></svg></figure>';
}
function positionTable(d,h,pending){
 const points=[['手机安装点',d.work?.installation],['审批中心',h.center],['设备最近记录',h.latest]];
 if(pending?.kind==='propose')points.push(['待审批参考点',pending]);
 return table(['位置','坐标系','纬度 / 经度','精度','记录时刻'],points.map(([name,p])=>
  row([name+(p?.method?'　'+E(p.method):''),E(p?.crs||'—'),p?p.lat+' / '+p.lon:'未知',p?.accuracy?p.accuracy+' m':'未知',date(p?.time||p?.at)])))+
  '<p>模块 '+E(d.b?.gateway)+'　变频器 '+E(d.b?.drive)+'　档案版本 '+d.ver+'　GPSINFO 仅显示接收时刻</p>';
}
async function exportEnergy(params,r,current){
 const book=new ExcelJS.Workbook();
 const units=['实测','功率积分','估算','参考估算'];
 function sheet(name,title,columns,header){
  const s=book.addWorksheet(name,{views:[{state:'frozen',ySplit:header,showGridLines:false}]});
  [2,...columns].forEach((width,i)=>s.getColumn(i+1).width=width);
  const line=(values,heading=false)=>{
   const row=s.addRow([null,...values]);row.height=22;
   row.eachCell((c,j)=>{
    c.font={name:'Helvetica Neue',size:row.number===2?14:10,bold:heading||row.number===2,color:{argb:heading?'FFFFFFFF':'FF142B41'}};
    c.alignment={vertical:'middle',horizontal:typeof c.value==='number'?'right':'left'};
    if(heading||row.number%2===0)c.fill={type:'pattern',pattern:'solid',fgColor:{argb:heading?'FF184664':'FFEDF4F8'}};
    if(typeof c.value==='number')c.numFmt=name==='汇总'&&[5,6].includes(j)?'0':'#,##0.000';
   });
  };
  s.addRow([]);line([title]);s.mergeCells('B2:E2');line([name]);return line;
 }
 const sum=sheet('汇总','单台设备用电统计',[27,24,23,14,23,16,16,17,18,24,15,15,15,18,16],7);
 sum(['设备编号',String(params.id),'计量侧',r.side,'方法',r.method]);
 sum(['时区','Asia/Shanghai','截止整点',null,bjStamp(r.cutoff)]);
 sum(['筛选起止（含首不含尾）',bjStamp(r.selected.begin),bjStamp(r.selected.end),'单位','度']);
 sum(['周期','开始','结束','有效小时','应计小时','已计度数','完整合计','平均每小时','有效小时平均','来源',...units.map(k=>k+'度数'),'覆盖状态'],true);
 for(const [label,key] of [['选定周期','selected'],['今日','today'],['昨日','yesterday'],['近 24 小时','last24'],['本周','week'],['上周','lastWeek'],['本月','month'],['本年','year'],['累计','cumulative']]){
  const v=r[key];sum([label,bjStamp(v.begin),bjStamp(v.end),v.valid,v.expected,v.kwh,v.total,v.average,v.effective,v.label,...units.map(k=>v.sources[k].kwh),v.status]);
 }
 const detail=sheet('明细','每小时用电量（北京时间）',[23,23,17,18,26,24,32,18,42],4);
 detail(['开始','结束','用电量（度）','方法','质量说明','表号','计量范围','修订','模板编号'],true);
 for(const a of r.hours||r.rows){
  const basis=a.basis.find(c=>c.method===a.method);
  detail([bjStamp(a.begin),bjStamp(a.end),a.kwh,a.method||null,a.reason||'完整',a.meter??null,a.range??null,a.revision?'已修订':null,basis?.profile??null]);
 }
 const bytes=await book.xlsx.writeBuffer();
 if(current())downloadData(params.id+'-用电统计.xlsx',bytes);
}
