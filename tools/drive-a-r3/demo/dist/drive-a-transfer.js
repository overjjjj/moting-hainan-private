(function(){
'use strict';
const A=typeof module!=='undefined'?require('./drive-a.js'):globalThis.DriveA, C=A.catalog;
const model='PFC25M-T7.5KW-RB';
const specs=[
 [0xf008,'PresetFrequency','Hz',70],[0xf00a,'MaxFrequency','Hz',100],[0xf00c,'UpperFrequency','Hz',100],
 [0xf011,'AccelerationTime','s',10],[0xf012,'DecelerationTime','s',20],
 [0xf101,'RatedPower','kW',7.5],[0xf102,'RatedVoltage','V',380],[0xf103,'RatedCurrent','A',12],[0xf104,'RatedFrequency','Hz',93.33],[0xf105,'RatedSpeed','rpm',2800],
 [0xa916,'A9-22','%',42],[0xa91c,'A9-28','开关',1],[0xa91d,'A9-29','s',5],[0xa918,'A9-24','s',600],[0xf617,'F6-23','%',150]
].map(([a,key,unit,target],i)=>({a,key,unit,target,group:i<5?'Operation':i<10?'Motor':'AuditOnly',
  code:C.byAddress.get(a)?.code||'F6-23',name:C.byAddress.get(a)?.name||'过流失速开始工作电流百分比'}));

function requireOk(ok,msg){if(!ok)throw Error(msg);}
function template(xml){
  requireOk(xml.length<32768&&!/<!DOCTYPE|<!ENTITY/i.test(xml),'XML 类型或大小异常');
  const root=new DOMParser().parseFromString(xml,'application/xml').documentElement;
  function shape(el,names,attr){
    requireOk(el&&!el.namespaceURI&&(!names.length||[...el.childNodes].every(n=>![3,4].includes(n.nodeType)||!n.textContent.trim()))&&el.attributes.length===(attr?1:0)&&(!attr||el.hasAttribute(attr))&&
      [...el.children].map(c=>c.tagName).sort().join(',')===[...names].sort().join(','),'XML 缺项、重复或包含未知字段');
  }
  shape(root,['Manufacturer','InverterModel','MotorName','Operation','Motor','AuditOnly'],'version');
  const child=(parent,key)=>[...parent.children].find(c=>c.tagName===key);
  requireOk(root.tagName==='MotorConfig'&&root.getAttribute('version')==='1.0','需 MotorConfig 1.0');
  for(const name of ['Manufacturer','InverterModel','MotorName'])shape(child(root,name),[]);
  requireOk(child(root,'Manufacturer').textContent==='A厂'&&child(root,'InverterModel').textContent===model,'厂商或机型不匹配');
  for(const group of ['Operation','Motor','AuditOnly']){
    const el=child(root,group),items=specs.filter(i=>i.group===group);
    shape(el,items.map(i=>i.key));
    for(const i of items){
      const field=child(el,i.key);shape(field,[],'unit');
      requireOk(field.getAttribute('unit')===i.unit&&/^\d+(\.\d+)?$/.test(field.textContent)&&field.textContent.replace(/^0+(?=\d)/,'').replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'')===String(i.target),
        i.code+' 与 20261016 验收单不一致');
    }
  }
  return Object.freeze(specs.map(i=>Number(child(child(root,i.group),i.key).textContent)));
}
function factor(a,v){
  if([0xf008,0xf00a,0xf00c,0xf104].includes(a))return ({1:10,2:100})[v.get(0xf016)];
  if([0xf011,0xf012].includes(a))return [1,10,100][v.get(0xf013)];
  return ({[0xf101]:10,[0xf103]:100,[0xa916]:10,[0xa91d]:10,[0xa918]:10})[a]||1;
}
function fmt(n,u){return u==='开关'?({0:'关闭',1:'开启'})[n]||'状态待核':n+' '+u;}
function compare(run,targets){
  const v=run.values;
  return specs.map((i,index)=>{
    const {a,unit}=i,k=factor(a,v),raw=v.get(a),list=run.samples.get(a)||[],count=list.length;
    const inferred=unit==='Hz'||index>=10,goal=targets?.[index];
    const wanted=k&&goal!==undefined?goal*k:null;
    const exact=wanted!==null&&wanted<=65535&&Math.abs(Math.round(wanted)-wanted)<1e-8;
    const label=raw===undefined?(new Set(list).size>1?'读数冲突':count?'待复读':'未采集'):
      !k?'倍率待核':!targets?'未载入 XML':!exact?'目标精度不符':
      (inferred?'推算':'')+(raw===Math.round(wanted)?'一致':'差异');
    return {...i,raw,count,label,wanted:exact?Math.round(wanted):null,
      display:raw===undefined||!k?'—':(inferred?'≈ ':'')+fmt(raw/k,unit),
      goal:targets?fmt(goal,unit):'—'};
  });
}

const core=specs.slice(0,10).map(i=>i.a);
const required=[0xf100,0xf013,0xf016,0x8000,0x3000];
const exclusive=[0xf002,0xf00b,0xf00d,0xf00e];
const code=a=>specs.find(i=>i.a===a)?.code||A.metrics.get(a)||C.byAddress.get(a)?.code||C.hex(a);
const eligible=i=>i.group!=='AuditOnly'&&i.wanted!==null&&i.raw!==undefined&&i.raw!==i.wanted;

// Selected targets must be representable without rounding. A historical snapshot
// can support a partial rehearsal only via the local memory adapter below.
function plan(run,targets,selected,offline=false){
  requireOk(targets?.length===specs.length&&specs.every((s,i)=>targets[i]===s.target),'验收 XML 未核验');
  const rows=compare(run,targets),v=run.values,keys=[...specs.map(i=>i.a),...(offline?[]:exclusive),...required];
  for(const a of keys){
    const n=v.get(a);
    requireOk(Number.isInteger(n)&&n>=0&&n<=65535,code(a)+' 缺少有效复读');
  }
  requireOk(v.get(0x3000)===3&&v.get(0x8000)===0,'需要停机且无故障');
  requireOk(v.get(0xf100)===2&&v.get(0xf101)===75,'电机类型或功率待核');
  requireOk(v.get(0xa91c)===0,'上电自启动未关闭');
  requireOk([1,2].includes(v.get(0xf016))&&v.get(0xf013)<=2,'频率或时间单位待核');
  if(!offline){
    requireOk(v.get(0xf002)===0&&v.get(0xf00b)===0&&v.get(0xf00d)===0,'控制模式、上限来源或偏置待核');
    requireOk(v.get(0xf016)===2&&rows.slice(0,10).every(i=>i.wanted!==null),'频率精度不符，禁止整组写入');
  }
  const choices=new Set(selected??rows.filter(eligible).map(r=>r.a));
  const after=new Map(v);
  for(const a of choices){
    const row=rows.find(i=>i.a===a);
    requireOk(core.includes(a)&&row.wanted!==null,'禁止写入或目标精度不符');
    after.set(a,row.wanted);
  }
  const k=factor(0xf008,v);
  function validate(x){
    const max=x.get(0xf00a),upper=x.get(0xf00c),lower=x.get(0xf00e)??0;
    requireOk(max>=5*k&&max<=500*k&&upper<=max&&lower<=upper&&x.get(0xf008)<=max&&x.get(0xf104)<=max&&x.get(0xf104)>0,
      '频率上下限或额定频率冲突，请检查所选组合');
    requireOk(x.get(0xf102)>0&&x.get(0xf102)<=2000&&x.get(0xf103)>0&&x.get(0xf105)>0&&x.get(0xf011)<=65000&&x.get(0xf012)<=65000,'电机或加减速原值越界');
  }
  validate(v);validate(after);
  const order=[0xf101,0xf102,0xf103,0xf104,0xf105,0xf008,0xf011,0xf012];
  for(const a of [0xf00c,0xf00a])after.get(a)>v.get(a)?order.unshift(a):order.push(a);
  const queue=order.filter(a=>after.get(a)!==v.get(a)),step=new Map(v);
  for(const a of queue){step.set(a,after.get(a));validate(step);}
  return {queue,keys,after,rows};
}

// A transaction owns one request at a time. No retries, no implicit rollback.
// The exchange callback must resolve with a complete response or reject on timeout.
async function transfer(run,targets,selected,exchange,options,offline){
  const {signal,onStep}=options;
  const {queue,keys,after,rows}=plan(run,targets,selected,offline);
  const before=new Map(run.values),expected=new Map(before),actual=new Map(),immediate=new Map();
  const result={before,queue,rows,actual,immediate,trace:[],sent:[],ok:false};
  function check(){requireOk(!signal?.aborted,'已取消');}
  async function send(a,phase,value){
    check();
    const write=value!==undefined;
    const q=write?A.frame(1,6,(a>>8)&15,a&255,value>>8,value&255):A.frame(1,3,a>>8,a&255,0,1);
    const entry={code:code(a),phase,q:A.hex(q),r:'',status:'待确认'};
    result.trace.push(entry);
    if(write)result.sent.push(a);
    try{
      const r=await exchange(q.slice(),signal);
      entry.r=r?.length?A.hex(r):'';
      const n=A.decode(q,r);
      entry.status='有效';
      return n;
    }catch(e){entry.status=e.message;throw Error(entry.code+' '+phase+' · '+e.message);}
  }
  async function verify(a,phase,record){
    const value=await send(a,phase);
    record?.set(a,value);
    if(value!==expected.get(a)){
      result.trace.at(-1).status='不一致';
      throw Error(code(a)+' '+phase+'不一致，预期 '+expected.get(a)+'，收到 '+value);
    }
  }
  try{
    for(const a of keys)await verify(a,'整组预读');
    for(const a of queue){
      await onStep?.(code(a),immediate.size,queue.length);
      for(const addr of [...core,0xa91c,...(offline?[]:exclusive),...required])await verify(addr,'写前核对');
      await send(a,'RAM 写入',after.get(a));
      expected.set(a,after.get(a));
      await verify(a,'逐项回读',immediate);
    }
    for(const a of keys)await verify(a,'整组复核',actual);
    check();result.ok=true;
  }catch(e){result.error=e.message;}
  return result;
}
function execute(run,targets,selected,exchange,options={}){
  return transfer(run,targets,selected,exchange,options,false);
}
function rehearse(run,targets,selected,options={}){
  const mem=new Map(run.values);
  const exchange=q=>{
    const addr=q[2]*256+q[3];
    requireOk(!A.crc(q)&&q[0]===1,'模拟帧错误');
    if(q[1]===6){
      requireOk(addr<4096&&core.includes(addr|0xf000),'模拟写入地址超出范围');
      mem.set(addr|0xf000,q[4]*256+q[5]);return q.slice();
    }
    requireOk(q[1]===3&&mem.has(addr),'模拟地址不存在');
    const v=mem.get(addr);
    return A.frame(1,3,2,v>>8,v&255);
  };
  if(run.virtual)return execute(run,targets,selected,exchange,options);
  return transfer(run,targets,selected,exchange,options,true);
}
const api={template,compare,fmt,factor,plan,eligible,rehearse,execute};
if(typeof module!=='undefined')module.exports=api;
else globalThis.DriveATransfer=Object.freeze(api);
})();
