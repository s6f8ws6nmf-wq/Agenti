const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("agenti", {
  getState: () => ipcRenderer.invoke("state:get"),
  closeSettings: () => ipcRenderer.invoke("settings:close"),
  select: (id) => ipcRenderer.invoke("agent:select", id),
  move: (id, direction) => ipcRenderer.invoke("order:move", { id, direction }),
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("state", listener);
  },
  getDownloads: () => ipcRenderer.invoke("downloads:get"),
  downloadAction: (id, action) => ipcRenderer.invoke("downloads:action", { id, action }),
  onDownloads: (callback) => {
    const listener = (_event, list) => callback(list);
    ipcRenderer.on("downloads", listener);
  },
  onLoading: (callback) => {
    const listener = (_event, loading) => callback(loading);
    ipcRenderer.on("loading", listener);
  },
});
