using System;
using System.Linq;
class Readout {
 public static int[] Passive(byte[] bytes,bool extended){
  return extended?Bus.Words(Bus.Frame(1,3,0x1001,7),bytes,bytes!=null&&bytes.Length==20):Bus.Voltage(bytes);
 }
 public static int[] Query(Func<byte[],byte[]> request){
  var q=Bus.Frame(1,3,0x1001,7);
  var raw=request(q);
  bool wide=raw!=null&&raw.Length==20;
  var values=Bus.Words(q,raw,wide);
  var state=Bus.Frame(1,3,0x3000,1);
  int s=Bus.Decode(state,request(state),wide);
  var fault=Bus.Frame(1,3,0x8000,1);
  int f=Bus.Decode(fault,request(fault),wide);
  return values.Concat(new[]{s,f}).ToArray();
 }
 public static string Display(int address,int value,bool simulated,bool includeRaw=true){
  switch(address){
   case 0x1002:return (value/10.0).ToString("F1")+" V";
   case 0x3000:return State(value);
   case 0x8000:return Fault(value,true);
   case 0x1001:if(simulated)return (value/100.0).ToString("F2")+" Hz";break;
   case 0x1003:if(simulated)return value+" V";break;
   case 0x1004:if(simulated)return (value/100.0).ToString("F2")+" A";break;
   case 0x1007:if(simulated)return value+" rpm";break;
  }
  return includeRaw?"原值 "+value:null;
 }
 public static string State(int n){
  return n==1?"正转运行":n==2?"反转运行":n==3?"停机":"未知 "+n;
 }
 public static string Fault(int f,bool isf){
  if(isf){
   if(f==0)return "无故障  0000";
   if(f==99)return "99 · 未连接电机";
   if(f==8)return "0008 电阻过载";
   if(f==14)return "000E 模块过热";
   if(f==17)return "0011 接触器异常";
   if(f==20)return "0014 编码器异常";
   if(f==22)return "0016 硬件故障";
   if(f==30)return "001E 掉载";
   if(f==41)return "0029 切换电机";
   if(f==43)return "002B 超速";
   if(f==45)return "002D 电机过温";
   if(f==90)return "005A 编码器线数";
   if(f==91)return "005B 未接编码器";
   if(f==92)return "005C 初始位置";
   if(f==94)return "005E 速度反馈";
   if(f>45)return f.ToString("X4")+" 未定义";
  }
  string[] names="正常||加速过流|减速过流|恒速过流|加速过压|减速过压|恒速过压||欠压|驱动器过载|电机过载|输入缺相|输出缺相|驱动器过热|外部故障|通信异常||电流检测故障|参数辨识故障||参数读写异常||对地短路|||运行时间到|自定义故障1|自定义故障2|上电时间到||反馈异常".Split('|');
  string n=f<names.Length?names[f]:f==40?"快速限流":f==42?"速度偏差大":f==51?"初始位置错误":f==52?"同步偏差大":f==53?"定位偏差大":"";
  return f==0?"无故障":f.ToString("X4")+" "+(isf&&n==""?"未定义":n);
 }
}
