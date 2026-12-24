'use strict';
const bjStamp=t=>new Date(t+28800000).toISOString().slice(0,16).replace('T',' ');
function energyView(root,id,fetchReport,save){
 const admin=!!save;
 root.innerHTML='<h2>用电统计</h2><div class="row"><label class="field">计量侧<select name="energySide"><option>进线</option><option>输出</option>'+(admin?'<option>共表</option>':'')+'</select></label>'+
 '<label class="field">计量方法<select name="energyMethod"><option>自动</option><option>实测</option><option>功率积分</option><option>估算</option><option>参考估算</option></select></label>'+
 '<label class="field">统计周期<select name="period">'+[['day','日 / 小时'],['rolling','近 24 小时'],['yesterday','昨日'],['week','自然周'],['previous','上周'],['seven','最近 7 天'],['month','月'],['year','年']].map(([v,l])=>'<option value="'+v+'">'+l+'</option>').join('')+'</select></label>'+
 '<label class="field">北京日期<input type="date"></label></div><div class="energyResult"></div>';
 const [side,method,period,date]=root.querySelectorAll('select,input'),result=root.lastElementChild;
 let seq=0;
 const fmt=n=>n==null?'—':n.toFixed(3);
 const span=s=>bjStamp(s.begin)+' 至 '+bjStamp(s.end);
 const amount=s=>s.kwh==null?s.status:(s.complete?'':'已计 ')+fmt(s.kwh)+' 度';
 const cov=s=>s.valid+'/'+s.expected+' 小时';
 async function refresh(){
  const ticket=++seq;
  date.disabled=['rolling','yesterday','previous'].includes(period.value);
  date.parentElement.hidden=date.disabled;
  const params={id,side:side.value,method:method.value,period:period.value,date:date.disabled?'':date.value};
  result.textContent='读取中';
  try{
   const r=await fetchReport(params);
   if(ticket!==seq||!root.isConnected)return;
   if(!date.value)date.value=bjStamp(r.cutoff).slice(0,10);
   const s=r.selected,peak=Math.max(1,...r.rows.map(a=>a.wh||0));
   const headline=amount(s)+'　'+cov(s)+'　'+s.label;
   const parts=Object.entries(s.sources).filter(([,v])=>v.hours).map(([k,v])=>'<span>'+k+' '+fmt(v.kwh)+' 度</span>').join('');
   result.innerHTML='<p>截至 '+bjStamp(r.cutoff)+' 北京时间</p>'+
    '<b data-energy-total>'+headline+'</b>'+(parts?'<p class="energySources">'+parts+'</p>':'')+'<p>'+span(s)+'</p>'+
    (s.valid?'<p>'+(s.complete?'平均每小时（含停机） ':'有效时段平均 ')+fmt(s.effective)+' 度/小时</p>':'')+
    '<div class="energyGrid">'+[['今日','today'],['近 24 小时','last24'],['昨日','yesterday'],['本周','week'],['上周','lastWeek'],['本月','month'],['本年','year'],['累计','cumulative']].map(([title,k])=>{
     const v=r[k];return '<div><span>'+title+'</span><strong>'+amount(v)+'</strong><small>'+cov(v)+(v.label?'<br>'+v.label:'')+(k==='last24'&&v.complete?'<br>平均 '+fmt(v.average)+' 度/小时':'')+(k==='cumulative'&&v.expected?'　自 '+bjStamp(v.begin).slice(0,10):'')+'</small></div>';
    }).join('')+'</div>'+
    (admin?'<button type="button" class="btn" id="saveEnergy">导出 JSON</button> <button type="button" class="btn primary" id="saveExcel">导出 Excel</button>':'')+
    r.rows.map(a=>{
     const label=bjStamp(a.begin).slice(0,params.period==='year'?7:['day','yesterday','rolling'].includes(params.period)?16:10);
     const value=a.reason|| (a.status?amount(a)+'　'+cov(a):fmt(a.kwh)+' 度')+' '+(a.method||a.label||'');
     const line='<div class="energyLine"><span>'+label+'</span>'+(a.wh==null?'<span></span>':'<progress max="'+peak+'" value="'+a.wh+'"></progress>')+'<span>'+value+'</span></div>';
     const basis=(a.basis||[]).map(c=>'<p>'+c.method+'　'+(c.reason||fmt(c.kwh)+' 度')+(c.revision?'　已修订':'')+(c.profile?'　模板 '+E(c.profile)+'　'+c.ids.length+' 个样本':'')+'</p>').join('');
     return !a.basis?line:'<details><summary>'+line+'</summary>'+basis+(a.readings||[]).map((p,i)=>'<p>'+bjStamp(i?a.end:a.begin)+'　'+(p?E([p.meter,p.range,p.raw+' × '+p.scale+' '+p.unit,p.source,p.ref].join('　')):'缺整点读数')+'</p>').join('')+'</details>';
    }).join('');
   if(admin){
    result.querySelector('#saveEnergy').onclick=()=>save(params,r);
    result.querySelector('#saveExcel').onclick=async e=>{
     const b=e.currentTarget;b.disabled=true;
     try{await exportEnergy(params,r,()=>b.isConnected&&ticket===seq)}catch(err){b.textContent='导出失败，请重试';console.error(err)}finally{b.disabled=false}
    };
   }
  }catch(err){if(ticket===seq)result.textContent=err.message}
 }
 root.onchange=refresh;refresh();
}
