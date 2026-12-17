'use strict';
const $=id=>document.getElementById(id),esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const field=(name,label,value='',type='text',extra='')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></label>';
const pick=(name,label,items,value)=>'<label>'+label+'<select name="'+name+'">'+items.map(([id,title])=>'<option value="'+esc(id)+'" '+(id===value?'selected':'')+'>'+esc(title)+'</option>').join('')+'</select></label>';
const option=v=>[v,v],heading=(title,note)=>'<h2>'+esc(title)+'</h2><p>'+esc(note)+'</p>';
const button=(name,label)=>'<button type="button" id="'+name+'">'+label+'</button>';
const submit=(label,extra)=>'<div class="actions"><button class="solid" type="submit">'+label+'</button>'+extra+'</div>';
const notice=s=>{$('notice').textContent=s};
let db,serial=0,dirty=false;
const go=()=>{if(!dirty||confirm('放弃未保存修改？')){dirty=false;notice('');showBook({})}};
window.registry={preview:(_,items,mode)=>parent.api('bookPreview',{items,action:mode})};
async function refresh(op,data){
 try{
  if(data){
   const by=prompt('请输入维护人姓名');
   if(by===null)return;
   if(!by.trim())return notice('请填写维护人姓名');
   await parent.api('bookSave',{by,items:data.items,action:data.mode});
  }
  db=await parent.api('bookList');dirty=false;go();
  if(data)notice('已保存本机版本，历史读数不变');
 }catch(e){notice(e.message)}
}
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
window.addEventListener('load',()=>refresh());
