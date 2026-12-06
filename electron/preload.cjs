const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ciberespai', {
  snapshot: () => ipcRenderer.invoke('state:get'),
  action: (name, payload) => ipcRenderer.invoke('action', name, payload),
  search: (query) => ipcRenderer.invoke('search', query),
  exportHistory: () => ipcRenderer.invoke('history:export'),
  exportHistoryJson: () => ipcRenderer.invoke('history:exportJson'),
  i18n: () => ipcRenderer.invoke('i18n:get'),
  onState: (callback) => {
    const handler = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on('state', handler);
    return () => ipcRenderer.removeListener('state', handler);
  },
  onLog: (callback) => {
    const handler = (_event, entry) => callback(entry);
    ipcRenderer.on('log', handler);
    return () => ipcRenderer.removeListener('log', handler);
  },
});
