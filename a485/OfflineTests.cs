using System;
using System.IO;
using System.Linq;
using System.Globalization;
class OfflineTests {
 static void Check(bool ok,string name){
  if(!ok)throw new Exception(name);
  Console.WriteLine("PASS "+name);
 }
 static void Reject(string name,Action action,string reason=""){
  try{action();}catch(IOException e){Check(e.Message.Contains(reason),name+" -> "+e.Message);return;}
  throw new Exception("accepted "+name);
 }
 static byte[] Hex(string s){
  return Enumerable.Range(0,s.Length/2).Select(i=>Convert.ToByte(s.Substring(2*i,2),16)).ToArray();
 }
 static int[] Replay(params byte[][] frames){
  int i=0;
  return Readout.Query(q=>{
   int address=new[]{0x1001,0x3000,0x8000}[i];
   if(!q.SequenceEqual(Bus.Frame(1,3,address,i==0?7:1)))throw new Exception("query order");
   return frames[i++];
  });
 }
 static void Main(){
  System.Threading.Thread.CurrentThread.CurrentCulture=CultureInfo.InvariantCulture;
  var block=Hex("01030e1b5813f0017c04b0005100520af06628");
  var wide=Hex("0103000e1b5813f0017c04b0005100520af0d7d1");
  var state=Hex("01030200023985");var stateW=Hex("01030002000265cb");
  var fault=Hex("0103020063f86d");var faultW=Hex("010300020063a423");
  var v=Replay(block,state,fault);
  Check(v.SequenceEqual(new[]{7000,5104,380,1200,81,82,2800,2,99}),"standard 19/7/7");
  Check(Replay(wide,stateW,faultW).SequenceEqual(v),"nonstandard 20/8/8");
  foreach(var b in new[]{block,wide}){
   Check(Readout.Passive(b,true).SequenceEqual(v.Take(7)),"passive block "+b.Length+" without state/fault");
   using(var stream=new MemoryStream(b))Check(Bus.Receive(stream.ReadByte).SequenceEqual(b),"stream "+b.Length);
  }
  int[] addresses={0x1001,0x1002,0x1003,0x1004,0x1007,0x3000,0x8000};
  int[] values={v[0],v[1],v[2],v[3],v[6],v[7],v[8]};
  foreach(bool sim in new[]{false,true}){
   string shown=string.Join(" | ",addresses.Select((a,i)=>Readout.Display(a,values[i],sim)));
   Check(shown==(sim?"70.00 Hz | 510.4 V | 380 V | 12.00 A | 2800 rpm | 反转运行 | 99 · 未连接电机":
    "原值 7000 | 510.4 V | 原值 380 | 原值 1200 | 原值 2800 | 反转运行 | 99 · 未连接电机"),(sim?"simulation ":"raw policy ")+shown);
  }
  Check(Readout.State(1)=="正转运行"&&Readout.State(3)=="停机"&&Readout.State(0)=="未知 0","states");
  Check(Readout.Fault(0,true)=="无故障  0000"&&Readout.Fault(14,true)=="000E 模块过热"&&Readout.Fault(153,true)=="0099 未定义","0/14/153 distinct from 99");
  Check(Readout.Display(0x1007,65535,false)=="原值 65535","unsigned speed retained");
  Reject("mixed state",()=>Replay(block,stateW,fault),"格式");
  Reject("mixed fault",()=>Replay(wide,stateW,fault),"格式");
  Reject("missing first",()=>Replay(null,state,fault));
  Reject("missing passive",()=>Readout.Passive(null,true));
  Reject("truncated",()=>Replay(block,state.Take(6).ToArray(),fault));
  Reject("exception",()=>Replay(block,state,Bus.Pack(1,131,2)),"0x02");
  Reject("bad exception length",()=>Replay(block,state,Bus.Pack(1,131,2,0)),"长度");
  Reject("wrong station",()=>Replay(block,Bus.Pack(2,3,2,0,2),fault));
  Reject("wrong function",()=>Replay(block,state,Bus.Pack(1,4,2,0,99)));
  Reject("count mismatch",()=>Replay(block,state,Bus.Pack(1,3,4,0,99)));
  Reject("13 words",()=>Bus.Words(Bus.Frame(1,3,0x1001,13),Bus.Pack(1,3,26),false),"数量");
  var bad=(byte[])fault.Clone();bad[3]^=1;
  Reject("CRC",()=>Replay(block,state,bad),"CRC");
  var feed=new MixedFeed();int updates=0;feed.Voltage=b=>updates++;
  Reject("mixed exception",()=>feed.Accept(Bus.Pack(1,131,2)),"0x02");
  Reject("unexpected reply after voltage",()=>feed.Accept(Hex("01030413f00000fe84").Concat(fault).ToArray()));
  Check(updates==0,"rejected payload callbacks=0");
  Snapshot(v,block,state,bad);
 }
 static void Snapshot(int[] v,byte[] block,byte[] state,byte[] bad){
  var file=Path.Combine(Path.GetTempPath(),"a485-"+Guid.NewGuid().ToString("N")+".json");
  var snap=new LiveSnapshot(file);
  var t=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc);
  try{
   Check(snap.Save(v,t),"snapshot save");
   string first=File.ReadAllText(file);
   Check(first=="{\"active\":true,\"rows\":[[0,5104,380,7000,1200,2800,2,99]]}",first);
   Reject("failed round",()=>snap.Save(Replay(block,state,bad),t));
   Check(!snap.Save(v.Take(7).ToArray(),t)&&!snap.Save(new int[2],t)&&
    !snap.Save(v.Concat(new[]{0}).ToArray(),t)&&File.ReadAllText(file)==first,"partial/extra rejected; previous snapshot unchanged");
   for(int i=1;i<=60;i++)if(!snap.Save(v,t.AddMilliseconds(i)))throw new Exception("save");
   string rows=string.Join(",",Enumerable.Range(1,60).Select(i=>"["+i+",5104,380,7000,1200,2800,2,99]"));
   Check(File.ReadAllText(file)=="{\"active\":true,\"rows\":["+rows+"]}","latest 60 rows");
   Check(snap.Save(null,t)&&File.ReadAllText(file)=="{\"active\":false,\"rows\":["+rows+"]}","inactive retains history");
  }finally{File.Delete(file);}
 }
}
