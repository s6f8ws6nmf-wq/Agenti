// Most pre okno Sťahovanie
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("downloads", {
  get: () => ipcRenderer.invoke("downloads:get"),
  action: (id, action) => ipcRenderer.invoke("downloads:action", { id, action }),
  onChange: (cb) => ipcRenderer.on("downloads", (_e, list) => cb(list)),
});
