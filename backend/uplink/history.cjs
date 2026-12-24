const http=require('node:http');

async function trend(db,source,metric,seconds,now,id='C-301'){
 if(!['bus','out'].includes(metric)||![30,180].includes(seconds))throw RangeError('invalid trend');
 const width=seconds*1000,from=now-now%width-119*width;
 const {rows}=await db.query(`SELECT bucket::float8 bucket_at,min(v) min_value,max(v) max_value,
  avg(v) avg_value,count(*)::int sample_count FROM (
   SELECT received-received%$2::bigint bucket,
    CASE WHEN $3='bus' THEN bus_raw/10.0::float8 ELSE out_raw::float8 END v
   FROM voltage_samples WHERE source=$1 AND binding_id=(SELECT binding_id FROM registry.routes WHERE id=$6) AND received BETWEEN $4 AND $5
  ) samples GROUP BY bucket ORDER BY bucket`,[source,width,metric,from,now,id]);
 return {device_id:id,source,verified:false,time_source:'received',metric,
  unit:metric==='bus'?'V':'原值',resolution_sec:seconds,from,server_time:now,buckets:rows};
}

// This listener is only reachable through the service user's private runtime directory.
function operator(db,source){
 return http.createServer(async(req,res)=>{
  const send=(status,body)=>{
   res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
   res.end(JSON.stringify(body));
  };
  try{
   const {pathname,searchParams}=new URL(req.url,'http://localhost');
   if(req.method==='GET'&&pathname==='/api/v1/fleet')return send(200,await require('./routes.cjs').states(db,source));
   const match=/^\/api\/v1\/devices\/([A-Z0-9_-]{1,40})\/trend$/.exec(pathname);
   if(req.method!=='GET'||!match)return send(404,{});
   const metric=searchParams.get('metric')??'bus',sec=Number(searchParams.get('sec')??30);
   send(200,await trend(db,source,metric,sec,Date.now(),match[1]));
  }catch(err){send(err instanceof RangeError||err.code==='ERR_INVALID_URL'?400:503,{})}
 });
}
module.exports={trend,operator};
