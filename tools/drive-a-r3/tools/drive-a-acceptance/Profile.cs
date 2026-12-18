using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Xml;
using System.Xml.Linq;
using System.Collections.Generic;
using System.Globalization;
using Values = System.Collections.Generic.Dictionary<int,int>;

namespace Hainan {
static partial class Acceptance {
    internal const string Model="PFC25M-T7.5KW-RB";
    internal const string DefaultFile="A-7.5kW.xml";
    internal static readonly string Folder=AppDomain.CurrentDomain.BaseDirectory;
    internal static readonly CultureInfo Inv=CultureInfo.InvariantCulture;
    internal static void Require(bool ok,string reason) { if(!ok) throw new InvalidDataException(reason); }
    internal class Item {
        public readonly int Address,Factor;
        public readonly string Name,Key,Unit,Code;
        public readonly decimal Target;
        public bool Audit { get {return Factor<0;} }
        public Item(int a,string key,string name,string unit,int factor,decimal value) {
            Address=a; Name=name; Key=key; Unit=unit; Factor=factor; Target=value;
            Code=(a>>8).ToString("X2")+"-"+(a&255).ToString("D2");
        }
        public string Original {get{return Audit?Code:Code.Replace('F','P');}}
        public bool Frequency {get{return Unit=="Hz";}}
        public bool Pending {get{return Address==0xa91d||Address==0xa918||Address==0xf617;}}
        public int Scale(Values data) {
            if(Frequency){
                int resolution;
                if(!data.TryGetValue(0xf016,out resolution))return 0;
                return resolution==1?10:resolution==2?100:0;
            }
            if(Factor!=0)return Math.Abs(Factor);
            int k;
            return data.TryGetValue(0xf013,out k)&&k>=0&&k<=2?new[]{1,10,100}[k]:0;
        }
        public string Value(Values data) {
            if(!data.ContainsKey(Address))return "未采集";
            if(Scale(data)==0||Pending)return "待核对";
            return (Frequency?"≈ ":"")+Display((decimal)data[Address]/Scale(data));
        }
        public string Display(decimal v) {
            if(Unit=="开关")return v==1?"1 开启":v==0?"0 关闭":"未知 "+v;
            return v.ToString("0.##",Inv)+" "+Unit;
        }
        public string Result(Values data) {
            if(!data.ContainsKey(Address))return "待采集";
            if(Address==0xf617)return "含义及倍率待核";
            if(Pending)return "秒数倍率待核";
            if(Frequency&&Scale(data)==0)return "缺有效分辨率";
            if(Frequency&&Target*Scale(data)%1!=0)return "目标精度不符";
            if(Scale(data)==0)return "缺 F0-19 时间单位";
            return (Audit||Frequency?"推算 · ":"")+(data[Address]==Scale(data)*Target?"一致":"差异");
        }
    }
    // RAM actions are restricted to the first ten addresses, independent of XML.
    internal static readonly Item[] Items={
        new Item(0xf008,"PresetFrequency","预置频率","Hz",100,70),
        new Item(0xf00a,"MaxFrequency","最大频率","Hz",100,100),
        new Item(0xf00c,"UpperFrequency","上限频率","Hz",100,100),
        new Item(0xf011,"AccelerationTime","加速时间 1","s",0,10),
        new Item(0xf012,"DecelerationTime","减速时间 1","s",0,20),
        new Item(0xf101,"RatedPower","电机额定功率","kW",10,7.5m),
        new Item(0xf102,"RatedVoltage","电机额定电压","V",1,380),
        new Item(0xf103,"RatedCurrent","电机额定电流","A",100,12),
        new Item(0xf104,"RatedFrequency","电机额定频率","Hz",100,93.33m),
        new Item(0xf105,"RatedSpeed","电机额定转速","rpm",1,2800),
        new Item(0xa916,"A9-22","空载检测电流百分比","%",-10,42),
        new Item(0xa91c,"A9-28","上电自启动","开关",-1,1),
        new Item(0xa91d,"A9-29","上电自启动延时","s",-1,5),
        new Item(0xa918,"A9-24","空载检测自动恢复时间","s",-1,600),
        new Item(0xf617,"F6-23","过流失速电流（验收单）","%",-1,150)
    };
    internal static readonly int[] Core=Items.Take(10).Select(i=>i.Address).ToArray();
    internal static readonly int[] Guards={0x3000,0x8000,0xf002,0xf100,0xf00b,0xf00d,0xf00e,0xf013,0xa91c,0xf016};
    internal static readonly int[] All=Guards.Concat(Items.Select(i=>i.Address)).Distinct().ToArray();
    internal static void Shape(XElement parent,string attrs,params string[] children) {
        Require(parent!=null && String.Join(",",parent.Attributes().Select(a=>a.Name.ToString()))==attrs
            && parent.Elements().Select(e=>e.Name.ToString()).OrderBy(s=>s).SequenceEqual(children.OrderBy(s=>s))
            && (!children.Any()||!parent.Nodes().OfType<XText>().Any(t=>t.Value.Trim()!="")),"XML 字段缺失、重复或含额外内容");
    }
    internal static decimal[] Load(string file) {
        XDocument doc;
        using(var reader=XmlReader.Create(file,new XmlReaderSettings{DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=32768}))
            doc=XDocument.Load(reader);
        XElement root=doc.Root;
        Require(root.Name=="MotorConfig"&&(string)root.Attribute("version")=="1.0","不支持的 XML 格式");
        Shape(root,"version","Manufacturer","InverterModel","MotorName","Motor","Operation","AuditOnly");
        foreach(string key in new[]{"Manufacturer","InverterModel","MotorName"}) Shape(root.Element(key),"");
        Require((string)root.Element("Manufacturer")=="A厂"&&(string)root.Element("InverterModel")==Model,"模板厂商或型号不匹配");
        var values=new List<decimal>();
        foreach(var group in Items.GroupBy(i=>i.Audit?"AuditOnly":i.Address>=0xf100?"Motor":"Operation")){
            XElement block=root.Element(group.Key);
            Shape(block,"",group.Select(i=>i.Key).ToArray());
            foreach(Item i in group){
                XElement node=block.Element(i.Key);
                Shape(node,"unit");
                decimal value=0;
                Require((string)node.Attribute("unit")==i.Unit && decimal.TryParse(node.Value,NumberStyles.AllowDecimalPoint,Inv,out value)
                    && value==i.Target,i.Code+" 单位或数值与 20261016 验收单不符");
                values.Add(value);
            }
        }
        return values.ToArray();
    }
    internal static Values Targets(Values data,decimal[] profile) {
        Require(profile!=null&&profile.SequenceEqual(Items.Select(i=>i.Target)),"请导入本机型的验收 XML");
        Require(data.ContainsKey(0xf016)&&data[0xf016]==2,"仅允许模拟 0.01 Hz 模板。0.1 Hz 不能精确表示 93.33 Hz");
        Require(Guards.Concat(Core).All(data.ContainsKey),"整组预读不完整");
        Require(data[0x3000]==3&&data[0x8000]==0&&data[0xf002]==0&&data[0xa91c]==0,"需要停机、无故障、面板控制、上电自启关闭");
        Require(data[0xf100]==2&&data[0xf101]==75,"电机类型或功率需要现场核实");
        Require(data[0xf00b]==0&&data[0xf00d]==0&&data[0xf00e]<=7000,"上限来源、偏置或下限频率需要核实");
        Require(data[0xf013]<=2,"F0-19 时间单位无效");
        Require(data[0xf00a]>=500 && data[0xf00a]<=50000 && data[0xf00c]<=data[0xf00a] && data[0xf00e]<=data[0xf00c]
            && data[0xf008]<=data[0xf00a]&&data[0xf104]<=data[0xf00a]&&data[0xf104]>0&&data[0xf103]>0
            && data[0xf102]>0&&data[0xf102]<=2000&&data[0xf105]>0&&data[0xf011]<=65000&&data[0xf012]<=65000,"预读值越界，需核对机型及倍率");
        var goal=new Values();
        for(int n=0;n<10;n++) goal.Add(Core[n],(int)(profile[n]*Items[n].Scale(data)));
        return goal;
    }
    internal static int[] Plan(Values data,Values goal) {
        // Raise the ceiling first or lower it after dependent settings.
        var order=new List<int>{0xf101,0xf102,0xf103,0xf104,0xf105,0xf008,0xf011,0xf012};
        if(goal[0xf00c]>data[0xf00c])order.Insert(0,0xf00c);else order.Add(0xf00c);
        if(goal[0xf00a]>data[0xf00a])order.Insert(0,0xf00a);else order.Add(0xf00a);
        return order.Where(a=>goal[a]!=data[a]).ToArray();
    }
    internal static string Csv(Values data,string source,Review review=null) {
        var sb=new StringBuilder("来源,验收单,功能码,读取地址,参数,目标,原值,换算参考,判定,操作范围,有效次数,最后有效时间（北京时间）\r\n");
        foreach(Item i in Items)
            sb.AppendLine(String.Join(",",source,i.Original,i.Code,i.Address.ToString("X4")+"H",i.Name,i.Display(i.Target),
                data.ContainsKey(i.Address)?data[i.Address].ToString():"",i.Value(data),i.Result(data),source.StartsWith("模拟")||source=="本地模拟"?"仅模拟":"只读",
                review==null?",":review.Record(i.Address)));
        foreach(int a in Guards.Except(Items.Select(i=>i.Address)))
            sb.AppendLine(source+",,,"+a.ToString("X4")+"H,"+(a==0xf016?"候选频率分辨率":a==0xf013?"时间单位":"校验项")+",,"+(data.ContainsKey(a)?data[a].ToString():"")+",,,只读,"+(review==null?",":review.Record(a)));
        return sb.ToString();
    }
    internal static string Save(Values data,string source,Review review=null) {
        string dir=Path.Combine(Folder,"记录");
        Directory.CreateDirectory(dir);
        string file=Path.Combine(dir,DateTime.Now.ToString("yyyyMMdd-HHmmss-fff")+"-"+source+".csv");
        using(var stream=new FileStream(file,FileMode.CreateNew,FileAccess.Write))
        using(var writer=new StreamWriter(stream,new UTF8Encoding(true)))writer.Write(Csv(data,source,review));
        return file;
    }
}
}
