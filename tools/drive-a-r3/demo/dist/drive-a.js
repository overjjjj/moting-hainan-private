(function(){
'use strict';
const metrics = new Map([
  [0x3000,'运行状态'], [0x8000,'当前故障'], [0x1001,'运行频率'],
  [0x1002,'母线电压'], [0x1003,'输出电压'], [0x1004,'输出电流'],
  [0x1005,'输出功率'], [0x100c,'驱动器温度'], [0x1011,'PID 反馈']
]);
const params = new Map([[0xf008,'F0-08'],[0xf002,'F0-02'],[0xf101,'F1-01'],[0xf707,'F7-07'],[0xf709,'F7-09']]);
const catalog=typeof module!=='undefined'?require('./drive-a-catalog.js'):globalThis.DriveACatalog;
// This list is deliberately independent of the catalog and of the serial poll list.
const simulatedLimits=new Map([[0xf008,[0,24000]],[0xf002,[0,2]],[0xf101,[1,10000]]]);
function validateTarget(address,value,simulation=false){
  check(Number.isInteger(value)&&value>=0&&value<=65535,'请输入 0 至 65535 的整数原值');
  const bounds=simulatedLimits.get(address);
  check(bounds,'此参数仅供查询');
  const max=address===0xf008&&!simulation?50000:bounds[1];
  check(value>=bounds[0]&&value<=max,'原值应在 '+bounds[0]+'～'+max+(address===0xf008&&simulation?'（模拟 F0-10 为 240.00 Hz）':''));
}
const defaults={station:1,baudRate:9600,parity:'none',stopBits:2,stale:30,
  hz:0,bus:0.1,volts:0,amps:0};
const units={4097:['hz','Hz'],4098:['bus','V'],4099:['volts','V'],4100:['amps','A']};
function check(ok,msg){ if(!ok) throw Error(msg); }
function config(input={}){
  const c={...defaults,...input};
  check(Number.isInteger(c.station)&&c.station>=1&&c.station<=247,'站号应为 1 至 247 的整数');
  check([4800,9600,19200,38400,57600,115200].includes(c.baudRate)&&[1,2].includes(c.stopBits)&&
    ['none','even','odd'].includes(c.parity),'串口格式不支持');
  check(Number.isInteger(c.stale)&&c.stale>=5&&c.stale<=300,'有效期应为 5 至 300 秒');
  for(const [key] of Object.values(units)) check([0,1,0.1,0.01,0.001].includes(c[key]),'倍率不支持');
  return c;
}
function format(address,value,c){
  if(address===0x3000) return ({1:'正转',2:'反转',3:'停机'})[value]||'未知码 '+value;
  if(address===0x8000) return value?'故障 '+value.toString(16).padStart(4,'0').toUpperCase()+'H':'无故障';
  const unit=units[address];
  if(!unit||!c[unit[0]]) return String(value);
  const k=c[unit[0]];
  return (value*k).toFixed(-Math.log10(k))+' '+unit[1];
}
function crc(bytes){
  let n=65535;
  for(const b of bytes){
    n^=b;
    for(let i=0;i<8;i++) n=(n&1)?(n>>>1)^0xa001:n>>>1;
  }
  return n;
}
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(' ').toUpperCase();
const word=(a,i)=>a[i]*256+a[i+1];
const split=v=>[v>>8,v&255];
const motorAddresses=Object.freeze(Array.from({length:6},(_,i)=>0xf100+i));
function motorRequest(station){
  config({station});
  return frame(station,3,0xf1,0,0,6);
}
function motorFields(points,now=Date.now(),ttl=Infinity,simulation=false){
  const scale=points.get(0xf016);
  const resolution=simulation?'sim':scale&&now-scale.at<=ttl?scale.value:undefined;
  return motorAddresses.map(address=>{
    const r=catalog.byAddress.get(address), p=points.get(address);
    const current=p&&now-p.at<=ttl;
    const raw=current?p.value:null;
    const invalid=current&&((address===0xf100&&raw!==2)||(address===0xf101&&(raw<1||raw>10000))||
      (address===0xf102&&(raw<1||raw>2000))||(address>=0xf103&&raw===0)||
      (address===0xf104&&(raw>50000||(points.has(0xf00a)&&now-points.get(0xf00a).at<=ttl&&raw>points.get(0xf00a).value))));
    return {address,code:r.code,name:r.name,at:p?.at,raw,display:!current?(p?'已过期':'未采集'):
      invalid?'待核实':catalog.describe(address,raw,undefined,resolution),invalid:!!invalid};
  });
}
function frame(...bytes){
  const sum=crc(bytes);
  return Uint8Array.of(...bytes,sum&255,sum>>8);
}
function request(station,address,value,storage='ram'){
  config({station});
  const write=value!==undefined;
  check(metrics.has(address)||params.has(address)||motorAddresses.includes(address),'未登记的地址');
  if(write){
    check(params.has(address),'监测点禁止写入');
    validateTarget(address,value,true);
    check(['ram','eeprom'].includes(storage),'未知写入方式');
    if(storage==='ram')address&=0x0fff;
  }
  return frame(station,write?6:3,...split(address),...split(write?value:1));
}
function decode(q,r){
  check(q.length===8&&!crc(q)&&q[0]>0&&q[0]<248,'请求校验失败');
  check(r?.length,'等待超时');
  check(!crc(r)&&r[0]===q[0],'回复 CRC 或站号错误');
  if(r.length===5&&r[1]===(q[1]|128)) throw Error('设备异常码 '+r[2]);
  if(q[1]===6){
    check(hex(q)===hex(r),'写入回显不匹配');
    return word(r,4);
  }
  const count=word(q,4);
  check(q[1]===3&&r[1]===3&&count>=1&&count<=125&&r.length===5+2*count&&r[2]===2*count,'帧长度或功能码错误');
  if(count===1)return word(r,3);
  const start=word(q,2);
  check((start===0xf100&&count===6)||(start===0x1001&&count===5),'未支持的分组');
  return Array.from({length:count},(_,i)=>word(r,3+2*i));
}
// Only adjacent single-word, 1001H..1005H and F1-00..05 read pairs are accepted.
// Never infer a register from a reply alone or repair damaged data.
function observe(bytes,station){
  const q=bytes.slice(0,8),r=bytes.slice(8);
  check(q.length===8&&!crc(q),'请求不完整或 CRC 错误');
  check(q[0]===station&&q[1]===3,'其他站号或非读取请求');
  check(r.length,'缺少回复');
  const address=word(q,2),decoded=decode(q,r);
  if(Array.isArray(decoded))return {address,values:decoded,q,r};
  return {address,value:decoded,q,r};
}
// R3's main screen exports chronological CSV. The parameter window uses
// time-only text, sometimes newest first. Keep its missing date explicit.
function parseR3(text){
  const csv=text.startsWith('本地时间,来源与站号,类型,内容');
  const events=[];
  for(const line of text.split(/\r?\n/)){
    const m=csv?line.match(/^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}),([^,]+),(TX|RX),"?([0-9A-Fa-f-]+)"?$/):
      line.match(/^\[(\d\d:\d\d:\d\d\.\d{3})\]\s+()(TX|RX)\s+([0-9A-Fa-f-]+)\s*$/);
    if(!m)continue;
    check(!csv||/A\s*厂/.test(m[2]),'仅支持 A 厂助手记录');
    check(/^[\da-f]{2}(?:-[\da-f]{2}){1,255}$/i.test(m[4]),'R3 报文格式错误');
    const at=Date.parse((csv?m[1].replace(' ','T'):'2000-01-01T'+m[1])+'+08:00');
    check(Number.isFinite(at),'无效记录时间');
    events.push({at,type:m[3],source:m[2],bytes:m[4].split('-').map(x=>parseInt(x,16))});
  }
  check(events.length,'未找到 R3 收发报文');
  if(events[0].type==='RX'&&events.at(-1).type==='TX')events.reverse();
  const groups=[];
  let pending;
  for(const e of events){
    if(e.type==='TX'){
      pending={at:e.at,bytes:e.bytes.slice(),r3:true,noDate:!csv,source:e.source};
      groups.push(pending);
    }else if(pending){
      if(pending.bytes.length===8&&pending.source===e.source&&e.at>=pending.at&&e.at-pending.at<=2000)
        pending.bytes.push(...e.bytes);
      pending=null;
    }
  }
  check(groups.length,'没有可配对的 R3 请求');
  check(new Set(groups.map(g=>g.source)).size===1,'请按设备和模式分别导入 R3 记录');
  return groups;
}
function parseReview(text){
  const votes=new Map();
  let prev=-Infinity;
  const groups=text.split(/\r?\n/).slice(1).map(line=>{
    const f=line.split(',');
    check(f.length===8&&/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}$/.test(f[0]),'COM7 记录格式错误');
    const at=Date.parse(f[0].replace(' ','T')+'+08:00');
    check(at>prev,'记录重复或时间倒序');prev=at;
    const bytes=s=>{
      if(!s)return [];
      check(/^[\da-f]{2}(?:-[\da-f]{2}){0,255}$/i.test(s),'报文字节格式错误');
      return s.split('-').map(x=>parseInt(x,16));
    };
    const q=bytes(f[3]),r=bytes(f[5]),a=word(q,2);
    check(q.length===8&&q[0]===1&&q[1]===3&&word(q,4)===1&&!crc(q)&&catalog.hex(a)===f[2],'仅支持站号 1 的 03 单字读取，地址必须匹配');
    const g={at,bytes:q.concat(r),review:true,tx:f[1]!=='0',address:a};
    try{
      const v=decode(q,r);
      if(f[6]!=='OK'||String(v)!==f[7]||(g.tx?!/^\d+$/.test(f[4])||Number(f[4])>100:f[4]!=='')){
        g.error='标记、时延或原值不符';
      }else{
        if(!votes.has(a))votes.set(a,[]);
        votes.get(a).push(v);
      }
    }catch(e){g.error=e.message;}
    return g;
  });
  check(groups.length,'缺少 COM7 记录');
  for(const g of groups){
    const values=votes.get(g.address);
    g.stable=!!values&&values.length>=2&&values.every(v=>v===values[0]);
  }
  return groups;
}
function parseLog(text){
  check(text.length<2000000,'采样文件过大');
  text=text.trim();
  if(text.startsWith('Time,Pass,Address,TX,DelayMs,RX,Status,Raw'))return parseReview(text);
  if(text.startsWith('本地时间,来源与站号,类型,内容')||/^\[\d\d:\d\d:\d\d\.\d{3}\]\s+(TX|RX) /m.test(text))return parseR3(text);
  const [stamp,...lines]=text.trim().split(/\r?\n/);
  const start=Date.parse(stamp.replace(' ','T')+'+08:00');
  check(Number.isFinite(start)&&lines.length,'需要 COM7 监听工具导出的时间戳和数据');
  let last=-Infinity;
  const groups=[];
  for(const line of lines){
    const m=/^(\d{1,8}) ([\da-f]{2}(?:-[\da-f]{2})*)$/i.exec(line.trim());
    check(m&&Number(m[1])>=last,'采样格式错误或时间倒序');
    if(+m[1]-last>100) groups.push({at:start+Number(m[1]),bytes:[]});
    last=+m[1];
    const g=groups.at(-1);
    check(g.bytes.length+m[2].length/3<4096,'采样分组过长');
    g.bytes.push(...m[2].split('-').map(x=>parseInt(x,16)));
  }
  return groups;
}
function simulator(station){
  config({station});
  const regs=new Map([[0x3000,3],[0x8000,0],[0x1001,0],[0x1002,5670],
    [0x1003,0],[0x1004,0],[0x1005,0],[0x100c,265],[0x1011,0],
    [0xf008,0],[0xf00a,24000],[0xf002,0],[0xf707,17],[0xf709,12],
    // Synthetic motor data for decoding tests only. Never fill missing field readings.
    ...motorAddresses.map((a,i)=>[a,[2,75,360,1580,10000,2900][i]])]);
  return q=>{
    if(q.length!==8||crc(q)||q[0]!==station) return null;
    let a=word(q,2);
    if(q[1]===6&&a<=0x0fff)a|=0xf000;
    if(!regs.has(a)) return frame(station,q[1]|128,2);
    if(q[1]===3&&a===0xf100&&word(q,4)===6)
      return frame(station,3,12,...motorAddresses.flatMap(reg=>split(regs.get(reg))));
    if(q[1]===3&&word(q,4)===1) return frame(station,3,2,...split(regs.get(a)));
    if(q[1]===6&&simulatedLimits.has(a)){
      try{validateTarget(a,word(q,4),true);}catch{return frame(station,0x86,4);}
      regs.set(a,word(q,4));return q.slice();
    }
    return frame(station,q[1]|128,4);
  };
}
async function configure(exchange,station,address,value){
  const write=request(station,address,value);
  const read=request(station,address);
  const old=decode(read,await exchange(read));
  if(old===value) return old;
  try{
    decode(write,await exchange(write));
    check(decode(read,await exchange(read))===value,'回读不一致');
  }catch(e){throw Error('结果待核实，未重发 · '+e.message);}
  return old;
}
const api={metrics,params,units,defaults,config,format,crc,hex,frame,request,decode,observe,parseLog,simulator,configure,catalog,simulatedLimits,validateTarget,motorRequest,motorAddresses,motorFields};
if(typeof module!=='undefined') module.exports=api;
else globalThis.DriveA=api;
})();
