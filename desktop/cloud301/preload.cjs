const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('cloud301',{
 qr:code=>ipcRenderer.invoke('qr',code),
 listen:callback=>ipcRenderer.on('reading',(_,data)=>callback(data)),
 refresh:()=>ipcRenderer.send('refresh')
});
