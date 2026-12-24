const replay={
 device_id:'C-301',source:'replay',received:1797248328541,
 values:{bus:509.9,out:0,hz:0,current:0,rpm:0,state:3,fault:99}
}
function time(ms){
 if(!Number.isSafeInteger(ms)||ms<=0)return '暂无'
 return new Date(ms+8*3600000).toISOString().slice(0,19).replace('T',' ')
}
function present(data,history,id='C-301',simulation=false){
 if(!data||data.device_id!==(history?'C-301':id)||data.source!==(history?'replay':simulation?'local-test':'public-mqtt'))throw Error('来源不匹配')
 const {received,server_time:now,values:v,status}=data
 const faults=[]
 let faultTTL=0
 if(!history)for(const f of data.faults||[]){
  const age=now-f.seen
  if(!Number.isSafeInteger(f.seen)||age<0||age>=30000)continue
  const label=f.address==='8001'?'通信':f.address==='2821'?'报警':'驱动'
  const raw=f.code==='0063'?'（99）':''
  const title=f.kind==='clear'?(label==='通信'?'通信无异常':label==='驱动'?'驱动无故障':'无报警'):f.title
  const address=f.vendor==='B'&&f.kind==='clear'?'2820':f.address
  faults.push({address,kind:f.kind,title,detail:f.vendor+'厂 '+f.model+' · '+label+' '+address+'H · '+f.code+raw})
  faultTTL=Math.min(faultTTL||30000,30000-age)
 }
 const base={stamp:time(received),bus:'—',output:'—',rows:[],ttl:0,faults,faultTTL}
 if(!history){
  if(data.verified!==false||!Number.isSafeInteger(now))throw Error('无效来源')
  if(status==='waiting'&&received===null)return {...base,title:'等待电压上报'}
  if(!Number.isSafeInteger(received)||received<=0||received>now)throw Error('时间异常')
  if(status==='stale'||now-received>=30000)return {...base,title:'数据已过期'}
  if(status!=='unverified')throw Error('状态异常')
 }
 if(!v||!Number.isFinite(v.bus)||v.bus<0||v.bus>6553.5||!Number.isInteger(v.out)||v.out<0||v.out>65535)throw Error('读数异常')
 return {...base,title:history?'历史回放':simulation?'离线模拟电压':'收到电压，来源待核实',bus:v.bus.toFixed(1),output:String(v.out),
  ttl:history?0:30000-(now-received),
  rows:history?[['运行频率',v.hz+' 原值'],['输出电流',v.current+' 原值'],['运行转速',v.rpm+' 原值'],
   ['运行状态',({1:'正转',2:'反转',3:'停机'})[v.state]||String(v.state)],['故障代码',v.fault+'，待核实']].map(([label,value])=>({label,value})):[]}
}
module.exports={present,replay}
