'use strict';
const fs=require('node:fs'),path=require('node:path');
const dest=path.resolve(process.argv[2]),demo=path.resolve(__dirname,'../../demo/dist');
const read=(base,name)=>fs.readFileSync(path.join(base,name),'utf8');
const join=names=>names.map(n=>read(demo,n)).join('\n;\n');
const typeScale=require('./type-scale.cjs');
const css=['style.css','monitor.css','monitor-pages.css','monitor-map.css'].map(n=>read(demo,n)).join('\n');
const assets=join(['lucide.min.js','map-data.js','map-levels.js','monitor-map.js','monitor-pages.js','monitor.js'])
 .replace(/function aggregateSeries\([\s\S]*?function stateDonut\(/,'function stateDonut(')
 .replace(/lineChart\(\[\{points:aggregateSeries\(.*?\}\)/g,"'<div class=mon-small-note>暂无历史采集记录</div>'")
 .replace(/function workspace\(\)\{[\s\S]*?function navigate\(/,'function workspace(){}\nfunction navigate(')
 .replace("const owner=d=>{const c=effective(d.id),u=c&&Demo.user(c.ownerId);return u?u.name:c?'客户资料待同步':'待出租';};","const owner=d=>d.lease?.owner||'未登记';")
 .replace("bus:{label:'母线电压',unit:'V',digits:0","bus:{label:'母线电压',unit:'V',digits:1")
 .replace("key==='hz'||key==='current'?1:0","meta.digits")
 .replace('<dt>额定功率</dt><dd>—</dd><dt>额定电压</dt><dd>—</dd>',"'+d.rated.map(([k,v])=>'<dt>'+e(k)+'</dt><dd>'+e(v)+'</dd>').join('')+'")
 .replace('未提供的型号参数不作推断','运行参数倍率待核')
 .replace("target=compact?14:svg.dataset.mapChildren==='0'?22:18","target=compact?14:18")
 .replace("(font*.76).toFixed(4)","(14/scale).toFixed(4)")
 .replace(/function ownerName\(d\)\{[^}]*\}/,"function ownerName(d){return d.lease?.owner||'未登记'}")
 .replace("ui().monitorMetric:'hz'","ui().monitorMetric:'bus'")
 .replace('d.online&&faultAlarm?', 'faultAlarm?')
 .replace("(!d.online?section('最后有效读数','<small>时间 '+e(shortTime(d.lastSeen))+'</small>'):'')","''")
 .replace("(!d.online?'<em>历史值</em>':'')","''")
 .replace("!d.online?'历史值 · '+e(shortTime(d.lastSeen)):", "!d.online?'暂无有效读数':key!=='bus'?'倍率待核':")
 .replace("faultAlarm?.ackAt?'已确认':'待确认'", "d.fault?'当前故障':faultAlarm?.ackAt?'已确认':'待确认'")
 .replace("+' 发生</small>'", "+(d.fault?' 采样':' 发生')+'</small>'")
 .replaceAll('a=>!a.ackAt', "a=>a.kind!=='fault'&&!a.ackAt")
 .replace("filter==='unack'&&!a.ackAt","filter==='unack'&&a.kind!=='fault'&&!a.ackAt")
 .replaceAll('通信离线 · 当前状态未知','状态未知')
 .replaceAll('暂无相关故障与指令事件','暂无事件')
 .replaceAll('近7天故障与离线趋势','故障与读数记录')
 .replace('const gap=!d.online?', 'const gap=!d.online&&series.length?')
 .replaceAll('点击区域查看设备明细','').replaceAll('点击市县进入下一级地图 · 聚合示意','按市县汇总')
 .replaceAll('离线设备运行状态记为未知<br>故障单独统计，可与其他状态重叠','故障单独统计')
 .replaceAll('合成示例','暂无记录').replaceAll('本地演示','实机调试').replaceAll('打开演示工作台','打开工作台')
 .replaceAll('历史曲线用于展示分析界面，当前点来自演示设备状态；不代表真实采集记录或健康评分。','历史缺测不补值。')
 .replaceAll('暂无演示设备','暂无设备').replaceAll('没有演示设备','没有设备')
 .replaceAll('演示趋势','现场采样趋势').replaceAll('通信在线 · 数据为演示采样','读数有效')
 .replaceAll('合成历史仅用于 Demo；缺测不补零、不延长曲线。','仅显示本页采样')
 .replaceAll('设备离线 · 运行状态未知','暂无读数，状态未知').replaceAll(' · ','　')
 .replaceAll('通信离线','暂无有效读数').replaceAll('当前离线设备','暂无读数设备').replaceAll('离线','无读数')
 .replaceAll('服务已连接<small>模拟</small>','本机网关').replaceAll('演示数据','现场只读');
if(!assets.includes("bus:{label:'母线电压',unit:'V',digits:1")||!assets.includes('d.rated.map('))throw Error('Check monitor metric and rating bindings');
if(assets.includes('aggregateSeries(')||assets.includes('function lineChart('))throw Error('Check upstream monitor chart interface');
const html=read(__dirname,'board.html').replace('<link rel="stylesheet" href="/screen.css">','')
 .replace('<header>','<template id="progress-view"><header>').replace('<script src="/board.js">','</template><div id="app"></div><div id="toasts"></div><script src="/board.js">');
const progress=read(__dirname,'board.js');
const detailCss=`
.mp-device-info dd{overflow-wrap:anywhere}
.mp-device-sidebar{overflow:auto}
.mp-card-state small{white-space:normal}
@media(min-width:1101px){
 .mp-device-sidebar .mp-device-info{row-gap:4px;line-height:1.3}
 .mp-device-sidebar .mp-meta-note{margin-top:8px}
}
@media(min-width:1101px) and (max-height:900px){
 .mp-device-sidebar .mp-device-info{font-size:14px;grid-template-columns:72px minmax(0,1fr);gap:3px 8px}
 .mp-device-sidebar .mp-section-title{margin:10px 0 6px}
 .mp-device-sidebar :is(.mp-device-breadcrumb,.mp-device-name,.mp-device-connection,.mp-last-seen){margin-bottom:5px;font-size:14px}
 .mp-device-name h1{font-size:24px}
 .mp-readings,.mp-history-toolbar,.mp-chart-caption{margin-bottom:12px}
 .mp-detail-main .mp-section-title{margin-top:10px}
}
`;
const script=`window.addEventListener('hashchange',()=>location.reload());
if(location.hash==='#install'){
 document.body.prepend(document.getElementById('progress-view').content.cloneNode(true));
 document.querySelector('link[rel=stylesheet]').href='/screen.css';
 document.querySelector('header').insertAdjacentHTML('beforeend','<a href="#gateway" style="color:#51e5c6">全域总览</a>');
 (function(){${progress}})();
}else{
 ${assets}
 ;${read(__dirname,'monitor-adapter.js')}
}`;
for(const [file,content] of Object.entries({'board.html':html,'board.js':script,'board.css':css+detailCss,'screen.css':read(__dirname,'../../desktop/cloud301/style.css')+'\n'+read(__dirname,'board.css')})){
 fs.writeFileSync(path.join(dest,file),file.endsWith('.css')?typeScale(content,true):content);
}
