// Webové verzie agentov (claude.ai, chatgpt.com, grok.com, gemini.google.com)
// priamo v okne Agenti – pre agentov, ktorých používaš cez web namiesto API kľúča.
//
// Každý agent má vlastný panel (WebContentsView), ktorý ostáva načítaný, takže
// prepínanie je okamžité. Všetky zdieľajú jednu reláciu „persist:agents“ –
// prihlásenie ostane aj po reštarte, ale je oddelené od samotnej aplikácie.
//
// Prihlásenie do Google: Google odmieta prehliadače, ktorých identita nesedí sama so
// sebou (napr. hlavička tvrdí Chrome, ale Client Hints hovoria Electron). Spoľahlivo
// prejde poctivá identita Electronu – na všetkom, čo patrí Google, sa preto nemení.
// Ostatné stránky dostanú identitu Chrome (ako v pôvodnej Agenti 1.x).

const { app, session, WebContentsView, dialog, shell } = require("electron");
const downloads = require("./downloads");

const BUILTIN_SITES = {
  claude: { url: "https://claude.ai/new", home: "claude.ai" },
  chatgpt: { url: "https://chatgpt.com/", home: "chatgpt.com" },
  grok: { url: "https://grok.com/", home: "grok.com" },
  gemini: { url: "https://gemini.google.com/app", home: "gemini.google.com" },
};
const SITES = { ...BUILTIN_SITES };
const CUSTOM_TRUSTED = new Set(); // domény pridaných agentov

const PARTITION = "persist:agents";

