using System;
using System.IO;
using System.Linq;
using System.IO.Ports;
using System.Threading;
using System.Diagnostics;
using System.Collections.Generic;
using Values = System.Collections.Generic.Dictionary<int,int>;

namespace Hainan {
static partial class Acceptance {
    static string LabelFor(int a){
        var i=Items.FirstOrDefault(x=>x.Address==a);
        if(i!=null)return i.Code;
        return a==0x3000?"运行状态":a==0x8000?"故障码":(a>>8).ToString("X2")+"-"+(a&255).ToString("D2");
    }
    const int PositionFault=0x0033;
    static string FaultLabel(int value){
        return value==0?"无故障":"故障 0x"+value.ToString("X4")+(value==PositionFault?" 初始位置错误":"");
    }
    static int Units(Item i,Values data){
        return i.Address==0xa91d||i.Address==0xa918?10:i.Scale(data);
    }
    static string Current(Item i,Values data){
        int k=Units(i,data);
        if(!data.ContainsKey(i.Address)||k==0)return "—";
        return ((i.Frequency||i.Audit&&i.Address!=0xa91c)?"≈ ":"")+i.Display((decimal)data[i.Address]/k);
    }
    static int Goal(Item i,Values data){
        int k=Units(i,data);decimal target=i.Target*k;
        return k<=0||target%1!=0||target>65535?-1:(int)target;
    }
    static string Compare(Item i,Values data){
        if(!data.ContainsKey(i.Address))return "待读取";
        if(Units(i,data)==0)return "倍率待核";
        int goal=Goal(i,data);
        if(goal<0)return "精度不符";
        return data[i.Address]==goal?"一致":"差异";
    }
    static bool Selectable(Item i,Values data,bool frequencyConfirmed){
        return !i.Audit&&(!i.Frequency||frequencyConfirmed)&&Compare(i,data)=="差异";
    }
    static void CheckLimits(Values data){
        int k=Items[0].Scale(data),max=data[0xf00a],upper=data[0xf00c];
        Require(k>0&&data[0xf013]<=2,"频率或时间单位待核");
        Require(max>=5*k&&max<=500*k&&upper<=max&&data[0xf00e]<=upper&&data[0xf008]<=max&&data[0xf104]>0&&data[0xf104]<=max,
            "频率组合冲突，请核对上下限、预置频率与额定频率");
        Require(data[0xf102]>0&&data[0xf102]<=2000&&data[0xf103]>0&&data[0xf105]>0&&data[0xf011]<=65000&&data[0xf012]<=65000,"时间或电机参数超出范围");
    }
    // Only the target and these guards are needed for the deceleration time test.
    const int Deceleration=0xf012;
    static bool TrialSelection(int[] selected,bool permanent){
        return !permanent&&selected.SequenceEqual(new[]{Deceleration});
    }
    // This bench trial has a single permitted frame. Never extend it to the XML queue.
    static bool TrialFrame(byte[] q){
        return q.SequenceEqual(Ram(Deceleration,200));
    }
    static bool PollComplete(byte[] b){
        return b.Length==15&&b[0]==1&&b[1]==3&&b[4]==0&&b[5]==1&&b[8]==1&&b[9]==3&&b[10]==2
            &&Crc(b.Take(8))==0&&Crc(b.Skip(8))==0;
    }
    static bool TrialGap(long interval,long quiet){
        return interval>=450&&interval<=590&&quiet>=60&&quiet<100;
    }
    static readonly int[] DecelPoints={Deceleration,0xf013,0xf011,0xf101,0xf100,0xf002,0xa91c,0x8000,0x3000};
    static void CheckStation(Values before,decimal[] profile){
        Require(profile!=null&&profile.SequenceEqual(Items.Select(i=>i.Target)),"验收模板无效");
        // The bench exception only covers the delivery list. Never clear or mask the actual
        // fault register: every pre-write check must still match this exact snapshot.
        Require(before[0x8000]==0||before[0x8000]==PositionFault,FaultLabel(before[0x8000])+"，实机禁止写入");
        Require(before[0x3000]==3,"设备未停机");
        Require(before[0xf002]==0&&before[0xa91c]==0,"请核对面板控制、上电自启动关闭");
        Require(before[0xf100]==2&&before[0xf101]==75,"电机类型或 7.5 kW 机型待核");
    }
    static int[] DecelPlan(Values before,decimal[] profile,int[] selected,bool permanent){
        Require(!permanent,"单项试写仅使用 RAM");
        Require(DecelPoints.All(before.ContainsKey),"请先读取 F0-18 及校验点");
        CheckStation(before,profile);
        Require(before[0xf013]==1,"F0-19 与本台架的 0.1 秒单位不符");
        Require(before[Deceleration]>=0&&before[Deceleration]<=65000,"F0-18 原值超出范围");
        Require(selected.Length==0||selected.SequenceEqual(new[]{Deceleration}),"单项试写仅限 F0-18");
        Require(Goal(Items.Single(i=>i.Address==Deceleration),before)==200,"F0-18 验收目标需为 20 秒");
        return before[Deceleration]==200?new int[0]:selected.ToArray();
    }
    static int[] SelectedPlan(Values before,decimal[] profile,int[] selected,bool frequencyConfirmed){
        Require(All.All(before.ContainsKey),"请先完整读取本机参数及状态");
        CheckStation(before,profile);
        Require(selected.All(a=>Core.Contains(a)),"此项仅供核对");
        CheckLimits(before);
        var goal=new Values(before);
        foreach(var i in Items.Where(i=>selected.Contains(i.Address))){
            Require(Goal(i,before)>=0&&(!i.Frequency||frequencyConfirmed),i.Code+" 倍率或精度待核");
            if(i.Frequency)Require(before[0xf00b]==0&&before[0xf00d]==0,"上限来源或偏置需核对");
            goal[i.Address]=Goal(i,before);
        }
        var order=Plan(before,goal);
        var step=new Values(before);
        foreach(int a in order){step[a]=goal[a];CheckLimits(step);}
        return order;
    }
    interface ILink:IDisposable {
        byte[] Transfer(byte[] request);
        bool Shared{get;}
    }
    sealed class SerialLink:ILink {
        readonly SerialPort port;
        readonly CancellationToken cancel;
        public bool Shared{get;private set;}
        readonly bool trial;
        internal bool Attempted{get;private set;}
        public SerialLink(CancellationToken token,bool writing,bool benchTrial=false){
            trial=writing&&benchTrial;
            cancel=token;
            port=Open();
            try{
                Delay(3200);
                Shared=port.BytesToRead>0;
                Require(!Shared||!writing||trial,"COM7 检测到其他主站，仅允许确认后的 F0-18 单项 RAM 试写。");
                if(Shared)port.DiscardInBuffer();
            }catch{Dispose();throw;}
        }
        void Delay(int ms){if(cancel.WaitHandle.WaitOne(ms))cancel.ThrowIfCancellationRequested();}
        // The observed integrated gateway polls about twice per second.
        // An observed gap is not a bus lock. For the one RAM trial also require
        // a recent polling cadence and a fresh, complete gateway transaction.
        void WaitReadGap(bool write){
            var watch=Stopwatch.StartNew();var b=new List<byte>();long last=0,prev=-1;
            while(watch.ElapsedMilliseconds<18000){
                cancel.ThrowIfCancellationRequested();
                if(port.BytesToRead>0){
                    b.Add((byte)port.ReadByte());last=watch.ElapsedMilliseconds;
                    Require(b.Count<256,"总线连续有数据");continue;
                }
                if(b.Count>0&&watch.ElapsedMilliseconds-last>=60){
                    if(b.Count>=8&&Crc(b.Take(8))==0)Require(b[1]==3,"检测到其他操作，已停止");
                    bool valid=PollComplete(b.ToArray());
                    long quiet=watch.ElapsedMilliseconds-last;
                    if(valid&&(write?prev>=0&&TrialGap(last-prev,quiet):quiet<100))return;
                    prev=valid?last:-1;
                    b.Clear();
                }
                Thread.Sleep(2);
            }
            throw new IOException(write?"未等到符合条件的轮询间隔，未发送写命令":"未取得有效读帧间隔");
        }
        public byte[] Transfer(byte[] q){
            Require(q.Length==8&&q[0]==1&&Crc(q)==0,"请求校验失败");
            if(q[1]==3)Require(q.SequenceEqual(Query(Word(q,2))),"读取范围错误");
            else if(trial)Require(!Attempted&&TrialFrame(q),"单次试写只允许 F0-18 RAM 20 秒");
            else Require(q[1]==6&&!Shared&&Core.Any(a=>a==Word(q,2)||(a&4095)==Word(q,2)),"禁止写此地址");
            if(Shared)WaitReadGap(q[1]==6);else Delay(65);
            cancel.ThrowIfCancellationRequested();
            Require(port.BytesToRead==0,"收到外部报文，请重新读取");
            if(q[1]==6)Attempted=true;
            port.Write(q,0,q.Length);
            var watch=Stopwatch.StartNew();var b=new List<byte>();long last=0;
            while(watch.ElapsedMilliseconds<(Shared?170:800)){
                if(port.BytesToRead>0){
                    b.Add((byte)port.ReadByte());last=watch.ElapsedMilliseconds;
                    Require(b.Count<=8,"非预期报文，已中止");
                }else if(b.Count>0&&watch.ElapsedMilliseconds-last>=55)break;
                else Thread.Sleep(2);
            }
            return b.ToArray();
        }
        public void Dispose(){port.Dispose();}
    }
    sealed class TestLink:ILink {
        internal readonly Values data=new Memory().Data;
        internal int writes;
        public bool Shared{get{return false;}}
        public TestLink(){data[0xa918]=6000;data[0xa91d]=10;data[0xf617]=120;}
        internal TestLink TrainingCopy(){
            // Only the values and their units are copied. The simulator has its own operating state.
            var training=new TestLink();
            foreach(int a in Items.Select(i=>i.Address).Concat(new[]{0xf013,0xf016}))
                training.data[a]=data[a];
            return training;
        }
        internal static TestLink FromCapture(string file){
            var bus=new TestLink();bus.data.Clear();
            Require(new FileInfo(file).Length<250000,"记录文件过大");
            var votes=All.ToDictionary(a=>a,a=>new List<int>());
            int address=-1;
            foreach(var line in File.ReadLines(file)){
                var parts=line.Split(new[]{' '},StringSplitOptions.RemoveEmptyEntries);
                Require(parts.Length==3,"记录格式错误");
                var bytes=parts[2].Split('-').Select(x=>Convert.ToByte(x,16)).ToArray();
                if(parts[1]=="TX"){
                    Require(address<0&&bytes.Length==8,"记录不是单字采集");
                    address=Word(bytes,2);
                    Require(Query(address).SequenceEqual(bytes),"只允许导入 03 读取记录");
                }else{
                    Require(parts[1]=="RX"&&address>=0,"报文未配对");
                    if(bytes.Length==7&&bytes[0]==1&&bytes[1]==3&&bytes[2]==2&&Crc(bytes)==0)
                        votes[address].Add(Decode(bytes));
                    address=-1;
                }
            }
            Require(address<0&&votes.Values.All(v=>v.Count>=2&&v.Distinct().Count()==1),"缺少两次一致的有效读数");
            foreach(var p in votes)bus.data.Add(p.Key,p.Value[0]);
            return bus;
        }
        public byte[] Transfer(byte[] q){
            int a=Word(q,2);
            if(q[1]==6){writes++;data[a|0xf000]=Word(q,4);return q.ToArray();}
            int v=data[a];
            return Frame(1,3,2,(byte)(v>>8),(byte)v);
        }
        public void Dispose(){}
    }
    sealed class Delivery {
        readonly ILink link;
        readonly Action<string> trace;
        readonly CancellationToken token;
        internal readonly Values Final=new Values(),Immediate=new Values();
        internal readonly List<int> Sent=new List<int>();
        internal Delivery(ILink bus,Action<string> log,CancellationToken cancel){link=bus;trace=log;token=cancel;}
        byte[] Exchange(byte[] q){
            token.ThrowIfCancellationRequested();
            trace("TX "+BitConverter.ToString(q));
            var r=link.Transfer(q);
            trace("RX "+BitConverter.ToString(r));
            return r;
        }
        int Read(int address){
            for(int attempt=0;;attempt++){
                var r=Exchange(Query(address));
                if(r.Length==5&&Crc(r)==0)throw new IOException(LabelFor(address)+" 设备异常码 "+r[2]);
                try{return Decode(r);}
                catch(InvalidDataException){
                    if(!link.Shared||attempt>=4)throw new IOException(LabelFor(address)+" 回包无效或超时");
                }
            }
        }
        void VerifyOne(int a,Values expected,Values observed){
            int value=Read(a);
            if(observed!=null)observed[a]=value;
            Require(value==expected[a],LabelFor(a)+" 核对不符，预期 "+expected[a]+"，读到 "+value);
        }
        internal void ReadAll(Values data,Action<int> progress,bool decelOnly=false){
            foreach(int a in decelOnly?DecelPoints:All){
                int v=Read(a);
                Require(v==Read(a),LabelFor(a)+" 两次读数不一致");
                data[a]=v;progress(a);
            }
        }
        internal bool EchoUnconfirmed{get;private set;}
        void ApplyTrial(Values snapshot,decimal[] profile,int[] selected,bool permanent,Action backup,Action<int> progress){
            Require(Sent.Count==0&&TrialSelection(selected,permanent),"仅支持一次 F0-18 临时试写");
            var expected=new Values(snapshot);
            if(DecelPlan(expected,profile,selected,permanent).Length==0)return;
            Require(expected[Deceleration]==400,"本次仅支持 F0-18 从 40 秒改为 20 秒");
            foreach(int key in DecelPoints)VerifyOne(key,expected,null);
            backup();
            foreach(int key in new[]{Deceleration,0xf013,0xf002,0xa91c,0x8000,0x3000})VerifyOne(key,expected,null);
            var frame=Ram(Deceleration,200);
            trace("等待轮询间隔，限一次 RAM");
            token.ThrowIfCancellationRequested();
            byte[] reply;
            try{reply=link.Transfer(frame);}
            finally{
                var serial=link as SerialLink;
                if(serial==null||serial.Attempted){
                    Sent.Add(Deceleration);
                    trace("TX "+BitConverter.ToString(frame));
                }
            }
            trace("RX "+BitConverter.ToString(reply));
            EchoUnconfirmed=!frame.SequenceEqual(reply);
            if(EchoUnconfirmed)trace("写回显未确认，仅继续读取，不重发");
            expected[Deceleration]=200;
            Immediate[Deceleration]=Read(Deceleration);
            VerifyOne(0xf013,expected,Final);
            Final[Deceleration]=Read(Deceleration);
            Require(Immediate[Deceleration]==200&&Final[Deceleration]==200,
                "F0-18 两次回读原值 "+Immediate[Deceleration]+" / "+Final[Deceleration]+"，目标 200");
            progress(Deceleration);
            foreach(int key in DecelPoints.Skip(2))VerifyOne(key,expected,Final);
        }
        internal void ApplySelected(Values snapshot,decimal[] profile,int[] selected,bool frequencyConfirmed,bool permanent,Action backup,Action<int> progress,bool decelOnly=false,bool confirmedTrial=false){
            if(confirmedTrial){
                Require(decelOnly,"单项试写需单独确认");
                ApplyTrial(snapshot,profile,selected,permanent,backup,progress);
                return;
            }
            Require(!link.Shared,"总线有其他主站，禁止写入");
            var expected=new Values(snapshot);
            var queue=decelOnly?DecelPlan(expected,profile,selected,permanent):SelectedPlan(expected,profile,selected,frequencyConfirmed);
            var keys=decelOnly?DecelPoints:All;
            foreach(int a in keys)VerifyOne(a,expected,null);
            if(queue.Length>0)backup();
            foreach(int a in queue){
                foreach(int key in decelOnly?DecelPoints:Core.Concat(Guards.Reverse()))VerifyOne(key,expected,null);
                int v=Goal(Items.First(i=>i.Address==a),expected);
                int wire=permanent?a:a&4095;
                var q=Frame(1,6,(byte)(wire>>8),(byte)wire,(byte)(v>>8),(byte)v);
                token.ThrowIfCancellationRequested();
                Sent.Add(a);
                byte[] r=Exchange(q);
                Require(q.SequenceEqual(r),LabelFor(a)+" 写回显异常，结果待核实");
                expected[a]=v;
                VerifyOne(a,expected,Immediate);
                progress(a);
            }
            foreach(int a in keys)VerifyOne(a,expected,Final);
        }
    }
}
}
