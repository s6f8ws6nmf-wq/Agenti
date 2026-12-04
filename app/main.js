const { app, BrowserWindow, WebContentsView, Menu, Notification, ipcMain, nativeImage, nativeTheme, shell, session, screen } = require("electron");
const fs = require("fs");
const path = require("path");
const security = require("./security");
const updater = require("./updater");

const SITE_PRELOAD = path.join(__dirname, "site-preload.js");

const AGENTS = [
  { id: "claude", name: "Claude", url: "https://claude.ai/" },
  { id: "grok", name: "Grok", url: "https://grok.com/" },
  { id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/" },
  { id: "gemini", name: "Gemini", url: "https://gemini.google.com/app" },
];

const AGENT_IDS = AGENTS.map((agent) => agent.id);

let mainWindow = null;
let siteView = null; // stránka agenta (ľavá časť okna)
let panelView = null; // bočný stĺpec Sťahovanie / Nastavenia (pravá časť)
let toolbarView = null; // sklenený panel nástrojov hore
let panelOpen = false;
let panelTab = "downloads";
const PANEL_WIDTH = 340;
const TOOLBAR_HEIGHT = 52;
const GAP = 8; // okraj okolo stránky – stránka „pláva“ na skle
const IS_MAC = process.platform === "darwin";
const UI_QUERY = { glass: IS_MAC ? "1" : "0", traffic: IS_MAC ? "1" : "0" };
let order = AGENT_IDS.slice();
let activeId = AGENT_IDS[0];

function settingsPath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function sanitizeOrder(input) {
  const clean = [];
  const seen = new Set();
  if (Array.isArray(input)) {
    for (const id of input) {
      if (AGENT_IDS.includes(id) && !seen.has(id)) {
        seen.add(id);
        clean.push(id);
      }
    }
  }
  for (const id of AGENT_IDS) {
    if (!seen.has(id)) clean.push(id);
  }
  return clean;
}

let settingsData = {};

function readSettings() {
  try {
    settingsData = JSON.parse(fs.readFileSync(settingsPath(), "utf8")) || {};
  } catch {
    settingsData = {};
  }
  order = sanitizeOrder(settingsData.order);
  if (!order.includes(activeId)) activeId = order[0];
}

function writeSettings() {
  settingsData.order = order;
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(settingsData));
}

// Jednoduché úložisko pre ďalšie nastavenia (povolenia, preskočená verzia)
const store = {
  get: (key) => settingsData[key],
  set: (key, value) => {
    settingsData[key] = value;
    try {
      writeSettings();
    } catch {}
  },
};

function agentById(id) {
  return AGENTS.find((agent) => agent.id === id) ?? AGENTS[0];
}

// ---------- Vzhľad: systémový / svetlý / tmavý ----------
const APPEARANCES = ["system", "light", "dark"];
const DEFAULT_APPEARANCE = "dark";

function appearance() {
  const value = settingsData.appearance;
  return APPEARANCES.includes(value) ? value : DEFAULT_APPEARANCE;
}

function solidColor() {
  return nativeTheme.shouldUseDarkColors ? "#1f1f21" : "#f2f1ee";
}

function applyAppearance() {
  // themeSource riadi prefers-color-scheme vo všetkých oknách aj sklo macOS
  nativeTheme.themeSource = appearance();
  const solid = solidColor();
  if (mainWindow && !mainWindow.isDestroyed() && !IS_MAC) mainWindow.setBackgroundColor(solid);
  for (const view of [toolbarView, panelView]) {
    if (view && !IS_MAC) view.setBackgroundColor(solid);
  }
  if (siteView) siteView.setBackgroundColor(nativeTheme.shouldUseDarkColors ? "#1f1f21" : "#ffffff");
}

function setAppearance(value) {
  if (!APPEARANCES.includes(value)) return;
  settingsData.appearance = value;
  try {
    writeSettings();
  } catch {}
  applyAppearance();
  broadcast();
}

