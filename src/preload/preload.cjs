// Runs sandboxed. Exposes exactly one function to the page: shipkit.call(name, args).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shipkit', {
  call: (name, args) => ipcRenderer.invoke('shipkit:call', String(name), args === undefined ? {} : args),
});
