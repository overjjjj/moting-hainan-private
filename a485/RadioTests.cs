using System;
using System.Text;
class RadioTests{
 static void Check(bool yes){if(!yes)throw new Exception("radio check failed");}
 static void Main(){
  var r=new Radio();
  Check(!r.Read(Bus.Pack(1,3,4,19,136,0,0)));
  Check(r.Read(Encoding.ASCII.GetBytes("\r\n+CSQ: 0,99\r\nOK\r\n"))&&r.Signal==0);
  Check(r.Read(Encoding.ASCII.GetBytes("+GPS: Lac:0x581b,CellId:0x0b8aa201"))&&r.Area=="581B"&&r.Cell=="0B8AA201"&&r.Lat==null);
  Check(r.Read(Encoding.ASCII.GetBytes("CSQ=25;GPS=e78a,588b833;GPSINFO=19.2381,110.451"))&&r.Signal==25&&r.Lat==19.2381&&r.Lon==110.451);
  Check(r.Read(Encoding.ASCII.GetBytes("+GPSINFO: 30.1842195,120.2400433\r\nOK"))&&r.Lat==30.1842195);
  Check(r.Read(Encoding.ASCII.GetBytes("+CSQ: 99,99"))&&r.Signal==null);
  Check(r.Read(Encoding.ASCII.GetBytes("+GPSINFO:0,0"))&&r.Lat==null);
  Check(r.Read(Encoding.ASCII.GetBytes("+GPSINFO: 91,110"))&&r.Lat==null);
  Check(!r.Read(Encoding.ASCII.GetBytes("random message")));
  Console.WriteLine("PASS CSQ 0 and unknown, cell, named heartbeat, GPSINFO, invalid coordinates, binary isolation");
 }
}
