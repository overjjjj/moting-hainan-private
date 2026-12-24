using System;
using System.IO;
using System.IO.Ports;
using System.Drawing;
using System.Windows.Forms;
using System.Linq;
using System.Threading.Tasks;
using System.Collections.Generic;
partial class Desk {
 Button paramButton;
 async void Parameters(){
  if(commandBusy||queuedOp>=0)return;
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
  try{using(var w=new ParamPage(this,shared,sharedCfg))w.ShowDialog(this);}
  finally{
   if(resume&&bus!=null&&local!=null&&local.Connected){
    int st=int.Parse(id.Text);
    local.RadioMessage=isf?(Func<byte[],bool>)(b=>Radio.IsAtFrame(b)||IsfControl.VoltageReport(b,st)):Radio.IsAtFrame;
    tick.Start();
   }
   Buttons();
  }
 }
 class ParamPage:Form {
  Desk d;
  Panel root=new Panel(),settings,net,serial;
  ComboBox channel,port,baud,parity,stop,saveMode;
  TextBox number,host,tcp,up,down,user,pass;
  NumericUpDown station,value;
  ComboBox a9Choice;
  A9Setting a9;
  TextBox a9Target;
  Label valueTitle;
  Button read,save,connect,certButton;
  Label connectionLabel;
  Link session;
  bool borrowed;
  byte[] cert;
  Timer watch=new Timer{Interval=750};
  bool remote{get{return channel.SelectedIndex!=1;}}
  Label status,current,addr,tip;
  Button radio;
  ListBox history;
  int? prior;
  bool busy;
  bool writable{get{return !d.g3&&(!remote||session!=null&&session.Connected&&session.ParameterWrites);}}
  int Address(string code){
   if(d.g3)return G3.ParameterAddress(code);
   int a=Parameter.Address(code);
   if(!d.isf&&(a<0xf000||code.Trim().ToUpperInvariant()[0]!='F'))throw new IOException("A 厂仅开放 F0–FE 组，请核对功能码");
   return a;
  }
  TextBox Field(Panel box,string name,string text,int x,int y,int width){
   d.L(box,name,x,y,width,22,14,muted);
   return d.Place(box,new TextBox{Font=d.Face(15,false),Text=text,BackColor=bg,ForeColor=white},x,y+25,width,29);
  }
  ComboBox Pick(Panel box,string name,string[] choices,int x,int y,int width,int initial){
   d.L(box,name,x,y,width,22,14,muted);
   var c=d.Place(box,new ComboBox{Font=d.Face(15,false),DropDownStyle=ComboBoxStyle.DropDownList},x,y+25,width,29);
   c.Items.AddRange(choices);c.SelectedIndex=initial;return c;
  }
  NumericUpDown Num(string name,int x,int y,int width,int min,int max){
   d.L(settings,name,x,y,width,22,14,muted);
   return d.Place(settings,new NumericUpDown{Minimum=min,Maximum=max,Value=min,Font=d.Face(16,false),BackColor=bg,ForeColor=white},x,y+25,width,30);
  }
  public ParamPage(Desk owner,Link shared=null,Connection sharedCfg=null,int initialStation=0){
   d=owner;Text=d.model.Text+"  /  "+(d.g3?"参数查询":"实机参数读写")+"    "+IsfVersion;
   AutoScaleMode=AutoScaleMode.None;AutoScroll=true;StartPosition=FormStartPosition.CenterParent;
   ClientSize=new Size(1000,704);BackColor=bg;root.Size=ClientSize;Controls.Add(root);
   d.L(root,d.isf?"C 厂参数读写":d.g3?"B 厂参数查询":"A 厂参数读写",20,6,214,44,23,white,true);
   tip=d.L(root,"",232,8,750,40,15,amber,true);
   settings=d.Place(root,new Panel{BackColor=panel},20,59,960,330);
   channel=Pick(settings,"连接方式",new[]{"远程 MQTT","本地 RS-485","远程 MQTT · TLS 加密"},16,9,220,d.online?0:1);
   station=Num("站号",250,9,78,1,247);
   number=Field(settings,d.g3?"参数编号":"功能码",d.isf?"A9-00":d.g3?"PA00":"F0-08",347,9,d.isf?94:130);
   if(d.isf){
    a9Choice=Pick(settings,"A9 快选  ·  参数名称与步长",new[]{"其他参数（手动输入功能码）"}.Concat(A9Setting.All.Select(p=>p.ToString())).ToArray(),459,9,328,0);
    a9Choice.DropDownWidth=350;a9Choice.MaxDropDownItems=9;
    a9Choice.SelectionChangeCommitted+=delegate{
     int i=a9Choice.SelectedIndex;
     number.Text=i>0?A9Setting.All[i-1].Code:"";
     if(i==0)number.Focus();
    };
    addr=d.L(settings,"",801,10,155,53,14,cyan,true);
   }else addr=d.L(settings,"",500,25,444,40,16,cyan,true);
   net=d.Place(settings,new Panel(),0,76,959,133);
   host=Field(net,"服务器","",16,1,300);
   tcp=Field(net,"端口","1883",330,1,84);
   user=Field(net,"用户名","",430,1,230);
   pass=Field(net,"密码（仅本次连接）","",674,1,267);pass.UseSystemPasswordChar=true;
   up=Field(net,"上行主题","",16,67,449);
   down=Field(net,"下行主题","",483,67,458);
   serial=d.Place(settings,new Panel(),0,76,959,133);
   port=Pick(serial,"串口",new[]{"选择串口"}.Concat(SerialPort.GetPortNames()).ToArray(),16,1,180,0);
   baud=Pick(serial,"波特率",new[]{"300","600","1200","2400","4800","9600","19200","38400","57600","115200"},218,1,150,5);
   parity=Pick(serial,"校验 · 8 位",new[]{"无","奇","偶"},385,1,125,0);
   stop=Pick(serial,"停止位",new[]{"1","2"},524,1,110,0);
   d.B(serial,"刷新串口",662,21,130,line,delegate{port.Items.Clear();port.Items.Add("选择串口");port.Items.AddRange(SerialPort.GetPortNames());port.SelectedIndex=0;});
   d.L(serial,"仅连接已确认的设备，确保总线上没有其他主站。请核对站号和串口参数。",16,70,900,40,15,amber);
   station.Value=initialStation>=1&&initialStation<=247?initialStation:int.Parse(d.id.Text);baud.SelectedItem=d.baud.Text;parity.SelectedIndex=d.par.SelectedIndex;stop.SelectedIndex=d.stop.SelectedIndex;
   if(port.Items.Contains(d.com.Text))port.SelectedItem=d.com.Text;
   valueTitle=d.L(settings,"目标原值（十进制）",16,260,211,22,14,muted);
   value=d.Place(settings,new NumericUpDown{Maximum=65535,Font=d.Face(16,false),BackColor=bg,ForeColor=white},16,285,196,30);
   if(d.isf){
    a9Target=d.Place(settings,new TextBox{Font=d.Face(16,false),BackColor=bg,ForeColor=white},16,285,196,30);
    a9Target.TextChanged+=delegate{PreviewTarget();};
   }
   saveMode=Pick(settings,d.g3?"":"写入方式",new[]{"临时写入 RAM","保存到设备"},231,260,224,0);
   read=d.B(settings,"读取当前值",484,277,211,cyan,async ()=>await Run(false));
   save=d.B(settings,"写入并回读",713,277,228,amber,async ()=>await Run(true));
   if(d.g3){
    save.Visible=saveMode.Visible=value.Visible=valueTitle.Visible=false;read.Left=713;read.Width=228;
    d.L(settings,"参数范围    PS00–127    ·    PU00–127    ·    PA00–255    ·    PB00–255",16,268,680,44,15,muted);
   }
   connect=d.B(settings,"连接并订阅",16,213,167,cyan,async ()=>await ToggleSession());
   certButton=d.B(settings,"选择证书（可选）",198,213,185,line,ChooseCert);
   connectionLabel=d.L(settings,"",398,210,548,42,14,muted,true);
   current=d.L(root,"",20,397,957,49,22,white,true);
   status=d.L(root,"",20,447,957,43,15,amber);
   d.L(root,"通信记录    ·    最新在上",20,496,310,35,16,muted,true);
   radio=d.B(root,"4G 模块 AT 查询",376,496,200,green,()=>ModuleDialog());
   d.B(root,"打开操作记录目录",595,496,220,line,delegate{
    try{Directory.CreateDirectory(journal);System.Diagnostics.Process.Start("explorer.exe","\""+journal+"\"");}
    catch(Exception ex){status.Text="打开目录失败  "+ex.Message;}
   });
   d.B(root,"导出记录",829,496,151,line,delegate{
    using(var file=new SaveFileDialog{Filter="文本|*.txt",FileName=d.isf?"ISF100B-参数.txt":d.g3?"B厂-G3-参数.txt":"A厂-参数.txt"})
     if(file.ShowDialog()==DialogResult.OK)try{File.WriteAllLines(file.FileName,history.Items.Cast<string>());}catch(Exception ex){status.Text=ex.Message;}
   });
   history=d.Place(root,new ListBox{BackColor=panel,ForeColor=white,BorderStyle=BorderStyle.None,Font=d.Face(14,false),HorizontalScrollbar=true,IntegralHeight=false},20,541,960,142);
   channel.SelectedIndexChanged+=delegate{Change();};
   foreach(var t in new[]{number,host,tcp,up,down,user,pass})t.TextChanged+=delegate{ClearValue();};
   foreach(var c in new[]{port,baud,parity,stop})c.SelectedIndexChanged+=delegate{ClearValue();};
   station.ValueChanged+=delegate{ClearValue();};
   FormClosing+=delegate(object o,FormClosingEventArgs e){if(busy)e.Cancel=true;else EndSession();};
   int downTicks=0;
   watch.Tick+=delegate{
    if(busy||session==null){downTicks=0;return;}
    if(session.Connected){
     if(downTicks>0){downTicks=0;SessionView();status.Text="MQTT 已自动重连。";}
     return;
    }
    downTicks++;
    if(downTicks==1)status.Text="MQTT 连接波动，正在自动重连…";
    if(downTicks>=10){downTicks=0;EndSession();status.Text="连接已中断，重新连接后请再次读取。";}
   };
   watch.Start();FormClosed+=delegate{watch.Dispose();};
   Change();
   if(shared!=null&&sharedCfg!=null){
    borrowed=true;
    channel.SelectedIndex=sharedCfg.Tls?2:0;
    host.Text=sharedCfg.Host;tcp.Text=sharedCfg.Port.ToString();
    user.Text=sharedCfg.User;up.Text=sharedCfg.Up;down.Text=sharedCfg.Down;
    session=shared;
    SessionView();ClearValue();
    status.Text="已复用主界面 MQTT 连接，可直接读写参数或查询 4G/GPS。关闭本窗口后主界面自动恢复采集。";
   }else{
    var saved=MqttHistory.Load();
    if(saved!=null){
     if(d.online)channel.SelectedIndex=saved.Tls?2:0;
     host.Text=saved.Host;tcp.Text=saved.Port.ToString();
     user.Text=saved.User;up.Text=saved.Up;down.Text=saved.Down;
     MqttHistory.AttachHosts(host);
    }
   }
  }
  void ModuleDialog(){
   if(busy||session==null)return;
   busy=true;
   try{Desk.ShowModuleDialog(this,session,host.Text.Trim()+":"+tcp.Text.Trim(),down.Text.Trim(),null,null);}
   finally{busy=false;}
  }
  void Change(){
   cert=null;certButton.Text="选择证书（可选）";
   bool plain=channel.SelectedIndex==0,preset=plain&&d.isf;
   net.Visible=connect.Visible=radio.Visible=remote;serial.Visible=!remote;
   certButton.Visible=channel.SelectedIndex==2;
   pass.Clear();user.Clear();host.Text=preset?"test.mosquitto.org":"";tcp.Text=plain?"1883":"8883";
   up.Text=preset?"isf/301/up":"";down.Text=preset?"isf/301/down":"";
   SessionView();ClearValue();
   tip.Text="先读取原值，再修改并回读。请按设备手册核对参数用途和范围。";
   if(d.g3){tip.Text="G3 仅查询 PS、PU、PA、PB 组原值。请核对站号和通信设置。";return;}
   if(remote)status.Text="请核对服务器和两条独立主题，连接后可读写参数及查询 4G/GPS。";
  }
  void SessionView(){
   bool on=session!=null;
   channel.Enabled=certButton.Enabled=!on;
   host.ReadOnly=tcp.ReadOnly=on;
   user.ReadOnly=pass.ReadOnly=on;up.ReadOnly=down.ReadOnly=on;
   connect.Text=borrowed&&on?"已复用主界面连接":on?"断开连接":"连接并订阅";
   connect.Enabled=!borrowed;
   read.Enabled=!remote||on;
   value.Enabled=saveMode.Enabled=writable;
   if(a9!=null)PreviewTarget();
   connectionLabel.ForeColor=on?green:muted;
   radio.Enabled=on;
   if(d.g3&&remote){connectionLabel.Text=on?"已订阅 · 可查询":"未连接";return;}
   connectionLabel.Text=!remote?"本地串口 · 操作时连接":on?"已连接并订阅 · 先读后写":"未连接 · 读写共用一次连接";
  }
  void ChooseCert(){
   if(cert!=null){cert=null;certButton.Text="选择证书（可选）";status.Text="已恢复系统证书验证。";return;}
   using(var picker=new OpenFileDialog{Filter="DER 公钥证书|*.cer;*.der"}){
    if(picker.ShowDialog()!=DialogResult.OK)return;
    try{
     var bytes=File.ReadAllBytes(picker.FileName);
     if(System.Security.Cryptography.X509Certificates.X509Certificate2.GetCertContentType(bytes)!=System.Security.Cryptography.X509Certificates.X509ContentType.Cert)throw new IOException("仅接受服务器公钥证书");
     using(var c=new System.Security.Cryptography.X509Certificates.X509Certificate2(bytes)){
      cert=c.RawData;certButton.Text="清除证书";status.Text="已指定服务器证书  "+c.GetNameInfo(System.Security.Cryptography.X509Certificates.X509NameType.DnsName,false)+"，请确认来自服务管理员。";
     }
    }catch(Exception e){status.Text=e.Message;}
   }
  }
  void EndSession(){
   if(session!=null){
    if(!borrowed){session.Dispose();Add("会话已断开，旧参数值已清除");}
    session=null;borrowed=false;
   }
   saveMode.SelectedIndex=0;ClearValue();SessionView();
  }
  async Task ToggleSession(){
   if(busy||!remote)return;
   if(session!=null){EndSession();return;}
   bool priv=channel.SelectedIndex==2;
   var cfg=new Connection{Host=host.Text.Trim(),Tls=priv,User=user.Text.Trim(),Password=pass.Text,Up=up.Text.Trim(),Down=down.Text.Trim(),Timeout=6500,PeerCertificate=cert};
   Link next=null;
   try{
    if(!int.TryParse(tcp.Text,out cfg.Port)||cfg.Port<1||cfg.Port>65535||cfg.Host==""||cfg.Up==cfg.Down||new[]{cfg.Up,cfg.Down}.Any(x=>x==""||x.Contains("#")||x.Contains("+")))throw new IOException("请核对服务器、端口和两条独立主题");
    if((cfg.User=="")!=string.IsNullOrEmpty(cfg.Password))throw new IOException("用户名和密码需同时填写或同时留空");
    next=new Link(cfg,null);
    // Keep late management echoes out of subsequent Modbus traces.
    next.RadioMessage=Radio.IsAtFrame;
    if(!next.ParameterWrites)throw new IOException("请核对服务器、端口和两条独立主题");
    MqttHistory.Save(cfg);
    busy=true;settings.Enabled=false;status.Text="正在连接并等待订阅确认…";
    await Task.Run(()=>next.Open());
    session=next;next=null;pass.Clear();
    ClearValue();SessionView();Add("已订阅  "+cfg.Host+"  "+cfg.Up);
    status.Text=d.g3?"已连接。请输入 G3 参数编号。":"已连接。请先读取当前值并核对面板，写入前会再次复核原值。";
   }catch(Exception e){status.Text="连接失败    "+e.GetBaseException().Message;Add(status.Text);}
   finally{if(next!=null)next.Dispose();settings.Enabled=true;busy=false;}
  }
  void ClearValue(){
   prior=null;save.Enabled=false;saveMode.SelectedIndex=0;current.Text="当前值    —";
   if(d.g3){
    status.Text="G3 参数编号使用十进制，例如 PA00。仅显示原值。";
    try{addr.Text="读取地址   "+Address(number.Text).ToString("X4")+"H";}
    catch(IOException e){addr.Text=e.Message;}
    return;
   }
   status.Text=d.isf?"输入参数编号后点击读取。A9-01 中的 01 是十进制参数号。":"A 厂支持 F0–FE 组。示例 F0-08，参数号使用十进制。";
   int address=-1;
   try{
    address=Address(number.Text);
    addr.Text=d.isf?"读取   "+address.ToString("X4")+"\nRAM   "+Parameter.Ram(address).ToString("X4"):
     "常规地址  "+address.ToString("X4")+"     临时写入  "+Parameter.Ram(address).ToString("X4");
   }catch(IOException){addr.Text=d.isf?"请核对功能码":"请按 F0-08 格式输入，仅支持 F0–FE 组";}
   if(!d.isf)return;
   a9=A9Setting.Find(address);
   a9Choice.SelectedIndex=Array.IndexOf(A9Setting.All,a9)+1;
   value.Visible=a9==null;
   a9Target.Visible=a9!=null;
   a9Target.Clear();
   value.Value=0;
   valueTitle.Text="目标原值（十进制）";valueTitle.ForeColor=muted;
   value.Enabled=saveMode.Enabled=writable&&!Parameter.AcceptanceOnly(address);
   if(a9==null)return;
   current.Text=a9.Code+"   "+a9.Name+"     —";
   status.Text="请先读取当前值。"+InputHint();
   PreviewTarget();
  }
  string InputHint(){
   if(a9.Unit=="A")return "按安培输入，最多两位小数。原值 1 对应 0.01 A。";
   if(a9.Code=="A9-05")return "按整秒输入，反转和正转各持续所填时长。";
   return a9.Unit=="次"?"循环次数请输入整数。":"延时按整秒输入。";
  }
  void PreviewTarget(){
   if(a9==null)return;
   int raw;
   bool ok=a9.TryRaw(a9Target.Text,out raw);
   a9Target.Enabled=saveMode.Enabled=prior.HasValue&&writable;
   valueTitle.Text="目标值（"+a9.Unit+"）"+(ok?"   原值 "+raw:a9Target.TextLength>0?"   输入无效":"");
   valueTitle.ForeColor=ok?cyan:a9Target.TextLength>0?red:muted;
   save.Enabled=prior.HasValue&&writable&&ok&&raw!=prior.Value;
  }
  void ShowReadback(int a,string code,int result){
   prior=result;
   if(a9==null){
    value.Value=result;save.Enabled=writable&&!Parameter.AcceptanceOnly(a);
    current.Text=code+"     当前原值  "+result+"      十六进制  0x"+result.ToString("X4");
   }else{
    a9Target.Text=a9.Number(result);PreviewTarget();
    current.Text=a9.Code+"   "+a9.Name+"     "+a9.Format(result)+"     原值 "+result+"     0x"+result.ToString("X4");
   }
  }
  readonly string journal=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"HainanMotor","Parameters");
  bool logError;
  void Add(string s){
   try{
    var t=DateTime.Now;
    Directory.CreateDirectory(journal);
    File.AppendAllText(Path.Combine(journal,t.ToString("yyyy-MM-dd")+".txt"),t.ToString("HH:mm:ss.fff")+"  "+s.Replace("\r"," ").Replace("\n"," ")+Environment.NewLine);
   }catch(IOException){logError=true;}catch(UnauthorizedAccessException){logError=true;}
   history.Items.Insert(0,s.StartsWith("[")?s:DateTime.Now.ToString("HH:mm:ss.fff")+"    "+s);
   if(history.Items.Count>500)history.Items.RemoveAt(500);
  }
  async Task Run(bool write){
   if(busy||remote&&session==null||write&&(!writable||!prior.HasValue))return;
   int id=(int)station.Value,n=(int)value.Value,old=prior.GetValueOrDefault();
   bool persist=saveMode.SelectedIndex==1,network=remote;
   string code=number.Text.Trim().ToUpperInvariant(),name=port.Text,source=channel.Text;
   int speed=int.Parse(baud.Text);Parity check=(Parity)parity.SelectedIndex;StopBits bits=(StopBits)int.Parse(stop.Text);
   var lines=new List<string>();
   try{
    int a=Address(code);
    string label=a9==null?code:a9.Code+"  "+a9.Name;
    if(write&&a9!=null&&!a9.TryRaw(a9Target.Text,out n)){
     status.Text="目标值无效，请按步长 "+a9.Step+" 输入非负数，不能超出单寄存器范围。";return;
    }
    string change=a9==null?old+" → "+n:a9.Format(old)+" → "+a9.Format(n)+"  （原值 "+old+" → "+n+"）";
    if(network){
     if(!session.Connected)throw new IOException("连接已断开");
     source+="  "+host.Text+" / "+down.Text;
    }else{
     if(port.SelectedIndex<1)throw new IOException("请选择实际串口");
     source+="  "+name;
    }
    if(write){
     if(Parameter.AcceptanceOnly(a))throw new IOException("验收项定义待核，仅允许读取。");
     if(n==old){status.Text="目标值与原值相同，无需写入。";return;}
     if(MessageBox.Show(this,d.model.Text+"\n"+source+"  站号 "+id+"\n"+label+"    "+change+"    "+saveMode.Text+"\n请确认参数用途、范围、设备已停机且通道独占。临时参数也可能立即生效。\n确认执行一次写入并回读？","实机参数确认",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
    }
    busy=true;settings.Enabled=false;save.Enabled=false;
    current.Text=write?"正在核对原值…":"正在读取…";status.Text="等待设备回复，超时不会自动重发";
    Add(source+"   站号 "+id+"   "+label+"   "+(write?saveMode.Text+" "+change:"读取"));
    bool g3=d.g3;
    int result=await Task.Run(delegate{
     using(var com=!network?new SerialPort(name,speed,check,8,bits):null){
      var link=session;
      if(network){
       if(write&&!link.ParameterWrites)throw new IOException("此连接禁止写入");
      }
      if(com!=null){com.ReadTimeout=1500;com.WriteTimeout=1500;com.Open();com.DiscardInBuffer();}
      Func<byte[],byte[]> exchange=q=>{
       lines.Add("["+DateTime.Now.ToString("HH:mm:ss.fff")+"] TX   "+BitConverter.ToString(q));
       byte[] r;
       if(network)r=g3?link.Request(q):link.ParameterRequest(q);
       else{System.Threading.Thread.Sleep(Math.Max(6,50000/speed));com.Write(q,0,q.Length);r=Bus.Receive(com.ReadByte);}
       lines.Add("["+DateTime.Now.ToString("HH:mm:ss.fff")+"] RX   "+BitConverter.ToString(r));return r;
      };
      if(g3){var q=Bus.Frame(id,3,a,1);return Bus.Decode(q,exchange(q));}
      var engine=new Parameter(id,exchange);
      return write?engine.Save(a,old,n,persist):engine.Read(a);
     }
    });
    foreach(var l in lines)Add(l);
    ShowReadback(a,code,result);
    if(write){Add("原值 "+old+"  →  目标 "+n+"  →  回读 "+result);saveMode.SelectedIndex=0;}
    status.Text=g3?"已读取 G3 单项参数原值，请核对驱动器面板。":Parameter.AcceptanceOnly(a)?"验收项定义待核实，仅允许读取原值。":write?(persist?"写入应答和回读值一致。未检查断电保持。":"临时写入成功，已回读核对。未发送永久保存指令。"):!writable?"收到单字回复，公共主题无法确认发布者，请与设备面板核对。":"已读取。写入前请核对单位和范围，默认仅临时写入。";
    if(a9!=null&&!write)status.Text=InputHint()+"请核对参数范围，默认仅临时写入。";
    Add(current.Text);
   }catch(Exception e){
    foreach(var l in lines)Add(l);
    if(remote&&lines.Count>0)EndSession();else ClearValue();status.Text=(write?"写入未验证，请核对设备，不自动重发。":"读取失败。")+e.GetBaseException().Message;Add(status.Text);
   }finally{
    busy=false;settings.Enabled=true;
    if(logError)status.Text+="  本地记录未完整保存，请导出记录。";
   }
  }
 }
}
