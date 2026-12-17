'use strict';
const captions={vendor:'厂家',model:'型号',address:'寄存器',code:'故障码',title:'故障名称',panel:'面板码',source:'资料来源',page:'页码',severity:'严重程度',cause:'可能原因',advice:'排查建议',review:'核验状态'};
const entryValues=r=>({...r,...r.extra,source:r.extra?.source||r.manual,review:r.extra?.review||(r.title==='保留'?'待核实':'已核实')});
const models=()=>new Map(db.book.map(r=>[r.vendor,r.model]));
let bookVendor,bookQuery='';
function showBook(t){
 const books=db.book||[],vendors=Array.from(models(),([v,name])=>[v,v+'厂 · '+name]);
 const match=vendors.find(v=>v[1]===t.manufacturer+' · '+t.model);
 bookVendor??=match?.[0]||'';
 $('body').innerHTML='<div class="pair"><h2>故障知识库</h2><div class="tools">'+
  '<a class="download" download="故障导入模板.xlsx" href="import.xlsx">下载模板</a>'+
  button('upload','Excel 导入')+'<button id="addFault" class="solid">＋ 新增故障</button></div></div>'+
  '<input id="xlsx" type="file" hidden accept=".xlsx"><div class="fields chooser">'+pick('vendor','协议资料',[['','全部厂家'],...vendors],bookVendor)+
  field('search','检索',bookQuery,'search','placeholder="故障码、寄存器或名称"')+'</div><p id="manual"></p><div id="results"></div>';
 const vendor=document.querySelector('[name=vendor]'),search=document.querySelector('[name=search]');
 function draw(){
  bookVendor=vendor.value;bookQuery=search.value;
  const q=bookQuery.trim().toUpperCase().replace(/^0X/,'');
  const rows=books.filter(r=>(!bookVendor||r.vendor===bookVendor)&&[r.code,r.address,r.title,r.model,r.extra?.panel||''].some(x=>x.toUpperCase().includes(q)));
  $('manual').textContent=rows.length+' 条　'+(bookVendor==='B'?'面板码与寄存器原始字分开维护。':'同一厂家按寄存器和故障码区分。');
  $('results').innerHTML=rows.length?'<table><thead><tr><th>厂家</th><th>寄存器</th><th>故障码</th><th>名称</th><th>来源</th><th>状态</th><th>操作</th></tr></thead><tbody>'+
   rows.map((r,i)=>{
    const x=entryValues(r);
    return '<tr><td>'+esc(x.vendor)+'厂</td><td>'+esc(x.address)+'</td><td><b>'+esc(x.code)+'</b></td><td>'+esc(x.title)+'</td><td>'+esc(x.source)+(x.page?' 第 '+esc(x.page)+' 页':'')+'</td><td>'+esc(x.review)+'</td><td><button data-index="'+i+'">编辑</button></td></tr>';
   }).join('')+'</tbody></table>':'未收录。请保留原始码并向厂家核实。';
  $('results').onclick=e=>{if(e.target.dataset.index!==undefined)editFault(rows[e.target.dataset.index])};
 }
 vendor.onchange=search.oninput=draw;draw();
 $('addFault').onclick=()=>editFault();
 $('upload').onclick=()=>$('xlsx').click();
 $('xlsx').onchange=e=>loadExcel(e.target.files[0]);
}
function editFault(row){
 const x=row?entryValues(row):{vendor:bookVendor||'A',review:'待核实'};
 const options=Array.from(models(),([k,v])=>[k,k+'厂 / '+v]);
 const long=k=>'<label>'+captions[k]+'<textarea name="'+k+'" maxlength="600">'+esc(x[k])+'</textarea></label>';
 $('body').innerHTML=heading(row?'编辑故障':'新增故障','厂家、型号、寄存器和故障码保存后固定。待核实的条目不参与新报警的名称匹配。')+
 '<form id="faultForm"><div class="fields three">'+pick('vendor','厂家及型号 *',options,x.vendor)+pick('address','寄存器 *',[],null)+
 field('code','故障码 *',x.code,'text','required maxlength="12" placeholder="例如 000B"')+
 field('title','故障名称 *',x.title,'text','required maxlength="160"')+field('panel','面板码',x.panel)+
 pick('review','核验状态 *',['待核实','已核实'].map(option),x.review)+
 field('source','资料来源 *',x.source,'text','required maxlength="160"')+field('page','页码',x.page,'number','min="1" max="99999"')+
 pick('severity','严重程度',['','提示','一般','严重','紧急','待核实'].map(option),x.severity)+'</div><div class="fields chooser">'+long('cause')+long('advice')+
 '</div>'+submit('保存故障',button('back','取消'))+'</form>';
 const form=$('faultForm'),f=form.elements;
 const addresses=()=>{
  const opts=f.vendor.value==='B'?['2821','面板']:['8000','8001'];
  if(row&&!opts.includes(x.address))opts.push(x.address);
  f.address.replaceChildren(...opts.map(v=>new Option(v,v)));if(row)f.address.value=x.address;
 };
 addresses();f.vendor.onchange=addresses;
 if(row)for(const key of ['vendor','address','code'])f[key].disabled=true;
 if(row&&(x.address==='2820'||x.code.endsWith('xx')||x.vendor!=='B'&&x.code==='0000'))f.title.disabled=f.review.disabled=true;
 form.oninput=()=>{dirty=true};
 $('back').onclick=()=>go(6);
 form.onsubmit=async e=>{
  e.preventDefault();
  const values=Object.fromEntries(Object.keys(captions).filter(k=>k!=='model').map(k=>[k,f[k].value]));
  values.model=models().get(values.vendor);
  const mode=row?'edit':'add',items=[{line:1,values,expected:row?(row.edit_seq||1):0}];
  const [result]=await window.registry.preview(db.book,items,mode);
  if(result.error)return notice(result.error,true);
  if(result.kind==='不变')return notice('内容没有变化');
  bookVendor=values.vendor;bookQuery=result.after.code;
  await refresh('book',{mode,items});
 };
}
async function loadExcel(file){
 if(!file)return;
 $('xlsx').value='';
 if(!/\.xlsx$/i.test(file.name)||file.size>5*1024*1024)return notice('请选择不超过 5 MB 的 .xlsx 文件。',true);
 const version=++serial;
 $('upload').disabled=true;notice('正在校验工作表…');
 let worker;
 try{
  worker=new Worker('read-xlsx.js');
  const buffer=await file.arrayBuffer();
  const result=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('解析超时，请检查文件。')),15000);
   worker.onmessage=e=>{clearTimeout(timer);resolve(e.data)};
   worker.onerror=()=>{clearTimeout(timer);reject(Error('Excel 解析组件不可用'))};
   worker.postMessage(buffer,[buffer]);
  });
  if(result.error)throw Error(result.error);
  const plan=await window.registry.preview(db.book,result.items,'import');
  if(version!==serial||!$('xlsx'))return;
  previewRows(result.items,plan);
 }catch(e){if(version===serial)notice(e.message,true)}
 finally{worker?.terminate();if(version===serial&&$('upload'))$('upload').disabled=false}
}
function previewRows(items,plan){
 const count=k=>plan.filter(p=>p.kind===k).length,invalid=count('错误');
 const summary=['新增','更新','不变','错误'].map(k=>k+' '+count(k)).join('　');
 notice(invalid?'请修正错误后重新导入，本次未写入。':'请核对预览，确认后整批保存。',!!invalid);
 $('body').innerHTML=heading('Excel 导入预览',summary)+
 '<div class="tools">'+button('cancelImport','取消')+'<button class="solid" id="commit">确认导入</button></div>'+
 '<table><thead><tr><th>Excel 行</th><th>操作</th><th>条目</th><th>变更或错误</th></tr></thead><tbody>'+
 plan.map((p,i)=>{
  const before=p.old&&entryValues(p.old),after=p.after&&entryValues(p.after);
  items[i].expected=p.expected;
  const changes=p.error||p.differences.filter(k=>!['vendor','model','code','address'].includes(k)).map(k=>
   captions[k]+'　'+(before?(before[k]||'空')+' → ':'')+(after[k]||'空')).join('\n');
  return '<tr><td>'+p.line+'</td><td class="'+(p.error?'bad':'')+'">'+p.kind+'</td><td>'+esc(p.id||items[i].values.code)+'</td><td class="diff">'+esc(changes||'与库中相同')+'</td></tr>';
 }).join('')+'</tbody></table>';
 $('cancelImport').onclick=()=>go(6);
 $('commit').disabled=!!invalid||!count('新增')&&!count('更新');
 $('commit').onclick=()=>{bookVendor='';bookQuery='';refresh('book',{mode:'import',items})};
}
