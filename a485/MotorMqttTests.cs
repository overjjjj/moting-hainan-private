using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Threading.Tasks;
using MQTTnet;
using MQTTnet.Server;
using MQTTnet.Protocol;

class MotorMqttTests {
 static void Check(bool ok,string text){
  if(!ok)throw new Exception(text);
  Console.WriteLine("PASS "+text);
 }
 static void Reject(Action action,string text){
  try{action();}catch(IOException){Console.WriteLine("PASS rejected "+text);return;}
  throw new Exception("accepted "+text);
 }
 static int Port(){
  var probe=new TcpListener(IPAddress.Loopback,0);probe.Start();
  try{return ((IPEndPoint)probe.LocalEndpoint).Port;}finally{probe.Stop();}
 }
 static int Main(){
  try{Run();return 0;}catch(Exception e){Console.WriteLine(e.GetType().Name+" "+e.GetBaseException().Message+" "+e.StackTrace);return 1;}
 }
 static void Run(){
  var captured=new byte[]{1,3,0x80,1,0,4,0x3c,9};
  var report=new byte[]{1,3,4,0x17,0xc9,0,0,0x2f,0xb9};
  var read=Bus.Frame(1,3,0xa918,1);
  foreach(var bytes in new[]{captured,captured.Concat(report).ToArray(),report.Concat(captured).ToArray(),Bus.Pack(1,131,2)}){
   try{Link.MotorReply(1,read,bytes);throw new Exception("invalid address accepted");}
   catch(IOException ex){Check(ex.Message.Contains("无效地址"),"address exception decoded "+BitConverter.ToString(bytes));}
  }
  var bad=(byte[])captured.Clone();bad[7]^=1;
  foreach(var bytes in new[]{bad,captured.Take(7).ToArray(),Bus.Pack(2,3,128,1,0,4),Bus.Pack(1,3,128,1,0,5),
   Bus.Pack(1,3,128,2,0,4),captured.Concat(captured).ToArray(),captured.Concat(bad).ToArray()}){
   try{Link.MotorReply(1,read,bytes);throw new Exception("malformed reply accepted");}
   catch(IOException ex){Check(!ex.Message.Contains("无效地址"),"other errors stop "+BitConverter.ToString(bytes));}
  }
  Check(Parameter.Decode(read,Bus.Pack(1,3,2,0,4))==4,"raw 4 stays a valid value");
  var q=Bus.Frame(7,3,0xf101,1);var v=Bus.Pack(7,3,4,19,240,0,0);var r=Bus.Pack(7,3,2,0,55);
  Check(Link.MotorReply(7,null,v)==null,"voltage alone ignored");
  Check(Link.MotorReply(7,q,v.Concat(r).Concat(v).ToArray()).SequenceEqual(r),"voltage both sides");
  Reject(()=>Link.MotorReply(7,null,r),"unsolicited reply");
  Reject(()=>Link.MotorReply(7,q,r.Concat(r).ToArray()),"duplicate reply");
  Reject(()=>Link.MotorReply(7,q,Bus.Pack(1,3,2,0,55)),"wrong station");
  Reject(()=>Link.MotorReply(7,q,Bus.Pack(7,131,2)),"exception");
  Reject(()=>Link.MotorReply(7,q,v.Take(7).ToArray()),"truncated");
  v[7]^=1;Reject(()=>Link.MotorReply(7,q,r.Concat(v).ToArray()),"bad CRC after reply");
  Reject(()=>Link.ValidateMotorConnection(new Connection{Port=1883,Up="#"}),"wildcard");
  Reject(()=>Link.ValidateMotorConnection(new Connection{Port=1883,Up="x",Down="x"}),"same topic");
  Reject(()=>Link.ValidateMotorConnection(new Connection{Port=1883,A9Trial=true}),"trial bypass");
  Reject(()=>Link.ValidateMotorConnection(new Connection{Port=1883,User="u"}),"incomplete account");
  Reject(()=>Link.ValidateMotorConnection(new Connection{Port=8883,Tls=true,User="u"}),"incomplete TLS account");
  Reject(()=>Link.ValidateMotorConnection(new Connection{Port=1883,PeerCertificate=new byte[]{1}}),"cert without TLS");
  var password=Guid.NewGuid().ToString("N");
  using(var key=RSA.Create()){
   var req=new CertificateRequest("CN=localhost",key,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1);
   var san=new SubjectAlternativeNameBuilder();san.AddIpAddress(IPAddress.Loopback);req.CertificateExtensions.Add(san.Build());
   using(var temp=req.CreateSelfSigned(DateTimeOffset.Now.AddMinutes(-1),DateTimeOffset.Now.AddMinutes(10)))
   using(var cert=new X509Certificate2(temp.Export(X509ContentType.Pfx,password),password)){
    Loop(false,cert,password);Loop(true,cert,password);
   }
  }
 }
 static void Loop(bool tls,X509Certificate2 cert,string password){
  int port=Port();
  var options=new MqttServerOptionsBuilder();
  if(tls)options.WithoutDefaultEndpoint().WithEncryptedEndpoint().WithEncryptedEndpointPort(port)
   .WithEncryptedEndpointBoundIPAddress(IPAddress.Loopback).WithEncryptedEndpointBoundIPV6Address(IPAddress.IPv6None).WithEncryptionCertificate(cert);
  else options.WithDefaultEndpoint().WithDefaultEndpointPort(port).WithDefaultEndpointBoundIPAddress(IPAddress.Loopback).WithDefaultEndpointBoundIPV6Address(IPAddress.IPv6None);
  using(var broker=new MqttFactory().CreateMqttServer(options.Build())){
   var cfg=new Connection{Host="127.0.0.1",Port=port,Up="bench/up",Down="bench/down",Tls=tls,Timeout=2000};
   if(tls){cfg.User="bench";cfg.Password=password;cfg.PeerCertificate=cert.RawData;}
   var fake=new MotorDeviceTests.Fake();
   int count=0;bool drop=false,dropRead=false,split=false;
   broker.ValidatingConnectionAsync+=e=>{
    if(tls&&(e.UserName!="bench"||e.Password!=password))e.ReasonCode=MqttConnectReasonCode.BadUserNameOrPassword;
    return Task.FromResult(0);
   };
   broker.InterceptingPublishAsync+=async e=>{
    if(string.IsNullOrEmpty(e.ClientId))return;
    var m=e.ApplicationMessage;
    if(m.Topic!=cfg.Down||m.Retain)throw new Exception("unexpected topic");
    byte[] frame=m.PayloadSegment.ToArray();count++;
    byte[] answer=frame[1]==3&&frame[2]==0xa9&&frame[3]==0x1c?Bus.Pack(7,3,128,1,0,4):fake.Exchange(frame);
    if(dropRead&&frame[1]==3)return;
    if(drop&&frame[1]==6)return;
    if(split&&frame[1]==3){
     await broker.InjectApplicationMessage(new InjectedMqttApplicationMessage(new MqttApplicationMessageBuilder().WithTopic(cfg.Up).WithPayload(new byte[]{7,3,0xe4}).Build()));
     await broker.InjectApplicationMessage(new InjectedMqttApplicationMessage(new MqttApplicationMessageBuilder().WithTopic(cfg.Up).WithPayload(System.Text.Encoding.ASCII.GetBytes("www")).Build()));
     await broker.InjectApplicationMessage(new InjectedMqttApplicationMessage(new MqttApplicationMessageBuilder().WithTopic(cfg.Up).WithPayload(answer.Take(3).ToArray()).Build()));
     await Task.Delay(15);
     await broker.InjectApplicationMessage(new InjectedMqttApplicationMessage(new MqttApplicationMessageBuilder().WithTopic(cfg.Up).WithPayload(answer.Skip(3).ToArray()).Build()));
     return;
    }
    var voltage=Bus.Pack(7,3,4,19,240,0,0);
    var data=count%2==0?answer.Concat(voltage):voltage.Concat(answer);
    await broker.InjectApplicationMessage(new InjectedMqttApplicationMessage(new MqttApplicationMessageBuilder().WithTopic(cfg.Up).WithPayload(data.ToArray()).Build()));
   };
   broker.StartAsync().GetAwaiter().GetResult();
   try{
    foreach(bool wide in new[]{false,true}){
     cfg.Client="bench-"+(tls?"tls-":"plain-")+(wide?"w":"s");cfg.Timeout=2000;
     fake=new MotorDeviceTests.Fake{Wide=wide};
     using(var link=new Link(cfg,null)){
      link.OpenMotor(7);
      foreach(var noise in new[]{new byte[0],System.Text.Encoding.ASCII.GetBytes("00"),System.Text.Encoding.ASCII.GetBytes("OK\r\n"),Bus.Pack(7,3,4,19,240,0,0)})
       broker.InjectApplicationMessage(new InjectedMqttApplicationMessage(new MqttApplicationMessageBuilder().WithTopic(cfg.Up).WithPayload(noise).Build())).GetAwaiter().GetResult();
      System.Threading.Thread.Sleep(60);
      Check(link.MotorReady&&link.MotorPackets>=2,"idle heartbeats/AT/voltage keep MQTT connected");
      var session=new MotorSession(new MotorDevice(7,"loopback",link.MotorExchange));
      split=true;
      var splitRead=session.Read();
      Check(splitRead[0]==55&&link.MotorReady,"split <5B UART chunks + heartbeat reassembled wide="+wide);
      split=false;
      dropRead=true;cfg.Timeout=350;
      bool readTimedOut=false;
      try{session.Read();}catch(TimeoutException){readTimedOut=true;}
      dropRead=false;cfg.Timeout=2000;
      Check(readTimedOut&&link.MotorReady,"read timeout keeps MQTT connected for retry");
      var before=session.Read();
      Check(before[0]==55&&link.MotorWritable,"MQTT read+writable with voltage TLS="+tls+" wide="+wide);
      int start=count;
      foreach(int addr in new[]{0xa916,0xa91c,0xa91d,0xa918,0xf617}){
       Reject(()=>link.MotorExchange(Bus.Frame(7,6,addr,1)),"read-only acceptance EEPROM");
       Reject(()=>link.MotorExchange(Bus.Frame(7,6,Parameter.Ram(addr),1)),"read-only acceptance RAM");
      }
      Reject(()=>link.MotorExchange(Bus.Frame(7,6,0x2000,1)),"control");
      Reject(()=>link.MotorExchange(Bus.Frame(7,6,0xa901,2)),"A9 permanent");
      Reject(()=>link.MotorExchange(Bus.Frame(7,6,0x4908,2)),"unlisted A9 RAM");
      Reject(()=>link.MotorExchange(Bus.Frame(7,3,0xa901,8)),"shifted A9 group");
      Reject(()=>link.MotorExchange(Bus.Frame(1,3,0xf101,1)),"other station");
      Reject(()=>link.MotorExchange(Bus.Frame(7,3,0xf100,2)),"reserved voltage length");
      Reject(()=>link.MotorExchange(Bus.Frame(7,3,0xf008,13)),"unexpected block length");
      Reject(()=>link.MotorExchange(Bus.Frame(7,3,0xf70a,2)),"identity pair conflicts with voltage");
      Reject(()=>link.MotorExchange(Bus.Frame(7,3,0xf101,6)),"shifted block");
      Check(start==count,"blocked locally, zero publishes");
      fake.Values[0xa916]=420;
      var extra=new MotorDevice(7,"extra",link.MotorExchange);
      foreach(bool chunks in new[]{false,true}){
       split=chunks;
       try{extra.ReadAcceptance(1);throw new Exception("invalid address returned as data");}
       catch(IOException ex){Check(ex.Message.Contains("无效地址"),"invalid address split="+split);}
       Check(link.MotorReady&&extra.ReadAcceptance(0)==420,"read next after invalid address");
      }
      split=false;
      string root=Path.Combine(Path.GetTempPath(),"Remote-"+Guid.NewGuid().ToString("N"));
      for(int j=0;j<8;j++)fake.Values[0xa900+j]=500+j;
      split=true;
      var a9Before=session.Read(true);
      split=false;
      var a9Goal=a9Before.WithA9(new int?[]{1234,null,null,null,null,null,0,null});
      session.Apply(a9Before,a9Goal,root+"-a9.xml");
      Check(session.Verified!=null&&session.Verified[10]==1234&&session.Verified[16]==0&&fake.Writes.SequenceEqual(new[]{0x4900,0x4906}),
       "A9 group, explicit RAM only, split and voltage TLS="+tls+" wide="+wide);
      fake.Writes.Clear();
      var target=MotorConfig.Load("ISF100B-7.5kW.xml");
      session.Apply(before,target,root+".xml");
      Check(session.Verified!=null&&fake.Writes.Count==9&&fake.Values[0xf101]==75,(tls?"TLS":"Plain")+" RAM 9 writes + group verification");
      session.Apply(session.Verified,target,root+"-save.xml",true);
      Check(session.Verified!=null&&fake.Writes.Count==19&&fake.Saved[0xf101]==75,(tls?"TLS":"Plain")+" EEPROM 10 writes");
      session.Apply(session.Verified,MotorConfig.Load(root+".xml"),root+"-restore.xml",true);
      Check(session.Verified!=null&&fake.Saved[0xf101]==55,(tls?"TLS":"Plain")+" restore");
      Console.WriteLine("Report "+root+".txt");
      if(wide){
       drop=true;cfg.Timeout=450;int writes=fake.Writes.Count;
       session.Apply(session.Verified,target,root+"-lost.xml");
       Check(session.Verified==null&&!link.MotorReady&&fake.Writes.Count==writes+1&&session.Error.Contains("核对一致"),"lost write ACK verified by block then stopped without retry");
       Reject(()=>session.Read(),"reuse after timeout");
      }else{
       var prior=session.Read(true);
       var one=prior.WithA9(new int?[]{null,null,null,null,null,null,null,0});
       drop=true;cfg.Timeout=450;int writes=fake.Writes.Count;
       session.Apply(prior,one,root+"-a9-lost.xml");
       Check(session.Verified==null&&!link.MotorReady&&fake.Writes.Count==writes+1&&fake.Writes.Last()==0x4907&&
        fake.Reads.Last()=="A900/8"&&session.Error.Contains("核对一致"),"lost A9 ACK checked with eight words, no retry");
      }
      drop=false;
     }
    }
   }finally{broker.StopAsync(new MqttServerStopOptions()).GetAwaiter().GetResult();}
  }
 }
}
