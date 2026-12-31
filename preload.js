const { contextBridge, ipcRenderer, webUtils } = require('electron');
const api = { on: (c, f) => ipcRenderer.on(c, (_, d) => f(d)), pathOf: f => webUtils.getPathForFile(f) };
for (const k of ['decode', 'thumb', 'nx', 'bigJpeg', 'read', 'list', 'rename', 'protect', 'mkdir', 'roots', 'sideGet', 'sideSet', 'settings', 'setSettings', 'openFiles', 'openDir', 'saveAs', 'openAny', 'write', 'exists', 'join', 'reveal', 'confirm', 'full', 'print', 'quit', 'start', 'version']) api[k] = (...a) => ipcRenderer.invoke(k, ...a);
contextBridge.exposeInMainWorld('api', api);
