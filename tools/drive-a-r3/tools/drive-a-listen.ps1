param([ValidateRange(1,180)][int]$Seconds=30)
$ErrorActionPreference='Stop'
if((Get-ItemProperty HKLM:\HARDWARE\DEVICEMAP\SERIALCOMM).'\Device\VCP0' -ne 'COM7'){
    throw 'FTDI COM7 not detected'
}
$port=[IO.Ports.SerialPort]::new('COM7',9600,[IO.Ports.Parity]::None,8,[IO.Ports.StopBits]::Two)
try {
    $port.Open()
    [Console]::WriteLine((Get-Date -Format 'yyyy-MM-dd HH:mm:ss.fff'))
    $timer=[Diagnostics.Stopwatch]::StartNew()
    while($timer.ElapsedMilliseconds -lt $Seconds*1000){
        $n=$port.BytesToRead
        if($n){
            $buf=[byte[]]::new($n)
            $n=$port.Read($buf,0,$n)
            [Console]::WriteLine("$($timer.ElapsedMilliseconds) $([BitConverter]::ToString($buf,0,$n))")
        }
        Start-Sleep -Milliseconds 5
    }
}finally{$port.Dispose()}
