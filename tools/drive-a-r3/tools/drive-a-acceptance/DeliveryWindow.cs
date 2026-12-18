using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Drawing;
using System.Windows.Forms;
using System.Threading;
using System.Threading.Tasks;
using Values = System.Collections.Generic.Dictionary<int,int>;

namespace Hainan {
static partial class Acceptance {
    sealed class DeliveryWindow:Form {
        static readonly Color Bg=Color.FromArgb(9,19,33),PanelColor=Color.FromArgb(19,35,54),
            Border=Color.FromArgb(39,60,82),Cyan=Color.FromArgb(87,210,255),Good=Color.FromArgb(84,232,192),
            Ink=Color.FromArgb(231,242,252),Muted=Color.FromArgb(166,191,214),Amber=Color.FromArgb(255,206,111);
        readonly DataGridView table=new DataGridView();
        readonly ComboBox mode=new ComboBox(),storage=new ComboBox();
        readonly CheckBox freq=new CheckBox();
        readonly Label title=new Label(),status=new Label(),summary=new Label(),hint=new Label();
        readonly Button scan=new Button(),apply=new Button(),choose=new Button(),stop=new Button(),xml=new Button(),export=new Button();
        TestLink sim=new TestLink();
        string capture="";
        string recordedFault="";
        readonly ToolTip tips=new ToolTip();
        Values before=new Values();
        decimal[] template;
        Delivery last;
        CancellationTokenSource cancel;
        bool busy,ready,shared,paint,complete;
        bool decelOnly;
        readonly Button readDecel=new Button();
        string stamp="未读取",logFile="";
        bool Virtual{get{return mode.SelectedIndex>0;}}
        bool FrequencyOk{get{return mode.SelectedIndex==1||freq.Checked;}}
        bool Permanent{get{return storage.SelectedIndex==1;}}
        static Control ButtonStyle(Button b,string label,int width,Color color){
            b.Text=label;b.Size=new Size(width,34);b.Margin=new Padding(0,4,9,4);
            b.ForeColor=color==Border?Ink:Bg;b.BackColor=color;b.FlatStyle=FlatStyle.Flat;
            b.FlatAppearance.BorderSize=0;b.Cursor=Cursors.Hand;b.Font=new Font("Microsoft YaHei UI",9,FontStyle.Bold);return b;
        }
        static Control Option(ComboBox c,int width,params string[] labels){
            c.DropDownStyle=ComboBoxStyle.DropDownList;c.Items.AddRange(labels);c.SelectedIndex=0;
            c.Margin=new Padding(0,8,10,4);c.Width=width;c.FlatStyle=FlatStyle.Flat;return c;
        }
        static Label Info(Label c,Color color,int size){
            c.AutoSize=false;c.Dock=DockStyle.Fill;c.TextAlign=ContentAlignment.MiddleLeft;
            c.Font=new Font("Microsoft YaHei UI",size);c.ForeColor=color;return c;
        }
        static FlowLayoutPanel Line(){
            return new FlowLayoutPanel{Dock=DockStyle.Fill,WrapContents=false,Margin=Padding.Empty,AutoScroll=true};
        }
        public DeliveryWindow(){
            Text="海南电机监控   /   A 厂调试助手   /   交货验收 15 项   ·   F0-18 台架单次版";
            AutoScaleMode=AutoScaleMode.None;BackColor=Bg;ForeColor=Ink;Font=new Font("Microsoft YaHei UI",9.5f);
            StartPosition=FormStartPosition.CenterScreen;
            var screen=Screen.FromPoint(Cursor.Position).WorkingArea;
            ClientSize=new Size(Math.Min(1200,screen.Width-24),Math.Min(744,screen.Height-52));
            MinimumSize=new Size(884,544);
            var layout=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=1,RowCount=7,Padding=new Padding(16,8,16,10)};
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
            foreach(int h in new[]{38,46,30,0,31,46,38})layout.RowStyles.Add(h==0?new RowStyle(SizeType.Percent,100):new RowStyle(SizeType.Absolute,h));
            Controls.Add(layout);
            layout.Controls.Add(Info(title,Ink,13),0,0);
            var top=Line();layout.Controls.Add(top,0,1);
            top.Controls.Add(Option(mode,160,"实机串口 · COM7","本地模拟","实测副本模拟"));
            top.Controls.Add(ButtonStyle(readDecel,"单项读取 F0-18",145,Cyan));
            top.Controls.Add(ButtonStyle(scan,"一键读取 15 项",142,Border));
            top.Controls.Add(ButtonStyle(stop,"停止",68,Amber));
            top.Controls.Add(ButtonStyle(xml,"导入验收 XML",126,Border));
            top.Controls.Add(ButtonStyle(export,"导出对照表",112,Border));
            var folder=new Button();top.Controls.Add(ButtonStyle(folder,"操作记录",104,Border));
            folder.Click+=delegate{try{System.Diagnostics.Process.Start("explorer.exe","\""+Records()+"\"");}catch(Exception ex){status.Text=ex.Message;}};
            layout.Controls.Add(Info(summary,Cyan,10),0,2);
            table.Dock=DockStyle.Fill;table.Margin=Padding.Empty;
            table.AllowUserToAddRows=table.AllowUserToDeleteRows=table.AllowUserToResizeRows=false;
            table.RowHeadersVisible=false;table.MultiSelect=false;table.BackgroundColor=PanelColor;table.BorderStyle=BorderStyle.None;
            table.AutoSizeColumnsMode=DataGridViewAutoSizeColumnsMode.Fill;table.EnableHeadersVisualStyles=false;
            table.ColumnHeadersHeightSizeMode=DataGridViewColumnHeadersHeightSizeMode.DisableResizing;table.ColumnHeadersHeight=32;
            table.ColumnHeadersDefaultCellStyle.BackColor=Border;table.ColumnHeadersDefaultCellStyle.ForeColor=Ink;
            table.ColumnHeadersDefaultCellStyle.Alignment=DataGridViewContentAlignment.MiddleCenter;
            table.CellBorderStyle=DataGridViewCellBorderStyle.SingleHorizontal;table.GridColor=Border;
            table.DefaultCellStyle.ForeColor=Ink;table.DefaultCellStyle.BackColor=PanelColor;
            table.DefaultCellStyle.SelectionBackColor=Color.FromArgb(28,68,96);table.DefaultCellStyle.SelectionForeColor=Color.White;
            table.DefaultCellStyle.Alignment=DataGridViewContentAlignment.MiddleCenter;
            table.SelectionMode=DataGridViewSelectionMode.FullRowSelect;
            table.EditMode=DataGridViewEditMode.EditOnEnter;
            table.Columns.Add(new DataGridViewCheckBoxColumn{Name="pick",HeaderText="选写",FillWeight=53,MinimumWidth=44});
            string[] names={"功能码","交货项目","验收目标","读取原值","当前值","对比","写后回读","核验结果"};
            int[] widths={80,211,110,85,118,92,118,134};
            for(int j=0;j<names.Length;j++){
                var col=table.Columns[table.Columns.Add("s"+j,names[j])];
                col.FillWeight=widths[j];col.MinimumWidth=(int)(widths[j]*0.79);col.ReadOnly=true;col.SortMode=DataGridViewColumnSortMode.NotSortable;
            }
            table.Columns[2].DefaultCellStyle.Alignment=DataGridViewContentAlignment.MiddleLeft;
            table.Columns[2].DefaultCellStyle.Padding=new Padding(8,0,0,0);
            layout.Controls.Add(table,0,3);
            layout.Controls.Add(Info(hint,Muted,9),0,4);
            var bottom=Line();layout.Controls.Add(bottom,0,5);
            bottom.Controls.Add(ButtonStyle(choose,"全选可写差异",132,Border));
            bottom.Controls.Add(Option(storage,158,"临时写入 RAM","永久保存 EEPROM"));
            bottom.Controls.Add(ButtonStyle(apply,"写入所选并回读",186,Good));
            freq.Text="已核实频率步长";freq.Width=210;freq.Height=32;freq.ForeColor=Amber;
            bottom.Controls.Add(freq);
            tips.SetToolTip(freq,"仅在已确认固件的频率倍率后勾选。不能精确表示的值仍禁止选择。");
            tips.SetToolTip(storage,"默认临时写入。永久保存会修改掉电保持值，写入前请仔细核对。");
            layout.Controls.Add(Info(status,Amber,10),0,6);
            table.CurrentCellDirtyStateChanged+=delegate{if(!paint&&table.IsCurrentCellDirty)table.CommitEdit(DataGridViewDataErrorContexts.Commit);};
            table.CellValueChanged+=delegate(object s,DataGridViewCellEventArgs e){if(!paint&&e.ColumnIndex==0)RefreshButtons();};
            table.SizeChanged+=delegate{SizeRows();};
            mode.SelectedIndexChanged+=delegate{sim=new TestLink();ResetData();};
            freq.CheckedChanged+=delegate{
                if(paint)return;
                var prior=Selected();Render();
                foreach(DataGridViewRow row in table.Rows)
                    if(!row.Cells[0].ReadOnly&&prior.Contains(Items[row.Index].Address))row.Cells[0].Value=true;
            };
            storage.SelectedIndexChanged+=delegate{RefreshButtons();};
            choose.Click+=delegate{
                bool set=Selected().Length<Choices();
                paint=true;foreach(DataGridViewRow r in table.Rows)if(!r.Cells[0].ReadOnly)r.Cells[0].Value=set;
                paint=false;RefreshButtons();
            };
            scan.Click+=async delegate{decelOnly=false;await Run(null);};
            readDecel.Click+=async delegate{decelOnly=true;storage.SelectedIndex=0;await Run(null);};
            stop.Click+=delegate{if(cancel!=null){cancel.Cancel();stop.Enabled=false;status.Text="正在停止，已发送的参数不会自动回滚。";}};
            apply.Click+=async delegate{await ConfirmAndWrite();};
            export.Click+=delegate{try{status.Text="已导出  "+Report("对照表");}catch(Exception ex){status.Text=ex.Message;}};
            xml.Click+=delegate{using(var d=new OpenFileDialog{Filter="交货验收 XML|*.xml",InitialDirectory=Folder})if(d.ShowDialog(this)==DialogResult.OK)Import(d.FileName);};
            FormClosing+=delegate(object s,FormClosingEventArgs e){if(busy){e.Cancel=true;status.Text="请先点停止，等待端口释放。";}};
            Import(Path.Combine(Folder,DefaultFile));
        }
        void SizeRows(){
            int height=Math.Max(23,Math.Min(35,(table.ClientSize.Height-35)/15));
            foreach(DataGridViewRow r in table.Rows)r.Height=height;
        }
        void Import(string path){
            template=null;
            try{template=Acceptance.Load(path);ResetData();}
            catch(Exception e){ResetData();status.Text="验收 XML 未加载，禁止写入。"+e.Message;}
        }
        void ResetData(){
            paint=true;ready=shared=complete=decelOnly=false;before=new Values();last=null;freq.Checked=false;storage.SelectedIndex=0;
            stamp="未读取";recordedFault="";paint=false;Render();
            status.Text=mode.SelectedIndex==2?"点击一键读取，加载最近完整的 COM7 记录副本。此模式不连接串口。":
                Virtual?"仅操作内存模拟样机。切换实机后需要重新读取。":"先点「单项读取 F0-18」，再勾选减速时间。目标 20 秒，默认仅写 RAM。";
        }
        int Choices(){return table.Rows.Cast<DataGridViewRow>().Count(r=>!r.Cells[0].ReadOnly);}
        int[] Selected(){return table.Rows.Cast<DataGridViewRow>().Where(r=>!r.Cells[0].ReadOnly&&true.Equals(r.Cells[0].Value)).Select(r=>Items[r.Index].Address).ToArray();}
        void RefreshButtons(){
            if(paint)return;
            int n=Selected().Length;
            apply.Text=(Virtual?"模拟写入":"写入所选")+"并回读  ("+n+")";apply.BackColor=Permanent?Amber:Good;
            choose.Text=n>0&&n==Choices()?"清空勾选":"全选可写差异";
            choose.Enabled=!busy&&ready&&Choices()>0;
            apply.Enabled=!busy&&ready&&n>0&&template!=null;
            stop.Enabled=busy;
            readDecel.Enabled=scan.Enabled=xml.Enabled=mode.Enabled=!busy;
            table.Enabled=!busy;storage.Enabled=!busy&&!decelOnly&&!shared;
            choose.Visible=freq.Visible=!decelOnly&&!shared;
            if(decelOnly||shared)apply.Text=(Virtual?"模拟":"")+"写入 F0-18 并回读";
            export.Enabled=!busy&&before.Count>0;
            freq.Enabled=!busy&&ready&&!Virtual&&Items[0].Scale(before)>0;
        }

