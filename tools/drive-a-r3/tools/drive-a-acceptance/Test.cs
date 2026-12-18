using System;
using System.IO;
using System.Linq;
using System.Text;
using Values = System.Collections.Generic.Dictionary<int,int>;

namespace Hainan {
static partial class Acceptance {
    static int checks;
    static void Check(bool ok,string label) {Require(ok,label);checks++;}
    static void Refuses(Action f,string label) {
        try{f();}catch(InvalidDataException){checks++;return;}catch(System.Xml.XmlException){checks++;return;}
        throw new Exception(label);
    }
    class Silent:IBus{
        public Memory m=new Memory();
        public int Read(int a){return m.Read(a);}
        public void WriteRam(int a,int v){m.Writes++;}
    }
    static void Main(string[] args) {
        string path=Path.Combine(Folder,DefaultFile);
        var p=Load(path);
        Check(p.Length==15&&Items.Take(10).All(i=>!i.Audit)&&Items.Skip(10).All(i=>i.Audit),"group");
        string xml=File.ReadAllText(path);
        string tmp=Path.GetTempFileName();
        try{
            foreach(string bad in new[]{xml.Replace("A厂","C厂"),xml.Replace("380","381"),xml.Replace("Hz","kHz"),
                xml.Replace("</Motor>","<RatedCurrent unit=\"A\">12</RatedCurrent></Motor>"),xml.Replace("<Motor>","<Motor x=\"0\">"),
                xml.Replace("150","149"),xml.Replace("<MotorConfig","<!DOCTYPE MotorConfig><MotorConfig")}){
                File.WriteAllText(tmp,bad);
                Refuses(()=>Load(tmp),"invalid XML");
            }
        }finally{File.Delete(tmp);}
        Check(BitConverter.ToString(Query(0xf008))=="01-03-F0-08-00-01-36-C8","CRC");
        Check(!Observe(new byte[15],new Values()),"empty");
        var group=Query(0xf008).Concat(Frame(1,3,2,3,232)).ToArray();
        Check(Observe(group,new Values()),"pair");
        group[14]^=1;Check(!Observe(group,new Values()),"bad CRC");
        foreach(int addr in All.Except(Core))Refuses(()=>Ram(addr,0),"forbidden");
        Refuses(()=>Ram(0xf008,7001),"off-template");
        foreach(int unit in new[]{0,1,2}) {
            var bus=new Memory();bus.Data[0xf013]=unit;
            int saved=0;
            var pre=Scan(bus);
            var goal=Targets(pre,p);
            Check(goal[0xf011]==new[]{10,100,1000}[unit]&&goal[0xf012]==goal[0xf011]*2,"scale");
            Check(goal[0xf103]==1200&&goal[0xf104]==9333&&goal[0xf008]==7000,"nameplate");
            foreach(int a in Core)Check(Word(Ram(a,goal[a]),2)==(a&4095),"RAM address");
            var result=Apply(bus,pre,p,()=>saved++);
            Check(saved==1&&bus.Writes==9&&Core.All(a=>bus.Data[a]==goal[a])&&bus.Data[0xa91c]==0,"apply");
            Apply(bus,result,p,()=>saved++);
            Check(saved==1&&bus.Writes==9,"idempotence");
        }
        foreach(int a in Guards.Concat(Core)){
            var b=new Memory();
            var snapshot=Scan(b);snapshot.Remove(a);
            Refuses(()=>Apply(b,snapshot,p,()=>{}),"missing");
            var before=Scan(b);b.Data[a]++;
            Refuses(()=>Apply(b,before,p,()=>{}),"stale");
            Check(b.Writes==0,"premature");
        }
        foreach(int a in Guards){
            var b=new Memory();b.Data[a]=65535;
            Refuses(()=>Apply(b,Scan(b),p,()=>{}),"guard");
        }
        var x=new Memory();
        x.Data[0xf00a]=5000;x.Data[0xf00c]=5000;x.Data[0xf104]=5000;
        Check(Plan(x.Data,Targets(x.Data,p))[0]==0xf00a,"raise first");
        Refuses(()=>Apply(x,Scan(x),p,()=>{throw new InvalidDataException();}),"backup");
        Check(x.Writes==0,"no backup");
        var y=new Silent();
        Refuses(()=>Apply(y,Scan(y),p,()=>{}),"bad readback");
        Check(y.m.Writes==1,"no retry");
        var coarse=new Memory();coarse.Data[0xf016]=1;coarse.Data[0xf104]=1000;
        var rated=Items.First(i=>i.Address==0xf104);
        Check(rated.Value(coarse.Data)=="≈ 100 Hz"&&rated.Result(coarse.Data)=="目标精度不符","no rounding");
        Refuses(()=>Apply(coarse,Scan(coarse),p,()=>{}),"coarse step");
        Check(coarse.Writes==0,"no partial writes");
        coarse.Data.Remove(0xf016);
        Check(rated.Value(coarse.Data)=="待核对","unknown resolution");
        if(args.Length>0&&args[0].EndsWith(".csv")){
            var review=new Review(args[0]);
            Check(review.Valid==70&&review.Total==88,"COM7 field log");
            Check(Items.All(i=>review.Data.ContainsKey(i.Address)),"15 stable parameters");
            Check(review.Data[0xf016]==1&&review.Data[0xf100]==2&&review.Data[0xf105]==3000,"frequency evidence");
            Check(Items.First(i=>i.Address==0xa918).Value(review.Data)=="待核对","unknown time unit");
            File.WriteAllText(Path.Combine(Folder,"COM7-results.csv"),Csv(review.Data,"站号1 历史回放",review),new UTF8Encoding(true));
        }else if(args.Length>0){
            var data=Replay(args[0]);
            Check(data[0xf008]==1000&&data[0xf101]==75&&Core.Count(data.ContainsKey)==2,"COM7");
            File.WriteAllText(Path.Combine(Folder,"COM7-20261215-2237.csv"),Csv(data,"COM7 20261215 2237 实机监听"),new UTF8Encoding(true));
        }
        Console.WriteLine("PASS "+checks+" checks / 15 XML fields / RAM simulation / no serial access");
    }
}
}
