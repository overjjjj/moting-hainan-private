'use strict';
// Input must already have a confirmed register context. Never infer it from reply length.
const word=n=>Number.isInteger(n)&&n>=0&&n<=65535;
const hex=n=>n.toString(16).toUpperCase().padStart(4,'0');
function decode(book,route,s){
 const {vendor,model,revision}=route;
 let {address,raw,status}=s;
 const base={vendor,model,address,seen:s.seen};
 const lookup=()=>book.find(c=>c.revision===revision&&c.address===address&&c.code===hex(raw)&&c.extra?.review!=='待核实');
 if(vendor==='B'){
  if(address!=='2821'||!word(status))throw Error('B requires paired 2820 status');
  if(!(status&128))return {...base,address:'2821',status,code:'bit7=0',title:'无报警',kind:'clear',page:18};
  if(!word(raw))throw Error('missing alarm word');
  const exact=lookup();
  if(exact)return {...base,status,raw,code:hex(raw),title:exact.title,kind:'alarm',page:exact.page};
  const type=raw>>8;
  const category=['通用功能报警','轴控制报警'][type]||'报警类型待核实';
  return {...base,status,raw,code:hex(raw),title:category+' · 编号待核实',kind:'unknown',page:19};
 }
 if(!['A','C'].includes(vendor)||!['8000','8001'].includes(address)||!word(raw))throw Error('invalid fault context');
 const code=hex(raw);
 const entry=lookup();
 const known=entry&&entry.title!=='保留';
 const title=known?entry.title:entry?'保留码，含义待核实':'未收录，含义待核实';
 return {...base,raw,code,title,kind:!known?'unknown':raw===0?'clear':'alarm',page:entry?.page};
}
async function record(db,s){
 if(!Number.isSafeInteger(s.seen)||s.seen<=0||s.seen>Date.now())throw Error('invalid time');
 await db.query('BEGIN');
 try{
  await db.query('SELECT pg_advisory_xact_lock(301,1216)');
  const r=(await db.query('SELECT * FROM registry.fault_routes WHERE binding_id=$1 AND id=$2 AND revision=$3',[s.binding,s.id,s.revision])).rows[0];
  if(!r)throw Error('unconfirmed binding or profile');
  const book=(await db.query('SELECT * FROM registry.fault_book WHERE revision=$1',[s.revision])).rows;
  const report=decode(book,r,s);
  const key=[s.binding,s.source,s.revision,s.address];
  const saved=await db.query(`INSERT INTO registry.fault_state AS old VALUES($1,$2,$3,$4,$5,$6)
   ON CONFLICT(binding_id,source,revision,address) DO UPDATE SET seen=excluded.seen,report=excluded.report
   WHERE excluded.seen>old.seen RETURNING seen`,[...key,s.seen,JSON.stringify(report)]);
  if(!saved.rows.length){await db.query('ROLLBACK');return false}
  if(report.kind==='clear'){
   await db.query(`UPDATE registry.alarms SET recovered=$5 WHERE binding_id=$1 AND source=$2 AND revision=$3
    AND address=$4 AND recovered IS NULL`,[...key,s.seen]);
  }else{
   const snapshot={gateway:r.gateway,station:r.station,location:r.location,port:r.port};
   const sample=await db.query(`SELECT received,bus_raw,out_raw FROM voltage_samples WHERE binding_id=$1 AND source=$2
    AND received BETWEEN $3::bigint-29999 AND $3 ORDER BY received DESC,sample_id DESC LIMIT 1`,[s.binding,s.source,s.seen]);
   snapshot.voltage=sample.rows[0]||null;
   await db.query(`INSERT INTO registry.alarms AS a(binding_id,source,revision,address,code,motor,started,last_seen,report,snapshot)
    VALUES($1,$2,$3,$4,$5,$6,$7,$7,$8,$9)
    ON CONFLICT(binding_id,source,revision,address,code) WHERE recovered IS NULL
    DO UPDATE SET last_seen=excluded.last_seen,hits=a.hits+1`,
    [...key,report.code,s.id,s.seen,JSON.stringify(report),JSON.stringify(snapshot)]);
  }
  await db.query('COMMIT');return true;
 }catch(e){await db.query('ROLLBACK');throw e}
}
module.exports={decode,record};
