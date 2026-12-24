using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Windows.Forms;

sealed partial class MotorPage {
 Panel a9Box;
 Button baseTab,a9Tab,a9Apply;
 Control[] baseRows;
 readonly Label[] a9Read=new Label[A9Setting.All.Length],a9Result=new Label[A9Setting.All.Length];
 readonly TextBox[] a9Input=new TextBox[A9Setting.All.Length];
 readonly Button[] a9Single=new Button[A9Setting.All.Length];
 bool loadingA9;
 void SetupA9(){
  baseRows=Controls.Cast<Control>().Where(c=>c.Top>=218&&c.Top<643).ToArray();
  baseTab=ActionButton("基础 / 旧验收",22,120,()=>ShowA9(false));
  a9Tab=ActionButton("A9 参数 · 8 项",150,148,()=>ShowA9(true));
  foreach(var b in new[]{baseTab,a9Tab}){b.Top=179;b.Height=32;}
  a9Box=new Panel{Bounds=new Rectangle(22,218,881,421),BackColor=panel};
  Controls.Add(a9Box);
  string[] names={"功能码","参数名称","步长","实机值","目标值","对比 / 结果","单项 RAM"};
  int[] x={0,90,293,385,503,624,780,881};
  for(int j=0;j<names.Length;j++)A9Label(names[j],x[j],0,x[j+1]-x[j],32,muted);
  for(int j=0;j<a9Input.Length;j++){
   int k=j,y=32+j*39;
   var f=A9Setting.All[j];
   A9Label(f.Code,x[0],y,90,38,cyan);
   A9Label(f.Name,x[1],y,203,38,ink);
   A9Label(f.Step,x[2],y,92,38,muted);
   a9Read[j]=A9Label("—",x[3],y,118,38,ink);
   a9Result[j]=A9Label("",x[5],y,156,38,muted);
   var input=a9Input[j]=new TextBox{Bounds=new Rectangle(x[4]+8,y+6,102,28),Font=new Font("Microsoft YaHei UI",15,GraphicsUnit.Pixel),
    BackColor=BackColor,ForeColor=ink,BorderStyle=BorderStyle.FixedSingle,AccessibleName=f.Code+" 目标值 "+f.Unit};
   a9Box.Controls.Add(input);
   input.TextChanged+=delegate{if(!loadingA9)Compare();};
   var btn=a9Single[j]=A9Button("修改",788,y+3,83);
   btn.Click+=async delegate{if(btn.Enabled&&!busy)await DeviceAction(true,A9Goal(current,k));};
  }
  A9Label("按 A、秒、次填写。留空跳过，填写 0 将按零处理。",0,345,455,36,amber);
  A9Label("仅临时 RAM。导出目标含基础 10 项与已填的 A9 项。",0,381,480,36,muted);
  A9Button("清空目标",482,362,100).Click+=delegate{FillA9(null);};
  A9Button("导出目标 XML",592,362,132).Click+=delegate{ExportTargets();};
  a9Apply=A9Button("仅应用 A9",734,362,137);
  a9Apply.BackColor=cyan;a9Apply.ForeColor=BackColor;
  a9Apply.Click+=async delegate{if(a9Apply.Enabled&&!busy)await DeviceAction(true,A9Goal(current));};
  ShowA9(false);
 }
 Label A9Label(string text,int x,int y,int w,int h,Color color){
  var label=Caption("  "+text,x,y,w,h,14,color);
  if(y>=32&&y<344)label.BackColor=((y-32)/39)%2==0?Color.FromArgb(13,27,44):panel;
  a9Box.Controls.Add(label);return label;
 }
 Button A9Button(string text,int x,int y,int width){
  var b=ActionButton(text,x,width,delegate{});
  b.Top=y;b.Height=32;a9Box.Controls.Add(b);return b;
 }
 void ShowA9(bool show){
  CancelEdit();
  if(show)permanent.Checked=false;
  permanent.Visible=!show;
  foreach(var c in baseRows)c.Visible=!show;
  readExtra.Visible=!show;a9Box.Visible=show;
  baseTab.BackColor=show?panel:cyan;baseTab.ForeColor=show?ink:BackColor;
  a9Tab.BackColor=show?cyan:panel;a9Tab.ForeColor=show?BackColor:ink;
 }
 void FillA9(MotorConfig config){
  loadingA9=true;
  for(int j=0;j<a9Input.Length;j++){
   int i=MotorConfig.Fields.Length+j;
   a9Input[j].Text=config!=null&&config.Has(i)?A9Setting.All[j].Number(config[i]):"";
  }
  loadingA9=false;Compare();
 }
 MotorConfig A9Goal(MotorConfig basis,int single=-1){
  if(basis==null)throw new InvalidOperationException("请先读取实机或导入基础模板");
  var raw=new int?[a9Input.Length];
  for(int j=0;j<raw.Length;j++){
   if(single>=0&&single!=j||string.IsNullOrWhiteSpace(a9Input[j].Text))continue;
   var f=A9Setting.All[j];int value;
   if(!f.TryRaw(a9Input[j].Text,out value))throw new InvalidDataException(f.Code+" 目标值无效，步长 "+f.Step);
   raw[j]=value;
  }
  return basis.WithA9(raw);
 }
 void ExportTargets(){
  try{
   var goal=A9Goal(target??current);
   using(var dialog=new SaveFileDialog{Title="导出基础 10 项与 A9 目标  ·  "+goal.Name,Filter="电机配置 (*.xml)|*.xml",FileName="ISF100B-目标配置.xml"}){
    if(dialog.ShowDialog(this)!=DialogResult.OK)return;
    goal.Save(dialog.FileName,true,true);Notice("已导出 "+goal.Name+" 和已填 A9 目标。空项不会写入。");
   }
  }catch(Exception ex){Notice("导出失败  "+ex.Message);status.ForeColor=amber;}
 }
 void CompareA9(bool canWrite,int baseChanges,string[] results){
  if(a9Box==null)return;
  int count=0,changes=0;bool ok=true,ready=true;
  for(int j=0;j<a9Input.Length;j++){
   int i=MotorConfig.Fields.Length+j;
   var f=A9Setting.All[j];string input=a9Input[j].Text;
   bool has=current!=null&&current.Has(i),filled=!string.IsNullOrWhiteSpace(input);
   bool absent=current!=null&&current.A9Read&&!has;
   a9Read[j].Text="  "+(has?f.Format(current[i]):absent?"无效地址":"待读取");
   a9Read[j].ForeColor=absent?amber:ink;
   int raw;bool valid=f.TryRaw(input,out raw);
   bool diff=filled&&valid&&has&&raw!=current[i];
   if(filled){count++;ok&=valid;ready&=has;}
   if(diff)changes++;
   string info=!filled?"留空，跳过":!valid?"格式或精度错误":!has?"不可写，需实读":diff?"待配置":"相同，跳过";
   if(results!=null&&i<results.Length&&results[i]=="回读一致"&&filled&&valid&&has&&!diff)info=results[i];
   a9Result[j].Text="  "+info;a9Result[j].ForeColor=!filled?muted:valid&&has&&!diff?green:amber;
   a9Single[j].Enabled=canWrite&&!permanent.Checked&&diff;
  }
  a9Tab.Text=count==0?"A9 参数 · 8 项":"A9 已填 "+count+" / 8";
  permanent.Enabled=count==0||permanent.Checked;
  hainanBtn.Enabled=!busy&&!permanent.Checked&&ok;
  a9Apply.Enabled=canWrite&&!permanent.Checked&&ok&&ready&&changes>0;
  if(count==0)return;
  summary.Text=!ok?"A9 输入有误，请核对格式和精度":permanent.Checked?"A9 仅支持 RAM，请取消永久保存":
   !ready?"A9 已填 "+count+" 项，需读取有效原值":"基础差异 "+baseChanges+" 项   ·   A9 差异 "+changes+" 项";
  apply.Text=target==null?"应用 A9 · 临时 RAM":restoring?"恢复备份 · 临时 RAM":"应用模板及 A9 · RAM";
  apply.Enabled=canWrite&&!permanent.Checked&&ok&&ready&&baseChanges+changes>0;
 }
}
