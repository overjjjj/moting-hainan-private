using System;
using System.Windows.Forms;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Ports;
using System.Text;
using System.Linq;
using System.Collections.Generic;
using System.Threading.Tasks;
partial class Desk:Form {
 static Color C(string s){return ColorTranslator.FromHtml("#"+s);}
 static Color bg=C("09121F"),panel=C("122236"),line=C("26435D"),cyan=C("54CEFF"),green=C("50E1B6"),muted=C("B3C8DB"),white=C("F1F7FC"),amber=C("FFCE7B"),red=C("FFA1A6");
 Label session,feedback;
 int logMode;
 Button[] viewButtons=new Button[4];
 readonly List<KeyValuePair<string,string>> recent=new List<KeyValuePair<string,string>>();
 Panel root=new Panel(),graph;
 Label status,last,stats,note,head,units,trendLeft;
 Panel controls;
 readonly Button[] factories=new Button[3];
 int lastC=IsfStandard;
 Label[] metric=new Label[7],metricNames=new Label[7];
 ComboBox mode,com,baud,par,stop,id,period;
 Button connect,start,halt,reset,set,refresh;
 NumericUpDown target;
 CheckBox enable;
 ListBox log;
 List<string> rows=new List<string>();
 List<int[]> history=new List<int[]>();
 Bus bus; SerialPort port;
 bool busy,commandBusy,valid;
 int queuedOp=-1;
 int[] values;
 int missed;
 Timer tick=new Timer();
 Font Face(int size,bool bold){return new Font("Microsoft YaHei UI",size,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel);}
 T Place<T>(Control parent,T c,int x,int y,int w,int h) where T:Control {
  c.Bounds=new Rectangle(x,y,w,h);parent.Controls.Add(c);return c;
 }
 Panel Box(int x,int y,int w,int h){return Place(root,new Panel{BackColor=panel},x,y,w,h);}
 Label L(Control p,string t,int x,int y,int w,int h,int sz,Color color,bool bold=false){
  return Place(p,new Label{Text=t,Font=Face(sz,bold),ForeColor=color,TextAlign=ContentAlignment.MiddleLeft},x,y,w,h);
 }
 Button B(Control p,string t,int x,int y,int w,Color color,Action fn){
  var b=Place(p,new Button{Text=t,FlatStyle=FlatStyle.Flat,BackColor=color,ForeColor=color==cyan||color==green||color==amber?bg:white,Cursor=Cursors.Hand,TabStop=false,Font=Face(14,true)},x,y,w,35);
  b.Paint+=delegate(object sender,PaintEventArgs e){
   if(b.Enabled)return;
   bool selected=factories.Contains(b)&&b.BackColor==cyan;
   e.Graphics.Clear(selected?cyan:C("21354A"));
   TextRenderer.DrawText(e.Graphics,b.Text,b.Font,b.ClientRectangle,selected?bg:muted,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
  };
  b.FlatAppearance.BorderSize=0;b.Click+=delegate{fn();};return b;
 }
 Dictionary<ComboBox,Label> locked=new Dictionary<ComboBox,Label>();
 Dictionary<ComboBox,Label> captions=new Dictionary<ComboBox,Label>();
 ComboBox Pick(Control p,string caption,int x,int w,string items,int index){
  var title=L(p,caption,x,9,w,23,13,muted);
  var b=Place(p,new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,FlatStyle=FlatStyle.Flat,BackColor=bg,ForeColor=white,Font=Face(15,false)},x,37,w,30);
  b.Items.AddRange(items.Split('|'));b.SelectedIndex=index;
  var label=L(p,"",x,37,w,29,15,white);label.BackColor=bg;label.Visible=false;
  captions.Add(b,title);locked.Add(b,label);return b;
 }
 void Ports(){
  com.Items.Clear();com.Items.Add("选择端口");com.Items.AddRange(SerialPort.GetPortNames());com.SelectedIndex=0;
 }
 public const int IsfWide=0,IsfStandard=1,PfcProfile=2,G3Profile=3;
 static readonly string[] profiles={"C厂 ISF100B 非标准 Fd-05=0","C厂 ISF100B 标准 Fd-05=1","A 厂 PFC25M","B 厂 北京伺服 G3"};
 ComboBox model;
 Label modelText;
 static bool IsC(int p){return p==IsfWide||p==IsfStandard;}
 bool isf {get{return IsC(model.SelectedIndex);}}
 bool g3 {get{return model.SelectedIndex==G3Profile;}}
 bool online {get{return mode.SelectedIndex==1;}}
 string endpoint="";
 public Desk(int initial){
  BackColor=bg;StartPosition=FormStartPosition.CenterScreen;
  AutoScaleMode=AutoScaleMode.None;AutoScroll=true;ClientSize=new Size(1160,680);
  MinimumSize=new Size(780,540);root.Size=ClientSize;Controls.Add(root);
  Resize+=delegate{if(!AutoScrollPosition.IsEmpty)return;root.Location=new Point(Math.Max(0,(ClientSize.Width-root.Width)/2),0);};
  var top=Box(0,0,1160,60);
  L(top,"变频器调试",16,2,116,54,21,white,true);
  L(top,IsfVersion,132,4,36,51,14,cyan,true);
  factories[0]=B(top,"A 厂",170,12,52,line,()=>model.SelectedIndex=PfcProfile);
  factories[1]=B(top,"B 厂",226,12,52,line,()=>model.SelectedIndex=G3Profile);
  factories[2]=B(top,"C 厂",282,12,52,line,()=>model.SelectedIndex=lastC);
  model=Place(top,new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,Font=Face(14,false),FlatStyle=FlatStyle.Flat},344,17,215,32);
  model.Items.AddRange(profiles);model.SelectedIndex=initial;
  modelText=L(top,"",346,5,215,49,15,muted,true);modelText.Visible=false;
  remote=B(top,"MQTT 诊断",1040,12,104,cyan,OpenRemote);
  reportButton=B(top,"C厂远程监测",926,12,108,green,()=>ShowReports());
  paramButton=B(top,"参数读写",840,12,80,amber,()=>Parameters());
  motorButton=B(top,"电机配置",754,12,80,cyan,OpenMotor);
  multiButton=B(top,"多机监控",664,12,84,green,OpenMulti);
  head=L(top,"",554,4,104,50,12,green,true);head.TextAlign=ContentAlignment.MiddleRight;
  var cfg=Box(18,72,1124,76);
  mode=Pick(cfg,"连接方式",16,128,"RS-485 串口|MQTT 远程",0);
  com=Pick(cfg,"通信端口",158,119,"未使用",0);
  refresh=B(cfg,"刷新",281,34,55,line,Ports);
  id=Pick(cfg,"站号",350,70,string.Join("|",Enumerable.Range(1,247)),0);
  baud=Pick(cfg,"波特率",435,110,"1200|2400|4800|9600|19200|38400|57600|115200",3);
  par=Pick(cfg,"校验 · 8 位",560,95,"无|奇|偶",0);
  stop=Pick(cfg,"停止位",670,80,"1|2",1);
  period=Pick(cfg,"采集间隔",765,110,"1 秒|2 秒|5 秒",0);
  connect=B(cfg,"",895,31,210,cyan,Toggle);
  mqttInfo=L(cfg,"",158,4,182,67,14,muted);
  mqttAccess=L(cfg,"",435,4,316,67,14,muted);
  mqttAccess.AutoEllipsis=true;
  for(int i=0;i<metric.Length;i++){
   var card=Box(18,160,150,85);
   metricNames[i]=L(card,"",14,7,150,26,14,muted);
   metric[i]=L(card,"—",13,29,165,48,i==5?17:23,i==1?cyan:i==2?green:white,true);
  }
  var plot=Box(18,257,724,232);
  L(plot,"实时趋势",16,8,142,33,18,white,true);
  units=L(plot,"",160,8,334,33,13,muted);
  trendLeft=L(plot,"━ 频率  (左)",505,8,102,33,13,cyan,true);
  L(plot,"━ 电流  (右)",613,8,105,33,13,green,true);
  graph=Place(plot,new Panel(),8,48,708,183);graph.Paint+=Chart;
  var ops=controls=Box(756,257,386,232);
  SetupG3();
  L(ops,"设备控制",16,8,115,34,18,white,true);
  enable=Place(ops,new CheckBox{Text="本次允许实机写入",ForeColor=amber,Font=Face(14,false)},175,10,199,32);
  authorization=L(ops,"允许实机写入",202,10,169,32,14,muted);
  authorization.Click+=delegate{if(isf&&enable.Enabled)enable.Checked=!enable.Checked;};
  enable.CheckedChanged+=delegate{Buttons();};
  start=B(ops,"正转启动",16,52,112,green,()=>Command(1));
  halt=B(ops,"减速停机",136,52,112,C("B83D54"),()=>Command(6));
  reset=B(ops,"故障复位",256,52,112,amber,()=>Command(7));
  L(ops,"给定 (%)",16,98,90,35,15,muted);
  target=Place(ops,new NumericUpDown{Minimum=0,Maximum=100,DecimalPlaces=2,Value=50,Font=Face(17,false),BackColor=bg,ForeColor=white},111,101,123,32);
  set=B(ops,"设置给定",249,98,119,line,()=>Command(0));
  note=L(ops,"",16,137,366,44,13,amber);
  L(ops,"断开连接不会停止电机",16,184,354,32,14,amber,true);
  session=L(root,"",20,492,350,36,14,green,true);
  feedback=L(root,"",376,492,384,36,14,cyan,true);
  last=L(root,"",767,492,373,36,14,muted);last.TextAlign=ContentAlignment.MiddleRight;
  var logs=Box(18,532,1124,109);
  L(logs,"通信日志",16,3,110,35,17,white,true);
  stats=L(logs,"",130,3,524,35,13,muted);
  string[] tabs={"全部","采集","异常","报文"};
  for(int i=0;i<tabs.Length;i++){
   int index=i;
   viewButtons[i]=B(logs,tabs[i],663+i*70,4,65,line,()=>ShowLog(index));
   viewButtons[i].Height=31;
  }
  B(logs,"导出全部 CSV",957,4,151,line,Export).Height=31;
  log=Place(logs,new ListBox{BackColor=bg,ForeColor=muted,BorderStyle=BorderStyle.None,Font=Face(13,false),IntegralHeight=false,HorizontalScrollbar=true},16,42,1090,60);
  ShowLog(0);
  status=L(root,"",20,644,1120,32,14,amber);
  model.SelectedIndexChanged+=delegate{
   recent.Clear();RefreshLog(); // CSV rows retain the full session across profiles.
   ArrangeDesk();Clear();
  };
  id.SelectedIndexChanged+=delegate{if(bus==null)Buttons();};
  mode.SelectedIndexChanged+=delegate{if(!online)Ports();else{com.Items.Clear();com.Items.Add("未使用");com.SelectedIndex=0;if(period.SelectedIndex==0)period.SelectedIndex=1;}Clear();};
  tick.Tick+=delegate{Cycle(-1);};
  Shown+=delegate{Ports();ArrangeDesk();Clear();};
 }
 Button motorButton;
 Connection localCfg;
 async void OpenMotor(){
  if(!isf||commandBusy||queuedOp>=0)return;
  int stationId=int.Parse(id.Text);
  if(bus!=null){
   if(!online||local==null||localCfg==null)return;
   tick.Stop();
   while(busy)await Task.Delay(50);
   if(bus==null||local==null||localCfg==null){Buttons();return;}
   var savedCfg=localCfg;
   var oldLocal=local;local=null;
   try{oldLocal.Dispose();}catch{}
   var motorCfg=new Connection{Host=savedCfg.Host,Port=savedCfg.Port,Up=savedCfg.Up,Down=savedCfg.Down,Tls=savedCfg.Tls,User=savedCfg.User,Password=savedCfg.Password,PeerCertificate=savedCfg.PeerCertificate,Timeout=6500};
   using(var window=new MotorPage(motorCfg,stationId,null,null,null,true))window.ShowDialog(this);
   if(bus!=null&&online){
    try{
     var reCfg=new Connection{Host=savedCfg.Host,Port=savedCfg.Port,Up=savedCfg.Up,Down=savedCfg.Down,Tls=savedCfg.Tls,User=savedCfg.User,Password=savedCfg.Password,PeerCertificate=savedCfg.PeerCertificate,Timeout=6500};
     var reLink=new Link(reCfg,null);
     reLink.RadioMessage=b=>Radio.IsAtFrame(b)||IsfControl.VoltageReport(b,stationId);
     await Task.Run(()=>reLink.Open());
     local=reLink;localCfg=reCfg;
     bus.Exchange=local.MonitorRequest;
     tick.Start();
    }catch(Exception ex){
     bus=null;local=null;localCfg=null;Clear();
     status.Text="恢复主界面 MQTT 连接失败："+ex.GetBaseException().Message;
    }
   }
   Buttons();
   return;
  }
  if(busy)return;
  if(online){MotorGateway.Open(this,stationId);return;}
  using(var window=new MotorPage(null,stationId,com.Text,baud.Text,"8"+"NOE"[par.SelectedIndex]+stop.Text))
   window.ShowDialog(this);
 }
 void Clear(){
  receipt="";controlResult="";valid=false;missed=0;values=null;history.Clear();graph.Invalidate();
  ClearMetrics();
  enable.Checked=false;last.Text="暂无有效读数";stats.Text="等待采集";
  status.Text=g3?"G3 仅查询。请核对 PA00 站号、PA05 通信协议、PC05 波特率及 PC02 串口格式。":
   online?"核对设备主题后连接。参数读写和 MQTT 诊断可独立打开。":"请核对站号和串口设置。实时采集与参数读写独占通道，切换前请断开。";
  target.Value=0;Buttons();
 }
 void ClearMetrics(){
  foreach(var m in metric)m.Text="—";
  metric[0].ForeColor=metric[5].ForeColor=white;
  ClearG3();
 }
 void Buttons(){
  bool on=bus!=null,ready=on&&valid&&!busy;
  foreach(var b in factories)b.Enabled=!on&&!busy;
  model.Enabled=!on&&!busy;model.Visible=!on&&isf;modelText.Visible=on||!isf;
  modelText.Text=isf?model.Text:g3?"北京伺服  ·  BBF-G3SV":"PFC25M  ·  标准帧";
  mode.Enabled=!on;id.Enabled=period.Enabled=!on;
  com.Enabled=baud.Enabled=par.Enabled=stop.Enabled=refresh.Enabled=!on&&!online;
  foreach(var item in locked){
   bool serialField=online&&(item.Key==com||item.Key==baud||item.Key==par||item.Key==stop);
   captions[item.Key].Visible=!serialField;
   item.Value.Text=serialField?"   —":"  "+item.Key.Text;
   item.Key.Visible=item.Key.Enabled;
   item.Value.Visible=!item.Key.Enabled&&!serialField;
  }
  connect.Enabled=on||!busy;
  bool mqttShared=on&&online&&local!=null&&local.Connected&&!commandBusy&&queuedOp<0;
  paramButton.Enabled=(!busy&&!on)||mqttShared;
  reportButton.Enabled=remote.Enabled=!busy&&!on;
  reportButton.Visible=motorButton.Visible=multiButton.Visible=isf;
  enable.Visible=false;
  motorButton.Enabled=isf&&((!busy&&!on)||(mqttShared&&localCfg!=null));
  multiButton.Enabled=isf&&((!busy&&!on)||mqttShared);
  session.Text=(online?"MQTT 服务  ":"串口链路  ")+(!on?"未连接":busy&&!valid?"连接中":online?(local!=null&&local.Connected?"已连接":"未连接"):"已打开");
  session.ForeColor=on?cyan:muted;
  feedback.Text="设备回读  "+(!on?"未连接":valid?"已收到有效响应":missed>0?"读取失败，状态待核实":"等待响应");
  feedback.ForeColor=valid?green:amber;
  refresh.Visible=!online;
  units.Text=g3?"最近 60 次采集     母线电压 (V) / 电流 (A)":"最近 60 次采集     寄存器原值";
  mqttInfo.Visible=mqttAccess.Visible=online;
  if(online&&!isf){
   mqttInfo.Text=on?"当前远程通道":"远程连接\n等待配置";
   mqttAccess.Text=on?endpoint:g3?"请核对 B 厂设备的上下行主题。":"请核对 A 厂设备的上下行主题。";
  }
  if(g3){G3Buttons(on);return;}
  if(isf){IsfButtons(on);return;}
  target.Enabled=true;
  connect.Text=on?"断开连接":online?"配置远程连接":"连接并采集";
  enable.Enabled=on&&valid&&(!online||local!=null&&local.ControlWrites);
  head.Text=(online?"MQTT":"RS-485")+"  ·  "+(!on?"未连接":!valid?(missed>=2?"通信中断":"待核实"):"已允许控制");
  head.ForeColor=!valid?amber:green;
  note.Text=on?"核对面板后可直接控制，给定按基准百分比计算。\n切换参数读写前请先断开采集。":"连接并收到有效读数后可直接控制。\n单项读写请直接打开顶部「参数读写」。";
  if(online&&on&&local!=null&&!local.ControlWrites)note.Text="当前连接仅监测，请核对独立上下行主题。";
  bool can=on&&valid&&!commandBusy&&queuedOp<0&&(!online||local!=null&&local.ControlWrites);
  start.Enabled=can&&values[0]==3&&values[1]==0;
  set.Enabled=can&&values[1]==0&&(values[0]==3||values[0]==1);
  halt.Enabled=can;
  reset.Enabled=can;
 }
 void Toggle(){
  if(bus!=null){
   tick.Stop();queuedOp=-1;commandBusy=false;
   var oldLocal=local;local=null;localCfg=null;
   var oldPort=port;port=null;
   bus=null;
   if(oldLocal!=null)try{oldLocal.Dispose();}catch{}
   if(oldPort!=null)try{oldPort.Dispose();}catch{}
   Clear();Add("连接","已断开，未下发停机");return;
  }
  if(busy)return;
  if(!online&&com.SelectedIndex<1){status.Text="请指定连接变频器的串口";return;}
  Clear();
  try{
   if(online){
    using(var w=new RemoteDesk(id.Text,model.SelectedIndex,true)){
     w.ShowDialog(this);if(w.Selected==null)return;
     local=w.Selected;localCfg=w.SelectedConfig;endpoint=w.Endpoint;
    }
   }else{
    port=new SerialPort(com.Text,int.Parse(baud.Text),(Parity)par.SelectedIndex,8,(StopBits)int.Parse(stop.Text));
    port.ReadTimeout=550;port.WriteTimeout=550;port.Open();
   }
   bus=new Bus(int.Parse(id.Text),port,g3){Isf=isf,Wide=model.SelectedIndex==IsfWide};
   if(online){
    if(isf){
     int station=int.Parse(id.Text);
     local.RadioMessage=b=>Radio.IsAtFrame(b)||IsfControl.VoltageReport(b,station);
    }
    if(g3)bus.Exchange=local.Request;else bus.Exchange=local.MonitorRequest;
   }
   bus.Log=(a,b)=>BeginInvoke(new Action(()=>Add(a,b)));
   Add("连接",online?endpoint:com.Text+" "+baud.Text+" 8"+"NOE"[par.SelectedIndex]+stop.Text);
   tick.Interval=new int[]{1000,2000,5000}[period.SelectedIndex];
   Buttons();tick.Start();Cycle(-1);
  }catch(Exception ex){busy=false;if(local!=null){local.Dispose();local=null;}if(port!=null)port.Dispose();port=null;bus=null;status.Text=ex.Message;Buttons();}
 }
 void Add(string category,string data){
  string t=DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff"),source=model.Text+" / "+(online?"远程MQTT":com.Text)+" / "+id.Text;
  string safe=data.Replace("\"","\"\"");
  if("=+-@".Contains(safe.TrimStart().FirstOrDefault()))safe="'"+safe;
  rows.Add(t+","+source+","+category+",\""+safe+"\"");
  if(rows.Count>50000)rows.RemoveRange(0,1000);
  recent.Insert(0,new KeyValuePair<string,string>(category,t.Substring(11)+"     "+category.PadRight(5)+"   "+source+"     "+data));
  if(recent.Count>250)recent.RemoveAt(250);
  if(logMode!=0){RefreshLog();return;}
  log.Items.Insert(0,recent[0].Value);if(log.Items.Count>250)log.Items.RemoveAt(250);log.TopIndex=0;
 }
 bool MatchLog(string kind){
  switch(logMode){
   case 1:return kind=="采集"||kind=="回读";
   case 2:return kind=="失败"||kind=="异常";
   case 3:return kind=="TX"||kind=="RX";
   default:return true;
  }
 }
 void ShowLog(int modeIndex){
  logMode=modeIndex;
  for(int i=0;i<4;i++){
   viewButtons[i].BackColor=i==logMode?cyan:line;
   viewButtons[i].ForeColor=i==logMode?bg:white;
  }
  RefreshLog();
 }
 void RefreshLog(){
  log.BeginUpdate();log.Items.Clear();foreach(var row in recent)if(MatchLog(row.Key))log.Items.Add(row.Value);log.EndUpdate();
 }
 void Export(){
  using(var dlg=new SaveFileDialog{Filter="CSV 文件|*.csv",FileName="A485_"+DateTime.Now.ToString("yyyyMMdd_HHmmss")+".csv"}){
   if(dlg.ShowDialog()!=DialogResult.OK)return;
   try{Save(dlg.FileName);status.Text="已导出 "+rows.Count+" 条记录";Add("导出",status.Text);}catch(Exception e){status.Text=e.Message;Add("失败",e.Message);}
  }
 }
 void Save(string path){File.WriteAllLines(path,new[]{"本地时间,来源与站号,类型,内容"}.Concat(rows),new UTF8Encoding(true));}
 string ActionName(int op){return op==0?"设置 "+target.Value+"%":op==1?"正转启动":op==7?"故障复位":"减速停机";}
 void Command(int op){
  if(g3||commandBusy||queuedOp>=0||!valid)return;
  if(isf&&(!IsfControl.Permitted(op,values)||online&&(local==null||!local.Connected||!local.ControlWrites))){
   status.Text="控制条件变化，已取消。请核对连接和设备状态。";return;
  }
  if(op==0&&target.Value<=0){status.Text="请输入大于 0 且不超过 100 的百分比。";Add("失败",status.Text);return;}
  tick.Stop();
  string msg=model.Text+"  "+(online?endpoint:com.Text)+"  站号 "+id.Text+"   "+ActionName(op)+"\n请确认实机、控制来源、当前给定、允许范围和现场工况。\n操作将写入设备，是否执行？";
  if(isf)msg+="\n当前回读    "+metric[0].Text+"    "+metric[5].Text;
  if(isf&&op==0)msg="给定为相对百分比，请核对频率或转矩模式及对应基准。\n"+msg;
  var result=MessageBox.Show(this,msg,"实机操作确认",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2);
  if(result!=DialogResult.Yes){if(bus!=null&&!busy)tick.Start();return;}
  if(bus==null||!valid||(isf&&!IsfControl.Permitted(op,values))){if(bus!=null&&!busy)tick.Start();return;}
  if(busy){
   queuedOp=op;Buttons();
   feedback.Text="等待当前采集完成后立即执行  "+ActionName(op)+"…";
   return;
  }
  Cycle(op);
 }
 string receipt="";
 async void Cycle(int op){
  if(bus==null||busy||g3&&op>=0)return;
  var activeBus=bus;
  busy=true;commandBusy=op>=0;
  if(isf||g3){tick.Stop();Buttons();feedback.Text=g3?"正在读取 G3 寄存器…":op<0?"正在采集七项读数…":"正在执行  "+ActionName(op)+"，请等待回读";}
  else if(op>=0)Buttons();
  var stage=IsfControl.Stage.Check;
  int v=(int)(target.Value*100);
  if(op>=0)target.Enabled=false;
  if(op>=0)Add("操作",ActionName(op));
  try{
   int[] x=await Task.Run(delegate{
    if(activeBus.G3)return activeBus.ReadG3Panel();
    if(op>=0){
     if(op==1||op==0){
      int state=activeBus.Read(0x3000);
      if(activeBus.Read(0x8000)!=0||state!=values[0])throw new IOException("状态变化，取消写入");
     }
     stage=IsfControl.Stage.Sending;
     if(op==7)activeBus.FaultReset();else activeBus.Write(op==0?4096:8192,op==0?v:op);
     stage=IsfControl.Stage.Acknowledged;
    }
    if(activeBus.Isf)return activeBus.ReadIsfPanel();
    return new[]{activeBus.Read(0x3000),activeBus.Read(0x8000),activeBus.Read(0x1001),activeBus.Read(0x1004),activeBus.Read(0x1003),activeBus.Read(0x100c)};
   });
   if(bus!=activeBus)return;
   bool revoke=isf&&values!=null&&(x[1]!=values[1]||x[0]<1||x[0]>3||values[0]<1||values[0]>3);
   valid=true;missed=0;values=x;
   last.Text="有效采集    "+DateTime.Now.ToString("HH:mm:ss");
   if(g3){DisplayG3(x);return;}
   metric[0].Text=Readout.State(x[0]);
   metric[0].ForeColor=x[0]==1?green:white;
   if(isf){
    metric[1].Text=Readout.Display(0x1001,x[2],false);
    metric[2].Text=Readout.Display(0x1004,x[3],false);
    metric[3].Text=Readout.Display(0x1003,x[4],false);
    metric[4].Text=Readout.Display(0x1007,x[5],false);
    metric[6].Text=Readout.Display(0x1002,x[6],false);
    if(revoke)enable.Checked=false;
   }else{
    for(int i=2;i<6;i++)metric[i-1].Text=x[i].ToString();
   }
   if(x[1]!=0&&(history.Count==0||history.Last()==null||history.Last()[1]!=x[1]))Add("异常",Readout.Fault(x[1],isf));
   metric[5].Text=Readout.Fault(x[1],isf);metric[5].ForeColor=x[1]==0?green:red;
   history.Add(x);
   Add("采集","状态 / 故障 / 频率 / 电流 / 电压 / "+(isf?"转速 / 母线电压":"温度")+"（原值） "+string.Join("  ",x));
   if(isf){
    IsfSuccess(op,x);
    return;
   }
   if(op>=0){
    receipt=ActionName(op)+" 已应答，回读 "+metric[0].Text+"  频率 "+metric[1].Text+"  "+metric[5].Text;
    Add("回读",receipt);
   }
   status.Text=receipt;
   if(receipt=="")status.Text="在线读取    ·    请与变频器面板核对，确认倍率后再换算";
  }catch(Exception e){
   if(bus!=activeBus)return;
   valid=false;missed++;enable.Checked=false;history.Add(null);
   ClearMetrics();
   Add("异常",e.Message);
   if(isf){
    IsfFailure(op,stage,e.GetBaseException().Message);
    return;
   }
   if(op>=0)receipt="操作结果待核实，未自动重发，请核对现场";else if(!receipt.StartsWith("操作结果"))receipt="";
   status.Text=(op>=0?receipt+"   ":"")+"读取异常 "+missed+" 次    "+e.Message+"    最后有效时间见右侧";
  }finally{
   if(history.Count>60)history.RemoveAt(0);
   if(bus!=null)stats.Text="成功帧  "+bus.ok+"      失败  "+bus.fail+"      超时  "+bus.timeouts+"      最近一帧  "+bus.ms+" ms";
   graph.Invalidate();
   int nextOp=queuedOp;queuedOp=-1;
   busy=false;commandBusy=false;Buttons();
   if(nextOp>=0&&bus!=null&&valid&&(!isf||IsfControl.Permitted(nextOp,values)))Cycle(nextOp);
   else if((isf||g3)&&bus!=null)tick.Start();
  }
 }
 void Chart(object o,PaintEventArgs e){
  Graphics g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;
  using(var pen=new Pen(line))using(var f=Face(12,false))using(var brush=new SolidBrush(muted)){
   for(int k=0;k<=4;k++)g.DrawLine(pen,56,14+k*34,650,14+k*34);
   if(!history.Any(x=>x!=null)){
    using(var back=new SolidBrush(panel))g.FillRectangle(back,206,68,296,46);
    using(var empty=Face(15,false))using(var fmt=new StringFormat{Alignment=StringAlignment.Center,LineAlignment=StringAlignment.Center})
     g.DrawString(bus!=null?"等待完整读数":g3?"连接后显示母线电压和电流有效值":"连接后显示运行频率和输出电流",empty,brush,graph.ClientRectangle,fmt);
    return;
   }
   for(int j=2;j<=3;j++){
    double max=Math.Max(1,history.Where(x=>x!=null).Select(x=>x[j]).DefaultIfEmpty(0).Max());
    brush.Color=j==2?cyan:green;
    for(int k=0;k<=4;k++)g.DrawString((max*(4-k)/4/(g3?10:1)).ToString("0.#"),f,brush,j==2?6:657,5+k*34);
    PointF? prev=null;
    using(var p=new Pen(brush.Color,2.4f)){
     for(int i=0;i<history.Count;i++){
      var x=history[i];if(x==null){prev=null;continue;}
      var pt=new PointF(56+594*i/Math.Max(1,history.Count-1),150-(float)(136*x[j]/max));
      if(prev.HasValue)g.DrawLine(p,prev.Value,pt);
      g.FillEllipse(brush,pt.X-2,pt.Y-2,4,4);prev=pt;
     }
    }
   }
   brush.Color=muted;g.DrawString("较早",f,brush,54,160);g.DrawString("当前",f,brush,623,160);
  }
 }
 protected override void OnFormClosing(FormClosingEventArgs e){
  if(busy){e.Cancel=true;return;}
  tick.Stop();if(local!=null){local.Dispose();local=null;}if(port!=null)port.Dispose();base.OnFormClosing(e);
 }
}
