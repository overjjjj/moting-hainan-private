using System;
using System.IO;
using System.IO.Ports;
using System.Diagnostics;
using System.Threading;
using System.Linq;
class Bus {
 public sealed class InvalidAddressException:IOException {
  public readonly bool Standard;
  public InvalidAddressException(bool standard):base(standard?"无效地址（Modbus 0x02）":"无效地址（8001H / 0004H）"){Standard=standard;}
 }
 readonly int id;
 readonly SerialPort port;
 public volatile bool Offline,Fault;
 public Action<string,string> Log=delegate{};
 public int ok,fail,timeouts,ms;
 int target=5000;
 bool run;
 public readonly bool G3;
 public Bus(int station,SerialPort p):this(station,p,false){}
 public Bus(int station,SerialPort p,bool g3){id=station;port=p;G3=g3;}
 static void Require(bool test,string error){if(!test)throw new IOException(error);}
 static int CRC(byte[] data){
  int c=65535;
  foreach(byte b in data){c^=b;for(int i=0;i<8;i++)c=(c>>1)^((c&1)!=0?40961:0);}
  return c;
 }
 public static byte[] Pack(params byte[] data){
  int c=CRC(data);return data.Concat(new byte[]{(byte)c,(byte)(c>>8)}).ToArray();
 }
 public static byte[] Frame(int station,int function,int address,int value){
  Require(station>=1&&station<=247,"站号超限");
  return Pack((byte)station,(byte)function,(byte)(address>>8),(byte)address,(byte)(value>>8),(byte)value);
 }
 public bool Wide,Isf,Parameters;
 readonly System.Collections.Generic.Dictionary<int,int> registers=new System.Collections.Generic.Dictionary<int,int>{{0xa901,1}};
 public static byte[] Receive(Func<int> next){
  byte[] b=new byte[30];int size=3;
  for(int i=0;i<size;i++){
   int x=next();Require(x>=0,"响应被截断");b[i]=(byte)x;
   if(i==2){
    if(b[1]>=128)size=5;
    else if(b[1]==6)size=8;
    else if(b[1]==3&&b[2]==0x80)size=8;
    else if(b[2]==0)size=4;
    else {Require(b[2]<=24,"字节数超限");size=5+b[2];}
   }
   if(i==3&&size==4){Require(b[3]>0&&b[3]<=24,"双字节长度无效");size=6+b[3];}
  }
  return b.Take(size).ToArray();
 }
 public static int[] Voltage(byte[] data){
  return Words(Frame(1,3,0x1002,2),data,data!=null&&data.Length==10);
 }
 public static int Decode(byte[] q,byte[] r,bool wide=false){return Words(q,r,wide)[0];}
 public static int[] Words(byte[] q,byte[] r,bool wide){
  Require(r!=null&&r.Length>=5,"响应缺失或被截断");
  Require(CRC(r)==0,"CRC 校验失败");
  Require(q[0]==r[0],"响应站号不符");
  if(q[1]==3&&r[1]==3&&r[2]==0x80){
   Require(r.Length==8&&r[3]==1,"通讯故障帧格式错误");
   int code=r[4]*256+r[5];
   if(code==4)throw new InvalidAddressException(false);
   throw new IOException("驱动器通讯故障 8001H / "+code.ToString("X4")+"H");
  }
  if(r[1]==(q[1]|128)){
   Require(r.Length==5,"异常响应长度错误");
   if(q[1]==3&&r[2]==2)throw new InvalidAddressException(true);
   throw new IOException("异常响应 0x"+r[2].ToString("X2"));
  }
  if(q[1]==6){Require(r.SequenceEqual(q),"写响应不符");return new[]{0};}
  int n=q[4]*256+q[5],start=wide?4:3;
  Require(n>0&&n<=12&&r[1]==q[1],"数量或功能码不符");
  Require((r[2]==0)==wide,"响应格式不匹配，请核对 Fd-05");
  Require(r.Length==start+2*n+2&&r[start-1]==2*n,"响应长度错误（请求 "+n+" 字，期望 "+(start+2*n+2)+"B，实收 "+r.Length+"B："+BitConverter.ToString(r,0,Math.Min(r.Length,12))+"）");
  return Enumerable.Range(0,n).Select(i=>r[start+2*i]*256+r[start+2*i+1]).ToArray();
 }
 public Func<byte[],byte[]> Exchange;
 public byte[] Respond(byte[] q){
  if(q.Length!=8||q[0]!=id||CRC(q)!=0||(q[1]!=3&&q[1]!=4&&q[1]!=6))return null;
  return Sim(q);
 }
 byte[] Sim(byte[] q){
  if(Offline)throw new TimeoutException("模拟超时");
  int a=q[2]*256+q[3],v=q[4]*256+q[5];
  if(Parameters){
   if(q[1]==6){
    int key=a<0x1000?a+0xf000:a>=0x4000&&a<0x5000?a+0x6000:a;
    if(!Parameter.Allowed(key))return Pack(q[0],134,2);
    registers[key]=v;return (byte[])q.Clone();
   }
   if(q[1]!=3||v!=1||!Parameter.Allowed(a))return Pack(q[0],131,2);
   int n;registers.TryGetValue(a,out n);
   return Wide?Pack(q[0],3,0,2,(byte)(n>>8),(byte)n):Pack(q[0],3,2,(byte)(n>>8),(byte)n);
  }
  if(Fault)run=false;
  if(q[1]==6){
   if(Fault&&v!=7)return Pack(q[0],134,4);
   if(a==4096)target=v;
   else if(v==7)Fault=false;
   else run=v==1;
   return (byte[])q.Clone();
  }
  if(v<1||v>12||(!Isf&&v!=1)||(Isf&&q[1]!=3))return Pack(q[0],131,3);
  var payload=new System.Collections.Generic.List<byte>{q[0],q[1]};
  if(Wide)payload.Add(0);
  payload.Add((byte)(2*v));
  int count=v;
  for(int j=0;j<count;j++,a++){
   switch(a){
   case 0xf002:case 0xf003:if(!Isf)return Pack(q[0],131,2);v=a-0xf002;break;
   case 0x1007:v=run?target*15/100:0;break;
   case 0x1002:v=5370;break;
   case 0x1005:case 0x1006:case 0x1008:case 0x1009:case 0x100a:case 0x100b:case 0x8001:v=0;break;
   case 0x3000:v=run?1:3;break;
   case 0x8000:v=Fault?14:0;break;
   case 0x1001:v=run?target/2:0;break;
   case 0x1004:v=run?target/10+DateTime.Now.Second%9:0;break;
   case 0x1003:v=run?target*38/(Isf?1000:100):0;break;
   case 0x100c:v=Isf?0:run?394:327;break;
   default:return Pack(q[0],131,2);
  }
   payload.Add((byte)(v>>8));payload.Add((byte)v);
  }
  return Pack(payload.ToArray());
 }
 int[] Request(byte[] q){
  Stopwatch sw=Stopwatch.StartNew();
  try{
   byte[] r;
   if(port==null){Log("TX",BitConverter.ToString(q));if(Exchange==null)throw new IOException("未连接实机通道");r=Exchange(q);}
   else{
    Thread.Sleep(Math.Max(6,50000/port.BaudRate));
    port.DiscardInBuffer();
    Log("TX",BitConverter.ToString(q));port.Write(q,0,q.Length);
    r=Receive(port.ReadByte);
   }
   Log("RX",BitConverter.ToString(r));
   var result=Words(q,r,Wide);ok++;return result;
  }catch(Exception e){fail++;if(e is TimeoutException)timeouts++;Log("失败",e.Message);throw;}
  finally{ms=(int)sw.ElapsedMilliseconds;}
 }
 public int Read(int address){return Request(Frame(id,3,address,1))[0];}
 public int[] ReadG3Panel(){
  if(!G3||Isf||Wide)throw new InvalidOperationException("请核对 G3 协议");
  // G3 V1.20 4.4/4.5: status and alarm require two separate reads.
  int status=Read(0x2820),alarm=Read(0x2821),voltage=Read(0x2830);
  var temp=Request(Frame(id,3,0x2832,2));
  var output=Request(Frame(id,3,0x2835,2));
  var speed=Request(Frame(id,3,0x2810,2));
  return new[]{status,alarm,voltage,output[0],output[1],temp[0],temp[1],speed[0],speed[1]};
 }
 bool separateIsfReads;
 public int[] ReadIsfPanel(){
  if(!Isf||G3)throw new InvalidOperationException("仅限 ISF100B");
  // Keep the history layout (state, fault, frequency, current, voltage, rpm), append DC bus.
  if(!separateIsfReads){
   int[] block=null;
   try{block=Request(Frame(id,3,0x1001,7));}
   catch(InvalidAddressException){separateIsfReads=true;Log("采集","连续地址无效，本次连接改用分项读取");}
   if(block!=null)return new[]{Read(0x3000),Read(0x8000),block[0],block[3],block[2],block[6],block[1]};
  }
  return new[]{Read(0x3000),Read(0x8000),Read(0x1001),Read(0x1004),Read(0x1003),Read(0x1007),Read(0x1002)};
 }
 public void Write(int a,int v){
  Require(!G3,"G3 不使用变频器 06H 控制指令");
  Require((a==4096&&v>0&&v<=10000)||(a==8192&&(v==1||v==6)),"禁止此指令");
  Request(Frame(id,6,a,v));
 }
 public void FaultReset(){
  Require(!G3,"G3 不使用变频器 06H 控制指令");
  Request(Frame(id,6,8192,7));
 }
}
