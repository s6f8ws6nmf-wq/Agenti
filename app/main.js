const { app, BrowserWindow, Menu, Notification, ipcMain, nativeImage, shell, session, screen } = require("electron");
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
let settingsWindow = null;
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

function snapshot() {
  return { order, activeId, agents: AGENTS };
}

function broadcast() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.webContents.send("state", snapshot());
  }
  buildMenu();
}

function showAgent(id) {
  const agent = agentById(id);
  activeId = agent.id;
  if (!mainWindow || mainWindow.isDestroyed()) createMain();
  mainWindow.setTitle(agent.name);
  mainWindow.loadURL(agent.url);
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

let downloadsWindow = null;
const downloads = new Map();
let downloadSeq = 0;
let pushTimer = null;
let autoCloseTimer = null;
let downloadsTouched = false;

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
    if (downloadsWindow && !downloadsWindow.isDestroyed()) {
      downloadsWindow.webContents.send("downloads", downloadsSnapshot());
    }
  };
  if (immediate) {
    clearTimeout(pushTimer);
    send();
  } else if (!pushTimer) {
    pushTimer = setTimeout(send, 150);
  }
}

function positionDownloadsWindow() {
  const width = 440;
  const height = 360;
  let area = screen.getPrimaryDisplay().workArea;
  let x = area.x + area.width - width - 24;
  let y = area.y + 24;
  if (mainWindow && !mainWindow.isDestroyed()) {
    const b = mainWindow.getBounds();
    area = screen.getDisplayMatching(b).workArea;
    x = Math.min(b.x + b.width - width - 16, area.x + area.width - width);
    y = Math.max(b.y + 64, area.y);
  }
  return { x: Math.round(x), y: Math.round(y), width, height };
}

function showDownloadsWindow(focus) {
  clearTimeout(autoCloseTimer);
  if (downloadsWindow && !downloadsWindow.isDestroyed()) {
    if (focus) downloadsWindow.show();
    else if (!downloadsWindow.isVisible()) downloadsWindow.showInactive();
    pushDownloads(true);
    return;
  }
  downloadsTouched = Boolean(focus);
  downloadsWindow = new BrowserWindow({
    ...positionDownloadsWindow(),
    minWidth: 360,
    minHeight: 200,
    show: false,
    title: "Sťahovanie",
    minimizable: false,
    fullscreenable: false,
    backgroundColor: "#f3efe6",
    parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  downloadsWindow.setMenuBarVisibility(false);
  downloadsWindow.loadFile(path.join(__dirname, "downloads.html"));
  downloadsWindow.once("ready-to-show", () => {
    if (!downloadsWindow || downloadsWindow.isDestroyed()) return;
    if (focus) downloadsWindow.show();
    else downloadsWindow.showInactive();
    pushDownloads(true);
  });
  downloadsWindow.on("focus", () => {
    downloadsTouched = true;
    clearTimeout(autoCloseTimer);
  });
  downloadsWindow.on("closed", () => {
    downloadsWindow = null;
  });
}

function scheduleAutoClose() {
  clearTimeout(autoCloseTimer);
  const busy = Array.from(downloads.values()).some((d) => isActiveState(d.state));
  const failed = Array.from(downloads.values()).some(
    (d) => d.state === "interrupted" && !d.seen,
  );
  if (busy || failed || downloadsTouched) return;
  autoCloseTimer = setTimeout(() => {
    if (downloadsWindow && !downloadsWindow.isDestroyed() && !downloadsWindow.isFocused()) {
      downloadsWindow.close();
    }
  }, 6000);
}

function isHelperWindow(win) {
  return (
    win &&
    !win.isDestroyed() &&
    win !== mainWindow &&
    win !== settingsWindow &&
    win !== downloadsWindow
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
    showDownloadsWindow(false);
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
          else showDownloadsWindow(true);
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
        backgroundColor: "#f3efe6",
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

function createMain() {
  readSettings();
  activeId = order[0];
  const saved = placeOnScreen(readWindowState());
  const options = {
    width: saved.width,
    height: saved.height,
    minWidth: 760,
    minHeight: 520,
    show: false,
    title: agentById(activeId).name,
    backgroundColor: "#f3efe6",
    webPreferences: {
      preload: SITE_PRELOAD,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      safeDialogs: true,
      spellcheck: true,
    },
  };
  if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    options.x = saved.x;
    options.y = saved.y;
  }
  mainWindow = new BrowserWindow(options);
  attachSiteBehavior(mainWindow.webContents);
  mainWindow.on("resize", scheduleSave);
  mainWindow.on("move", scheduleSave);
  mainWindow.on("close", () => {
    clearTimeout(saveTimer);
    saveWindowState();
  });
  mainWindow.once("ready-to-show", () => {
    if (saved.maximized) mainWindow.maximize();
    mainWindow.show();
  });
  mainWindow.loadURL(agentById(activeId).url);
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function createSettings() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 420,
    height: 500,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    title: "Nastavenia",
    backgroundColor: "#f3efe6",
    // Nie modal: na macOS by z neho bol „sheet“ bez zatváracieho tlačidla.
    parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
    modal: false,
    closable: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  settingsWindow.setMenuBarVisibility(false);
  settingsWindow.loadFile(path.join(__dirname, "settings.html"));
  settingsWindow.on("closed", () => {
    settingsWindow = null;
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
          label: "Nastavenia…",
          accelerator: "CmdOrCtrl+,",
          click: () => createSettings(),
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
          click: () => mainWindow?.webContents.reload(),
        },
        {
          label: "Späť",
          accelerator: "CmdOrCtrl+[",
          click: () => {
            if (mainWindow?.webContents.canGoBack()) mainWindow.webContents.goBack();
          },
        },
        {
          label: "Dopredu",
          accelerator: "CmdOrCtrl+]",
          click: () => {
            if (mainWindow?.webContents.canGoForward()) mainWindow.webContents.goForward();
          },
        },
        { type: "separator" },
        {
          label: "Sťahovanie…",
          accelerator: "Alt+CmdOrCtrl+L",
          click: () => showDownloadsWindow(true),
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

ipcMain.handle("window:close", (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && (win === settingsWindow || win === downloadsWindow)) win.close();
});

ipcMain.handle("agent:select", (_event, id) => {
  if (!AGENT_IDS.includes(id)) return snapshot();
  showAgent(id);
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
