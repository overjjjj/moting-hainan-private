using System;
using System.Linq;
using System.IO;
using System.Collections.Generic;

class G3Tests {
 static void Check(bool ok,string name){
  if(!ok)throw new Exception(name);
  Console.WriteLine("PASS "+name);
 }
 static byte[] Reply(params int[] words){
  var data=new List<byte>{7,3,(byte)(2*words.Length)};
  foreach(int word in words){data.Add((byte)(word>>8));data.Add((byte)word);}
  return Bus.Pack(data.ToArray());
 }
 static void Main(){
  var bus=new Bus(7,null,true);
  int[][] requests={new[]{0x2820,1},new[]{0x2821,1},new[]{0x2830,1},new[]{0x2832,2},new[]{0x2835,2},new[]{0x2810,2}};
  var replies=new[]{Reply(129),Reply(0x0146),Reply(5287),Reply(33,49),Reply(102,3799),Reply(0x5678,0x1234)};
  int calls=0;
  bus.Exchange=q=>{
   var expected=requests[calls];
   if(!q.SequenceEqual(Bus.Frame(7,3,expected[0],expected[1])))throw new Exception("unexpected G3 query");
   return replies[calls++];
  };
  var panel=bus.ReadG3Panel();
  Check(calls==6&&panel.SequenceEqual(new[]{129,0x0146,5287,102,3799,33,49,0x5678,0x1234}),"isolated 2820/2821, grouped temperatures and output, untouched speed words");
  Check(G3.Alarm(1,0x0146)=="无报警"&&G3.Alarm(128,0x0146).Contains("轴控")&&G3.Alarm(128,0x0009).Contains("通用"),"bit 7 gates alarm and its category");
  Check(G3.Display(0x2830,5287)=="528.7 V"&&G3.Display(0x2836,3799)=="379.9 V"&&G3.Display(0x2835,102)=="10.2 A","voltage and current scale");
  Check(G3.ParameterAddress("PS00")==0x2000&&G3.ParameterAddress("PS127")==0x207f&&G3.ParameterAddress("PU00")==0x2080&&G3.ParameterAddress("PU127")==0x20ff&&G3.ParameterAddress("PA05")==0x2105&&G3.ParameterAddress("PB255")==0x22ff,"PS PU PA PB addressing");
  foreach(var bad in new[]{"PS128","PU128","PB256","PA-01","A9-00","F0-08","PC05","6040"}){
   try{G3.ParameterAddress(bad);throw new Exception("unexpected address "+bad);}catch(IOException){}
  }
  Check(true,"out-of-range and other profiles refused");
  try{bus.Write(0x2000,1);throw new Exception("G3 reached legacy control");}catch(IOException){}
  try{bus.ReadIsfPanel();throw new Exception("G3 reached C panel");}catch(InvalidOperationException){}
  Check(calls==6,"G3 does not emit legacy control or C reads");
  foreach(var bad in new[]{Bus.Pack(7,131,2),Bus.Pack(8,3,2,0,0),Reply(1,2),new byte[]{7,3,2,0,0,0,0}}){
   calls=0;bus.Exchange=q=>{calls++;return calls==1?Reply(128):bad;};
   try{bus.ReadG3Panel();throw new Exception("bad reply accepted");}catch(IOException){}
   Check(calls==2,"bad alarm reply aborts sample without retry");
  }
 }
}
