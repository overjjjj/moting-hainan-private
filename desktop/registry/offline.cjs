'use strict';
const fs=require('node:fs'),path=require('node:path');
const {changes,identity,BookError}=require('./book.cjs');
module.exports=function offline(dir,seed,request){
 const file=path.join(dir,'fault-library.json');
 try{
  const state=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{book:seed.book,history:[]};
  if(request.action==='book'){
   const edits=changes(state.book,request.data);
   const rows=new Map(state.book.map(r=>[identity(r),r]));
   for(const e of edits)rows.set(e.id,e.after);
   state.book=[...rows.values()].sort((a,b)=>identity(a).localeCompare(identity(b)));
   state.history.push({time:new Date().toISOString(),edits});
   fs.mkdirSync(dir,{recursive:true});
   fs.writeFileSync(file+'.tmp',JSON.stringify(state),{flush:true});
   if(fs.existsSync(file))fs.copyFileSync(file,file+'.bak');
   fs.renameSync(file+'.tmp',file);
  }else if(request.action!=='list')return {ok:false,error:'模拟设备只读'};
  return {ok:true,data:{...seed,book:state.book,simulation:true}};
 }catch(e){return {ok:false,error:e instanceof BookError?e.message:'本地知识库读写失败，请检查文件或备份。'}}
};