function snapshot() {
  return { order, activeId, agents: AGENTS, panelOpen, panelTab, appearance: appearance() };
}

function sendPanel(channel, value) {
  for (const view of [panelView, toolbarView]) {
    if (view && !view.webContents.isDestroyed()) view.webContents.send(channel, value);
  }
}

function navState() {
  const site = siteContents();
  return {
    canGoBack: Boolean(site && site.navigationHistory.canGoBack()),
    canGoForward: Boolean(site && site.navigationHistory.canGoForward()),
    loading: Boolean(site && site.isLoading()),
    fullscreen: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()),
  };
}

function sendNav() {
  sendPanel("nav", navState());
}

function broadcast() {
  sendPanel("state", snapshot());
  buildMenu();
}

function siteContents() {
  return siteView && !siteView.webContents.isDestroyed() ? siteView.webContents : null;
}

function showAgent(id) {
  const agent = agentById(id);
  activeId = agent.id;
  if (!mainWindow || mainWindow.isDestroyed()) createMain();
  mainWindow.setTitle(agent.name);
  siteView.webContents.loadURL(agent.url);
  broadcast();
}

function openExternal(url) {
  security.openExternalSafe(url);
}

const isInAppUrl = security.isInAppUrl;

function safeFileName(name) {
  const cleaned = String(name || "subor")
    .replace(/[/\\?%*:|"<>]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "subor";
}

function uniqueDownloadPath(filename) {
  const dir = app.getPath("downloads");
  fs.mkdirSync(dir, { recursive: true });
  const safe = safeFileName(filename);
  const ext = path.extname(safe);
  const base = path.basename(safe, ext);
  let target = path.join(dir, safe);
  let index = 2;
  while (fs.existsSync(target) || reservedPaths.has(target)) {
    target = path.join(dir, `${base} ${index}${ext}`);
    index += 1;
  }
  return target;
}

// ---------- Sťahovanie ----------

const downloads = new Map();
let downloadSeq = 0;
let pushTimer = null;
let autoCloseTimer = null;
let panelOpenedByDownload = false;
let panelTouched = false;

const reservedPaths = new Set();

function isActiveState(state) {
  return state === "progressing" || state === "paused" || state === "stalled";
}

function downloadView(entry) {
  return {
    id: entry.id,
    filename: entry.filename,
    url: entry.url,
    received: entry.received,
    total: entry.total,
    speed: entry.speed,
    state: entry.state,
    startedAt: entry.startedAt,
  };
}

function downloadsSnapshot() {
  return Array.from(downloads.values())
    .sort((a, b) => b.startedAt - a.startedAt)
    .map(downloadView);
}

function updateDockProgress() {
  const active = Array.from(downloads.values()).filter((d) => isActiveState(d.state));
  if (app.dock) app.dock.setBadge(active.length ? String(active.length) : "");
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!active.length) {
    mainWindow.setProgressBar(-1);
    return;
  }
  const total = active.reduce((sum, d) => sum + (d.total || 0), 0);
  const received = active.reduce((sum, d) => sum + d.received, 0);
  if (active.some((d) => !d.total) || total <= 0) {
    mainWindow.setProgressBar(2, { mode: "indeterminate" });
  } else {
    mainWindow.setProgressBar(Math.min(received / total, 1));
  }
}

function pushDownloads(immediate) {
  const send = () => {
    pushTimer = null;
    updateDockProgress();
    sendPanel("downloads", downloadsSnapshot());
  };
  if (immediate) {
    clearTimeout(pushTimer);
    send();
  } else if (!pushTimer) {
    pushTimer = setTimeout(send, 150);
  }
}

function scheduleAutoClose() {
  clearTimeout(autoCloseTimer);
  const busy = Array.from(downloads.values()).some((d) => isActiveState(d.state));
  const failed = Array.from(downloads.values()).some((d) => d.state === "interrupted" && !d.seen);
  // panel sám zatvoríme len ak ho otvorilo sťahovanie a používateľ s ním nerobil
  if (busy || failed || !panelOpenedByDownload || panelTouched) return;
  autoCloseTimer = setTimeout(() => {
    if (panelOpen && panelTab === "downloads" && panelOpenedByDownload && !panelTouched) closePanel();
  }, 10000);
}

function isHelperWindow(win) {
  return (
    win &&
    !win.isDestroyed() &&
    win !== mainWindow
  );
}

function enableDownloads() {
  session.defaultSession.on("will-download", (_event, item, sourceContents) => {
    const savePath = uniqueDownloadPath(item.getFilename());
    reservedPaths.add(savePath);
    item.setSavePath(savePath);

    // Okno, ktoré vzniklo len kvôli sťahovaniu (about:blank / blob:), skryjeme
    // a zavrieme po dokončení, aby nezostalo prázdne okno.
    let popup = null;
    try {
      popup = sourceContents ? BrowserWindow.fromWebContents(sourceContents) : null;
    } catch {
      popup = null;
    }
    if (isHelperWindow(popup)) {
      popup.__agentiDownload = true;
      popup.hide();
    } else {
      popup = null;
    }

    const entry = {
      id: ++downloadSeq,
      item,
      filename: path.basename(savePath),
      savePath,
      url: item.getURL(),
      received: 0,
      total: item.getTotalBytes(),
      speed: 0,
      state: "progressing",
      startedAt: Date.now(),
      lastBytes: 0,
      lastTime: Date.now(),
      seen: false,
    };
    downloads.set(entry.id, entry);
    if (!panelOpen) {
      openPanel("downloads");
      panelOpenedByDownload = true;
      panelTouched = false;
    } else if (panelTab !== "downloads") {
      setPanelTab("downloads");
    }
    pushDownloads(true);

    item.on("updated", (_e, state) => {
      const now = Date.now();
      entry.received = item.getReceivedBytes();
      entry.total = item.getTotalBytes();
      const dt = (now - entry.lastTime) / 1000;
      if (dt >= 0.5) {
        const instant = (entry.received - entry.lastBytes) / dt;
        entry.speed = entry.speed ? entry.speed * 0.6 + instant * 0.4 : instant;
        entry.lastBytes = entry.received;
        entry.lastTime = now;
      }
      if (state === "interrupted") entry.state = "stalled";
      else entry.state = item.isPaused() ? "paused" : "progressing";
      pushDownloads(false);
    });

    item.once("done", (_done, state) => {
      entry.received = item.getReceivedBytes();
      entry.total = item.getTotalBytes() || entry.received;
      entry.speed = 0;
      entry.state = state; // completed | cancelled | interrupted
      entry.item = null;
      reservedPaths.delete(savePath);
      pushDownloads(true);
      if (popup && !popup.isDestroyed()) popup.destroy();

      if (Notification.isSupported() && state !== "cancelled") {
        const note = new Notification({
          title: state === "completed" ? "Súbor stiahnutý" : "Sťahovanie zlyhalo",
          body: entry.filename,
        });
        note.on("click", () => {
          if (state === "completed") shell.showItemInFolder(savePath);
          else openPanel("downloads", { focus: true });
        });
        note.show();
      }
      scheduleAutoClose();
    });
  });
}

ipcMain.handle("downloads:get", () => downloadsSnapshot());

ipcMain.handle("downloads:action", (_event, payload) => {
  const id = payload && Number(payload.id);
  const action = payload && payload.action;
  const entry = downloads.get(id);
  if (action === "clear") {
    for (const [key, d] of downloads) if (!isActiveState(d.state)) downloads.delete(key);
  } else if (action === "folder") {
    shell.openPath(app.getPath("downloads"));
  } else if (entry) {
    entry.seen = true;
    if (action === "cancel" && entry.item) entry.item.cancel();
    else if (action === "pause" && entry.item && !entry.item.isPaused()) entry.item.pause();
    else if (action === "resume" && entry.item && entry.item.canResume()) entry.item.resume();
    else if (action === "reveal" && fs.existsSync(entry.savePath)) shell.showItemInFolder(entry.savePath);
    else if (action === "open" && fs.existsSync(entry.savePath)) shell.openPath(entry.savePath);
  }
  pushDownloads(true);
  return downloadsSnapshot();
});

function attachSiteBehavior(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (!isInAppUrl(url)) {
      openExternal(url);
      return { action: "deny" };
    }
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        width: 520,
        height: 760,
        show: false,
        autoHideMenuBar: true,
        backgroundColor: "#f6f5f3",
        webPreferences: {
          preload: SITE_PRELOAD,
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          webSecurity: true,
          safeDialogs: true,
        },
      },
    };
  });
  contents.on("will-navigate", (event, url) => {
    if (isInAppUrl(url)) return;
    event.preventDefault();
    // nezabezpečené http a iné odkazy otvoríme radšej v systémovom prehliadači
    openExternal(url);
  });
  contents.on("did-create-window", (child) => {
    attachSiteBehavior(child.webContents);
    // Okno ukážeme až keď je jasné, že nejde o sťahovanie súboru.
    let shown = false;
    const reveal = () => {
      if (shown || child.isDestroyed() || child.__agentiDownload) return;
      shown = true;
      child.show();
    };
    child.webContents.on("did-navigate", (_e, url) => {
      if (/^https?:/i.test(url)) setTimeout(reveal, 250);
    });
    child.once("ready-to-show", () => setTimeout(reveal, 900));
    setTimeout(reveal, 2500);
  });
}

