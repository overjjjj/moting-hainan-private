using System;
using System.Globalization;
using System.IO;
using System.Text.RegularExpressions;

// C 厂定制固件。单位只定义寄存器换算，不代表现场允许范围或默认值。
sealed class A9Setting {
 public static readonly A9Setting[] All={
  new A9Setting("A9-00","低电流判断值","A",100),
  new A9Setting("A9-01","低电流连续运行延时","秒"),
  new A9Setting("A9-02","ER70 自动复位延时","秒"),
  new A9Setting("A9-03","高电流判断值","A",100),
  new A9Setting("A9-04","高电流连续运行延时","秒"),
  new A9Setting("A9-05","反转／正转各运行时间","秒"),
  new A9Setting("A9-06","正反转循环次数","次"),
  new A9Setting("A9-07","ER71 自动复位延时","秒")
 };
 public readonly string Code,Name,Unit;
 public readonly int Address;
 readonly int scale;
 public int Scale{get{return scale;}}
 A9Setting(string code,string name,string unit,int scale=1){
  Code=code;Name=name;Unit=unit;this.scale=scale;Address=Parameter.Address(code);
 }
 public static A9Setting Find(int address){
  return Array.Find(All,p=>p.Address==address);
 }
 public string Number(int raw){
  return ((decimal)raw/scale).ToString(scale==100?"0.00":"0",CultureInfo.InvariantCulture);
 }
 public string Format(int raw){return Number(raw)+" "+Unit;}
 public string Step{get{return Format(1);}}
 public override string ToString(){return Code+"   "+Name+"  ·  "+Step;}
 public bool TryRaw(string text,out int raw){
  raw=0;
  decimal value;
  text=text.Trim();
  if(!Regex.IsMatch(text,scale==100?@"^[0-9]+(\.[0-9]{1,2})?$":@"^[0-9]+$")||
     !decimal.TryParse(text,NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out value)||
     value>65535m/scale)return false;
  raw=(int)(value*scale);return true;
 }
}

class Parameter {
 // 交货验收表中的定制项，尚无固件倍率定义。常规和 RAM 地址均禁止写入。
 public static readonly string[] AcceptanceCodes={"A9-22","A9-28","A9-29","A9-24","F6-23"};
 public static bool AcceptanceOnly(int address){
  foreach(string code in AcceptanceCodes){
   int a=Address(code);
   if(address==a||address==Ram(a))return true;
  }
  return false;
 }
 readonly int station;
 readonly Func<byte[],byte[]> exchange;
 public Parameter(int id,Func<byte[],byte[]> io){station=id;exchange=io;}
 public static int Address(string text){
  var m=Regex.Match(text.Trim().ToUpperInvariant(),@"^([AFP][0-9A-F])-([0-9]{2})$");
  if(!m.Success||m.Groups[1].Value=="FF"||m.Groups[1].Value=="PF")throw new IOException("请按 A9-01、F0-10 或 P0-08 格式输入，FF 组不可用");
  string g=m.Groups[1].Value;
  if(g[0]=='P')g="F"+g[1];
  return Convert.ToInt32(g,16)*256+int.Parse(m.Groups[2].Value);
 }
 public static bool Allowed(int a){return (a>=0xa000&&a<=0xafff||a>=0xf000&&a<=0xfeff)&&(a&255)<=99;}
 public static int Ram(int a){
  if(!Allowed(a))throw new IOException("仅支持 A、F 组参数");
  return (a&4095)+(a>=0xf000?0:0x4000);
 }
 public static int Decode(byte[] q,byte[] r){
  if(r==null)throw new IOException("无设备回复");
  return Bus.Decode(q,r,q[1]==3&&r.Length==8);
 }
 public int Read(int a){
  if(!Allowed(a))throw new IOException("地址不在参数范围");
  var q=Bus.Frame(station,3,a,1);
  return Decode(q,exchange(q));
 }
 public int Save(int a,int previous,int value,bool persistent){
  if(AcceptanceOnly(a))throw new IOException("验收项定义待核实，仅允许读取原值");
  if(value<0||value>65535||!Allowed(a))throw new IOException("参数或数值超出范围");
  if(Read(a)!=previous)throw new IOException("原值已变化，请重新读取");
  var q=Bus.Frame(station,6,persistent?a:Ram(a),value);
  Decode(q,exchange(q));
  int actual=Read(a);
  if(actual!=value)throw new IOException("回读不一致，实际原值 "+actual);
  return actual;
 }
}
