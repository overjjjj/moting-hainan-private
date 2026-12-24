const {request}=require('../../access')
const stamp=t=>new Date(t+28800000).toISOString().slice(0,16).replace('T',' ')
const value=a=>a.kwh==null?a.status||a.reason:(a.complete===false?'已计 ':'')+a.kwh.toFixed(3)+' 度'
const emptyReport={items:[],rows:[],average:'',cutoff:'',message:''}
Page({
 data:{devices:[],id:'',message:'',method:0,methods:['自动','实测','功率积分','估算','参考估算'],periods:['日','自然周','月','年'],period:0,date:'',items:[],rows:[]},
 onShow(){this.visible=true;this.refresh()},
 onHide(){this.visible=false;clearTimeout(this.timer);this.setData({devices:[],id:'',items:[],rows:[],title:'',average:'',cutoff:''})},
 onUnload(){this.onHide()},
 choose(e){this.setData({id:e.currentTarget.dataset.id,title:e.currentTarget.dataset.name,...emptyReport,date:'',method:0,period:0});return this.refresh()},
 change(e){this.setData({...emptyReport,[e.currentTarget.dataset.key]:e.detail.value});return this.refresh()},
 async refresh(){
  clearTimeout(this.timer)
  const ticket=this.ticket=(this.ticket||0)+1
  const {id,period,date}=this.data
  const current=()=>this.visible&&ticket===this.ticket
  try{
   if(!id){
    const list=await request()
    if(current())this.setData({devices:list.filter(d=>!d.paired).map(d=>({id:d.id,name:d.name})),message:''})
   }else{
    const r=await request({op:'energy',id,method:this.data.methods[this.data.method],period:['day','week','month','year'][period],date})
    if(!current())return
    const peak=Math.max(1,...r.rows.map(a=>a.wh||0))
    const items=[['选定周期','selected'],['今日','today'],['近 24 小时','last24'],['昨日','yesterday'],['本周','week'],['上周','lastWeek'],['本月','month'],['本年','year'],['累计','cumulative']].map(([name,k])=>({
     name,amount:value(r[k]),source:r[k].label+(r[k].label.startsWith('混合')&&r[k].measured!=null?'　实测 '+r[k].measured.toFixed(3)+' 度':''),coverage:r[k].valid+'/'+r[k].expected+' 小时'+(k==='last24'&&r[k].complete?'　平均 '+r[k].average.toFixed(3)+' 度/小时':'')}))
    const a=r.selected
    this.setData({message:'',items,cutoff:stamp(r.cutoff),average:a.complete?a.average.toFixed(3)+' 度/小时':a.valid?'不完整，有效时段 '+a.effective.toFixed(3)+' 度/小时':a.status,
     rows:r.rows.map(b=>({label:stamp(b.begin),amount:value(b)+' '+(b.method||b.label||''),percent:b.wh==null?null:b.wh/peak*100}))})
   }
  }catch(err){if(current())this.setData({devices:[],items:[],rows:[],message:err.message,average:'',cutoff:''})}
  if(current())this.timer=setTimeout(()=>this.refresh(),5000)
 }
})
