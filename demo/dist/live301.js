'use strict';
globalThis.Live301=(()=>{
 const clock=t=>new Date(t).toLocaleTimeString('zh-CN',{hour12:false});
 const state=v=>['未知','正转运行','反转运行','停机'][v]||'未知 '+v;
 const labels=['母线电压','输出电压','运行频率','输出电流','运行转速','运行状态','故障代码'];
 function trend(rows,index){
  if(!rows.length)return '<p>等待完整读数</p>';
  const last=rows.at(-1)[0],first=Math.min(rows[0][0],last-10000),values=rows.map(r=>index===1?r[1]/10:r[index]);
  const pad=index===1?.3:1,low=Math.min(...values)-pad,high=Math.max(...values)+pad;
  let grid='',path='',dots='';
  for(let i=0;i<4;i++){const y=20+49*i;
   grid+='<path d="M75 '+y+' H970" stroke="#1b4568"/><text x="0" y="'+(y+5)+'">'+(high-i*(high-low)/3).toFixed(1)+'</text>';
  }
  rows.forEach(([t],i)=>{
   const x=75+895*(t-first)/(last-first),y=20+147*(high-values[i])/(high-low);
   path+=(i&&t-rows[i-1][0]<15000?'L':'M')+x+' '+y;
   dots+='<circle cx="'+x+'" cy="'+y+'" r="4" fill="#24ead6"><title>'+clock(t)+' · '+values[i]+(index===1?' V':' 原值')+'</title></circle>';
  });
  return '<svg viewBox="0 0 990 209" role="img" aria-label="'+labels[index-1]+'趋势" >'+grid+'<path d="'+path+'" stroke="#24ead6" stroke-width="2.5" fill="none"/>'+dots+'<text x="75" y="201">'+clock(first)+'</text><text x="970" text-anchor="end" y="201">'+clock(last)+'</text></svg>';
 }
 const island=globalThis.HainanMapData.regions.map(r=>'<path d="'+r.path+'"/>').join('')+
   globalThis.HainanMapData.regions.filter(r=>[460100,460200,460400,469002,469007,469005].includes(r.code)).map(r=>'<text x="'+r.center[0]+'" y="'+r.center[1]+'">'+r.name.slice(0,2)+'</text>').join('');
 function radioPanel(r){
  const fix=r?.fixAt&&Number.isFinite(r?.lat)&&Number.isFinite(r?.lon);
  const sy=450/(20.16353-18.143554),x=450+(r?.lon-(108.591082+111.071327)/2)*sy*.945,y=33+(20.16353-r?.lat)*sy;
  const inside=fix&&x>=150&&x<=750&&y>=10&&y<=510;
  const point=inside?'<circle cx="'+x+'" cy="'+y+'" r="13" stroke="white" stroke-width="4" fill="#fc754c"/>':'';
  const when=t=>t?'收到 '+new Date(t).toLocaleString('zh-CN',{hour12:false}):'未收到上报';
  const cell=r?.area&&r.cell?r.area+' / '+r.cell:'未获取';
  const title=inside?'最近上报位置':fix?'坐标在主图外':r?.area?'仅基站编号，坐标待解析':'等待有效坐标';
  return '<div class="l301geo"><div><h2>海南岛定位 <small>GCJ-02 · '+title+'</small></h2><svg viewBox="140 0 620 520" aria-label="海南岛位置示意">'+island+point+'</svg></div>'+
   '<div><small>4G 信号 · CSQ</small><b>'+(!r?.signalAt||r?.signal==null?'未获取':r.signal+' / 31')+'</b><small>'+when(r?.signalAt)+'</small>'+
   '<small>区域码 / 小区编号</small><b>'+cell+'</b><small>'+when(r?.cellAt)+'</small>'+
   '<small>纬度 / 经度</small><b>'+(fix?r.lat.toFixed(6)+', '+r.lon.toFixed(6):'未获取')+'</b><small>'+when(r?.fixAt)+'</small></div></div>';
 }
 // Three complete rounds from the 2026-12-14 V2.9 log, in local order.
 const archive=['33.266','40.834','48.541'].map((seconds,i)=>[
   Date.parse('2026-12-14T19:38:'+seconds+'+08:00'),i?5099:5096,0,0,0,0,3,99]);
 const fullTime=t=>new Date(t).toLocaleString('zh-CN',{hour12:false});
 function describe(snap){
  const r=snap?.rows.at(-1),age=r?Date.now()-r[0]:-1;
  const fresh=!!snap?.active&&age>=0&&age<15000;
  const status=!r?'等待完整回读':!snap.active?'采集已结束':age<0?'时间待核对':fresh?'回读更新中':'回读已过期';
  return {r,status,fresh};
 }
 function summary(slot){
  slot.className='l301entry';
  slot.innerHTML='<button data-mon-nav="live301"><b>ISF100B　现场监测 ↗</b><span>读取本机记录…</span></button>';
  const button=slot.firstChild;
  async function update(){
   if(!button.isConnected)return;
   const {r,status,fresh}=describe(await globalThis.readMotor301().catch(()=>null));
   button.classList.toggle('fresh',fresh);
   button.lastChild.textContent=status+(fresh?' · '+state(r[6])+' · '+(r[1]/10).toFixed(1)+' V':r?' · 上次 '+clock(r[0]):' · 可看实测回放');
   if(button.isConnected)setTimeout(update,1500);
  }
  update();
 }
 function render(el){
  el.innerHTML=`<main class="monitor-app live301" data-monitor-page="live301">
   <header><div><small>海南电机监控中心　/　C 厂远程监测</small><h1>ISF100B <span>站号 01　·　只读</span></h1></div>
   <div class="l301tools"><button id="actual" aria-pressed="true">本机联动</button><button id="record" aria-pressed="false">实测回放</button>
   <button data-mon-fullscreen>全屏</button><button data-mon-nav="overview">返回演示总览</button></div></header>
   <div id="m301"></div>
   <div class="l301split"><div id="radio"></div><div class="l301chart"><h2>运行趋势 <select aria-label="趋势指标">`+
   labels.slice(0,5).map((n,i)=>'<option value="'+(i+1)+'">'+n+(i?' · 原值':' · V')+'</option>').join('')+
   `</select></h2><div id="trend"></div></div></div>
   <div class="l301tools"><h2 id="history"></h2><button id="export">导出回读 CSV</button></div>
   <div class="l301table"><table><thead><tr><th>本机接收时间</th>`+labels.map((n,i)=>'<th>'+n+(i>0&&i<5?' · 原值':'')+'</th>').join('')+
   `</tr></thead><tbody></tbody></table></div>
   <p>只读本机完整回读，最多 60 轮。单独电压上报不更新其他读数。公共 MQTT 来源未经认证，数据仅供核对，不计入演示统计。底图来源 阿里云 DataV。</p></main>`;
  const find=s=>el.querySelector(s), box=find('#m301'),select=find('select');
  let replay=false,snap=null,radio=null,rows=[],last='';
  function graph(){
   const i=Number(select.value);
   find('#trend').innerHTML=trend(rows,i);
  }
  function paint(){
   if(!box.isConnected)return;
   const {status,fresh}=describe(snap);
   rows=replay?archive:snap?.rows||[];
   const key=JSON.stringify([replay,rows,status,replay?null:radio]);
   if(last===key)return;
   last=key;
   const r=rows.at(-1),fault=r?.[7],current=fresh&&!replay;
   const cells=r?[(r[1]/10).toFixed(1)+' V',...r.slice(2,6),state(r[6]),fault||'无故障']:labels.map(()=>'—');
   const label=replay?'历史回放 · 2026/12/14':status+(r&&!fresh?' · 仅供回看':'');
   box.innerHTML='<div class="l301bar '+(current?'ok':'')+'"><b>●　'+label+'</b><span>'+
    (r?'最后完整回读　'+fullTime(r[0]):'打开调试助手 → C厂远程监测 → 七项实时 + 电压上报 → 连接查询通道 → 开始连续读取')+'</span></div>'+
    '<section>'+labels.map((n,i)=>'<article><small>'+n+(i>0&&i<5?' · 原值':'')+'</small><strong class="'+(i===6&&fault?'alert':'')+'">'+cells[i]+'</strong></article>').join('')+'</section>'+
    (fault?'<p class="alert">本次记录故障码 '+fault+'（0x'+fault.toString(16).padStart(4,'0').toUpperCase()+'）　'+(fault===99?'含义待厂家确认，请核对面板。':'请核对故障说明。')+'</p>':'');
   find('#radio').innerHTML=radioPanel(replay?null:radio);
   graph();
   find('#history').textContent=(replay?'历史实测记录':'最近完整回读')+' · '+rows.length+' 轮';
   find('#export').disabled=!r;
   find('tbody').innerHTML=rows.slice().reverse().map(v=>'<tr>'+[fullTime(v[0]),(v[1]/10).toFixed(1)+' V',...v.slice(2,6),state(v[6]),v[7]].map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('');
  }
  select.onchange=graph;
  function mode(value){
   replay=value;
   find('#actual').setAttribute('aria-pressed',String(!value));
   find('#record').setAttribute('aria-pressed',String(value));
   paint();
  }
  find('#actual').onclick=()=>mode(false);
  find('#record').onclick=()=>mode(true);
  find('#export').onclick=()=>{
   if(!rows.length)return;
   const source=replay?'实测回放':'本机联动';
   const csv=['来源,本机接收时间(含时区),母线电压(V),输出电压原值,频率原值,电流原值,转速原值,状态码,运行状态,故障码',
    ...rows.map(v=>[source,new Date(v[0]).toISOString(),(v[1]/10).toFixed(1),...v.slice(2,7),state(v[6]),v[7]].join(','))].join('\r\n');
   const a=document.createElement('a');
   a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));
   a.download='ISF100B-'+source+'-'+Date.now()+'.csv';a.click();
   setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  };
  async function refresh(){
   if(!box.isConnected)return;
   [snap,radio]=await Promise.all([globalThis.readMotor301().catch(()=>null),globalThis.readRadio301().catch(()=>null)]);
   if(!box.isConnected)return;
   paint();
   setTimeout(refresh,1000);
  }
  paint();refresh();
 }
 return {render,summary};
})();
