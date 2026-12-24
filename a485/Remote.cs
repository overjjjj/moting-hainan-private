using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Drawing;
using System.Globalization;
using System.Windows.Forms;
using System.Threading.Tasks;
using System.Collections.Generic;

partial class Desk {
 Link local;
 Button remote;
 void OpenRemote(){
  if(busy||bus!=null)return;
  using(var window=new RemoteDesk(id.Text,model.SelectedIndex,false))window.ShowDialog(this);
 }
 class RemoteDesk:Form {
  Connection cfg=new Connection();
  Link link;
  TextBox host,num,client,user,password,up,down,station,address;
  CheckBox tls;
  ComboBox func;
  Button join,read,readRadio;
  Radio remoteRadio=new Radio();
  Label state,result,traffic,drive;
  ComboBox preset;
  int received;
  bool choosing;
  readonly List<int> points=new List<int>();
  void Point(string name,int a){points.Add(a);preset.Items.Add(name+"  "+a.ToString("X4"));}
  void LoadPoints(){
   points.Clear();preset.Items.Clear();preset.Items.Add("自定义地址");
   if(format.SelectedIndex==G3Profile){
    Point("驱动状态",0x2820);Point("报警字",0x2821);Point("母线电压",0x2830);Point("有效电流",0x2835);
    Point("输出电压",0x2836);Point("电机温度",0x2832);Point("IGBT 温度",0x2833);Point("转速双字",0x2810);Point("控制状态",0x6041);
   }else{
    Point("母线电压",0x1002);Point("运行状态",0x3000);Point("故障码",0x8000);
    Point("运行频率",0x1001);Point("输出电流",0x1004);Point("输出电压",0x1003);
    if(IsC(format.SelectedIndex)){
     Point("运行转速",0x1007);
     foreach(var field in A9Setting.All)Point(field.Code+"  "+field.Name,field.Address);
    }else Point("驱动器温度",0x100c);
   }
   preset.SelectedIndex=0;
  }
  void SelectPoint(){
   int a=points[preset.SelectedIndex-1];
   address.Text=a.ToString("X4");count.Value=a==0x2810?2:1;func.SelectedIndex=0;
  }
  void ResetPoint(){if(!choosing&&preset.SelectedIndex>0)preset.SelectedIndex=0;}

