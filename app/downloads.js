// Sťahovanie súborov zo stránok agentov (režim Web). Zoznam s priebehom sa zobrazuje
// v skrývateľnom bočnom paneli hlavného okna (vykresľuje ho downloads-panel.js).
// Súbory sa ukladajú do priečinka Stiahnuté súbory.

const fs = require("fs");
const path = require("path");
const { app, BrowserWindow, ipcMain, Notification, shell } = require("electron");

let getMainWindow = () => null;
let send = () => {};
const items = new Map(); // id -> záznam
const reserved = new Set();
let seq = 0;
let pushTimer = null;

const isActive = (state) => state === "progressing" || state === "paused" || state === "stalled";

function uniquePath(filename) {
  const dir = app.getPath("downloads");
  fs.mkdirSync(dir, { recursive: true });
  const clean = String(filename || "subor").replace(/[/\\:*?"<>|\x00-\x1f]/g, "_").replace(/\s+/g, " ").trim().slice(0, 180) || "subor";
  const ext = path.extname(clean);
  const base = clean.slice(0, clean.length - ext.length);
  let candidate = path.join(dir, clean);
  for (let i = 2; (fs.existsSync(candidate) || reserved.has(candidate)) && i < 10000; i += 1) candidate = path.join(dir, `${base} ${i}${ext}`);
  return candidate;
}

function view(e) {
  return { id: e.id, filename: e.filename, url: e.url, received: e.received, total: e.total, speed: e.speed, state: e.state, startedAt: e.startedAt, exists: e.state === "completed" ? fs.existsSync(e.savePath) : true };
}
const snapshot = () => [...items.values()].sort((a, b) => b.startedAt - a.startedAt).map(view);

function summary() {
  const active = [...items.values()].filter((d) => isActive(d.state));
  const total = active.reduce((s, d) => s + (d.total || 0), 0);
  const received = active.reduce((s, d) => s + d.received, 0);
  const known = active.length && active.every((d) => d.total > 0) && total > 0;
  return { count: items.size, active: active.length, progress: known ? Math.min(1, received / total) : active.length ? -1 : 0 };
}

function updateDock(s) {
  if (app.dock) app.dock.setBadge(s.active ? String(s.active) : "");
  const main = getMainWindow();
  if (!main || main.isDestroyed()) return;
  if (!s.active) main.setProgressBar(-1);
  else if (s.progress < 0) main.setProgressBar(2, { mode: "indeterminate" });
  else main.setProgressBar(s.progress);
}

function push(immediate) {
  const run = () => {
    pushTimer = null;
    const s = summary();
    updateDock(s);
    send("downloads:list", { items: snapshot(), summary: s });
  };
  if (immediate) {
    clearTimeout(pushTimer);
    run();
  } else if (!pushTimer) {
    pushTimer = setTimeout(run, 150);
  }
}

// Prázdne okno (about:blank), ktoré stránka otvorila len kvôli sťahovaniu, skryjeme.
function helperWindowOf(contents) {
  try {
    const w = contents ? BrowserWindow.fromWebContents(contents) : null;
    if (!w || w.isDestroyed() || w === getMainWindow()) return null;
    const url = contents.getURL();
    return !url || url === "about:blank" || /^blob:/i.test(url) ? w : null;
  } catch {
    return null;
  }
}

function track(item, sourceContents) {
  const savePath = uniquePath(item.getFilename());
  reserved.add(savePath);
  item.setSavePath(savePath);
  const popup = helperWindowOf(sourceContents);
  if (popup) popup.hide();

  const entry = {
    id: ++seq,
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
  items.set(entry.id, entry);
  push(true);
  send("downloads:started", { id: entry.id }); // panel sa otvorí sám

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
    entry.state = state === "interrupted" ? "stalled" : item.isPaused() ? "paused" : "progressing";
    push(false);
  });

  item.once("done", (_e, state) => {
    entry.received = item.getReceivedBytes();
    entry.total = item.getTotalBytes() || entry.received;
    entry.speed = 0;
    entry.state = state; // completed | cancelled | interrupted
    entry.item = null;
    reserved.delete(savePath);
    push(true);
    if (popup && !popup.isDestroyed()) popup.destroy();
    if (state !== "cancelled" && Notification.isSupported()) {
      const n = new Notification({ title: state === "completed" ? "Súbor stiahnutý" : "Sťahovanie zlyhalo", body: entry.filename });
      n.on("click", () => (state === "completed" ? shell.showItemInFolder(savePath) : send("command", "downloads:open")));
      n.show();
    }
  });
}

function action({ id, action: what } = {}) {
  const e = items.get(Number(id));
  if (what === "clear") {
    for (const [k, d] of items) if (!isActive(d.state)) items.delete(k);
  } else if (what === "folder") {
    shell.openPath(app.getPath("downloads"));
  } else if (e) {
    e.seen = true;
    if (what === "cancel" && e.item) e.item.cancel();
    else if (what === "pause" && e.item && !e.item.isPaused()) e.item.pause();
    else if (what === "resume" && e.item && e.item.canResume()) e.item.resume();
    else if (what === "retry" && !e.item && /^https:/i.test(e.url)) {
      items.delete(e.id);
      retryDownload(e.url);
    } else if (what === "remove" && !isActive(e.state)) items.delete(e.id);
    else if (what === "reveal" && fs.existsSync(e.savePath)) shell.showItemInFolder(e.savePath);
    else if (what === "open" && fs.existsSync(e.savePath)) shell.openPath(e.savePath);
  }
  push(true);
  return snapshot();
}

let retryDownload = () => {};

function init(options) {
  getMainWindow = options.getMainWindow;
  send = options.send;
  retryDownload = options.retry || (() => {});
  const fromMain = (event) => {
    const main = getMainWindow();
    return main && !main.isDestroyed() && event.sender === main.webContents;
  };
  ipcMain.handle("downloads:get", (event) => (fromMain(event) ? { items: snapshot(), summary: summary() } : null));
  ipcMain.handle("downloads:action", (event, payload) => (fromMain(event) ? action(payload) : []));
}

function cancelAll() {
  for (const d of items.values()) if (d.item && isActive(d.state)) d.item.cancel();
}

module.exports = { init, track, summary, cancelAll };
