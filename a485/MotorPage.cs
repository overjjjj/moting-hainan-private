using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using System.Xml;

sealed partial class MotorPage:Form {
 MotorSession session;
 readonly Label[,] cells=new Label[10,6];
 readonly Label title,summary;
 readonly TextBox status;
 readonly Button apply;
 readonly string folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"HainanMotor","MotorBackups");
 readonly Color ink=Color.FromArgb(241,247,252),muted=Color.FromArgb(179,200,219),cyan=Color.FromArgb(84,206,255),
  amber=Color.FromArgb(255,202,105),green=Color.FromArgb(80,225,182),panel=Color.FromArgb(18,34,54);
 MotorConfig current,target;
 bool restoring;
 Label Caption(string text,int x,int y,int w,int h,int size,Color color){
  var label=new Label{Text=text,ForeColor=color,Bounds=new Rectangle(x,y,w,h),AutoEllipsis=true,
   TextAlign=ContentAlignment.MiddleLeft,Font=new Font("Microsoft YaHei UI",size,GraphicsUnit.Pixel)};
  Controls.Add(label);return label;
 }
 Button ActionButton(string text,int x,int width,Action action){
  var b=new Button{Text=text,Bounds=new Rectangle(x,79,width,36),FlatStyle=FlatStyle.Flat,
   BackColor=panel,ForeColor=ink,Font=new Font("Microsoft YaHei UI",14,GraphicsUnit.Pixel),Cursor=Cursors.Hand};
  b.Paint+=delegate(object sender,PaintEventArgs e){
   if(b.Enabled)return;
   e.Graphics.Clear(panel);
   TextRenderer.DrawText(e.Graphics,b.Text,b.Font,b.ClientRectangle,muted,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
  };
  b.FlatAppearance.BorderColor=Color.FromArgb(54,83,115);
  b.Click+=delegate{
   try{action();}
   catch(Exception ex){
    if(!(ex is IOException||ex is InvalidDataException||ex is UnauthorizedAccessException||ex is XmlException||ex is InvalidOperationException))throw;
    status.Text=ex.Message;status.ForeColor=amber;
   }
  };
  Controls.Add(b);return b;
 }
 public MotorPage(Connection gateway=null,int stationId=1,string portName=null,string baud=null,string format=null,bool autoConnect=false){
  remote=gateway;
  Text="电机配置  ·  C厂 ISF100B  ·  "+(remote!=null?"MQTT 远程":"实机单机");BackColor=Color.FromArgb(9,18,31);
  StartPosition=FormStartPosition.CenterScreen;AutoScaleMode=AutoScaleMode.None;AutoScroll=true;ClientSize=new Size(926,638);
  Caption("电机配置",22,9,128,38,24,ink);
  Caption(remote!=null?(remote.Tls?"ISF100B   /   MQTT TLS 远程配置":"ISF100B   /   MQTT 远程配置"):"C厂  ISF100B    /    实机单机 · RS485",155,12,420,34,16,amber);
  Caption("仅限单机独占，驱动器 ≤55 kW、第一电机、频率 0.01 Hz、时间 0.1 s。读取前请核对铭牌与通道。",23,45,876,24,14,muted);
  ActionButton("导入 XML",162,110,()=>Choose(false));
  ActionButton("导出基础 XML",282,138,Export);
  ActionButton("恢复备份",430,110,()=>Choose(true));
  apply=ActionButton("应用当前模板",715,188,delegate{});apply.BackColor=amber;apply.ForeColor=BackColor;
  title=Caption("",310,124,270,32,14,ink);
  summary=Caption("",582,124,321,32,15,amber);summary.TextAlign=ContentAlignment.MiddleRight;
  string[] headers={"参数","功能码","单位","实机值 / 原值","模板 / 验收目标","对比 / 结果"};
  int[] widths={184,114,86,150,150,197};
  int x=22;
  for(int col=0;col<headers.Length;col++){
   var h=Caption("  "+headers[col],x,162,widths[col],32,14,muted);h.BackColor=panel;
   for(int i=0;i<10;i++){
    var cell=Caption("",x,195+i*26,widths[col],25,15,ink);
    cell.BackColor=i%2==0?Color.FromArgb(13,27,44):panel;cells[i,col]=cell;
   }
   x+=widths[col];
  }
  status=new TextBox{Bounds=new Rectangle(22,587,881,39),ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,
   BorderStyle=BorderStyle.None,BackColor=BackColor,ForeColor=muted,Font=new Font("Microsoft YaHei UI",14,GraphicsUnit.Pixel)};
  Controls.Add(status);
  var location=new TextBox{Bounds=new Rectangle(22,632,690,26),ReadOnly=true,BorderStyle=BorderStyle.None,
   BackColor=BackColor,ForeColor=muted,Font=new Font("Microsoft YaHei UI",13,GraphicsUnit.Pixel),Text="备份及结果目录    "+folder};
  Controls.Add(location);
  SetupSerial();SetupAcceptance(widths);SetupA9();
  station.Value=stationId;
  if(remote==null&&portName!=null){
   if(ports.Items.Contains(portName))ports.SelectedItem=portName;
   speed.SelectedItem=baud;framing.SelectedItem=format;
   Notice("请核对站号、串口和铭牌，读取后可修改单项或对比模板。");
  }
  Compare();
  if(autoConnect&&remote!=null)Shown+=async delegate{if(channel==null&&!busy)await ToggleMqtt();};
 }
 void Notice(string text){status.Text=text;status.ForeColor=muted;}
 void Compare(string[] results=null){
  title.Text=target!=null?(restoring?"备份  ":"模板  ")+target.Name:current==null?"尚未读取":current.Name;
  int changes=0;
  for(int i=0;i<10;i++){
   var f=MotorConfig.Fields[i];bool different=current!=null&&target!=null&&current[i]!=target[i];
   if(different)changes++;
   string outcome=results!=null?results[i]:current==null?"待读取":target==null?"未导入":permanent.Checked?"待永久保存":different?"待配置":"相同";
   string[] row={f.Title,f.Code,f.Unit,current==null?"—":f.Format(current[i]),target==null?"—":f.Format(target[i]),outcome};
   for(int j=0;j<6;j++)cells[i,j].Text="  "+row[j];
   cells[i,4].ForeColor=different?amber:ink;
   cells[i,5].ForeColor=different||outcome.StartsWith("失败")?amber:target==null||current==null?muted:green;
  }
  CompareSerial(changes,results);
 }
 void Choose(bool backup){
  using(var dialog=new OpenFileDialog{Title=backup?"选择需要恢复的 XML 备份":"导入电机 XML",Filter="电机配置 (*.xml)|*.xml"}){
   if(backup&&Directory.Exists(folder))dialog.InitialDirectory=folder;
   if(dialog.ShowDialog(this)!=DialogResult.OK)return;
   target=null;restoring=false;FillA9(null);
   permanent.Checked=false;
   var config=MotorConfig.Load(dialog.FileName);
   target=config;restoring=backup;FillA9(config);ShowA9(config.A9Read);
   Notice("已校验 "+Path.GetFileName(dialog.FileName)+"，未写入参数");
  }
 }
 void Export(){
  if(current==null)throw new InvalidOperationException("请先读取设备");
  using(var dialog=new SaveFileDialog{Filter="电机配置 (*.xml)|*.xml",FileName="ISF100B-当前配置.xml"}){
   if(dialog.ShowDialog(this)!=DialogResult.OK)return;
   current.WithA9(null).Save(dialog.FileName,true);Notice("已导出基础 10 项实读值。导出含 A9 的模板请在 A9 页选择「导出目标 XML」。");
  }
 }
}