        string Result(Item i){
            int a=i.Address;
            if(decelOnly&&a!=Deceleration)return before.ContainsKey(a)?"辅助核对":"—";
            if(last!=null&&last.Sent.Contains(a)){
                if(last.Final.ContainsKey(a)&&last.Final[a]!=Goal(i,before))return "复核不符";
                if(last.Immediate.ContainsKey(a)&&last.Immediate[a]!=Goal(i,before))return "回读不符";
                return complete?"回读一致":"待重新核实";
            }
            if(last!=null&&last.Final.ContainsKey(a)&&last.Final[a]!=before[a])return "原值改变";
            if(i.Audit)return "仅核对";
            if(!before.ContainsKey(a))return "—";
            if(Compare(i,before)=="一致")return "跳过";
            if(Goal(i,before)<0)return "不可换算";
            if(i.Frequency&&!FrequencyOk)return "待核倍率";
            if(complete)return "未选 · 未变";
            if(!ready)return busy?"核对中":"待复核";
            if(shared)return a==Deceleration&&before[a]==400&&before[0xf013]==1?"单项 RAM":"仅核对";
            return "可选";
        }
        string After(Item i){
            if(last==null)return "—";
            int n;
            if(!last.Final.TryGetValue(i.Address,out n)&&!last.Immediate.TryGetValue(i.Address,out n))return "—";
            var d=new Values(before);d[i.Address]=n;return Current(i,d);
        }
        void Render(){
            paint=true;table.Rows.Clear();
            int same=0,diff=0;
            foreach(var i in Items){
                int a=i.Address;
                string state=Compare(i,before),result=Result(i);
                if(state=="一致")same++;if(state=="差异")diff++;
                var r=table.Rows[table.Rows.Add(false,i.Code,i.Name,i.Display(i.Target),before.ContainsKey(a)?before[a].ToString():"—",
                    Current(i,before),state,After(i),result)];
                if(!ready||decelOnly&&a!=Deceleration||!Selectable(i,before,FrequencyOk)||shared&&result!="单项 RAM"){
                    r.Cells[0]=new DataGridViewTextBoxCell{Value=last!=null&&last.Sent.Contains(a)?"✓":"—"};
                    r.Cells[0].ReadOnly=true;
                }
                r.DefaultCellStyle.BackColor=i.Audit?Color.FromArgb(30,38,50):r.Index%2==0?PanelColor:Color.FromArgb(15,30,47);
                if(decelOnly&&a==Deceleration)r.DefaultCellStyle.BackColor=Color.FromArgb(20,70,90);
                r.Cells[1].Style.ForeColor=Cyan;r.Cells[3].Style.ForeColor=Ink;r.Cells[4].Style.ForeColor=Muted;
                r.Cells[6].Style.ForeColor=state=="一致"?Good:state=="待读取"?Muted:Amber;
                r.Cells[8].Style.ForeColor=result=="回读一致"?Good:result=="可选"?Cyan:result.Contains("核实")||result.Contains("不符")?Amber:Muted;
                r.Cells[1].ToolTipText="验收单 "+i.Original+"　寄存器 "+a.ToString("X4")+"H";
            }
            SizeRows();table.ClearSelection();
            int got=Items.Count(i=>before.ContainsKey(i.Address));
            title.Text="交货验收    /    A 厂  7.5 kW      "+Model+"      ·      "+(Virtual?mode.Text:"COM7   9600 8N2   站号 1");
            summary.Text=(template==null?"模板未通过":"20261016 交货目标")+"     读取 "+got+" / 15      写前一致 "+same+"     差异 "+diff+"     待核 "+(got-same-diff)+"      "+stamp;
            bool fault=before.ContainsKey(0x8000)&&before[0x8000]!=0;
            if(decelOnly)summary.Text="单项测试    F0-18  减速时间     "+Current(Items.Single(i=>i.Address==Deceleration),before)+"  →  20 s     RAM     "+stamp;
            if(before.ContainsKey(0x8000))summary.Text+="     "+(mode.SelectedIndex==2?"原记录 "+recordedFault+" · 模拟工况":FaultLabel(before[0x8000]));
            summary.ForeColor=fault?Color.FromArgb(255,142,123):Cyan;
            hint.Text=shared?"检测到网关轮询，可预选差异。写入前会重新检查总线，仍有其他主站时不下发。≈ 表示推算，末 5 项仅核对。":
                "≈ 为推算值。仅可勾选基础组中可精确换算的差异，末 5 项只核对。默认临时写入，异常不自动重发。";
            if(fault)hint.Text=(before[0x8000]==PositionFault?
                "0033 初始位置错误仍在。仅限未接电机的停机台架核对参数，不复位、不启机。":
                "设备报告故障，实机写入已锁定。请核查现场故障。")+(shared?" 检测到其他主站，写入前需独占总线。":"");
            if(shared&&(!fault||before[0x8000]==PositionFault))hint.Text=(fault?"0033 初始位置错误仍在。":"")+"网关轮询中，仅限未接电机的停机台架。只勾 F0-18，临时写一次 RAM。通信可能冲突，不重发。";
            if(mode.SelectedIndex==2)hint.Text="仅复制 15 项参数和单位到独立模拟样机。模拟状态为停机、无故障。不会连接串口，不会清除实机故障。";
            if(mode.SelectedIndex==1)hint.Text="本地模拟 · 0.01 Hz。所有操作均在内存中进行，不会访问 COM7。";
            int k=Items[0].Scale(before);
            freq.Text="已核实频率步长"+(k>0?(k==10?" 0.1 Hz":" 0.01 Hz"):"");
            paint=false;RefreshButtons();
        }
        string Records(){
            string dir=Path.Combine(Folder,"交货记录");Directory.CreateDirectory(dir);return dir;
        }
        string NewFile(string kind){
            return Path.Combine(Records(),DateTime.Now.ToString("yyyyMMdd-HHmmss-fff")+"-"+(Virtual?"模拟":"COM7")+"-"+kind+".csv");
        }
        string Report(string kind){
            var output=new StringBuilder("读取时间,来源,功能码,交货项目,目标,原值,换算参考,写前对比,写后回读,核验结果,整组状态,本轮日志\r\n");
            foreach(var i in Items)output.AppendLine(String.Join(",",stamp,Virtual?"模拟":"COM7",i.Code,i.Name,i.Display(i.Target),
                before.ContainsKey(i.Address)?before[i.Address].ToString():"",Current(i,before),Compare(i,before),After(i),Result(i),
                complete?"所选通过":last==null?"仅对比":"未完成",Path.GetFileName(logFile)));
            string path=NewFile(kind);File.WriteAllText(path,output.ToString(),new UTF8Encoding(true));return path;
        }
        async Task ConfirmAndWrite(){
            if(busy||!ready)return;
            try{
                var picked=Selected();
                bool trial=!Virtual&&shared;
                if(trial){
                    Require(TrialSelection(picked,Permanent),"网关轮询中，仅限单独勾选 F0-18，并选临时写入 RAM。");
                    Require(before[Deceleration]==400,"网关轮询时只允许从 40 秒试改为 20 秒。");
                }
                var queue=decelOnly||trial?DecelPlan(before,template,picked,Permanent):SelectedPlan(before,template,picked,FrequencyOk);
                if(queue.Length==0)return;
                var lines=queue.Select(a=>Items.First(i=>i.Address==a)).Select(i=>i.Code+"  "+i.Name+"    "+Current(i,before)+"  →  "+i.Display(i.Target));
                string message=(Virtual?"仅模拟":Model+"   COM7 / 站号 1")+"    "+storage.Text+"\n\n"+String.Join("\n",lines)+"\n\n"+
                    (!Virtual&&before[0x8000]==PositionFault?"0x0033 初始位置错误仍在。仅限已确认未接电机的停机台架，程序不会复位。若不符合请取消。\n":"")+
                    (trial?"网关仍在轮询，可能发生报文冲突。请确认电机未接、已停机、已防止外部启动，期间不操作小程序。\n仅尝试一次 RAM 写入，随后回读两次。写回显不明时不重发。\n":
                        Virtual?"":"请确认设备和电机铭牌、停机、已防止外部启动且本机独占总线。\n")+
                    (Permanent?"将保存到 EEPROM。即时回读不能证明断电保持。\n":"")+
                    "逐项执行，中途失败不会回滚。确认写入 "+queue.Length+" 项？";
                if(MessageBox.Show(this,message,"交货验收 · 最终确认",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes)
                {
                    if(trial)decelOnly=true;
                    await Run(queue,trial);
                }
            }catch(Exception e){status.Text=e.Message;}
        }
        void Note(string text){BeginInvoke((Action)delegate{if(busy)status.Text=text;});}
        async Task Run(int[] queue,bool trial=false){
            if(busy)return;
            bool writing=queue!=null,simulation=Virtual,permanent=Permanent,confirmed=FrequencyOk,replay=mode.SelectedIndex==2;
            busy=true;ready=complete=false;last=null;logFile="";
            if(!writing){before=new Values();shared=false;stamp="未读取";paint=true;freq.Checked=false;paint=false;}
            cancel=new CancellationTokenSource();var token=cancel.Token;
            Render();status.Text=simulation?"正在模拟…":"正在检查 COM7 总线活动…";
            var snapshot=new Values(before);
            try{
                if(replay&&!writing){
                    var files=Directory.GetFiles(Records(),"*-COM7-读取.csv").OrderByDescending(f=>f).ToArray();
                    Require(files.Length>0,"请先完成一次 COM7 读取");
                    string file=files[0];
                    var recorded=TestLink.FromCapture(file);
                    sim=recorded.TrainingCopy();capture=file;recordedFault=FaultLabel(recorded.data[0x8000]);
                }
                logFile=NewFile((decelOnly?"F0-18-":"")+(writing?(permanent?"EEPROM":"RAM"):decelOnly?"预读":"读取"));
                await Task.Run(delegate{
                    using(var log=new StreamWriter(logFile,false,new UTF8Encoding(true))){
                        log.AutoFlush=true;
                        Action<string> trace=s=>log.WriteLine(DateTime.Now.ToString("HH:mm:ss.fff")+"  "+s);
                        using(ILink link=simulation?(ILink)sim:new SerialLink(token,writing,trial)){
                            shared=link.Shared;
                            var session=new Delivery(link,trace,token);
                            if(!writing){
                                session.ReadAll(snapshot,a=>{
                                    var part=new Values(snapshot);
                                    BeginInvoke((Action)delegate{
                                        if(!busy||cancel==null||token!=cancel.Token)return;
                                        before=part;stamp="正在复读";Render();
                                        status.Text=(link.Shared?"网关轮询 · 正在预读":"逐项复读")+"  "+LabelFor(a)+"     "+part.Count+" / "+(decelOnly?DecelPoints.Length:All.Length)+"（含状态和单位）";
                                    });
                                },decelOnly);
                            }else{
                                last=session;
                                trace("所选 "+String.Join(" ",queue.Select(LabelFor)));
                                trace("写前状态 "+snapshot[0x3000]+"  "+FaultLabel(snapshot[0x8000]));
                                Note(trial?"核对工况，等待完整轮询间隔。仅尝试一次 RAM，随后回读。":"正在核对写前值、工况及备份…");
                                session.ApplySelected(snapshot,template,queue,confirmed,permanent,
                                    ()=>trace("备份 "+Report("写前备份")),a=>Note(LabelFor(a)+" 回读一致，正在继续复核…"),decelOnly,trial);
                            }
                        }
                    }
                });
                if(!writing){
                    before=snapshot;stamp=replay?"原始副本 "+Path.GetFileNameWithoutExtension(capture).Substring(0,15):DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");
                    string reason="";
                    try{
                        if(shared){
                            storage.SelectedIndex=0;
                            DecelPlan(before,template,new int[0],false);
                            Require(before[Deceleration]==400||before[Deceleration]==200,"此次台架仅支持 40 秒改为 20 秒");
                        }
                        else if(decelOnly)DecelPlan(before,template,new int[0],Permanent);
                        else SelectedPlan(before,template,new int[0],false);
                        ready=true;
                    }catch(Exception e){reason=e.Message;}
                    status.Text=!ready?"已读取，未开放写入。"+reason:shared?"15 项已对比。网关轮询中，可单独勾选 F0-18 临时试写。":
                        replay?"已载入实测副本，仅模拟写入。再次读取会从原始记录恢复。":"已读取并对比。勾选需要修改的差异，再点击写入所选并回读。";
                    if((decelOnly||shared)&&ready)status.Text=before[Deceleration]==200?"F0-18 已是 20 秒，无需重复写入。":
                        shared?"网关轮询中。只勾 F0-18，确认后等待间隔临时写入 20 秒，自动回读两次。":"勾选 F0-18 后确认临时写入 20 秒，自动回读两次。";
                }else{
                    complete=true;
                    int remaining=Items.Count(i=>Compare(i,last.Final)!="一致");
                    status.Text=(simulation?"模拟 · ":"")+queue.Length+" 项回读一致，整组复核通过。仍有 "+remaining+" 项差异或待核。再次操作请重新读取。";
                    if(decelOnly)status.Text=(simulation?"模拟 · ":"")+"F0-18 两次回读均为 20 秒，时间单位及校验点未变。本次仅写 RAM。";
                    if(last.EchoUnconfirmed)status.Text="写回显未确认。F0-18 两次回读均为 20 秒，校验点未变。未重发。";
                    Report("回读结果");
                }
            }catch(Exception e){
                if(!writing){before=snapshot;stamp="读取未完成";}
                string reason=e is OperationCanceledException?"操作已取消":e.Message;
                if(logFile!=""&&File.Exists(logFile)){
                    try{File.AppendAllText(logFile,DateTime.Now.ToString("HH:mm:ss.fff")+"  STOP "+reason+Environment.NewLine);}
                    catch(IOException){}catch(UnauthorizedAccessException){}
                }
                status.Text=reason+(last!=null&&last.Sent.Count>0?"。可能已改动，请重新读取，勿重复写入。":"。未写入。");
                if(last!=null)try{Report("中止核对");}catch(IOException){}
            }finally{cancel.Dispose();cancel=null;busy=false;Render();}
        }
    }
}
}
