using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Threading.Tasks;
using System.Linq;
using MQTTnet;
using MQTTnet.Server;
using MQTTnet.Protocol;
class PrivateTests {
 static void Check(bool ok){if(!ok)throw new Exception("unexpected result");}
 static int Main(){try{Run();return 0;}catch(Exception ex){Console.WriteLine(ex);return 1;}}
 static void Run(){
  var probe=new TcpListener(IPAddress.Loopback,0);probe.Start();
  int port=((IPEndPoint)probe.LocalEndpoint).Port;probe.Stop();
  string password=Guid.NewGuid().ToString("N");
  using(var key=RSA.Create()){
   var request=new CertificateRequest("CN=localhost",key,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1);
   var san=new SubjectAlternativeNameBuilder();san.AddDnsName("localhost");request.CertificateExtensions.Add(san.Build());
   using(var temp=request.CreateSelfSigned(DateTimeOffset.Now.AddMinutes(-2),DateTimeOffset.Now.AddMinutes(15)))
   using(var cert=new X509Certificate2(temp.Export(X509ContentType.Pfx,password),password))
   using(var broker=new MqttFactory().CreateMqttServer(new MqttServerOptionsBuilder().WithoutDefaultEndpoint()
    .WithEncryptedEndpoint().WithEncryptedEndpointPort(port).WithEncryptedEndpointBoundIPAddress(IPAddress.Loopback)
    .WithEncryptedEndpointBoundIPV6Address(IPAddress.IPv6None).WithEncryptionCertificate(cert).Build())){
    int connections=0,writes=0,denied=0,queries=0;
    string pin=Guid.NewGuid().ToString("N").Substring(0,4);
    var sim=new Bus(1,null){Isf=true,Parameters=true};
    broker.ValidatingConnectionAsync+=e=>{
     if(e.Username!="bench"||e.Password!=password)e.ReasonCode=MqttConnectReasonCode.BadUserNameOrPassword;
     else{connections++;e.SessionItems["scope"]="bench";}
     return Task.FromResult(0);
    };
    broker.InterceptingSubscriptionAsync+=e=>{
     if(e.TopicFilter.Topic!=(string)e.SessionItems["scope"]+"/up"){
      e.ProcessSubscription=false;e.Response.ReasonCode=MqttSubscribeReasonCode.UnspecifiedError;
     }
     return Task.FromResult(0);
    };
    broker.InterceptingPublishAsync+=async e=>{
     var m=e.ApplicationMessage;
     if(string.IsNullOrEmpty(e.ClientId))return;
     if(m.Topic!=(string)e.SessionItems["scope"]+"/down"){
      e.ProcessPublish=false;denied++;return;
     }
     var q=m.PayloadSegment.ToArray();
     if(q[0]=='@'){
      var text=System.Text.Encoding.ASCII.GetString(q);
      var commands=new[]{"CSQ","GPS","GPSINFO"};
      Check(!m.Retain && text=="@DTU:"+pin+":"+commands[queries]+"\r\n");
      var answer=new[]{"+CSQ: 21,99","+GPS: Lac:0x581b,CellId:0x0b8aa201","+GPSINFO: 30.1842195,120.2400433"}[queries++];
      foreach(var data in new[]{q,Bus.Pack(1,3,4,19,150,0,0),System.Text.Encoding.ASCII.GetBytes(answer+"\r\nOK\r\n")})
       await broker.InjectApplicationMessage(new InjectedMqttApplicationMessage(new MqttApplicationMessageBuilder().WithTopic("bench/up").WithPayload(data).Build()));
      return;
     }
     if(q[1]==6){Check(q[2]==0x49&&q[3]==1&&q[4]==0&&q[5]==2);writes++;}
     var reply=sim.Respond(q);
     await broker.InjectApplicationMessage(new InjectedMqttApplicationMessage(new MqttApplicationMessageBuilder().WithTopic("bench/up").WithPayload(Bus.Pack(1,3,4,19,150,0,0)).Build()));
     await broker.InjectApplicationMessage(new InjectedMqttApplicationMessage(new MqttApplicationMessageBuilder().WithTopic("bench/up").WithPayload(reply).Build()));
    };
    broker.StartAsync().GetAwaiter().GetResult();
    try{
     var cfg=new Connection{Host="localhost",Port=port,Up="bench/up",Down="bench/down",User="bench",Password=password,Tls=true,PeerCertificate=cert.RawData};
     using(var link=new Link(cfg,null)){
      link.Open();
      link.Trace=(direction,data)=>{throw new Exception("unexpected trace");};
      foreach(var kind in new[]{"CSQ","GPS","GPSINFO"}){
       var reply=link.ReadModule(kind,pin);
       Check(reply!=null&&reply!="未获取"&&!reply.Contains("@DTU"));
      }
      foreach(var s in new[]{"bad\r\n","a:b",""}){
       try{link.ReadModule("GPS",s);throw new Exception("invalid pin accepted");}catch(IOException){}
      }
      try{link.ReadModule("RESET",pin);throw new Exception("invalid query accepted");}catch(IOException){}
      Check(queries==3);
      Console.WriteLine("PASS 3 manual AT queries, no trace, ignored echoes, unrelated frames, invalid input rejected");
      link.Trace=delegate{};
      var io=new Parameter(1,link.ParameterRequest);
      Check(io.Read(0xA901)==1);
      Check(io.Save(0xA901,1,2,false)==2);
      Check(io.Read(0xA901)==2&&connections==1&&writes==1);
      Console.WriteLine("PASS TLS MQTT 1 connection, A9-01 1 -> RAM 2 -> read 2, one write");
     }
     cfg.PeerCertificate=new byte[]{1,2,3};
     bool failed=false;
     using(var bad=new Link(cfg,null)){try{bad.Open();}catch{failed=true;}}
     Check(failed&&connections==1);
     Console.WriteLine("PASS mismatched certificate rejected");
     cfg.PeerCertificate=cert.RawData;cfg.Password="wrong";failed=false;
     using(var wrong=new Link(cfg,null)){try{wrong.Open();}catch{failed=true;}}
     Check(failed&&connections==1);
     cfg.Password=password;cfg.Up="second/up";failed=false;
     using(var cross=new Link(cfg,null)){try{cross.Open();}catch{failed=true;}}
     Check(failed&&connections==2);
     cfg.Up="bench/up";cfg.Down="second/down";cfg.Timeout=600;failed=false;
     using(var cross=new Link(cfg,null)){
      cross.Open();
      try{new Parameter(1,cross.ParameterRequest).Read(0xa901);}catch(TimeoutException){failed=true;}
     }
     Check(failed&&denied==1&&writes==1);
     Console.WriteLine("PASS wrong password, cross-device subscriptions and publishes rejected");
    }finally{broker.StopAsync(new MqttServerStopOptions()).GetAwaiter().GetResult();}
   }
  }
 }
}