function windowStatePath() {
  return path.join(app.getPath("userData"), "window.json");
}

function readWindowState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(windowStatePath(), "utf8"));
    const width = Number(parsed.width);
    const height = Number(parsed.height);
    if (width < 760 || height < 520) return null;
    const state = {
      width: Math.round(width),
      height: Math.round(height),
      maximized: Boolean(parsed.maximized),
    };
    if (Number.isFinite(parsed.x)) state.x = Math.round(parsed.x);
    if (Number.isFinite(parsed.y)) state.y = Math.round(parsed.y);
    return state;
  } catch {
    return null;
  }
}

function placeOnScreen(state) {
  const fallback = { width: 1280, height: 840, maximized: false };
  if (!state) return fallback;
  const maximized = Boolean(state.maximized);
  if (!Number.isFinite(state.x) || !Number.isFinite(state.y)) {
    const area = screen.getPrimaryDisplay().workArea;
    return {
      width: Math.min(state.width, area.width),
      height: Math.min(state.height, area.height),
      maximized,
    };
  }
  const displays = screen.getAllDisplays();
  const visible = displays.some((display) => {
    const area = display.workArea;
    return (
      state.x < area.x + area.width - 80 &&
      state.x + state.width > area.x + 80 &&
      state.y < area.y + area.height - 80 &&
      state.y + 40 > area.y
    );
  });
  if (!visible) {
    const area = screen.getPrimaryDisplay().workArea;
    return {
      width: Math.min(state.width, area.width),
      height: Math.min(state.height, area.height),
      maximized,
    };
  }
  return state;
}