// Pôvodná identita Electronu (bez medzery v názve aplikácie, ktorá by rozbila formát).
const ELECTRON_UA = app.userAgentFallback.replace(/\s\S*Agenti[^/]*\/(\S+)/, " Agenti/$1");
const CHROME_MAJOR = String(process.versions.chrome || "138").split(".")[0];
const CHROME_UA = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_MAJOR}.0.0.0 Safari/537.36`;
const CHROME_BRANDS = `"Google Chrome";v="${CHROME_MAJOR}", "Chromium";v="${CHROME_MAJOR}", "Not/A)Brand";v="24"`;

// Stránky agentov a ich prihlasovania – smú otvoriť okno vnútri aplikácie
// a žiadať mikrofón či upozornenia.
const TRUSTED = ["claude.ai", "claude.com", "anthropic.com", "chatgpt.com", "openai.com", "grok.com", "x.ai", "x.com", "twitter.com", "gemini.google.com", "google.com"];
const SIGNIN = ["appleid.apple.com", "login.live.com", "login.microsoftonline.com", "accounts.google.com", "accounts.youtube.com", "auth.openai.com", "github.com"];

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}
const hostMatches = (host, domain) => host === domain || host.endsWith(`.${domain}`);
const isTrusted = (url) => {
  const h = hostOf(url);
  return [...TRUSTED, ...SIGNIN, ...CUSTOM_TRUSTED].some((d) => hostMatches(h, d)) || /^accounts\.google\.[a-z.]+$/.test(h);
};

function isGoogle(url) {
  const host = hostOf(url);
  return (
    /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host) ||
    ["googleusercontent.com", "gstatic.com", "googleapis.com", "google.dev", "youtube.com", "ggpht.com", "googlevideo.com", "doubleclick.net"].some((d) =>
      hostMatches(host, d),
    )
  );
}
const userAgentFor = (url) => (isGoogle(url) ? ELECTRON_UA : CHROME_UA);

const isInAppUrl = (url) => url === "" || url === "about:blank" || /^(blob|data):/i.test(url) || /^https:\/\//i.test(url);

function openExternal(url) {
  if (/^(https?|mailto|tel):/i.test(url)) shell.openExternal(url).catch(() => {});
}

let ses = null;
let getWindow = () => null;
let store = null;
let notify = () => {};
// Panely: hlavný panel agenta má id agenta („claude“), rozhovory v pamäti „claude~3“.
const views = new Map(); // id panela -> WebContentsView
let activeId = null; // zobrazený agent
const current = {}; // agent -> id panela, ktorý sa pri ňom zobrazuje
const lastUsed = new Map(); // id panela -> čas posledného zobrazenia
const pinned = new Set(); // panely s obľúbenými rozhovormi – z pamäte vypadnú posledné
let seq = 0;
// Koľko otvorených rozhovorov si aplikácia drží načítaných popri hlavných paneloch agentov.
// Každý je samostatná stránka (pamäť), preto len pár; skryté stránky prehliadač pribrzdí.
const MAX_CACHED = 4;
const agentOf = (vid) => String(vid || "").split("~")[0];
const viewOf = (agent) => views.get(current[agent] || agent);
let bounds = null;

const webPrefs = () => ({
  partition: PARTITION,
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webSecurity: true,
  safeDialogs: true,
  spellcheck: true,
});

// ---------- relácia ----------

function pageUrlOf(details) {
  try {
    if (details.resourceType === "mainFrame") return details.url;
    return (details.webContents && details.webContents.getURL()) || "";
  } catch {
    return "";
  }
}

function installSession() {
  ses = session.fromPartition(PARTITION);
  ses.setUserAgent(CHROME_UA);

  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = details.requestHeaders;
    if (isGoogle(details.url) || isGoogle(pageUrlOf(details))) {
      headers["User-Agent"] = ELECTRON_UA; // Client Hints ostávajú pôvodné
    } else {
      headers["User-Agent"] = CHROME_UA;
      for (const name of Object.keys(headers)) {
        if (/^sec-ch-ua$/i.test(name)) headers[name] = CHROME_BRANDS;
        if (/^sec-ch-ua-full-version-list$/i.test(name)) delete headers[name];
      }
    }
    callback({ requestHeaders: headers });
  });

  // povolenia: upozornenia a schránka pre agentov, mikrofón/kamera po potvrdení, inak nič
  const remembered = () => (store && store.get("webPermissions")) || {};
  const keyOf = (origin, permission) => `${hostOf(origin)}|${permission}`;
  ses.setPermissionCheckHandler((_wc, permission, origin) => {
    if (["notifications", "clipboard-sanitized-write", "fullscreen"].includes(permission)) return isTrusted(origin);
    if (permission === "media") return remembered()[keyOf(origin, "media")] === true;
    return false;
  });
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const origin = details.requestingUrl || (wc && wc.getURL()) || "";
    if (!isTrusted(origin)) return callback(false);
    if (["notifications", "clipboard-sanitized-write", "fullscreen"].includes(permission)) return callback(true);
    if (permission !== "media" && permission !== "clipboard-read") return callback(false);
    const key = keyOf(origin, permission);
    const saved = remembered()[key];
    if (saved !== undefined) return callback(saved);
    const what = permission === "media" ? ((details.mediaTypes || []).includes("video") ? "kameru a mikrofón" : "mikrofón") : "čítanie schránky";
    dialog
      .showMessageBox(getWindow(), {
        type: "question",
        message: `${hostOf(origin)} chce použiť ${what}.`,
        detail: "Voľbu si Agenti zapamätá. Zrušíš ju v Nastavenia → Údaje → Odhlásiť sa z webových verzií.",
        buttons: ["Povoliť", "Zakázať"],
        defaultId: 0,
        cancelId: 1,
      })
      .then(({ response }) => {
        const allow = response === 0;
        if (store) store.set("webPermissions", { ...remembered(), [key]: allow });
        callback(allow);
      })
      .catch(() => callback(false));
  });
  ses.setDevicePermissionHandler(() => false);

  // sťahovanie súborov z chatu → okno Sťahovanie, priečinok Stiahnuté súbory
  ses.on("will-download", (_event, item, contents) => downloads.track(item, contents));
}

// ---------- správanie stránok ----------

function harden(contents) {
  // identita sa prispôsobí stránke ešte pred jej načítaním
  const sync = (url) => {
    const ua = userAgentFor(url);
    if (contents.getUserAgent() !== ua) contents.setUserAgent(ua);
  };
  contents.on("will-navigate", (details) => {
    if (details.isMainFrame !== false) sync(details.url);
  });
  contents.on("will-redirect", (details) => {
    if (details.isMainFrame !== false) sync(details.url);
  });
  contents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) sync(details.url);
  });
  contents.on("will-navigate", (event, url) => {
    if (isInAppUrl(url)) return;
    event.preventDefault();
    openExternal(url);
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());

  // Okná prihlásenia (Google, Apple, Microsoft…) ostanú v aplikácii, ostatné
  // odkazy z odpovedí sa otvoria v systémovom prehliadači.
  contents.setWindowOpenHandler(({ url, disposition }) => {
    if (!isInAppUrl(url) || (/^https:/i.test(url) && !isTrusted(url))) {
      openExternal(url);
      return { action: "deny" };
    }
    // Odkaz „v novej karte“ na stránku agenta (napr. Claude → Code) sa otvorí priamo v paneli,
    // nie v malom okne. Okná prihlásenia (window.open s rozmermi) ostanú ako okná.
    const tab = disposition === "foreground-tab" || disposition === "background-tab" || disposition === "default";
    const signin = SIGNIN.some((d) => hostMatches(hostOf(url), d)) || /^accounts\.google\./.test(hostOf(url));
    if (tab && !signin && /^https:/i.test(url)) {
      setImmediate(() => {
        try {
          contents.loadURL(url, { userAgent: userAgentFor(url) });
        } catch {
          /* nič */
        }
      });
      return { action: "deny" };
    }
    return {
      action: "allow",
      overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true, webPreferences: webPrefs() },
    };
  });
}

// ---------- panely ----------

function stateOf(id) {
  const view = viewOf(id);
  if (!view) return { id, loaded: false };
  const wc = view.webContents;
  return {
    id,
    loaded: true,
    loading: wc.isLoading(),
    canGoBack: wc.navigationHistory.canGoBack(),
    canGoForward: wc.navigationHistory.canGoForward(),
    url: wc.getURL(),
    title: wc.getTitle(),
  };
}

// ---------- posledné rozhovory z webových verzií ----------
// Aplikácia si zapamätá rozhovory (a úlohy Claude Code), ktoré otvoríš na stránkach agentov,
// a prevezme aj zoznam zo stránky (ich vlastný bočný panel). Zobrazia sa v ľavom paneli.
const HISTORY = {
  claude: [
    { re: /^https:\/\/claude\.ai\/code\/(session_[A-Za-z0-9_-]{6,80})\/?(?:[?#].*)?$/, kind: "code" },
    { re: /^https:\/\/claude\.ai\/chat\/([0-9a-f-]{36})\/?(?:[?#].*)?$/, kind: "chat" },
  ],
  chatgpt: [{ re: /^https:\/\/chatgpt\.com\/(?:g\/[A-Za-z0-9_-]+\/)?c\/([A-Za-z0-9-]{8,80})\/?(?:[?#].*)?$/, kind: "chat" }],
  grok: [{ re: /^https:\/\/grok\.com\/(?:c|chat)\/([A-Za-z0-9-]{8,80})\/?(?:[?#].*)?$/, kind: "chat" }],
  gemini: [{ re: /^https:\/\/gemini\.google\.com\/(?:u\/\d+\/)?app\/([0-9a-f]{8,40})\/?(?:[?#].*)?$/, kind: "chat" }],
};
const MAX_HISTORY = 150;
const GENERIC_TITLES = /^(claude|claude code|chatgpt|grok|gemini|google gemini|arena|lmarena|new chat|nový chat|nová konverzácia|untitled)$/i;

function cleanTitle(t, agentName) {
  let out = String(t || "").replace(/\s+/g, " ").trim();
  const names = ["Claude Code", "Claude", "ChatGPT", "Grok", "Google Gemini", "Gemini", "LMArena", agentName].filter(Boolean);
  for (const n of names) out = out.replace(new RegExp(`\\s*[-|–·:]\\s*${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i"), "");
  out = out.trim().slice(0, 140);
  return GENERIC_TITLES.test(out) || (agentName && out.toLowerCase() === agentName.toLowerCase()) ? "" : out;
}

