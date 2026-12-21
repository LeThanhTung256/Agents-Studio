const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studio', {
  isElectron: true,
  config: () => ipcRenderer.invoke('studio:config'),
  pickFolder: () => ipcRenderer.invoke('studio:pickFolder'),
  newFolder: () => ipcRenderer.invoke('studio:newFolder'),
  openProject: (p) => ipcRenderer.invoke('studio:openProject', p),
  openPanel: (o) => ipcRenderer.invoke('studio:openPanel', o),
  trashItem: (file) => ipcRenderer.invoke('studio:trashItem', file),
  openPath: (file) => ipcRenderer.invoke('studio:openPath', file),
  showItem: (file) => ipcRenderer.invoke('studio:showItem', file),
  pickFiles: (defaultPath) => ipcRenderer.invoke('studio:pickFiles', defaultPath),
  openLauncher: () => ipcRenderer.invoke('studio:openLauncher'),
});
