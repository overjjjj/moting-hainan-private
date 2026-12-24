using System;
using System.Drawing;
using System.IO;
using System.Security.Cryptography.X509Certificates;
using System.Windows.Forms;

sealed class MotorGateway:Form {
 readonly TextBox host,port,up,down,user,password;
 readonly CheckBox dedicated;
 readonly Button certificate;
 readonly Label hint;
 byte[] pin;
 TextBox Input(string label,int x,int y,int width){
  Controls.Add(new Label{Text=label,Bounds=new Rectangle(x,y,width,22),ForeColor=Color.LightSteelBlue});
  var field=new TextBox{Bounds=new Rectangle(x,y+24,width,28),BackColor=Color.FromArgb(23,42,66),ForeColor=Color.White,BorderStyle=BorderStyle.FixedSingle};
  Controls.Add(field);return field;
 }
 Button ButtonAt(string text,int x,int y,int width,Action action){
  var b=new Button{Text=text,Bounds=new Rectangle(x,y,width,36),FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(36,68,99)};
  b.Click+=delegate{try{action();}catch(Exception ex){hint.Text=ex.Message;}};
  Controls.Add(b);return b;
 }
 Connection settings;
 public static void Open(Form owner=null,int stationId=1){
  Connection cfg;
  using(var gateway=new MotorGateway()){
   if(gateway.ShowDialog(owner)!=DialogResult.OK)return;
   cfg=gateway.settings;
  }
  try{using(var page=new MotorPage(cfg,stationId))page.ShowDialog(owner);}
  finally{cfg.Password="";}
 }
 MotorGateway(){
  Text="电机配置  ·  MQTT 远程调试";StartPosition=FormStartPosition.CenterScreen;
  Font=new Font("Microsoft YaHei UI",15,GraphicsUnit.Pixel);AutoScaleMode=AutoScaleMode.None;
  ClientSize=new Size(614,486);FormBorderStyle=FormBorderStyle.FixedDialog;MaximizeBox=false;
  BackColor=Color.FromArgb(9,18,31);ForeColor=Color.White;
  Controls.Add(new Label{Text="ISF100B   /   远程单机配置",Font=new Font(Font.FontFamily,21,GraphicsUnit.Pixel),Bounds=new Rectangle(22,19,315,36)});
  dedicated=new CheckBox{Text="启用 TLS 加密",ForeColor=Color.Gold,Bounds=new Rectangle(353,17,245,36)};
  Controls.Add(dedicated);
  host=Input("MQTT 服务器",22,69,431);port=Input("端口",467,69,123);
  up=Input("上行主题   /   网关回复",22,136,568);
  down=Input("下行主题   /   助手请求",22,203,568);
  user=Input("账号",22,270,268);password=Input("密码",304,270,286);password.UseSystemPasswordChar=true;
  hint=new Label{Bounds=new Rectangle(22,340,568,66),ForeColor=Color.LightSteelBlue};Controls.Add(hint);
  certificate=ButtonAt("选择服务器证书",22,424,188,ChooseCertificate);
  var next=ButtonAt("进入参数页",383,424,207,EnterPage);
  next.BackColor=Color.FromArgb(84,206,255);next.ForeColor=BackColor;
  dedicated.CheckedChanged+=delegate{SetMode();};SetMode();
  var saved=MqttHistory.Load();
  if(saved!=null){
   dedicated.Checked=saved.Tls;
   host.Text=saved.Host;port.Text=saved.Port.ToString();
   up.Text=saved.Up;down.Text=saved.Down;user.Text=saved.User;
   MqttHistory.AttachHosts(host);
  }
 }
 void SetMode(){
  bool priv=dedicated.Checked;
  user.Clear();password.Clear();pin=null;certificate.Text="选择服务器证书";
  user.Enabled=password.Enabled=true;certificate.Visible=priv;
  host.Text=priv?"":"test.mosquitto.org";port.Text=priv?"8883":"1883";
  up.Text=priv?"":"isf/301/up";down.Text=priv?"":"isf/301/down";
  hint.Text=priv?"TLS 加密通道（账号密码与服务器证书可选）。默认校验系统信任的服务器证书。\n进入参数页后先点击「连接 MQTT」，连接成功后再点击「读取实机配置」。":
   "已开放 MQTT 远程参数读取、XML 对比与写入（账号密码可选）。\n进入参数页后先点击「连接 MQTT」，连接成功后再点击「读取实机配置」。";
 }
 void ChooseCertificate(){
  if(pin!=null){pin=null;certificate.Text="选择服务器证书";return;}
  using(var picker=new OpenFileDialog{Filter="DER 公钥证书|*.cer;*.der"}){
   if(picker.ShowDialog(this)!=DialogResult.OK)return;
   var bytes=File.ReadAllBytes(picker.FileName);
   if(X509Certificate2.GetCertContentType(bytes)!=X509ContentType.Cert)throw new IOException("仅接受服务器公钥证书");
   using(var cert=new X509Certificate2(bytes)){pin=cert.RawData;certificate.Text="清除已选证书";}
  }
 }
 void EnterPage(){
  int number;if(!int.TryParse(port.Text,out number))throw new IOException("请输入有效端口");
  var cfg=new Connection{Host=host.Text.Trim(),Port=number,Up=up.Text.Trim(),Down=down.Text.Trim(),
   Tls=dedicated.Checked,User=user.Text.Trim(),Password=password.Text,PeerCertificate=pin,Timeout=6500};
  Link.ValidateMotorConnection(cfg);
  MqttHistory.Save(cfg);
  password.Clear();
  settings=cfg;
  DialogResult=DialogResult.OK;
 }
}
