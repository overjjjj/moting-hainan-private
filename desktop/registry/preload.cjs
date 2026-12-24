const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('registry',{
 preview:(book,items,mode)=>ipcRenderer.invoke('preview',book,items,mode),
 send:(action,data)=>ipcRenderer.invoke('registry',{action,data}),
 qr:code=>ipcRenderer.invoke('qr',code)
});
