(function(){
'use strict';
// Manual pp. 8, 9 and 14. Steps inferred from display precision are not proof
// of the device wire scale. All rated-current and tuning rows assume 7.5 kW.
const rows=[],byAddress=new Map();
function add(code,name,range,initial,step,unit='',labels=null,note=''){
  const group=code.slice(0,2);
  const page=group==='A9'||['F0-00','F0-01','F0-02'].includes(code)?8:['F0','F1'].includes(group)?9:14;
  const address=/^(F[01D]|A9)-/.test(code)?parseInt(group,16)*256+Number(code.slice(3)):null;
  const ram=address!==null&&group.startsWith('F')?(address&4095):null;
  const row={code,name,page,address,ram,range,initial,step,unit,labels,note};
  rows.push(row);
  if(address!==null)byAddress.set(address,row);
}
function choice(code,name,values,initial,note=''){
  const labels=Array.isArray(values)?Object.assign({},values):values;
  add(code,name,Object.entries(labels).map(([v,s])=>v+' '+s).join(' / '),initial,1,'',labels,note);
}
const onOff=['关闭','打开'],model='机型确定';
add('A9-00','设定压力','0.0～50.0', '3.0',0.1,'bar');
choice('A9-01','传感器量程选择',['0～10 bar','0～16 bar','0～25 bar','0～50 bar'],0);
add('A9-02','压力校准','0.0～200.0',100,0.1,'%');
choice('A9-03','传感器类型选择',['电压型传感器','电流型传感器'],1);
add('A9-04','高压报警压力偏差','0.0～50.0','待核实',0.1,'bar',null,'照片出厂值首位模糊');
add('A9-05','水压异常报警延时','0.0～500.0','60.0',0.1,'s');
add('A9-06','低压报警压力','0.0～50.0','0.0',0.1,'bar');
choice('A9-07','缺水保护功能选择',onOff,1);
add('A9-08','缺水故障检测阈值','0.0～50.0','0.5',0.1,'bar');
add('A9-09','缺水保护频率','0.0～50.0','50.0',0.1,'Hz');
add('A9-10','缺水保护检测电流百分比','0～100',40,1,'%');
add('A9-11','缺水保护自动重启延时','0.0～3600.0',60,0.1,'s');
add('A9-12','缺水保护自动复位次数','0～500',50,1,'次');
add('A9-13','唤醒压力偏差','0.0～50.0','0.3',0.1,'bar');
choice('A9-14','PID 休眠功能选择',['休眠无效','休眠有效'],1);
add('A9-15','停机压力偏差','0.0～100.0','0.1',0.1,'bar');
add('A9-16','停机延迟时间','0.1～100.0',10,0.1,'s');
add('A9-17','PID 休眠压力偏差','0.0～10.0','0.0',0.1,'bar');
add('A9-18','PID 休眠延时','0.0～120.0',3,0.1,'s');
add('A9-20','PID 休眠保持频率','0.0～F0-10',60,0.1,'Hz');
add('A9-21','漏水系数大小','0.0～100.0','0.0',0.1,'%');
add('A9-22','空载检测电流百分比','0.0～100.0',20,0.1,'%');
add('A9-23','空载检测延时','0～600',180,1,'s');
add('A9-24','空载检测自动恢复时间','0～3600',600,1,'s');
add('A9-25','空载检测自动恢复次数','0～100',50,1,'次');
add('A9-26','欠载检测允许偏差压力','0.0～10.0','0.5',0.1,'bar');
choice('A9-27','变频器模式选择',['供水模式','通用模式'],0,'R3 显示临时地址 491BH，A 厂协议未确认');
choice('A9-28','上电自启动功能',onOff,0);
add('A9-29','上电自启动延时','0～120',1,1,'s');
choice('F0-00','GP 类型显示',{1:'G 型（恒转矩负载）',2:'P 型（风机、水泵负载）'},model,'显示项');
choice('F0-01','第 1 电机控制方式',['无速度传感器矢量控制（SVC）','有速度传感器矢量控制（FVC）','V/F 控制'],0);
choice('F0-02','运行指令选择',['操作面板','端子','通讯'],0,'现场曾有原值 3，手册未定义');
const sources=['数字设定（掉电不记忆）','数字设定（掉电记忆）','AI1','AI2','AI3','脉冲设定（DI5）','多段指令','简易 PLC','PID','通讯给定'];
choice('F0-03','主频率指令输入选择',sources,8);
choice('F0-04','辅助频率指令输入选择',sources,0);
add('F0-08','预置频率','0.00～F0-10','200.00',0.01,'Hz',null,'预置值不等于运行频率');
choice('F0-09','运行方向',['默认方向运行','与默认方向相反方向运行'],0);
add('F0-10','最大频率','5.00～500.00','240.00',0.01,'Hz');
choice('F0-11','上限频率指令选择',['F0-12 设定','AI1','AI2','AI3','脉冲设定','通讯给定'],0);
add('F0-12','上限频率','F0-14～F0-10','240.00',0.01,'Hz');
add('F0-13','上限频率偏置','0.00～F0-10','0.00',0.01,'Hz');
add('F0-14','下限频率','0.00～F0-12','0.00',0.01,'Hz');
add('F0-15','载波频率','2.0～8.0',model,0.1,'kHz');
choice('F0-16','载波频率随温度调整',['否','是'],1);
for(const i of [17,18])add('F0-'+i,(i===17?'加':'减')+'速时间 1','0～65000 / 0.0～6500.0 / 0.00～650.00',model,null,'s',null,'F0-19 为 0/1/2 时分别 ×1/0.1/0.01');
choice('F0-19','加减速时间单位',['1 秒','0.1 秒','0.01 秒'],1);
choice('F1-00','电机类型选择',{2:'永磁同步电机'},2);
add('F1-01','电机额定功率','0.1～1000.0',model,0.1,'kW');
add('F1-02','电机额定电压','1～2000',model,1,'V');
add('F1-03','电机额定电流','0.01～655.35',model,0.01,'A',null,'≤55 kW 档。大于 55 kW 时为 0.1～6553.5 A');
add('F1-04','电机额定频率','0.01～F0-10',model,0.01,'Hz');
add('F1-05','电机额定转速','1～65535',model,1,'rpm');
add('F1-16','同步电机定子电阻','0.001～65.535','调谐参数',0.001,'Ω',null,'≤55 kW 档。大于 55 kW 时为 0.0001～6.5535 Ω');
for(const i of [17,18])add('F1-'+i,'同步电机 '+(i===17?'D':'Q')+' 轴电感','0.01～655.35','调谐参数',0.01,'mH',null,'≤55 kW 档。大于 55 kW 时为 0.001～65.535 mH');
add('F1-20','同步电机反电动势','0.0～6553.5','调谐参数',0.1,'V');
choice('F1-37','调谐选择',{0:'无操作',11:'同步带载调谐',12:'同步机空载调谐'},'00','仅查表');
choice('FD-00','通讯波特率',{4:'4800 bps',5:'9600 bps',6:'19200 bps',7:'38400 bps',8:'57600 bps',9:'115200 bps'},'待核实','表中为选项码，出厂栏及组合编码待核实');
choice('FD-01','MODBUS 数据格式',['无校验 8N2','偶校验 8E1','奇校验 8O1','无校验 8N1（MODBUS 有效）'],0);
add('FD-02','本机地址','0 广播地址 / 1～247 单站',1,1);
choice('FD-03','多联机配置选项',['单机模式','多联机大泵主机模式','多联机大泵备用主机模式','多联机大泵辅机模式','多联机小泵辅机模式'],0);
add('FD-10','主辅大泵定时换泵时间','0～3600',480,1,'min');
add('FD-11','辅泵数量','1～5',5,1,'台');
add('FD-12','小泵数量','0～1',1,1,'台');
add('FD-13','小泵设定压力偏差','-25.0～25.0',0,0.1,'bar',null,'负值编码未确认，仅显示原值');
add('FD-14','小泵唤醒压力偏差','0.0～25.0','0.2',0.1,'bar');
add('FD-15','小泵休眠压力偏差','0.0～25.0','0.2',0.1,'bar');
add('FD-16','小泵休眠频率','0.0～50.0',40,0.1,'Hz');
add('FD-17','小泵休眠延时','0.0～3600.0','3.0',0.1,'s');
add('FD-18','小泵快速切换大泵压力偏差','0.0～25.0',0,0.1,'bar');
add('FD-19','小泵到达上限频率切换延时','1～65000',60,1,'s');
add('FD-20','多联机频率滤波时间','0.0～60.0','5.0',0.1,'s');
add('FD-21','多联机启动频率','0.0～F0-10','10.0',0.1,'Hz');
add('FD-22','大泵快速启动压力偏差','0.0～25.0',0,0.1,'bar');
add('FD-23','增泵延时时间','0.0～3600.0','10.0',0.1,'s');
add('FD-24','减泵延迟时间','0.0～3600.0','2.0',0.1,'s');
add('FP-00','用户密码','0～65535',0,null);
choice('FP-01','参数初始化',{0:'无操作',1:'恢复出厂参数，不包括电机参数'},0);
add('FP-02','功能参数组显示选择','个位 U 组 / 十位 A 组，各位 0 不显示、1 显示',11,null);
choice('FP-04','参数显示选择',['显示所有参数','显示常用参数'],1);
add('U0-00','运行频率','监视项','—',null,'Hz',null,'协议监测点 1001H，U0 组地址未确认');
function hex(n){return n===null?'待核实':n.toString(16).padStart(4,'0').toUpperCase()+'H';}
function describe(a,raw,unitCode,resolution){
  if(a===0xf016)return ({1:'候选 0.1 Hz',2:'候选 0.01 Hz'})[raw]||'分辨率待核';
  if([0xf008,0xf00a,0xf00c,0xf00d,0xf00e,0xf104].includes(a)){
    if(resolution==='sim')return (raw/100).toFixed(2)+' Hz';
    if(resolution===1||resolution===2)return '≈ '+(raw/10**resolution).toFixed(resolution)+' Hz';
    return '原值 '+raw+' · 倍率待核';
  }
  if([0xa918,0xa91d,0xf617].includes(a))return '原值 '+raw+' · 待核';
  const r=byAddress.get(a);
  if(!r)return String(raw);
  if(r.labels)return Object.hasOwn(r.labels,raw)?r.labels[raw]:'待核实（原值 '+raw+'）';
  let step=r.step;
  if(a===0xf011||a===0xf012)step=[1,0.1,0.01][unitCode];
  if(!step||a===0xfd0d)return '原值 '+raw;
  const n=(raw*step).toFixed(-Math.log10(step));
  return n+(r.unit?' '+r.unit:'');
}
function detail(r){
  const status=r.address===null?'地址未确认':hex(r.address)+(r.ram===null?' · RAM 未确认':' · RAM '+hex(r.ram));
  return [r.code+' '+r.name+' · 第 '+r.page+' 页',status,r.range+(r.unit?' '+r.unit:''),
    '出厂 '+r.initial+(r.unit&&Number.isFinite(Number(r.initial))?' '+r.unit:'')+
    (r.step&&!r.labels?' · 显示步长 '+r.step:''),r.note].filter(Boolean).join(' ｜ ');
}
function csv(){
  const columns=['手册页','功能码','名称','常规地址','RAM 规则地址（不代表允许写）','设定范围或枚举','单位','显示步长（推算）','出厂值','备注'];
  const line=values=>values.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',');
  return '\ufeff'+[line(columns),...rows.map(r=>line([r.page,r.code,r.name,hex(r.address),hex(r.ram),r.range,r.unit,
    r.labels?'枚举':r.step??'待核实',r.initial,[r.note,r.code.startsWith('A9')?'A9 常规地址按 R3 推算，RAM 未确认':''].filter(Boolean).join('。')]))].join('\r\n')+'\r\n';
}
const api={rows,byAddress,describe,detail,csv,hex};
if(typeof module!=='undefined')module.exports=api;
else globalThis.DriveACatalog=api;
})();
