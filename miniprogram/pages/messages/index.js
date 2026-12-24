const {request}=require('../../access')
Page({
 data:{rows:[],message:''},
 async onShow(){
  this.visible=true
  try{
   const devices=await request()
   if(this.visible)this.setData({rows:devices.reduce((list,d)=>list.concat(d.notices.map(n=>({...n,name:d.name}))),[]),message:''})
  }catch(err){if(this.visible)this.setData({rows:[],message:err.message})}
 },
 onHide(){this.visible=false;this.setData({rows:[]})}
})
