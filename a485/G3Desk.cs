using System;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Windows.Forms;

// BBF-G3SV Modbus V1.20, sections 4.2–4.5. These are not F-group addresses.
static class G3 {
 public static int ParameterAddress(string code){
  var m=Regex.Match(code.Trim().ToUpperInvariant(),@"^P([SUAB])([0-9]{2,3})$");
  if(m.Success){
   int group="SUAB".IndexOf(m.Groups[1].Value),n=int.Parse(m.Groups[2].Value);
   if(n<(group<2?128:256))return new[]{0x2000,0x2080,0x2100,0x2200}[group]+n;
  }
  throw new IOException("请输入 PS00–127、PU00–127、PA00–255 或 PB00–255");
 }
 public static bool Alarmed(int status){return (status&128)!=0;}
 public static string Alarm(int status,int word){
  if(!Alarmed(status))return "无报警";
  string category=word>>8==0?"通用":word>>8==1?"轴控":"未知";
  return category+"  0x"+word.ToString("X4");
 }
 public static string Display(int address,int value){
  switch(address){
   case 0x2820:return (Alarmed(value)?"有报警":"无报警")+" · "+((value&1)==1?"已检零":"未检零");
   case 0x2821:return "需配合同轮 2820 的报警位判断";
   case 0x2830:case 0x2836:return (value/10m).ToString("F1")+" V";
   case 0x2835:return (value/10m).ToString("F1")+" A";
   case 0x2832:case 0x2833:return value+" °";
   default:return null;
  }
 }
}

partial class Desk {
 Panel g3Panel;
 Label g3Zero,g3Speed,g3Words;
 void SetupG3(){
  g3Panel=Box(756,257,386,232);
  L(g3Panel,"伺服诊断",16,8,130,34,18,white,true);
  L(g3Panel,"G3   /   只读",250,8,120,34,15,cyan,true);
  L(g3Panel,"零点检测",16,49,137,29,15,muted);
  L(g3Panel,"状态 / 报警字",16,83,137,29,15,muted);
  L(g3Panel,"转速原值  2810",16,117,145,29,15,muted);
  g3Zero=L(g3Panel,"—",165,49,207,29,16,white,true);
  g3Words=L(g3Panel,"—",165,83,207,29,16,white,true);
  g3Speed=L(g3Panel,"—",165,117,207,29,16,white,true);
  L(g3Panel,"转速按接收顺序显示两个十六进制字。\n核对 PC72 字序后再换算。",16,158,355,58,14,amber);
 }
 void ClearG3(){g3Zero.Text=g3Words.Text=g3Speed.Text="—";}
 void G3Buttons(bool on){
  enable.Enabled=start.Enabled=halt.Enabled=set.Enabled=target.Enabled=false;
  connect.Text=busy?"采集中…":on?"断开连接":online?"配置远程连接":"连接并采集";
  head.Text=(online?"MQTT":"RS-485")+" · "+id.Text+" 号 · "+(!on?"未连接":valid?"采集中":"待读取");
  head.ForeColor=valid?green:muted;
 }
 void DisplayG3(int[] x){
  bool alarm=G3.Alarmed(x[0]);
  metric[0].Text=alarm?"有报警":"无报警";
  metric[5].Text=G3.Alarm(x[0],x[1]);
  metric[0].ForeColor=metric[5].ForeColor=alarm?red:green;
  metric[1].Text=G3.Display(0x2830,x[2]);
  metric[2].Text=G3.Display(0x2835,x[3]);
  metric[3].Text=G3.Display(0x2836,x[4]);
  metric[4].Text=G3.Display(0x2832,x[5]);
  metric[6].Text=G3.Display(0x2833,x[6]);
  g3Zero.Text=(x[0]&1)==1?"已完成":"未完成";
  g3Words.Text=x[0].ToString("X4")+"  /  "+x[1].ToString("X4");
  g3Speed.Text=x[7].ToString("X4")+"  "+x[8].ToString("X4");
  var prev=history.LastOrDefault();
  if(alarm&&(prev==null||!G3.Alarmed(prev[0])||prev[1]!=x[1]))Add("异常",metric[5].Text);
  history.Add(x);
  Add("采集","G3 状态 / 报警 / 母线 / 电流 / 输出电压 / 电机温度 / IGBT 温度 / 转速双字（原值） "+string.Join("  ",x));
  status.Text=alarm?"G3 报警   "+metric[5].Text+"   请核对驱动器面板。":"G3   本轮无报警。零点检测和报警位不表示电机运行状态。";
 }
}
