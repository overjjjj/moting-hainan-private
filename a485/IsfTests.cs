using System;
using System.IO;
using System.Linq;
class IsfTests {
 static byte[] Hex(string s){return Enumerable.Range(0,s.Length/2).Select(i=>Convert.ToByte(s.Substring(2*i,2),16)).ToArray();}
 static void Must(bool ok){if(!ok)throw new Exception("test failed");}
 static void Reject(Action a){try{a();}catch(IOException){return;}throw new Exception("invalid response accepted");}
 static void Main(){
  var q=Hex("0103f002000256cb");
  var normal=Hex("010304000000013bf3");
  var special=Hex("010300040000000182c7");
  foreach(bool wide in new[]{true,false}){
   var r=wide?special:normal;
   Must(Bus.Words(q,r,wide).SequenceEqual(new[]{0,1}));
   var stream=new MemoryStream(r);
   Must(Bus.Receive(()=>stream.ReadByte()).SequenceEqual(r));
   Reject(()=>Bus.Words(q,wide?normal:special,wide));
   Reject(()=>Bus.Words(q,Bus.Pack(1,3,0,2,0,1),wide));
   Reject(()=>Bus.Words(q,Bus.Pack(1,131,2),wide));
   Reject(()=>Bus.Words(q,r.Take(r.Length-1).ToArray(),wide));
   var w=Hex("0206f00a138897ad");
   Must(Bus.Decode(w,w,wide)==0);
   var b=new Bus(1,null){Isf=true,Wide=wide};
   Must(b.Respond(q).SequenceEqual(r));
   b.Exchange=b.Respond;
   Must(b.Read(0x100c)==0);
   using(var srv=new Link(new Connection(),b)){
    srv.Open();
    using(var remote=new Link(new Connection{Port=srv.Port,Client="test"},null)){
     remote.Open();
     Must(remote.Request(q).SequenceEqual(r));
     var block=Bus.Frame(1,3,0x1001,12);
     Must(Bus.Words(block,remote.Request(block),wide).Length==12);
     Reject(()=>remote.Request(Bus.Frame(1,3,0x1001,13)));
     var start=Bus.Frame(1,6,8192,1);
     Reject(()=>remote.Request(start));
     Must(remote.MonitorRequest(start).SequenceEqual(start));
     var state=Bus.Frame(1,3,12288,1);
     Must(Bus.Decode(state,remote.MonitorRequest(state),wide)==1);
     var set=Bus.Frame(1,6,4096,7000);
     Must(remote.MonitorRequest(set).SequenceEqual(set));
     var freq=Bus.Frame(1,3,4097,1);
     Must(Bus.Decode(freq,remote.MonitorRequest(freq),wide)==3500);
     remote.MonitorRequest(Bus.Frame(1,6,8192,6));
     Must(Bus.Decode(state,remote.MonitorRequest(state),wide)==3);
     Reject(()=>remote.MonitorRequest(Bus.Frame(1,6,8192,7)));
     Reject(()=>remote.MonitorRequest(Bus.Frame(1,6,4096,10001)));
    }
   }
  }
  Console.WriteLine("PASS both formats, manual vectors, stream, MQTT, 12 words, rejection");
 }
}
