param([string]$Port,[int]$Baud,[string]$Format,[string]$Frames)
$ErrorActionPreference="Stop"
if ($Port -notmatch '^COM[1-9][0-9]{0,2}$' -or $Format -notin '8N1','8N2','8E1','8O1'){throw 'port'}
$parity=@{N='None';E='Even';O='Odd'}[$Format.Substring(1,1)]
$stop=if($Format.EndsWith('2')){'Two'}else{'One'}
$serial=[System.IO.Ports.SerialPort]::new($Port,$Baud,[System.IO.Ports.Parity]$parity,8,[System.IO.Ports.StopBits]$stop)
$serial.ReadTimeout=900
$serial.WriteTimeout=800
try{
 $serial.Open()
 foreach($text in $Frames.Split(',')){
  [byte[]]$req=[Convert]::FromBase64String($text)
  if($req.Length -ne 8 -or $req[1] -ne 3){throw 'read only'}
  $serial.DiscardInBuffer()
  $serial.Write($req,0,$req.Length)
  $data=New-Object 'System.Collections.Generic.List[byte]'
  for($i=0;$i -lt 3;$i++){$data.Add($serial.ReadByte())}
  if($data[0] -ne $req[0] -or $data[1] -ne 3){throw 'response'}
  if($data[2] -eq 0){$data.Add($serial.ReadByte())}
  if($data[$data.Count-1] -ne (2*$req[5])){throw 'length'}
  for($i=0;$i -lt (2*$req[5]+2);$i++){$data.Add($serial.ReadByte())}
  [BitConverter]::ToString($data.ToArray())
  Start-Sleep -Milliseconds 100
 }
}finally{$serial.Dispose()}
