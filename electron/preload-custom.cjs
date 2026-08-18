const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pcbBridge', {
    executeAction: (action, payload, origin) => ipcRenderer.invoke('pcb-action', action, payload, origin),
    isElectron: true
});

