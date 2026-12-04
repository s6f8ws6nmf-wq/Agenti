const { contextBridge, ipcRenderer } = require("electron");

const on = (channel, callback) => {
  ipcRenderer.on(channel, (_event, value) => callback(value));
};

contextBridge.exposeInMainWorld("agenti", {
  // agenti a poradie
  getState: () => ipcRenderer.invoke("state:get"),
  select: (id) => ipcRenderer.invoke("agent:select", id),
  move: (id, direction) => ipcRenderer.invoke("order:move", { id, direction }),
  onState: (callback) => on("state", callback),
  // navigácia a okno (panel nástrojov)
  nav: (action) => ipcRenderer.invoke("nav:go", action),
  getNav: () => ipcRenderer.invoke("nav:state"),
  onNav: (callback) => on("nav", callback),
  zoomWindow: () => ipcRenderer.invoke("window:zoom"),
  // bočný panel
  togglePanel: (tab) => ipcRenderer.invoke("panel:toggle", tab),
  close: () => ipcRenderer.invoke("panel:close"),
  getPanelTab: () => ipcRenderer.invoke("panel:get-tab"),
  setPanelTab: (tab) => ipcRenderer.invoke("panel:set-tab", tab),
  onPanelTab: (callback) => on("panel:tab", callback),
  // sťahovanie
  getDownloads: () => ipcRenderer.invoke("downloads:get"),
  downloadAction: (id, action) => ipcRenderer.invoke("downloads:action", { id, action }),
  onDownloads: (callback) => on("downloads", callback),
  // aplikácia
  getInfo: () => ipcRenderer.invoke("app:info"),
  setAppearance: (value) => ipcRenderer.invoke("app:appearance", value),
  checkUpdates: () => ipcRenderer.invoke("app:check-updates"),
  clearData: () => ipcRenderer.invoke("app:clear-data"),
});
