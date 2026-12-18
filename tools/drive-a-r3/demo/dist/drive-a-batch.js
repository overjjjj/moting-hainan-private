(function(){
'use strict';
const A=globalThis.DriveA,T=globalThis.DriveATransfer;
const {template,compare,factor,fmt,eligible}=T;
const header='Time,Pass,Address,TX,DelayMs,RX,Status,Raw';
function requireOk(ok,msg){if(!ok)throw Error(msg);}
function read(text){
  requireOk(text.trim().startsWith(header),'请导入 COM7 单字原始记录');
  const groups=A.parseLog(text),samples=new Map(),values=new Map();
  for(const g of groups){
    if(g.error)continue;
    const v=A.observe(g.bytes,1).value;
    const list=samples.get(g.address)||[];
    list.push(v);samples.set(g.address,list);
    if(g.stable)values.set(g.address,v);
  }
  return {samples,values,total:groups.length,valid:groups.filter(g=>!g.error).length};
}

function fixture(){
  // Synthetic values for the 0.01 Hz scenario. Never merged with COM7 samples.
  const values=new Map([[0x3000,3],[0x8000,0],[0xf002,0],[0xf100,2],[0xf00b,0],[0xf00d,0],[0xf00e,0],[0xf013,1],[0xf016,2],
    [0xf008,1000],[0xf00a,24000],[0xf00c,24000],[0xf011,50],[0xf012,50],[0xf101,75],[0xf102,360],[0xf103,1580],[0xf104,10000],
    [0xf105,2900],[0xa916,200],[0xa91c,0],[0xa91d,10],[0xa918,6000],[0xf617,120]]);
  return {values,samples:new Map(),total:0,valid:0,virtual:true};
}
function markup(){
  return `<details id="da-review" class="da-panel">
    <summary>交货验收 · 15 项 <span id="da-badge"></span></summary>
    <div class="da-tools">
      <button id="da-readall" class="da-primary">一键读取 15 项</button><button id="da-abort" hidden>停止采集</button>
      <button id="da-xmlpick">导入 XML</button><input hidden id="da-xml" type="file" accept=".xml">
      <button id="da-fixture">加载模拟样机</button>
      <button id="da-raw">保存原报文</button><button id="da-diff">导出对照表</button>
      <button id="da-simreport" hidden>导出校验日志</button>
    </div>
    <p id="da-template"></p>
    <div class="da-tools da-actions">
      <strong>离线演练</strong><span id="da-tally"></span>
      <button id="da-only" aria-pressed="false">只看差异与待核</button>
      <button id="da-restore" hidden>恢复写前副本</button>
      <button id="da-dry" class="da-primary">XML 一键写入并回读</button>
    </div>
    <p id="da-run" role="status"></p><progress id="da-complete" max="15" value="0"></progress>
    <div class="da-review-scroll"><table><thead><tr>
      <th><input type="checkbox" id="da-all" aria-label="全选可模拟差异"></th>
      <th>功能码</th><th>参数</th><th>原值</th><th>换算参考</th><th>XML 目标</th><th>有效次数</th><th>写前对比</th><th>模拟回读</th><th>校验结果</th>
    </tr></thead><tbody id="da-checks"></tbody></table></div>
    <p>仅在内存副本中写入，实机只读。选择基础组差异后自动逐项回读，并复核全部 15 项。末 5 项仅核对。≈ 为推算值，频率参考 F0-22，A9 延时按 0.1 秒、F6-23 按 1 个百分点换算。</p>
  </details>`;
}
function mount(root,lock,replay,compatible){
  const $=id=>root.querySelector('#da-'+id);
  const empty=()=>({samples:new Map(),values:new Map(),valid:0,total:0});
  let run=empty(),targets=null,log='',source='',busy=false,available=false,external=false,abort,disposed=false,rev=0;
  let selected=new Set(),preview=null,only=false,applying=false,aborted=false;
  const say=m=>{$('run').textContent=m;};
  function clearPlan(){
    preview=null;only=false;
    selected=new Set(compare(run,targets).filter(eligible).map(i=>i.a));
  }
  function outcome(i){
    const a=i.a,seen=preview?.actual.get(a)??preview?.immediate.get(a);
    const applied=preview?.sent.includes(a),checked=preview?.actual.has(a);
    const unchanged=i.group==='AuditOnly'?'仅核对':i.wanted===null?'精度待核':eligible(i)?'未选择':'一致跳过';
    let result=eligible(i)?selected.has(a)?'待模拟':'未选择':unchanged;
    if(preview){
      if(seen!==undefined&&seen!==(applied?i.wanted:i.raw))result='校验失败';
      else if(!checked)result=applied?'待复核':'未复核';
      else result=applied?'回读一致':unchanged+' · 未变';
    }
    return {result,seen,display:seen===undefined?'—':(i.display.startsWith('≈')?'≈ ':'')+fmt(seen/factor(a,run.values),i.unit)};
  }
  function render(){
    const items=compare(run,targets),count=items.filter(i=>i.raw!==undefined).length;
    const choices=items.filter(eligible),same=items.filter(i=>i.label.includes('一致')).length;
    const diff=items.filter(i=>i.label.includes('差异')).length;
    const pending=15-diff-same,blocked=busy||external||applying;
    let reason='';
    if(count===15&&targets&&!aborted){
      try{T.plan(run,targets,selected,!run.virtual);}catch(e){reason=e.message;}
    }
    const ready=count===15&&!!targets&&!aborted&&!blocked&&!preview;
    $('badge').textContent=(source||'等待采集')+'　'+count+' / 15　'+(run.total?'有效 '+run.valid+' / '+run.total+' 组':'');
    $('complete').value=count;
    $('tally').textContent=(targets?'写前一致 '+same+'　差异 '+diff+'　待核 '+pending:'待导入 XML')+
      (reason?'　'+reason:preview?'　已模拟写入 '+preview.sent.length+' 项':'　已选 '+selected.size+' / '+choices.length);
    $('checks').innerHTML=items.map(i=>{
      if(only&&i.label.includes('一致'))return '';
      const flag=i.label.includes('一致')?'da-ok':i.label.includes('差异')||i.label.includes('冲突')||i.label.includes('精度')?'da-bad':'';
      const {result,display}=outcome(i);
      const pick=eligible(i)?'<input type="checkbox" aria-label="选择 '+i.code+'" data-addr="'+i.a+'" '+(selected.has(i.a)?'checked ':'')+(ready?'':'disabled')+'>':'—';
      return '<tr><td>'+pick+'</td><td>'+i.code+'</td><td>'+i.name+'</td><td>'+(i.raw??'—')+'</td><td>'+i.display+'</td><td>'+i.goal+'</td><td>'+(run.virtual?'模拟':i.count)+'</td><td class="'+flag+'">'+i.label+'</td><td>'+display+'</td><td class="'+(result==='回读一致'?'da-ok':result==='校验失败'?'da-bad':'')+'">'+(i.raw===undefined||!targets?'—':result)+'</td></tr>';
    }).join('')||'<tr><td colspan="10">没有差异或待核项</td></tr>';
    $('all').disabled=!ready||!choices.length;
    $('all').checked=!!choices.length&&selected.size===choices.length;
    $('all').indeterminate=selected.size>0&&selected.size<choices.length;
    $('only').setAttribute('aria-pressed',String(only));
    $('readall').disabled=blocked||!available;
    $('xmlpick').disabled=busy||applying;
    $('fixture').disabled=blocked;
    $('restore').hidden=!preview;$('restore').disabled=blocked;
    $('abort').hidden=!busy&&!applying;
    $('abort').textContent=applying?'停止演练':'停止采集';
    $('simreport').hidden=!preview;
    $('diff').disabled=(!log&&!run.virtual)||busy||applying;
    $('raw').disabled=!log||busy;
    $('dry').disabled=!ready||!!reason||!selected.size;
    $('dry').textContent='XML 一键写入并回读（模拟 '+selected.size+' 项）';
  }
  $('checks').onchange=e=>{
    const a=Number(e.target.dataset.addr);
    if(e.target.checked)selected.add(a);else selected.delete(a);
    render();$('checks').querySelector('[data-addr="'+a+'"]')?.focus({preventScroll:true});
  };
  $('all').onchange=()=>{
    selected=new Set($('all').checked?compare(run,targets).filter(eligible).map(i=>i.a):[]);render();
  };
  $('only').onclick=()=>{only=!only;render();};
  $('fixture').onclick=()=>{
    log='';run=fixture();source='模拟样机 · 0.01 Hz';aborted=false;clearPlan();
    say('当前验收表使用独立模拟样机，未连接串口。可演练精度为 0.01 Hz 的基础组。');render();
  };
  $('restore').onclick=()=>{clearPlan();say('已恢复本轮写前副本。实机未写入。');render();};
  function update(text,origin){
    log='';source=origin;run=empty();aborted=false;
    if(text){run=read(text);log=text;}
    clearPlan();render();
  }
  function download(name,text){
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob(['\ufeff'+text.trim()+'\r\n'],{type:'text/csv;charset=utf-8'}));
    a.download='A厂-'+name+'-'+Date.now()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }
  $('raw').onclick=()=>download('原始记录',log);

  $('simreport').onclick=()=>download('模拟校验日志',['模式,来源,功能码,阶段,模拟请求,模拟回复,结果',
    ...preview.trace.map(t=>['内存模拟',source,t.code,t.phase,t.q,t.r,t.status].join(','))].join('\r\n'));
  $('diff').onclick=()=>{
    const lines=log.trim().split('\n');
    const first=lines[1]?.split(',')[0]||'',last=lines.at(-1).split(',')[0];
    download('验收核对',['来源,首条记录,末条记录,站号,功能码,参数,原值,换算参考,目标,有效次数,结果,目标原值,选择,模拟逐项回读原值,模拟整组复核原值,模拟校验,本轮状态',
      ...compare(run,targets).map(i=>[source,first,last,1,i.code,i.name,i.raw??'',i.display,i.goal,run.virtual?'模拟':i.count,i.label,i.wanted??'',
        selected.has(i.a)?'是':'否',preview?.immediate.get(i.a)??'',preview?.actual.get(i.a)??'',preview?outcome(i).result:'',
        preview?(preview.ok?'所选模拟通过':'模拟中止'):aborted?'采集中止':'仅对比'].join(','))].join('\r\n'));
  };
  $('dry').onclick=async()=>{
    if($('dry').disabled||disposed)return;
    const snapshot=run,xml=targets,chosen=new Set(selected);
    try{
      const {rows,queue}=T.plan(snapshot,xml,chosen,!snapshot.virtual);
      const blocked=rows.slice(0,10).filter(i=>i.wanted===null).map(i=>i.code);
      const details=queue.map(a=>rows.find(i=>i.a===a)).map(i=>i.code+'  '+i.display+' → '+i.goal);
      if(!queue.length||!confirm(['仅写入内存副本，实机不变。','本轮模拟 '+queue.length+' 项，逐项回读后复核全部 15 项。',...details,
        blocked.length?'精度冲突，跳过 '+blocked.join('、'):'','继续演练？'].filter(Boolean).join('\n')))return;
      applying=true;abort=new AbortController();lock(true,true);render();
      const result=await T.rehearse(snapshot,xml,chosen,{signal:abort.signal,onStep:(code,n,total)=>{
        say('离线演练 '+(n+1)+' / '+total+'　'+code+'　正在核对并回读');
        return new Promise(resolve=>setTimeout(resolve,100));
      }});
      if(disposed||run!==snapshot||xml!==targets)return;
      preview=result;
      const remaining=rows.filter(i=>i.wanted===null||result.actual.get(i.a)!==i.wanted).length;
      say((result.ok?'模拟回读通过 '+result.immediate.size+' / '+queue.length+' 项，整组复核 15 / 15，未选项均未变。仍有 '+remaining+' 项差异或待核。':
        '模拟已中止 · '+result.error+'。未重发，后续项未执行。')+(blocked.length?blocked.join('、')+' 无法精确换算，整单不可下发。':'')+'实机未写入。');
    }catch(e){say('未完成模拟 · '+e.message);}
    finally{applying=false;if(!disposed){lock(false,true);render();}}
  };
  async function loadXml(get){
    const token=++rev;targets=null;clearPlan();$('template').textContent='正在核验 XML…';if(run.values.size)say('已清除上次模拟结果。');render();
    try{
      const vals=template(await get());
      if(token!==rev||disposed)return;
      targets=vals;clearPlan();$('template').textContent='PFC25M-T7.5KW-RB'+'　·　20261016 验收 XML 已核验　·　COM7 / 站号 1 / 9600 8N2';
    }catch(e){if(token===rev)$('template').textContent='未加载 XML · '+e.message;}
    render();
  }
  $('xmlpick').onclick=()=>$('xml').click();
  $('xml').onchange=e=>{
    const file=e.target.files[0];e.target.value='';
    if(file)loadXml(()=>{requireOk(file.size<=32768,'文件过大');return file.text();});
  };
  $('abort').onclick=()=>abort?.abort();
  $('readall').onclick=async()=>{
    if(busy||applying||external||!available)return;
    if(!compatible()){say('请先在采集配置中选择站号 1、9600、无校验、2 个停止位。');return;}
    if(!confirm('本轮只读 COM7，站号 1，9600 8N2。请确认连接的是本次 A 厂样机，其他电脑端串口工具已关闭。继续读取 15 项？'))return;
    busy=true;abort=new AbortController();lock(true);update('','COM7 采集中');
    say('等待完整报文间隔，逐项复读。旧记录不会参与本轮判断。');
    try{
      const resp=await fetch('/drive-a/read-15',{method:'POST',headers:{'X-Drive-A-Review':'read-15'},signal:abort.signal});
      requireOk(resp.ok,resp.status===409?'COM7 采集已在运行':'本机读取服务不可用');
      const stream=resp.body.getReader(),decoder=new TextDecoder();
      let buffer='',text=header+'\n',end='';
      for(;;){
        const {value,done}=await stream.read();
        if(done)break;
        buffer+=decoder.decode(value,{stream:true});
        const lines=buffer.split('\n');buffer=lines.pop();
        for(const line of lines){
          if(line.startsWith('ERROR '))throw Error(line.slice(6));
          if(line.startsWith('END ')){end=line.slice(4);continue;}
          if(!line)continue;
          text+=line+'\n';update(text,'COM7 采集中');
          say('已接收 '+run.total+' 组，等待各项两次一致的回复。最近读取 '+line.split(',')[2]);
        }
      }
      requireOk(end&&log,'采集未正常完成');source='COM7 本轮快照';
      const missing=compare(run,targets).filter(i=>i.raw===undefined).map(i=>i.code);
      say((missing.length?'未确认 '+missing.join('、'):'15 项均已复读。')+'　串口已释放，记录保存在 local-data/'+end);
      replay(log);
    }catch(e){
      abort.abort();aborted=true;source='已中止 · 部分数据';say((e.name==='AbortError'?'已取消':e.message)+'。未写入设备。');
    }finally{busy=false;lock(false);render();}
  };
  if(new URLSearchParams(location.search).get('panel')==='review')$('review').open=true;
  say('导入 COM7 原始记录，或使用 Start-Drive-A-Review.cmd 打开本机读取入口。');
  if(location.protocol!=='file:'){
    loadXml(async()=>{const r=await fetch('/drive-a/template.xml');requireOk(r.ok,'请选择 A-7.5kW.xml');return r.text();});
    fetch('/drive-a/review-ready').then(r=>r.ok?r.text():'').then(s=>{
      available=s==='COM7-03';
      if(available&&!run.total&&!busy)say('等待操作。读取后自动复核 15 项，实机写入已关闭。');
      render();
    }).catch(()=>{});
  }else $('template').textContent='请导入 A-7.5kW.xml';
  render();
  return {
    active(v){external=v;render();},
    load(text){if(!busy&&!applying){update(text,text?'导入回放':'');if(text){$('review').open=true;say('历史报文，仅核对两次以上一致的原值。');}else say(available?'等待操作。实机仅开放读取。':'导入 COM7 记录，或用 Start-Drive-A-Review.cmd 打开本机只读入口。');}},
    close(){disposed=true;abort?.abort();}
  };
}
globalThis.DriveABatch={markup,mount,read,compare,template,rehearse:T.rehearse};
})();
