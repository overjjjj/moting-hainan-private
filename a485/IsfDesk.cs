using System;
using System.Drawing;
using System.Windows.Forms;

static class IsfControl {
 public enum Stage { Check,Sending,Acknowledged }
 public static bool Permitted(int op,int[] x){
  if(x==null)return false;
  if(op==6||op==7)return true;
  if(x[1]!=0)return false;
  return op==1?x[0]==3:op==0&&(x[0]==1||x[0]==3);
 }
 public static string Result(int op,int[] x){
  if(x[1]!=0)return "已应答，回读 "+Readout.State(x[0])+"，"+Readout.Fault(x[1],true);
  if(op==7)return "已应答，故障已复位";
  if(op==0)return "已收到给定应答，实际给定请核对面板";
  if(op==1&&x[0]==1)return "已应答，回读为正转运行";
  if(op==6&&x[0]==3)return "已应答，回读为停机";
  return "已应答，回读为"+Readout.State(x[0])+"，尚未确认"+(op==6?"停机":"正转");
 }
 public static string Failure(Stage stage){
  if(stage==Stage.Check)return "写前核对未通过，未发送写入";
  if(stage==Stage.Sending)return "未确认写入应答，结果未知，未重发";
  return "已收到写入应答，回读失败，请核对面板";
 }
 // The dashboard never requests two words. Ignore only a complete, validated
 // voltage report; leave all other frames to the active request's decoder.
 public static bool VoltageReport(byte[] b,int station){
  if(b==null||(b.Length!=9&&b.Length!=10)||b[0]!=station||b[1]!=3)return false;
  try{Bus.Words(Bus.Frame(station,3,0x1002,2),b,b.Length==10);return true;}
  catch(System.IO.IOException){return false;}
 }
}

