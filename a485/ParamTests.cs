using System;
using System.IO;
using System.Linq;
class ParamTests {
 static void Check(bool ok){if(!ok)throw new Exception("parameter check");}
 static void Reject(Action a){try{a();throw new Exception("not rejected");}catch(IOException){}}
 static void Main(){
  var a=Parameter.Address("A9-01");
  Check(a==0xa901&&Parameter.Address("F0-10")==0xf00a&&Parameter.Address("P0-08")==0xf008&&Parameter.Address("P1-04")==0xf104&&
   Parameter.Address("A9-22")==0xa916&&Parameter.Address("F6-23")==0xf617&&Parameter.Ram(a)==0x4901&&Parameter.Ram(0xf00a)==10);
  foreach(var s in new[]{"FF-00","PF-00","2000","U0-01","A9-100","A9-0A","F1--1"})Reject(()=>Parameter.Address(s));
  var q=Bus.Frame(1,3,a,1);
  Check(Parameter.Decode(q,new byte[]{1,3,2,0,1,121,132})==1);
  Reject(()=>Parameter.Decode(q,Bus.Pack(1,3,4,0,1,0,0)));
  Reject(()=>Parameter.Decode(q,Bus.Pack(2,3,2,0,1)));
  Reject(()=>Parameter.Decode(q,new byte[]{1,3,2,0,1,0,0}));
  Reject(()=>Parameter.Decode(Bus.Frame(1,6,a,1),Bus.Frame(1,6,a,2)));
  foreach(bool wide in new[]{true,false})foreach(bool mqtt in new[]{true,false}){
   var b=new Bus(1,null){Isf=true,Wide=wide,Parameters=true};
   using(var l=new Link(new Connection(),b)){
    if(mqtt)l.Open();
    Func<byte[],byte[]> exchange=b.Respond;if(mqtt)exchange=l.ParameterRequest;
    var x=new Parameter(1,exchange);
    foreach(string code in Parameter.AcceptanceCodes){
     int addr=Parameter.Address(code);
     Check(x.Read(addr)==0);
     Reject(()=>x.Save(addr,0,1,false));
     Reject(()=>x.Save(addr,0,1,true));
     if(mqtt){
      Reject(()=>l.ParameterRequest(Bus.Frame(1,6,addr,1)));
      Reject(()=>l.ParameterRequest(Bus.Frame(1,6,Parameter.Ram(addr),1)));
     }
     Check(x.Read(addr)==0);
    }
    Console.WriteLine("PASS five acceptance fields read-only mqtt="+mqtt+" wide="+wide);
    Check(x.Read(a)==1);
    Check(x.Save(a,1,2,false)==2);
    Reject(()=>x.Save(a,1,3,false));
    Check(x.Read(a)==2&&x.Save(a,2,7,true)==7);
    Reject(()=>x.Save(0x2000,0,1,false));
    Check(x.Read(a)==7);
   }
  }
  int sent=0;
  var mismatch=new Parameter(1,frame=>{
   if(frame[1]==6){sent++;return frame;}
   return Bus.Pack(1,3,2,0,1);
  });
  Reject(()=>mismatch.Save(a,1,2,false));Check(sent==1);
  foreach(var pubHost in new[]{"test.mosquitto.org","broker.emqx.io"}){
   using(var l=new Link(new Connection{Host=pubHost,Port=1883},null)){
    Check(l.ParameterWrites&&l.ControlWrites);
   }
  }
  foreach(var bad in new[]{
   new Connection{Host="test.mosquitto.org",Port=1883,Down=""},
   new Connection{Host="test.mosquitto.org",Port=1883,Down="isf/+/down"},
   new Connection{Host="test.mosquitto.org",Port=1883,Up="x",Down="x"}}){
   using(var l=new Link(bad,null)){
    Check(!l.ParameterWrites&&!l.ControlWrites);
    Reject(()=>l.ParameterRequest(Bus.Frame(1,6,a,2)));
    Reject(()=>l.MonitorRequest(Bus.Frame(1,6,8192,1)));
   }
  }
  var ctrlSim=new Bus(1,null){Isf=true};
  var ctrlCfg=new Connection();
  using(var ctrlHost=new Link(ctrlCfg,ctrlSim)){
   ctrlHost.Open();
   var extCtrlCfg=new Connection{Host="127.0.0.1",Port=ctrlCfg.Port,Up=ctrlCfg.Up,Down=ctrlCfg.Down};
   using(var extCtrl=new Link(extCtrlCfg,null)){
    extCtrl.Open();
    Check(extCtrl.ControlWrites);
    Check(Bus.Decode(Bus.Frame(1,6,8192,1),extCtrl.MonitorRequest(Bus.Frame(1,6,8192,1)))==0);
    Check(Bus.Decode(Bus.Frame(1,6,4096,5000),extCtrl.MonitorRequest(Bus.Frame(1,6,4096,5000)))==0);
   }
  }
  var hostSim=new Bus(1,null){Isf=true,Parameters=true};
  var hostCfg=new Connection();
  using(var hostLink=new Link(hostCfg,hostSim)){
   hostLink.Open();
   var extCfg=new Connection{Host="127.0.0.1",Port=hostCfg.Port,Up=hostCfg.Up,Down=hostCfg.Down};
   using(var ext=new Link(extCfg,null)){
    ext.Open();
    Check(ext.ParameterWrites);
    hostLink.SimulateReport(System.Text.Encoding.ASCII.GetBytes("00"));
    hostLink.SimulateReport(System.Text.Encoding.ASCII.GetBytes("OK\r\n"));
    var p=new Parameter(1,ext.ParameterRequest);
    Check(p.Read(a)==1&&p.Save(a,1,2,false)==2&&p.Save(a,2,5,true)==5&&p.Read(a)==5);
   }
  }
  var config=new Connection{Host="test.mosquitto.org",Port=1883,Up="isf/301/up",Down="isf/301/down",A9Trial=true};
  using(var l=new Link(config,null)){
   Check(l.TrialReady&&!l.ParameterWrites);
   config.Down="other";Check(!l.TrialReady);
   Reject(()=>l.ParameterRequest(Bus.Frame(1,6,0x4901,2)));
  }
  foreach(bool wide in new[]{true,false}){
   var sim=new Bus(1,null){Isf=true,Parameters=true,Wide=wide};
   using(var l=new Link(new Connection{A9Trial=true},sim)){
    l.Open();
    foreach(var bad in new[]{Bus.Frame(1,6,a,2),Bus.Frame(1,6,0x4901,3),Bus.Frame(2,6,0x4901,2),Bus.Frame(1,6,0x4900,2),Bus.Frame(1,6,0x2000,1)})
     Reject(()=>l.ParameterRequest(bad));
    var x=new Parameter(1,l.ParameterRequest);
    Check(l.TrialReady&&x.Read(a)==1);
    Reject(()=>x.Save(a,2,2,false));
    Check(x.Save(a,1,2,false)==2&&!l.TrialReady);
    Reject(()=>l.ParameterRequest(Bus.Frame(1,6,0x4901,2)));
    Check(x.Read(a)==2);
   }
  }
  Console.WriteLine("PASS A9 trial guard, RAM 1 to 2, readback, repeat blocked");
  Console.WriteLine("PASS direct/MQTT, plain external MQTT param+control write, P0/P1 alias, standard/wide, read, RAM, save, stale value");
 }
}