let saveTimer = null;

function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const maximized = mainWindow.isMaximized();
  const bounds = maximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
  fs.mkdirSync(path.dirname(windowStatePath()), { recursive: true });
  fs.writeFileSync(
    windowStatePath(),
    JSON.stringify({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      maximized,
    }),
  );
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveWindowState, 200);
}

const SITE_PREFERENCES = {
  preload: SITE_PRELOAD,
  nodeIntegration: false,
  contextIsolation: true,
  sandbox: true,
  webSecurity: true,
  safeDialogs: true,
  spellcheck: true,
};

function layout() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const { width, height } = mainWindow.getContentBounds();
  const top = TOOLBAR_HEIGHT;
  const panelWidth = panelOpen ? Math.min(PANEL_WIDTH, Math.max(0, width - 420)) : 0;
  const siteRight = panelOpen ? width - panelWidth : width - GAP;
  if (toolbarView) toolbarView.setBounds({ x: 0, y: 0, width, height: top });
  if (siteView) {
    siteView.setBounds({ x: GAP, y: top, width: Math.max(0, siteRight - GAP), height: Math.max(0, height - top - GAP) });
  }
  if (panelView) panelView.setBounds({ x: width - panelWidth, y: top, width: panelWidth, height: Math.max(0, height - top) });
}

