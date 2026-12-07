// Runs sandboxed. Exposes the minimal API the renderer may use; IPC methods are added in M2.
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('shipkit', {});
