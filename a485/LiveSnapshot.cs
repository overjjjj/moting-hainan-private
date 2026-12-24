using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Globalization;
class LiveSnapshot {
 readonly Queue<string> rows=new Queue<string>();
 readonly string file;
 public LiveSnapshot():this(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"HainanMotor","isf301.json")){}
 internal LiveSnapshot(string path){file=path;}
 public bool Save(int[] v,DateTime stamp){
  if(v!=null){
   if(v.Length!=9||v.Any(x=>x<0||x>65535))return false;
   rows.Enqueue("["+new DateTimeOffset(stamp).ToUnixTimeMilliseconds().ToString(CultureInfo.InvariantCulture)+","+string.Join(",",new[]{v[1],v[2],v[0],v[3],v[6],v[7],v[8]})+"]");
   if(rows.Count>60)rows.Dequeue();
  }
  try{
   Directory.CreateDirectory(Path.GetDirectoryName(file));
   var tmp=file+"."+System.Diagnostics.Process.GetCurrentProcess().Id+".tmp";
   File.WriteAllText(tmp,"{\"active\":"+(v!=null?"true":"false")+",\"rows\":["+string.Join(",",rows)+"]}");
   if(File.Exists(file))File.Replace(tmp,file,null);else File.Move(tmp,file);
   return true;
  }catch(IOException){return false;}catch(UnauthorizedAccessException){return false;}
 }
}
