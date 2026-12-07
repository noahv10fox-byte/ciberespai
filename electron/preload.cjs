const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ciberespai', {
  snapshot: () => ipcRenderer.invoke('state:get'),
  action: (name, payload) => ipcRenderer.invoke('action', name, payload),
  search: (query) => ipcRenderer.invoke('search', query),
  notify: (title, body) => ipcRenderer.invoke('notify', title, body),
  metrics: () => ipcRenderer.invoke('metrics:get'),
  resizeWindow: (size) => ipcRenderer.invoke('window:resize', size),
  alwaysOnTop: (on) => ipcRenderer.invoke('window:alwaysOnTop', on),
  syncRead: (path) => ipcRenderer.invoke('sync:read', path),
  syncWrite: (path, data) => ipcRenderer.invoke('sync:write', path, data),
  pluginsList: () => ipcRenderer.invoke('plugins:list'),
  pluginsRead: (name) => ipcRenderer.invoke('plugins:read', name),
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