partial class Desk {
 const string IsfVersion="R7.1";
 Label authorization,mqttInfo,mqttAccess;
 string controlResult="";
 void ArrangeDesk(){
  Text="海南变频器调试助手 "+IsfVersion+"    /    "+model.Text;
  if(isf)lastC=model.SelectedIndex;
  int selected=isf?2:g3?1:0;
  for(int i=0;i<factories.Length;i++){
   factories[i].BackColor=i==selected?cyan:line;factories[i].ForeColor=i==selected?bg:white;
   factories[i].TabStop=true;
  }
  controls.Visible=!g3;g3Panel.Visible=g3;
  paramButton.Text=g3?"参数查询":"参数读写";
  trendLeft.Text=g3?"━ 母线  (左)":"━ 频率  (左)";
  note.ForeColor=amber;
  string[] names=g3?new[]{"驱动状态","母线电压","有效电流","输出电压","电机温度","报警信息","IGBT 温度"}:
   new[]{"驱动状态","运行频率","输出电流","输出电压",isf?"运行转速":"驱动器温度","故障信息","母线电压"};
  string[] codes=g3?new[]{"2820","2830","2835","2836","2832","2821","2833"}:
   new[]{"3000","1001","1004","1003",isf?"1007":"100C","8000","1002"};
  int[] widths={144,154,154,146,142,185,151};
  int left=18;
  foreach(int i in new[]{0,1,2,3,4,6,5}){
   var box=metric[i].Parent;
   box.Visible=isf||g3||i!=6;
   if(!box.Visible)continue;
   int width=isf||g3?widths[i]:179;
   box.SetBounds(left,160,width,85);
   metricNames[i].Text=names[i]+"   "+codes[i];
   metricNames[i].Width=metric[i].Width=width-18;
   left+=width+(isf||g3?8:10);
  }
  reportButton.Text=isf?"1 号远程监测":"C厂远程监测";
  reportButton.SetBounds(isf?926:916,12,isf?108:100,35);
  multiButton.SetBounds(664,12,84,35);
  motorButton.SetBounds(isf?754:740,12,80,35);
  paramButton.SetBounds(isf?840:870,12,isf?80:144,35);
  remote.SetBounds(isf?1040:1024,12,isf?104:117,35);
  enable.Visible=false;
  authorization.Visible=false;
  target.Enabled=!isf;
  foreach(var b in new[]{multiButton,motorButton,paramButton,remote,reportButton,connect,refresh,start,halt,reset,set})b.TabStop=true;
  if(isf){
   multiButton.BackColor=green;multiButton.ForeColor=bg;
   motorButton.BackColor=paramButton.BackColor=line;
   reportButton.BackColor=remote.BackColor=line;
   motorButton.ForeColor=paramButton.ForeColor=reportButton.ForeColor=remote.ForeColor=white;
  }else{
   motorButton.BackColor=remote.BackColor=cyan;paramButton.BackColor=amber;reportButton.BackColor=green;
   motorButton.ForeColor=paramButton.ForeColor=remote.ForeColor=reportButton.ForeColor=bg;
  }
 }
 void IsfButtons(bool on){
  bool channel=!online||local!=null&&local.Connected&&local.ControlWrites;
  bool ready=on&&valid&&channel;
  if(online){
   mqttInfo.Text=on?"当前远程通道\n"+(channel?"可授权控制":"仅监测"):"远程连接\n等待配置";
   mqttAccess.Text=on?endpoint:"连接前请核对服务器与独立上下行主题。\n公共与专用 MQTT 均支持监测与控制。";
  }
  bool armed=ready;
  enable.Visible=false;
  authorization.Visible=false;
  bool ctl=!commandBusy&&queuedOp<0;
  start.Enabled=armed&&ctl&&IsfControl.Permitted(1,values);
  halt.Enabled=armed&&ctl&&IsfControl.Permitted(6,values);
  reset.Enabled=armed&&ctl&&IsfControl.Permitted(7,values);
  target.Enabled=armed&&IsfControl.Permitted(0,values);
  set.Enabled=target.Enabled&&ctl;
  connect.Text=on?"断开连接":busy?"通信中…":online?"配置远程连接":"连接并采集";
  head.Text=(online?"MQTT":"RS-485")+"  /  "+id.Text+" 号  ·  "+
   (!on?"未连接":!valid?(missed>0?"读数无效":"等待回读"):armed?"允许控制":"采集中");
  head.ForeColor=armed?amber:valid?green:muted;
  if(!on){
   session.Text=online?"MQTT 未连接":"串口未打开";
   feedback.Text="设备尚未回读";feedback.ForeColor=muted;
  }
  if(!on)note.Text="连接并回读后即可直接远程控制。\n如需修改参数，可直接打开顶部「参数读写」。";
  else if(!channel)note.Text="当前连接仅监测，请核对独立上下行主题。";
  else if(!valid)note.Text=missed>0?"读数无效，等待重新回读。":"等待状态与故障回读，控制暂时锁定。";
  else if(values[1]!=0)note.Text="当前有故障，禁止启动和设置给定，可先点击「故障复位」。\n"+Readout.Fault(values[1],true);
  else if(!IsfControl.Permitted(0,values))note.Text="当前状态为"+Readout.State(values[0])+"，仅支持减速停机。";
  else note.Text="给定为相对百分比，请核对控制模式和基准。\n"+(values[0]==1?"正在正转运行，可直接点击减速停机。":"启动前请核对当前给定。");
  note.ForeColor=valid&&values[1]!=0?red:muted;
  if(!on&&missed>0){feedback.Text="通信中断  ·  请重新连接";feedback.ForeColor=red;}
 }
 void IsfSuccess(int op,int[] x){
  if(op>=0){
   controlResult="上次操作  "+DateTime.Now.ToString("HH:mm:ss")+"    "+ActionName(op)+"    "+IsfControl.Result(op,x);
   Add("回读",controlResult);
  }
  status.Text=controlResult==""?"母线电压按厂家示例换算，频率、电流、输出电压和转速显示寄存器原值。":controlResult;
 }
 void IsfFailure(int op,IsfControl.Stage stage,string detail){
  if(op>=0){
   controlResult="上次操作  "+DateTime.Now.ToString("HH:mm:ss")+"    "+ActionName(op)+"    "+IsfControl.Failure(stage);
   Add("失败",controlResult);
  }
  status.Text=(op>=0?controlResult:"采集连续失败 "+missed+" 次")+"    "+detail;
 }
}
