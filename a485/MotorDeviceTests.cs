using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

class MotorDeviceTests {
 internal class Fake {
  public bool Wide;
  public int FailAt;
  public string Failure;
  public List<int> Writes=new List<int>();
  public List<string> Reads=new List<string>();
  public Dictionary<int,int> Values=new Dictionary<int,int>{
   {0xf70a,314},{0xf70b,12},{0xf013,1},{0xf016,2},{0xf018,0},{0xf00e,0},
   {0x3000,3},{0x8000,0},{0xf101,55},{0xf102,380},{0xf103,1100},{0xf104,5000},{0xf105,1450},
   {0xf008,5000},{0xf00a,5000},{0xf00c,5000},{0xf011,30},{0xf012,35}
  };
  public Dictionary<int,int> Saved;
  public MotorDevice Device;
  public MotorSession Session;
  public Fake(){
   Saved=new Dictionary<int,int>(Values);
   Device=new MotorDevice(7,"内存测试",Exchange);Session=new MotorSession(Device);
  }
  public byte[] Exchange(byte[] q){
   if(q[0]!=7)throw new Exception("unexpected station");
   int a=q[2]*256+q[3],v=q[4]*256+q[5];
   if(q[1]==3){
    Reads.Add(a.ToString("X4")+"/"+v);
    var data=new List<byte>{7,3};
    if(Wide)data.Add(0);
    data.Add((byte)(2*v));
    for(int j=0;j<v;j++){
     int raw;
     if(!Values.TryGetValue(a+j,out raw)){
      if(v==1)throw new Exception("unexpected address");
      raw=123+j;
     }
     data.Add((byte)(raw>>8));data.Add((byte)raw);
    }
    return Bus.Pack(data.ToArray());
   }
   int key=a<0x1000?a+0xf000:a>=0x4900&&a<=0x4907?a+0x6000:a;
   if(q[1]!=6||!(MotorConfig.Fields.Any(f=>f.Address==key)||a>=0x4900&&a<=0x4907))throw new Exception("unexpected operation");
   Writes.Add(a);Values[key]=v;if(a==key)Saved[key]=v;
   if(Writes.Count==FailAt){
    switch(Failure){
     case "timeout":throw new TimeoutException("lost acknowledgement");
     case "echo":return Bus.Frame(7,6,a,v+1);
     case "mismatch":Values[key]--;break;
     case "run":Values[0x3000]=1;break;
     case "fault":Values[0x8000]=99;break;
     case "changed":Values[0xf70b]++;break;
     case "linked":Values[0xf102]++;break;
    }
   }
   return q;
  }
 }
 static void Check(bool ok,string text){
  if(!ok)throw new Exception(text);
  Console.WriteLine("PASS "+text);
 }
 static void Reject(Action action,string text){
  try{action();}catch(Exception ex){
   if(ex is IOException||ex is InvalidOperationException||ex is ArgumentOutOfRangeException){
    Console.WriteLine("PASS rejected "+text+" "+ex.Message);return;
   }
   throw;
  }
  throw new Exception("accepted "+text);
 }
 static void Main(){
  var target=MotorConfig.Load("ISF100B-7.5kW.xml");
  var dir=Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"Single-"+Guid.NewGuid().ToString("N"))).FullName;
  Console.WriteLine("Artifacts "+dir);
  var preset=MotorConfig.Hainan();
  var all=new Fake();
  int[] initial={10,220,580,16666,2000,10000,17000,17000,50,10};
  for(int i=0;i<initial.Length;i++)all.Values[MotorConfig.Fields[i].Address]=initial[i];
  var start=all.Session.Read();all.Reads.Clear();
  all.Session.Apply(start,preset,Path.Combine(dir,"hainan.xml"));
  Check(all.Session.Verified!=null&&all.Writes.Count==10&&all.Reads.Count==61&&
   all.Writes.All(a=>a<0x1000)&&Enumerable.Range(0,10).All(i=>all.Session.Verified[i]==target[i]),
   "301 baseline: 71 requests, 10 RAM writes, matches XML");
  all.Writes.Clear();
  all.Session.Apply(all.Session.Read(),preset,Path.Combine(dir,"same.xml"));
  Check(all.Writes.Count==0&&all.Session.Verified!=null,"matching preset never writes");
  Reject(()=>new MotorDevice(0,"",null),"broadcast");
  Reject(()=>new MotorDevice(248,"",null),"high station");
  foreach(bool wide in new[]{false,true}){
   var extra=new Fake{Wide=wide};
   int[] addresses={0xa916,0xa91c,0xa91d,0xa918,0xf617};
   for(int i=0;i<addresses.Length;i++){
    extra.Values[addresses[i]]=400+i;
    Check(extra.Device.ReadAcceptance(i)==400+i&&extra.Writes.Count==0,"raw read only "+addresses[i].ToString("X4")+" wide="+wide);
   }
  }
  for(int i=0;i<10;i++){
   var one=new Fake();
   var prior=one.Session.Read();
   int raw=prior[i]+(i==5||i==3||i==7?-1:1);
   if(i==7){one.Values[0xf008]=4200;prior=one.Session.Read();}
   var goal=prior.SingleChange(i,raw);
   one.Reads.Clear();
   one.Session.Apply(prior,goal,Path.Combine(dir,"single-"+i+".xml"));
   Check(one.Reads.Count==12&&one.Reads.Skip(10).SequenceEqual(new[]{"F100/6","F008/11"}),"single RAM 13 requests with two-block verification");
   var field=MotorConfig.Fields[i];
   Check(one.Session.Verified!=null&&one.Writes.SequenceEqual(new[]{Parameter.Ram(field.Address)})&&
    one.Values[field.Address]==raw&&one.Saved[field.Address]==prior[i],"single RAM only "+field.Code);
  }
  var interrupted=new Fake();
  var check=new MotorSession(new MotorDevice(7,"post",q=>{
   if(interrupted.Writes.Count!=0&&q[5]==11)throw new TimeoutException("F008H");
   return interrupted.Exchange(q);
  }));
  var baseLine=check.Read();
  var outcome=check.Apply(baseLine,baseLine.SingleChange(2,1200),Path.Combine(dir,"partial-check.xml"));
  Check(check.Verified==null&&outcome[2]=="回读一致"&&check.Error.Contains("已回读一致")&&interrupted.Writes.Count==1,"post-check timeout keeps successful field without rewriting");
  var slow=new Fake();int attempts=0;
  var retry=new MotorDevice(7,"slow",q=>{
   if(q[5]==6&&++attempts==1)throw new TimeoutException();
   return slow.Exchange(q);
  });
  Check(retry.Read()[0]==55&&attempts==2&&slow.Writes.Count==0,"one retry for lost block read");
  int delayed=0;
  var late=new MotorDevice(7,"late",q=>{
   if(q[5]==6&&++delayed==1)throw new TimeoutException();
   if(q[5]==12)return slow.Exchange(Bus.Frame(7,3,0xf100,6));
   return slow.Exchange(q);
  });
  Reject(()=>late.Read(),"late F1 reply during F0 block");
  foreach(bool after in new[]{false,true}){
   var f=new Fake();
   bool lost=false,armed=false;
   var session=new MotorSession(new MotorDevice(7,"single",q=>{
    if(armed&&q[1]==3&&q[2]==0xf1&&q[3]==3&&q[5]==1&&(f.Writes.Count!=0)==after){
     lost=true;throw new TimeoutException("F103H");
    }
    return f.Exchange(q);
   }));
   var prior=session.Read();armed=true;
   var report=session.Apply(prior,prior.SingleChange(2,1200),Path.Combine(dir,"F103-"+after+".xml"));
   Check(lost&&session.Verified==null&&f.Writes.Count==(after?1:0)&&
    (after?session.Error.Contains("核对一致"):report[2]=="未写入"),"F103 timeout "+(after?"after write, checked via block":"before write, no publish"));
  }
  var blocked=new Fake();
  blocked.Values[0x8000]=99;
  var disabled=blocked.Session.Read();
  Reject(()=>blocked.Session.Apply(disabled,disabled.SingleChange(2,1200),Path.Combine(dir,"no-motor.xml")),"single with fault 99");
  Check(blocked.Writes.Count==0,"no write on fault 99");
  foreach(bool wide in new[]{false,true}){
   var grouped=new Fake{Wide=wide};
   grouped.Values[0xf008]=4200;grouped.Values[0xf00c]=4900;
   var snapshot=grouped.Session.Read();
   Console.WriteLine("Preview "+string.Join(" ",grouped.Reads));
   Check(grouped.Reads.SequenceEqual(new[]{"F709/3","F015/4","F100/6","F008/12","8000/1","3000/1"})&&
    MotorConfig.Fields.Select((field,i)=>snapshot[i]==grouped.Values[field.Address]).All(x=>x),
    "6 requests, 4 blocks, all fields mapped wide="+wide);
   var f=new Fake{Wide=wide};var before=f.Session.Read();
   f.Reads.Clear();
   var file=Path.Combine(dir,"RAM-"+wide+".xml");
   f.Session.Apply(before,target,file);
   Check(f.Reads.Count+f.Writes.Count==65,"9 RAM changes in 65 requests including checks");
   Check(f.Session.Verified!=null&&f.Writes.SequenceEqual(new[]{10,12,8,260,257,259,261,17,18}),"9 RAM changes station 7 wide="+wide);
   Check(MotorConfig.Load(file)[0]==55&&f.Values[0xf101]==75&&f.Saved[0xf101]==55,"backup before writes and RAM isolated");
   f.Values=new Dictionary<int,int>(f.Saved);
   Check(f.Session.Read()[0]==55,"simulated power cycle loses RAM");
   f.Session.Apply(f.Session.Read(),target,Path.Combine(dir,"temp-"+wide+".xml"));
   f.Writes.Clear();
   f.Session.Apply(f.Session.Read(),target,Path.Combine(dir,"save-"+wide+".xml"),true);
   f.Values=new Dictionary<int,int>(f.Saved);
   Check(f.Session.Verified!=null&&f.Writes.Distinct().Count()==10&&f.Writes.All(a=>a>=0xf000)&&
    MotorConfig.Fields.Select((field,i)=>f.Values[field.Address]==target[i]).All(x=>x),"save all after RAM and simulated power cycle");
   f.Session.Apply(f.Session.Read(),MotorConfig.Load(file),Path.Combine(dir,"restore-"+wide+".xml"),true);
   Check(f.Session.Verified!=null&&f.Saved[0xf101]==55,"restore snapshot");
  }
  var legacy=new Fake();int unsupported=0;
  var fallback=new MotorDevice(7,"legacy",q=>{
   if(q[5]==3||q[5]==4||q[5]==12){unsupported++;return Bus.Pack(7,3,128,1,0,4);}
   return legacy.Exchange(q);
  });
  Check(fallback.Read()[0]==55&&fallback.Read()[9]==35&&unsupported==3&&legacy.Reads.Count==18,"unsupported blocks use original reads once per connection");
  foreach(string issue in new[]{"crc","short","exception"}){
   var f=new Fake();
   var d=new MotorDevice(7,"block",q=>{
    if(q[5]!=12&&q[5]!=11)return f.Exchange(q);
    if(issue=="exception")return Bus.Pack(7,131,2);
    if(issue=="short")return Bus.Pack(7,3,2,0,1);
    var response=f.Exchange(q);
    if(issue=="crc")response[5]^=1;
    return response;
   });
   Reject(()=>d.Read(),"block "+issue);
   Check(f.Writes.Count==0,"no writes on "+issue);
  }
  var partial=new Fake{FailAt=1,Failure="timeout"};
  partial.Session.Apply(partial.Session.Read(),target,Path.Combine(dir,"lost.xml"));
  Check(partial.Session.Error.Contains("核对一致")&&partial.Writes.Count==1&&partial.Session.Verified==null,"lost ACK checked once and stopped");
  partial.Session.Apply(partial.Session.Read(),target,Path.Combine(dir,"resume.xml"));
  Check(partial.Session.Verified!=null&&partial.Writes.Count==9&&partial.Writes.Distinct().Count()==9,"fresh preview skips previously applied RAM field");
  foreach(int a in new[]{0xf013,0xf016,0xf018,0xf70a,0xf70b,0xf00e,0xf101,0x3000,0x8000}){
   var f=new Fake();var preview=f.Session.Read();
   f.Values[a]=a==0x8000?99:f.Values[a]+1;
   Reject(()=>f.Session.Apply(preview,target,Path.Combine(dir,"blocked.xml")),a.ToString("X4"));
   if(f.Writes.Count!=0)throw new Exception("unexpected write");
  }
  foreach(int a in new[]{0xf013,0xf016,0xf018}){
   var f=new Fake();f.Values[a]++;
   Reject(()=>f.Session.Read(),"unsupported profile "+a.ToString("X4"));
  }
  var mixed=new Fake();var baseline=mixed.Session.Read();mixed.Wide=true;
  Reject(()=>mixed.Session.Apply(baseline,target,Path.Combine(dir,"mixed.xml")),"format change");
  var collision=new Fake();string reserved=Path.Combine(dir,"reserved.xml");
  File.WriteAllText(Path.ChangeExtension(reserved,"txt"),"existing");
  Reject(()=>collision.Session.Apply(collision.Session.Read(),target,reserved),"report collision");
  Check(collision.Writes.Count==0,"no writes without report");
  foreach(string failure in new[]{"timeout","echo","mismatch","run","fault","changed","linked"}){
   var f=new Fake{FailAt=1,Failure=failure};
   var file=Path.Combine(dir,failure+".xml");
   f.Session.Apply(f.Session.Read(),target,file);
   Check(f.Session.Verified==null&&f.Session.Error!=""&&f.Writes.Count==(failure=="linked"?9:1)&&
    File.ReadAllText(Path.ChangeExtension(file,"txt")).Contains("已停止"),failure+" failed closed "+f.Session.Error);
  }
 }
}
