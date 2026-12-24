using System;
using System.IO;
using System.Linq;
class MixedTests {
 static void Check(bool ok){if(!ok)throw new Exception("mixed check");}
 static void Reject(Action a){try{a();throw new Exception("invalid frame accepted");}catch(IOException){}}
 static void Main(){
  var joined=new byte[]{1,3,2,0,99,248,109,1,3,4,19,240,0,0,254,132};
  var q=Bus.Frame(1,3,0x8000,1);
  int reports=0;
  var f=new MixedFeed();
  f.Voltage=b=>{Check(Bus.Voltage(b)[0]==5104);reports++;};
  f.Begin(q);f.Down(q);
  Check(Bus.Decode(q,f.Accept(joined))==99&&reports==1);
  var v=joined.Skip(7).ToArray();
  Check(f.Accept(v.Concat(v).ToArray())==null&&reports==3);
  f.Begin(q);f.Down(q);
  Check(Bus.Decode(q,f.Accept(v.Concat(joined.Take(7)).ToArray()))==99&&reports==4);
  f.Begin(q);f.Down(q);
  Check(Bus.Decode(q,f.Accept(Bus.Pack(1,3,0,4,19,240,0,0).Concat(Bus.Pack(1,3,0,2,0,3)).ToArray()),true)==3);
  Reject(()=>MixedFeed.Split(joined.Take(15).ToArray()));
  joined[15]^=1;Reject(()=>MixedFeed.Split(joined));
  Reject(()=>MixedFeed.Split(Bus.Pack(2,3,2,0,3)));
  Reject(()=>f.Begin(Bus.Frame(1,6,0x2000,1)));
  Reject(()=>f.Down(q));
  var d=new MixedFeed();d.Begin(q);d.Down(q);
  Reject(()=>d.Accept(Bus.Pack(1,3,2,0,1).Concat(Bus.Pack(1,3,2,0,3)).ToArray()));
  Console.WriteLine("PASS 16-byte field replay, inverse order, multi-voltage, wide, truncated, CRC, station, write, concurrent query, duplicate");
 }
}
