# One local acceptance run. Fixed station, port and 03 single-word list.
$Passes=8
$ErrorActionPreference='Stop'
if((Get-ItemProperty HKLM:\HARDWARE\DEVICEMAP\SERIALCOMM).'\Device\VCP0' -ne 'COM7'){ throw 'FTDI COM7 not detected' }
function Get-ModbusCrc([byte[]]$bytes){
    $crc=65535
    foreach($b in $bytes){
        $crc=$crc -bxor $b
        for($k=0;$k -lt 8;$k++){
            if($crc -band 1){ $crc=($crc -shr 1) -bxor 40961 }
            else{ $crc=$crc -shr 1 }
        }
    }
    return $crc
}
$addresses=@(0x3000,0x8000,0xF016,0xF013,0xF100,0xF008,0xF00A,0xF00C,0xF011,0xF012,0xF101,0xF102,0xF103,0xF104,0xF105,0xA916,0xA91C,0xA91D,0xA918,0xF617)
$frames=@{}
$valid=@{}
foreach($a in $addresses){
    [byte[]]$head=1,3,($a -shr 8),($a -band 255),0,1
    $sum=Get-ModbusCrc $head
    [byte[]]$frame=$head+@(($sum -band 255),($sum -shr 8))
    if($frame.Length -ne 8 -or $frame[0] -ne 1 -or $frame[1] -ne 3 -or (Get-ModbusCrc $frame) -ne 0){throw 'bad request'}
    $frames[$a]=$frame
    $valid[$a]=@()
}

$port=[IO.Ports.SerialPort]::new('COM7',9600,[IO.Ports.Parity]::None,8,[IO.Ports.StopBits]::Two)
$port.WriteTimeout=100
$port.ReadTimeout=100
$clock=[Diagnostics.Stopwatch]::StartNew()
$dir=Join-Path (Split-Path -Parent $PSScriptRoot) 'local-data'
[void][IO.Directory]::CreateDirectory($dir)
$path=Join-Path $dir ('Review-'+(Get-Date -Format yyyyMMdd-HHmmssfff)+'.csv')
$log=[IO.StreamWriter]::new($path,$false,[Text.UTF8Encoding]::new($true))
$log.AutoFlush=$true
$log.WriteLine('Time,Pass,Address,TX,DelayMs,RX,Status,Raw')
function Wait-ReplyGap {
    $g=[Collections.Generic.List[byte]]::new()
    $until=[Math]::Min(210000.0,($clock.ElapsedMilliseconds+20000.0))
    $last=0
    while($clock.ElapsedMilliseconds -lt $until){
        if($port.BytesToRead){
            $g.Add($port.ReadByte())
            $last=$clock.ElapsedMilliseconds
            if($g.Count -gt 300){throw 'continuous data'}
        }elseif($g.Count -and $clock.ElapsedMilliseconds-$last -ge 60){
            [byte[]]$s=$g.ToArray()
            $g.Clear()
            if($s.Length -ge 8 -and $s[0] -eq 1 -and (Get-ModbusCrc $s[0..7]) -eq 0 -and $s[1] -ne 3){throw 'unexpected bus operation'}
            if($s.Length -ne 15 -or $s[0] -ne 1 -or $s[1] -ne 3 -or $s[4] -ne 0 -or $s[5] -ne 1 -or $s[8] -ne 1 -or $s[9] -ne 3 -or $s[10] -ne 2){continue}
            if((Get-ModbusCrc $s[0..7]) -ne 0 -or (Get-ModbusCrc $s[8..14]) -ne 0){continue}
            if($s[2] -eq 0x30 -and $s[3] -eq 0 -and ($s[11] -ne 0 -or $s[12] -ne 3)){throw 'not stopped'}
            if($s[2] -eq 0x80 -and $s[3] -eq 0 -and ($s[11] -ne 0 -or $s[12] -ne 0)){throw 'fault'}
            if($clock.ElapsedMilliseconds-$last -lt 105 -and !$port.BytesToRead){return}
        }else{[Threading.Thread]::Sleep(2)}
    }
    throw 'No verified idle interval'
}
try{
    $port.Open()
    Write-Output (Split-Path -Leaf $path)
    $missing=0
    for($n=1;$n -le $Passes;$n++){
        foreach($a in $addresses){
            if($valid[$a].Count -ge 2 -and ($valid[$a] | Select-Object -Unique).Count -eq 1){continue}
            [byte[]]$q=$frames[$a]
            Wait-ReplyGap
            if($port.BytesToRead){throw 'busy'}
            $start=$clock.ElapsedMilliseconds
            if($q[0] -ne 1 -or $q[1] -ne 3 -or $q[4] -ne 0 -or $q[5] -ne 1 -or (256*[int]$q[2]+$q[3]) -ne $a){throw 'unexpected request'}
            $port.Write($q,0,8)
            $stamp=Get-Date -Format 'yyyy-MM-dd HH:mm:ss.fff'
            $r=[Collections.Generic.List[byte]]::new()
            $delay=-1
            while($clock.ElapsedMilliseconds-$start -lt 165){
                if($port.BytesToRead){
                    if($delay -eq -1){$delay=$clock.ElapsedMilliseconds-$start}
                    $r.Add($port.ReadByte())
                }else{[Threading.Thread]::Sleep(2)}
            }
            [byte[]]$b=$r.ToArray()
            $status='INVALID'
            $value=''
            if(!$b.Length){$status='TIMEOUT';$missing++}
            else{
                $missing=0
                if($delay -le 100 -and $b[0] -eq 1 -and (Get-ModbusCrc $b) -eq 0){
                    if($b.Length -eq 7 -and $b[1] -eq 3 -and $b[2] -eq 2){
                        $value=256*[int]$b[3]+$b[4]
                        $status='OK'
                        $valid[$a]+=$value
                    }elseif($b.Length -eq 5 -and $b[1] -eq 131){$status="EXCEPTION-$($b[2])"}
                }
            }
            $line=@($stamp,$n,($a.ToString("X4")+'H'),[BitConverter]::ToString($q),$delay,[BitConverter]::ToString($b),$status,$value) -join ','
            $log.WriteLine($line)
            Write-Output $line
            if($status -eq 'OK' -and (($a -eq 0x3000 -and $value -ne 3) -or ($a -eq 0x8000 -and $value -ne 0))){throw 'status changed'}
            if($status -like 'EXCEPTION-*'){$valid[$a]=@($status,$status)}
            if($b.Length -gt 7 -or $missing -ge 3){throw 'unexpected traffic or repeated timeout'}
        }
    }
}finally{$port.Dispose();$log.Dispose()}
