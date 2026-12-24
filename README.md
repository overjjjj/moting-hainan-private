# 海南电机监控与远程控制

**三人开工基线 · 2026-12-24**　现场程序以 E5c 对应开发源码为基础，含微信小程序、A 厂 R3、C 厂 ISF100B 和 V0.5 通用用电统计。受控测试前请先读 [三人分工方案](docs/team/00_总方案/海南电机监控与远程控制_三人分工方案.pdf) 和 [任务与现场验收表](docs/team/00_总方案/三人任务与现场验收跟踪表.xlsx)。

| 分工 | 开发分支 | 第一次交接 |
| --- | --- | --- |
| [甲 · 设备与现场](docs/team/01_甲_设备现场) | `codex/device-field` | 核实首台铭牌、变频器、模块与采样证据 |
| [乙 · 服务与数据](docs/team/02_乙_服务与数据) | `codex/backend-data` | 提供在线、失联及拒绝访问样例，维护接口与主表 |
| [丙 · 三端与验收](docs/team/03_丙_三端验收) | `codex/apps-acceptance` | 对照原 Demo 逐页复核，分别记录浏览器和微信真机结果 |

默认分支 `codex/field-delivery` 保存共同基线。三个人各用自己的分支，按任务编号提交，交叉复核后再合入默认分支。既有 `codex/field-drive-a` 保留 A 厂历史版本。新电脑可用以下命令取回自己的分支，例子为甲。

```powershell
git clone --branch codex/device-field https://github.com/overjjjj/moting-hainan-private.git
cd moting-hainan-private
python tools/verify-manifest.py
```

### 开发入口

- [现场网关与安装](backend/field) 包含本地 SQLite、工人安装、证据、监控与单机调试。[通信状态](backend/field/通信状态.md) 区分网关、从站、心跳和业务上报。
- [设备通信](a485)、[A 厂 R3](tools/drive-a-r3)、[上行试点](backend/uplink)、[档案与绑定](backend/registry)、[故障库](backend/faults) 和 [桌面工具](desktop) 分别维护。[历史回放](backend/postgres) 与真实上报分库。
- [原三端 Demo](demo) 保留界面参考与离线示例。后台、手机白底黑字，海南大屏深色只读。[微信源码](miniprogram) 需配置受控服务与正式身份后再做真机验证。普通扫码仅看当前状态。
- [V0.3 现场验收、GPS、围栏与地下 4G](docs/plan/V0.3) · [V0.4 总体框架与用电](docs/plan/V0.4) · [V0.5 用电与 Excel](docs/plan/V0.5/通用电量计算与Excel导出开发说明_V0.5.md) · [现场复测表](docs/field) · [开发文档目录](docs)。
- [早期数据库及通信设计](handoff/07%20后续开发与远程调试) 与历史版本说明供追溯。以当前专项文档和实际版本为准。历史文档可能引用原电脑的独立运行包、测试目录或未随库分发的资料。签约、生产和真机验收状态以实测记录为准。

### 离线复核与交付边界

现场包用 Windows、Node.js 24、.NET Framework 4.8 构建。除下文依赖，还需 MQTTnet 4.3.7.1207 的 `lib/net48/MQTTnet.dll`，放到仓库 `a485/` 内，仅在本机使用。保留 `a485/MQTTnet-license.txt`。用全新目录构建，勿覆盖现用网关。下文旧说明中的依赖目录仍对应构建脚本。仓库的 npm 脚本面向原 Demo，不能替代现场包构建。

构建后在仓库根目录执行以下隔离测试。浏览器复核另需 Playwright 和 Edge，见 [复测说明](tools/energy-review/复测与交付.md)。以下命令不要求现场设备。

```powershell
node --no-warnings backend/field/a17-test.cjs ../HainanField
node --no-warnings backend/field/power-test.cjs ../HainanField
node --no-warnings tools/energy-review/review.cjs ../HainanField
```

通用用电按小时选择一种经核实的来源，缺测留空。按有效小时计算均值并列出周、月和年度数。未核准实际计量来源前不得把估算当实测。真实远程控制、地下回传、定位质量与正式微信分别验收。

**仅限内部协作。** 现有试点代码保留测试地址、主题约定和本机配置路径。不要将设备凭据、真实用户库、现场照片、授权链接或私钥提交到版本库。现场调试路径有真实写入能力。未经现场批准、联锁及实际反馈核验，保持禁用，不启动现场服务。云端、设备和微信均不会因本次源码同步自动部署。

---

下列内容保留原现场分支的构建说明。


## 海南电机监控现场程序

2026-12-17 三端全页修订版，含管理后台、手机浏览器和只读大屏。现场包由 backend/field/build.ps1 生成。demo/dist 仅供构建提取界面资源，不作为现场入口。

## Windows 离线构建

使用 Node.js 24（验证版本 24.14.0）和 Windows PowerShell。提前准备下列依赖，路径对应 build.ps1 默认值。

- qrcode-terminal 0.12.0 位于 D:/nodejs/node_modules/npm/node_modules/qrcode-terminal
- jsqr 1.4.0 位于 $env:TEMP/hn-wechat-test-20261215/node_modules/jsqr，可通过 -Scanner 指定
- exceljs 4.4.0 位于 $env:TEMP/hn-book-1216/node_modules/exceljs

在仓库根目录运行，输出目录须不存在。

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\backend\field\build.ps1 -Destination ..\HainanField -Seed .\backend\field\acceptance-seed.json
~~~

构建完成后自动执行离线自检。故障字典包含 93 项。交付说明见生成目录的交付清单.txt。自检不代表现场设备、地下 4G 或微信实测通过。
