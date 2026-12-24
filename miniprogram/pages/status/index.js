const {origin,fixtures}=require('../../config')
const {present,replay}=require('../../status')
Page({
 data:{simulation:!origin&&!!fixtures,offline:!origin,history:false,selected:false,reading:null,message:'',loading:false},
 onShow(){this.visible=true;if(this.data.history)this.preview();else if(this.code)this.refresh()},
 onHide(){this.visible=false;this.stop();this.setData({reading:null,loading:false})},
 onUnload(){this.visible=false;this.stop()},
 stop(){
  this.version=(this.version||0)+1
  clearTimeout(this.poll)
  clearTimeout(this.expiry);clearTimeout(this.faultExpiry)
  if(this.task){this.task.abort();this.task=null}
 },
 scan(){
  this.stop()
  this.code=''
  this.setData({selected:false,history:false,reading:null,message:'',loading:false,registered:false,device:''})
  wx.scanCode({onlyFromCamera:true,scanType:['qrCode'],
   success:({result})=>this.select(result),
   fail:e=>this.setData({message:/cancel/.test(e.errMsg)?'已取消扫码':'扫码失败，请检查相机权限'})})
 },
 preview(){
  if(origin||fixtures||(this.data.selected&&!this.data.history))return
  this.code=''
  this.setData({selected:true,history:true,reading:present(replay,true),message:''})
 },
 select(code){
  if(typeof code!=='string'||(code!=='PILOT-301'&&!/^HN1-[a-f0-9]{32}$/.test(code))){this.setData({message:'无法识别该设备码'});return}
  this.setData({registered:code!=='PILOT-301'})
  if(!origin&&fixtures){
   const sample=fixtures.find(r=>r.scan_code===code)
   if(!sample){this.setData({message:'离线样本中没有该设备'});return}
   this.code=code
   this.setData({selected:true,message:''})
   this.refresh()
   return
  }
  if(!origin){this.setData({selected:true,message:'已识别设备码，云端尚未接通'});return}
  this.code=code
  this.setData({selected:true,message:''})
  if(this.visible)this.refresh()
 },
 refresh(){
  if(!this.code||!this.visible||this.data.loading)return
  clearTimeout(this.poll)
  if(!origin&&fixtures){
   const row=fixtures.find(r=>r.scan_code===this.code)
   const now=Date.now()
   const reading=present({...row,received:now,server_time:now,faults:(row.faults||[]).map(f=>({...f,seen:now}))},false,row.device_id,true)
   this.setData({device:row.device_id,reading})
   return
  }
  if(!/^https:\/\/[a-z0-9.-]+$/i.test(origin)){this.setData({message:'请核对服务地址'});return}
  const version=this.version,started=Date.now()
  this.setData({loading:true,message:''})
  const finish=(reading,message,retry=true)=>{
   if(this.version!==version||!this.visible)return
   clearTimeout(this.expiry);clearTimeout(this.faultExpiry)
   this.task=null
   if(reading&&reading.faultTTL){
    const left=reading.faultTTL-(Date.now()-started)
    if(left<=0)reading.faults=[]
    else this.faultExpiry=setTimeout(()=>{
     if(this.version===version&&this.data.reading)this.setData({reading:{...this.data.reading,faults:[]}})
    },left)
   }
   this.setData({reading,message,loading:false})
   if(retry)this.poll=setTimeout(()=>this.refresh(),5000)
   if(reading&&reading.ttl){
    this.expiry=setTimeout(()=>{
     if(this.version===version)this.setData({reading:{...reading,bus:'—',output:'—',title:'电压已过期',faults:this.data.reading?.faults||[]}})
    },Math.max(0,reading.ttl-(Date.now()-started)))
   }
  }
  this.task=wx.request({url:origin+'/api/v1/mini/state',method:'POST',header:{'content-type':'text/plain'},
   data:this.code,timeout:4000,
   success:({statusCode,data})=>{
    if([401,403,404].includes(statusCode)){
     if(this.version===version)this.code=''
     return finish(null,'设备码无效或权限已失效，请重新扫码',false)
    }
    if(statusCode!==200)return finish(null,'服务暂不可用')
    try{
     if(this.version!==version)return
     if((data.scan_code!==this.code&&!(this.code==='PILOT-301'&&data.scan_code===undefined))||
        typeof data.device_id!=='string'||!/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(data.device_id)||
        (data.device_id==='C-301')!==!this.data.registered||
        (this.data.device&&this.data.device!==data.device_id))throw Error()
     if(data.status==='unlinked'){
      if(data.source!=='registry'||data.verified!==false||data.received!==null||data.measured!==null||
         !data.values||Object.keys(data.values).length)throw Error()
      this.setData({device:data.device_id})
      return finish(null,'已建档，尚未接入采集')
     }
     const reading=present(data,false,data.device_id)
     this.setData({device:data.device_id})
     if(reading.ttl&&reading.ttl<=Date.now()-started)Object.assign(reading,{ttl:0,bus:'—',output:'—',title:'电压已过期'})
     finish(reading,'')
    }catch{finish(null,'读数无法核实')}
   },
   fail:()=>finish(null,'网络中断，正在重试')
  })
 }
})
