using System;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using System.Collections.Generic;

class FieldIsf {
 static string Hex(byte[] b){return BitConverter.ToString(b).Replace("-","");}
 static long Now(){return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();}
 static void Main(){
  Console.InputEncoding=new UTF8Encoding(false);
  Console.OutputEncoding=new UTF8Encoding(false);
  var json=new JavaScriptSerializer();
  var stage=IsfControl.Stage.Check;
  try{
   var setup=json.Deserialize<Dictionary<string,string>>(Console.ReadLine());
   int station=int.Parse(setup["station"]);
   bool wide=setup["format"]=="wide";
   var cfg=new Connection{Host=setup["host"],Port=int.Parse(setup["port"]),Tls=true,User=setup["user"],Password=setup["password"],Up=setup["up"],Down=setup["down"],Timeout=3500};
   Bus device=null;
#if FIELD_FIXTURE
   cfg=new Connection();
   device=new Bus(station,null){Isf=true,Wide=wide};
#endif
   using(var link=new Link(cfg,device)){
    var bus=new Bus(station,null){Isf=true,Wide=wide};
    link.RadioMessage=b=>IsfControl.VoltageReport(b,station);
    link.Open();
    string line;
    while((line=Console.ReadLine())!=null){
     stage=IsfControl.Stage.Check;
     var cmd=json.Deserialize<Dictionary<string,string>>(line);
     string action=cmd["action"];
     int op=action=="start"?1:action=="stop"?6:action=="set"?0:-1;
     var frames=new List<object>();
     bus.Exchange=q=>{
      if(!link.Connected||q[1]==6&&Now()>=long.Parse(cmd["expires"]))throw new IOException();
      var response=link.MonitorRequest(q);
      frames.Add(new {tx=Hex(q),rx=Hex(response)});
      return response;
     };
     if(op>=0){
      int value=op==0?int.Parse(cmd["value"]):op;
      int state=bus.Read(0x3000),fault=bus.Read(0x8000);
      if(!link.ControlWrites||!IsfControl.Permitted(op,new[]{state,fault})||state!=int.Parse(cmd["state"])||
       fault!=int.Parse(cmd["fault"])||Now()>=long.Parse(cmd["expires"])||(op==6&&state!=1&&state!=2))throw new IOException();
      stage=IsfControl.Stage.Sending;
      bus.Write(op==0?4096:8192,value);
      stage=IsfControl.Stage.Acknowledged;
     }
     frames.Clear();
     long time=Now();
     var panel=bus.ReadIsfPanel();
     if(frames.Count!=3)throw new IOException();
     Console.WriteLine(json.Serialize(new {time,exchanges=frames,result=op<0?"":IsfControl.Result(op,panel)}));
     stage=IsfControl.Stage.Check;
    }
   }
  }catch(Exception){Console.WriteLine(jsonSafe(IsfControl.Failure(stage)));}
 }
 static string jsonSafe(string reason){return new JavaScriptSerializer().Serialize(new {error=reason});}
}
