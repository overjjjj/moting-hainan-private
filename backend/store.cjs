const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),path=require('node:path');
const {metrics}=require('./isf.cjs');
const motor='C-301',binding='pilot-301';
function open(file,source){
 if(!['replay','assistant'].includes(source))throw Error('未知来源');
 const db=new DatabaseSync(file);
 const run=(q,...v)=>db.prepare(q).run(...v),one=(q,...v)=>db.prepare(q).get(...v),all=(q,...v)=>db.prepare(q).all(...v);
 function tx(fn){
  db.exec('BEGIN IMMEDIATE');
  try{const result=fn();db.exec('COMMIT');return result}
  catch(e){db.exec('ROLLBACK');throw e}
 }
 db.exec(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
 const plan=one('SELECT mode FROM acquisition_plans WHERE device_id=?',motor);
 if(plan&&plan.mode!==source){db.close();throw Error('请分库保存不同来源')}
 if(!plan)tx(()=>{
  run("INSERT INTO device_models(model_id,manufacturer,model_name,protocol_version) VALUES('ISF100B','C厂','ISF100B','Modbus RTU')");
  for(const [key,name,addr,unit,scale] of metrics)
   run("INSERT INTO model_metrics VALUES('ISF100B',?,?,?,?,?,'word',?,1)",key,name,unit||'原值',scale??null,addr,Number(!!scale||key==='state'));
  run("INSERT INTO devices(device_id,device_name,model_id,scan_token) VALUES(?,'联调电机','ISF100B','PILOT-301')",motor);
  run("INSERT INTO gateways(gateway_id) VALUES('G301')");
  run("INSERT INTO gateway_channels(channel_id,gateway_id,port_no) VALUES('G301-1','G301',1)");
  run("INSERT INTO module_bindings VALUES(?,?,'ISF100B',NULL,'G301-1',1,'auto',0,NULL)",binding,motor);
  run("INSERT INTO acquisition_plans VALUES(?,NULL,?,1,NULL,'passive',?,?)",motor,JSON.stringify(metrics.map(m=>m[0])),binding,source);
  for(const [id,name,codes] of [['monitor','监控值班',['history']],['admin','管理人员',['history','audit']],['mini','扫码用户',[]]]){
   run('INSERT INTO users(user_id,name) VALUES(?,?)',id,name);
   run('INSERT INTO roles(role_id,role_name,permission_codes) VALUES(?,?,?)',id,name,JSON.stringify(codes));
   run("INSERT INTO user_roles VALUES(?,?,?,'pilot',NULL)",id,id,motor);
   if(id!=='mini'){
    run("INSERT INTO user_devices(relation_id,user_id,device_id,source,valid_from) VALUES(?,?,?,'staff',0)",id,id,motor);
    grant(id,1,true);
   }
  }
 });
 function grant(user,version,view){
  const key=user+'/'+motor,change=key+'/'+version,now=Date.now();
  if(one('SELECT 1 FROM sync_receipts WHERE change_id=?',change))return;
  const old=one('SELECT version FROM device_permissions WHERE permission_id=?',key)?.version||0;
  const apply=version>old;
  run("INSERT INTO sync_changes VALUES(?,'access',?,?,?,'processed',0)",change,key,version,JSON.stringify({view}));
  if(apply)run('INSERT INTO device_permissions(permission_id,user_id,device_id,can_view,can_history,version) VALUES(?,?,?,?,?,?) ON CONFLICT(permission_id) DO UPDATE SET can_view=excluded.can_view,can_history=excluded.can_history,version=excluded.version,revoked_at=NULL',key,user,motor,+view,+view,version);
  run("INSERT INTO sync_receipts VALUES(?,'access',?,?,?,?,?)",change,key,Math.max(old,version),apply?'applied':'stale',now,now);
  audit('local','权限同步',key,apply?'已应用':'忽略旧版本');
 }
 function audit(actor,action,id,detail){
  run("INSERT INTO audit_logs VALUES(NULL,?,?,'pilot',?,?,?,'local')",actor,action,id,detail,Date.now());
 }
 function scan(user,code){
  return tx(()=>{
   const d=one("SELECT device_id FROM devices WHERE scan_token=? AND lifecycle='pilot'",code);
   if(!d)return false;
   const result=run("INSERT OR IGNORE INTO user_devices(relation_id,user_id,device_id,source,valid_from) VALUES(?,?,?,'scan',?)",crypto.randomUUID(),user,d.device_id,Date.now());
   if(result.changes)audit(user,'扫码查看',d.device_id,'仅最近状态');
   return true;
  });
 }
 function access(user,id,synced=true){
  const now=Date.now();
  const r=one(`SELECT max(source='scan') scanned,max(source='staff') staff FROM user_devices JOIN users USING(user_id)
   WHERE user_id=? AND device_id=? AND users.status='active' AND user_devices.status='active'
   AND valid_from<=? AND (valid_to IS NULL OR valid_to>?)`,user,id,now,now);
  const p=one('SELECT * FROM device_permissions WHERE user_id=? AND device_id=? AND revoked_at IS NULL AND valid_from<=? AND (valid_to IS NULL OR valid_to>?)',user,id,now,now);
  const staff=!!(synced&&r.staff&&p?.can_view);
  const codes=all("SELECT permission_codes FROM user_roles JOIN roles USING(role_id) WHERE user_id=? AND scope=? AND revoked_at IS NULL AND status='active'",user,id).flatMap(row=>JSON.parse(row.permission_codes));
  return {view:!!r.scanned||staff,history:staff&&!!p.can_history&&codes.includes('history'),audit:staff&&codes.includes('audit')};
 }
 function ingest(rows){
  return tx(()=>{
   if(!one("SELECT 1 FROM module_bindings WHERE binding_id=? AND device_id=? AND model_id='ISF100B' AND station=1 AND channel_id='G301-1' AND unbound_at IS NULL",binding,motor))throw Error('联调绑定已改变');
   let added=0;
   for(const {time,values:v} of rows){
    // The file contains PC receive time only. Keys are local import identities.
    const boot=source+'-import-'+Object.keys(v).length,raw=JSON.stringify(v);
    const inserted=run(`INSERT INTO telemetry_samples VALUES(?,?,?,NULL,?,?,'receive-only',?,'pc',1,NULL) ON CONFLICT(binding_id,boot_id,seq) DO NOTHING`,motor,boot,time,time,raw,binding);
    if(!inserted.changes){
     if(one('SELECT "values" val FROM telemetry_samples WHERE binding_id=? AND boot_id=? AND seq=?',binding,boot,time).val!==raw)throw Error('相同接收时间数据冲突');
     continue;
    }
    added++;
    const old=one('SELECT * FROM device_states WHERE device_id=? AND binding_id=?',motor,binding);
    const values=JSON.parse(old?.values||'{}'),times=JSON.parse(old?.field_times||'{}');
    for(const [k,num] of Object.entries(v)){
     if(time>(times[k]||0)){values[k]=num;times[k]=time}
     if(k==='fault'||k==='state')continue;
     for(const sec of [30,180]){
      const bucket=time-time%(sec*1000);
      run(`INSERT INTO telemetry_rollups VALUES(?,?,?,?,?,?,?,1,NULL,?,?)
       ON CONFLICT DO UPDATE SET min_value=min(min_value,excluded.min_value),max_value=max(max_value,excluded.max_value),
       avg_value=(value_sum+excluded.value_sum)*1.0/(sample_count+1),sample_count=sample_count+1,value_sum=value_sum+excluded.value_sum`,
       motor,k,bucket,sec,num,num,num,binding,num);
     }
    }
    const latest=time>=(old?.last_seen_at||0),rev=(old?.revision||0)+1;
    run(`INSERT OR REPLACE INTO device_states VALUES(?,?,?,NULL,?,?,?,'unknown','receive-only',?,?,?,?)`,
     motor,latest?boot:old.last_boot_id,latest?time:old.last_seq,Math.max(time,old?.last_seen_at||0),JSON.stringify(values),values.state??null,binding,rev,JSON.stringify(times),values.fault??null);
    run("INSERT INTO outbox_events(event_id,entity_id,event_type,version,payload,due_at,status) VALUES(?,?,'state',?,? ,?,'pending')",crypto.randomUUID(),motor,rev,JSON.stringify({binding}),Date.now());
   }
   return added;
  });
 }
 return {db,one,all,ingest,scan,access,grant:(...args)=>tx(()=>grant(...args))};
}
module.exports={open,motor,binding};
