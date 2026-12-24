using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

partial class Link {
 internal bool AtAllowed {
  get{return cfg.Up!=cfg.Down&&new[]{cfg.Up,cfg.Down}.All(t=>!string.IsNullOrWhiteSpace(t)&&!t.Contains("#")&&!t.Contains("+"));}
 }
 internal string ReadModule(string kind,string pin,Radio target=null){
  if(!AtAllowed||!Connected)throw new IOException("请先连接 MQTT 并填写独立上下行主题");
  if(kind!="GPS"&&kind!="GPSINFO"&&kind!="CSQ")throw new IOException("仅允许模块查询");
  if(string.IsNullOrEmpty(pin)||pin.Length>64||pin.Any(c=>c<'!'||c>'~'||c==':'))throw new IOException("管理密码格式无效");
  var answer=new TaskCompletionSource<string>();
  var bytes=Encoding.ASCII.GetBytes("@DTU:"+pin+":"+kind+"\r\n");
  Func<byte[],bool> previous=null;
  Func<byte[],bool> receive=b=>{
   if(b.Length==0)return true;
   if(!Radio.IsText(b))return Mixed==null&&Report==null;
   string text=Encoding.ASCII.GetString(b);
   if(text.IndexOf("@DTU:",StringComparison.OrdinalIgnoreCase)>=0)return true;
   if(Regex.IsMatch(text,@"^\s*(?:\+CME\s+)?ERROR\b",RegexOptions.IgnoreCase)){
    answer.TrySetResult("未获取");
    return true;
   }
   if(!Regex.IsMatch(text,@"(?:^|[\s;|])\+?("+kind+@")\s*[:=]",RegexOptions.IgnoreCase)){
    if(previous!=null&&Radio.Tagged(b))previous(b);
    return true;
   }
   var r=new Radio();
   if(r.Read(b)){
    if(target!=null)target.Read(b);
    if(previous!=null)previous(b);
    answer.TrySetResult(kind=="CSQ"?r.SignalText:kind=="GPS"?r.CellText:r.FixText);
   }
   return true;
  };
  previous=Interlocked.Exchange(ref RadioMessage,receive);
  try{
   Publish(client,cfg.Down,bytes);
   if(!answer.Task.Wait(cfg.Timeout))throw new TimeoutException();
   return answer.Task.Result;
  }finally{Interlocked.Exchange(ref RadioMessage,previous);Array.Clear(bytes,0,bytes.Length);}
 }
}
