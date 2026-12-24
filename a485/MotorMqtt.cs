using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using MQTTnet;

partial class Link {
 readonly object motorGate=new object();
 readonly System.Collections.Generic.List<byte> motorBuffer=new System.Collections.Generic.List<byte>();
 DateTime motorChunkAt;
 int motorStation;
 int recoveryBlock;
 volatile string motorError;
 byte[] motorQuery;
 TaskCompletionSource<byte[]> motorSlot;
 public int MotorPackets{get;private set;}
 public string LastMotorRx{get;private set;}
 public Action<int,string> MotorActivity=delegate{};
 public bool MotorReady{get{return Connected&&motorUp!=null&&motorError==null;}}
 public bool MotorWritable{get{return MotorReady&&recoveryBlock==0&&ParameterWrites&&!cfg.A9Trial;}}
 public void SetMotorStation(int station){
  if(station<1||station>247)throw new IOException("站号超出范围");
  lock(motorGate){
   if(motorSlot!=null)throw new IOException("请求进行中，无法切换站号");
   motorStation=station;motorBuffer.Clear();
  }
 }
 public static void ValidateMotorConnection(Connection c){
  if(c.A9Trial||string.IsNullOrWhiteSpace(c.Host)||c.Port<1||c.Port>65535||c.Up==c.Down||
   new[]{c.Up,c.Down}.Any(t=>string.IsNullOrWhiteSpace(t)||t.Contains("#")||t.Contains("+")||t.Any(char.IsControl)))
   throw new IOException("请核对服务器、端口和两条独立设备主题，禁止通配符");
  if(!c.Tls&&c.PeerCertificate!=null)throw new IOException("未启用 TLS 时无需选择服务器证书");
  if(string.IsNullOrWhiteSpace(c.User)!=string.IsNullOrEmpty(c.Password))throw new IOException("账号和密码需同时填写或同时留空");
 }
 public void OpenMotor(int station){
  ValidateMotorConnection(cfg);
  if(station<1||station>247||motorUp!=null||client!=null||device!=null)throw new IOException("请使用独立的单设备连接");
  if(!ParameterWrites)throw new IOException("请核对服务器、端口和两条独立设备主题");
  lock(motorGate){motorStation=station;motorError=null;motorBuffer.Clear();MotorPackets=0;LastMotorRx="";}
  motorUp=ReceiveMotor;
  Open();
 }
 void FailMotor(string reason){
  lock(motorGate){
   motorError=reason;motorBuffer.Clear();
   if(motorSlot!=null)motorSlot.TrySetException(new IOException(reason));
  }
 }
 void FailMotorQuery(IOException ex){
  if(motorQuery!=null&&motorQuery[1]==6)FailMotor(ex.Message);
  else if(motorSlot!=null)motorSlot.TrySetException(ex);
 }
 internal static bool IsAsciiText(byte[] b){
  if(b==null||b.Length==0||b.Length>512)return false;
  foreach(byte x in b)if((x<32&&x!=9&&x!=10&&x!=13)||x>126)return false;
  return true;
 }
 internal static bool IsAtText(byte[] b){
  if(!IsAsciiText(b))return false;
  string s=System.Text.Encoding.ASCII.GetString(b).Trim();
  if(s.Equals("OK",StringComparison.OrdinalIgnoreCase)||s.Equals("ERROR",StringComparison.OrdinalIgnoreCase))return true;
  string u=s.ToUpperInvariant();
  return u.Contains("@DTU:")||u.Contains("+CSQ")||u.Contains("+GPS")||u.Contains("CSQ=")||u.Contains("GPS=");
 }
 internal static int ExpectedModbusLength(System.Collections.Generic.List<byte> buf,int pos){
  int rem=buf.Count-pos;
  if(rem<3)return 0;
  byte fn=buf[pos+1],b2=buf[pos+2];
  if(fn>=128)return 5;
  if(fn==6)return 8;
  if(fn==3&&b2==0x80)return 8;
  if((fn==3||fn==4)&&b2==0){
   if(rem<4)return 0;
   return buf[pos+3]>0&&buf[pos+3]<=24?6+buf[pos+3]:-1;
  }
  if(fn==3||fn==4)return b2<=24?5+b2:-1;
  return -1;
 }
 void ReceiveMotor(MqttApplicationMessage message){
  if(message.Retain||message.Topic!=cfg.Up)return;
  var raw=message.PayloadSegment.ToArray();
  if(raw.Length==0||IsAtText(raw))return;
  string hex=BitConverter.ToString(raw,0,Math.Min(raw.Length,24))+(raw.Length>24?"…":"");
  int count=0;string summary="";bool notify=false;
  lock(motorGate){
   if(motorError!=null)return;
   MotorPackets++;LastMotorRx=raw.Length+"B "+hex;count=MotorPackets;summary=LastMotorRx;notify=true;
   if(motorSlot==null||motorQuery==null){motorBuffer.Clear();}
   else{
    try{
     if(motorBuffer.Count>0&&(DateTime.UtcNow-motorChunkAt).TotalMilliseconds>600)motorBuffer.Clear();
     if(motorBuffer.Count==0&&raw[0]!=motorStation&&(raw.Length<5||IsAsciiText(raw))){
      // Ignore short DTU heartbeats or ASCII registration packets from non-Modbus sources.
     }else if(raw.Length>512||motorBuffer.Count+raw.Length>512){
      motorBuffer.Clear();
      FailMotorQuery(new IOException("上行长度超限 ("+raw.Length+" 字节)"));
     }else{
      motorBuffer.AddRange(raw);motorChunkAt=DateTime.UtcNow;
      int pos=0;bool incomplete=false;
      while(pos<motorBuffer.Count){
       int len=ExpectedModbusLength(motorBuffer,pos);
       if(len==0){incomplete=true;break;}
       if(len<0){
        if(pos==0&&motorBuffer[0]!=motorStation){motorBuffer.Clear();incomplete=true;break;}
        if(pos>0&&motorBuffer[pos]!=motorStation){
         var prefix=motorBuffer.Take(pos).ToArray();motorBuffer.Clear();
         var partialReply=MotorReply(motorStation,motorQuery,prefix);
         if(partialReply!=null&&!motorSlot.TrySetResult(partialReply))FailMotorQuery(new IOException("重复或非预期回包"));
         incomplete=true;break;
        }
        if(motorQuery[1]==3){
         if(pos>0){
          var prefix=motorBuffer.Take(pos).ToArray();motorBuffer.Clear();
          var partialReply=MotorReply(motorStation,motorQuery,prefix);
          if(partialReply!=null&&!motorSlot.TrySetResult(partialReply))FailMotorQuery(new IOException("重复或非预期回包"));
          incomplete=true;break;
         }
         int next=motorBuffer.IndexOf((byte)motorStation,pos+1);
         if(next>0){motorBuffer.RemoveRange(0,next);continue;}
         motorBuffer.Clear();incomplete=true;break;
        }
        string bad=BitConverter.ToString(motorBuffer.Skip(pos).Take(Math.Min(16,motorBuffer.Count-pos)).ToArray());
        int total=motorBuffer.Count;
        motorBuffer.Clear();
        FailMotorQuery(new IOException("非预期上行报文 (总长 "+total+"B，偏移 "+pos+"："+bad+")"));
        incomplete=true;break;
       }
       if(motorBuffer.Count-pos<len){incomplete=true;break;}
       pos+=len;
      }
      if(!incomplete&&motorBuffer.Count>0){
       var full=motorBuffer.ToArray();motorBuffer.Clear();
       var reply=MotorReply(motorStation,motorQuery,full);
       if(reply!=null&&!motorSlot.TrySetResult(reply))FailMotorQuery(new IOException("重复或非预期回包"));
      }
     }
    }catch(IOException ex){
     motorBuffer.Clear();
     if(motorQuery!=null&&motorQuery[1]==3&&!(ex is Bus.InvalidAddressException)&&!ex.Message.Contains("异常码")){
      // Ignore stale, corrupted, or concurrent read frames while waiting for the current CRC-valid reply.
     }else FailMotorQuery(ex);
    }
   }
  }
  if(notify)MotorActivity(count,summary);
 }
 // Two-word frames are reserved for CRC-valid automatic voltage reports.
 internal static byte[] MotorReply(int station,byte[] query,byte[] payload){
  int pos=0;byte[] reply=null;
  Bus.InvalidAddressException invalid=null;
  while(pos<payload.Length){
   var frame=Bus.Receive(()=>pos<payload.Length?payload[pos++]:-1);
   if(frame[1]==3&&(frame.Length==9||frame.Length==10)){
    Bus.Words(Bus.Frame(station,3,0x1002,2),frame,frame[2]==0);continue;
   }
   if(query==null||reply!=null)throw new IOException("发现非预期回复，请确认设备通道独占");
   try{Bus.Decode(query,frame,frame[2]==0);}
   catch(Bus.InvalidAddressException ex){invalid=ex;}
   reply=frame;
  }
  // Only allow the next read after all accompanying frames have passed validation.
  if(invalid!=null)throw invalid;
  return reply;
 }
 public byte[] MotorExchange(byte[] q){
  if(q==null||q.Length!=8||q[0]!=motorStation||CRCInvalid(q))throw new IOException("单机请求无效");
  int address=q[2]*256+q[3];
  if(q[1]==3){
   bool block=(address==0xf100&&q[5]==6)||(address==0xf008&&(q[5]==11||q[5]==12))||
    (address==0xf709&&q[5]==3)||(address==0xf015&&q[5]==4)||(address==0xa900&&q[5]==8);
   bool single=q[5]==1&&((Parameter.Allowed(address)&&Parameter.AcceptanceOnly(address))||MotorConfig.AllFields.Any(f=>f.Address==address)||
    new[]{0xf70a,0xf70b,0xf013,0xf016,0xf018,0xf00e,0x3000,0x8000}.Contains(address));
   if(q[4]!=0||(!block&&!single))throw new IOException("只允许读取配置和设备条件");
  }else if(q[1]!=6||!MotorWritable||!(MotorConfig.Fields.Any(f=>f.Address==address)||
    MotorConfig.AllFields.Any(f=>Parameter.Ram(f.Address)==address)||(address==0x2000&&q[4]==0&&q[5]==7)))
   throw new IOException("此通道或地址禁止写入");
  bool isWrite=q[1]==6;
  if(!isWrite&&!Connected&&device==null){try{EnsureConnected();}catch{}}
  var slot=new TaskCompletionSource<byte[]>();
  bool recovery;
  lock(motorGate){
   if(!MotorReady||motorSlot!=null)throw new IOException(motorError??"连接不可用或上一请求未完成");
   recovery=recoveryBlock!=0;
   if(recovery&&(isWrite||address!=recoveryBlock||q[5]!=(recoveryBlock==0xa900?8:recoveryBlock==0xf100?6:11)))throw new IOException("仅允许核对超时参数所在组");
   motorBuffer.Clear();motorQuery=q;motorSlot=slot;
  }
  try{
   if(device==null){
    int gap=(int)(DateTime.UtcNow-lastSendAt).TotalMilliseconds;
    if(gap>=0&&gap<60)System.Threading.Thread.Sleep(60-gap);
   }
   Publish(client,cfg.Down,q);lastSendAt=DateTime.UtcNow;
   if(Task.WaitAny(new Task[]{slot.Task},cfg.Timeout)<0)throw new TimeoutException("MQTT 等待应答超时，未重发");
   var response=slot.Task.GetAwaiter().GetResult();
   if(!MotorReady)throw new IOException(motorError??"MQTT 已断开");
   return response;
  }catch(TimeoutException){
   if(isWrite)lock(motorGate)recoveryBlock=address>=0x4900&&address<=0x4907?0xa900:(address&0x0f00)==0x0100?0xf100:0xf008;
   throw;
  }catch{if(isWrite)FailMotor("写请求未完成，请重新连接并读取");throw;}
  finally{
   if(recovery)FailMotor("写入应答超时，核对后请重新连接");
   lock(motorGate){motorBuffer.Clear();motorQuery=null;motorSlot=null;}
  }
 }
 static bool CRCInvalid(byte[] q){return !Bus.Pack(q.Take(6).ToArray()).SequenceEqual(q);}
}
