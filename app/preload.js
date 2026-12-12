// Bezpečný most medzi oknom a hlavným procesom. API kľúče sem nikdy neprídu.
const { contextBridge, ipcRenderer } = require("electron");

const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);
const listen = (channel) => (cb) => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld("agenti", {
  getState: invoke("state:get"),
  countTokens: invoke("tokens:count"),
  setSettings: invoke("settings:set"),
  setProvider: invoke("provider:set"),
  setKey: invoke("key:set"),
  finishOnboarding: invoke("onboarding:finish"),
  saveCustom: invoke("custom:save"),
  getWebHistory: invoke("webhistory:list"),
  getFavorites: invoke("favorites:list"),
  saveFavorites: invoke("favorites:save"),
  webInsert: invoke("web:insert"),
  removeWebHistory: invoke("webhistory:remove"),
  webOpen: invoke("web:open"),
  deleteCustom: invoke("custom:delete"),
  resetOnboarding: invoke("onboarding:reset"),
  refreshModels: invoke("models:refresh"),

  listConvs: invoke("conv:list"),
  getConv: invoke("conv:get"),
  deleteConv: invoke("conv:delete"),
  renameConv: invoke("conv:rename"),
  setConvProvider: invoke("conv:set-provider"),

  send: invoke("chat:send"),
  retry: invoke("chat:retry"),
  choose: invoke("chat:choose"),
  stop: invoke("chat:stop"),

  addAttachments: invoke("attach:add"),
  discardAttachment: invoke("attach:discard"),
  pickAttachments: invoke("attach:pick"),

  webShow: invoke("web:show"),
  webLayout: invoke("web:layout"),
  webFreeze: invoke("web:freeze"),
  webNav: invoke("web:nav"),
  webClear: invoke("web:clear"),
  getDownloads: invoke("downloads:get"),
  downloadAction: (id, action) => ipcRenderer.invoke("downloads:action", { id, action }),

  getUsage: invoke("usage:summary"),
  setPrice: invoke("usage:set-price"),
  clearUsage: invoke("usage:clear"),

  checkUpdates: invoke("app:check-updates"),
  openExternal: invoke("app:open-external"),
  openData: invoke("app:open-data"),
  exportData: invoke("data:export"),
  clearData: invoke("data:clear"),

  onState: listen("state"),
  onDelta: listen("chat:delta"),
  onUpdate: listen("chat:update"),
  onCommand: listen("command"),
  onFullscreen: listen("fullscreen"),
  onUsageAlert: listen("usage:alert"),
  onWebState: listen("web:state"),
  onWebHistory: listen("webhistory:list"),
  onDownloads: listen("downloads:list"),
  onDownloadStarted: listen("downloads:started"),
  onWebError: listen("web:error"),
});
