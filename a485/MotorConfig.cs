using System;
using System.IO;
using System.Linq;
using System.Xml;
using System.Xml.Linq;
using System.Globalization;

sealed class MotorConfig {
 public sealed class Field {
  public readonly string Key,Title,Unit,Code;
  public readonly int Address,Scale,Min,Max;
  public Field(string key,string title,string unit,string code,int scale,int min,int max){
   Key=key;Title=title;Unit=unit;Code=code;Address=Parameter.Address(code);Scale=scale;Min=min;Max=max;
  }
  public string Format(int raw){return ((decimal)raw/Scale).ToString("0.##",CultureInfo.InvariantCulture);}
  public int Parse(XElement node){
   decimal n;
   if(node.HasElements||node.Attributes().Count()!=1||(string)node.Attribute("unit")!=Unit||
      !decimal.TryParse(node.Value.Trim(),NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out n)||
      node.Value.Trim().Length>20||n>Max||n*Scale<Min||n*Scale>Max||decimal.Truncate(n*Scale)!=n*Scale)
    throw new InvalidDataException(Title+" 应为 "+Format(Min)+" 至 "+Format(Max)+" "+Unit+"，步长 "+Format(1));
   return (int)(n*Scale);
  }
 }
 // 模板适用范围：驱动器 ≤55 kW，F0-19=1，频率分辨率 0.01 Hz。
 public static readonly Field[] Fields={
  new Field("RatedPower","额定功率","kW","F1-01",10,1,550),
  new Field("RatedVoltage","额定电压","V","F1-02",1,1,2000),
  new Field("RatedCurrent","额定电流","A","F1-03",100,1,65535),
  new Field("RatedFrequency","额定频率","Hz","F1-04",100,1,60000),
  new Field("RatedSpeed","额定转速","rpm","F1-05",1,1,65535),
  new Field("PresetFrequency","预置频率","Hz","F0-08",100,0,60000),
  new Field("MaxFrequency","最大频率","Hz","F0-10",100,5000,60000),
  new Field("UpperFrequency","上限频率","Hz","F0-12",100,0,60000),
  new Field("AccelerationTime","加速时间","s","F0-17",10,0,65535),
  new Field("DecelerationTime","减速时间","s","F0-18",10,0,65535)
 };
 public static readonly Field[] AllFields=Fields.Concat(A9Setting.All.Select(f=>
  new Field(f.Code,f.Name,f.Unit,f.Code,f.Scale,0,65535))).ToArray();
 public readonly string Name;
 readonly int[] raw;
 readonly int?[] a9;
 public bool A9Read{get{return a9!=null;}}
 public bool HasA9{get{return a9!=null&&a9.Any(n=>n.HasValue);}}
 public bool Has(int i){return i<Fields.Length||a9!=null&&a9[i-Fields.Length].HasValue;}
 public int this[int i]{get{
  if(i<Fields.Length)return raw[i];
  if(!Has(i))throw new InvalidOperationException(AllFields[i].Code+" 没有有效读数或目标值");
  return a9[i-Fields.Length].Value;
 }}
 public MotorConfig WithA9(int?[] values){return new MotorConfig(Name,raw,values);}
 public MotorConfig BackupFor(MotorConfig goal){
  if(!goal.HasA9)return WithA9(null);
  return WithA9(A9Setting.All.Select((f,j)=>{
   int i=Fields.Length+j;
   return goal.Has(i)&&this[i]!=goal[i]?(int?)this[i]:null;
  }).ToArray());
 }
 public MotorConfig SingleChange(int index,int value){
  var values=(int[])raw.Clone();
  values[index]=value;
  return new MotorConfig("单项 RAM "+Fields[index].Code,values);
 }
 public MotorConfig(string name,int[] values):this(name,values,null){}
 MotorConfig(string name,int[] values,int?[] extra){
  if(string.IsNullOrWhiteSpace(name)||name.Length>100||name.Any(char.IsControl))throw new InvalidDataException("电机名称无效");
  if(values.Length!=Fields.Length)throw new InvalidDataException("配置项不完整");
  for(int i=0;i<values.Length;i++)
   if(values[i]<Fields[i].Min||values[i]>Fields[i].Max)throw new InvalidDataException(Fields[i].Title+" 超出范围");
  if(values[3]>values[6]||values[5]>values[7]||values[7]>values[6])
   throw new InvalidDataException("额定频率不得超过最大频率，且预置频率 ≤ 上限频率 ≤ 最大频率");
  if(extra!=null){
   if(extra.Length!=A9Setting.All.Length||extra.Any(n=>n<0||n>65535))throw new InvalidDataException("A9 原值超出范围");
   a9=(int?[])extra.Clone();
  }
  Name=name;raw=(int[])values.Clone();
 }
 static void Children(XElement parent,params string[] keys){
  if(parent==null||parent.Elements().Count()!=keys.Length||keys.Any(k=>parent.Element(k)==null)||
     parent.Nodes().OfType<XText>().Any(t=>!string.IsNullOrWhiteSpace(t.Value)))
   throw new InvalidDataException("XML 中存在缺失、重复或未知的配置项");
 }
 public static MotorConfig Load(string path){
  using(var input=File.OpenRead(path))return LoadXml(input);
 }
 public static MotorConfig Hainan(){
  using(var input=typeof(MotorConfig).Assembly.GetManifestResourceStream("Hainan.xml")){
   if(input==null)throw new InvalidDataException("缺少内置海南模板，请手动导入 XML");
   return LoadXml(input);
  }
 }
 static MotorConfig LoadXml(Stream input){
  XElement root;
  using(var reader=XmlReader.Create(input,new XmlReaderSettings{DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=65536}))
   root=XElement.Load(reader);
  string version=(string)root.Attribute("version");
  if(root.Name!="MotorConfig"||(version!="1.0"&&version!="1.1")||root.Attributes().Count()!=1)
   throw new InvalidDataException("仅支持 MotorConfig 1.0 或 1.1");
  var extra=root.Element("A9");
  if(version=="1.1"&&extra!=null)Children(root,"Manufacturer","InverterModel","MotorName","Motor","Operation","A9");
  else Children(root,"Manufacturer","InverterModel","MotorName","Motor","Operation");
  if(root.Elements().Any(x=>x.HasAttributes)||new[]{"Manufacturer","InverterModel","MotorName"}.Any(k=>root.Element(k).HasElements)||
     (string)root.Element("Manufacturer")!="C厂"||(string)root.Element("InverterModel")!="ISF100B")
   throw new InvalidDataException("仅支持 C厂 ISF100B 标准模板");
  var motor=root.Element("Motor");var operation=root.Element("Operation");
  Children(motor,Fields.Take(5).Select(f=>f.Key).ToArray());
  Children(operation,Fields.Skip(5).Select(f=>f.Key).ToArray());
  var config=new MotorConfig(root.Element("MotorName").Value.Trim(),
   Fields.Select((f,i)=>f.Parse((i<5?motor:operation).Element(f.Key))).ToArray());
  if(extra==null)return config;
  if(extra.Nodes().OfType<XText>().Any(t=>!string.IsNullOrWhiteSpace(t.Value)))
   throw new InvalidDataException("A9 组只允许按功能码填写目标值");
  var targets=new int?[A9Setting.All.Length];
  foreach(var node in extra.Elements()){
   int j=Array.FindIndex(A9Setting.All,f=>node.Name==f.Code);
   if(j<0||extra.Elements(node.Name).Count()!=1||node.HasElements||node.Attributes().Count()!=1||
      (string)node.Attribute("unit")!=A9Setting.All[j].Unit)
    throw new InvalidDataException("A9 参数未知、重复或单位不符  "+node.Name);
   if(string.IsNullOrWhiteSpace(node.Value))continue;
   int n;
   if(!A9Setting.All[j].TryRaw(node.Value,out n))throw new InvalidDataException(node.Name+" 数值或精度无效");
   targets[j]=n;
  }
  return config.WithA9(targets);
 }
 public void Save(string path,bool overwrite,bool includeSlots=false){
  var nodes=Fields.Select((f,i)=>new XElement(f.Key,new XAttribute("unit",f.Unit),f.Format(raw[i]))).ToArray();
  var root=new XElement("MotorConfig",new XAttribute("version",includeSlots||HasA9?"1.1":"1.0"),new XElement("Manufacturer","C厂"),
   new XElement("InverterModel","ISF100B"),new XElement("MotorName",Name),
   new XElement("Motor",nodes.Take(5)),new XElement("Operation",nodes.Skip(5)));
  if(includeSlots||HasA9){
   var group=new XElement("A9");
   for(int j=0;j<A9Setting.All.Length;j++){
    var f=A9Setting.All[j];int i=Fields.Length+j;
    if(includeSlots||Has(i))group.Add(new XElement(f.Code,new XAttribute("unit",f.Unit),Has(i)?f.Number(this[i]):null));
   }
   root.Add(group);
  }
  using(var output=new FileStream(path,overwrite?FileMode.Create:FileMode.CreateNew,FileAccess.Write))root.Save(output);
 }
}
