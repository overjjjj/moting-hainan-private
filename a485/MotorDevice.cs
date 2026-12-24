using System;
using System.IO;
using System.Linq;

// A single open connection is kept from preview through final verification.
sealed class MotorDevice {
 readonly int station;
 readonly Func<byte[],byte[]> exchange;
 bool? wide;
 bool groupIdentity=true,groupSettings=true,groupTime=true,groupA9=true;
 int[] profile;
 public readonly string Endpoint;
 public int State{get;private set;}
 public int Fault{get;private set;}
 public string Stage{get;private set;}
 public string Identity{get{return Endpoint+(profile[0]==0&&profile[1]==0?"":"  产品号 "+profile[0]+"  软件版本 "+profile[1]);}}
 public MotorDevice(int id,string endpoint,Func<byte[],byte[]> io){
  if(id<1||id>247)throw new ArgumentOutOfRangeException("id");
  station=id;Endpoint=endpoint+"  站号 "+id;exchange=io;
 }
 int[] ReadWords(int address,int count){
  var q=Bus.Frame(station,3,address,count);
  var r=exchange(q);
  var values=Bus.Words(q,r,wide??(r!=null&&r.Length==6+2*count));
  wide=r[2]==0;
  return values;
 }
 int ReadWord(int address){
  try{return ReadWords(address,1)[0];}
  catch(TimeoutException){return ReadWords(address,1)[0];}
 }
 public int ReadAcceptance(int index){
  string code=Parameter.AcceptanceCodes[index];
  Stage="验收原值 "+code;
  return ReadWord(Parameter.Address(code));
 }
 int[] ReadBlock(int address,int count){
  // Only blocks with distinct response lengths can be retried. Single-word
  // responses do not carry an address and may belong to a previous request.
  try{return ReadWords(address,count);}
  catch(TimeoutException){
   Stage+="（只读重试 1/1）";
   return ReadWords(address,count);
  }
 }
 int ReadOptional(int address,int fallback){
  try{return ReadWord(address);}
  catch(Bus.InvalidAddressException ex){if(ex.Standard)return fallback;throw;}
 }
 int[] TryBlock(ref bool enabled,int address,int count){
  if(!enabled)return null;
  try{return ReadBlock(address,count);}
  catch(Bus.InvalidAddressException){enabled=false;return null;}
 }
 int[] ReadIdentity(){
  // Include F7-09 so an unsolicited two-word voltage frame cannot match.
  var block=TryBlock(ref groupIdentity,0xf709,3);
  return block==null?new[]{ReadOptional(0xf70a,0),ReadOptional(0xf70b,0)}:new[]{block[1],block[2]};
 }
 int[] CheckProfile(){
  var id=ReadIdentity();
  var settings=TryBlock(ref groupSettings,0xf015,4);
  return new[]{id[0],id[1],0,settings==null?ReadWord(0xf016):settings[1],
   settings==null?ReadOptional(0xf018,0):settings[3],0};
 }
 void Status(){
  Fault=ReadWord(0x8000);State=ReadWord(0x3000);
 }
 int?[] ReadA9(){
  Stage="A9-00 至 A9-07";
  if(groupA9){
   try{return ReadWords(0xa900,8).Select(n=>(int?)n).ToArray();}
   catch(Bus.InvalidAddressException){groupA9=false;}
  }
  var values=new int?[A9Setting.All.Length];
  for(int i=0;i<values.Length;i++){
   var f=A9Setting.All[i];Stage=f.Code;
   try{values[i]=ReadWord(f.Address);}
   catch(Bus.InvalidAddressException){values[i]=null;}
  }
  return values;
 }
 public MotorConfig Read(bool includeA9=false){
  Stage="设备条件";
  var p=CheckProfile();
  var config=ReadParameters(p,true);
  if(includeA9)config=config.WithA9(ReadA9());
  Stage="故障及状态";Status();
  return config;
 }
 public MotorConfig VerifySingle(){
  if(profile==null)throw new IOException("请先读取设备");
  return ReadParameters((int[])profile.Clone(),false);
 }
 MotorConfig ReadParameters(int[] p,bool checkTime){
  Stage="电机参数";
  var motor=ReadBlock(0xf100,6);
  Stage="运行参数";
  var basic=checkTime?TryBlock(ref groupTime,0xf008,12):null;
  if(checkTime)p[2]=basic==null?ReadWord(0xf013):basic[11];
  if(p[2]!=1||p[3]!=2||p[4]!=0)
   throw new IOException("仅支持 F0-19=1、F0-22=2、F0-24=0。实际值 "+p[2]+" / "+p[3]+" / "+p[4]);
  if(basic==null)basic=ReadBlock(0xf008,11);
  p[5]=basic[0xf00e-0xf008];
  if(profile!=null&&!p.SequenceEqual(profile))throw new IOException("产品号、版本或参数条件变化，请重新读取");
  profile=p;
  // 仅提取模板字段，跳过电机类型和 F0 组中的其他参数。
  var values=MotorConfig.Fields.Select(f=>f.Address>=0xf100?motor[f.Address-0xf100]:basic[f.Address-0xf008]).ToArray();
  return new MotorConfig(Identity,values);
 }
 void CheckTarget(MotorConfig target){
  if(profile==null)throw new IOException("请先读取设备");
  if(target[7]<profile[5])throw new IOException("目标上限频率低于设备 F0-14 下限");
 }
 void RequireStopped(){
  if(State!=3||Fault!=0)throw new IOException("禁止写入  "+Readout.State(State)+"  "+Readout.Fault(Fault,true));
 }
 // Read() has just refreshed the profile, state and fault together.
 public MotorConfig ReadForWrite(MotorConfig target){
  var snapshot=Read(target.HasA9);
  CheckTarget(target);RequireStopped();
  return snapshot;
 }
 public void FaultReset(){
  Stage="故障复位";
  var q=Bus.Frame(station,6,0x2000,7);
  Bus.Decode(q,exchange(q));
  Stage="故障及状态";Status();
 }
 public void Save(int index,int prior,MotorConfig target,bool persistent,bool first){
  var field=MotorConfig.AllFields[index];
  bool a9=index>=MotorConfig.Fields.Length;
  if(!target.Has(index)||a9&&persistent)throw new IOException("A9 仅允许明确填写的临时 RAM 目标");
  Stage="设备复核";
  CheckTarget(target);
  if(!first&&!ReadIdentity().SequenceEqual(profile.Take(2)))throw new IOException("产品号或版本变化，请重新读取");
  Stage="原值复核";
  if(ReadWord(field.Address)!=prior)throw new IOException("原值已变化，请重新读取");
  Stage="故障及状态";Status();RequireStopped();
  var q=Bus.Frame(station,6,persistent?field.Address:Parameter.Ram(field.Address),target[index]);
  Stage="写入应答";
  try{
   Bus.Decode(q,exchange(q));
   Stage="写后回读";
   int actual=ReadWord(field.Address);
   if(actual!=target[index])throw new IOException("回读不一致，实际原值 "+actual);
  }catch(TimeoutException ex){
   // A block response has a different length from either outstanding reply.
   string result;
   try{
    int start=a9?0xa900:field.Address>=0xf100?0xf100:0xf008;
    int raw=ReadWords(start,a9?8:start==0xf100?6:11)[field.Address-start];
    result=(raw==target[index]?"即时核对一致":"核对不一致")+"，实读 "+field.Format(raw)+" "+field.Unit;
   }catch(Exception check){result="核对未完成 "+check.Message;}
   throw new IOException(ex.Message+"。"+result+"，已停止，未重写");
  }
 }
}
