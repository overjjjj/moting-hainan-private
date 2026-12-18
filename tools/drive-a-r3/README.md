# A 厂调试资料与现场程序

来源为 overjjjj/moting-hainan 的 10e4b3fc9e06124d893a2e3c761770e0e2287e46。此目录保留独立调试工具及历史记录。桌面助手含实机写入功能，现场包不包含该助手、样本或模拟器。

## 后台核对

打开电机档案，选择 A 厂 PFC25M 的档案，进入「A厂参数核对」。仅适用于 PFC25M-T7.5KW-RB、站号 1、单台设备同一配置周期的记录。站号不能确认设备身份，导入前需核对来源。可下载 A-7.5kW.xml。

支持 COM7 原始读取 CSV 和 R3 成对 TX/RX 读取日志。每项至少两次有效且一致才显示。切换文件后重新计算，结果只保留在当前页面。调试文件不参与实时监控、安装签认或控制。

## 本地复测

在仓库根目录执行，最后一条命令的参数为已构建的现场包路径。

~~~powershell
node --test --test-isolation=none tools/drive-a-r3/demo/tests/drive-a.test.cjs tools/drive-a-r3/demo/tests/drive-a-transfer.test.cjs
node backend/field/preset-test.cjs ../HainanField
~~~

参见[台架记录](docs/drive-a-records/README.md)和[单台联调方案](docs/A厂单台联调与交货验收方案V2.md)。12 月 15 日记录有 70 组有效报文，12 月 16 日的预读为另一次采集。后续 F0-18 的 RAM 试写不能替代断电保持测试。
