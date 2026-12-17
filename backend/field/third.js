'use strict';
function energyPanel(h){
 const k=h.hours.filter(r=>r.kwh!==null);
 const hour=t=>new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
 const span=h.hours.length?(h.hours.at(-1).end-h.hours[0].begin)/3600000:0;
 return '<div class="panel-head"><h2>小时用电量（北京时间）</h2><b>'+(span?'有效 '+k.length+' / '+span+' 小时':'暂无完整时段')+'</b></div>'+
 table(['开始','截止','表号','用电 kWh','质量','证据'],h.hours.map(r=>row([hour(r.begin),hour(r.end),E(r.meter),r.kwh??'未知',r.reason||'整点差值',E(r.refs.join(' → '))])))+
 '<details><summary>登记已核累计电量</summary>'+
 form('meter',input('meter','表号')+input('time','整点时间（北京）','datetime-local')+input('raw','累计原码（整数）','number')+
 '<label class="field">单位<select name="unit"><option>Wh</option><option>kWh</option></select></label>'+input('scale','倍率','number')+input('ref','证据编号')+input('by','记录人')+
 '<label><input type="checkbox" name="reset"> 本段有复位</label><label><input type="checkbox" name="confirm" required> 已核对表号、时间、单位和倍率</label>','保存整点读数')+
 table(['时刻','表号','原码','倍率','单位','来源','证据'],h.history.filter(e=>e.kind==='meter').map(e=>row([hour(e.time),E(e.meter),e.raw,e.scale,e.unit,E(e.source),E(e.ref)])))+'</details>';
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
