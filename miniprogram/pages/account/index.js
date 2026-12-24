const access=require('../../access')
Page({
 data:{logged:false,message:''},
 onShow(){this.setData({logged:access.logged(),message:''})},
 async login(e){
  try{await access.request({op:'login',...e.detail.value});this.onShow();wx.switchTab({url:'/pages/devices/index'})}
  catch(err){this.setData({message:err.message})}
 },
 logout(){access.logout();this.onShow()}
})
