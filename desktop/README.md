# Windows 桌面打包

复用 demo/dist 原始三端页面，通过 Electron 40.10.2 Windows x64 提供离线桌面运行环境。保留全部原始资源，增加中文三端菜单、全屏及退出入口；数据固定保存在 `%APPDATA%/MotingHainanDemo`。不需要静态服务器或另装 Node.js。

从 Electron 官方 release 获取 `electron-v40.10.2-win32-x64.zip` 后，在项目根目录运行：

```powershell
./desktop/build.ps1 -ElectronZip 'C:/path/electron-v40.10.2-win32-x64.zip'
node desktop/tests/package-smoke.cjs
```

打包脚本核对官方 SHA-256，默认创建 `release/HainanDemo-Windows-x64`；已有输出不会覆盖。测试调用现有 `tools/test-runtime.cjs` 中的 Playwright，实际启动输出 exe，使用临时独立用户目录，验证离线、三端菜单与控制联动、加密备份及退出重开持久化。测试截图位于 `output/playwright/desktop`。

将完整输出目录压缩即可分发。保留运行时许可证及项目地图、图标来源说明。该便携包未签名，不能仅分发 exe。基础 Demo 的测试仍通过 `npm run test:demo` 运行。

运行时校验值来自 [Electron v40.10.2 官方 SHA-256 清单](https://github.com/electron/electron/releases/download/v40.10.2/SHASUMS256.txt)。目录布局采用 [Electron 官方手工分发方式](https://www.electronjs.org/docs/latest/tutorial/application-distribution)。
