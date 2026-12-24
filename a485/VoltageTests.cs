using System;
using System.IO;
class VoltageTests {
 static void Main(){
  foreach(var r in new[]{Bus.Pack(1,3,4,19,150,1,2),Bus.Pack(1,3,0,4,19,150,1,2)}){
   var v=Bus.Voltage(r);
   if(v[0]!=5014||v[1]!=258)throw new Exception();
  }
  foreach(var r in new[]{new byte[0],Bus.Pack(1,3,2,1,2),Bus.Pack(2,3,4,19,150,1,2),Bus.Pack(1,4,4,19,150,1,2),Bus.Pack(1,131,2),new byte[]{1,3,4,19,150,1,2,0,0},Bus.Pack(1,3,0,2,19,150,1,2)}){
   try{Bus.Voltage(r);throw new Exception("accepted invalid");}catch(IOException){}
  }
  Console.WriteLine("PASS 2 formats + 7 invalid");
 }
}