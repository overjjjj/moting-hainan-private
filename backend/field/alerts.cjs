'use strict';
function alerts(db){
 db.exec('CREATE TABLE IF NOT EXISTS seen_alerts(member TEXT,event TEXT,at INTEGER,PRIMARY KEY(member,event))');
 function list(id,events){
  const notices=[];
  let active;
  const rows=db.prepare("SELECT ver,body FROM audit WHERE job=? AND op IN ('read','refreshSite') ORDER BY ver").all(id);
  for(const row of rows){
   const r=JSON.parse(row.body).reading;
   if(!r?.fault)continue;
   if(r.fault.kind==='clear'){
    if(active)notices.push({event:active.uid,uid:active.uid+'-clear',at:r.time,text:'驱动器故障已清除'});
    active=null;
   }else if(!active||active.code!==r.fault.code){
    const uid='fault-'+row.ver;
    notices.push({event:uid,uid,at:r.time,text:'驱动器 '+r.fault.code+'　'+r.fault.title});
    active={code:r.fault.code,uid};
   }
  }
  for(const e of events){
   notices.push({event:e.id,uid:e.id,at:e.opened,text:'越界报警'});
   if(e.recovered)notices.push({event:e.id,uid:e.id+'-back',at:e.recovered,text:'已返回围栏内'});
  }
  return notices.sort((a,b)=>b.at-a.at);
 }
 function inbox(g,events){
  const seen=new Set(db.prepare('SELECT event FROM seen_alerts WHERE member=?').all(g.id).map(r=>r.event));
  const start=db.prepare("SELECT json_extract(entry,'$.at') AS at FROM evidence WHERE job=? AND json_extract(entry,'$.kind')='grant' AND json_extract(entry,'$.uid')=?").get(g.job,g.id);
  return list(g.job,events).filter(e=>start&&e.at>=start.at).map(e=>({...e,read:seen.has(e.uid)}));
 }
 function mark(g,uid){db.prepare('INSERT OR IGNORE INTO seen_alerts VALUES(?,?,?)').run(g.id,uid,Date.now())}
 return {list,inbox,mark};
}
module.exports={alerts};
