using System;
using System.IO;
class RemoteTests {
 static void Main(){
  var b=new Bus(1,null);
  var cfg=new Connection();
  using(var service=new Link(cfg,b)){
   service.Open();
   b.Exchange=service.Request;
   if(b.Read(0x3000)!=3)throw new Exception("initial");
   b.Write(8192,1);b.Write(4096,7000);
   if(b.Read(4097)!=3500)throw new Exception("run");
   var external=new Connection{Port=cfg.Port,Client="readonly",Timeout=500};
   using(var reader=new Link(external,null)){
    reader.Open();
    var q=Bus.Frame(1,3,4097,1);
    if(Bus.Decode(q,reader.Request(q))!=3500)throw new Exception("remote");
    if(reader.ReadModule("CSQ","0000")!="24 / 31")throw new Exception("csq");
    if(reader.ReadModule("GPS","0000")!="1234 / 00005678")throw new Exception("gps");
    if(reader.ReadModule("GPSINFO","0000")!="19.250000, 110.180000")throw new Exception("gpsinfo");
    try{reader.Request(Bus.Frame(1,6,8192,6));throw new Exception("write escaped");}catch(IOException){}
    try{reader.Request(Bus.Frame(2,3,4097,1));throw new Exception("wrong id");}catch(TimeoutException){}
    if(b.Read(0x3000)!=1)throw new Exception("changed");
   }
  }
  Console.WriteLine("PASS MQTT broker, simulator, external reader, open AT 4G/GPS read, station timeout, write refusal");
 }
}
