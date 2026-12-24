using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Drawing;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Windows.Forms;

partial class Desk {
 Button multiButton;
 async void OpenMulti(){
  if(!isf||commandBusy||queuedOp>=0)return;
  if(bus!=null&&(!online||local==null||!local.Connected))return;
  Link shared=null;Connection sharedCfg=null;
  bool resume=bus!=null;
  if(resume){
   tick.Stop();
   while(busy)await Task.Delay(50);
   if(bus==null||local==null||!local.Connected){Buttons();return;}
   shared=local;sharedCfg=localCfg;
   local.RadioMessage=Radio.IsAtFrame;
  }
  using(var w=new MultiDesk(this,shared,sharedCfg,model.SelectedIndex==IsfWide)){
   w.ShowDialog(this);
   if(resume&&w.ReplacementLink!=null){
    local=w.ReplacementLink;localCfg=w.ReplacementConfig;
    if(bus!=null)bus.Exchange=local.MonitorRequest;
   }
  }
  if(resume&&bus!=null&&local!=null&&local.Connected){
   int st=int.Parse(id.Text);
   local.RadioMessage=b=>Radio.IsAtFrame(b)||IsfControl.VoltageReport(b,st);
   tick.Start();
  }
  Buttons();
 }
 class MultiDesk:Form {
  static readonly string StationFile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"HainanMotor","multi-stations.txt");
  readonly Desk owner;
  readonly bool wide;
  Link link;
  Connection cfg;
  bool borrowed;
  public Link ReplacementLink;
  public Connection ReplacementConfig;
  TextBox stationsBox;
  ComboBox intervalBox;
  Button connectBtn,startBtn,haltBtn,resetBtn,setBtn,paramBtn,motorBtn,exportBtn;
  NumericUpDown targetBox;
  Label summaryLabel,selectedLabel,endpointLabel,statusLabel;
  DataGridView grid;
  ListBox logBox;
  readonly List<string> csvRows=new List<string>();
  readonly List<int> stationIds=new List<int>();
  readonly Dictionary<int,Bus> buses=new Dictionary<int,Bus>();
  readonly Dictionary<int,int[]> lastValues=new Dictionary<int,int[]>();
  readonly Dictionary<int,bool> onlineState=new Dictionary<int,bool>();
  bool running,loopActive,subBusy;
  int queuedStation,queuedOp=-1,queuedValue;
  static int[] ParseStations(string text){
   var list=new List<int>();
   if(string.IsNullOrWhiteSpace(text))return new int[0];
   foreach(var part in text.Split(new[]{',','，',' ',';','；','\t'},StringSplitOptions.RemoveEmptyEntries)){
    int dash=part.IndexOf('-');
    if(dash>0){
     int a,b;
     if(!int.TryParse(part.Substring(0,dash),out a)||!int.TryParse(part.Substring(dash+1),out b)||a<1||b>247||a>b)
      throw new IOException("站号范围无效："+part);
     for(int n=a;n<=b;n++)if(!list.Contains(n))list.Add(n);
    }else{
     int n;
     if(!int.TryParse(part,out n)||n<1||n>247)throw new IOException("站号无效："+part+"（范围 1–247）");
     if(!list.Contains(n))list.Add(n);
    }
    if(list.Count>32)throw new IOException("单次最多同时监控 32 台设备");
   }
   return list.ToArray();
  }
  static string LoadSavedStations(){
   try{if(File.Exists(StationFile)){var s=File.ReadAllText(StationFile).Trim();if(s!="")return s;}}catch{}
   return "1,2,3";
  }
  static void SaveStations(string s){
   try{Directory.CreateDirectory(Path.GetDirectoryName(StationFile));File.WriteAllText(StationFile,s.Trim());}catch{}
  }
  public MultiDesk(Desk d,Link shared,Connection sharedCfg,bool wideFormat){
   owner=d;wide=wideFormat;link=shared;cfg=sharedCfg;borrowed=shared!=null;
   Text="海南变频器调试助手 "+IsfVersion+"  /  多机监控（单 4G 模块 · RS-485 多站号串行轮询）";
   StartPosition=FormStartPosition.CenterParent;AutoScaleMode=AutoScaleMode.None;
   ClientSize=new Size(1140,700);BackColor=bg;ForeColor=white;Font=d.Face(14,false);
   var top=d.Place(this,new Panel{BackColor=panel},16,12,1108,76);
   d.L(top,"多机监控",14,6,110,32,20,white,true);
   endpointLabel=d.L(top,cfg!=null?cfg.Host+":"+cfg.Port+"  上行 "+cfg.Up+"  下行 "+cfg.Down:"未配置 MQTT（点击右侧连接并轮询）",130,8,590,28,13,cyan);
   summaryLabel=d.L(top,"等待启动",730,8,364,28,14,amber,true);summaryLabel.TextAlign=ContentAlignment.MiddleRight;
   d.L(top,"站号列表",14,43,72,26,14,muted);
   stationsBox=d.Place(top,new TextBox{Text=LoadSavedStations(),BackColor=bg,ForeColor=white,BorderStyle=BorderStyle.FixedSingle,Font=d.Face(14,false)},88,41,260,28);
   d.L(top,"支持 1,2,3 或 1-5",356,43,135,26,12,muted);
   d.L(top,"轮询间隔",505,43,68,26,14,muted);
   intervalBox=d.Place(top,new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,FlatStyle=FlatStyle.Flat,Font=d.Face(14,false)},576,41,92,28);
   intervalBox.Items.AddRange(new[]{"1 秒","2 秒","3 秒","5 秒"});intervalBox.SelectedIndex=1;
   connectBtn=d.B(top,"连接并轮询",942,36,152,cyan,async ()=>await ToggleRun());
   var applyStations=d.B(top,"应用站号",682,36,104,line,()=>ApplyStations(true));
   applyStations.Height=32;connectBtn.Height=32;
   var reCfgBtn=d.B(top,"切换服务器",796,36,134,line,async ()=>await SwitchServer());
   reCfgBtn.Height=32;
   grid=d.Place(this,new DataGridView{
    BackgroundColor=panel,BorderStyle=BorderStyle.None,GridColor=line,
    AllowUserToAddRows=false,AllowUserToDeleteRows=false,AllowUserToResizeRows=false,
    ReadOnly=true,MultiSelect=false,SelectionMode=DataGridViewSelectionMode.FullRowSelect,
    RowHeadersVisible=false,EnableHeadersVisualStyles=false,AutoSizeColumnsMode=DataGridViewAutoSizeColumnsMode.Fill,
    Font=d.Face(14,false)
   },16,98,1108,332);
   typeof(DataGridView).InvokeMember("DoubleBuffered",System.Reflection.BindingFlags.NonPublic|System.Reflection.BindingFlags.Instance|System.Reflection.BindingFlags.SetProperty,null,grid,new object[]{true});
   grid.ColumnHeadersDefaultCellStyle=new DataGridViewCellStyle{BackColor=Color.FromArgb(24,44,68),ForeColor=muted,Font=d.Face(13,true),Alignment=DataGridViewContentAlignment.MiddleCenter};
   grid.ColumnHeadersHeight=34;grid.RowTemplate.Height=32;
   grid.DefaultCellStyle=new DataGridViewCellStyle{BackColor=Color.FromArgb(14,28,46),ForeColor=white,SelectionBackColor=Color.FromArgb(35,70,104),SelectionForeColor=white,Alignment=DataGridViewContentAlignment.MiddleCenter};
   grid.AlternatingRowsDefaultCellStyle=new DataGridViewCellStyle{BackColor=panel,ForeColor=white,SelectionBackColor=Color.FromArgb(35,70,104),SelectionForeColor=white,Alignment=DataGridViewContentAlignment.MiddleCenter};
   string[] cols={"站号","通信","驱动状态","运行频率","输出电流","输出电压","运行转速","母线电压","故障信息","最近刷新"};
   int[] weights={55,70,95,95,95,95,95,100,140,90};
   for(int i=0;i<cols.Length;i++)grid.Columns.Add(new DataGridViewTextBoxColumn{HeaderText=cols[i],FillWeight=weights[i],SortMode=DataGridViewColumnSortMode.NotSortable});
   grid.SelectionChanged+=delegate{UpdateControls();};
   var ctl=d.Place(this,new Panel{BackColor=panel},16,440,1108,82);
   selectedLabel=d.L(ctl,"当前选中：未选择设备（点击上方表格行切换控制目标）",14,6,1080,28,15,cyan,true);
   startBtn=d.B(ctl,"正转启动",14,38,108,green,()=>QueueControl(1));
   haltBtn=d.B(ctl,"减速停机",132,38,108,C("B83D54"),()=>QueueControl(6));
   resetBtn=d.B(ctl,"故障复位",250,38,108,amber,()=>QueueControl(7));
   d.L(ctl,"给定 (%)",374,40,68,30,14,muted);
   targetBox=d.Place(ctl,new NumericUpDown{Minimum=0,Maximum=100,DecimalPlaces=2,Value=50,Font=d.Face(15,false),BackColor=bg,ForeColor=white},444,41,100,28);
   setBtn=d.B(ctl,"设置给定",554,38,104,line,()=>QueueControl(0));
   paramBtn=d.B(ctl,"参数读写（所选站号）",690,38,186,cyan,async ()=>await OpenSelectedParam());
   motorBtn=d.B(ctl,"电机配置（所选站号）",888,38,204,cyan,async ()=>await OpenSelectedMotor());
   var logPanel=d.Place(this,new Panel{BackColor=panel},16,532,1108,128);
   d.L(logPanel,"多机通信日志（同一 485 总线按站号依次串行轮询，单机超时不影响其他设备）",14,5,820,28,13,muted);
   exportBtn=d.B(logPanel,"导出 CSV",956,4,138,line,ExportCsv);exportBtn.Height=28;
   logBox=d.Place(logPanel,new ListBox{BackColor=bg,ForeColor=muted,BorderStyle=BorderStyle.None,Font=d.Face(13,false),HorizontalScrollbar=true,IntegralHeight=false},14,36,1080,84);
   statusLabel=d.L(this,"提示：确认每台变频器 Fd-02（本机地址）已设为不同站号且波特率一致，Fd-05 协议格式一致。",16,664,1108,28,13,amber);
   ApplyStations(false);
   UpdateControls();
   Shown+=async delegate{
    if(link!=null&&link.Connected){
     running=true;UpdateControls();
     await RunLoop();
    }
   };
   FormClosing+=delegate(object s,FormClosingEventArgs e){
    if(subBusy){e.Cancel=true;return;}
    running=false;
    if(!borrowed&&link!=null){try{link.Dispose();}catch{}link=null;}
   };
  }
  void Log(string tag,string msg){
   if(IsDisposed||Disposing)return;
   if(InvokeRequired){BeginInvoke(new Action(()=>Log(tag,msg)));return;}
   string t=DateTime.Now.ToString("HH:mm:ss.fff");
   string line=t+"   "+tag.PadRight(6)+"   "+msg;
   logBox.Items.Insert(0,line);
   if(logBox.Items.Count>400)logBox.Items.RemoveAt(400);
   csvRows.Add(DateTime.Now.ToString("yyyy-MM-dd ")+t+","+tag+",\""+msg.Replace("\"","\"\"")+"\"");
   if(csvRows.Count>50000)csvRows.RemoveRange(0,1000);
  }
  void ExportCsv(){
   using(var dlg=new SaveFileDialog{Filter="CSV 文件|*.csv",FileName="MultiISF_"+DateTime.Now.ToString("yyyyMMdd_HHmmss")+".csv"}){
    if(dlg.ShowDialog(this)!=DialogResult.OK)return;
    try{File.WriteAllLines(dlg.FileName,new[]{"时间,类型,内容"}.Concat(csvRows),new UTF8Encoding(true));statusLabel.Text="已导出 "+csvRows.Count+" 条日志";}
    catch(Exception ex){statusLabel.Text="导出失败："+ex.Message;}
   }
  }
  void ApplyStations(bool save){
   try{
    var ids=ParseStations(stationsBox.Text);
    if(ids.Length==0)throw new IOException("请至少填写一个站号（如 1,2,3）");
    if(save)SaveStations(stationsBox.Text);
    stationIds.Clear();stationIds.AddRange(ids);
    buses.Clear();lastValues.Clear();onlineState.Clear();
    grid.Rows.Clear();
    foreach(int sid in stationIds){
     int row=grid.Rows.Add(sid+" 号","等待","—","—","—","—","—","—","—","—");
     grid.Rows[row].Tag=sid;
     grid.Rows[row].Cells[1].Style.ForeColor=muted;
    }
    if(grid.Rows.Count>0)grid.Rows[0].Selected=true;
    UpdateSummary();UpdateControls();
    if(save)statusLabel.Text="已更新监控站号："+string.Join(", ",stationIds.Select(x=>x+"号"));
   }catch(Exception ex){statusLabel.Text=ex.Message;}
  }
  int SelectedStation(){
   if(grid.SelectedRows.Count==0)return 0;
   return grid.SelectedRows[0].Tag is int?(int)grid.SelectedRows[0].Tag:0;
  }
  void UpdateSummary(){
   int ok=onlineState.Values.Count(v=>v);
   summaryLabel.Text=(running?"轮询中":"已停止")+"  ·  在线 "+ok+" / "+stationIds.Count+" 台";
   summaryLabel.ForeColor=running?(ok>0?green:amber):muted;
  }
  void UpdateControls(){
   bool connected=link!=null;
   connectBtn.Text=running?"断开连接":"连接并轮询";
   connectBtn.BackColor=running?C("B83D54"):cyan;
   connectBtn.ForeColor=running?white:bg;
   stationsBox.Enabled=!running&&!subBusy;
   int sid=SelectedStation();
   int[] vals=null;bool hasVal=sid>0&&lastValues.TryGetValue(sid,out vals)&&vals!=null;
   if(sid<=0)selectedLabel.Text="当前选中：未选择设备";
   else if(!hasVal)selectedLabel.Text="当前选中：站号 "+sid+"（等待回读数据）";
   else selectedLabel.Text="当前选中：站号 "+sid+"    状态："+Readout.State(vals[0])+"    母线："+Readout.Display(0x1002,vals[6],false)+"    故障："+Readout.Fault(vals[1],true);
   bool canCtl=running&&connected&&!subBusy&&queuedOp<0&&sid>0&&hasVal&&link.ControlWrites;
   startBtn.Enabled=canCtl&&IsfControl.Permitted(1,vals);
   haltBtn.Enabled=canCtl&&IsfControl.Permitted(6,vals);
   resetBtn.Enabled=canCtl&&IsfControl.Permitted(7,vals);
   targetBox.Enabled=canCtl&&IsfControl.Permitted(0,vals);
   setBtn.Enabled=targetBox.Enabled;
   paramBtn.Enabled=connected&&!subBusy&&sid>0;
   motorBtn.Enabled=connected&&cfg!=null&&!subBusy&&sid>0;
  }
  async Task SwitchServer(){
   if(subBusy)return;
   if(running)await ToggleRun();
   using(var w=new RemoteDesk("1",wide?IsfWide:IsfStandard,true)){
    w.ShowDialog(this);
    if(w.Selected==null)return;
    if(!borrowed&&link!=null){try{link.Dispose();}catch{}}
    link=w.Selected;cfg=w.SelectedConfig;borrowed=false;
    link.RadioMessage=Radio.IsAtFrame;
    endpointLabel.Text=cfg.Host+":"+cfg.Port+"  上行 "+cfg.Up+"  下行 "+cfg.Down;
   }
   running=true;UpdateControls();
   await RunLoop();
  }
  async Task ToggleRun(){
   if(subBusy)return;
   if(running){
    running=false;queuedOp=-1;
    if(!borrowed&&link!=null){try{link.Dispose();}catch{}link=null;}
    UpdateSummary();UpdateControls();
    Log("连接","已停止多机轮询");
    return;
   }
   ApplyStations(true);
   if(stationIds.Count==0)return;
   if(link==null||!link.Connected){
    var saved=MqttHistory.Load();
    if(cfg==null&&saved!=null&&saved.Host!=""&&saved.Up!=""&&saved.Down!=""){
     cfg=new Connection{Host=saved.Host,Port=saved.Port,Up=saved.Up,Down=saved.Down,Tls=saved.Tls,User=saved.User,Timeout=6500};
    }
    if(cfg==null){
     await SwitchServer();
     return;
    }
    try{
     statusLabel.Text="正在连接 MQTT "+cfg.Host+":"+cfg.Port+"…";
     var next=new Link(cfg,null);next.RadioMessage=Radio.IsAtFrame;
     await Task.Run(()=>next.Open());
     link=next;borrowed=false;
     endpointLabel.Text=cfg.Host+":"+cfg.Port+"  上行 "+cfg.Up+"  下行 "+cfg.Down;
    }catch(Exception ex){
     statusLabel.Text="MQTT 连接失败："+ex.GetBaseException().Message;
     Log("异常",statusLabel.Text);
     return;
    }
   }
   running=true;UpdateSummary();UpdateControls();
   await RunLoop();
  }
  Bus BusFor(int sid){
   Bus b;
   if(!buses.TryGetValue(sid,out b)){
    b=new Bus(sid,null){Isf=true,Wide=wide};
    b.Exchange=q=>link.MonitorRequest(q);
    buses[sid]=b;
   }
   return b;
  }
  DataGridViewRow RowFor(int sid){
   foreach(DataGridViewRow r in grid.Rows)if(r.Tag is int&&(int)r.Tag==sid)return r;
   return null;
  }
  void UpdateRowOk(int sid,int[] x){
   lastValues[sid]=x;onlineState[sid]=true;
   var r=RowFor(sid);if(r==null)return;
   r.Cells[1].Value="在线";r.Cells[1].Style.ForeColor=green;
   r.Cells[2].Value=Readout.State(x[0]);r.Cells[2].Style.ForeColor=x[0]==1?green:white;
   r.Cells[3].Value=Readout.Display(0x1001,x[2],false);
   r.Cells[4].Value=Readout.Display(0x1004,x[3],false);
   r.Cells[5].Value=Readout.Display(0x1003,x[4],false);
   r.Cells[6].Value=Readout.Display(0x1007,x[5],false);
   r.Cells[7].Value=Readout.Display(0x1002,x[6],false);
   r.Cells[8].Value=Readout.Fault(x[1],true);r.Cells[8].Style.ForeColor=x[1]==0?green:red;
   r.Cells[9].Value=DateTime.Now.ToString("HH:mm:ss");
   UpdateSummary();UpdateControls();
  }
  void UpdateRowFail(int sid,string err){
   onlineState[sid]=false;
   var r=RowFor(sid);if(r==null)return;
   r.Cells[1].Value=err.Contains("超时")||err.Contains("未收到")?"超时":"异常";
   r.Cells[1].Style.ForeColor=amber;
   r.Cells[9].Value=DateTime.Now.ToString("HH:mm:ss");
   UpdateSummary();UpdateControls();
  }
  string OpName(int op,int val){return op==0?"设置给定 "+(val/100m)+"%":op==1?"正转启动":op==7?"故障复位":"减速停机";}
  void QueueControl(int op){
   int sid=SelectedStation();
   if(sid<=0||!running||subBusy||queuedOp>=0)return;
   int val=(int)(targetBox.Value*100);
   if(op==0&&val<=0){statusLabel.Text="请输入大于 0 的给定百分比";return;}
   string name=OpName(op,val);
   if(MessageBox.Show(this,"确认向【站号 "+sid+"】执行："+name+"？\n操作将写入该台实机，是否继续？","多机控制确认",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
   queuedStation=sid;queuedOp=op;queuedValue=val;
   statusLabel.Text="已排队：站号 "+sid+" "+name+"，等待当前单机轮询结束后立即执行…";
   UpdateControls();
  }
  async Task RunLoop(){
   if(loopActive)return;
   loopActive=true;
   try{
    while(running&&!IsDisposed){
     var list=stationIds.ToArray();
     for(int i=0;i<list.Length&&running&&!IsDisposed;i++){
      if(queuedOp>=0){
       int qSid=queuedStation,qOp=queuedOp,qVal=queuedValue;
       queuedOp=-1;UpdateControls();
       await ExecuteControl(qSid,qOp,qVal);
       if(!running||IsDisposed)break;
      }
      int sid=list[i];
      var b=BusFor(sid);
      try{
       var x=await Task.Run(()=>b.ReadIsfPanel());
       if(!running||IsDisposed)break;
       UpdateRowOk(sid,x);
      }catch(Exception ex){
       if(!running||IsDisposed)break;
       string msg=ex.GetBaseException().Message;
       UpdateRowFail(sid,msg);
       Log("站号"+sid,msg);
      }
      if(running&&!IsDisposed&&i<list.Length-1)await Task.Delay(120);
     }
     if(queuedOp>=0&&running&&!IsDisposed){
      int qSid=queuedStation,qOp=queuedOp,qVal=queuedValue;
      queuedOp=-1;UpdateControls();
      await ExecuteControl(qSid,qOp,qVal);
     }
     if(!running||IsDisposed)break;
     int[] ms={1000,2000,3000,5000};
     int wait=ms[Math.Max(0,Math.Min(ms.Length-1,intervalBox.SelectedIndex))];
     int slept=0;
     while(running&&!IsDisposed&&queuedOp<0&&slept<wait){await Task.Delay(100);slept+=100;}
    }
   }finally{loopActive=false;if(!IsDisposed){UpdateSummary();UpdateControls();}}
  }
  async Task ExecuteControl(int sid,int op,int val){
   string name=OpName(op,val);
   Log("控制","站号 "+sid+"  "+name);
   statusLabel.Text="正在向站号 "+sid+" 发送 "+name+"…";
   var b=BusFor(sid);
   try{
    var x=await Task.Run(delegate{
     if(op==7)b.FaultReset();else b.Write(op==0?4096:8192,op==0?val:op);
     return b.ReadIsfPanel();
    });
    UpdateRowOk(sid,x);
    string res="站号 "+sid+"  "+name+"  "+IsfControl.Result(op,x);
    statusLabel.Text=res;Log("回读",res);
   }catch(Exception ex){
    string err="站号 "+sid+"  "+name+" 失败："+ex.GetBaseException().Message;
    statusLabel.Text=err;Log("失败",err);
   }
  }
  async Task OpenSelectedParam(){
   int sid=SelectedStation();
   if(sid<=0||link==null||subBusy)return;
   subBusy=true;
   bool wasRunning=running;running=false;UpdateControls();
   while(loopActive)await Task.Delay(50);
   try{
    using(var w=new ParamPage(owner,link,cfg,sid))w.ShowDialog(this);
   }finally{
    subBusy=false;
    if(wasRunning&&!IsDisposed){running=true;UpdateControls();var _=RunLoop();}
    else UpdateControls();
   }
  }
  async Task OpenSelectedMotor(){
   int sid=SelectedStation();
   if(sid<=0||cfg==null||subBusy)return;
   subBusy=true;
   bool wasRunning=running;running=false;UpdateControls();
   while(loopActive)await Task.Delay(50);
   var savedCfg=cfg;
   if(link!=null){try{link.Dispose();}catch{}link=null;}
   var motorCfg=new Connection{Host=savedCfg.Host,Port=savedCfg.Port,Up=savedCfg.Up,Down=savedCfg.Down,Tls=savedCfg.Tls,User=savedCfg.User,Password=savedCfg.Password,PeerCertificate=savedCfg.PeerCertificate,Timeout=6500};
   using(var w=new MotorPage(motorCfg,sid,null,null,null,true))w.ShowDialog(this);
   try{
    var reCfg=new Connection{Host=savedCfg.Host,Port=savedCfg.Port,Up=savedCfg.Up,Down=savedCfg.Down,Tls=savedCfg.Tls,User=savedCfg.User,Password=savedCfg.Password,PeerCertificate=savedCfg.PeerCertificate,Timeout=6500};
    var reLink=new Link(reCfg,null);reLink.RadioMessage=Radio.IsAtFrame;
    await Task.Run(()=>reLink.Open());
    link=reLink;cfg=reCfg;buses.Clear();
    if(borrowed){ReplacementLink=reLink;ReplacementConfig=reCfg;}
   }catch(Exception ex){
    statusLabel.Text="恢复 MQTT 连接失败："+ex.GetBaseException().Message;
    wasRunning=false;
   }
   subBusy=false;
   if(wasRunning&&!IsDisposed){running=true;UpdateControls();var _=RunLoop();}
   else UpdateControls();
  }
 }
}
