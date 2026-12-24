using System;
using System.Drawing;
using System.IO;
using System.IO.Ports;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

sealed partial class MotorPage {
 SerialPort serial;
 readonly Connection remote;
 Link channel;
 MotorDevice device;
 ComboBox ports,speed,framing;
 NumericUpDown station;
 CheckBox permanent;
 Button connectBtn,readBtn,hainanBtn,resetFaultBtn;
 readonly Button[] edit=new Button[10];
 readonly Label[] rawCells=new Label[5];
 Button readExtra;
 Label condition;
 bool busy;
 ComboBox Choice(int x,int width,params string[] items){
  var box=new ComboBox{Bounds=new Rectangle(x,82,width,30),DropDownStyle=ComboBoxStyle.DropDownList,Font=new Font("Microsoft YaHei UI",15,GraphicsUnit.Pixel)};
  box.Items.AddRange(items);box.SelectedIndex=0;Controls.Add(box);
  box.SelectedIndexChanged+=delegate{Disconnect();};return box;
 }
 void SetupSerial(){
  ClientSize=new Size(926,722);
  foreach(Control c in Controls)if(c.Top>=79)c.Top+=56;
  if(remote==null)SetupPort();
  else{
   Caption(remote.Host+":"+remote.Port+"\n上行 "+remote.Up+"    下行 "+remote.Down,22,74,426,48,13,cyan);
   int downTicks=0;
   var watch=new System.Windows.Forms.Timer{Interval=1000};
   watch.Tick+=delegate{
    if(busy||channel==null){downTicks=0;return;}
    if(channel.MotorReady){
     if(downTicks>0){downTicks=0;condition.Text=current==null?"MQTT 已连接 · 待读取":Readout.State(device.State)+"    "+Readout.Fault(device.Fault,true);condition.ForeColor=green;Compare();}
     return;
    }
    downTicks++;
    if(downTicks==1){condition.Text="MQTT 正在自动重连…";condition.ForeColor=amber;}
    if(downTicks>=8){downTicks=0;Disconnect();Notice("MQTT 自动重连超时，请重新连接");}
   };
   watch.Start();FormClosed+=delegate{watch.Dispose();};
  }
  Caption("站号",454,78,40,35,15,muted);
  station=new NumericUpDown{Bounds=new Rectangle(494,82,58,30),Minimum=1,Maximum=247,Value=1,Font=new Font("Microsoft YaHei UI",15,GraphicsUnit.Pixel)};
  Controls.Add(station);
  station.ValueChanged+=delegate{
   if(remote!=null&&channel!=null&&channel.MotorReady&&!busy){
    current=null;device=null;session=null;permanent.Checked=false;
    channel.SetMotorStation((int)station.Value);
    condition.Text="MQTT 已连接 · 待读取";condition.ForeColor=green;
    Compare();Notice("已切换站号为 "+station.Value+"，请点击「读取实机配置」");
   }else Disconnect();
  };
  if(remote!=null){
   connectBtn=ActionButton("连接 MQTT",808,95,delegate{});
   connectBtn.Click+=async delegate{await ToggleMqtt();};
  }else ActionButton("断开",808,95,Disconnect);
  hainanBtn=ActionButton("海南 7.5kW 一键 RAM",558,152,delegate{});
  hainanBtn.BackColor=green;hainanBtn.ForeColor=BackColor;
  hainanBtn.Click+=async delegate{await OneClickRam();};
  resetFaultBtn=ActionButton("故障复位",716,86,delegate{});
  resetFaultBtn.BackColor=amber;resetFaultBtn.ForeColor=BackColor;
  resetFaultBtn.Click+=async delegate{await ResetFault();};
  permanent=new CheckBox{Bounds=new Rectangle(555,135,158,35),Text="永久保存前 10 项",ForeColor=amber,Font=new Font("Microsoft YaHei UI",14,GraphicsUnit.Pixel)};
  Controls.Add(permanent);permanent.CheckedChanged+=delegate{Compare();};
  condition=Caption("未连接",590,10,308,34,14,amber);condition.TextAlign=ContentAlignment.MiddleRight;
  readBtn=ActionButton("读取实机配置",22,130,delegate{});readBtn.Top=135;
  readBtn.Click+=async delegate{await DeviceAction(false);};
  apply.Click+=async delegate{await DeviceAction(true);};
  for(int i=0;i<edit.Length;i++){
   int index=i;
   var cell=cells[i,5];cell.Width-=76;
   var button=edit[i]=ActionButton("修改",cell.Right+3,73,delegate{});
   button.Top=cell.Top;button.Height=25;button.Font=new Font("Microsoft YaHei UI",13,GraphicsUnit.Pixel);
   button.Click+=delegate{EditOne(index);};
  }
  FormClosing+=delegate(object sender,FormClosingEventArgs e){if(busy)e.Cancel=true;};
  FormClosed+=delegate{ReleasePort();};
  Compare();Notice(remote==null?"选择串口后可一键核对海南模板。读取和配置期间请保持单机独占，禁止换机或启动。":"海南一键 RAM 将连接并读取，核对差异后再确认写入。仅查看请使用「连接 MQTT」和「读取实机配置」。");
 }
 async Task OneClickRam(){
  if(busy||permanent.Checked)return;
  if(remote==null&&ports.SelectedIndex<1){Notice("请先选择实际串口");return;}
  MotorConfig preset;
  try{preset=A9Goal(target??MotorConfig.Hainan());}
  catch(Exception ex){Notice("内置模板读取失败，未写入。"+ex.Message);return;}
  if(remote!=null){
   if(channel!=null&&!channel.MotorReady)Disconnect();
   if(channel==null)await ToggleMqtt();
   if(channel==null||!channel.MotorReady)return;
  }
  target=preset;
  await DeviceAction(false,null,preset.HasA9);
  if(current==null||device==null||target!=preset||permanent.Checked)return;
  var selected=Enumerable.Range(0,MotorConfig.AllFields.Length).Where(preset.Has).ToArray();
  if(selected.Any(i=>!current.Has(i))){ShowA9(true);Notice("有已填写的 A9 项未读到有效原值，整批未写入。");return;}
  if(selected.All(i=>current[i]==preset[i])){
   Notice("基础模板及已填目标均一致，未发送写指令。");return;
  }
  if(!apply.Enabled){Notice("当前条件不允许写入，请核对停机、故障和通道状态。");return;}
  await DeviceAction(true);
 }
 void SetupAcceptance(int[] widths){
  string[] names={"低载电流","上电开启","上电自启延时","低载检测自动恢复时间","过流失速起始电流"};
  string[] goals={"42%","1","5 秒","600（单位待核）","150%"};
  for(int i=0;i<rawCells.Length;i++){
   string[] row={names[i],Parameter.AcceptanceCodes[i],"原值","待读取",goals[i],"只读 · 定义待核"};
   int x=22;
   for(int j=0;j<row.Length;j++){
    var cell=Caption("  "+row[j],x,cells[9,0].Bottom+1+i*26,widths[j],25,14,j==5?amber:ink);
    cell.BackColor=i%2==0?Color.FromArgb(16,43,55):Color.FromArgb(18,50,63);
    if(j==3)rawCells[i]=cell;
    x+=widths[j];
   }
  }
  readExtra=ActionButton("读取旧验收 5 项原值",718,185,delegate{});readExtra.Top=679;
  readExtra.Click+=async delegate{
   if(busy||device==null||current==null)return;
   busy=true;Enabled=false;
   int ok=0,invalid=0;
   foreach(var cell in rawCells){cell.Text="  待读取";cell.ForeColor=ink;}
   try{
    for(int i=0;i<rawCells.Length;i++){
     int index=i;
     Notice("只读核对 "+Parameter.AcceptanceCodes[i]);
     try{
      int raw=await Task.Run(()=>device.ReadAcceptance(index));
      rawCells[i].Text="  "+raw;ok++;
     }catch(Bus.InvalidAddressException){
      rawCells[i].Text="  无效地址";rawCells[i].ForeColor=amber;invalid++;
     }
    }
    Notice("验收查询完成 5/5，读到原值 "+ok+" 项，无效地址 "+invalid+" 项。只读，待厂家确认地址和倍率。");
   }catch(Exception ex){
    Notice(device.Stage+"  "+ex.GetBaseException().Message+"。已停止，未写入。");
    status.ForeColor=amber;
   }finally{busy=false;Enabled=true;Compare();}
  };
 }
 void SetupPort(){
  ports=Choice(22,124,"选择串口");ports.Items.AddRange(SerialPort.GetPortNames());
  ActionButton("刷新",152,65,()=>{
   Disconnect();ports.Items.Clear();ports.Items.Add("选择串口");
   ports.Items.AddRange(SerialPort.GetPortNames());ports.SelectedIndex=0;
   Notice("请选择与设备相连的串口");
  });
  speed=Choice(229,111,"9600","19200","38400","57600","115200","4800","2400","1200","600","300");
  framing=Choice(350,92,"8N2","8E1","8O1","8N1","8E2","8O2");
 }
 void CompareSerial(int changes,string[] results){
  CancelEdit();
  bool mqttOn=remote!=null&&channel!=null&&channel.MotorReady;
  if(connectBtn!=null){
   connectBtn.Text=mqttOn?"断开连接":"连接 MQTT";
   connectBtn.BackColor=mqttOn?panel:cyan;
   connectBtn.ForeColor=mqttOn?ink:BackColor;
  }
  if(readBtn!=null)readBtn.Enabled=!busy&&(remote==null||mqttOn);
  hainanBtn.Text=target==null?"海南 7.5kW 一键 RAM":restoring?"备份一键 RAM":"当前模板一键 RAM";
  hainanBtn.Enabled=!busy&&!permanent.Checked;
  if(resetFaultBtn!=null)resetFaultBtn.Enabled=!busy&&(remote!=null?mqttOn&&channel.MotorWritable:device!=null);
  if(readExtra!=null){
   readExtra.Enabled=!busy&&current!=null&&device!=null&&(remote==null||mqttOn);
   if(current==null)foreach(var cell in rawCells){cell.Text="  待读取";cell.ForeColor=ink;}
  }
  summary.Text=(target==null||current==null?"基础 10 项":"基础差异 "+changes+" 项")+"  ·  A9 8 项  ·  旧 5 项只读";
  apply.Text=(restoring?"恢复":"应用当前模板")+(permanent.Checked?" · 永久 10 项":" · 临时 RAM");
  bool canWrite=!busy&&(remote==null||mqttOn&&channel.MotorWritable)&&current!=null&&device!=null&&device.State==3&&device.Fault==0;
  apply.Enabled=canWrite&&target!=null&&(changes>0||permanent.Checked);
  for(int i=0;i<edit.Length;i++)edit[i].Enabled=canWrite&&!permanent.Checked;
  CompareA9(canWrite,changes,results);
 }
 Panel editor;
 void CancelEdit(){
  if(editor==null)return;
  editor.Dispose();editor=null;
 }
 void EditOne(int index){
  if(busy||!edit[index].Enabled)return;
  CancelEdit();
  var original=current;
  var f=MotorConfig.Fields[index];
  editor=new Panel{Bounds=new Rectangle(22,176,881,40),BackColor=panel,ForeColor=ink,Font=new Font("Microsoft YaHei UI",14,GraphicsUnit.Pixel)};
  var value=new NumericUpDown{Bounds=new Rectangle(310,6,140,30),DecimalPlaces=f.Scale==100?2:f.Scale==10?1:0,
   Maximum=(decimal)f.Max/f.Scale,Minimum=(decimal)f.Min/f.Scale,Increment=1m/f.Scale,Value=(decimal)original[index]/f.Scale};
  var use=new Button{Text="使用模板值",Bounds=new Rectangle(460,3,123,34),FlatStyle=FlatStyle.Flat,Enabled=target!=null};
  use.Click+=delegate{value.Value=(decimal)target[index]/f.Scale;};
  var ok=new Button{Text="核对临时写入",Bounds=new Rectangle(594,3,154,34),BackColor=cyan,ForeColor=BackColor,FlatStyle=FlatStyle.Flat};
  var cancel=new Button{Text="取消",Bounds=new Rectangle(758,3,113,34),FlatStyle=FlatStyle.Flat};
  cancel.Click+=delegate{CancelEdit();};
  ok.Click+=async delegate{
   if(busy||current!=original||!edit[index].Enabled||permanent.Checked)return;
   decimal scaled=value.Value*f.Scale;
   if(decimal.Truncate(scaled)!=scaled){Notice(f.Code+" 输入精度超限，未写入");return;}
   int raw=(int)scaled;
   if(raw==original[index]){Notice(f.Code+" 与实读值相同，未写入");return;}
   try{
    var goal=original.SingleChange(index,raw);
    CancelEdit();await DeviceAction(true,goal);
   }catch(InvalidDataException ex){Notice(ex.Message);status.ForeColor=amber;}
  };
  editor.Controls.AddRange(new Control[]{value,use,ok,cancel,
   new Label{Bounds=new Rectangle(8,3,300,34),TextAlign=ContentAlignment.MiddleLeft,Text=f.Code+"  "+f.Title+"  "+f.Format(original[index])+" "+f.Unit+"  →"}});
  Controls.Add(editor);editor.BringToFront();value.Focus();value.Select(0,value.Text.Length);
 }
 void ReleasePort(){
  var old=serial;serial=null;device=null;session=null;
  var link=channel;channel=null;if(link!=null)link.Dispose();
  if(old!=null)old.Dispose();
 }
 void Disconnect(){
  current=null;ReleasePort();permanent.Checked=false;condition.Text="未连接";condition.ForeColor=amber;Compare();
  Notice(remote==null?"已清空设备读数，请重新读取":"已断开 MQTT 连接。请先点击「连接 MQTT」。");
 }
 async Task ToggleMqtt(){
  if(busy||remote==null)return;
  if(channel!=null){Disconnect();return;}
  busy=true;Enabled=false;
  Link next=null;
  try{
   int id=(int)station.Value;
   next=new Link(remote,null);
   next.MotorActivity=(cnt,rx)=>{
    try{BeginInvoke(new Action(()=>{if(channel==next&&current==null){condition.Text="MQTT 已连接 · 上行 "+cnt+" 条";condition.ForeColor=green;}}));}
    catch(InvalidOperationException){}
   };
   Notice("正在连接 MQTT 服务器 "+remote.Host+":"+remote.Port+" …");
   await Task.Run(()=>next.OpenMotor(id));
   channel=next;next=null;
   condition.Text="MQTT 已连接 · 待读取";condition.ForeColor=green;
   Compare();Notice("MQTT 已连接并订阅 "+remote.Up+"。现在请点击「读取实机配置」。");
  }catch(Exception ex){
   if(next!=null)next.Dispose();
   condition.Text="未连接";condition.ForeColor=amber;
   status.Text="MQTT 连接失败  "+ex.GetBaseException().Message;status.ForeColor=amber;
  }finally{busy=false;Enabled=true;Compare();}
 }
 async Task ResetFault(){
  if(busy)return;
  if(remote!=null&&(channel==null||!channel.MotorReady||!channel.MotorWritable)){Notice("请先连接支持写入的 MQTT 通道");return;}
  if(remote==null&&device==null){Notice("请先读取实机配置后再执行故障复位");return;}
  int id=(int)station.Value;
  if(MessageBox.Show(this,"确认向站号 "+id+" 发送故障复位指令（06H 2000H = 7）？","故障复位确认",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
  busy=true;Enabled=false;
  try{
   Notice("正在发送故障复位指令并回读状态…");
   var targetDev=device;
   if(targetDev==null){
    channel.SetMotorStation(id);
    targetDev=new MotorDevice(id,"MQTT "+remote.Host+" "+remote.Down,channel.MotorExchange);
   }
   await Task.Run(()=>targetDev.FaultReset());
   condition.Text=Readout.State(targetDev.State)+"    "+Readout.Fault(targetDev.Fault,true);
   condition.ForeColor=targetDev.State==3&&targetDev.Fault==0?green:amber;
   Compare();
   if(targetDev.Fault==0)Notice("故障已复位，当前 "+Readout.State(targetDev.State)+" · 无故障。"+(current==null?"请点击「读取实机配置」。":"可继续执行写入。"));
   else{status.Text="已发送故障复位，当前仍报 "+Readout.Fault(targetDev.Fault,true)+"，请检查硬件或现场故障原因。";status.ForeColor=amber;}
  }catch(Exception ex){
   status.Text="故障复位失败  "+ex.GetBaseException().Message;status.ForeColor=amber;
  }finally{busy=false;Enabled=true;Compare();}
 }
 byte[] Exchange(byte[] query){
  int pause=Math.Max(6,50000/serial.BaudRate);
  Thread.Sleep(pause);
  if(serial.BytesToRead!=0)throw new IOException("收到额外数据，无法确认通道独占");
  serial.Write(query,0,query.Length);
  var response=Bus.Receive(serial.ReadByte);
  Thread.Sleep(pause);
  if(serial.BytesToRead!=0)throw new IOException("检测到额外响应，已停止");
  return response;
 }
 bool ConfirmWrite(MotorConfig target){
  string mode=permanent.Checked?"永久写入全部 10 项，包括相同项。频繁写入会消耗 EEPROM 寿命。":"临时写入 RAM，仅修改差异项。参数可能立即生效。";
  string msg=device.Identity+(remote==null?"":"\n"+remote.Host+":"+remote.Port+"\n上行 "+remote.Up+"\n下行 "+remote.Down)+"\n目标  "+target.Name+"\n"+mode+
   "\n"+string.Join("\n",MotorConfig.AllFields.Select((f,i)=>target.Has(i)&&(permanent.Checked||current[i]!=target[i])?
    f.Code+"  "+f.Title+"  "+f.Format(current[i])+" → "+f.Format(target[i])+" "+f.Unit:null).Where(s=>s!=null))+
   "\n\n请确认只连接此台变频器，驱动器铭牌 ≤55 kW，电机铭牌和参数与模板相符，设备已停机并防止外部启动。"+
   "\n产品号不能唯一识别设备。失败时保留已写项，不重复写入、不自动回滚。继续？";
  return MessageBox.Show(this,msg,permanent.Checked?"确认永久保存全部 10 项":"确认实机临时写入",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes;
 }
 async Task DeviceAction(bool write,MotorConfig single=null,bool includeA9=true){
  if(busy)return;
  CancelEdit();
  if(remote==null&&ports.SelectedIndex<1){Notice("请刷新并选择实际串口");return;}
  if(remote!=null&&(channel==null||!channel.MotorReady)){Notice("请先点击右上角「连接 MQTT」");return;}
  MotorConfig goal=null;
  if(write){
   var original=current;
   if(single==null?!apply.Enabled:permanent.Checked)return;
   try{goal=single??A9Goal(target??current);}
   catch(Exception e){Notice(e.Message);return;}
   if(current==null||device==null||goal.HasA9&&permanent.Checked)return;
   if(Enumerable.Range(0,MotorConfig.AllFields.Length).Any(i=>goal.Has(i)&&!current.Has(i))){
    Notice("目标项缺少有效原值，未写入。请先读取实机配置。");return;
   }
   if(!ConfirmWrite(goal)||current!=original||device==null||busy)return;
  }
  bool persist=permanent.Checked;
  string backup=null;
  string[] outcomes=null;
  bool started=false;
  busy=true;Enabled=false;
  try{
   if(!write){
    int id=(int)station.Value;
    if(remote==null){
     Disconnect();
     string port=ports.Text,format=framing.Text;
     int baud=int.Parse(speed.Text);
     serial=new SerialPort(port,baud,format[1]=='E'?Parity.Even:format[1]=='O'?Parity.Odd:Parity.None,8,format[2]=='2'?StopBits.Two:StopBits.One);
     serial.ReadTimeout=1500;serial.WriteTimeout=1500;
     device=new MotorDevice(id,port+" "+baud+" "+format,Exchange);
    }else{
     current=null;permanent.Checked=false;Compare();
     channel.SetMotorStation(id);
     string endpoint="MQTT "+remote.Host+" "+remote.Down;
     if(endpoint.Length>60)endpoint=endpoint.Substring(0,25)+"…"+endpoint.Substring(endpoint.Length-34);
     int requests=0;
     device=new MotorDevice(id,endpoint,q=>{
      string range=BitConverter.ToString(q,2,2).Replace("-","")+"H";
      if(q[1]==3&&q[5]>1)range+=" 起 "+q[5]+" 个寄存器";
      string progress="MQTT  第 "+(++requests)+" 次请求    "+device.Stage+"  "+range+"    等待网关回复";
      BeginInvoke(new Action(()=>{if(busy)Notice(progress);}));
      try{return channel.MotorExchange(q);}
      catch(TimeoutException ex){throw new TimeoutException(range+"  "+ex.Message);}
     });
    }
    session=new MotorSession(device);
    Notice(includeA9?"正在读取基础 10 项和 A9-00 至 A9-07…":"正在读取设备条件和 10 项参数…");
    current=await Task.Run(()=>{if(remote==null)serial.Open();return session.Read(includeA9);});
    condition.Text=Readout.State(device.State)+"    "+Readout.Fault(device.Fault,true);
    condition.ForeColor=device.State==3&&device.Fault==0?green:amber;
    Compare();Notice(device.State==3&&device.Fault==0?"设备已读取。请核对型号、铭牌及各项差异。":"当前仅允许查看和导出。停机且无故障后请重新读取。");
    return;
   }
   Directory.CreateDirectory(folder);
   foreach(var cell in rawCells){cell.Text="  待读取";cell.ForeColor=ink;}
   backup=Path.Combine(folder,"ISF100B-"+(remote==null?ports.Text:"MQTT")+"-"+station.Value+"-"+DateTime.Now.ToString("yyyyMMdd-HHmmss-fff")+".xml");
   Notice("正在复核、备份、逐项写入并回读，请勿断开…");
   session.Progress=(i,text)=>{
    started=true;
    BeginInvoke(new Action(()=>{if(busy)(i<edit.Length?cells[i,5]:a9Result[i-edit.Length]).Text="  "+text;}));
   };
   var result=await Task.Run(()=>session.Apply(current,goal,backup,persist));
   outcomes=result;
   if(session.Verified==null){
    string error=session.Error;
    Disconnect();
    throw new IOException(error);
   }
   current=session.Verified;permanent.Checked=false;
   if(!persist&&result.Count(x=>x=="回读一致")==1)condition.Text="写前状态 · 停机，无故障";
   if(single!=null)for(int i=0;i<edit.Length;i++)if(result[i]=="相同，跳过")
    result[i]=target==null?"未导入":target[i]==current[i]?"相同":"待配置";
   Notice((persist?"已请求永久保存，未验证断电保持。":"临时写入 "+result.Count(x=>x=="回读一致")+" 项。")+
    (goal.HasA9?"基础及已填 A9 项回读一致。":single!=null?"单项回读一致。":"10 项最终回读一致。")+"报告  "+Path.GetFileNameWithoutExtension(backup)+".txt");
  }catch(Exception ex){
   string stage=device!=null&&!string.IsNullOrEmpty(device.Stage)?"["+device.Stage+"] ":"";
   string detail=stage+ex.GetBaseException().Message;
   if(remote!=null&&!write&&channel!=null&&channel.MotorReady){
    current=null;device=null;session=null;permanent.Checked=false;
    condition.Text="MQTT 已连接 · 读取未完成";condition.ForeColor=green;
    Compare();
    string extra=ex is TimeoutException?"\nMQTT 已保持连接（累计收到上行 "+channel.MotorPackets+" 条"+(channel.MotorPackets>0?"，最近 "+channel.LastMotorRx:"")+"）。请检查站号、485 接线及上下行主题后重试读取。":"\nMQTT 仍保持连接，可核对后重新点击「读取实机配置」。";
    string msg=detail+extra;
    status.Text=msg.Replace("\n","  ");status.ForeColor=amber;
   }else{
    if(device!=null||channel!=null||serial!=null)Disconnect();
    string msg=detail+(write?(started?"\n请核对已写项，重新读取后再操作。":"\n写入前检查未完成，本次未写入。"):"");
    if(backup!=null&&File.Exists(backup))msg+="\n备份  "+backup;
    status.Text=msg.Replace("\n","  ");status.ForeColor=amber;
   }
  }finally{busy=false;Enabled=true;Compare(outcomes);}
 }
}
