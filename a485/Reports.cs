using System;
using System.IO;
using System.Linq;
using System.Drawing;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Windows.Forms;
partial class Desk {
 Button reportButton;
 void ShowReports(){
  bool resume=tick.Enabled;tick.Stop();
  using(var w=new Reports(this))w.ShowDialog(this);
  if(resume)tick.Start();
 }
 class Reports:Form {
  string topic;
  TextBox topicField,down;
  ComboBox server,plan;
  Button query;
  Label[] data=new Label[8];
  bool active,expanded,continuous,polling,mixed;
  int voltages;
  LiveSnapshot snapshot;
  Radio radio=new Radio();
  Label radioLine;
  bool shareRadio;
  bool Online(){return link!=null&&link.Connected;}
  void RadioView(){
   radioLine.Text="4G 信号  "+radio.SignalText+"     基站  "+radio.CellText+"     经纬度  "+radio.FixText;
  }
  void AttachRadio(Link source){
   source.RadioMessage=b=>{
    if(!Radio.Tagged(b))return Radio.IsAtFrame(b);
    try{BeginInvoke(new Action(()=>{
     if(link!=source||!radio.Read(b))return;
     RadioView();
     if(shareRadio&&!radio.Save(true))Record(DateTime.Now,"通信模块快照写入失败");
     Record(DateTime.Now,"收到通信模块信息，详见定位地图");
    }));}catch(InvalidOperationException){}
    return true;
   };
  }
  bool synced;
  void OnVoltage(Link source,byte[] b){
   var stamp=DateTime.Now;
   try{BeginInvoke(new Action(()=>{
    if(source!=link)return;
    var v=Bus.Voltage(b);voltages++;
    Voltages(v[0],v[1]);
    if(points.Count>0&&(stamp-lastRx).TotalSeconds>3)points.Add(null);
    voltageAt=lastRx=stamp;points.Add(v);while(points.Count>60)points.RemoveAt(0);plot.Invalidate();
    Record(stamp,"自动电压  母线 "+busV.Text+"   输出 "+outV.Text+"   "+BitConverter.ToString(b));
   }));}catch(InvalidOperationException){}
  }
  DateTime nextRead,retryAt,voltageAt;
  int retries;
  Connection listening;
  bool waiting;
  async Task ReadClick(){
   if(polling){PausePolling();UpdateInfo();return;}
   if(!active||opening||occupied||link==null)return;
   if(!query.Enabled)return;
   polling=continuous;await Fetch();
  }
  void PausePolling(){polling=false;query.Text=continuous?"开始连续读取":"读取一次";}
  bool activeMode {get{return plan.SelectedIndex>=2;}}
  volatile bool occupied,expecting;
  string[] presets=InitialTopic().Split('|');
  static string InitialTopic(){
   var configured=Environment.GetEnvironmentVariable("ISF_UP_TOPIC");
   string preset="isf/301/up";
   using(var stream=typeof(Desk).Assembly.GetManifestResourceStream("topic.txt")){
    if(stream!=null)using(var reader=new StreamReader(stream))preset=reader.ReadToEnd().Trim();
   }
   if(!string.IsNullOrWhiteSpace(configured))preset=configured.Trim()+"|"+string.Join("|",preset.Split('|').Skip(1));
   return preset;
  }
  Link link;
  Timer clock=new Timer{Interval=250};
  Label network,health,counts,busV,outV,format,times;
  Button join,readRadio;
  ListBox log;
  Panel plot;
  List<int[]> points=new List<int[]>();
  DateTime since,lastRx,lastOk;
  int total,good;
  Queue<DateTime> rate=new Queue<DateTime>();
  bool opening;
  public Reports(Desk d){
   Text="海南电机监控  /  C厂 ISF100B 远程监测   "+IsfVersion;
   ClientSize=new Size(1024,728);AutoScaleMode=AutoScaleMode.None;AutoScroll=true;
   BackColor=bg;StartPosition=FormStartPosition.CenterParent;
   d.L(this,"C厂远程监测",22,6,190,40,22,white,true);
   network=d.L(this,"未连接",214,7,278,40,16,muted,true);
   query=d.B(this,"读取一次",507,10,143,line,async ()=>await ReadClick());
   query.Enabled=false;
   d.L(this,"站号 1 · 独占查询",662,10,150,35,14,amber);
   join=d.B(this,"连接并监听",819,10,180,cyan,async ()=>await Connect());
   server=d.Place(this,new ComboBox{Font=d.Face(14,false),DropDownStyle=ComboBoxStyle.DropDown},24,57,235,29);
   server.Items.AddRange(new[]{"test.mosquitto.org:1883","broker.emqx.io:1883"});
   plan=d.Place(this,new ComboBox{Font=d.Face(14,false),DropDownStyle=ComboBoxStyle.DropDownList},270,57,204,29);
   plan.Items.AddRange(new[]{"监听电压  1002 起 2 项","监听扩展  1001 起 7 项","单次查询  运行和故障","连续读取  每轮间隔 5 秒","七项实时 + 电压上报"});
   d.L(this,"上行",484,52,45,33,14,muted);
   topicField=d.Place(this,new TextBox{Font=d.Face(15,false),BackColor=panel,ForeColor=white},534,56,465,28);
   d.L(this,"下行",484,86,45,33,14,muted);
   down=d.Place(this,new TextBox{Font=d.Face(15,false),BackColor=panel,ForeColor=white},534,90,465,28);
   health=d.L(this,"",23,119,976,30,14,amber,true);
   d.L(this,"站号 1  ·  监听断线自动重连，主动读取需手动开始",23,86,454,31,14,muted);
   plan.SelectedIndexChanged+=delegate{
    continuous=plan.SelectedIndex>=3;PausePolling();
    join.Text=activeMode?"连接查询通道":"连接并监听";
    health.Text=plan.SelectedIndex==4?"兼容两项电压自动上报。请关闭其他查询端，每轮结束后等待 5 秒。":activeMode?"确认模块自动轮询已暂停，且没有其他程序查询。只发送 03 读取请求。":"仅接收上报；填写下行主题后可直接点击「读取 4G/GPS」。";
   };
   server.SelectedIndexChanged+=delegate{
    int n=server.SelectedIndex;
    topicField.Text=presets.ElementAtOrDefault(n)??"";
    down.Text=n==1?presets.ElementAtOrDefault(2)??"":topicField.Text=="isf/301/up"?"isf/301/down":"";
    plan.SelectedIndex=n==1?2:0;
   };
   server.SelectedIndex=0;
   string[] titles={"母线电压   1002","输出电压   1003","运行频率   1001","输出电流   1004","运行转速   1007","运行状态   3000","故障代码   8000","响应格式"};
   for(int i=0;i<8;i++){
    var box=d.Place(this,new Panel{BackColor=panel},24+246*(i%4),154+77*(i/4),237,70);
    d.L(box,titles[i],12,3,216,25,14,muted);
    data[i]=d.L(box,"未采集",12,26,220,39,21,i==0?cyan:i==1?green:white,true);
   }
   busV=data[0];outV=data[1];format=data[7];
   plot=d.Place(this,new Panel{BackColor=panel},24,311,975,185);plot.Paint+=Draw;
   times=d.L(this,"时间为本机接收时间",23,499,974,30,14,muted);
   counts=d.L(this,"上行记录",23,532,790,34,15,white,true);
   radioLine=d.L(this,"",23,572,635,32,15,cyan,true);
   RadioView();
   readRadio=d.B(this,"读取 4G/GPS",668,571,150,green,delegate{
    if(link==null||!link.Connected||!link.AtAllowed||opening)return;
    Desk.ShowModuleDialog(this,link,server.Text.Trim(),down.Text.Trim(),radio,()=>{
     RadioView();
     if(shareRadio&&!radio.Save(true))Record(DateTime.Now,"通信模块快照写入失败");
     Record(DateTime.Now,"主动读取模块信息："+radioLine.Text);
    });
   });
   readRadio.Enabled=false;
   d.B(this,"定位地图",829,571,170,cyan,delegate{using(var w=new RadioMap(radio,Online))w.ShowDialog(this);});
   d.B(this,"导出最近记录",829,531,170,line,Export);
   log=d.Place(this,new ListBox{BackColor=panel,ForeColor=muted,BorderStyle=BorderStyle.None,IntegralHeight=false,HorizontalScrollbar=true,Font=d.Face(14,false)},24,613,975,68);
   d.L(this,"母线按厂家示例换算。其余实机数值保留原值，倍率待核对。公共主题无法确认来源，电压不能用于判断电机状态。",23,685,985,32,14,amber);
   clock.Tick+=async delegate{
    if(opening)return;
    if(waiting){if(DateTime.Now>=retryAt)await Rejoin();return;}
    if(link==null)return;
    if(!link.Connected){
     if(!active)QueueRetry("监听连接断开");else Stop("查询中断，未重发，请重新连接");
     return;
    }
    if(mixed&&link.Mixed.Error!=null){Stop(link.Mixed.Error);return;}
    if(polling){
     if(occupied)PausePolling();
     else if(DateTime.Now>=nextRead){await Fetch();return;}
    }
    UpdateInfo();
   };
   FormClosing+=delegate(object s,FormClosingEventArgs e){if(opening)e.Cancel=true;else Stop("已断开");};
   FormClosed+=delegate{clock.Dispose();};
  }
  void Listen(Link current){
   current.Report=bytes=>{
    var stamp=DateTime.Now;
    try{BeginInvoke(new Action(()=>{if(link==current)Receive(bytes,stamp);}));}catch(InvalidOperationException){}
   };
  }
  void QueueRetry(string reason){
   var old=link;link=null;if(old!=null)old.Dispose();
   readRadio.Enabled=false;
   if(retries>=3){Stop("监听重连未成功，请检查网络和主题");return;}
   int delay=3<<retries++;
   waiting=true;retryAt=DateTime.Now.AddSeconds(delay);
   network.Text="监听断线  ·  第 "+retries+" 次重连";network.ForeColor=amber;
   health.ForeColor=amber;health.Text=reason+"，"+delay+" 秒后重试。显示的是历史读数。";
   Record(DateTime.Now,health.Text);join.Text="取消重连";join.Enabled=true;
   if(points.Count>0&&points.Last()!=null){points.Add(null);plot.Invalidate();}
  }
  async Task Rejoin(){
   waiting=false;opening=true;join.Enabled=readRadio.Enabled=false;
   link=new Link(listening,null);Listen(link);AttachRadio(link);var current=link;
   try{
    await Task.Run(()=>current.Open());
    retries=0;since=DateTime.Now;network.Text="公共 MQTT  ·  已恢复订阅";network.ForeColor=cyan;
    join.Text="断开监听";Record(since,"重连成功，仅恢复监听");UpdateInfo();
   }catch(Exception e){QueueRetry("重新订阅失败 "+e.GetBaseException().Message);}
   finally{opening=false;join.Enabled=true;readRadio.Enabled=link!=null&&link.Connected&&link.AtAllowed;}
  }
  async Task Connect(){
   if(waiting||link!=null){Stop("已断开");return;}
   topic=topicField.Text.Trim();
   mixed=plan.SelectedIndex==4;voltages=0;synced=false;
   active=activeMode;retries=0;PausePolling();expanded=plan.SelectedIndex==1;
   var target=down.Text.Trim();
   string endpoint=server.Text.Trim(),hostName=endpoint;int portNum=1883;
   int colon=endpoint.LastIndexOf(':');
   if(colon>0&&int.TryParse(endpoint.Substring(colon+1),out portNum)&&portNum>=1&&portNum<=65535)hostName=endpoint.Substring(0,colon).Trim();
   else portNum=1883;
   if(hostName==""){health.Text="请填写 MQTT 服务器地址。";return;}
   if(active&&(target==""||target==topic||target.Contains("#")||target.Contains("+"))){health.Text="请填写厂家确认的独立下行主题。";return;}
   if((topic==""||topic.Contains("#")||topic.Contains("+"))){health.Text="请填写单个上行主题，不可包含 # 或 +。";return;}
   string downTopic=(target!=""&&target!=topic&&!target.Contains("#")&&!target.Contains("+"))?target:"";
   server.Enabled=plan.Enabled=false;down.ReadOnly=topicField.ReadOnly=true;opening=true;join.Enabled=readRadio.Enabled=false;
   rate.Clear();total=good=0;points.Clear();plot.Invalidate();log.Items.Clear();
   foreach(var label in data)label.Text="未采集";counts.Text="上行记录";times.Text="";
   network.Text="连接中…";health.Text="正在订阅，等待服务器确认";
   var cfg=new Connection{Host=hostName,Port=portNum,Tls=false,Up=topic,Down=active?target:downTopic,Timeout=5500};
   var current=new Link(cfg,null);
   link=current;
   radio=new Radio();RadioView();AttachRadio(current);
   shareRadio=true;
   occupied=expecting=false;
   if(mixed){
    current.Mixed=new MixedFeed();
    current.Mixed.Voltage=b=>OnVoltage(current,b);
    if(cfg.Host=="test.mosquitto.org"&&topic=="isf/301/up"&&target=="isf/301/down")snapshot=new LiveSnapshot();
   }
   if(active&&!mixed)current.Report=bytes=>{if(link==current&&!expecting)occupied=true;};
   if(!active){listening=cfg;Listen(current);}
   since=DateTime.Now;lastRx=lastOk=DateTime.MinValue;
   try{
    await Task.Run(()=>current.Open());
    if(shareRadio&&radio.Messages>0)radio.Save(true);
    since=DateTime.Now;network.Text="公共 MQTT  ·  已订阅";
    network.ForeColor=cyan;
    query.Enabled=false;join.Enabled=true;readRadio.Enabled=current.Connected&&current.AtAllowed;
    join.Text="断开监听";
    UpdateInfo();clock.Start();
   }catch(Exception e){Stop("订阅失败  "+e.GetBaseException().Message);}
   finally{opening=false;}
  }
  void Stop(string reason){
   if(shareRadio&&radio.Messages>0)radio.Save(false);shareRadio=false;
   if(snapshot!=null&&good>0)snapshot.Save(null,DateTime.Now);snapshot=null;
   waiting=false;PausePolling();clock.Stop();var old=link;link=null;if(old!=null)old.Dispose();
   query.Enabled=readRadio.Enabled=false;server.Enabled=plan.Enabled=true;down.ReadOnly=topicField.ReadOnly=false;join.Enabled=true;join.Text=activeMode?"连接查询通道":"连接并监听";
   network.Text="未连接";network.ForeColor=muted;
   if(radio.Messages>0){RadioView();radioLine.Text="历史  "+radioLine.Text;}
   health.Text=reason+"    ·    重新连接会清空本次记录";health.ForeColor=amber;
   foreach(var label in data)label.Text="未采集";points.Clear();plot.Invalidate();
  }
  void Voltages(int dc,int output){
   busV.Text=Readout.Display(0x1002,dc,false);
   outV.Text=Readout.Display(0x1003,output,false);
  }
  void Values(int[] v){
   Voltages(v[1],v[2]);
   data[2].Text=Readout.Display(0x1001,v[0],false);
   data[3].Text=Readout.Display(0x1004,v[3],false);
   data[4].Text=Readout.Display(0x1007,v[6],false);
   if(v.Length==9){
    data[5].Text=Readout.State(v[7]);
    data[6].Text=Readout.Fault(v[8],true);
    data[6].ForeColor=v[8]==0?green:amber;
   }
  }
  async Task Fetch(){
   if(opening||link==null||!active)return;
   if(polling)query.Text="暂停读取";
   if(link==null||occupied)return;
   opening=true;query.Enabled=join.Enabled=readRadio.Enabled=false;
   health.Text="正在读取，最多三次请求，不自动重试";
   total++;bool wide=false;
   var trace=new List<string>();
   try{
    int[] v=await Task.Run(()=>Readout.Query(q=>{
     trace.Add("TX "+BitConverter.ToString(q));
     if(occupied)throw new IOException("检测到其他上报，取消读取");
     byte[] r;
     expecting=true;
     try{r=link.Request(q);}finally{expecting=false;}
     wide=r.Length>2&&r[2]==0;trace.Add("RX "+BitConverter.ToString(r));return r;
    }));
    lastRx=lastOk=DateTime.Now;nextRead=lastOk.AddSeconds(5);good++;format.Text=wide?"非标准":"标准";Values(v);
    if(snapshot!=null)synced=snapshot.Save(v,lastOk);
    points.Add(new[]{v[1],v[2]});while(points.Count>60)points.RemoveAt(0);plot.Invalidate();
    Record(lastOk,string.Join("   ",data.Select(x=>x.Text))+"   "+string.Join("   ",trace));
    UpdateInfo();
   }catch(Exception e){
    Record(DateTime.Now,e.GetBaseException().Message+"   "+string.Join("   ",trace));
    if(mixed)UpdateInfo();
    Stop("读取失败，已断开    "+e.GetBaseException().Message);
   }finally{
    opening=false;
    if(link!=null){query.Enabled=!occupied;join.Enabled=true;readRadio.Enabled=link.Connected&&link.AtAllowed;}
   }
  }
  void Record(DateTime stamp,string text){
   log.Items.Insert(0,stamp.ToString("yyyy-MM-dd HH:mm:ss.fff")+"  MQTT  "+text);
   if(log.Items.Count>500)log.Items.RemoveAt(500);
  }
  void Receive(byte[] bytes,DateTime stamp){
   rate.Enqueue(stamp);lastRx=stamp;total++;string msg;
   try{
    var v=Readout.Passive(bytes,expanded);
    if(expanded){Values(v);v=new[]{v[1],v[2]};}
    if(good>0&&(stamp-lastOk).TotalSeconds>3&&points.Count>0&&points.Last()!=null)points.Add(null);
    good++;lastOk=stamp;points.Add(v);while(points.Count>60)points.RemoveAt(0);
    format.Text=bytes[2]!=0?"标准":"非标准";
    if(!expanded)Voltages(v[0],v[1]);
    plot.Invalidate();
    msg=format.Text+"    母线 "+busV.Text+"  ("+v[0]+")    输出 "+outV.Text;
    if(expanded)msg+="   频率 "+data[2].Text+"   电流 "+data[3].Text+"   转速 "+data[4].Text;
   }catch(IOException ex){msg="未采用    "+ex.Message;}
   Record(stamp,BitConverter.ToString(bytes)+"    "+msg);
   UpdateInfo();
  }
  void UpdateInfo(){
   readRadio.Enabled=!opening&&link!=null&&link.Connected&&link.AtAllowed;
   var now=DateTime.Now;
   int age=(int)(now-(good==0?since:lastOk)).TotalSeconds;
   if(active){
    health.ForeColor=cyan;
    health.Text=good==0?"已连接。请关闭其他主动查询，确认通道空闲后读取。":"上次查询快照 · "+age+" 秒前，不会自动刷新";
    {
     if(polling){health.Text="连续读取中  ·  每轮结束后等待 5 秒  ·  最近成功 "+lastOk.ToString("HH:mm:ss");}
     query.Enabled=!occupied&&(now-since).TotalSeconds>=3;
     if(occupied||!query.Enabled){
      health.ForeColor=amber;
      health.Text=occupied?"已检测到其他上报，暂停查询。请断开并切换到监听模式。":"正在检查通道是否空闲，请等待 3 秒。";
     }
    }
    counts.Text="查询 "+total+" 轮      成功 "+good+" 轮      最近 500 条可导出";
    if(mixed){
     counts.Text="七项回读  "+good+" / "+total+" 轮      电压上报  "+voltages+" 条      拆包  "+link.Mixed.Joined+" 次";
     times.Text="电压接收  "+(voltages==0?"—":voltageAt.ToString("HH:mm:ss"))+"        七项回读  "+(good==0?"—":lastOk.ToString("HH:mm:ss"))+"        "+(snapshot==null?"自定义主题，未同步":synced?"已同步监控中心":"等待同步监控中心");
     if(good>0&&age>=15){health.Text="七项数据已过期，请检查查询状态。";health.ForeColor=amber;}
     else if(good>0&&data[6].ForeColor==amber){health.Text+="   ·   故障码非零，请核对面板";health.ForeColor=amber;}
    }else times.Text=good==0?"等待查询":"最近完整回读   "+lastOk.ToString("HH:mm:ss.fff")+"       站号 1    /    1001–1007、3000、8000";
    return;
   }
   health.ForeColor=good>0&&age<3?green:amber;
   health.Text="监听    "+(good==0?(total==0?"尚未收到上报":"已收到消息，与选定模式不符"):age>=3?"上报延迟，保留最后有效值":"收到有效报文")+(age>0?"    ·    "+age+" 秒未收到新有效帧":"");
   counts.Text="上行 "+total+" 条      有效 "+good+" 条      未采用 "+(total-good)+" 条      最近 500 条可导出";
   while(rate.Count>0&&(now-rate.Peek()).TotalSeconds>1)rate.Dequeue();
   times.Text="本机时间      最近收到  "+(total==0?"—":lastRx.ToString("HH:mm:ss.fff"))+"          最近有效  "+(good==0?"—":lastOk.ToString("HH:mm:ss.fff"))+"          最近 1 秒  "+rate.Count+" 条";
  }
  void Export(){
   using(var f=new SaveFileDialog{Filter="文本记录|*.txt",FileName="ISF100B_上报.txt"})
    if(f.ShowDialog()==DialogResult.OK)try{File.WriteAllLines(f.FileName,new[]{topic,counts.Text}.Concat(log.Items.Cast<string>()));}catch(Exception e){Record(DateTime.Now,"导出失败  "+e.Message);}
  }
  void Draw(object sender,PaintEventArgs e){
   var g=e.Graphics;g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
   for(int j=0;j<2;j++){
    int left=16+j*488;
    using(var pen=new Pen(j==0?cyan:green,2))using(var grid=new Pen(line))using(var f=new Font("Microsoft YaHei UI",14,GraphicsUnit.Pixel)){
     g.DrawString((j==0?"母线电压  (V)":"输出电压  (原值)")+"    ·    最近 60 次",f,pen.Brush,left,11);
     var ys=points.Where(v=>v!=null).Select(v=>v[j]/(j==0?10.0:1)).DefaultIfEmpty(0).ToList();
     double min=ys.Min(),max=ys.Max();if(max==min)max++;
     for(int i=0;i<=2;i++){
      int y=53+i*52;g.DrawLine(grid,left+64,y,left+446,y);
      if(points.Count>0)g.DrawString((max-i*(max-min)/2).ToString("0.#"),f,pen.Brush,left,y-10);
     }
     PointF? prev=null;
     for(int i=0;i<points.Count;i++){
      if(points[i]==null){prev=null;continue;}
      var p=new PointF(left+64+382*i/Math.Max(1,points.Count-1),157-(float)((points[i][j]/(j==0?10.0:1)-min)*104/(max-min)));
      if(prev.HasValue)g.DrawLine(pen,prev.Value,p);g.FillEllipse(pen.Brush,p.X-2,p.Y-2,4,4);prev=p;
     }
    }
   }
  }
 }
}
