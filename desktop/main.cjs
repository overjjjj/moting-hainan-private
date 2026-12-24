'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const path = require('node:path');

app.setName('海南变频器演示');
app.setPath('userData', app.commandLine.getSwitchValue('user-data-dir') ||
  path.join(app.getPath('appData'), 'MotingHainanDemo'));
let window;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.whenReady().then(async () => {
    ipcMain.handle('radio301:read', async event => {
      if (!window || event.sender !== window.webContents) return null;
      try {
        const file = path.join(process.env.LOCALAPPDATA,'HainanMotor','radio301.json');
        const r = JSON.parse(await require('node:fs/promises').readFile(file,'utf8'));
        const id = v => typeof v==='string' && /^[0-9A-F]{1,8}$/.test(v) ? v : null;
        const stamp = t => Number.isSafeInteger(t) && t>0 && t<=Date.now()+1000 ? t : null;
        const fix = Number.isFinite(r.Lat) && Math.abs(r.Lat)<=90 && Number.isFinite(r.Lon) && Math.abs(r.Lon)<=180 && (r.Lat!==0 || r.Lon!==0);
        return {signal:Number.isInteger(r.Signal)&&r.Signal>=0&&r.Signal<=31?r.Signal:null,
          area:id(r.Area),cell:id(r.Cell),lat:fix?r.Lat:null,lon:fix?r.Lon:null,
          signalAt:stamp(r.SignalAt),fixAt:stamp(r.FixAt),cellAt:stamp(r.CellAt)};
      } catch { return null; }
    });
    ipcMain.handle('motor301:read', async event => {
      if (!window || event.sender !== window.webContents) return null;
      try {
        const file = path.join(process.env.LOCALAPPDATA, 'HainanMotor', 'isf301.json');
        const snap = JSON.parse(await require('node:fs/promises').readFile(file,'utf8'));
        if (!Array.isArray(snap.rows) || snap.rows.length > 60 || !snap.rows.every(r =>
          Array.isArray(r) && r.length === 8 && r.every((v,i) => Number.isSafeInteger(v) && v>=0 && (!i || v<=65535)))) return null;
        return {active:snap.active===true, rows:snap.rows};
      } catch { return null; }
    });
    window = new BrowserWindow({
      width: 1440, height: 940, minWidth: 1100, minHeight: 700,
      title: '海南变频器演示 · 监控 / 小程序 / 管理后台',
      backgroundColor: '#061a34', show: false,
      webPreferences: { preload:path.join(__dirname,'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true }
    });
    window.webContents.on('page-title-updated', event => event.preventDefault());
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    const run = script => window.webContents.executeJavaScript(script);
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: '界面', submenu: [
        ...[['monitor', '监控中心', '1'], ['mini', '手机小程序', '2'], ['admin', '管理后台', '3']]
          .map(([view, label, key]) => ({ id: view, label, accelerator: 'Ctrl+' + key,
            click: () => run('App.closeModal(); App.navigate(' + JSON.stringify(view) + ')') })),
        { type: 'separator' }, { role: 'quit', label: '退出演示' }
      ] },
      { label: '编辑', submenu: [
        { role: 'undo', label: '撤销' }, { role: 'redo', label: '重做' },
        { type: 'separator' }, { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' }, { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' }
      ] },
      { label: '显示', submenu: [
        { role: 'reload', label: '刷新当前页面' },
        { role: 'togglefullscreen', label: '全屏 / 退出全屏', accelerator: 'F11' },
        { type: 'separator' }, { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' }, { role: 'zoomOut', label: '缩小' }
      ] },
      { label: '帮助', submenu: [
        { label: '演示指南', click: () => run('App.openGuide()') },
        { label: '关于此演示', click: () => dialog.showMessageBox(window, {
          type: 'info', title: '海南变频器演示 V1.2',
          message: '监控中心 · 手机小程序 · 管理后台',
          detail: 'C厂实时页只读展示本机 V3.0 的查询结果。其他页面使用演示数据。\n\n演示数据目录：' + app.getPath('userData')
        }) }
      ] }
    ]));
    window.once('ready-to-show', () => { window.maximize(); window.show(); });
    await window.loadFile(path.join(__dirname, 'dist/index.html'), { query: { view: 'monitor' } });
  }).catch(error => {
    dialog.showErrorBox('演示启动失败', error.message + '\n请完整解压软件包后重试。');
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
}
