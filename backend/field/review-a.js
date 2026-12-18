function pairedLog(text){
 const groups=[];
 let q,last='';
 for(const line of text.split(/\r?\n/)){
  const m=/^([01]\d:[0-5]\d:[0-5]\d\.\d{3}|2[0-3]:[0-5]\d:[0-5]\d\.\d{3})\s+(TX|RX)\s+([\da-f]{2}(?:-[\da-f]{2}){1,255})$/i.exec(line);
  check(m&&m[1]>=last,'请使用按时间排列的 R3 读取记录');
  last=m[1];
  const bytes=m[3].split('-').map(b=>parseInt(b,16));
  if(m[2]==='TX'){
   check(!q&&bytes.length===8&&bytes[0]===1&&bytes[1]===3&&word(bytes,4)===1&&!crc(bytes),'仅支持站号 1 的 03 单字读取记录');
   q=bytes;
  }else{
   check(q&&m[2]==='RX','收发记录未配对');
   const g={address:word(q,2),bytes:q.concat(bytes)};
   try{decode(q,bytes)}catch(e){g.error=e.message}
   groups.push(g);q=null;
  }
 }
 check(!q&&groups.length,'读取记录不完整');
 return groups;
}
function auditA(text){
 text=text.trim();
 const groups=text.startsWith('Time,Pass,Address,TX,DelayMs,RX,Status,Raw\n')||
 text.startsWith('Time,Pass,Address,TX,DelayMs,RX,Status,Raw\r\n')?parseReview(text):pairedLog(text);
 const samples=new Map(),values=new Map();
 let valid=0;
 for(const g of groups){
  if(g.error)continue;
  valid++;
  if(!samples.has(g.address))samples.set(g.address,[]);
  samples.get(g.address).push(word(g.bytes,11));
 }
 for(const [a,list] of samples)if(list.length>=2&&list.every(n=>n===list[0]))values.set(a,list[0]);
 const rows=compare({samples,values},template(xml));
 for(const row of rows){
  if([0xa91d,0xa918,0xf617].includes(row.a)&&row.raw!==undefined){
   row.display='未知';row.label='倍率待核';
  }
 }
 return {rows,valid,total:groups.length,fault:values.get(0x8000)};
}
function renderA(el){
 el.innerHTML='<p>'+model+'　交货验收 20261016</p><div class="actions"><label class="button">导入读取记录<input id="aFile" type="file" accept=".csv,.txt"></label> <a class="download" download="A-7.5kW.xml">下载核对 XML</a></div><p>仅核对本机文件，不更新设备状态。</p><section hidden></section>';
 el.querySelector('a').href='data:application/xml;charset=utf-8,'+encodeURIComponent(xml);
 const out=el.querySelector('section'),input=el.querySelector('input');
 input.onchange=async()=>{
  const file=input.files[0];if(!file)return;
  input.disabled=true;out.hidden=false;out.textContent='';
  try{
   check(file.size<=2097152,'文件不能超过 2 MB');
   const {rows,valid,total,fault}=auditA(await file.text());
   const line=(tag,items)=>'<tr>'+items.map(v=>'<'+tag+' style="padding:8px;text-align:left;border-bottom:1px solid #ddd">'+esc(v)+'</'+tag+'>').join('')+'</tr>';
   out.innerHTML='<p style="padding:0 8px">'+esc(file.name)+'　有效报文 '+valid+' / '+total+'　稳定读数 '+rows.filter(r=>r.raw!==undefined).length+' / 15　记录故障码 '+(fault===undefined?'未知':catalog.hex(fault))+'</p>'+
    '<div style="overflow:auto"><table style="width:100%;font-size:14px;border-collapse:collapse;white-space:nowrap">'+
    line('th',['功能码','项目','原值','换算参考','XML 目标','核对结果'])+
    rows.map(r=>line('td',[r.code,r.name,r.raw??'未知',r.display==='—'?'未知':r.display,r.goal,r.label])).join('')+'</table></div>';
  }catch(e){out.textContent=e.message}
  finally{input.disabled=false;input.value=''}
 };
}
