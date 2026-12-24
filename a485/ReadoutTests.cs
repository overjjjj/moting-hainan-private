using System;
using System.IO;
using System.Linq;
class ReadoutTests {
 static void Check(bool ok){if(!ok)throw new Exception("readout mismatch");}
 static void Main(){
  foreach(bool wide in new[]{false,true}){
   var b=new Bus(1,null){Isf=true,Wide=wide};
   using(var server=new Link(new Connection(),b)){
    server.Open();
    using(var client=new Link(new Connection{Port=server.Port},null)){
     client.Open();
     b.Respond(Bus.Frame(1,6,8192,1));
     var a=Readout.Query(client.Request);
     Check(a[0]==2500&&a[1]==5370&&a[2]==190&&a[3]>=500&&a[6]==750&&a[7]==1&&a[8]==0);
     b.Fault=true;
     a=Readout.Query(client.Request);Check(a[7]==3&&a[8]==14&&a[0]==0);
     int calls=0;
     try{Readout.Query(q=>{calls++;return b.Respond(Bus.Frame(1,3,4098,2));});throw new Exception("mixed");}catch(IOException){}
     Check(calls==1);
     try{Readout.Passive(b.Respond(Bus.Frame(1,3,0x3000,1)),true);throw new Exception("ambiguous");}catch(IOException){}
     Check(Readout.Passive(b.Respond(Bus.Frame(1,3,0x1001,7)),true).Length==7);
     Check(Readout.Passive(b.Respond(Bus.Frame(1,3,0x1002,2)),false).Length==2);
    }
   }
  }
  Console.WriteLine("PASS 7 measurements, both formats, fault, stop, mixed frames");
 }
}
