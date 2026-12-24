using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using System.Xml.Linq;

sealed class MqttHistory {
 static readonly string FilePath=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"HainanMotor","mqtt-history.xml");
 public string Host="",User="",Up="",Down="";
 public int Port=1883;
 public bool Tls;
 public List<string> Hosts=new List<string>();
 public static MqttHistory Load(){
  try{
   if(!File.Exists(FilePath))return null;
   var doc=XDocument.Load(FilePath);
   var r=doc.Root;
   if(r==null)return null;
   var h=new MqttHistory{
    Host=(string)r.Attribute("host")??"",
    User=(string)r.Attribute("user")??"",
    Up=(string)r.Attribute("up")??"",
    Down=(string)r.Attribute("down")??"",
    Tls=string.Equals((string)r.Attribute("tls"),"true",StringComparison.OrdinalIgnoreCase)
   };
   int p;if(int.TryParse((string)r.Attribute("port"),out p)&&p>=1&&p<=65535)h.Port=p;
   foreach(var e in r.Elements("host")){
    var v=(e.Value??"").Trim();
    if(v!=""&&!h.Hosts.Contains(v))h.Hosts.Add(v);
   }
   if(h.Host!=""&&!h.Hosts.Contains(h.Host))h.Hosts.Insert(0,h.Host);
   return h;
  }catch{return null;}
 }
 public static void Save(Connection c){
  if(c==null||string.IsNullOrWhiteSpace(c.Host))return;
  try{
   var prev=Load()??new MqttHistory();
   string host=c.Host.Trim();
   var hosts=new List<string>{host};
   foreach(var x in prev.Hosts)if(!string.Equals(x,host,StringComparison.OrdinalIgnoreCase)&&hosts.Count<10)hosts.Add(x);
   Directory.CreateDirectory(Path.GetDirectoryName(FilePath));
   var root=new XElement("mqtt",
    new XAttribute("host",host),
    new XAttribute("port",c.Port),
    new XAttribute("tls",c.Tls?"true":"false"),
    new XAttribute("user",c.User??""),
    new XAttribute("up",c.Up??""),
    new XAttribute("down",c.Down??""),
    hosts.Select(x=>new XElement("host",x)));
   new XDocument(root).Save(FilePath);
  }catch{}
 }
 public static void AttachHosts(TextBox box){
  var h=Load();
  if(h==null||h.Hosts.Count==0)return;
  var src=new AutoCompleteStringCollection();
  src.AddRange(h.Hosts.ToArray());
  box.AutoCompleteMode=AutoCompleteMode.SuggestAppend;
  box.AutoCompleteSource=AutoCompleteSource.CustomSource;
  box.AutoCompleteCustomSource=src;
 }
}
