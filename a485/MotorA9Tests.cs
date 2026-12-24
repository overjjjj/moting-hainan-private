using System;
using System.IO;
using System.Linq;
using System.Xml.Linq;

class MotorA9Tests {
 static void Check(bool ok,string text){if(!ok)throw new Exception(text);Console.WriteLine("PASS "+text);}
 static void Reject(Action action,string text){
  try{action();}catch(Exception e){
   if(e is InvalidDataException||e is IOException||e is InvalidOperationException){
    Console.WriteLine("PASS rejected "+text);return;
   }
   throw;
  }
  throw new Exception("accepted "+text);
 }
 static MotorDeviceTests.Fake Fixture(bool wide=false){
  var f=new MotorDeviceTests.Fake{Wide=wide};
  for(int i=0;i<8;i++)f.Values[0xa900+i]=100+i;
  return f;
 }
 static int Main(){
  try{Run();return 0;}catch(Exception e){Console.WriteLine(e);return 1;}
 }
 static void Run(){
  var root=Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"MotorA9-"+Guid.NewGuid().ToString("N"))).FullName;
  Func<string,string> file=n=>Path.Combine(root,n+".xml");
  var old=MotorConfig.Load("ISF100B-7.5kW.xml");
  var released=MotorConfig.Load("ISF100B-7.5kW-A9.xml");
  Check(!released.HasA9&&released.A9Read&&Enumerable.Range(0,10).All(i=>old[i]==released[i]),"release XML keeps 10 base values and no A9 defaults");
  Check(!old.HasA9&&Enumerable.Range(10,8).All(i=>!old.Has(i)),"1.0 contains no A9 targets");
  old.Save(file("blank"),false,true);
  var empty=XElement.Load(file("blank"));
  Check(empty.Element("A9").Elements().Count()==8&&!MotorConfig.Load(file("blank")).HasA9,"eight empty XML slots do not select zero");
  var explicitValues=new int?[]{1234,null,0,999,null,null,106,55};
  var goal=old.WithA9(explicitValues);
  goal.Save(file("targets"),false,true);
  var loaded=MotorConfig.Load(file("targets"));
  Check(loaded.HasA9&&loaded[10]==1234&&loaded[12]==0&&loaded[13]==999&&!loaded.Has(11)&&!loaded.Has(14)&&!loaded.Has(15),"XML sparse targets and explicit zero");
  var sample=XElement.Load(file("targets"));
  Check(sample.Element("A9").Element("A9-00").Value=="12.34"&&sample.Element("A9").Element("A9-03").Value=="9.99","XML physical amps");
  Action<Action<XElement>,string> bad=(change,name)=>{
   var node=new XElement(sample);change(node.Element("A9"));node.Save(file("bad"));
   Reject(()=>MotorConfig.Load(file("bad")),name);
  };
  bad(g=>g.Add(new XElement(g.Element("A9-00"))),"duplicate A9");
  bad(g=>g.Add(new XElement("A9-22",42)),"old acceptance as A9");
  bad(g=>g.Element("A9-03").SetAttributeValue("unit","%"),"percent is not amps");
  bad(g=>g.Element("A9-03").Value="0.001","extra decimal");
  bad(g=>g.Element("A9-01").Value="0.1","fractional seconds");
  bad(g=>g.Element("A9-06").Value="-1","negative cycle count");
  bad(g=>g.Element("A9-07").Value="65536","16 bit overflow");
  bad(g=>g.Element("A9-04").Value="1e3","exponential format");
  foreach(bool wide in new[]{false,true}){
   var f=Fixture(wide);var session=f.Session;
   var initial=session.Read(true);
   Check(f.Reads.Count==7&&f.Reads.Contains("A900/8")&&initial[17]==107,"one extra query for all A9 wide="+wide);
   var results=session.Apply(initial,loaded,file("combined"+wide));
   Check(session.Verified!=null&&f.Writes.Count==13&&f.Writes.Skip(9).SequenceEqual(new[]{0x4900,0x4902,0x4903,0x4907})&&
    f.Values[0xa902]==0&&f.Values[0xa901]==101&&results[11].Contains("未填写")&&results[16].Contains("相同"),"base plus explicit different A9 only wide="+wide);
   var bak=MotorConfig.Load(file("combined"+wide));
   Check(bak[10]==100&&bak[12]==102&&!bak.Has(11)&&!bak.Has(16),"backup contains affected A9 only");
   f.Writes.Clear();session.Apply(session.Verified,loaded,file("same"+wide));
   Check(session.Verified!=null&&f.Writes.Count==0&&!File.Exists(file("same"+wide)),"identical combined goal is a no-op");
   session.Apply(session.Verified,bak,file("restore"+wide));
   Check(session.Verified!=null&&session.Verified[12]==102&&session.Verified[10]==100&&f.Writes.Count==13,"backup restore and final group verification");
   f.Writes.Clear();var prior=session.Read(true);
   var all=prior.WithA9(Enumerable.Range(0,8).Select(i=>(int?)(39+i)).ToArray());
   session.Apply(prior,all,file("only"+wide));
   Check(session.Verified!=null&&f.Writes.SequenceEqual(Enumerable.Range(0x4900,8)),"all eight RAM addresses, no base write");
   f.Writes.Clear();session.Apply(session.Read(true),old,file("old"+wide));
   Check(session.Verified!=null&&!f.Writes.Any(a=>a>=0x4900),"old template never writes A9");
   var inv=Fixture(wide);
   var fallback=new MotorSession(new MotorDevice(7,"fallback",q=>{
    if(q[2]==0xa9&&(q[5]==8||q[3]==1))return wide?Bus.Pack(7,3,128,1,0,4):Bus.Pack(7,131,2);
    return inv.Exchange(q);
   }));
   var src=fallback.Read(true);
   Check(src.Has(10)&&!src.Has(11)&&src[17]==107,"invalid address skipped and next read continues");
   Reject(()=>fallback.Apply(src,old.WithA9(new int?[]{null,1,null,null,null,null,null,null}),file("invalid"+wide)),"target without valid preview");
   Check(inv.Writes.Count==0,"no partial base write on missing A9");
   fallback.Apply(src,src.WithA9(new int?[]{null,null,null,null,null,null,null,0}),file("supported"+wide));
   Check(fallback.Verified!=null&&inv.Writes.SequenceEqual(new[]{0x4907}),"unsupported and blank field does not block valid A9");
  }
  foreach(string reason in new[]{"stale","fault","running","persistent","not-read"}){
   var f=Fixture();var snap=f.Session.Read(reason!="not-read");
   if(reason=="stale")f.Values[0xa900]++;
   if(reason=="fault")f.Values[0x8000]=99;
   if(reason=="running")f.Values[0x3000]=1;
   Reject(()=>f.Session.Apply(snap,loaded,file(reason),reason=="persistent"),reason);
   Check(f.Writes.Count==0,reason+" has zero writes");
  }
  foreach(string failure in new[]{"timeout","mismatch","echo","run","fault"}){
   var f=Fixture();f.FailAt=1;f.Failure=failure;var s=f.Session;var snap=s.Read(true);
   s.Apply(snap,snap.WithA9(explicitValues),file("fail"+failure));
   Check(s.Verified==null&&f.Writes.SequenceEqual(new[]{0x4900})&&(failure!="timeout"||f.Reads.Last()=="A900/8"),"failed "+failure+" stops with one write and no retry");
  }
 }
}
