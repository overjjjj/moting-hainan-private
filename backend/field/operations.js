'use strict';
const stages={G:'地面基线',U:'地下未封闭',F:'最终封闭',E:'外置天线'};
function runTable(runs){
 return table(['工况 / 开始','状态','CSQ 最低 / 中位','99 / 超时','有效周期 / 应收','漏报 / 超额 / 重复','未核包','最大空窗','恢复'],runs.map(r=>{
  const s=r.summary;
  return row([(r.commission?'现场调试':r.heartbeatOnly?'仅测心跳':stages[r.stage])+'<small>'+date(r.begin)+'</small>',r.closed?(r.closed<r.end?'提前结束':'待复验'):r.interrupted?'中断':Date.now()<r.end?'采集中':'待恢复测试',
   (s?.min??'—')+' / '+(s?.median??'—'),(s?.unknown??0)+' / '+(s?.timeout??0),
   s?s.received+' / '+s.expected+'<small>'+(s.rate*100).toFixed(1)+'%</small>':'—',s?[s.missed,s.extra,s.duplicates].join(' / '):'—',r.unverified,
   s?s.gapSeconds+' s':'—',s?.reconnectSeconds!=null?s.reconnectSeconds+' s':'未测']);
 }));
}
function capturePanel(d,runs){
 const active=runs.find(r=>!r.closed);
 return '<div class="panel-head"><h2>A16 地下 4G 测试</h2><span>仅接收上行数据</span></div><div id="runStats">'+stats(runs)+'</div>'+
 (active?form('endRun','<input type="hidden" name="uid" value="'+active.uid+'">'+input('by','结束人'),'结束本轮并封存'):
 form('beginRun','<label class="field">工况<select name="stage">'+Object.entries(stages).map(([k,v])=>'<option value="'+k+'">'+k+'　'+v+'</option>').join('')+'</select></label>'+
 '<label><input type="checkbox" name="heartbeatOnly"> 仅测网关心跳，不计入 A16</label>'+input('duration','观察时长（秒）','number')+input('period','约定上报周期（秒）','number')+input('by','记录人')+
 '<label class="field">安装条件与证据编号<textarea name="conditions" required placeholder="供电、电机工况、预签阈值和总体说明"></textarea></label>'+['operator:现场记录人','carrier:运营商','simId:SIM 标识','moduleDepth:模块深度','cover:覆土与封闭状态','antennaPosition:天线位置','closureState:最终封闭状态','photoRefs:测试照片编号','logRef:日志编号'].map(v=>{const [k,l]=v.split(':');return '<label class=\"field\">'+l+'<input name=\"'+k+'\"></label>'}).join(''),'开始接收'))+
 '<p>本轮来源：真实模块上报。GPSINFO 为基站估位，时间指接收时间。无设备序号或采样时刻的电压回包不计实收。恢复测试完成后再结束本轮。</p>';
}
function stats(runs){
 const r=runs[0];
 if(!r)return '<p>暂无采集记录</p>';
 return runTable(runs)+'<div class="panel-body"><b>最近一轮　'+r.uid+'</b><p>CSQ '+(r.lastSignal?.csq??'未知')+'　'+date(r.lastSignal?.at)+'　基站 '+E(r.lastCell?.cell||'未知')+'　'+date(r.lastCell?.at)+'</p><p>GPSINFO '+(r.fix?r.fix.lat+'，'+r.fix.lon+'　GCJ-02 参考　本轮坐标自 '+date(r.unchangedSince)+' 未变化':'未知')+'</p></div>';
}
function leasePanel(d,h,scope){
 return '<div class="panel-head"><h2>合同登记与续租　'+E(d.assignment?.tenant)+'</h2></div>'+
 table(['合同','所有人','租户','起始','截止','登记人'],h.history.filter(e=>e.kind==='lease').map(e=>row([E(e.ref),E(e.owner),E(e.tenant),date(e.start),date(e.end),E(e.by)])))+
 form('lease',scope+input('ref','合同编号')+input('owner','所有人')+input('start','租期开始','datetime-local')+input('end','租期截止','datetime-local')+input('by','登记人'),'保存所选设备合同')+'<p>立即按最新租期校验，超期授权及其分享将撤销。未来起租会撤销当前授权。合同不授予查看或控制权限。</p>';
}
function reminders(d,h){
 const l=h.history.findLast(e=>e.kind==='lease'),items=[];
 if(l)items.push([l.uid,'租约',l.end<=Date.now()?'已到期':l.start>Date.now()?'未开始':'有效',date(l.end)]);
 const fault=h.notices.filter(n=>n.event.startsWith('fault-')&&n.uid===n.event).sort((a,b)=>b.at-a.at)[0];
 if(d?.values?.fault&&fault)items.push([fault.event,'驱动器',d.fault,date(fault.at)]);
 items.push(['position-'+(h.latest?.uid||'none'),'定位',h.state,date(h.latest?.time)]);
 for(const e of h.events)items.push([e.id,'越界',e.recovered?'已恢复 '+date(e.recovered):e.migratedAt?'已迁移 '+date(e.migratedAt):'未恢复',date(e.opened)]);
 for(const r of h.runs){
  const last=r.record.reports.findLast(p=>p.valid);
  items.push([r.uid,'4G 回传',r.closed?'已封存':r.interrupted?'采集中断':!last?'未知':Date.now()-last.at>(h.history.findLast(e=>e.kind==='threshold')?.seconds||180)*1000?'超时':'近期收到',date(last?.at)]);
 }
 return '<div id="eventList">'+table(['事件','状态','相关时刻'],items.map(([,type,status,time])=>row([type,E(status),time])))+'</div>'+
 form('handle','<label class="field">处置对象<select required name="event"><option value="">选择事件</option>'+items.map(([id,k,s,time])=>'<option value="'+E(id)+'">'+k+'　'+E(s)+'　'+E(time)+'　'+E(id)+'</option>').join('')+'</select></label>'+techFields()+input('note','确认与处置记录'),'登记处置')+
 table(['对象','时间','人员','处置'],h.history.filter(e=>e.kind==='handle').map(e=>row([E(e.event),date(e.at),E(e.by),E(e.note)])));
}
function logs(h,ops){
 return table(['时间','操作','人员 / 身份','详情'],[...ops,...h.history].sort((a,b)=>b.at-a.at).map(e=>row([date(e.at),E(e.op||e.kind),E(e.by||e.person||'未记录'),'<details><summary>展开</summary>'+json(e)+'</details>'])));
}