function setPanelTab(tab) {
  panelTab = tab === "settings" ? "settings" : "downloads";
  sendPanel("panel:tab", panelTab);
  broadcast();
}

function openPanel(tab, options = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) createMain();
  clearTimeout(autoCloseTimer);
  panelOpenedByDownload = false;
  panelTouched = Boolean(options.focus);
  setPanelTab(tab);
  if (!panelOpen) {
    panelOpen = true;
    mainWindow.contentView.addChildView(panelView);
    layout();
  }
  pushDownloads(true);
  broadcast();
  if (options.focus) panelView.webContents.focus();
}

function closePanel() {
  clearTimeout(autoCloseTimer);
  if (!panelOpen) return;
  panelOpen = false;
  panelOpenedByDownload = false;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.contentView.removeChildView(panelView);
    layout();
    const site = siteContents();
    if (site) site.focus();
  }
  broadcast();
}

function togglePanel(tab) {
  if (!tab) {
    if (panelOpen) closePanel();
    else openPanel(panelTab, { focus: true });
    return;
  }
  if (panelOpen && panelTab === tab) closePanel();
  else openPanel(tab, { focus: true });
}

function createMain() {
  readSettings();
  activeId = order[0];
  panelOpen = false;
  const saved = placeOnScreen(readWindowState());
  const options = {
    width: saved.width,
    height: saved.height,
    minWidth: 760,
    minHeight: 520,
    show: false,
    title: agentById(activeId).name,
    backgroundColor: solidColor(),
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
  };
  if (IS_MAC) {
    // natívne sklo macOS pod celým oknom, bez klasického titulkového pruhu
    Object.assign(options, {
      titleBarStyle: "hiddenInset",
      trafficLightPosition: { x: 18, y: 18 },
      vibrancy: "under-window",
      visualEffectState: "followWindow",
      backgroundColor: "#00000000",
    });
  }
  if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    options.x = saved.x;
    options.y = saved.y;
  }
  mainWindow = new BrowserWindow(options);

  const uiPreferences = {
    preload: path.join(__dirname, "preload.js"),
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
  };
  const lockUi = (contents) => {
    contents.on("will-navigate", (event) => event.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
  };

  toolbarView = new WebContentsView({ webPreferences: uiPreferences });
  toolbarView.setBackgroundColor(IS_MAC ? "#00000000" : solidColor());
  toolbarView.webContents.loadFile(path.join(__dirname, "toolbar.html"), { query: UI_QUERY });
  lockUi(toolbarView.webContents);
  mainWindow.contentView.addChildView(toolbarView);

  siteView = new WebContentsView({ webPreferences: SITE_PREFERENCES });
  siteView.setBackgroundColor(nativeTheme.shouldUseDarkColors ? "#1f1f21" : "#ffffff");
  try {
    siteView.setBorderRadius(12);
  } catch {}
  mainWindow.contentView.addChildView(siteView);
  attachSiteBehavior(siteView.webContents);
  for (const ev of ["did-start-loading", "did-stop-loading", "did-navigate", "did-navigate-in-page"]) {
    siteView.webContents.on(ev, sendNav);
  }

  panelView = new WebContentsView({ webPreferences: uiPreferences });
  panelView.setBackgroundColor(IS_MAC ? "#00000000" : solidColor());
  panelView.webContents.loadFile(path.join(__dirname, "panel.html"), { query: UI_QUERY });
  lockUi(panelView.webContents);
  panelView.webContents.on("focus", () => {
    panelTouched = true;
    clearTimeout(autoCloseTimer);
  });

  layout();
  mainWindow.on("resize", () => {
    layout();
    scheduleSave();
  });
  mainWindow.on("move", scheduleSave);
  mainWindow.on("enter-full-screen", sendNav);
  mainWindow.on("leave-full-screen", sendNav);
  mainWindow.on("close", () => {
    clearTimeout(saveTimer);
    saveWindowState();
  });

  let shown = false;
  const reveal = () => {
    if (shown || !mainWindow || mainWindow.isDestroyed()) return;
    shown = true;
    if (saved.maximized) mainWindow.maximize();
    mainWindow.show();
    layout();
    siteView.webContents.focus();
  };
  siteView.webContents.once("dom-ready", reveal);
  setTimeout(reveal, 3000);
  mainWindow.on("focus", () => {
    const site = siteContents();
    if (site && !(panelOpen && panelView.webContents.isFocused())) site.focus();
  });

  siteView.webContents.loadURL(agentById(activeId).url);
  mainWindow.on("closed", () => {
    mainWindow = null;
    siteView = null;
    panelView = null;
    toolbarView = null;
    panelOpen = false;
  });
}

