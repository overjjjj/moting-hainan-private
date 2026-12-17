'use strict';
importScripts('exceljs.min.js');
const headers=['厂家*','型号*','寄存器*','故障码*','故障名称*','面板码','资料来源*','页码','严重程度','可能原因','排查建议','核验状态*'];
const keys=['vendor','model','address','code','title','panel','source','page','severity','cause','advice','review'];
onmessage=async({data})=>{
 try{
  const wb=new ExcelJS.Workbook();
  await wb.xlsx.load(data);
  const sheet=wb.getWorksheet('故障导入');
  if(!sheet||wb.worksheets.length!==1||headers.some((h,i)=>sheet.getCell(5,i+2).value!==h)){
   postMessage({error:'请使用下载的模板，保留“故障导入”工作表和第 5 行表头。'});return;
  }
  const items=[];
  sheet.eachRow((row,line)=>{
   if(line<=5)return;
   const values={};
   let error='';
   row.eachCell((cell,col)=>{
    const v=cell.value;
    if(v==null||typeof v==='string'&&!v.trim())return;
    if(col<2||col>13||line>505){error='仅允许在 B6 至 M505 填写';return}
    if(typeof v!=='string'&&typeof v!=='number'){error='含公式、链接或非文本数据，请粘贴为值';return}
    if(col===5&&typeof v!=='string'){error='故障码必须为文本，请核对前导零后重新填写';return}
    values[keys[col-2]]=String(v);
   });
   if(error||Object.keys(values).length)items.push({line,values,error});
  });
  if(!items.length||items.length>500)postMessage({error:'请从第 6 行填写 1 至 500 条记录。'});
  else postMessage({items});
 }catch{postMessage({error:'无法读取文件，请检查是否为完整、未加密的 .xlsx 文件。'})}
};
