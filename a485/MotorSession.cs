using System;
using System.IO;
using System.Linq;
using System.Text;

sealed class MotorSession {
 readonly Parameter parameters;
 readonly MotorDevice device;
 public string Error{get;private set;}
 public MotorConfig Verified{get;private set;}
 string name="模拟电机 5.5 kW";
 public bool Running;
 public Action<int,string> Progress=delegate{};
 internal static Bus SimulatedMotor(){
  var bus=new Bus(1,null){Isf=true,Parameters=true};
  var seed=new Parameter(1,bus.Respond);
  int[] initial={55,380,1100,5000,1450,5000,5000,5000,30,35};
  for(int i=0;i<initial.Length;i++)seed.Save(MotorConfig.Fields[i].Address,0,initial[i],false);
  return bus;
 }
 public MotorSession():this(SimulatedMotor().Respond){}
 internal MotorSession(Func<byte[],byte[]> memory){parameters=new Parameter(1,memory);}
 public MotorSession(MotorDevice connection){device=connection;}
 public MotorConfig Read(bool includeA9=false){
  if(device!=null)return device.Read(includeA9);
  return new MotorConfig(name,MotorConfig.Fields.Select(f=>parameters.Read(f.Address)).ToArray());
 }
 public string[] Apply(MotorConfig before,MotorConfig target,string backup,bool persistent=false){
  Error="";Verified=null;
  if(Running)throw new InvalidOperationException("模拟电机运行中，请先切换至停机");
  if(target.HasA9&&(persistent||device==null))throw new InvalidOperationException("A9 目标仅支持实机临时 RAM，请取消永久保存");
  var fields=target.HasA9?MotorConfig.AllFields:MotorConfig.Fields;
  var indices=Enumerable.Range(0,fields.Length).Where(target.Has).ToArray();
  foreach(int i in indices)if(!before.Has(i))throw new InvalidOperationException(fields[i].Code+" 缺少实读值，未写入");
  var current=device==null?Read():device.ReadForWrite(target);
  if(before.Name!=current.Name||indices.Any(i=>!current.Has(i)||before[i]!=current[i]))throw new InvalidOperationException("设备或参数已变化，请重新读取并核对");
  if(device==null&&persistent)throw new InvalidOperationException("离线模拟不支持永久保存");
  var result=Enumerable.Range(0,fields.Length).Select(i=>!target.Has(i)?"未填写，跳过":!persistent&&before[i]==target[i]?"相同，跳过":"未执行").ToArray();
  if(!persistent&&indices.All(i=>before[i]==target[i])){Verified=current;return result;}
  current.BackupFor(target).Save(backup,false);
  using(var file=new FileStream(Path.ChangeExtension(backup,"txt"),FileMode.CreateNew,FileAccess.Write))
  using(var writer=new StreamWriter(file,Encoding.UTF8)){
   writer.AutoFlush=true;
   writer.WriteLine("ISF100B "+(device==null?"离线模拟":persistent?"单机永久写入，仅核对即时回读":"单机临时写入 RAM")+"    "+DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));
   writer.WriteLine(before.Name+" → "+target.Name+"\r\n备份  "+backup);
   foreach(int i in indices)writer.WriteLine(fields[i].Code+"  "+fields[i].Title+"  "+fields[i].Format(before[i])+" → "+fields[i].Format(target[i])+" "+fields[i].Unit);
   Execute(before,target,persistent,result,writer);
   writer.WriteLine(Error==""?"配置完成":"已停止  "+Error);
   foreach(int i in indices)writer.WriteLine(fields[i].Code+"  "+result[i]);
  }
  return result;
 }
 void Execute(MotorConfig before,MotorConfig target,bool persistent,string[] result,StreamWriter writer){
  var fields=target.HasA9?MotorConfig.AllFields:MotorConfig.Fields;
  // 上调先放宽最大、上限频率，下调先降低预置、额定频率。
  int[] order={6,7,5,3,0,1,2,4,8,9};
  var changes=order.Where(i=>target[i]>before[i]).Concat(order.Reverse().Where(i=>target[i]<before[i]));
  if(target.HasA9)changes=changes.Concat(Enumerable.Range(MotorConfig.Fields.Length,A9Setting.All.Length)
   .Where(i=>target.Has(i)&&target[i]!=before[i]));
  // RAM 已相同不代表 EEPROM 已保存。永久模式需明确确认写入整组。
  if(persistent)changes=changes.Concat(order.Where(i=>before[i]==target[i]));
  int step=0,total=changes.Count();
  foreach(int i in changes){
   string label=(++step)+"/"+total+" "+fields[i].Code;
   Progress(i,label);
   var clock=System.Diagnostics.Stopwatch.StartNew();
   writer.WriteLine("准备配置 "+label);
   try{
    if(device==null)parameters.Save(fields[i].Address,before[i],target[i],false);
    else device.Save(i,before[i],target,persistent,step==1);
    result[i]="回读一致";
   }catch(Exception ex){
    bool beforeWrite=device!=null&&device.Stage!="写入应答"&&device.Stage!="写后回读";
    result[i]=beforeWrite?"未写入":"失败，需复核";
    Error=label+" "+(device==null?"":device.Stage+" ")+result[i]+"  "+ex.Message;return;
   }finally{
    writer.WriteLine(fields[i].Code+" "+result[i]+"  "+clock.ElapsedMilliseconds+" ms");
    Progress(i,result[i]);
   }
  }
  if(device==null){name=target.Name;return;}
  try{
   var final=total==1&&!persistent&&!target.HasA9?device.VerifySingle():device.ReadForWrite(target);
   for(int i=0;i<fields.Length;i++)if(target.Has(i)&&(!final.Has(i)||final[i]!=target[i])){
    result[i]="失败，需复核";Error+=" "+fields[i].Code+(final.Has(i)?" 最终原值 "+final[i]:" 最终回读无效");
   }
   if(Error=="")Verified=final;
  }catch(Exception ex){
   string done=string.Join("、",fields.Where((f,i)=>result[i]=="回读一致").Select(f=>f.Code));
   Error=done+" 已回读一致。整组复核未完成（"+device.Stage+"）"+ex.Message+"。请重新读取，勿重复写入。";
  }
 }
}
