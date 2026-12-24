using System;
using System.Globalization;
using System.Linq;

class A9SettingTests {
 static void Check(bool ok,string name){
  if(!ok)throw new Exception(name);
  Console.WriteLine("PASS "+name);
 }
 static void Main(){
  // The input box always uses a decimal point regardless of Windows locale.
  System.Threading.Thread.CurrentThread.CurrentCulture=CultureInfo.GetCultureInfo("de-DE");
  var names=new[]{"低电流判断值","低电流连续运行延时","ER70 自动复位延时","高电流判断值",
   "高电流连续运行延时","反转／正转各运行时间","正反转循环次数","ER71 自动复位延时"};
  for(int i=0;i<8;i++){
   var field=A9Setting.Find(0xa900+i);
   bool amps=i==0||i==3;
   int raw;
   Check(field!=null&&field.Name==names[i]&&field.Code=="A9-0"+i&&Parameter.Ram(field.Address)==0x4900+i&&
    field.Format(1234)==(amps?"12.34 A":i==6?"1234 次":"1234 秒")&&field.TryRaw(amps?"12.34":"1234",out raw)&&raw==1234,
    "A9-0"+i+" mapping and units");
   foreach(int n in new[]{0,1,10,99,100,1234,65535}){
    if(!field.TryRaw(field.Number(n),out raw)||raw!=n)throw new Exception("round trip "+field.Code);
   }
   foreach(string bad in new[]{"","-1","1,5","1e2","0.001",amps?"655.36":"65536",amps?"1.234":"1.5"}){
    if(field.TryRaw(bad,out raw))throw new Exception("accepted "+bad);
   }
  }
  Check(A9Setting.All.Length==8&&A9Setting.Find(0xa908)==null&&A9Setting.Find(0x4901)==null&&
   Parameter.AcceptanceCodes.All(c=>A9Setting.Find(Parameter.Address(c))==null&&Parameter.AcceptanceOnly(Parameter.Address(c))),
   "only eight presets, old five still protected");
  // Verify byte layout against fixed input vectors. No port or MQTT client.
  foreach(bool wide in new[]{false,true}){
   var q=new[]{Bus.Frame(7,3,0xa903,1),Bus.Frame(7,6,0x4903,1234),Bus.Frame(7,3,0xa903,1)};
   int step=0;
   var p=new Parameter(7,frame=>{
    if(!q[step++].SequenceEqual(frame))throw new Exception("unexpected frame");
    if(step==2)return frame;
    byte lo=step==1?(byte)176:(byte)210;
    return wide?Bus.Pack(7,3,0,2,4,lo):Bus.Pack(7,3,2,4,lo);
   });
   int target;
   var f=A9Setting.Find(0xa903);
   Check(f.TryRaw("12.34",out target)&&f.Format(p.Save(f.Address,1200,target,false))=="12.34 A"&&step==3,
    "RAM address, original and readback wide="+wide);
  }
 }
}