function moveAgent(id, direction) {
  const index = order.indexOf(id);
  const next = index + direction;
  if (index < 0 || next < 0 || next >= order.length) return snapshot();
  const copy = order.slice();
  const [item] = copy.splice(index, 1);
  copy.splice(next, 0, item);
  order = copy;
  writeSettings();
  broadcast();
  return snapshot();
}

function buildMenu() {
  const agentItems = order.map((id, index) => {
    const agent = agentById(id);
    return {
      label: agent.name,
      accelerator: `CmdOrCtrl+${index + 1}`,
      type: "radio",
      checked: agent.id === activeId,
      click: () => showAgent(agent.id),
    };
  });
  const template = [
    {
      label: "Agenti",
      submenu: [
        ...agentItems,
        { type: "separator" },
        {
          label: "Nastavenia",
          accelerator: "CmdOrCtrl+,",
          type: "checkbox",
          checked: panelOpen && panelTab === "settings",
          click: () => togglePanel("settings"),
        },
        {
          label: "Vzhľad",
          submenu: [
            ["system", "Systémový"],
            ["light", "Svetlý"],
            ["dark", "Tmavý"],
          ].map(([value, label]) => ({
            label,
            type: "radio",
            checked: appearance() === value,
            click: () => setAppearance(value),
          })),
        },
        {
          label: "Skontrolovať aktualizácie…",
          click: () => updater.check(true),
        },
        {
          label: "Vymazať údaje prehliadača…",
          click: async () => {
            const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
            if (await security.clearBrowsingData(parent, store)) showAgent(activeId);
          },
        },
        { type: "separator" },
        { role: "hide", label: "Skryť Agenti" },
        { role: "hideOthers", label: "Skryť ostatné" },
        { role: "unhide", label: "Zobraziť všetky" },
        { type: "separator" },
        { role: "quit", label: "Ukončiť Agenti" },
      ],
    },
    {
      label: "Upraviť",
      submenu: [
        { role: "undo", label: "Späť" },
        { role: "redo", label: "Znova" },
        { type: "separator" },
        { role: "cut", label: "Vystrihnúť" },
        { role: "copy", label: "Kopírovať" },
        { role: "paste", label: "Vložiť" },
        { role: "selectAll", label: "Vybrať všetko" },
      ],
    },
    {
      label: "Okno",
      submenu: [
        {
          label: "Znova načítať",
          accelerator: "CmdOrCtrl+R",
          click: () => siteContents()?.reload(),
        },
        {
          label: "Späť",
          accelerator: "CmdOrCtrl+[",
          click: () => {
            const site = siteContents();
            if (site?.navigationHistory.canGoBack()) site.navigationHistory.goBack();
          },
        },
        {
          label: "Dopredu",
          accelerator: "CmdOrCtrl+]",
          click: () => {
            const site = siteContents();
            if (site?.navigationHistory.canGoForward()) site.navigationHistory.goForward();
          },
        },
        { type: "separator" },
        {
          label: "Sťahovanie",
          accelerator: "Alt+CmdOrCtrl+L",
          type: "checkbox",
          checked: panelOpen && panelTab === "downloads",
          click: () => togglePanel("downloads"),
        },
        {
          label: panelOpen ? "Skryť bočný panel" : "Zobraziť bočný panel",
          accelerator: "CmdOrCtrl+Shift+S",
          click: () => (panelOpen ? closePanel() : openPanel(panelTab, { focus: true })),
        },
        {
          label: "Stiahnuté súbory",
          click: () => shell.openPath(app.getPath("downloads")),
        },
        { type: "separator" },
        { role: "minimize", label: "Minimalizovať" },
        { role: "zoom", label: "Zväčšiť" },
        { role: "close", label: "Zavrieť" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.handle("state:get", () => snapshot());

const fromPanel = (event) =>
  (panelView && event.sender === panelView.webContents) || (toolbarView && event.sender === toolbarView.webContents);

ipcMain.handle("nav:state", () => navState());
ipcMain.handle("nav:go", (event, action) => {
  if (!fromPanel(event)) return;
  const site = siteContents();
  if (!site) return;
  if (action === "back" && site.navigationHistory.canGoBack()) site.navigationHistory.goBack();
  else if (action === "forward" && site.navigationHistory.canGoForward()) site.navigationHistory.goForward();
  else if (action === "reload") site.reload();
  site.focus();
});
ipcMain.handle("panel:toggle", (event, tab) => {
  if (!fromPanel(event)) return;
  togglePanel(tab === "settings" || tab === "downloads" ? tab : undefined);
});
ipcMain.handle("window:zoom", (event) => {
  if (!fromPanel(event) || !mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});

ipcMain.handle("panel:close", (event) => {
  if (fromPanel(event)) closePanel();
});
ipcMain.handle("panel:get-tab", () => panelTab);
ipcMain.handle("panel:set-tab", (event, tab) => {
  if (!fromPanel(event)) return;
  panelTouched = true;
  setPanelTab(tab);
});
ipcMain.handle("app:appearance", (event, value) => {
  if (fromPanel(event)) setAppearance(value);
  return snapshot();
});
ipcMain.handle("app:info", () => ({ version: app.getVersion(), electron: process.versions.electron }));
ipcMain.handle("app:check-updates", (event) => {
  if (fromPanel(event)) updater.check(true);
});
ipcMain.handle("app:clear-data", async (event) => {
  if (!fromPanel(event)) return;
  if (await security.clearBrowsingData(mainWindow || undefined, store)) showAgent(activeId);
});

ipcMain.handle("agent:select", (event, id) => {
  if (!fromPanel(event) || !AGENT_IDS.includes(id)) return snapshot();
  if (id !== activeId) showAgent(id);
  else siteContents()?.focus();
  return snapshot();
});

ipcMain.handle("order:move", (_event, payload) => {
  const id = payload && payload.id;
  const direction = payload && payload.direction;
  if (!AGENT_IDS.includes(id) || (direction !== -1 && direction !== 1)) return snapshot();
  return moveAgent(id, direction);
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow || mainWindow.isDestroyed()) createMain();
    else {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    // Ikona v Docku hneď po aktualizácii (macOS si ikonu balíka niekedy dlho pamätá)
    if (app.dock) {
      const icon = nativeImage.createFromPath(path.join(__dirname, "icon.png"));
      if (!icon.isEmpty()) app.dock.setIcon(icon);
    }
    readSettings();
    applyAppearance();
    nativeTheme.on("updated", () => {
      applyAppearance();
      broadcast();
    });
    security.install(store);
    enableDownloads();
    buildMenu();
    createMain();
    updater.start({
      store,
      getWindow: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
    });
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createMain();
    });
  });

  app.on("window-all-closed", () => {
    app.quit();
  });
}
