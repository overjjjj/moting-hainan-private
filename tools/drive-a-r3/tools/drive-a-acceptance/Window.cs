using System;
using System.IO;
using System.Text;
using System.Drawing;
using System.Windows.Forms;
using System.Threading.Tasks;
using System.Linq;
using Values = System.Collections.Generic.Dictionary<int,int>;

namespace Hainan {
static partial class Acceptance {
    [STAThread] static void Main(){
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Window());
    }
    class Window:Form {
        readonly DataGridView grid=new DataGridView();
        readonly Label status=new Label(),heading=new Label();
        readonly FlowLayoutPanel bar=new FlowLayoutPanel();
        readonly Button simulate=new Button();
        Review review;
        readonly Memory memory=new Memory();
        Values data=new Values();
        decimal[] profile;
        string mode="等待采集";
        bool busy;
        static readonly Color Ink=Color.FromArgb(21,46,74),Teal=Color.FromArgb(0,115,104),Blue=Color.FromArgb(25,92,171);
        Button AddButton(Button b,string label,Color bg,EventHandler click){
            b.Text=label;b.AutoSize=true;b.Height=36;b.Padding=new Padding(6,2,6,2);
            b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;b.BackColor=bg;b.ForeColor=Color.White;
            b.Click+=click;bar.Controls.Add(b);return b;
        }
        public Window(){
            Text="海南电机监控    /    A 厂交货验收 V2    ·    实机只读";
            Font=new Font("Microsoft YaHei UI",10);StartPosition=FormStartPosition.CenterScreen;
            ClientSize=new Size(1110,715);MinimumSize=new Size(900,600);BackColor=Color.White;
            var layout=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=1,RowCount=5,Padding=new Padding(12)};
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
            foreach(int h in new[]{46,52,48,0,56})layout.RowStyles.Add(h==0?new RowStyle(SizeType.Percent,100):new RowStyle(SizeType.Absolute,h));
            Controls.Add(layout);
            heading.Dock=DockStyle.Fill;heading.Font=new Font(Font.FontFamily,12,FontStyle.Bold);
            heading.BackColor=Ink;heading.ForeColor=Color.White;heading.TextAlign=ContentAlignment.MiddleLeft;
            layout.Controls.Add(heading,0,0);
            bar.Dock=DockStyle.Fill;bar.WrapContents=false;bar.AutoScroll=true;
            layout.Controls.Add(bar,0,1);
            AddButton(new Button(),"导入 XML",Ink,delegate{
                using(var dialog=new OpenFileDialog{Filter="验收 XML|*.xml",InitialDirectory=Folder})
                    if(dialog.ShowDialog(this)==DialogResult.OK)Import(dialog.FileName);
            });
            AddButton(new Button(),"监听 30 秒",Teal,async delegate{await Run("实机监听",()=>Listen(30));});
            AddButton(new Button(),"导入报文",Blue,delegate{
                using(var dialog=new OpenFileDialog{Filter="COM7 报文|*.csv;*.txt",InitialDirectory=Folder})
                    if(dialog.ShowDialog(this)==DialogResult.OK)ShowLog(dialog.FileName);
            });
            AddButton(new Button(),"模拟预读",Blue,async delegate{await Run("本地模拟",()=>Scan(memory));});
            AddButton(simulate,"模拟一键 RAM",Blue,async delegate{
                await Run("本地模拟",()=>Apply(memory,data,profile,()=>Save(data,"模拟备份")));
            });
            AddButton(new Button(),"独占读取",Ink,async delegate{
                if(!Confirm("COM7 必须是独立的 A 厂单机线路。内置网关仍轮询时请取消。\n已确认线路上只有本软件作为主站，允许发送 03 读取请求？"))return;
                await Run("独占预读",()=>{using(var bus=new Direct())return Scan(bus);});
            });
            AddButton(new Button(),"导出 CSV",Ink,delegate{
                try{status.Text="已保存  "+Save(data,mode,review);}catch(Exception e){status.Text=e.Message;}
            });
            layout.Controls.Add(new Label{Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft,ForeColor=Ink,
                Text=Model+"     /     COM7   ·   9600 8N2   ·   站号 1      /      内置网关轮询时仅监听。实机只读，模拟 RAM 仅在内存运行。\n验收单 P0、P1 按功能对应 F0、F1。A9 按手册推算，F6-23 仅列原值。GPS 和常闭温度保护开关单独验收。"},0,2);
            grid.Dock=DockStyle.Fill;grid.AllowUserToAddRows=false;grid.AllowUserToDeleteRows=false;grid.AllowUserToResizeRows=false;
            grid.ReadOnly=true;grid.RowHeadersVisible=false;grid.SelectionMode=DataGridViewSelectionMode.FullRowSelect;
            grid.MultiSelect=false;grid.BackgroundColor=Color.White;grid.BorderStyle=BorderStyle.None;
            grid.AutoSizeColumnsMode=DataGridViewAutoSizeColumnsMode.Fill;grid.EnableHeadersVisualStyles=false;
            grid.ColumnHeadersDefaultCellStyle.BackColor=Color.FromArgb(228,237,246);grid.ColumnHeadersDefaultCellStyle.ForeColor=Ink;
            grid.ColumnHeadersHeightSizeMode=DataGridViewColumnHeadersHeightSizeMode.DisableResizing;grid.ColumnHeadersHeight=34;
            grid.CellBorderStyle=DataGridViewCellBorderStyle.SingleHorizontal;grid.GridColor=Color.FromArgb(226,233,240);
            grid.DefaultCellStyle.ForeColor=Ink;grid.RowTemplate.Height=29;
            string[] names={"验收单","A 厂","地址","参数","验收目标","原值","换算参考","核对结果","有效次数"};
            for(int i=0;i<names.Length;i++){
                var col=grid.Columns[grid.Columns.Add("c"+i,names[i])];
                col.FillWeight=new[]{74,72,76,211,113,68,124,165,83}[i];col.SortMode=DataGridViewColumnSortMode.NotSortable;
            }
            layout.Controls.Add(grid,0,3);
            status.Dock=DockStyle.Fill;status.TextAlign=ContentAlignment.MiddleLeft;status.ForeColor=Ink;
            layout.Controls.Add(status,0,4);
            FormClosing+=delegate(object s,FormClosingEventArgs e){if(busy)e.Cancel=true;};
            Import(Path.Combine(Folder,DefaultFile));
            string capture=Path.Combine(Folder,"COM7-review.csv");
            if(!File.Exists(capture))capture=Path.Combine(Folder,"COM7-sample.txt");
            if(profile!=null&&File.Exists(capture))ShowLog(capture);
        }
        bool Confirm(string message){
            return MessageBox.Show(this,message,"A 厂验收 · 确认",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes;
        }
        void Import(string path) {
            review=null;profile=null;data=new Values();mode="等待采集";
            try{profile=Acceptance.Load(path);Render("已核验 "+Path.GetFileName(path)+"   ·   20261016 验收单共 15 项。");}
            catch(Exception e){Render("XML 未加载，禁止应用。"+e.Message);}
        }
        void ShowLog(string file){
            mode="历史回放";review=null;data=new Values();
            try{
                if(Path.GetExtension(file).Equals(".csv",StringComparison.OrdinalIgnoreCase)){
                    review=new Review(file);
                    data=review.Data;
                    Render("分次读取 · 报文有效 "+review.Valid+" / "+review.Total+" 组 · 仅列两次以上且一致的原值，非实时");
                }else{data=Replay(file);Render("历史文件  "+Path.GetFileName(file)+"  ·  "+File.ReadLines(file).First()+"  ·  未连接实机");}
            }
            catch(Exception e){Render("回放失败  "+e.Message);}
        }
        void Render(string note){
            grid.Rows.Clear();
            foreach(Item i in Items){
                var row=grid.Rows[grid.Rows.Add(i.Original,i.Code,i.Address.ToString("X4")+"H",i.Name,i.Display(i.Target),
                    data.ContainsKey(i.Address)?data[i.Address].ToString():"—",i.Value(data),i.Result(data),review==null?"—":review.Record(i.Address).Split(',')[0])];
                row.DefaultCellStyle.BackColor=i.Audit?Color.FromArgb(248,246,240):row.Index%2==0?Color.White:Color.FromArgb(245,249,253);
                row.Cells[7].Style.ForeColor=i.Result(data)=="目标精度不符"||i.Result(data).Contains("差异")?Color.Firebrick:i.Result(data).Contains("一致")?Teal:Color.DimGray;
            }
            grid.ClearSelection();
            heading.Text="   A 厂交货验收     /     "+mode+"     /     取得 "+Items.Count(i=>data.ContainsKey(i.Address))+" 项原值，共 15 项     /     "+(profile==null?"XML 未加载":"XML 已核验");
            simulate.Enabled=false;
            status.Text=note;
            if(mode=="本地模拟"&&profile!=null){
                int count=Plan(data,Targets(data,profile)).Length;
                simulate.Enabled=count>0;
                status.Text+="\n模拟步长 0.01 Hz · 基础组 "+count+" 项差异。仅写入内存。";
            }else if(data.Count>0){
                int code;
                status.Text+="\n"+(!data.TryGetValue(0xf016,out code)||code<1||code>2
                    ?"缺少有效 F0-22，频率仅列原值。"
                    :code==1?"F0-22 = 1 · 按 0.1 Hz 推算，93.33 Hz 无法精确表示。保留 XML 目标，不取整、不下发。"
                    :"F0-22 = 2 · 按 0.01 Hz 推算，需核对本机固件和额定频率精度。");
            }
        }
        async Task Run(string next,Func<Values> action) {
            review=null;bar.Enabled=false;busy=true;heading.Text="   "+next+"   ·   处理中";status.Text="正在执行"+next+"，请等待完成。";
            grid.Rows.Clear();
            try{
                data=await Task.Run(action);mode=next;
                Render("本次"+next+"已完成。");
            }catch(Exception e){
                data=new Values();mode="操作中止";
                Render(e.Message);
            }finally{busy=false;bar.Enabled=true;}
        }
    }
}
}
