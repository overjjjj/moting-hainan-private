'use strict';
// Capture only. No TX stream or outbound command path on this interface.
const {spawn}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path');
const A=require('../demo/dist/drive-a.js');
const seconds=Number(process.argv[2]||30);
if(!Number.isInteger(seconds)||seconds<1||seconds>180)throw Error('采样时长 1～180 秒');
const dir=path.join(__dirname,'..','local-data');
fs.mkdirSync(dir,{recursive:true});
const child=spawn('pwsh.exe',['-NoProfile','-NonInteractive','-File',path.join(__dirname,'drive-a-listen.ps1'),'-Seconds',String(seconds)],
  {stdio:['ignore','pipe','inherit'],windowsHide:true});
const lines=require('node:readline').createInterface({input:child.stdout});
let base,file,buffer=[],start,last=-Infinity,accepted=0,total=0;
const seen=new Map(),output=['北京时间,地址,名称,原值,换算或状态,请求,回包'];
function flush(){
  if(!buffer.length)return;
  const bytes=buffer;
  buffer=[];total++;
  let pair;
  try{pair=A.observe(bytes,1);}catch{return;}
  const at=new Date(base+start+8*3600000).toISOString().slice(0,23).replace('T',' ');
  const values=pair.values||[pair.value];
  const fields=values.map((v,i)=>{
    const a=pair.address+i,r=A.catalog.byAddress.get(a);
    const label=r?r.code+' '+r.name:A.metrics.get(a)||A.params.get(a)||'未映射';
    const display=r?A.catalog.describe(a,v):A.format(a,v,A.config());
    output.push([at,A.catalog.hex(a),label,v,display,A.hex(pair.q),A.hex(pair.r)].join(','));
    seen.set(a,{at:base+start,value:v});
    return A.catalog.hex(a)+' '+label+' '+v;
  });
  accepted++;
  console.log(at,fields.join(' | '));
}
lines.on('line',line=>{
  if(!file){
    base=Date.parse(line.replace(' ','T')+'+08:00');
    if(!Number.isFinite(base))throw Error('采样起点无效');
    file=path.join(dir,'COM7-'+line.replace(/\D/g,''));
    fs.writeFileSync(file+'.txt',line+'\r\n',{flag:'wx'});
    return;
  }
  fs.appendFileSync(file+'.txt',line+'\r\n');
  const [stamp,hex]=line.split(' '),t=Number(stamp);
  if(t-last>100){flush();start=t;}
  last=t;
  buffer.push(...hex.split('-').map(x=>parseInt(x,16)));
});
child.on('close',code=>{
  flush();
  if(code||!file){process.exitCode=1;return;}
  fs.writeFileSync(file+'.csv','\ufeff'+output.join('\r\n')+'\r\n');
  console.log('有效组',accepted,'/',total,'文件',file);
  console.log(A.motorFields(seen).map(f=>f.code+' '+f.display).join(' | '));
});
