# 海南电机调试助手 V2.6

支持本地 485、MQTT 模拟及 C 厂 ISF100B 的被动监听与手动只读查询。默认启动本机模拟。

## Windows 构建

安装 .NET Framework 4.8 开发环境，从 NuGet 的 MQTTnet 4.3.7.1207 取 lib/net48/MQTTnet.dll 放到当前目录。在 PowerShell 中执行以下命令。

~~~powershell
& "$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /codepage:65001 /target:winexe /out:Motor-V2.6.exe /r:MQTTnet.dll /resource:MQTTnet.dll,MQTTnet.dll Parameter.cs ParamPage.cs Boot.cs Desk.cs Readout.cs Reports.cs Remote.cs Bus.cs Link.cs
~~~

## 通用参数读写

海南电机监控调试助手 V2.6  |  Windows .NET Framework 4.8
双击 Motor-V2.6.exe，进入顶部「参数读写」。旧版设置不需要卸载。主界面默认模拟。

公共 MQTT · 只读
当前预设的公共主题只允许读取参数。点击连接并订阅，成功后点击读取当前值。实测 A9-01 原始值为 1，期间发生过一次 CRC 校验失败，复测读到 1。校验失败的结果不采纳，具体原因未确定。公共消息来源无法认证，需面板复核。

远程读写 · 专用 MQTT
1. 现场 DTU 和调试端使用同一个具备账号和设备级主题权限的专用服务。确认主题只绑定目标设备，暂停模块自动轮询，避免多端同时查询。软件无法自行验证主题的独占性。
2. 填写服务器域名、TLS 端口、用户名、密码、上行和下行主题。默认证书由 Windows 验证。自签名服务器可选择管理员提供的 DER 格式服务器公钥证书，域名和有效期仍须正确。不导入私钥。
3. 点击连接并订阅。读取后核对面板、参数用途和可写范围。临时参数可能立即生效。确认设备安全停机，设置目标原值，选择临时写入 RAM，核对窗口中的设备和参数后人工确认。只有明确需要持久化时才选保存到设备。
4. 同一连接内复核原值、检查写入应答并回读。断线或参数改变后先重新读取。若已发送写入但回读失败，结果未知，请先现场确认。程序不自动重发写入。点击断开连接后可修改服务器参数。

测试记录
本机独立 TLS 服务、客户端和模拟设备已验证 A9-01 从 1 临时写至 2 并回读，证书不符时拒绝连接。本地模拟和 MQTT 模拟也已通过。未向现场写入，实际 DTU 专用通道与 485 实机读写仍需联调。

## C厂远程监测

点击主界面右上角「C厂远程监测」。可选 Mosquitto 或 EMQX 公共测试服务。公共主题无法确认数据来源，仅供联调。不要在公共测试通道执行实机控制。
可在编译时增加 /resource:本地预设文件路径,topic.txt 引用仓库外的单行 UTF-8 文件，三个值依次为 Mosquitto 上行、EMQX 上行和 EMQX 下行，以 | 分隔。也可在工具内输入。ISF_UP_TOPIC 只覆盖第一个值。

- 监听电压适用于站号 1 的 1002、1003 上报。母线电压按厂家示例除以 10。
- 监听扩展适用于 1001 起连续七字。频率、电流和转速保留实机原值。两种监听均不发送查询。
- 单次查询需核对上下行主题并暂停其他轮询。先检查是否存在上报，再手动确认执行。依次读 1001 起七字、3000、8000。任一步异常则断开。状态和故障的回复不带地址，需要独占查询。模拟倍率不能当作实机标定值。

## 本机自测

ParamTests、ReadoutTests、VoltageTests、IsfTests、RemoteTests、Tests 分别编译成控制台程序。各自带上 Parameter.cs、Readout.cs、Bus.cs、Link.cs 和 MQTTnet.dll 引用，运行时将 DLL 放在测试程序旁。图形程序以 --report-test 启动可测试模拟上报，并在工作目录保存报告与截图。

PrivateTests.cs 使用本机临时证书测试专用连接的读写和证书不匹配。使用与 ParamTests 相同的编译依赖。
