using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Collections.Generic;
using Values=System.Collections.Generic.Dictionary<int,int>;
namespace Hainan {
static partial class Acceptance {
    sealed class Fixture:ILink {
        public readonly TestLink Sim=new TestLink();
        public readonly List<byte[]> Writes=new List<byte[]>();
        public bool Shared{get;set;}
        public string Fault;
        public byte[] Transfer(byte[] q){
            Require(Crc(q)==0&&q[0]==1,"request");
            byte[] r=Sim.Transfer(q);
            if(q[1]==6){
                Writes.Add(q);
                if(Fault=="echo")r[7]^=1;
                if(Fault=="nochange")Sim.data[Word(q,2)|0xf000]=400;
                if(Fault=="audit")Sim.data[0xf617]=109;
                if(Fault=="changedFault")Sim.data[0x8000]=0x0034;
                if(Fault=="timeout")throw new IOException("timeout");
            }
            return r;
        }
        public void Dispose(){}
    }
    static int passed;
    static void Assert(bool ok){if(!ok)throw new Exception("test "+passed);passed++;}
    static void Reject(Action operation){
        try{operation();}catch(InvalidDataException){passed++;return;}catch(IOException){passed++;return;}
        throw new Exception("unexpected acceptance at "+passed);
    }
    static void Main(string[] args){
        decimal[] template=Load(Path.Combine(Folder,DefaultFile));
        var link=new Fixture();
        var app=new Delivery(link,s=>{},CancellationToken.None);
        var data=new Values();
        app.ReadAll(data,a=>{});
        Assert(data.Count==24&&Items.All(i=>data.ContainsKey(i.Address)));
        var selected=Items.Where(i=>Selectable(i,data,true)).Select(i=>i.Address).ToArray();
        Assert(selected.Length==9);
        int backup=0;
        app.ApplySelected(data,template,selected,true,false,()=>backup++,a=>{});
        Assert(app.Final.Count==24&&app.Immediate.Count==9&&backup==1&&link.Writes.Count==9);
        Assert(link.Writes.All(q=>Word(q,2)<4096)&&app.Final[0xf104]==9333);
        app.ApplySelected(new Values(app.Final),template,selected,true,false,()=>backup++,a=>{});
        Assert(backup==1&&link.Writes.Count==9);
        foreach(bool save in new[]{false,true}){
            link=new Fixture();
            var v=link.Sim.data;
            v[0xf016]=1;v[0xf00a]=v[0xf00c]=v[0xf104]=1000;v[0xf011]=400;
            app=new Delivery(link,s=>{},CancellationToken.None);data=new Values(v);
            Assert(Compare(Items[8],data)=="精度不符");
            foreach(int a in new[]{0xa91c,0xf617,0xa91d,0xf104,0xf008,0x2000,0xf002}){
                Reject(()=>app.ApplySelected(data,template,new[]{a},false,save,()=>{},n=>{}));
            }
            link.Shared=true;
            Reject(()=>app.ApplySelected(data,template,new[]{0xf011},false,save,()=>{},n=>{}));
            link.Shared=false;
            v[0xf012]=300;
            Reject(()=>app.ApplySelected(data,template,new[]{0xf011},false,save,()=>{},n=>{}));
            v[0xf012]=data[0xf012];
            Reject(()=>app.ApplySelected(data,template,new[]{0xf011},false,save,()=>{throw new IOException();},n=>{}));
            Assert(link.Writes.Count==0);
            app.ApplySelected(data,template,new[]{0xf011},false,save,()=>{},n=>{});
            Assert(link.Writes.Count==1&&app.Final[0xf011]==100&&app.Immediate[0xf011]==100&&app.Final[0xf012]==data[0xf012]);
            Assert(BitConverter.ToString(link.Writes[0])==(save?"01-06-F0-11-00-64-EB-24":"01-06-00-11-00-64-D8-24"));
        }
        foreach(string fault in new[]{"timeout","audit","echo","nochange"}){
            link=new Fixture{Fault=fault};
            app=new Delivery(link,s=>{},CancellationToken.None);
            Reject(()=>app.ApplySelected(new Values(link.Sim.data),template,new[]{0xf011},true,false,()=>{},n=>{}));
            Assert(link.Writes.Count==1);
        }
        // Validate only the decision and protocol code here. No physical ports.
        foreach(int faultCode in new[]{0x0002,0x0010,0x0032,0x0034,0x0133,0xffff}){
            var bad=new Values(new TestLink().data);bad[0x8000]=faultCode;
            Reject(()=>SelectedPlan(bad,template,new[]{0xf012},false));
        }
        foreach(int guard in new[]{0x3000,0xf002,0xa91c}){
            var bad=new Values(new TestLink().data);bad[0x8000]=0x0033;bad[guard]=1;
            Reject(()=>SelectedPlan(bad,template,new[]{0xf012},false));
        }
        link=new Fixture{Fault="changedFault"};
        link.Sim.data[0x8000]=0x0033;
        app=new Delivery(link,s=>{},CancellationToken.None);
        var bench=new Values(link.Sim.data);
        link.Shared=true;
        Reject(()=>app.ApplySelected(bench,template,new[]{0xf012},false,false,()=>{},a=>{}));
        link.Shared=false;
        link.Sim.data[0x8000]=0;
        Reject(()=>app.ApplySelected(bench,template,new[]{0xf012},false,false,()=>{},a=>{}));
        Assert(link.Writes.Count==0);
        link.Sim.data[0x8000]=0x0033;
        Reject(()=>app.ApplySelected(bench,template,new[]{0xf011,0xf012},false,false,()=>{},a=>{}));
        Assert(link.Writes.Count==1&&Word(link.Writes[0],2)==0x11);
        {
            var singleLink=new Fixture();
            singleLink.Sim.data[Deceleration]=400;
            singleLink.Sim.data[0xf013]=1;
            singleLink.Sim.data[0x8000]=PositionFault;
            var baseline=new Values(singleLink.Sim.data);
            var single=new Delivery(singleLink,s=>{},CancellationToken.None);
            var one=new[]{Deceleration};
            var pre=new Values();
            single.ReadAll(pre,a=>{},true);
            Assert(pre.Count==DecelPoints.Length&&pre[Deceleration]==400&&pre[0xf013]==1);
            Reject(()=>single.ApplySelected(pre,template,one,false,true,()=>{},a=>{},true));
            Reject(()=>single.ApplySelected(pre,template,new[]{0xf011,Deceleration},false,false,()=>{},a=>{},true));
            Reject(()=>single.ApplySelected(pre,template,new[]{0xf011},false,false,()=>{},a=>{},true));
            singleLink.Shared=true;
            Reject(()=>single.ApplySelected(pre,template,one,false,false,()=>{},a=>{},true));
            singleLink.Shared=false;
            singleLink.Sim.data[0xf013]=2;
            Reject(()=>single.ApplySelected(pre,template,one,false,false,()=>{},a=>{},true));
            singleLink.Sim.data[0xf013]=1;
            Assert(singleLink.Writes.Count==0);
            single.ApplySelected(pre,template,one,false,false,()=>{},a=>{},true);
            Assert(singleLink.Writes.Count==1&&singleLink.Writes[0][1]==6&&Word(singleLink.Writes[0],2)==0x12&&Word(singleLink.Writes[0],4)==200);
            Assert(single.Immediate[Deceleration]==200&&single.Final[Deceleration]==200);
            Assert(All.Except(one).All(a=>singleLink.Sim.data[a]==baseline[a]));
            Assert(DecelPlan(single.Final,template,one,false).Length==0);
        }
        Assert(TrialGap(515,65)&&!TrialGap(200,65)&&!TrialGap(500,120)&&!TrialGap(710,60));
        var poll=Query(0x3000).Concat(Frame(1,3,2,0,3)).ToArray();
        Assert(PollComplete(poll)&&!PollComplete(poll.Take(14).ToArray()));
        poll[12]^=1;
        Assert(!PollComplete(poll));
        Assert(TrialFrame(Ram(Deceleration,200))&&!TrialFrame(Ram(0xf011,100))&&!TrialFrame(Frame(1,6,0xf0,0x12,0,200))&&!TrialFrame(Frame(1,6,0,0x12,0,201)));
        foreach(string fault in new[]{"ok","echo","timeout","nochange","changedFault"}){
            var t=new Fixture{Shared=true,Fault=fault};
            t.Sim.data[Deceleration]=400;t.Sim.data[0x8000]=PositionFault;
            var pre=new Values(t.Sim.data);
            var one=new[]{Deceleration};
            var trial=new Delivery(t,s=>{},CancellationToken.None);
            Action send=()=>trial.ApplySelected(pre,template,one,false,false,()=>{},a=>{},true,true);
            Reject(()=>trial.ApplySelected(pre,template,one,false,true,()=>{},a=>{},true,true));
            Reject(()=>trial.ApplySelected(pre,template,new[]{0xf011,Deceleration},false,false,()=>{},a=>{},true,true));
            Reject(()=>trial.ApplySelected(pre,template,new[]{0xf011},false,false,()=>{},a=>{},true,true));
            Reject(()=>trial.ApplySelected(pre,template,one,false,false,()=>{},a=>{},false,true));
            Reject(()=>trial.ApplySelected(pre,template,one,false,false,()=>{t.Sim.data[0x3000]=1;},a=>{},true,true));
            t.Sim.data[0x3000]=3;
            Assert(t.Writes.Count==0);
            if(fault=="ok"||fault=="echo"){
                send();
                Assert(trial.Immediate[Deceleration]==200&&trial.Final[Deceleration]==200&&trial.EchoUnconfirmed==(fault=="echo"));
                Assert(All.Except(one).All(a=>pre[a]==t.Sim.data[a]));
            }else Reject(send);
            Reject(send);
            Assert(t.Writes.Count==1&&TrialFrame(t.Writes.Single()));
        }
        if(args.Length==1){
            var original=TestLink.FromCapture(args[0]);
            if(original.data[Deceleration]==400&&original.data[0xf013]==1){
                var benchLink=new Fixture{Shared=true};
                foreach(var kv in original.data)benchLink.Sim.data[kv.Key]=kv.Value;
                var sessionTrial=new Delivery(benchLink,s=>{},CancellationToken.None);
                sessionTrial.ApplySelected(original.data,template,new[]{Deceleration},false,false,()=>{},a=>{},true,true);
                Assert(benchLink.Writes.Count==1&&sessionTrial.Immediate[Deceleration]==200&&sessionTrial.Final[Deceleration]==200);
            }
            if(original.data[0x8000]==0x0033){
                var capturedState=new Values(original.data);
                var plan=SelectedPlan(capturedState,template,new[]{0xf012},false);
                Assert(plan.SequenceEqual(capturedState[Deceleration]==200?new int[0]:new[]{Deceleration}));
                var test=new Delivery(original,s=>{},CancellationToken.None);
                test.ApplySelected(capturedState,template,plan,false,false,()=>{},a=>{});
                Assert(original.writes==plan.Length&&test.Final[0x8000]==0x0033&&test.Final[0xf012]==200);
                Assert(All.Except(plan).All(a=>test.Final[a]==capturedState[a]));
                original=TestLink.FromCapture(args[0]);
            }else if(original.data[0x8000]!=0){
                Reject(()=>SelectedPlan(original.data,template,new[]{0xf012},false));
                Assert(original.writes==0);
            }
            var replay=original.TrainingCopy();
            var captured=new Values(replay.data);
            var marked=Items.Where(i=>Selectable(i,captured,false)).Select(i=>i.Address).ToArray();
            Console.WriteLine("Sample: "+String.Join(", ",marked.Select(LabelFor)));
            Assert(marked.All(a=>Core.Contains(a)));
            var session=new Delivery(replay,s=>{},CancellationToken.None);
            session.ApplySelected(captured,template,marked,false,false,()=>{},a=>{});
            Assert(replay.writes==marked.Length&&session.Final.Count==All.Length);
            Assert(All.Except(marked).All(a=>session.Final[a]==captured[a]));
        }
        Console.WriteLine("PASS "+passed+" checks, offline only, 15 items + 9 guards");
    }
}
}
