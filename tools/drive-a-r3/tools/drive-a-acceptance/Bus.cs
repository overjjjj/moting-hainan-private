using System;
using System.IO;
using System.IO.Ports;
using System.Linq;
using System.Threading;
using System.Diagnostics;
using System.Collections.Generic;
using Values = System.Collections.Generic.Dictionary<int,int>;

namespace Hainan {
static partial class Acceptance {
    // The local COM7 recorder uses unquoted, comma-free fields. Recompute the
    // register and value from both frames. Pass zero denotes passive capture.
    internal sealed class Review {
        readonly Dictionary<int,List<int>> votes=new Dictionary<int,List<int>>();
        readonly Dictionary<int,string> last=new Dictionary<int,string>();
        public readonly Values Data=new Values();
        public int Total,Valid;
        public string Record(int a){
            return votes.ContainsKey(a)?votes[a].Count+","+last[a]:",";
        }
        static byte[] Bytes(string s) {
            if(s=="")return new byte[0];
            Require(s.Length<=768&&s.Split('-').All(x=>x.Length==2),"报文格式异常");
            return s.Split('-').Select(x=>Convert.ToByte(x,16)).ToArray();
        }
        public Review(string file) {
            Require(new FileInfo(file).Length<=2000000,"记录超过 2 MB");
            var rows=File.ReadAllLines(file);
            Require(rows.Length>1&&rows[0]=="Time,Pass,Address,TX,DelayMs,RX,Status,Raw","请选择 COM7 原始报文 CSV");
            DateTime previous=DateTime.MinValue;
            foreach(var line in rows.Skip(1)){
                var f=line.Split(',');
                Require(f.Length==8,"记录列数错误");
                var t=DateTime.ParseExact(f[0],"yyyy-MM-dd HH:mm:ss.fff",Inv);
                Require(t>previous,"记录重复或时间倒序");previous=t;
                var q=Bytes(f[3]);var r=Bytes(f[5]);
                Require(q.Length==8&&q[0]==1&&q[1]==3&&Word(q,4)==1&&Crc(q)==0,"仅支持站号 1 的 03 单字请求");
                int a=Word(q,2);
                Require(f[2]==a.ToString("X4")+"H","请求与标注地址冲突");
                Total++;
                if(f[6]!="OK"||r.Length!=7||r[0]!=1||r[1]!=3||r[2]!=2||Crc(r)!=0)continue;
                if(f[1]=="0"?f[4]!="":(int.Parse(f[4],Inv)<0||int.Parse(f[4],Inv)>100))continue;
                int value=Decode(r);
                if(f[7]!=value.ToString(Inv))continue;
                Valid++;
                if(!votes.ContainsKey(a))votes.Add(a,new List<int>());
                votes[a].Add(value);last[a]=f[0];
            }
            foreach(var p in votes)
                if(p.Value.Count>=2&&p.Value.Distinct().Count()==1)Data.Add(p.Key,p.Value[0]);
        }
    }
    internal static int Crc(IEnumerable<byte> bytes) {
        int c=65535;
        foreach(var b in bytes){c^=b;for(int j=0;j<8;j++) c=(c&1)==1?(c>>1)^0xa001:c>>1;}
        return c;
    }
    internal static byte[] Frame(params byte[] data) {
        int c=Crc(data);
        return data.Concat(new byte[]{(byte)c,(byte)(c>>8)}).ToArray();
    }
    internal static int Word(byte[] b,int at){return b[at]*256+b[at+1];}
    internal static byte[] Query(int a) {
        Require(All.Contains(a),"不在验收读取清单");
        return Frame(1,3,(byte)(a>>8),(byte)a,0,1);
    }
    internal static byte[] Ram(int a,int v) {
        Require(Core.Contains(a),"禁止写此项");
        var item=Items.First(i=>i.Address==a);
        Require(item.Factor==0?new[]{1,10,100}.Any(k=>item.Target*k==v):v==item.Target*item.Factor,"超出模板");
        return Frame(1,6,(byte)((a>>8)&15),(byte)a,(byte)(v>>8),(byte)v);
    }
    internal static int Decode(byte[] r) {
        Require(r.Length>=5&&r[0]==1&&Crc(r)==0,"回复站号或 CRC 错误");
        if(r.Length==5&&r[1]==0x83&&r[2]==2)throw new NotSupportedException("设备返回无效地址");
        Require(r.Length==7&&r[1]==3&&r[2]==2,"非预期响应 "+BitConverter.ToString(r));
        return Word(r,3);
    }
    internal static bool Observe(byte[] bytes,Values data) {
        if(bytes.Length!=15)return false;
        int a=Word(bytes,2);
        if(!All.Contains(a)||!Query(a).SequenceEqual(bytes.Take(8)))return false;
        try{data[a]=Decode(bytes.Skip(8).ToArray());return true;}
        catch(InvalidDataException){return false;}
        catch(NotSupportedException){return false;}
    }
    internal static Values Replay(string path) {
        var data=new Values();
        var group=new List<byte>();long last=-1;
        foreach(string line in File.ReadLines(path).Skip(1)){
            string[] parts=line.Trim().Split(' ');
            if(parts.Length!=2)continue;
            long t=long.Parse(parts[0]);
            Require(t>=last,"记录时间倒序");
            if(t-last>100){Observe(group.ToArray(),data);group.Clear();}
            group.AddRange(parts[1].Split('-').Select(s=>Convert.ToByte(s,16)));
            last=t;
        }
        Observe(group.ToArray(),data);
        return data;
    }
    internal static SerialPort Open() {
        var port=new SerialPort("COM7",9600,Parity.None,8,StopBits.Two){ReadTimeout=800,WriteTimeout=800};
        try{port.Open();return port;}catch{port.Dispose();throw;}
    }
    internal static Values Listen(int seconds) {
        using(var port=Open()){
            var data=new Values();var group=new List<byte>();long last=-1;
            var watch=Stopwatch.StartNew();
            while(watch.ElapsedMilliseconds<seconds*1000){
                long t=watch.ElapsedMilliseconds;
                if(group.Count>0&&t-last>100){Observe(group.ToArray(),data);group.Clear();}
                if(port.BytesToRead>0){
                    group.Add((byte)port.ReadByte());last=t;
                    Require(group.Count<4096,"串口连续数据过长");
                }else Thread.Sleep(3);
            }
            Observe(group.ToArray(),data);return data;
        }
    }
    internal interface IBus { int Read(int a); void WriteRam(int a,int value); }
    internal class Direct:IBus,IDisposable {
        readonly SerialPort port;
        public Direct(){
            port=Open();
            try{Thread.Sleep(4000);Quiet();}catch{port.Dispose();throw;}
        }
        public void Dispose(){port.Dispose();}
        void Quiet(){Require(port.BytesToRead==0,"COM7 检测到其他通信，已停止主动操作。请使用监听模式");}
        byte[] Transfer(byte[] q) {
            Require(q.SequenceEqual(Query(Word(q,2))),"本版串口仅支持 03 读取");
            Thread.Sleep(60);Quiet();
            port.Write(q,0,q.Length);
            var r=new List<byte>();int count=q[1]==3?7:8;
            while(r.Count<count){
                r.Add((byte)port.ReadByte());
                if(r.Count==2&&(r[1]&0x80)!=0)count=5;
            }
            Thread.Sleep(50);Quiet();
            return r.ToArray();
        }
        public int Read(int a){return Decode(Transfer(Query(a)));}
        public void WriteRam(int a,int value){
            throw new NotSupportedException("只读验收版本无实机写入");
        }
    }
    internal class Memory:IBus {
        public Values Data=new Values{{0x3000,3},{0x8000,0},{0xf002,0},{0xf100,2},{0xf00b,0},{0xf00d,0},{0xf00e,0},{0xf013,1},{0xf016,2},
            {0xf008,1000},{0xf00a,24000},{0xf00c,24000},{0xf011,50},{0xf012,50},{0xf101,75},{0xf102,360},{0xf103,1580},{0xf104,10000},
            {0xf105,2900},{0xa916,200},{0xa91c,0},{0xa91d,1},{0xa918,600}};
        public int Writes;
        public int Read(int a){
            if(!Data.ContainsKey(a))throw new NotSupportedException();
            int v=Data[a];return Decode(Frame(1,3,2,(byte)(v>>8),(byte)v));
        }
        public void WriteRam(int a,int value){
            byte[] q=Ram(a,value);Writes++;
            Data[Word(q,2)|0xf000]=Word(q,4);
        }
    }
    internal static Values Scan(IBus bus) {
        var data=new Values();
        foreach(int a in All){
            try{data.Add(a,bus.Read(a));}catch(NotSupportedException){continue;}
        }
        return data;
    }
    internal static void Verify(IBus bus,Values expected,IEnumerable<int> subset) {
        foreach(var a in subset)
            Require(bus.Read(a)==expected[a],"回读或预读发生变化 "+a.ToString("X4")+"H");
    }
    internal static Values Apply(IBus bus,Values before,decimal[] profile,Action backup) {
        Values goal=Targets(before,profile);
        int[] plan=Plan(before,goal);
        Values expected=new Values(before);
        Verify(bus,expected,Guards.Concat(Core));
        if(plan.Length>0)backup();
        foreach(int a in plan){
            Verify(bus,expected,Core.Concat(Guards.Reverse()));
            bus.WriteRam(a,goal[a]);
            expected[a]=goal[a];
            Verify(bus,expected,new[]{a});
        }
        Verify(bus,expected,Core.Concat(Guards));
        return expected;
    }
}
}
