using System;
using System.IO;
using System.Linq;
using System.Xml;
using System.Collections.Generic;
using System.Globalization;

class MotorTests {
 static void Check(bool ok,string text){
  if(!ok)throw new Exception(text);
  Console.WriteLine("PASS "+text);
 }
 static void Reject<T>(Action action,string text) where T:Exception{
  try{action();}catch(T){Console.WriteLine("PASS rejected "+text);return;}
  throw new Exception("accepted "+text);
 }
 static bool Same(MotorConfig a,MotorConfig b){
  return a.Name==b.Name&&Enumerable.Range(0,10).All(i=>a[i]==b[i]);
 }
 static void Main(){
  System.Threading.Thread.CurrentThread.CurrentCulture=CultureInfo.GetCultureInfo("fr-FR");
  string sample="ISF100B-7.5kW.xml",xml=File.ReadAllText(sample);
  var target=MotorConfig.Load(sample);
  int[] expected={75,380,1200,9333,2800,7000,10000,10000,100,200};
  Check(Enumerable.Range(0,10).All(i=>target[i]==expected[i]),"10 raw values "+string.Join(",",expected));
  Check(MotorConfig.Fields.Select(f=>f.Address).SequenceEqual(new[]{0xf101,0xf102,0xf103,0xf104,0xf105,0xf008,0xf00a,0xf00c,0xf011,0xf012}),"10 register addresses");
  string dir=Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"MotorTest-"+Guid.NewGuid().ToString("N"))).FullName;
  Console.WriteLine("Artifacts "+dir);
  string exported=Path.Combine(dir,"export.xml"),invalid=Path.Combine(dir,"invalid.xml");
  target.Save(exported,false);
  Check(Same(target,MotorConfig.Load(exported))&&File.ReadAllText(exported).Contains("93.33"),"XML export and reimport under fr-FR");
  foreach(var pair in new[]{
   new[]{"ISF100B","ISF100C"},new[]{"C厂","A厂"},new[]{"version=\"1.0\">","version=\"2.0\">"},
   new[]{"</Motor>","<RatedPower unit=\"kW\">5</RatedPower></Motor>"},new[]{"</Operation>","<A9-22>42</A9-22></Operation>"},
   new[]{"<RatedVoltage unit=\"V\">380</RatedVoltage>",""},new[]{"rpm","Hz"},new[]{"93.33","93.333"},
   new[]{"7.5</","75</"},new[]{">12</",">-1</"},new[]{">70</",">110</"},new[]{">20</",">6553.6</"},
   new[]{"<Motor>","<Motor station=\"2\">"},new[]{"93.33","100.01"}}){
   File.WriteAllText(invalid,xml.Replace(pair[0],pair[1]));
   Reject<InvalidDataException>(()=>MotorConfig.Load(invalid),pair[0]+" -> "+pair[1]);
  }
  File.WriteAllText(invalid,"<!DOCTYPE MotorConfig><MotorConfig/>");
  Reject<XmlException>(()=>MotorConfig.Load(invalid),"DTD");
  File.Delete(invalid);
  foreach(bool wide in new[]{false,true}){
   var bus=MotorSession.SimulatedMotor();bus.Wide=wide;
   var writes=new List<int>();
   var session=new MotorSession(q=>{
    if(q[1]==6)writes.Add(q[2]*256+q[3]);
    return bus.Respond(q);
   });
   string file=Path.Combine(dir,wide?"wide.xml":"standard.xml");
   var before=session.Read();session.Running=true;
   Reject<InvalidOperationException>(()=>session.Apply(before,target,file),"running");
   session.Running=false;
   Reject<IOException>(()=>session.Apply(before,target,exported),"backup collision");
   Check(writes.Count==0&&!File.Exists(file),"no writes before backup");
   var result=session.Apply(before,target,file);
   Check(Same(session.Read(),target)&&Same(before,MotorConfig.Load(file)),"apply + valid backup wide="+wide);
   Check(writes.SequenceEqual(new[]{10,12,8,0x104,0x101,0x103,0x105,17,18}),"only 9 changed RAM registers, limits first");
   Check(result.Count(x=>x=="回读一致")==9&&result[1]=="相同，跳过"&&File.ReadAllText(Path.ChangeExtension(file,"txt")).Contains("配置完成"),"report");
   writes.Clear();
   Reject<InvalidOperationException>(()=>session.Apply(before,target,file),"stale original");
   session.Apply(session.Read(),target,file);
   Check(writes.Count==0,"stale and identical values cause zero writes");
   session.Apply(session.Read(),MotorConfig.Load(file),Path.Combine(dir,"restore-"+wide+".xml"));
   Check(Same(session.Read(),before)&&writes.Last()==10,"restore 10 original values, maximum reduced last");
  }
  var mock=MotorSession.SimulatedMotor();int count=0;bool corrupt=false;
  var partial=new MotorSession(q=>{
   if(corrupt){corrupt=false;return Bus.Pack(1,3,2,0,0);}
   if(q[1]==6&&++count==2)corrupt=true;
   return mock.Respond(q);
  });
  var outcome=partial.Apply(partial.Read(),target,Path.Combine(dir,"partial.xml"));
  Check(count==2&&outcome[6]=="回读一致"&&outcome[7]=="失败，需复核"&&outcome.Count(x=>x=="未执行")==7,"readback mismatch stops batch without retry");
  Check(File.ReadAllText(Path.Combine(dir,"partial.txt")).Contains("回读不一致"),"partial report contains cause");
  Check(Readout.Fault(99,true)=="99 · 未连接电机"&&Readout.Fault(99,false)!="99 · 未连接电机","99 scoped to ISF100B");
 }
}
