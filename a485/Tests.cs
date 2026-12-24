using System;
using System.IO;
class Tests {
 static void Eq(object a,object b){if(!a.Equals(b))throw new Exception(a+" != "+b);}
 static void Reject(Action a){try{a();}catch(IOException){return;}throw new Exception("invalid response accepted");}
 static void Main(){
 var q=Bus.Frame(1,3,0xf008,1);
 Eq(BitConverter.ToString(q),"01-03-F0-08-00-01-36-C8");
 Eq(Bus.Decode(q,new byte[]{1,3,2,19,136,181,18}),5000);
 Eq(BitConverter.ToString(Bus.Frame(1,6,0xf008,5000)),"01-06-F0-08-13-88-36-5E");
 Reject(()=>Bus.Frame(0,6,8192,1));
 Reject(()=>Bus.Decode(q,new byte[]{1,3,2,19,136,181,19}));
 Reject(()=>Bus.Decode(q,Bus.Pack(2,3,2,0,3)));
 Reject(()=>Bus.Decode(q,Bus.Pack(1,131,2)));
 Reject(()=>Bus.Decode(Bus.Frame(1,6,8192,1),Bus.Frame(1,6,8192,6)));
 var b=new Bus(1,null);
 Reject(()=>b.Read(0x3000));
 b.Exchange=b.Respond;
 Eq(b.Read(0x3000),3);
 b.Write(0x1000,6000); Eq(b.Read(0x1001),0);
 b.Write(0x2000,1); Eq(b.Read(0x3000),1); Eq(b.Read(0x1001),3000);
 b.Write(0x2000,6); Eq(b.Read(0x3000),3);
 b.Fault=true; Reject(()=>b.Write(0x2000,1)); Eq(b.Read(0x8000),14);
 Reject(()=>b.Write(0x2000,7));
 b.Respond(Bus.Frame(1,6,0x2000,7)); Eq(b.Read(0x3000),3);
 b.Offline=true;try{b.Read(0x3000);throw new Exception();}catch(TimeoutException){}
 b.Offline=false;Eq(b.Read(0x8000),0);
 Console.WriteLine("PASS");
 }
}
