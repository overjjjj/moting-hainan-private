const http=require('node:http'),fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {Pool}=require('pg');
const motor='C-301',binding='pilot-301';
const base='/api/v1',device=base+'/devices/'+motor;
const replay={source:'replay',status:'历史回放 · 2026-12-14',live:false};

function create(database){
 const pool=new Pool({host:'/var/run/postgresql',user:'hainan_api',database,max:5,statement_timeout:5000});
 const query=async(sql,args=[])=>(await pool.query(sql,args)).rows;
 const keys=Object.fromEntries(['admin','monitor','mini'].map(id=>[id,randomUUID()]));
 const server=http.createServer(async(req,res)=>{
  function send(code,obj){
   res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
   res.end(JSON.stringify(obj));
  }
  const deny=()=>send(403,{error:'当前账号无权查看'});
  try{
   const user=Object.keys(keys).find(id=>req.headers.authorization==='Bearer '+keys[id]);
   if(!user)return deny();
   const url=new URL(req.url,'http://127.0.0.1'),path=url.pathname;
   const scan=req.method==='POST'&&path===base+'/scans';
   if(scan&&user!=='mini')return deny();
   if(!scan&&req.method!=='GET')return send(405,{});
   let code='';
   if(scan)for await(const data of req){code+=data;if(code.length>512)return send(413,{})}
   const now=Date.now();
   const [d]=await query(`SELECT d.device_id,d.device_name,d.model_id,d.region_status,
    b.binding_id,b.station,b.channel_id,d.scan_token
    FROM devices d JOIN module_bindings b USING(device_id,model_id)
    JOIN acquisition_plans a USING(device_id,binding_id)
    WHERE d.device_id=$1 AND b.binding_id=$2 AND a.mode='replay' AND b.unbound_at IS NULL
    AND b.station=1 AND b.channel_id='G301-1' AND d.model_id='ISF100B' AND d.lifecycle='pilot'
    AND EXISTS(SELECT FROM users WHERE user_id=$3 AND status='active')`,[motor,binding,user]);
   if(!d)return deny();
   if(scan){
    if(code.trim()!==d.scan_token)return send(404,{error:'未识别该联调码'});
    await query(`WITH added AS (
     INSERT INTO user_devices(relation_id,user_id,device_id,source,valid_from)
     VALUES($1,'mini',$2,'scan',$3) ON CONFLICT DO NOTHING RETURNING device_id)
     INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,before_after,occurred_at,source_node)
     SELECT 'mini','扫码查看','pilot',device_id,'仅回放状态',$3,'replay' FROM added`,[randomUUID(),motor,now]);
    return send(200,{device_id:motor,...replay});
   }
   delete d.scan_token;
   const mini=user==='mini';
   const [grant]=await query(`SELECT p.can_view,p.can_history,r.permission_codes FROM user_devices u
    JOIN user_roles ur ON ur.user_id=u.user_id AND ur.scope=u.device_id AND ur.revoked_at IS NULL
    JOIN roles r ON r.role_id=ur.role_id AND r.status='active'
    LEFT JOIN device_permissions p ON p.device_id=u.device_id AND p.user_id=u.user_id AND p.revoked_at IS NULL
     AND p.valid_from<=$3 AND (p.valid_to IS NULL OR p.valid_to>$3)
    WHERE u.user_id=$1 AND u.device_id=$2 AND u.status='active' AND u.source=$4 AND ur.role_id=$1
     AND u.valid_from<=$3 AND (u.valid_to IS NULL OR u.valid_to>$3)`,[user,motor,now,mini?'scan':'staff']);
   const view=!!grant&&(mini||grant.can_view===1);
   const codes=view&&!mini?JSON.parse(grant.permission_codes):[];
   const access={view,history:codes.includes('history')&&grant.can_history===1,audit:codes.includes('audit')};
   if([base+'/overview',base+'/devices',base+'/me/devices'].includes(path)){
    const metrics=view?await query(`SELECT metric_code AS id,metric_name AS name,unit,verified=1 AS verified,map_version
     FROM model_metrics WHERE model_id=$1 AND map_version=1 ORDER BY source_address`,[d.model_id]):[];
    const devices=view?[mini?{device_id:motor,device_name:d.device_name}:d]:[];
    return send(200,{user,devices,access,metrics,...replay});
   }
   if(!view)return deny();
   if(path===device+'/state'){
    const [row]=await query(`SELECT "values"::json,field_times::json AS times,revision,
     last_seen_at::float8 AS received,measured_at::float8 AS measured,quality,connection_state
     FROM device_states WHERE device_id=$1 AND binding_id=$2`,[motor,binding]);
    return send(200,row?{device_id:motor,...row,...replay}:null);
   }
   if(path===device+'/trend'){
    if(!access.history)return deny();
    const metric=url.searchParams.get('metric')||'bus',sec=Number(url.searchParams.get('sec')||30);
    if(![30,180].includes(sec)||!['bus','out','hz','current','rpm'].includes(metric))return send(400,{});
    const rows=await query(`SELECT bucket_at::float8 AS bucket_at,min_value,max_value,avg_value,sample_count
     FROM telemetry_rollups WHERE device_id=$1 AND segment_id=$2 AND resolution_sec=$3 AND metric_code=$4
     ORDER BY telemetry_rollups.bucket_at DESC LIMIT 120`,[motor,binding,sec,metric]);
    return send(200,rows.reverse());
   }
   if(path===base+'/audit'){
    if(!access.audit)return deny();
    return send(200,await query('SELECT actor_id,action,entity_id,occurred_at::float8 AS occurred_at FROM audit_logs ORDER BY audit_id DESC LIMIT 10'));
   }
   send(404,{});
  }catch(e){console.error(e.code||e.name);send(503,{error:'回放服务不可用'})}
 });
 server.requestTimeout=10000;
 server.on('close',()=>pool.end());
 return {keys,server};
}
if(require.main===module){
 const {server,keys}=create('hainan_replay');
 server.listen(3000,'127.0.0.1',()=>fs.writeFileSync('/run/hainan-api/keys.json',JSON.stringify(keys),{mode:0o600}));
}
module.exports={create};
