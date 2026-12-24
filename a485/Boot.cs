using System;
using System.Reflection;
using System.Windows.Forms;
[assembly:AssemblyVersion("3.1.1.0")]
[assembly:AssemblyProduct("海南电机监控 · 变频器调试助手")]
class Boot {
 [STAThread] static void Main(string[] args){
  AppDomain.CurrentDomain.AssemblyResolve+=delegate(object sender,ResolveEventArgs e){
   if(new AssemblyName(e.Name).Name!="MQTTnet")return null;
   using(var s=Assembly.GetExecutingAssembly().GetManifestResourceStream("MQTTnet.dll")){
    using(var r=new System.IO.BinaryReader(s))return Assembly.Load(r.ReadBytes((int)s.Length));
   }
  };
  Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
#if MOTOR_REMOTE
  MotorGateway.Open();
#else
  if(Array.IndexOf(args,"--motor-mqtt")>=0){MotorGateway.Open();return;}
  if(Array.IndexOf(args,"--motor-serial")>=0||Array.IndexOf(args,"--motor-config")>=0){Application.Run(new MotorPage());return;}
  int profile=Array.IndexOf(args,"--g3")>=0?Desk.G3Profile:
   Array.IndexOf(args,"--original")>=0?Desk.PfcProfile:Array.IndexOf(args,"--isf")>=0?Desk.IsfWide:Desk.IsfStandard;
  Application.Run(new Desk(profile));
#endif
 }
}
