# 海南电机监控现场程序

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