// Rozhovor na stránke agenta? → { key, kind, url }
function matchHistory(id, url) {
  for (const rule of HISTORY[id] || []) {
    const m = rule.re.exec(url);
    if (m) return { key: `${id}:${m[1]}`, kind: rule.kind, url: url.replace(/[?#].*$/, "") };
  }
  // pridaný agent: každá podstránka jeho webu okrem úvodnej
  const site = SITES[id];
  if (!site || BUILTIN_SITES[id] || !/^https:\/\//i.test(url)) return null;
  try {
    const u = new URL(url);
    const home = new URL(site.url);
    if (!sameSite(u.hostname, home.hostname.replace(/^www\./, "")) || u.pathname.replace(/\/+$/, "") === home.pathname.replace(/\/+$/, "") || u.pathname.length < 3) return null;
    return { key: `${id}:${u.pathname}`, kind: "chat", url: `${u.origin}${u.pathname}` };
  } catch {
    return null;
  }
}

function historyList() {
  const list = store && store.get("webHistory");
  return Array.isArray(list) ? list : [];
}
function saveHistory(list) {
  list.sort((a, b) => b.at - a.at);
  store.set("webHistory", list.slice(0, MAX_HISTORY));
  notify("webhistory:list", historyList());
}
function rememberPage(id, url, title, agentName) {
  const hit = matchHistory(id, url);
  if (!hit || !store) return;
  const list = historyList();
  const old = list.find((x) => x.key === hit.key);
  const t = cleanTitle(title, agentName);
  const rest = list.filter((x) => x.key !== hit.key);
  // bez názvu (ešte sa nenačítal) zapíšeme len nový záznam, existujúci necháme tak
  if (!t && old && Date.now() - old.at < 5000) return;
  rest.push({ key: hit.key, agent: id, kind: hit.kind, url: hit.url, title: t || (old && old.title) || "", at: Date.now() });
  saveHistory(rest);
}
async function harvestHistory(id, wc, agentName) {
  if (!store || !HISTORY[id] || wc.isDestroyed()) return;
  let found;
  try {
    found = await wc.executeJavaScript(
      `[...document.querySelectorAll("a[href]")].slice(0, 600).map((a) => [a.href, (a.innerText || a.getAttribute("aria-label") || a.title || "").split("\\n").map((x) => x.trim()).filter(Boolean)[0] || ""])`,
      true,
    );
  } catch {
    return;
  }
  if (!Array.isArray(found)) return;
  const list = historyList();
  const now = Date.now();
  let changed = false;
  let n = 0;
  for (const pair of found) {
    if (!Array.isArray(pair)) continue;
    const hit = matchHistory(id, String(pair[0]));
    if (!hit) continue;
    n += 1;
    const title = cleanTitle(pair[1], agentName);
    const old = list.find((x) => x.key === hit.key);
    if (old) {
      if (title && old.title !== title) {
        old.title = title;
        changed = true;
      }
    } else if (title) {
      list.push({ key: hit.key, agent: id, kind: hit.kind, url: hit.url, title, at: now - n * 60000 }); // poradie ako na stránke
      changed = true;
    }
  }
  if (changed) saveHistory(list);
}

function create(vid, startUrl) {
  const id = agentOf(vid);
  const site = SITES[id];
  const view = new WebContentsView({ webPreferences: webPrefs() });
  view.setBackgroundColor("#00000000");
  const wc = view.webContents;
  // stav posielame len za panel, ktorý sa pri agentovi práve zobrazuje
  const isCurrent = () => (current[id] || id) === vid;
  const push = () => isCurrent() && notify("web:state", stateOf(id));
  for (const ev of ["did-start-loading", "did-stop-loading", "did-navigate", "did-navigate-in-page", "page-title-updated"]) wc.on(ev, push);
  wc.on("did-fail-load", (_e, code, desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && isCurrent()) notify("web:error", { id, message: `Stránku ${hostOf(url) || site.home} sa nepodarilo načítať (${desc}).` });
  });
  wc.on("render-process-gone", () => {
    const wasCurrent = isCurrent();
    discard(vid);
    if (wasCurrent && activeId === id) show(id);
  });
  {
    const agentName = () => (options && options.nameOf ? options.nameOf(id) : "");
    let harvestTimer = null;
    const scheduleHarvest = () => {
      clearTimeout(harvestTimer);
      harvestTimer = setTimeout(() => harvestHistory(id, wc, agentName()), 2500);
    };
    wc.on("did-navigate", (_e, url) => {
      rememberPage(id, url, "", agentName());
      scheduleHarvest();
    });
    wc.on("did-navigate-in-page", (_e, url, isMainFrame) => {
      if (isMainFrame === false) return;
      rememberPage(id, url, wc.getTitle(), agentName());
      scheduleHarvest();
    });
    wc.on("page-title-updated", (_e, title) => rememberPage(id, wc.getURL(), title, agentName()));
    wc.on("did-stop-loading", scheduleHarvest);
  }
  const url = startUrl || site.url;
  wc.setUserAgent(userAgentFor(url));
  wc.loadURL(url, { userAgent: userAgentFor(url) });
  views.set(vid, view);
  return view;
}

// Zahodí panel (rozhovor v pamäti); pri agentovi sa potom zobrazí jeho hlavný panel.
function discard(vid) {
  const view = views.get(vid);
  views.delete(vid);
  lastUsed.delete(vid);
  pinned.delete(vid);
  const id = agentOf(vid);
  if (current[id] === vid) delete current[id];
  if (!view) return;
  const win = getWindow();
  try {
    if (win && !win.isDestroyed()) win.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close();
  } catch {
    /* nič */
  }
}

// Udrží v pamäti najviac MAX_CACHED rozhovorov: najprv vypadnú najdlhšie nepoužité
// bežné rozhovory, obľúbené až keď iné nie sú. Zobrazený panel sa nikdy nezahodí.
function trimCache() {
  const shown = activeId && (current[activeId] || activeId);
  const cached = [...views.keys()].filter((vid) => vid.includes("~") && vid !== shown);
  let extra = cached.length - (shown && shown.includes("~") ? MAX_CACHED - 1 : MAX_CACHED);
  if (extra <= 0) return;
  const age = (vid) => lastUsed.get(vid) || 0;
  const order = cached.sort((a, b) => (pinned.has(a) - pinned.has(b)) || age(a) - age(b));
  for (const vid of order) {
    if (extra-- <= 0) break;
    discard(vid);
  }
}

// Kľúč rozhovoru – rovnaký rozhovor s inými parametrami v adrese je ten istý.
function pageKey(id, url) {
  const hit = matchHistory(id, url);
  return hit ? hit.key : String(url || "").replace(/#.*$/, "").replace(/\/+$/, "");
}

function applyBounds() {
  const view = activeId && viewOf(activeId);
  if (!view || !bounds) return;
  view.setBounds(bounds);
}

// Zobrazí panel agenta (id) alebo skryje všetky (null).
function show(id) {
  const win = getWindow();
  if (!win || win.isDestroyed()) return null;
  if (id && !SITES[id]) id = null;
  const target = id ? current[id] || id : null;
  for (const [vid, view] of views) {
    if (vid !== target) view.setVisible(false);
  }
  activeId = id;
  if (!id) return null;
  let view = views.get(target);
  if (!view) {
    delete current[id];
    view = views.get(id) || create(id);
  }
  lastUsed.set(current[id] || id, Date.now());
  if (!win.contentView.children.includes(view)) win.contentView.addChildView(view);
  applyBounds();
  frozen = false;
  view.setVisible(true);
  view.webContents.focus();
  return stateOf(id);
}

// Počas ťahania okraja bočného panela: webová stránka (natívny panel nad oknom) by inak
// zachytila myš, keď sa kurzor dostane nad ňu. Panel sa preto dočasne skryje a namiesto neho
// sa ukáže jeho snímka (vráti sa ako data URL).
let frozen = false;
async function freeze(on) {
  const view = activeId && viewOf(activeId);
  if (!on) {
    frozen = false;
    if (view) view.setVisible(true);
    return null;
  }
  if (!view || frozen) return null;
  frozen = true;
  let url = null;
  try {
    url = (await view.webContents.capturePage()).toDataURL();
  } catch {
    /* bez snímky */
  }
  if (frozen) view.setVisible(false);
  return url;
}

function layout(rect) {
  if (!rect) return;
  const r = (n) => Math.max(0, Math.round(Number(n) || 0));
  bounds = { x: r(rect.x), y: r(rect.y), width: r(rect.width), height: r(rect.height) };
  applyBounds();
}

// Otvorí rozhovor na stránke agenta (len rovnaká doména). Rozhovor, ktorý už je otvorený
// (v hlavnom paneli alebo v pamäti), sa len zobrazí – bez nového načítania. Inak sa otvorí
// v novom paneli v pamäti, takže návrat k predchádzajúcemu rozhovoru je tiež okamžitý.
function openUrl(id, url, opts = {}) {
  if (!SITES[id] || !/^https:\/\//i.test(url) || !hostMatches(hostOf(url), hostOf(SITES[id].url).replace(/^www\./, ""))) return null;
  const key = pageKey(id, url);
  let vid = null;
  for (const [v, view] of views) {
    if (agentOf(v) !== id || view.webContents.isDestroyed()) continue;
    if (pageKey(id, view.webContents.getURL()) === key) {
      vid = v;
      if (v === (current[id] || id)) break; // zobrazený má prednosť
    }
  }
  if (!vid) {
    vid = `${id}~${++seq}`;
    create(vid, url);
  }
  if (opts.fav) pinned.add(vid);
  current[id] = vid;
  const st = show(id);
  trimCache();
  return st;
}

// Vloží text (obľúbený prompt) do poľa na písanie na stránke agenta.
async function insertText(id, text) {
  if (!text) return false;
  if (!viewOf(id)) show(id);
  const view = viewOf(id);
  if (!view) return false;
  const wc = view.webContents;
  if (wc.isLoading()) await new Promise((r) => { wc.once("did-stop-loading", r); setTimeout(r, 8000); });
  wc.focus();
  let found = false;
  for (let i = 0; i < 12 && !found; i++) {
    try {
      found = await wc.executeJavaScript(`(() => {
        const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 40 && r.height > 10 && getComputedStyle(e).visibility !== "hidden"; };
        const cands = [...document.querySelectorAll('textarea, [contenteditable="true"], [contenteditable=""], [role="textbox"]')].filter((e) => !e.disabled && !e.readOnly && vis(e));
        if (!cands.length) return false;
        const pick = cands.find((e) => e === document.activeElement) || cands.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];
        pick.focus();
        if (pick.isContentEditable) { const s = getSelection(); s.selectAllChildren(pick); s.collapseToEnd(); }
        else pick.setSelectionRange(pick.value.length, pick.value.length);
        return true;
      })()`);
    } catch {
      found = false;
    }
    if (!found) await new Promise((r) => setTimeout(r, 500));
  }
  if (!found) return false;
  wc.insertText(text);
  return true;
}

function removeHistory(key) {
  if (!store) return [];
  if (key === "*") store.set("webHistory", []);
  else store.set("webHistory", historyList().filter((x) => x.key !== key));
  return historyList();
}

function navigate(id, action) {
  if (action === "home") {
    // nový rozhovor v hlavnom paneli – rozhovor v pamäti ostane, kde bol
    if (!SITES[id]) return null;
    delete current[id];
    const had = views.has(id);
    const st = activeId === id ? show(id) : null;
    const view = views.get(id);
    if (view && had) view.webContents.loadURL(SITES[id].url, { userAgent: userAgentFor(SITES[id].url) });
    return st || stateOf(id);
  }
  const view = viewOf(id);
  if (!view) return null;
  const wc = view.webContents;
  if (action === "back" && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  else if (action === "forward" && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
  else if (action === "reload") wc.reload();
  return stateOf(id);
}

async function clearData(parent) {
  const { response } = await dialog.showMessageBox(parent, {
    type: "warning",
    message: "Odhlásiť sa z webových verzií?",
    detail: "Odhlási ťa zo stránok agentov (Claude, ChatGPT, Grok, Gemini a pridaných) v Agenti a vymaže ich cookies, vyrovnávaciu pamäť, povolenia (mikrofón) a zoznam posledných rozhovorov z webu v bočnom paneli. Rozhovory cez API ostanú.",
    buttons: ["Odhlásiť", "Zrušiť"],
    defaultId: 1,
    cancelId: 1,
  });
  if (response !== 0) return false;
  await ses.clearStorageData();
  await ses.clearCache();
  await ses.clearAuthCache();
  if (store) store.set("webPermissions", {});
  if (store) store.set("webHistory", []);
  notify("webhistory:list", []);
  for (const vid of [...views.keys()]) if (vid.includes("~")) discard(vid);
  for (const [id, view] of views) view.webContents.loadURL(SITES[id].url, { userAgent: userAgentFor(SITES[id].url) });
  return true;
}

let options = null;
function init(opts) {
  options = opts;
  getWindow = opts.getWindow;
  store = options.store;
  notify = options.notify;
  installSession();
  // každá stránka v relácii agentov (panely aj okná prihlásenia) – ešte pred prvým načítaním
  app.on("web-contents-created", (_e, contents) => {
    if (contents.session === ses) harden(contents);
  });
}

// Pri zatvorení okna (macOS ho môže znova otvoriť) panely zahodíme.
function reset() {
  for (const view of views.values()) {
    try {
      view.webContents.close();
    } catch {
      /* nič */
    }
  }
  views.clear();
  lastUsed.clear();
  pinned.clear();
  for (const k of Object.keys(current)) delete current[k];
  activeId = null;
}

// Hlavná doména (bez www/chat./app.…) – aby fungovalo aj prihlásenie na jej subdoménach.
function siteDomain(host) {
  const parts = host.split(".");
  if (parts.length <= 2) return host;
  const two = parts.slice(-2).join(".");
  return /^(co|com|org|net|ac|gov)\.[a-z]{2}$/.test(two) ? parts.slice(-3).join(".") : two;
}

// Pridaní agenti: [{ id, web }] – nahradí predchádzajúci zoznam.
// Weby, ktoré presmerúvajú na inú doménu (Arena: arena.ai ↔ lmarena.ai).
const SITE_ALIASES = { "arena.ai": ["lmarena.ai"], "lmarena.ai": ["arena.ai"] };
const sameSite = (host, homeHost) => [homeHost, ...(SITE_ALIASES[homeHost] || [])].some((d) => hostMatches(host, d));

function setSites(list) {
  for (const id of Object.keys(SITES)) if (!BUILTIN_SITES[id]) delete SITES[id];
  CUSTOM_TRUSTED.clear();
  for (const c of list || []) {
    if (!c.web) continue;
    const home = hostOf(c.web);
    if (!home) continue;
    SITES[c.id] = { url: c.web, home };
    CUSTOM_TRUSTED.add(siteDomain(home));
    for (const a of SITE_ALIASES[siteDomain(home)] || []) CUSTOM_TRUSTED.add(a);
  }
  for (const vid of [...views.keys()]) if (!SITES[agentOf(vid)]) discard(vid);
}

function remove(id) {
  for (const vid of [...views.keys()]) if (agentOf(vid) === id) discard(vid);
  if (activeId === id) activeId = null;
}

const downloadURL = (url) => ses && ses.downloadURL(url);

module.exports = { freeze, insertText, historyList, removeHistory, openUrl, downloadURL, SITES, setSites, remove, ELECTRON_UA, CHROME_UA, isGoogle, userAgentFor, init, show, layout, navigate, clearData, reset, stateOf };
