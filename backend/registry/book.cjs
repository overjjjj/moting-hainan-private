'use strict';
const keys=['vendor','model','address','code','title','panel','source','page','severity','cause','advice','review'];
const identity=r=>[r.vendor,r.address,r.code].join('/');
const fields=r=>({...r,...r.extra,source:r.extra?.source||r.manual,review:r.extra?.review||(r.title==='保留'?'待核实':'已核实')});
class BookError extends Error{}
function check(condition,msg){if(!condition)throw new BookError(msg)}
function normalize(values){
 const r={};
 for(const k of keys){
  const v=values[k]??'';
  check(typeof v==='string'||k==='page'&&Number.isInteger(v),'请按文本填写编码和说明');
  r[k]=String(v).trim();
  check(r[k].length<=(['advice','cause'].includes(k)?600:160)&&!/[\x00-\x08\x0b-\x1f]/.test(r[k]),'字段过长或含控制字符');
 }
 r.vendor=r.vendor.toUpperCase().replace(/厂$/,'');
 r.address=r.address.toUpperCase().replace(/^0X|H$/g,'');
 r.code=r.code.toUpperCase().replace(/^0X|H$/g,'');
 if(r.vendor==='B'&&['00XX','01XX'].includes(r.code))r.code=r.code.toLowerCase();
 if(r.address==='2820')r.code=r.code.toLowerCase();
 check(r.title&&r.source,'请填写故障名称和资料来源');
 check(['待核实','已核实'].includes(r.review),'请选择核验状态');
 check(!r.severity||['提示','一般','严重','紧急','待核实'].includes(r.severity),'严重程度无效');
 check(!r.page||/^[1-9]\d{0,4}$/.test(r.page),'页码应为 1 至 99999');
 const hex=/^[0-9A-F]{4}$/.test(r.code);
 if(r.vendor==='B'){
  check(r.address==='面板'&&/^[AC]\.\d{2,3}$/.test(r.code)||
   r.address==='2820'&&/^bit7=[01]$/.test(r.code)||
   r.address==='2821'&&(/^(00|01)xx$/.test(r.code)||hex&&/^0[01]/.test(r.code)),
   'B 厂请填写面板码或 2821 的四位原始字（00 或 01 开头）');
 }else check(['8000','8001'].includes(r.address)&&hex,'请填写 8000 或 8001 和四位十六进制故障码');
 return r;
}
function preview(book,items,mode){
 check(['add','edit','import'].includes(mode)&&Array.isArray(items)&&items.length>0&&items.length<=(mode==='import'?500:1),'请提供 1 至 500 条数据');
 const map=new Map(book.map(r=>[identity(r),r])),used=new Set();
 return items.map(({line,values,error,expected})=>{
  try{
   check(!error,error);
   const r=normalize(values);
   const profile=book.find(b=>b.vendor===r.vendor);
   check(profile&&profile.model===r.model,'厂家和型号不匹配');
   const id=identity(r),old=map.get(id);
   check(!used.has(id),'同一文件中存在重复编码');used.add(id);
   check(mode!=='add'||!old,'该编码已存在，请使用编辑');
   check(mode!=='edit'||old,'原条目不存在');
   const version=old?(old.edit_seq||1):0;
   check(expected===undefined||expected===version,'记录已变化，请重新预览');
   const before=old?fields(old):{};
   if(mode==='import'&&old)for(const k of ['panel','page','severity','cause','advice'])if(!r[k])r[k]=before[k]||'';
   if(r.address==='2820'||r.code.endsWith('xx')||r.vendor!=='B'&&r.code==='0000')
    check(old&&old.title===r.title&&r.review===before.review,'状态定义不能改名或更改核验状态');
   const differences=keys.filter(k=>String(before[k]??'')!==String(r[k]));
   const {panel,source,severity,cause,advice,review}=r;
   const after={vendor:r.vendor,address:r.address,code:r.code,model:r.model,title:r.title,
    page:Number(r.page)||null,manual:profile.manual,revision:profile.revision,
    extra:{panel,source,severity,cause,advice,review},edit_seq:version+1};
   return {line,kind:!old?'新增':differences.length?'更新':'不变',id,old,after,expected:version,differences};
  }catch(e){return {line,kind:'错误',error:e.message}}
 });
}
function changes(book,data){
 check(data.items.every(i=>Number.isInteger(i.expected)),'请先预览');
 const plan=preview(book,data.items,data.mode);
 const bad=plan.find(p=>p.error);
 check(!bad,bad?.error);
 const edits=plan.filter(p=>p.kind!=='不变');
 check(edits.length,'内容没有变化');
 return edits;
}
async function saveBook(db,data){
 const book=(await db.query('SELECT * FROM registry.fault_book')).rows;
 const edits=changes(book,data);
 const docs=JSON.stringify(edits.map(e=>e.after));
 await db.query(`INSERT INTO registry.fault_codes AS c(vendor,address,code,title,page,extra)
  SELECT vendor,address,code,title,page,extra FROM jsonb_to_recordset($1::jsonb)
  AS x(vendor text,address text,code text,title text,page int,extra jsonb)
  ON CONFLICT(vendor,address,code) DO UPDATE SET title=excluded.title,page=excluded.page,
   extra=excluded.extra,edit_seq=c.edit_seq+1`,[docs]);
 await db.query("INSERT INTO registry.changes(kind,target,detail) VALUES ('book',$1,$2)",[edits.length+' 条',JSON.stringify(edits)]);
}
module.exports={preview,changes,saveBook,BookError,identity,keys};
