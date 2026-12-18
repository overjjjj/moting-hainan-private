(function(){
'use strict';
const A=DriveA, key='moting.driveA.profile.v1';
const C=A.catalog;
const extra=new Map([[0xf016,'F0-22 分辨率（候选）'],[0xf617,'F6-23 定义待核'],[0x1f02,'FP-02 显示组（候选）'],[0x1f04,'FP-04 显示方式（候选）'],[0x101f,'主频率 X 原值']]);
const pointLabel=a=>C.byAddress.has(a)?C.byAddress.get(a).code+' '+C.byAddress.get(a).name:A.params.get(a)||A.metrics.get(a)||extra.get(a)||'原值';
const fmt=t=>new Date(t).toLocaleTimeString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'});
const addr=n=>n.toString(16).toUpperCase().padStart(4,'0')+'H';
const esc=v=>App.e(v);
function load(){
  try{return A.config(JSON.parse(localStorage.getItem(key)||'{}'));}catch{return A.config();}
}
const options=(list,value)=>list.map(([k,label])=>`<option value="${k}" ${k===value?'selected':''}>${label}</option>`).join('');
const choices=list=>list.map(x=>[x,x]);
function settings(c){
  const select=(name,label,opts)=>`<label>${label}<select name="${name}">${options(opts,c[name])}</select></label>`;
  return `<form id="da-config"><div class="da-fields">
    <label>站号<input required name="station" type="number" min="1" max="247" value="${c.station}"></label>
    ${select('baudRate','波特率',choices([4800,9600,19200,38400,57600,115200]))}
    ${select('parity','校验位',[['none','无'],['even','偶校验'],['odd','奇校验']])}
    ${select('stopBits','停止位',choices([1,2]))}
    <label>有效期（秒）<input required name="stale" type="number" min="5" max="300" value="${c.stale}"></label>
    <label>数据位<input value="8" disabled></label>
    ${Object.entries(A.units).map(([a,[name,unit]])=>select(name,A.metrics.get(+a)+' · '+unit,[[0,'仅原值'],...[1,0.1,0.01,0.001].map(n=>[n,'× '+n])])).join('')}
  </div><p>倍率仅用于本机显示，母线电压 × 0.1 为暂估值。保存后重新连接生效。</p>
  <button class="da-primary">保存本机配置</button></form>`;
}
function markup(){
  return `<section class="da" aria-label="A 厂变频器">
  <div class="da-top"><div><h2>A 厂变频器 <small>单台接入</small></h2><span id="da-source"></span></div>
  <div class="da-tools"><select aria-label="数据来源" id="da-mode">
    <option value="replay">现场回放</option><option value="sim">模拟收发</option>
    <option value="listen">串口监听 · 网关在线</option><option value="direct">独占直连 · 仅读取</option>
  </select><button id="da-go" class="da-primary">重载样本</button><button id="da-file">导入记录</button>
  <input hidden type="file" id="da-upload" accept=".txt,.csv"><button id="da-stop" disabled>断开</button></div></div>
  <div id="da-info" role="status"></div>
  ${DriveABatch.markup()}
  <div id="da-scale" hidden></div>
  <div id="da-readings"></div>
  <div class="da-layout"><div class="da-panel">
    <div class="da-line"><h3>收发记录</h3><span id="da-count"></span><button id="da-filter" aria-pressed="false">仅看有效</button><button id="da-export">导出 CSV</button></div>
    <div class="da-scroll"><table><thead><tr><th>时间</th><th>地址</th><th>请求 / 回复</th><th>结果</th></tr></thead><tbody id="da-trace"></tbody></table></div>
    <p>仅采纳站号、功能码、长度与 CRC 均正确的配对。监听模式下请求来自总线，电脑不发送。保留最近 500 组。</p>
  </div><div class="da-panel">
    <div class="da-tabs"><button id="da-tab-param" aria-pressed="true">设备参数</button><button id="da-tab-motor" aria-pressed="false">电机核对</button><button id="da-tab-book" aria-pressed="false">手册查表</button><button id="da-tab-local" aria-pressed="false">采集配置</button></div>
    <div id="da-motor" hidden>
      <div class="da-line"><h3>第一电机</h3><span id="da-progress"></span></div>
      <div id="da-six"></div>
      <p id="da-motor-info"></p>
      <div class="da-tools"><button class="da-primary" id="da-block">整组读取</button><button id="da-report">导出核对表</button></div>
      <p>第 9 页 · 电流按变频器 ≤55 kW 档换算。F1-04 上限取决于 F0-10。各项按最后有效回包显示，未采集项留空。</p>
    </div>
    <div id="da-book" hidden>
      <div class="da-tools"><input id="da-query" type="search" aria-label="搜索功能码" placeholder="名称、功能码或地址"><button id="da-csv">下载参数表</button></div>
      <p>第 8、9、14 页 · 7.5 kW 档。手册显示精度不能确定实机倍率。常规和 RAM 地址不代表可写权限。A9 组仅供核对。</p>
      <div id="da-list"></div>
    </div>
    <div id="da-local" hidden>${settings(load())}</div>
    <div id="da-param"><div id="da-values"></div>
      <form id="da-draft"><div class="da-fields"><label>参数选择<select id="da-address">${options([...A.simulatedLimits.keys()].map(a=>[a,pointLabel(a)]),0xf008)}</select></label>
      <label>目标原值<input id="da-value" type="number" required min="0" max="65535" placeholder="0 – 65535"></label></div>
      <div id="da-hint"></div>
      <div class="da-tools"><button>保存目标值</button><button type="button" id="da-clear">清除目标</button></div></form>
      <form id="da-write"><button class="da-primary">模拟写入并回读</button></form>
      <p id="da-note"></p><output id="da-result" role="status"></output>
    </div>
  </div></div></section>`;
}
function mount(root){
  const $=name=>root.querySelector('#da-'+name);
  let profile=load(), mode='replay', session=null, device=null, active=false, dead=false, epoch=0;
  let points=new Map(),rows=[],total=0,passed=0,last=0,recording=DriveASample,history='历史回放';
  const say=message=>{$('info').textContent=message;};
  let collecting=false;
  const batch=DriveABatch.mount(root,(b,offline=false)=>{
    collecting=b;
    if(b&&offline)epoch++;
    if(b&&!offline){
      epoch++;mode='replay';$('mode').value=mode;
      recording=DriveASample;history='本轮采集';reset();say('本次只读 COM7，站号 1。结果见下方交货验收。');
    }
    controls();
  },text=>replay(text),()=>profile.station===1&&profile.baudRate===9600&&profile.parity==='none'&&profile.stopBits===2);
  const simulated=()=>mode==='sim'||(mode==='replay'&&history==='R3 模拟回放');
  function resolution(){
    if(simulated())return 'sim';
    const p=points.get(0xf016);
    if(!p||mode!=='replay'&&(!active||Date.now()-p.at>profile.stale*1000))return;
    return p.value;
  }
  function motorRows(){
    return A.motorFields(points,Date.now(),['listen','direct'].includes(mode)?profile.stale*1000:Infinity,simulated());
  }
  function renderMotor(){
    const fields=motorRows(), good=fields.filter(f=>f.raw!==null&&!f.invalid).length;
    const sameBlock=good===6&&points.get(0xf100)?.block&&fields.every(f=>points.get(f.address).block===points.get(0xf100).block);
    $('progress').textContent='有效 '+good+' / 6 项'+(sameBlock?' · 同帧':good===6?' · 分次读取':'');
    $('six').innerHTML=fields.map(f=>`<div><span>${f.code}　${f.name}</span>
      <b class="${f.invalid?'da-bad':f.raw!==null?'da-ok':''}">${f.display}</b>
      <small>${addr(f.address)}${f.raw!==null?' · 原值 '+f.raw:''}</small><small>${f.at?fmt(f.at):'—'}</small></div>`).join('');
    $('motor-info').textContent=({replay:history+' · 仅回放，不连接设备',sim:'模拟样例 · 不用于实机设置',listen:'网关监听 · 仅接收，不发送请求',direct:'独占直连 · 一次读取 F100H 起连续 6 字'})[mode];
    $('block').hidden=!['sim','direct'].includes(mode);
    $('block').disabled=!active||!(device||session?.reader);
    $('block').textContent=mode==='sim'?'模拟整组读取':'整组读取';
    $('report').disabled=!fields.some(f=>f.raw!==null);
  }
  $('block').onclick=()=>{
    if(mode==='sim'&&device){exchange(A.motorRequest(profile.station));draw();}
    else if(mode==='direct'&&session?.queueMotorRead())say('已排入一次 F1-00～05 读取，等待校验。');
  };
  $('report').onclick=()=>{
    const source=mode==='replay'?history:({sim:'模拟设备',listen:'实机监听',direct:'独占直连'})[mode];
    const rows=motorRows().map(f=>[source,profile.station,f.code,f.name,addr(f.address),f.raw??'',f.display,
      f.at?fmt(f.at):'—',f.at&&!points.get(f.address).noDate?f.at:'']);
    const csv=['来源,站号,功能码,名称,寄存器,原值,换算或状态,北京时间,时间戳',...rows.map(r=>r.join(','))].join('\r\n');
    const a=document.createElement('a');
    a.download='F1-'+mode+'-'+Date.now()+'.csv';
    a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  function lookup(){
    const query=$('query').value.trim().toUpperCase();
    const matches=C.rows.filter(r=>[r.code,r.name,C.hex(r.address),r.ram===null?'':C.hex(r.ram)].some(x=>x.toUpperCase().includes(query)));
    $('list').innerHTML=matches.map(r=>{
      const [,registers,range,initial,note]=C.detail(r).split(' ｜ ');
      return `<article><b>${esc(r.code+' '+r.name)}</b> <small>第 ${r.page} 页</small><p>${esc(registers)}<br>${esc(range)}<br>${esc(initial)}${note?'<br>'+esc(note):''}</p></article>`;
    }).join('')||'<p>未找到参数</p>';
  }
  $('query').oninput=lookup;
  $('csv').onclick=()=>{
    const a=document.createElement('a');
    a.download='A厂参数表-R3.csv';
    a.href=URL.createObjectURL(new Blob([C.csv()],{type:'text/csv;charset=utf-8'}));
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  function hint(){
    const a=+$('address').value,r=C.byAddress.get(a),v=$('value').valueAsNumber;
    const lim=a===0xf008?(mode==='sim'?'模拟上限 240.00 Hz':'须核对实际 F0-10'):'';
    const details=[r.range+(r.unit?' '+r.unit:''),lim,'RAM '+C.hex(r.ram)];
    if(Number.isFinite(v)){
      try{A.validateTarget(a,v,mode==='sim');details.unshift('目标 '+C.describe(a,v,undefined,resolution()));}
      catch(err){details.unshift(err.message);}
    }
    $('hint').textContent=details.filter(Boolean).join(' · ');
  }
  $('value').oninput=hint;
  function targetKey(a){return key+'.target.'+profile.station+'.'+a;}
  function target(a){
    try{
      const saved=localStorage.getItem(targetKey(a));
      if(saved!==null&&Number.isInteger(+saved)&&+saved>=0&&+saved<=65535)return +saved;
    }catch{}
    return null;
  }
  function showTarget(){
    const a=+$('address').value,saved=target(a);
    const [min,max]=A.simulatedLimits.get(a);
    const limit=a===0xf008&&mode!=='sim'?50000:max;
    $('value').min=min;$('value').max=limit;$('value').placeholder=min+' – '+limit;
    $('value').value=saved??'';
    $('clear').disabled=saved===null;
    hint();
    $('result').textContent='';
  }
  function renderPoints(){
    const now=Date.now();
    const live=mode==='listen'||mode==='direct';
    function value(a){
      const p=points.get(a);
      if(!p) return ['—','未采集',''];
      if(live&&(!active||now-p.at>profile.stale*1000)) return ['—','已失效 · '+fmt(p.at),'da-bad'];
      const estimate=a===0x1002&&profile.bus===0.1?'≈ ':'';
      return [estimate+A.format(a,p.value,profile),fmt(p.at)+' · 原值 '+p.value,a===0x8000&&p.value?'da-bad':''];
    }
    $('readings').innerHTML=[...A.metrics].slice(0,6).map(([a,label])=>{
      const [v,s,cls]=value(a);
      return `<article><div>${label}<small>${addr(a)}</small></div><strong class="${cls}">${v}</strong><small>${s}</small></article>`;
    }).join('');
    const scale=resolution();
    $('scale').hidden=scale!==1&&scale!==2;
    $('scale').textContent=$('scale').hidden?'':'F0-22 = '+scale+'　按 '+(scale===1?'0.1':'0.01')+' Hz 推算参数频率。'+(scale===1?'若额定频率同档，93.33 Hz 无法精确表示。':'')+'运行频率 1001H 需独立核对。';
    const visible=new Set([...A.params.keys(),...Array.from(A.metrics.keys()).slice(6),...[...points.keys()].filter(a=>C.byAddress.has(a)||extra.has(a))]);
    $('values').innerHTML=[...visible].map(a=>{
      const [v,s]=value(a);
      const t=target(a);
      const label=pointLabel(a);
      const display=v==='—'?v:C.describe(a,points.get(a).value,value(0xf013)[0]==='—'?undefined:points.get(0xf013).value,scale);
      const diff=t===null?'':v==='—'?'待采集':points.get(a).value===t?'一致':'有差异';
      return `<div><span>${esc(label)}</span><small>${addr(a)}</small><b title="${s}">${esc(display)}</b>${t===null?'':'<small class="da-target">目标 '+t+' · '+diff+'</small>'}</div>`;
    }).join('');
    const origin={replay:'历史记录',listen:'实机监听',direct:'实机只读',sim:'模拟设备'}[mode];
    const state=live&&active?(!last?'等待有效数据':now-last>profile.stale*1000?'数据已过期':'接收中'):mode==='replay'?'非实时':active?'本地运行':'未连接';
    $('source').textContent=origin+' · '+state+'  /  站号 '+profile.station+'  /  '+profile.baudRate+'  8'+({none:'N',even:'E',odd:'O'})[profile.parity]+profile.stopBits;
    $('count').textContent='有效 '+passed+' / '+total+' 组';
    renderMotor();
  }
  function draw(){
    renderPoints();
    const visible=$('filter').getAttribute('aria-pressed')==='true'?rows.filter(r=>r.ok):rows;
    $('trace').innerHTML=visible.slice(0,50).map(r=>`<tr><td>${fmt(r.at)}</td><td>${r.addr}</td><td><code>${r.tx?'TX':'→'} ${r.q}</code><code>← ${r.r||'—'}</code></td><td class="${r.ok?'da-ok':'da-bad'}">${esc(r.text)}</td></tr>`).join('')||'<tr><td colspan="4">暂无匹配的记录</td></tr>';
    $('export').disabled=!rows.length;
  }
  function receive(bytes,at,tx=false,r3=false,noDate=false,review=null){
    if(dead)return;
    const q=bytes.slice(0,8),r=bytes.slice(8);
    const row={at,addr:'—',q:A.hex(q),r:A.hex(r),tx,ok:false,noDate};
    try{
      if(review?.error)throw Error(review.error);
      const echo=(mode==='sim'||r3)&&q[0]===profile.station&&q[1]===6;
      const data=echo?{address:q[2]*256+q[3],value:A.decode(q,r)}:A.observe(bytes,profile.station);
      row.addr=addr(data.address);
      row.ok=true;
      if(q[1]===6)row.text=(data.address<=0xfff?'RAM 写入回显':'写入回显')+' · '+data.value;
      else if(data.values){
        const motor=data.address===0xf100;
        row.text=(motor?'F1-00～05':'1001H～1005H')+' · '+data.values.join(' / ');
        const block=Symbol();
        data.values.forEach((value,i)=>points.set(data.address+i,{at,value,noDate,block}));
        last=at;
        if(mode==='direct'&&motor)say('电机参数已整组接收，6 个寄存器通过报文校验。');
      }
      else{
        const meaning=C.byAddress.has(data.address)&&!review?' · '+C.describe(data.address,data.value,undefined,resolution()):'';
        row.text=pointLabel(data.address)+' · '+data.value+meaning;
        if(review&&!review.stable)row.text+=' · 复读不足或不一致';
        else {points.set(data.address,{at,value:data.value,noDate});last=at;}
      }
      passed++;
    }catch(e){row.text=e.message;}
    rows.unshift(row); if(rows.length>500)rows.pop();
    total++;
  }
  function controls(){
    batch.active(active);
    $('stop').disabled=!active;
    $('mode').disabled=active||collecting;
    $('go').disabled=active||collecting;
    $('file').disabled=collecting;
    $('go').textContent=({replay:'重载样本',sim:'启动模拟',listen:'选择串口',direct:'选择串口'})[mode];
    $('file').hidden=mode!=='replay';
    $('config').querySelector('button').disabled=active||collecting;
    $('write').hidden=mode!=='sim'||!active;
    $('note').textContent=mode==='sim'?'仅写入模拟设备。先读原值，再执行 06H 写入和 03H 回读。断开后模拟值重置。':'目标值按站号保存在本机，仅供对照。切换到「模拟收发」可验证参数写入和回读。';
  }
  function reset(){
    batch.load('');
    points.clear();rows=[];total=passed=last=0;
    showTarget();
    draw();controls();
  }
  function replay(text){
    const groups=A.parseLog(text);
    recording=text;
    const first=groups[0];
    const label=first.r3?'R3 助手 · '+(first.source||(/本地模拟/.test(text)?'模拟参数记录':'参数记录')):first.review?'COM7 分次核对':'现场采样';
    history=first.r3?(/模拟/.test(label)?'R3 模拟回放':'R3 日志回放'):first.review?'COM7 分次核对':'采样回放';
    reset();
    if(first.review&&profile.station===1)batch.load(text);
    groups.forEach(g=>receive(g.bytes,g.at,g.review?g.tx:!!g.r3,!!g.r3,g.noDate,g.review?g:null));
    const date=first.noDate?'未记录日期':new Date(first.at).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai'});
    say(label+' · '+date+' '+fmt(first.at)+' – '+fmt(groups.at(-1).at)+'（北京时间） · '+(first.review?'仅列两次以上且一致的读数。':'各点显示最后一次有效值。')+'未连接设备。');
    hint();
    draw();
  }
  function exchange(q){
    const r=device(q);
    receive([...q,...(r||[])],Date.now(),true);
    return r;
  }
  async function stop(message='已断开，实时读数已失效'){
    epoch++;
    const old=session; session=null; device=null;active=false;
    if(mode!=='replay')points.clear();
    controls();renderPoints();say(message);
    await old?.close();
  }
  async function start(){
    if(active)return;
    if(mode==='replay'){replay(DriveASample);return;}
    if(mode==='direct'&&!confirm('仅限已物理隔离其他主站的总线。内置网关仍轮询时请取消并使用串口监听。确认电脑是唯一主站，开始 03H 读取？'))return;
    const token=++epoch;
    active=true;reset();
    try{
      if(mode==='sim'){
        device=A.simulator(profile.station);
        for(const a of [...A.metrics.keys(),...A.params.keys()])exchange(A.request(profile.station,a));
        say('本地模拟 · 已读取监测点和参数。收发不经过串口，数值仅供验证。');draw();return;
      }
      if(!navigator.serial)throw Error('当前环境不支持串口，请用 Edge 或 Chrome 打开本机服务。');
      say('请选择绿联转换器对应的串口');
      const port=await navigator.serial.requestPort();
      if(token!==epoch)return;
      session=new DriveASerial(port,profile,(bytes,at,tx)=>{
        if(token!==epoch)return;
        receive(bytes,at,tx);draw();
      },message=>{if(token===epoch)stop(message);});
      say(mode==='listen'?'只接收网关现有报文，不发送请求。':'检查总线是否空闲，检测到其他通信将退出。');
      await session.open(mode==='direct');
      if(token===epoch)renderMotor();
      if(token===epoch&&mode==='direct')say('独占直连 · 仅轮询 03H，异常或超时自动断开。');
    }catch(e){if(token===epoch)await stop('连接未完成 · '+e.message);}
  }

  $('mode').onchange=()=>{
    mode=$('mode').value;epoch++;reset();
    if(mode==='replay')replay(recording);
    else say({sim:'启动模拟后可修改模拟参数，验证收发与回读。',listen:'内置网关在线时使用。只接收，电脑不发送。',direct:'仅适用于没有其他主站的总线。当前内置网关轮询时请用串口监听。'}[mode]);
  };
  $('go').onclick=start;
  $('filter').onclick=()=>{
    const enabled=$('filter').getAttribute('aria-pressed')!=='true';
    $('filter').setAttribute('aria-pressed',String(enabled));
    draw();
  };
  $('address').onchange=showTarget;
  $('draft').onsubmit=e=>{
    e.preventDefault();
    try{
      A.validateTarget(+$('address').value,$('value').valueAsNumber,mode==='sim');
      localStorage.setItem(targetKey(+$('address').value),$('value').valueAsNumber);
      showTarget();renderPoints();$('result').textContent='目标已保存，未发送。';
    }catch(err){say(err.message);}
  };
  $('clear').onclick=()=>{
    try{localStorage.removeItem(targetKey(+$('address').value));showTarget();renderPoints();}
    catch(err){say(err.message);}
  };
  $('stop').onclick=()=>stop();
  $('file').onclick=()=>$('upload').click();
  $('upload').onchange=async e=>{
    const f=e.target.files[0],token=epoch;
    if(!f)return;
    try{
      if(f.size>2000000)throw Error('文件不能超过 2 MB');
      const text=await f.text();
      if(token===epoch&&mode==='replay')replay(text);
    }catch(err){if(token===epoch){reset();say(err.message);}}
    finally{e.target.value='';}
  };
  $('export').onclick=()=>{
    const csv=['北京时间,时间戳,模式,地址,请求,回复,结果',...rows.slice().reverse().map(r=>
      [fmt(r.at),r.noDate?'':r.at,mode,r.addr,r.q,r.r,r.text].join(','))].join('\r\n');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));
    a.download='drive-A-'+mode+'-'+Date.now()+'.csv';a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  $('write').onsubmit=async e=>{
    e.preventDefault();
    if(!device||mode!=='sim')return;
    if(!$('draft').reportValidity())return;
    const a=+$('address').value,v=$('value').valueAsNumber;
    try{
      const old=await A.configure(exchange,profile.station,a,v);
      $('result').textContent=A.params.get(a)+' · '+old+' → '+v+(old===v?' 原值相同，未写入':' 回读一致');
    }catch(err){$('result').textContent=err.message;}
    draw();
  };
  $('config').onsubmit=e=>{
    e.preventDefault();
    if(active)return;
    try{
      const fields=Object.fromEntries(new FormData(e.target));
      for(const k in fields)if(k!=='parity')fields[k]=Number(fields[k]);
      const next=A.config(fields);
      localStorage.setItem(key,JSON.stringify(next));profile=next;
      if(mode==='replay')replay(recording);
      else reset();
      say('本机配置已保存，未修改变频器。'+(mode==='replay'?$('info').textContent:''));
    }catch(err){say(err.message);}
  };
  const tabs=['param','motor','book','local'];
  for(const tab of tabs)$('tab-'+tab).onclick=()=>{
    if(tab==='book')lookup();
    for(const k of tabs){
      $(k).hidden=k!==tab;
      $('tab-'+k).setAttribute('aria-pressed',String(k===tab));
    }
  };
  replay(DriveASample);
  if(new URLSearchParams(location.search).get('panel')==='motor')$('tab-motor').click();
  const timer=setInterval(()=>{if(active&&mode!=='sim')renderPoints();},1000);
  const leave=()=>{dead=true;batch.close();clearInterval(timer);stop();window.removeEventListener('pagehide',leave);};
  window.addEventListener('pagehide',leave);
  return leave;
}
globalThis.DriveAPage={markup,mount};
})();
