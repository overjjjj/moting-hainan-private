using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MQTTnet;
using MQTTnet.Server;
using MQTTnet.Client;
using MQTTnet.Formatter;

class Connection {
 public string Host="127.0.0.1", Client="desk-"+Guid.NewGuid().ToString("N").Substring(0,12),
  Up="hainan/dtu/0001/up",Down="hainan/dtu/0001/down",User="",Password="";
 public int Port,Timeout=6500;
 public bool Tls,A9Trial;
 public byte[] PeerCertificate;
}
// Shared 03 channel: only the fixed two-word voltage report is unsolicited.
class MixedFeed {
 public Action<byte[]> Voltage=delegate{};
 public volatile string Error;
 byte[] expected;
 bool echoed;
 public int Joined;
 public static byte[][] Split(byte[] payload){
  if(payload==null||payload.Length<5||payload.Length>512)throw new IOException("上行长度异常");
  var frames=new System.Collections.Generic.List<byte[]>();
  int pos=0;
  while(pos<payload.Length){
   var b=Bus.Receive(()=>pos<payload.Length?payload[pos++]:-1);
   if(b[1]==0x83)Bus.Decode(Bus.Frame(1,3,0,1),b);
   if(b[0]!=1||b[1]!=3)throw new IOException("站号或功能异常 "+BitConverter.ToString(b));
   bool wide=b[2]==0;int len=wide?b[3]:b[2];
   if(len!=2&&len!=4&&len!=14)throw new IOException("非预期响应长度");
   Bus.Words(Bus.Frame(1,3,0,len/2),b,wide);
   frames.Add(b);
  }
  return frames.ToArray();
 }
 public void Begin(byte[] q){
  lock(this){
   if(Error!=null||expected!=null)throw new IOException(Error??"查询未完成");
   if(!q.SequenceEqual(Bus.Frame(1,3,0x1001,7))&&!q.SequenceEqual(Bus.Frame(1,3,0x3000,1))&&!q.SequenceEqual(Bus.Frame(1,3,0x8000,1)))throw new IOException("只允许读取七项运行数据");
   expected=q;echoed=false;
  }
 }
 public void Down(byte[] b){
  lock(this){
   if(expected==null||echoed||!expected.SequenceEqual(b))throw new IOException("发现其他下行请求，已暂停");
   echoed=true;
  }
 }
 public byte[] Accept(byte[] payload){
  lock(this){
   var frames=Split(payload);
   if(frames.Length>1)Joined++;
   byte[] reply=null;
   foreach(var b in frames){
    if(b.Length==9||b.Length==10)continue;
    if(expected==null||!echoed||reply!=null)throw new IOException("检测到非预期回包，已暂停");
    Bus.Words(expected,b,b[2]==0);reply=b;
   }
   foreach(var b in frames)if(b.Length==9||b.Length==10)Voltage(b);
   if(reply!=null)expected=null;
   return reply;
  }
 }
}
partial class Link:IDisposable {
 public MixedFeed Mixed;
 readonly Connection cfg;
 readonly Bus device;
 readonly MqttFactory factory=new MqttFactory();
 MqttServer server;
 IMqttClient client,peer;
 MqttClientOptions clientOptions;
 readonly object reconnectGate=new object();
 volatile bool disposed;
 DateTime lastSendAt;
 TaskCompletionSource<byte[]> pending;
 volatile bool parameterMode;
 readonly System.Collections.Generic.List<byte> paramBuffer=new System.Collections.Generic.List<byte>();
 DateTime paramChunkAt;
 byte paramStation,paramFunc;
 int paramWords;
 public Action<byte[]> Report;
 public Func<byte[],bool> RadioMessage;
 Action<MqttApplicationMessage> motorUp;
 public void SimulateReport(byte[] data){
  if(device==null||peer==null)throw new InvalidOperationException();
  Publish(peer,cfg.Up,data);
 }
 public Action<string,string> Trace=delegate{};
 public int Port {get{return cfg.Port;}}
 public bool Connected {get{return client!=null&&client.IsConnected;}}
 public Link(Connection c,Bus d){cfg=c;device=d;}
 static void Publish(IMqttClient c,string topic,byte[] data){
  c.PublishAsync(new MqttApplicationMessageBuilder().WithTopic(topic).WithPayload(data).Build(),CancellationToken.None).GetAwaiter().GetResult();
 }
 IMqttClient Join(string name,string topic,Func<MqttApplicationMessageReceivedEventArgs,Task> receive){
  var c=factory.CreateMqttClient();
  try{
   var options=new MqttClientOptionsBuilder().WithProtocolVersion(MqttProtocolVersion.V311)
    .WithClientId(name).WithTcpServer(cfg.Host,cfg.Port).WithCleanSession().WithKeepAlivePeriod(TimeSpan.FromSeconds(20)).WithTimeout(TimeSpan.FromSeconds(6));
   if(cfg.User!="")options.WithCredentials(cfg.User,cfg.Password);
   if(cfg.Tls)options.WithTlsOptions(t=>{
    t.UseTls();
    if(cfg.PeerCertificate!=null)t.WithCertificateValidationHandler(e=>{
     if(e.Certificate==null||!e.Certificate.GetRawCertData().SequenceEqual(cfg.PeerCertificate))return false;
     if(e.SslPolicyErrors==System.Net.Security.SslPolicyErrors.None)return true;
     if(e.SslPolicyErrors!=System.Net.Security.SslPolicyErrors.RemoteCertificateChainErrors||e.Chain==null)return false;
     var errors=e.Chain.ChainStatus;
     return errors.Length>0&&errors.All(x=>x.Status==System.Security.Cryptography.X509Certificates.X509ChainStatusFlags.UntrustedRoot);
    });
   });
   c.ApplicationMessageReceivedAsync+=receive;
   var built=options.Build();
   var r=c.ConnectAsync(built,CancellationToken.None).GetAwaiter().GetResult();
   if((int)r.ResultCode!=0)throw new IOException("连接被拒绝 "+r.ResultCode);
   var sub=c.SubscribeAsync(new MqttClientSubscribeOptionsBuilder().WithTopicFilter(topic).Build(),CancellationToken.None).GetAwaiter().GetResult();
   if(!sub.Items.Any()||sub.Items.Any(x=>(int)x.ResultCode>=128))throw new IOException("订阅失败 "+topic);
   if(name==cfg.Client)clientOptions=built;
   return c;
  }catch{c.Dispose();throw;}
 }
 static byte[] SimulateAt(byte[] raw){
  if(raw.Length<10||raw.Length>96||raw[0]!='@')return null;
  foreach(byte x in raw)if((x<32&&x!=10&&x!=13)||x>126)return null;
  var m=System.Text.RegularExpressions.Regex.Match(System.Text.Encoding.ASCII.GetString(raw),@"^@DTU:[^:\r\n]{1,64}:(CSQ|GPS|GPSINFO)\r?\n?$",System.Text.RegularExpressions.RegexOptions.IgnoreCase);
  if(!m.Success)return null;
  string k=m.Groups[1].Value.ToUpperInvariant();
  return System.Text.Encoding.ASCII.GetBytes(k=="CSQ"?"+CSQ: 24,99\r\nOK\r\n":k=="GPS"?"+GPS: Lac:0x1234,CellId:0x00005678\r\nOK\r\n":"+GPSINFO: 19.250000,110.180000\r\nOK\r\n");
 }
 public void Open(){
  if(device!=null){
   var probe=new TcpListener(IPAddress.Loopback,0);probe.Start();
   cfg.Port=((IPEndPoint)probe.LocalEndpoint).Port;probe.Stop();
   server=factory.CreateMqttServer(new MqttServerOptionsBuilder().WithDefaultEndpoint()
    .WithDefaultEndpointBoundIPAddress(IPAddress.Loopback).WithDefaultEndpointBoundIPV6Address(IPAddress.IPv6None)
    .WithDefaultEndpointPort(cfg.Port).Build());
   server.StartAsync().GetAwaiter().GetResult();
   peer=Join("sim-"+cfg.Client,cfg.Down,async e=>{
    var m=e.ApplicationMessage;
    if(m.Retain||m.Topic!=cfg.Down||device.Offline)return;
    var raw=m.PayloadSegment.ToArray();
    var response=raw.Length==8?device.Respond(raw):SimulateAt(raw);
    if(response!=null)await peer.PublishAsync(new MqttApplicationMessageBuilder().WithTopic(cfg.Up).WithPayload(response).Build(),CancellationToken.None);
   });
  }
  client=Join(cfg.Client,cfg.Up,e=>{
   var m=e.ApplicationMessage;
   if(motorUp!=null){motorUp(m);return Task.FromResult(0);}
   var handler=Volatile.Read(ref RadioMessage);
   if(handler!=null&&!m.Retain&&m.Topic==cfg.Up&&m.PayloadSegment.Count<=512&&handler(m.PayloadSegment.ToArray()))return Task.FromResult(0);
   if(Mixed!=null){
    if(m.Retain||Mixed.Error!=null)return Task.FromResult(0);
    var waiting=Volatile.Read(ref pending);
    try{
     if(m.PayloadSegment.Count>512)throw new IOException("超长上行");
     var bytes=m.PayloadSegment.ToArray();
     if(m.Topic==cfg.Down){
      if(bytes.Length<5||bytes[0]!='@'||!System.Text.Encoding.ASCII.GetString(bytes,0,5).Equals("@DTU:",StringComparison.OrdinalIgnoreCase))Mixed.Down(bytes);
     }
     else if(m.Topic==cfg.Up){
      var reply=Mixed.Accept(bytes);
      if(reply!=null&&waiting!=null)waiting.TrySetResult(reply);
     }
    }catch(IOException ex){
     Mixed.Error=ex.Message;
     if(waiting!=null)waiting.TrySetException(ex);
    }
    return Task.FromResult(0);
   }
   if(m.Topic==cfg.Up&&!m.Retain&&m.PayloadSegment.Count<=256){
    byte[] data=m.PayloadSegment.ToArray();
    if(Report!=null)Report(data);
    var slot=Volatile.Read(ref pending);
    if(device==null)Trace("上行",BitConverter.ToString(data));
    if(slot!=null&&data.Length>0&&!IsAtText(data)){
     byte[] ready=null;
     lock(paramBuffer){
      if(paramBuffer.Count>0&&(DateTime.UtcNow-paramChunkAt).TotalMilliseconds>600)paramBuffer.Clear();
      if(paramBuffer.Count==0&&data[0]!=paramStation&&(data.Length<5||IsAsciiText(data))){
       // Ignore short DTU heartbeats or ASCII packets while waiting for Modbus reply.
      }else{
       paramBuffer.AddRange(data);paramChunkAt=DateTime.UtcNow;
       while(paramBuffer.Count>0){
        int len=ExpectedModbusLength(paramBuffer,0);
        if(len==0)break;
        if(len<0){
         if(paramFunc==3||paramFunc==4){
          int next=paramBuffer.IndexOf(paramStation,1);
          if(next>0){paramBuffer.RemoveRange(0,next);continue;}
          paramBuffer.Clear();break;
         }
         ready=paramBuffer.ToArray();paramBuffer.Clear();break;
        }
        if(paramBuffer.Count<len)break;
        var frame=paramBuffer.Take(len).ToArray();paramBuffer.RemoveRange(0,len);
        bool voltage=frame[1]==3&&((frame.Length==9&&frame[2]==4)||(frame.Length==10&&frame[2]==0&&frame[3]==4));
        if(parameterMode&&voltage)continue;
        if((paramFunc==3||paramFunc==4)&&frame[0]!=paramStation)continue;
        if((paramFunc==3||paramFunc==4)&&!Bus.Pack(frame.Take(frame.Length-2).ToArray()).SequenceEqual(frame))continue;
        if((paramFunc==3||paramFunc==4)&&frame[1]==paramFunc&&frame[2]!=0x80&&paramWords>0){
         int bytes=frame[2]==0?frame[3]:frame[2];
         if(bytes!=2*paramWords)continue;
        }
        ready=frame;break;
       }
      }
     }
     if(ready!=null)slot.TrySetResult(ready);
    }
   }
   return Task.FromResult(0);
  });
  if(Mixed!=null){
   var sub=client.SubscribeAsync(new MqttClientSubscribeOptionsBuilder().WithTopicFilter(cfg.Down).Build(),CancellationToken.None).GetAwaiter().GetResult();
   if(!sub.Items.Any()||sub.Items.Any(x=>(int)x.ResultCode>=128))throw new IOException("无法核对下行通道");
  }
  if(device==null){
   client.DisconnectedAsync+=e=>{
    if(disposed)return Task.FromResult(0);
    if(motorUp!=null){
     bool inWrite=false;
     lock(motorGate){inWrite=motorQuery!=null&&motorQuery[1]==6;}
     if(inWrite){FailMotor("写入期间 MQTT 断开，请核对设备后重新连接");return Task.FromResult(0);}
    }
    Task.Run(async ()=>{
     for(int attempt=0;attempt<3&&!disposed;attempt++){
      await Task.Delay(attempt==0?800:2000);
      if(disposed||Connected)return;
      try{if(EnsureConnected())return;}catch{}
     }
    });
    return Task.FromResult(0);
   };
  }
 }
 public bool EnsureConnected(){
  if(disposed||client==null||clientOptions==null)return false;
  if(client.IsConnected)return true;
  lock(reconnectGate){
   if(disposed||client==null)return false;
   if(client.IsConnected)return true;
   var r=client.ConnectAsync(clientOptions,CancellationToken.None).GetAwaiter().GetResult();
   if((int)r.ResultCode!=0)return false;
   var sub=client.SubscribeAsync(new MqttClientSubscribeOptionsBuilder().WithTopicFilter(cfg.Up).Build(),CancellationToken.None).GetAwaiter().GetResult();
   if(!sub.Items.Any()||sub.Items.Any(x=>(int)x.ResultCode>=128))return false;
   if(Mixed!=null){
    var sub2=client.SubscribeAsync(new MqttClientSubscribeOptionsBuilder().WithTopicFilter(cfg.Down).Build(),CancellationToken.None).GetAwaiter().GetResult();
    if(!sub2.Items.Any()||sub2.Items.Any(x=>(int)x.ResultCode>=128))return false;
   }
   return client.IsConnected;
  }
 }
 int trialSent;
 public bool TrialReady {
  get{return cfg.A9Trial&&Volatile.Read(ref trialSent)==0&&(device!=null||
    (cfg.Host=="test.mosquitto.org"&&cfg.Port==1883&&cfg.Up=="isf/301/up"&&cfg.Down=="isf/301/down"));}
 }
 public bool ParameterWrites {
  get{
   if(cfg.A9Trial)return false;
   return device!=null||(!string.IsNullOrWhiteSpace(cfg.Host)&&cfg.Port>=1&&cfg.Port<=65535&&
    !string.IsNullOrWhiteSpace(cfg.Up)&&!string.IsNullOrWhiteSpace(cfg.Down)&&cfg.Up!=cfg.Down&&
    !cfg.Up.Contains("#")&&!cfg.Up.Contains("+")&&!cfg.Down.Contains("#")&&!cfg.Down.Contains("+")&&
    !cfg.Up.Any(char.IsControl)&&!cfg.Down.Any(char.IsControl));
  }
 }
 public byte[] ParameterRequest(byte[] q){
  if(q.Length!=8||q[0]==0)throw new IOException("请求无效");
  int a=q[2]*256+q[3],v=q[4]*256+q[5];
  if(q[1]==3){
   if(!Parameter.Allowed(a)||v!=1)throw new IOException("仅允许单参数读取");
  }else if(q[1]==6){
   if(Parameter.AcceptanceOnly(a))throw new IOException("验收项定义待核实，仅允许读取原值");
   if(cfg.A9Trial){
    if(!TrialReady||!q.SequenceEqual(Bus.Frame(1,6,0x4901,2))||Interlocked.Exchange(ref trialSent,1)!=0)
     throw new IOException("本次测试仅允许一次站号 1 的 A9-01 临时写入 2");
   }else if(!ParameterWrites)throw new IOException("此连接禁止写入");
   if(!Parameter.Allowed(a)&&!(a<0xf00&&Parameter.Allowed(a+0xf000))&&!(a>=0x4000&&a<0x5000&&Parameter.Allowed(a+0x6000)))throw new IOException("禁止该地址");
  }else throw new IOException("功能码无效");
  paramStation=q[0];
  lock(paramBuffer)paramBuffer.Clear();
  parameterMode=true;
  try{return Send(q);}finally{parameterMode=false;lock(paramBuffer)paramBuffer.Clear();}
 }
 public bool ControlWrites {get{return ParameterWrites;}}
 public byte[] MonitorRequest(byte[] q){
  if(q.Length==8&&q[1]==6){
   if(!ControlWrites)throw new IOException("当前连接不支持远程控制");
   int a=q[2]*256+q[3],v=q[4]*256+q[5];
   if((a==4096&&v>=1&&v<=10000)||(a==8192&&(v==1||v==6||v==7)))return Send(q);
   throw new IOException("不支持该远程写入");
  }
  return Request(q);
 }
 public byte[] Request(byte[] q){
  if(device==null&&(q.Length!=8||(q[1]!=3&&q[1]!=4)||q[4]!=0||q[5]<1||q[5]>12))throw new IOException("远程只读");
  return Send(q);
 }
 byte[] Send(byte[] q){
  if(!Connected&&device==null){try{EnsureConnected();}catch{}}
  if(!Connected)throw new IOException("MQTT 已断开，正在重连");
  if(device==null){
   int gap=(int)(DateTime.UtcNow-lastSendAt).TotalMilliseconds;
   if(gap>=0&&gap<60)Thread.Sleep(60-gap);
  }
  var slot=new TaskCompletionSource<byte[]>();
  try{
   if(Mixed!=null)Mixed.Begin(q);
   lock(paramBuffer){paramStation=q[0];paramFunc=q[1];paramWords=q[4]*256+q[5];paramBuffer.Clear();}
   Volatile.Write(ref pending,slot);
   Publish(client,cfg.Down,q);lastSendAt=DateTime.UtcNow;
   if(!slot.Task.Wait(cfg.Timeout))throw new TimeoutException("MQTT 已发送，未收到设备响应");
   return slot.Task.Result;
  }finally{Volatile.Write(ref pending,null);lock(paramBuffer)paramBuffer.Clear();}
 }
 public void Dispose(){
  disposed=true;
  if(client!=null)client.Dispose();
  if(peer!=null)peer.Dispose();
  if(server!=null){try{server.StopAsync(new MqttServerStopOptions()).Wait(1500);}finally{server.Dispose();}}
 }
}