  ListBox entries;
  List<Control> settings=new List<Control>();
  List<string> records=new List<string>();
  bool pending;
  T Put<T>(T ctl,int x,int y,int w,int h) where T:Control{
   ctl.Bounds=new Rectangle(x,y,w,h);Controls.Add(ctl);return ctl;
  }
  Label Caption(string t,int x,int y,int w,int size,Color c){
   return Put(new Label{Text=t,Font=new Font("Microsoft YaHei UI",size,GraphicsUnit.Pixel),ForeColor=c,TextAlign=ContentAlignment.MiddleLeft},x,y,w,32);
  }
  TextBox Field(string name,string value,int x,int y,int width,bool connection=true){
   if(name.Length>0)Caption(name,x,y,width,14,muted);
   var t=Put(new TextBox{Text=value,BackColor=panel,ForeColor=white,BorderStyle=BorderStyle.FixedSingle},x,y+32,width,30);
   if(connection)settings.Add(t);return t;
  }
  Button Btn(string text,int x,int y,int w,Action action){
   var b=Put(new Button{Text=text,BackColor=cyan,ForeColor=bg,FlatStyle=FlatStyle.Flat},x,y,w,36);
   b.FlatAppearance.BorderSize=0;b.Click+=delegate{action();};return b;
  }
  public Link Selected;
  public Connection SelectedConfig;
  public string Endpoint;
  readonly bool transfer;
  ComboBox format;
  NumericUpDown count;
  public RemoteDesk(string stationId,int profile,bool monitor){
   transfer=monitor;
   Text="海南变频器调试助手 "+IsfVersion+"  /  MQTT 远程调试";StartPosition=FormStartPosition.CenterParent;
   Font=new Font("Microsoft YaHei UI",15,GraphicsUnit.Pixel);BackColor=bg;ForeColor=white;
   AutoScaleMode=AutoScaleMode.None;AutoScroll=true;ClientSize=new Size(1000,678);
   Caption(monitor?"远程监控连接":"MQTT 诊断",23,10,259,20,white);

   state=Caption("服务未连接",299,12,170,15,muted);
   traffic=Caption("上行  0 条",471,12,275,15,muted);
   drive=Caption("电机状态  未知",750,12,230,15,amber);

   host=Field("服务器地址","",24,39,350);
   num=Field("端口","8883",392,39,98);
   client=Field("客户端 ID（独立于设备）",cfg.Client,509,39,291);
   user=Field("用户名（可选）","",24,105,350);
   password=Field("密码","",392,105,270);password.UseSystemPasswordChar=true;
   tls=Put(new CheckBox{Text="启用 TLS",Checked=true,ForeColor=cyan},684,131,125,35);
   settings.Add(tls);
   tls.CheckedChanged+=delegate{if(num.Text=="8883"||num.Text=="1883")num.Text=tls.Checked?"8883":"1883";};
   join=Btn("连接并订阅",817,129,160,Join);
   up=Field("上行主题    接收模块消息","",24,171,466);
   down=Field(monitor?"下行主题    监控必填":"下行主题    留空时只监听，不发送查询","",509,171,468);
   var saved=MqttHistory.Load();
   if(saved!=null){
    tls.Checked=saved.Tls;
    host.Text=saved.Host;num.Text=saved.Port.ToString();
    user.Text=saved.User;up.Text=saved.Up;down.Text=saved.Down;
    MqttHistory.AttachHosts(host);
   }
   Caption(monitor?"先核实设备、站号与两条专用主题。连接后将自动读取。":"填写服务器和上行主题即可监听。主动读取需要厂家确认下行主题。",24,236,953,14,amber);
   format=Put(new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,FlatStyle=FlatStyle.Flat},24,306,290,32);
   format.Items.AddRange(profiles);format.SelectedIndex=profile;
   Caption("设备协议",24,271,285,14,muted);
   station=Field("站号",stationId,330,271,76,false);
   if(monitor){
    station.ReadOnly=true;format.Enabled=false;
    Caption(profile==G3Profile?"G3 仅读取，需独占设备主题。":"连接后主界面采集，核对读数后可授权控制（支持公共与专用 MQTT）。",430,303,529,15,cyan);
   }
   Caption("功能码",422,271,151,14,muted).Visible=!monitor;
   func=Put(new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,FlatStyle=FlatStyle.Flat},422,306,165,31);
   func.Items.AddRange(new[]{"03  保持寄存器","04  输入寄存器"});func.SelectedIndex=0;
   Caption("快速选点",605,271,185,14,muted).Visible=!monitor;
   preset=Put(new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,FlatStyle=FlatStyle.Flat},605,306,195,31);
   preset.DropDownWidth=350;LoadPoints();
   address=Field(monitor?"":"地址（十六进制）","",24,343,194,false);
   Caption("读取字数  1–12",240,343,161,14,muted).Visible=!monitor;
   count=Put(new NumericUpDown{Minimum=1,Maximum=12,Value=1},240,376,166,32);
   readRadio=Btn("读取 4G/GPS",817,304,160,ReadRadio);readRadio.BackColor=green;readRadio.ForeColor=bg;
   read=Btn("读取寄存器",817,371,160,ReadOne);
   Caption("仅在专用主题下查询，避免其他程序同时轮询。",424,374,390,14,muted).Visible=!monitor;
   foreach(Control item in new Control[]{func,preset,address,count,read,readRadio})item.Visible=!monitor;
   station.TextChanged+=delegate{drive.Text="电机状态  未知";};
   format.SelectedIndexChanged+=delegate{
    address.Clear();count.Value=1;func.SelectedIndex=0;LoadPoints();
    drive.Text="电机状态  未知";result.Text="已切换协议，请核对设备和主题。";Lock(pending);
   };
   func.SelectedIndexChanged+=delegate{ResetPoint();};
   address.TextChanged+=delegate{ResetPoint();};
   count.ValueChanged+=delegate{ResetPoint();};
   preset.SelectedIndexChanged+=delegate{
    int index=preset.SelectedIndex;
    if(index>0){choosing=true;SelectPoint();choosing=false;}
   };
   result=Caption(monitor?"请确认模块使用二进制透传。只有上行主题时，请返回主界面选择「MQTT 诊断」。":"查询结果将在这里显示。连接成功不代表电机正在运行。",24,monitor?353:419,952,16,green);
   Caption("通信记录",24,monitor?401:465,130,17,white);
   Caption("最新消息在上方，时间为本机接收时间",166,monitor?401:465,530,13,muted);
   var export=Btn("导出日志",817,monitor?397:461,160,ExportLog);export.BackColor=line;export.ForeColor=white;
   entries=Put(new ListBox{BackColor=panel,ForeColor=white,Font=new Font("Microsoft YaHei UI",14,GraphicsUnit.Pixel),HorizontalScrollbar=true,BorderStyle=BorderStyle.None,IntegralHeight=false},24,monitor?444:507,953,monitor?212:149);
   if(!monitor){
    var rule=Put(new Panel{BackColor=line},24,269,952,1);rule.SendToBack();
   }
   Lock(false);
   var watch=new Timer{Interval=1000};
   watch.Tick+=delegate{if(!pending&&link!=null&&!link.Connected){Disconnect();result.Text="MQTT 连接已断开";}};
   watch.Start();FormClosed+=delegate{watch.Dispose();};
   FormClosing+=delegate(object sender,FormClosingEventArgs e){if(pending)e.Cancel=true;else Disconnect();};
  }
  void Record(string kind,string data){
   if(IsDisposed||Disposing)return;
   if(InvokeRequired){BeginInvoke(new Action(()=>Record(kind,data)));return;}
   if(kind=="上行"&&link==null)return;
   if(kind=="上行"){
    received++;traffic.Text="上行  "+received+" 条    "+DateTime.Now.ToString("HH:mm:ss");traffic.ForeColor=cyan;
   }
   var t=DateTime.Now.ToString("HH:mm:ss.fff")+"   "+kind+"    "+data;
   entries.Items.Insert(0,t);records.Add(t);if(entries.Items.Count>300)entries.Items.RemoveAt(300);
   if(records.Count>50000)records.RemoveRange(0,1000);
  }
  void ExportLog(){
   using(var d=new SaveFileDialog{Filter="文本日志|*.txt",FileName="MQTT_"+DateTime.Now.ToString("yyyyMMdd_HHmmss")+".txt"}){
    if(d.ShowDialog()==DialogResult.OK)try{File.WriteAllLines(d.FileName,records,new UTF8Encoding(true));}catch(Exception e){Record("错误",e.Message);}
   }
  }
  void Lock(bool busy){
   pending=busy;
   foreach(var x in settings){
    var field=x as TextBox;
    if(field!=null){field.ReadOnly=link!=null||busy;field.BackColor=panel;field.ForeColor=white;}
    else if(x==tls){tls.AutoCheck=link==null&&!busy;}
    else x.Enabled=link==null&&!busy;
   }
   join.Enabled=!busy;join.Text=link==null?"连接并订阅":"断开连接";
   read.Enabled=!transfer&&!busy&&link!=null&&cfg.Down!="";
   if(readRadio!=null)readRadio.Enabled=!transfer&&!busy&&link!=null&&link.AtAllowed;
   preset.Enabled=!transfer&&!busy;
   station.Enabled=!busy;
   format.Enabled=!transfer&&!busy&&link==null;
   count.Enabled=address.Enabled=!transfer&&!busy;
   func.Enabled=!transfer&&!busy&&format.SelectedIndex==PfcProfile;
   if(transfer)join.Text="连接并监控";
  }
  void Disconnect(){
   if(link!=null){link.Dispose();link=null;Record("连接","连接已关闭");}
   state.Text="服务未连接";state.ForeColor=muted;drive.Text="电机状态  未知";traffic.ForeColor=muted;result.Text="未连接，历史读数见日志";Lock(false);
  }
  async void Join(){
   if(pending)return;
   if(link!=null){Disconnect();return;}
   cfg.Host=host.Text.Trim();cfg.Client=client.Text.Trim();cfg.User=user.Text;cfg.Password=password.Text;
   cfg.Up=up.Text.Trim();cfg.Down=down.Text.Trim();cfg.Tls=tls.Checked;
   if(cfg.Host==""||cfg.Client==""||!int.TryParse(num.Text,out cfg.Port)||cfg.Port<1||cfg.Port>65535||
     cfg.Up==""||(transfer&&cfg.Down=="")||cfg.Up==cfg.Down||new[]{cfg.Up,cfg.Down}.Any(t=>t.Contains("#")||t.Contains("+"))){
    result.Text="请核对服务器、端口和上行主题。监控还需填写不同的下行主题。";Record("参数",result.Text);return;
   }
   MqttHistory.Save(cfg);
   received=0;traffic.Text="上行  0 条";drive.Text="电机状态  未知";state.Text="连接中…";Lock(true);
   try{
    remoteRadio=new Radio();
    link=new Link(cfg,null);link.Trace=Record;
    link.RadioMessage=b=>{
     if(Radio.Tagged(b)){
      Record("上行",Encoding.ASCII.GetString(b).Trim());
      if(remoteRadio.Read(b))Record("模块","4G "+remoteRadio.SignalText+"  /  基站 "+remoteRadio.CellText+"  /  经纬度 "+remoteRadio.FixText);
      return true;
     }
     return Radio.IsAtFrame(b);
    };
    await Task.Run(()=>link.Open());
    state.Text="服务已订阅";state.ForeColor=green;Record("订阅",cfg.Up);if(cfg.Down!="")Record("下行主题",cfg.Down);
    result.Text=cfg.Down==""?"仅监听上行。请在通信记录中查看收到的原始报文。":"已订阅，等待查询。可直接读取寄存器或 4G/GPS 信息。";
    if(transfer){
     Endpoint=cfg.Host+" / "+cfg.Down;Selected=link;SelectedConfig=cfg;link.Trace=delegate{};link.RadioMessage=Radio.IsAtFrame;link=null;
    }
   }catch(Exception e){Record("连接失败",e.GetBaseException().Message);Disconnect();}
   finally{Lock(false);if(Selected!=null)Close();}
  }
  void ReadRadio(){
   if(pending||link==null||!link.Connected||!link.AtAllowed)return;
   Desk.ShowModuleDialog(this,link,cfg.Host+":"+cfg.Port,cfg.Down,remoteRadio,()=>{
    result.Text="4G 信号 "+remoteRadio.SignalText+"   /   基站 "+remoteRadio.CellText+"   /   经纬度 "+remoteRadio.FixText;
    Record("模块",result.Text);
   });
  }
  async void ReadOne(){
   int a,s;
   if(pending||link==null||cfg.Down=="")return;
   if(!int.TryParse(station.Text,out s)||s<1||s>247||!int.TryParse(address.Text.Trim(),NumberStyles.HexNumber,CultureInfo.InvariantCulture,out a)||a<0||a>65535){
    result.Text="请输入有效站号和十六进制地址（0000 至 FFFF）";return;
   }
   Lock(true);
   try{
    int n=(int)count.Value;
    if(a+n>65536)throw new IOException("超出地址范围");
    bool wide=format.SelectedIndex==IsfWide;
    bool g3=format.SelectedIndex==G3Profile;
    if(g3&&n>1&&a<=0x2821&&a+n>0x2820)throw new IOException("G3 状态和报警须各自单独读取");
    var q=Bus.Frame(s,func.SelectedIndex+3,a,n);
    Record("下行",BitConverter.ToString(q));result.Text="等待设备响应…";
    int[] words=await Task.Run(()=>Bus.Words(q,link.Request(q),wide));int v=words[0];
    result.Text="站号 "+s+"   /   地址 "+a.ToString("X4")+"   /   原值 "+v+"   /   十六进制 "+v.ToString("X4");
    if(n>1)result.Text="地址 "+a.ToString("X4")+"   /   "+string.Join(" ",words.Select(x=>x.ToString("X4")));
    if(g3&&n==1){
     var display=G3.Display(a,v);if(display!=null)result.Text+="   /   "+display;
    }
    if(IsC(format.SelectedIndex)&&n==1&&func.SelectedIndex==0&&a!=0x3000){
     var field=A9Setting.Find(a);
     string display=field==null?Readout.Display(a,v,false,false):field.Name+"  "+field.Format(v);
     if(display!=null)result.Text+="   /   "+display;
    }
    if(!g3&&a==0x3000&&n==1&&func.SelectedIndex==0){
     string motor=Readout.State(v);
     drive.Text="上次回读  "+motor+"  "+DateTime.Now.ToString("HH:mm:ss");
     result.Text="运行状态   "+motor+"     原值 "+v;
    }
    Record("解析",result.Text);
   }catch(Exception e){
    Record("读取失败",e.GetBaseException().Message);Disconnect();result.Text=e.GetBaseException().Message+"，请重新连接";
   }finally{Lock(false);}
  }
 }
}
