'use strict';
const {spawn}=require('node:child_process'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const check=(x,msg='请核对设备、权限及实时读数')=>{if(!x)throw Error(msg)};
function endpoint(host,port,control=false){
 check(typeof host==='string'&&/^[a-z0-9.-]+$/i.test(host)&&Number.isInteger(port)&&port>0&&port<=65535,'请核对服务器和端口');
 const anonymous=['test.mosquitto.org','broker.emqx.io','broker.hivemq.com'];
 check(!control||!anonymous.includes(host.toLowerCase().replace(/\.+$/,'')),'公共测试地址请使用 MQTT 监听');
}
function commission({get,capture,save,members,eligible}){
 let session,last;
 function current(s){
  const d=get(s.id);
  check(session===s&&Date.now()-s.begin<7200000&&capture.diagnostics(d)?.begin===s.begin&&!d.closed,'绑定或采集已变化，请重新连接');
  return d;
 }
 function record(s,result){
  const p=s.pending;
  last={id:s.id,at:Date.now(),result};
  save({...last,kind:'现场调试',run:s.uid,grant:p?.grant,action:p?.action,value:p?.value,request:p?.token});
  s.pending=null;
 }
 function close(s=session,reason='已断开'){
  if(!s||s!==session)return;
  session=null;clearTimeout(s.timer);s.child.kill();
  if(s.writing)reason='写入结果未知，请核对现场，未重发';
  capture.action('endRun',{id:s.id,uid:s.uid,by:'现场调试'});
  record(s,reason);
 }
 function send(s,cmd){
  check(!s.busy,'正在采集，请稍后确认');
  clearTimeout(s.timer);s.busy=true;s.writing=cmd.action!=='read';
  s.timer=setTimeout(()=>close(s,'读取超时，已断开'),20000);
  s.child.stdin.write(JSON.stringify(cmd)+'\n');
 }
 function monitor(d,x){
  const {topic,heartbeat,host='test.mosquitto.org',port=1883}=x;
  endpoint(host,port);
  check(typeof topic==='string'&&Buffer.byteLength(topic)<=110&&topic.length>0&&!/[+#\s\x00-\x1f]/.test(topic),'请核对上行主题');
  check(typeof heartbeat==='string'&&/^[!-~]{1,64}$/.test(heartbeat),'请核对 ASCII 心跳');
  const run=capture.action('beginRun',{id:d.id,gateway:d.b.gateway,ver:d.ver,stage:'G',period:5,duration:7200,publicMonitor:true,heartbeatOnly:true,conditions:'公共 MQTT 上行监听，来源未认证',by:'301 监听'});
  const s=session={...run,id:d.id,begin:capture.diagnostics(d).begin,monitor:{ready:false,count:0}};
  last=null;
  const end=()=>close(s,'公共 MQTT 连接中断，请重新监听');
  s.timer=setTimeout(()=>close(s,'监听已到期'),7200000);
  s.child=require('./public301.cjs').listen({host,port,topic,heartbeat,station:+d.b.station},(event,values)=>{
   if(s!==session)return;
   if(event==='closed')return end();
   const time=Date.now(),m=s.monitor;
   try{
    current(s);
    if(event==='voltage'){m.voltage={time,bus:values[0]/10,out:values[1]};return}
    if(event==='ready'){m.ready=true;return}
    if(m[event]===time)return;
    capture.feed(s.key,{uid:s.uid,gateway:d.b.gateway,drive:d.b.drive,source:'module-live',time,type:event,retained:false,backfill:false});
    m[event]=time;
    if(event==='heartbeat')m.count++;
   }catch{end()}
  });
 }
 function connect(d,x){
  check(!session,'请先断开当前调试设备');
  check(d.template?.vendor==='C'&&d.assignment&&d.b&&!d.b.archive&&d.ver===x.ver);
  if(x.listenOnly===true)return monitor(d,x);
  check(x.sole===true,'请确认已停止其他轮询');
  const {host,port,user,password,up,down,format}=x;
  endpoint(host,port,true);
  check([user,password,up,down].every(v=>typeof v==='string'&&v.trim()&&v.length<=256)&&up!==down&&![up,down].some(t=>/[+#\s]/.test(t))&&['wide','standard'].includes(format),'请核对账号、主题及协议');
  const run=capture.action('beginRun',{id:d.id,gateway:d.b.gateway,ver:d.ver,stage:'G',period:5,duration:7200,commission:true,conditions:'C 厂安装调试，独占网络查询',by:'现场调试'});
  const child=spawn(path.join(__dirname,'isf','FieldIsf.exe'),[],{windowsHide:true,stdio:['pipe','pipe','ignore']});
  const s=session={...run,id:d.id,child,begin:capture.diagnostics(d).begin,seq:0};
  const fail=()=>close(s,'通信中断，请核对配置和设备');
  child.on('error',fail).on('exit',fail);child.stdin.on('error',fail);
  require('node:readline').createInterface({input:child.stdout}).on('line',line=>{
   if(session!==s)return;
   try{
    const job=current(s),p=JSON.parse(line);
    if(p.error)return close(s,s.writing?'写入待核':'读取失败，请核对 MQTT 连接、站号和协议');
    check(s.busy);
    capture.feed(s.key,{uid:s.uid,drive:job.b.drive,gateway:job.b.gateway,type:'drive',source:'module-live',time:p.time,seq:String(++s.seq),retained:false,backfill:false,exchanges:p.exchanges});
    clearTimeout(s.timer);
    if(s.writing){s.writing=false;record(s,p.result)}
    s.busy=false;
    s.timer=setTimeout(()=>{try{current(s);send(s,{action:'read'})}catch{fail()}},3000);
   }catch{fail()}
  });
  child.stdin.write(JSON.stringify({host,port:String(port),user,password,up,down,format,station:d.b.station})+'\n');
  last=null;send(s,{action:'read'});
 }
 function verify(s,p){
  const d=current(s),g=members(p.key).find(r=>r.id===p.grant&&r.job===s.id);
  check(g&&eligible(g,d)&&d.review&&d.work?.done&&p.ver===d.ver&&p.expires>Date.now());
  const r=capture.reading(d);
  check(r&&r.run===s.uid&&r.values.state===p.state&&r.values.fault===p.fault);
  check(p.action==='stop'?[1,2].includes(p.state):p.fault===0&&(p.state===3||p.action==='set'&&p.state===1));
 }
 function view(id){
  const s=session?.id===id?session:null;
  if(s?.pending&&!s.writing&&s.pending.expires<=Date.now())record(s,'申请过期，未发送');
  const p=s?.pending;
  const m=s?.monitor;
  const monitor=m?{ready:m.ready,count:m.count,heartbeat:m.heartbeat,voltage:Date.now()-m.voltage?.time<30000?m.voltage:null}:undefined;
  return {monitor,connected:!!s,ready:!!s&&!!capture.reading(get(id)),writing:!!s?.writing,
   pending:p?{action:p.action,value:p.value,token:p.token,expires:p.expires}:null,last:last?.id===id?last:null};
 }
 function request(key,g,x){
  const s=session;
  check(s&&!s.monitor&&x.id===s.id&&!view(x.id).pending&&['start','stop','set'].includes(x.action));
  const d=current(s),r=capture.reading(d);
  check(r&&r.time===x.time&&Object.keys(x).every(k=>['id','op','time','action','value'].includes(k)));
  const value=x.action==='set'?x.value:0;
  check(x.action!=='set'||Number.isInteger(value)&&value>=1&&value<=10000,'给定超出范围');
  const p={action:x.action,value,key,grant:g.id,ver:d.ver,state:r.values.state,fault:r.values.fault,token:randomUUID(),expires:Date.now()+30000};
  verify(s,p);s.pending=p;
  save({kind:'手机调试申请',id:s.id,at:Date.now(),grant:g.id,action:p.action,value,request:p.token});
  return {sent:false};
 }
 function admin(op,x){
  const d=get(x.id);
  if(op==='isfView'&&!session){
   const file=path.resolve(__dirname,'../../301-local.json');
   const fs=require('node:fs');
   if(fs.existsSync(file)){
    const {gateway,topic,heartbeat}=JSON.parse(fs.readFileSync(file,'utf8'));
    if(d.b?.gateway===gateway)return {...view(d.id),preset:{topic,heartbeat}};
   }
  }
  if(op==='isfOpen')connect(d,x);
  else if(op!=='isfView'){
   const s=session;
   check(s&&s.id===d.id&&!s.writing);
   if(op==='isfClose')close();
   else{
    const p=s.pending;
    check(p&&p.token===x.token);
    if(op==='isfReject')record(s,'已拒绝，未发送');
    else{
     check(op==='isfApprove'&&x.confirm===true);
     verify(s,p);
     check(!s.busy,'正在采集，请稍后确认');
     check(x.station===d.b.station&&x.gateway===d.b.gateway&&x.drive===d.b.drive);
     save({kind:'现场确认',id:s.id,at:Date.now(),request:p.token,action:p.action,value:p.value,grant:p.grant});
     send(s,{action:p.action,value:p.value,state:p.state,fault:p.fault,expires:p.expires});
    }
   }
  }
  return view(d.id);
 }
 return {admin,request,view,close,owns:uid=>!!session&&uid===session.uid};
}
module.exports={commission};
