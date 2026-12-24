using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

// Static protocol fixtures only. No serial ports, sockets or control writes.
class IsfPanelTests {
 static void Check(bool result,string name){
  if(!result)throw new Exception(name);
  Console.WriteLine("PASS "+name);
 }
 static byte[] Words(bool wide,params int[] values){
  var p=new List<byte>{7,3};
  if(wide)p.Add(0);
  p.Add((byte)(values.Length*2));
  foreach(int v in values){p.Add((byte)(v>>8));p.Add((byte)v);}
  return Bus.Pack(p.ToArray());
 }
 static void Main(){
  foreach(bool wide in new[]{false,true}){
   var bus=new Bus(7,null){Isf=true,Wide=wide};
   int calls=0;
   var words=Words(wide,1234,6229,380,1200,50,60,2800);
   var frames=new[]{words,Words(wide,3),Words(wide,99)};
   var queries=new[]{Bus.Frame(7,3,0x1001,7),Bus.Frame(7,3,0x3000,1),Bus.Frame(7,3,0x8000,1)};
   bus.Exchange=q=>{
    if(!queries[calls].SequenceEqual(q))throw new Exception("unexpected request");
    return frames[calls++];
   };
   var values=bus.ReadIsfPanel();
   Check(bus.ok==3&&values.SequenceEqual(new[]{3,99,1234,1200,380,2800,6229}),"station 7 and mapping, wide="+wide);
   Check(!IsfControl.Permitted(0,values)&&!IsfControl.Permitted(1,values),"99 blocks set and start");
   var voltage=Words(wide,6229,0);
   Check(IsfControl.VoltageReport(voltage,7)&&!IsfControl.VoltageReport(voltage,1)&&!IsfControl.VoltageReport(words,7),"separate voltage reports");
   voltage[4]^=1;
   Check(!IsfControl.VoltageReport(voltage,7),"bad CRC not treated as a report");
   foreach(var bad in new[]{Words(!wide,1,2,3,4,5,6,7),Words(wide,1,2,3),Bus.Pack(8,3,2,0,0)}){
    calls=0;
    bus.Exchange=q=>{calls++;return bad;};
    try{bus.ReadIsfPanel();throw new Exception("unmatched response accepted");}catch(IOException){}
    if(calls!=1)throw new Exception("unexpected retry");
   }
   Check(bus.fail==3,"wrong format, length and station fail closed");
   calls=0;
   bus.Exchange=q=>{calls++;throw new TimeoutException();};
   try{bus.ReadIsfPanel();throw new Exception("timeout ignored");}catch(TimeoutException){}
   Check(calls==1,"timeout does not trigger fallback");
   calls=0;
   bus.Exchange=q=>{
    if(calls++==0)return wide?Bus.Pack(7,3,0x80,1,0,4):Bus.Pack(7,0x83,2);
    if(q[1]!=3||q[5]!=1)throw new Exception("fallback not single-word");
    return Words(wide,q[2]*256+q[3]);
   };
   Check(bus.ReadIsfPanel().SequenceEqual(new[]{0x3000,0x8000,0x1001,0x1004,0x1003,0x1007,0x1002}),"invalid block falls back in display order");
   bus.ReadIsfPanel();
   Check(calls==15,"fallback scoped to connection");
  }
  var stopped=new[]{3,0};var running=new[]{1,0};
  Check(IsfControl.Permitted(1,stopped)&&!IsfControl.Permitted(1,running)&&IsfControl.Permitted(6,running),"state gate");
  Check(IsfControl.Result(1,stopped).Contains("尚未确认")&&IsfControl.Result(6,running).Contains("尚未确认"),"acknowledgment is not state verification");
  Check(IsfControl.Result(0,running).Contains("核对面板"),"setpoint not reported as verified");
  Check(IsfControl.Failure(IsfControl.Stage.Check).Contains("未发送")&&IsfControl.Failure(IsfControl.Stage.Sending).Contains("结果未知")&&
   IsfControl.Failure(IsfControl.Stage.Acknowledged).Contains("回读失败"),"separate failure stages");
 }
}
