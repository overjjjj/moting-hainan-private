using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
partial class Desk {
 internal static void ShowModuleDialog(Form owner,Link session,string endpoint,string downTopic,Radio target,Action onUpdate){
  bool ready=session!=null&&session.Connected&&session.AtAllowed;
  var info=target??new Radio();
  Func<int,bool,Font> font=(sz,bold)=>new Font("Microsoft YaHei UI",sz,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel);
  Func<Control,string,int,int,int,int,int,Color,bool,Label> lbl=(p,t,x,y,w,h,sz,c,bold)=>{
   var ctl=new Label{Text=t,Font=font(sz,bold),ForeColor=c,TextAlign=ContentAlignment.MiddleLeft,Bounds=new Rectangle(x,y,w,h)};
   p.Controls.Add(ctl);return ctl;
  };
  Func<Control,string,int,int,int,Color,Action,Button> btn=(p,t,x,y,w,c,fn)=>{
   var b=new Button{Text=t,FlatStyle=FlatStyle.Flat,BackColor=c,ForeColor=c==cyan||c==green||c==amber?bg:white,Cursor=Cursors.Hand,TabStop=false,Font=font(14,true),Bounds=new Rectangle(x,y,w,35)};
   b.Paint+=delegate(object sender,PaintEventArgs e){
    if(b.Enabled)return;
    e.Graphics.Clear(C("21354A"));
    TextRenderer.DrawText(e.Graphics,b.Text,b.Font,b.ClientRectangle,muted,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
   };
   b.FlatAppearance.BorderSize=0;b.Click+=delegate{fn();};p.Controls.Add(b);return b;
  };
  using(var w=new Form{Text="TAS-KS-301  /  MQTT 读取 4G 与 GPS 信息",ClientSize=new Size(714,490),StartPosition=FormStartPosition.CenterParent,
   BackColor=bg,AutoScaleMode=AutoScaleMode.None,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false}){
   lbl(w,"4G 与 GPS 读取",24,12,230,40,22,white,true);
   lbl(w,ready?"已连接  ·  "+endpoint:"未连接可查询的 MQTT 通道",258,12,432,40,15,ready?green:amber,true);
   lbl(w,ready?"下行主题："+downTopic+"  ·  直接点击「一键读取全部」或单项查询（默认密码 0000）":
    "请先连接 MQTT 并填写上行与独立下行主题（支持公共或专用 MQTT）。",24,55,666,44,14,muted,false);
   lbl(w,"模块指令密码",24,110,126,32,15,white,false);
   var secret=new TextBox{Text="0000",MaxLength=64,Enabled=ready,Font=font(16,false),BackColor=panel,ForeColor=white,Bounds=new Rectangle(154,111,184,30)};
   w.Controls.Add(secret);
   var note=lbl(w,ready?"就绪：可直接点击「一键读取全部」或单项读取 4G 信号、基站和经纬度。":"当前未连接 MQTT 查询通道，请连接并填写独立上下行主题后再读取。",24,424,666,48,14,amber,false);
   var keys=new[]{"CSQ","GPS","GPSINFO"};
   var names=new[]{"查询 4G 信号","查询基站编号","查询经纬度"};
   var initial=new[]{info.Signal.HasValue?info.SignalText:"等待查询",info.Area!=null?info.CellText:"等待查询",info.Lat.HasValue?info.FixText:"等待查询"};
   var outputs=new Label[3];
   var buttons=new Button[3];
   bool sending=false;
   Button resetPin=null,readAll=null,mapBtn=null;
   Action refresh=()=>{
    bool can=ready&&!sending&&secret.TextLength>0&&session!=null&&session.Connected;
    if(resetPin!=null)resetPin.Enabled=ready&&!sending;
    if(readAll!=null)readAll.Enabled=can;
    if(mapBtn!=null)mapBtn.Enabled=!sending;
    foreach(var b in buttons)if(b!=null)b.Enabled=can;
   };
   Func<int,Task<bool>> queryOne=async j=>{
    string input=secret.Text.Trim();
    outputs[j].Text="等待模块回复…";
    try{
     string answer=await Task.Run(()=>session.ReadModule(keys[j],input,info));
     outputs[j].Text=answer+"    "+DateTime.Now.ToString("HH:mm:ss");
     if(onUpdate!=null)onUpdate();
     return true;
    }catch(TimeoutException){
     outputs[j].Text="未收到对应回复";
     note.Text=keys[j]+" 已超时，未重发。请确认模块在线、上下行主题及指令密码。";
     return false;
    }catch(Exception ex){
     outputs[j].Text="未完成";
     note.Text=ex.GetBaseException().Message;
     return false;
    }
   };
   resetPin=btn(w,"默认 0000",350,108,118,line,()=>{secret.Text="0000";});
   readAll=btn(w,"一键读取全部",480,108,210,green,async ()=>{
    if(sending||!ready||session==null||!session.Connected)return;
    sending=true;secret.Enabled=false;refresh();
    int ok=0;
    try{
     note.Text="正在依次读取 4G 信号、基站编号与经纬度…";
     for(int i=0;i<3;i++){
      if(session==null||!session.Connected){note.Text="MQTT 连接已断开。";break;}
      if(await queryOne(i))ok++;
     }
     if(ok==3)note.Text="已完成全部读取（4G 信号 / 基站 / 经纬度），可点击「查看定位地图」。";
     else if(ok>0)note.Text="已完成 "+ok+" / 3 项读取，其余项未收到回复或暂无定位。";
    }finally{sending=false;secret.Enabled=ready;refresh();}
   });
   for(int i=0;i<3;i++){
    int j=i,y=176+64*i;
    outputs[i]=lbl(w,initial[i],250,y-3,440,42,16,white,true);
    buttons[i]=btn(w,names[i]+"  "+keys[i],24,y,212,cyan,async ()=>{
     if(sending||!ready||session==null||!session.Connected)return;
     sending=true;secret.Enabled=false;refresh();
     note.Text="正在查询 "+keys[j]+"，超时不重发。";
     try{
      if(await queryOne(j))note.Text="收到 "+keys[j]+" 回复，时间为本机接收时间。";
     }finally{sending=false;secret.Enabled=ready;refresh();}
    });
   }
   mapBtn=btn(w,"查看定位地图",24,376,212,line,()=>{
    using(var map=new RadioMap(info,()=>session!=null&&session.Connected))map.ShowDialog(w);
   });
   lbl(w,"支持公共与专用 MQTT 直接读取，单发不自动重发。",250,376,440,35,14,muted,false);
   secret.TextChanged+=delegate{refresh();};refresh();
   w.FormClosing+=delegate(object sender,FormClosingEventArgs e){if(sending)e.Cancel=true;};
   w.ShowDialog(owner);
  }
 }
 class RadioMap:Form {
  public class Shape {public string name{get;set;}public double[] center{get;set;}public string path{get;set;}}
  public class Land {public Shape[] regions{get;set;}}
  readonly Bitmap baseMap=new Bitmap(620,520);
  readonly Timer pulse=new Timer{Interval=1000};
  readonly Radio info;
  readonly Func<bool> connected;
  public RadioMap(Radio r,Func<bool> online){
   info=r;connected=online;
   ClientSize=new Size(956,552);Text="V3.0.1   /   海南岛定位与 4G 信号";BackColor=bg;DoubleBuffered=true;
   FormBorderStyle=FormBorderStyle.FixedDialog;MaximizeBox=false;StartPosition=FormStartPosition.CenterParent;
   using(var reader=new StreamReader(typeof(Desk).Assembly.GetManifestResourceStream("island.js")))
   using(var g=Graphics.FromImage(baseMap))
   using(var border=new Pen(Color.FromArgb(59,134,170),1))
   using(var fill=new SolidBrush(Color.FromArgb(12,61,90)))
   using(var f=new Font("Microsoft YaHei UI",12,GraphicsUnit.Pixel)){
    var text=reader.ReadToEnd();
    var map=new JavaScriptSerializer().Deserialize<Land>(text.Substring(text.IndexOf('{')).Trim().TrimEnd(';'));
    g.SmoothingMode=SmoothingMode.AntiAlias;g.Clear(panel);g.TranslateTransform(-140,0);
    foreach(var s in map.regions){
     using(var path=new GraphicsPath()){
      foreach(var ring in s.path.Split('Z')){
       var pts=Regex.Matches(ring,@"[ML]([\d.]+),([\d.]+)").Cast<Match>().Select(m=>new PointF(float.Parse(m.Groups[1].Value,CultureInfo.InvariantCulture),float.Parse(m.Groups[2].Value,CultureInfo.InvariantCulture))).ToArray();
       if(pts.Length>=3)path.AddPolygon(pts);
      }
      g.FillPath(fill,path);g.DrawPath(border,path);
     }
    }
    foreach(var s in map.regions)g.DrawString(s.name.Substring(0,2),f,Brushes.LightBlue,(float)s.center[0]-12,(float)s.center[1]-7);
   }
   pulse.Tick+=delegate{Invalidate();};pulse.Start();
  }
  protected override void Dispose(bool disposing){if(disposing){pulse.Dispose();baseMap.Dispose();}base.Dispose(disposing);}
  static string Stamp(long t){return t==0?"尚未收到":DateTimeOffset.FromUnixTimeMilliseconds(t).LocalDateTime.ToString("MM-dd HH:mm:ss");}
  protected override void OnPaint(PaintEventArgs e){
   base.OnPaint(e);var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;
   g.DrawImageUnscaled(baseMap,16,16);
   bool online=connected();
   string label=info.Lat.HasValue?"坐标超出海南岛视图":"等待有效坐标";
   if(info.Lat.HasValue){
    double sy=450/(20.16353-18.143554);
    float x=(float)(326+(info.Lon.Value-(108.591082+111.071327)/2)*sy*.945),y=(float)(49+(20.16353-info.Lat.Value)*sy);
    if(x>=26&&x<=626&&y>=26&&y<=526){
     label="●  最近收到的位置";
     g.FillEllipse(Brushes.White,x-10,y-10,20,20);
     g.FillEllipse(online?Brushes.OrangeRed:Brushes.Gray,x-7,y-7,14,14);
    }
   }
   using(var h=new Font("Microsoft YaHei UI",19,FontStyle.Bold,GraphicsUnit.Pixel))
   using(var f=new Font("Microsoft YaHei UI",14,GraphicsUnit.Pixel)){
    g.DrawString("海南岛  /  GCJ-02",f,Brushes.LightBlue,32,31);
    g.DrawString(label,f,Brushes.Orange,32,501);
    g.DrawString(online?"4G 模块 · 已订阅":"未连接 · 仅供参考",h,Brushes.White,662,32);
    string[] titles={"4G 信号  CSQ","区域码 / 小区编号","纬度 / 经度"};
    string[] values={info.SignalText,info.CellText,info.FixText};
    long[] stamps={info.SignalAt,info.CellAt,info.FixAt};
    for(int i=0;i<3;i++){
     int y=93+i*116;
     g.DrawString(titles[i],f,Brushes.LightBlue,662,y);
     g.DrawString(values[i],h,Brushes.Turquoise,662,y+26);
     g.DrawString("接收  "+Stamp(stamps[i]),f,Brushes.Silver,662,y+58);
    }
    g.DrawString("时间为本机接收时间，非定位时间。\n基站位置仅供参考，不能用于精确找机。\n底图来源  阿里云 DataV",f,Brushes.LightBlue,662,459);
   }
  }
 }
}
