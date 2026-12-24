using System;
using System.IO;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
class Radio {
 public int? Signal;
 public double? Lat,Lon;
 public string Area,Cell;
 public long SignalAt,CellAt,FixAt;
 public int Messages;
 public bool Active;
 static readonly Regex fields=new Regex(@"(?:^|[\s;|])\+?(CSQ|GPSINFO|GPS)\s*[:=]\s*([^;\r\n|]+)",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
 static readonly Regex cell=new Regex(@"^(?:(?:lac|tac)\s*[:=]\s*)?(?:0x)?([a-f0-9]{1,6})\s*,\s*(?:cellid\s*[:=]\s*)?(?:0x)?([a-f0-9]{1,8})$",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
 static readonly Regex atEcho=new Regex(@"@DTU:|^\s*(?:OK|(?:\+CME\s+)?ERROR)\s*$",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
 public static bool IsText(byte[] b){
  if(b==null||b.Length==0||b.Length>512)return false;
  foreach(byte x in b)if((x<32&&x!=9&&x!=10&&x!=13)||x>126)return false;
  return true;
 }
 public static bool Tagged(byte[] b){
  return IsText(b)&&fields.IsMatch(Encoding.ASCII.GetString(b));
 }
 public static bool IsAtFrame(byte[] b){
  return Tagged(b)||(IsText(b)&&atEcho.IsMatch(Encoding.ASCII.GetString(b)));
 }
 public bool Read(byte[] b){
  if(!Tagged(b))return false;
  long now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
  foreach(Match m in fields.Matches(Encoding.ASCII.GetString(b))){
   string key=m.Groups[1].Value.ToUpperInvariant(),s=m.Groups[2].Value.Trim();
   if(key=="CSQ"){
    int n;SignalAt=now;
    Signal=int.TryParse(s.Split(',')[0],out n)&&n>=0&&n<=31?(int?)n:null;
   }else if(key=="GPS"){
    var c=cell.Match(s);CellAt=now;
    Area=c.Success?c.Groups[1].Value.ToUpperInvariant():null;
    Cell=c.Success?c.Groups[2].Value.ToUpperInvariant():null;
   }else{
    FixAt=now;Lat=Lon=null;
    var a=s.Split(',');double y,x;
    if(a.Length>=2&&double.TryParse(a[0],NumberStyles.Float,CultureInfo.InvariantCulture,out y)
      &&double.TryParse(a[1],NumberStyles.Float,CultureInfo.InvariantCulture,out x)
      &&Math.Abs(y)<=90&&Math.Abs(x)<=180&&(x!=0||y!=0)){Lat=y;Lon=x;}
   }
  }
  Messages++;return true;
 }
 public string SignalText {get{return Signal.HasValue?Signal+" / 31":"未获取";}}
 public string CellText {get{return Area==null?"未获取":Area+" / "+Cell;}}
 public string FixText {get{return Lat.HasValue?string.Format(CultureInfo.InvariantCulture,"{0:F6}, {1:F6}",Lat,Lon):Area!=null?"仅基站编号，坐标待解析":"未获取";}}
 public bool Save(bool active){
  Active=active;
  var file=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"HainanMotor","radio301.json");
  try{
   Directory.CreateDirectory(Path.GetDirectoryName(file));
   var tmp=file+"."+System.Diagnostics.Process.GetCurrentProcess().Id+".tmp";
   File.WriteAllText(tmp,new JavaScriptSerializer().Serialize(this));
   if(File.Exists(file))File.Replace(tmp,file,null);else File.Move(tmp,file);
   return true;
  }catch(IOException){return false;}catch(UnauthorizedAccessException){return false;}
 }
}
