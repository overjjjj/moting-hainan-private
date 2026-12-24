'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('readMotor301',()=>ipcRenderer.invoke('motor301:read'));
contextBridge.exposeInMainWorld('readRadio301',()=>ipcRenderer.invoke('radio301:read'));
