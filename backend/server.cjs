const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {open,motor,binding}=require('./store.cjs');
const {replay,snapshot,metrics}=require('./isf.cjs');
function create({file,source,feed,synced=true}){
 const s=open(file,source);
 const keys=new Map(['monitor','admin','mini'].map(u=>[u,crypto.randomUUID()]));
 let status;
 function refresh(){
  try{
   const data=source==='replay'?{rows:replay()}:snapshot(feed);
   s.ingest(data.rows);
   status=source==='replay'?'历史回放 · 2026-12-14':data.active?'助手快照 · 活动标记开启':'助手已停止 · 仅显示最后记录';
  }catch(e){
   if(source==='replay')throw e;
   status='快照不可用 · 仅显示已存记录';
   console.error(e.message);
  }
 }
 refresh();
 const timer=source==='assistant'?setInterval(refresh,2000):null;
 const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'");
  function send(code,obj){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(obj))}
  const deny=()=>send(403,{error:'当前账号无权查看'});
  try{
   if(req.headers.host!=='127.0.0.1:'+server.address().port)return deny();
   const url=new URL(req.url,'http://127.0.0.1'),p=url.pathname;
   if(req.method==='GET'&&['/','/ui.js','/style.css'].includes(p)){
    res.setHeader('Content-Type',({'/':'text/html','/ui.js':'text/javascript','/style.css':'text/css'})[p]+'; charset=utf-8');
    return res.end(fs.readFileSync(path.join(__dirname,p==='/'?'index.html':p.slice(1))));
   }
   const user=[...keys].find(([,k])=>req.headers.authorization==='Bearer '+k)?.[0];
   if(!user||!s.one("SELECT 1 FROM users WHERE user_id=? AND status='active'",user))return deny();
   const base='/api/v1';
   if(req.method==='POST'&&p===base+'/scans'){
    let body='';
    for await(const data of req){body+=data;if(body.length>512)return send(413,{})}
    if(!s.scan(user,body.trim()))return send(404,{error:'未识别该联调码'});
    return send(200,{device_id:motor});
   }
   if(req.method!=='GET')return send(405,{});
   const access=s.access(user,motor,synced);
   const devices=access.view?s.all(`SELECT d.device_id,d.device_name,d.model_id,d.region_status,b.binding_id,b.station,b.channel_id
    FROM devices d LEFT JOIN module_bindings b ON d.device_id=b.device_id AND b.unbound_at IS NULL WHERE d.device_id=?`,motor):[];
   if([base+'/devices',base+'/me/devices',base+'/overview'].includes(p))
    return send(200,{user,devices,access,status,metrics:metrics.map(([id,name,,unit])=>({id,name,unit:unit||'原值'}))});
   if(!access.view||devices[0]?.binding_id!==binding)return deny();
   if(p===base+'/devices/'+motor+'/state'){
    const row=s.one('SELECT * FROM device_states WHERE device_id=? AND binding_id=?',motor,binding);
    return send(200,row?{values:JSON.parse(row.values),times:JSON.parse(row.field_times),revision:row.revision,received:row.last_seen_at,measured:row.measured_at}:null);
   }
   if(p===base+'/devices/'+motor+'/trend'){
    if(!access.history)return deny();
    const sec=Number(url.searchParams.get('sec')||30),metric=url.searchParams.get('metric')||'bus';
    if(![30,180].includes(sec)||!metrics.slice(0,5).some(m=>m[0]===metric))return send(400,{});
    return send(200,s.all(`SELECT bucket_at,min_value,max_value,avg_value,sample_count FROM telemetry_rollups
     WHERE device_id=? AND segment_id=? AND resolution_sec=? AND metric_code=? ORDER BY bucket_at DESC LIMIT 120`,motor,binding,sec,metric).reverse());
   }
   if(p===base+'/audit'&&access.audit)return send(200,s.all('SELECT actor_id,action,entity_id,occurred_at FROM audit_logs ORDER BY audit_id DESC LIMIT 10'));
   return send(404,{});
  }catch(e){console.error(e.message);send(500,{error:'本机服务异常'})}
 });
 server.on('close',()=>{clearInterval(timer);s.db.close()});
 return {server,keys,s,refresh};
}
if(require.main===module){
 const source=process.argv.includes('--assistant')?'assistant':'replay';
 const dir=path.join(__dirname,'data');
 fs.mkdirSync(dir,{recursive:true});
 const app=create({source,file:path.join(dir,source+'.sqlite'),feed:path.join(process.env.LOCALAPPDATA||dir,'HainanMotor','isf301.json')});
 app.server.listen(0,'127.0.0.1',()=>{
  console.log('本机只读试点  /  '+(source==='replay'?'历史回放':'助手文件')+'   Ctrl+C 退出');
  for(const [u,k] of app.keys)console.log(({admin:'管理后台',monitor:'监控大屏',mini:'小程序预览'})[u]+'  http://127.0.0.1:'+app.server.address().port+'/#'+k);
  console.log('小程序预览输入联调码 PILOT-301。链接仅限本机，请勿转发。');
 });
}
module.exports={create};
