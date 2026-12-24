const config=require('./config')
let key=''
function request(data={}){
 const session=key
 return new Promise((resolve,reject)=>{
  if(!/^https:\/\//.test(config.origin))return reject(Error('授权服务未接入'))
  if(!session&&data.op!=='login')return reject(Error('请在我的页面登录'))
  wx.request({url:config.origin+'/access',method:'POST',timeout:5000,data,
   header:{Authorization:'Bearer '+session},
   success:r=>{
    if(key!==session||r.statusCode!==200){
     if(key===session&&r.statusCode===403)key=''
     return reject(Error('授权无效或已过期'))
    }
    if(data.op==='login')key=r.data.key
    resolve(r.data)
   },fail:()=>reject(Error('服务连接失败'))})
 })
}
module.exports={request,logged:()=>!!key,logout(){request({op:'logout'}).catch(()=>{});key=''}}
