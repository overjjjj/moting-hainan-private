'use strict';
const {voltages}=require('./frames.cjs');

// Freeze the subscription generation. A replaced binding cannot inherit queued packets.
async function routes(db){
 const {rows}=await db.query('SELECT * FROM registry.routes WHERE binding_id IS NOT NULL');
 const map=new Map();
 for(const r of rows){
  if(!r.topic||/[+#\s\x00-\x1f]/.test(r.topic))throw Error('invalid topic');
  if(!map.has(r.topic))map.set(r.topic,new Map());
  const stations=map.get(r.topic);
  if(stations.has(r.station))throw Error('ambiguous route');
  stations.set(r.station,r.binding_id);
 }
 return map;
}
async function ingest(db,map,source,line,received){
 const split=line.lastIndexOf(' '),topic=line.slice(0,split),hex=line.slice(split+1);
 const station=parseInt(hex.slice(0,2),16);
 const binding=map.get(topic)?.get(station);
 if(!binding||split<1)return 0;
 let readings;
 try{readings=voltages(hex,station)}catch{return 0}
 if(!readings.length)return 0;
 return save(db,source,received,readings,binding,topic,station);
}
async function save(db,source,received,readings,binding,topic,station){
 const saved=await db.query(`INSERT INTO voltage_samples(binding_id,source,received,bus_raw,out_raw)
 SELECT r.binding_id,$2,$3,($4::int[][])[i][1],($4::int[][])[i][2]
 FROM registry.routes r CROSS JOIN generate_subscripts($4::int[][],1) i
 WHERE r.binding_id=$1 AND r.topic=$5 AND r.station=$6 ORDER BY i`,
 [binding,source,received,readings,topic,station]);
 return saved.rowCount??saved.affectedRows;
}
async function states(db,source,code=null){
 const {rows}=await db.query(`SELECT r.*,f.reports,s.received,s.bus_raw,s.out_raw
 FROM registry.routes r LEFT JOIN registry.current_faults f ON r.binding_id=f.binding_id AND f.source=$1
 LEFT JOIN LATERAL (
 SELECT received,bus_raw,out_raw FROM voltage_samples
 WHERE binding_id=r.binding_id AND source=$1 ORDER BY received DESC,sample_id DESC LIMIT 1
 ) s ON true WHERE ($2::text IS NULL OR r.code=$2) ORDER BY r.id`,[source,code]);
 const now=Date.now();
 return rows.map(r=>{
  const received=r.received===null?null:Number(r.received);
  const fresh=received!==null&&received<=now&&now-received<30000;
  const packet={device_id:r.id,scan_code:r.code,source:r.binding_id?source:'registry',
   verified:false,measured:null,received,server_time:now,
   status:!r.binding_id?'unlinked':received===null?'waiting':fresh?'unverified':'stale',
   values:fresh?{bus:r.bus_raw/10,out:r.out_raw}:{}};
  packet.faults=(r.reports||[]).filter(f=>f.seen<=now&&now-f.seen<30000);
  if(code===null)Object.assign(packet,{binding:r.binding_id,gateway:r.gateway,station:r.station});
  return packet;
 });
}
function mini(db,source){
 return require('node:http').createServer(async(req,res)=>{
  const send=(status,obj)=>{
   res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
   res.end(JSON.stringify(obj));
  };
  if(req.method!=='POST'||req.url!=='/api/v1/mini/state')return send(404,{});
  try{
   let code='';
   for await(const chunk of req){code+=chunk;if(code.length>64)return send(413,{})}
   if(!/^(PILOT-301|HN1-[a-f0-9]{32})$/.test(code))return send(404,{});
   const [packet]=await states(db,source,code);
   return packet?send(200,packet):send(404,{});
  }catch{send(503,{})}
 });
}
module.exports={routes,ingest,states,mini,save};
