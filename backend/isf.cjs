const fs=require('node:fs');
const path=require('node:path');
const metrics=[
 ['bus','母线电压','1002','V',0.1],['out','输出电压','1003'],
 ['hz','运行频率','1001'],['current','输出电流','1004'],['rpm','转速','1007'],
 ['state','运行状态','3000','状态码'],['fault','故障代码','8000','代码']
];
function check(hex,station=1){
 if(!/^([0-9A-F]{2}-)+[0-9A-F]{2}$/i.test(hex))throw Error('格式错误');
 const b=Buffer.from(hex.replaceAll('-',''),'hex');
 let crc=65535;
 for(const n of b){
  crc^=n;
  for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xa001:0);
 }
 if(crc||b[0]!==station||b[1]!==3)throw Error('CRC、站号或功能错误');
 return b;
}
function words(hex,count,station=1){
 const b=check(hex,station), offset=b.length-count*2-2;
 if(![3,4].includes(offset)||b.readUIntBE(2,offset-2)!==count*2)throw Error('长度错误');
 return Array.from({length:count},(_,i)=>b.readUInt16BE(offset+i*2));
}
function sample(row){
 if(!Array.isArray(row)||![3,8].includes(row.length)||!Number.isSafeInteger(row[0])||row[0]<=0||row[0]>8640000000000000||
 row.slice(1).some(v=>!Number.isInteger(v)||v<0||v>65535)) throw Error('无效读数');
 const values=Object.fromEntries(row.slice(1).map((v,i)=>[metrics[i][0],v]));
 values.bus/=10;
 return {time:row[0],values};
}
function replay(){
 return fs.readFileSync(path.join(__dirname,'replay.txt'),'utf8').trim().split(/\r?\n/).reverse().map(line=>{
  const t=Date.parse(line.slice(0,23).replace(' ','T')+'+08:00');
  if(line.includes('自动电压'))return sample([t,...words(line.trim().split(/\s+/).at(-1),2)]);
  const exchanges=Array.from(line.matchAll(/TX\s+(\S+)\s+RX\s+(\S+)/g));
  if(exchanges.length!==3)throw Error('缺少查询上下文');
  const [v,s,f]=exchanges.map(([,tx,rx],i)=>{
   const q=check(tx),n=i?1:7;
   if(q.length!==8||q.readUInt16BE(2)!==[0x1001,0x3000,0x8000][i]||q.readUInt16BE(4)!==n)throw Error('查询不匹配');
   return words(rx,n);
  });
  return sample([t,v[1],v[2],v[0],v[3],v[6],s[0],f[0]]);
 });
}
function snapshot(file){
 const data=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
 if(typeof data.active!=='boolean'||!Array.isArray(data.rows)||data.rows.length>60||
 data.rows.some(r=>!Array.isArray(r)||r.length!==8))throw Error('快照格式错误');
 return {active:data.active,rows:data.rows.map(sample)};
}
module.exports={replay,snapshot,metrics,words,sample};
