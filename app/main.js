// Agenti 2.0 – vlastné rozhranie, ktoré sa s modelmi (Claude, ChatGPT, Grok,
// Gemini) rozpráva priamo cez ich API. Žiadne webové stránky, žiadne
// prihlasovanie cez prehliadač.

const { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, safeStorage, screen, shell } = require("electron");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const providers = require("./providers");
const updater = require("./updater");
const usage = require("./usage");
const attachments = require("./attachments");
const web = require("./web");
const downloads = require("./downloads");

const IS_MAC = process.platform === "darwin";
// Zoznam sa mení pri pridaní/odstránení agenta (mení sa na mieste).
const PROVIDER_IDS = providers.PROVIDERS.map((p) => p.id);
const APPEARANCES = ["system", "light", "dark"];
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const MODEL_CACHE_MS = 24 * 60 * 60 * 1000;

if (process.env.AGENTI_USERDATA) app.setPath("userData", process.env.AGENTI_USERDATA);

// Agenti (predtým „Agenti 2.0“) majú vlastný priečinok s údajmi („Agenti 2.0“ – interný názov
// sa nemení, aby ostali údaje aj kľúče v Kľúčenke), oddelený od aplikácie Agenti Lite
// (predtým „Agenti“, priečinok „Agenti“). Rozhovory, prehľad útraty a nastavenia z verzií 2.0–2.1
// (ktoré bežali pod menom „Agenti“) sa pri prvom spustení skopírujú.
// API kľúče nie: sú zašifrované kľúčom Kľúčenky pôvodnej aplikácie.
function migrateFromAgenti() {
  if (process.env.AGENTI_USERDATA) return;
  const target = app.getPath("userData");
  const source = path.join(app.getPath("appData"), "Agenti");
  try {
    if (fs.existsSync(path.join(target, "settings.json")) || !fs.existsSync(source)) return;
    const hasV2 = fs.existsSync(path.join(source, "conversations")) || fs.existsSync(path.join(source, "usage.json"));
    if (!hasV2) return;
    fs.mkdirSync(target, { recursive: true });
    if (fs.existsSync(path.join(source, "conversations"))) {
      fs.cpSync(path.join(source, "conversations"), path.join(target, "conversations"), { recursive: true });
    }
    if (fs.existsSync(path.join(source, "usage.json"))) fs.copyFileSync(path.join(source, "usage.json"), path.join(target, "usage.json"));
    try {
      const old = JSON.parse(fs.readFileSync(path.join(source, "settings.json"), "utf8"));
      const keep = {};
      for (const k of ["appearance", "fontSize", "sendKey", "system", "effort", "provider", "models", "enabled", "modelCache", "sidebar", "budget", "prices"]) {
        if (old[k] !== undefined) keep[k] = old[k];
      }
      keep.migratedKeys = Object.keys(old.keys || {});
      fs.writeFileSync(path.join(target, "settings.json"), JSON.stringify(keep, null, 2), { mode: 0o600 });
    } catch {
      /* nastavenia neboli */
    }
  } catch (err) {
    console.error("Presun údajov z Agenti sa nepodaril:", err);
  }
}

let mainWindow = null;

// ---------- nastavenia ----------

const DEFAULTS = {
  appearance: "dark",
  fontSize: 14,
  sendKey: "enter", // "enter" | "mod-enter"
  system: "",
  effort: "medium",
  provider: "claude",
  keys: {}, // { claude: { enc: "base64", plain?: false, tail: "abcd" } }
  models: {}, // { claude: "claude-opus-5-5" }
  enabled: {}, // { grok: false }
  modelCache: {}, // { claude: { at, ids } }
  sidebar: true,
  budget: 0, // mesačný limit útraty v USD (0 = bez limitu)
  budgetWarned: "", // "YYYY-MM:80" alebo "YYYY-MM:100"
  prices: {}, // vlastné ceny modelov { model: { in, out, cacheRead } } v USD za 1M tokenov
  modes: {}, // { claude: "web" | "api" } – ako sa agent používa (predvolene web)
  onboarded: false, // úvodná obrazovka (výber agentov a spôsobu pripojenia) už prebehla
  startAgent: "last", // po spustení: "last", "api" (všetci cez API) alebo id agenta cez web
  view: "api", // naposledy zobrazené: "api" alebo id agenta cez web
  window: null, // posledná poloha a veľkosť okna { x, y, width, height, maximized }
  order: [], // poradie agentov v rýchlej voľbe (id); neuvedení idú na koniec v pôvodnom poradí
  summarizer: "auto", // súhrnná odpoveď z porovnania: "auto", "off" alebo id agenta
  custom: [], // pridaní agenti [{ id, name, web, api, model, color, preset }]
  favorites: [], // pripnuté v bočnom paneli [{ id, kind: "prompt"|"conv"|"web", title, text?, conv?, agent?, url?, code?, at }]
};

let settings = { ...DEFAULTS };
const settingsPath = () => path.join(app.getPath("userData"), "settings.json");

function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath(), "utf8"));
    settings = { ...DEFAULTS, ...raw };
  } catch {
    settings = { ...DEFAULTS };
  }
  if (!APPEARANCES.includes(settings.appearance)) settings.appearance = DEFAULTS.appearance;
  if (!EFFORTS.includes(settings.effort)) settings.effort = DEFAULTS.effort;
  applyCustom();
  if (!PROVIDER_IDS.includes(settings.provider)) settings.provider = "claude";
  if (!Number.isFinite(settings.budget) || settings.budget < 0) settings.budget = 0;
  const views = ["api", ...PROVIDER_IDS];
  if (settings.startAgent !== "last" && !views.includes(settings.startAgent)) settings.startAgent = "last";
  if (!views.includes(settings.view)) settings.view = "api";
  // Staršie inštalácie (pred 2.5): agent s API kľúčom ostáva cez API.
  if (!settings.onboarded && !Object.keys(settings.modes).length) {
    for (const id of PROVIDER_IDS) if (settings.keys[id] && settings.keys[id].enc) settings.modes[id] = "api";
  }
  for (const k of ["keys", "models", "enabled", "modelCache", "prices", "modes"]) {
    if (!settings[k] || typeof settings[k] !== "object") settings[k] = {};
  }
  // Groq je od 2.8 vstavaný: agent pridaný z ponuky sa prenesie (kľúč, model, zapnutie)
  const oldGroq = (settings.custom || []).find((c) => c.preset === "groq" || (c.api || "").includes("api.groq.com"));
  if (oldGroq) {
    if (settings.keys[oldGroq.id] && !settings.keys.groq) settings.keys.groq = settings.keys[oldGroq.id];
    if (settings.models[oldGroq.id] && !settings.models.groq) settings.models.groq = settings.models[oldGroq.id];
    if (settings.modelCache[oldGroq.id]) settings.modelCache.groq = settings.modelCache[oldGroq.id];
    if (settings.enabled[oldGroq.id] !== undefined && settings.enabled.groq === undefined) settings.enabled.groq = settings.enabled[oldGroq.id];
    for (const k of ["keys", "models", "enabled", "modelCache", "modes"]) delete settings[k][oldGroq.id];
    if (settings.view === oldGroq.id) settings.view = "api";
    if (settings.startAgent === oldGroq.id) settings.startAgent = "last";
    settings.custom = settings.custom.filter((c) => c !== oldGroq);
    applyCustom();
  }
  // nový vstavaný agent bez kľúča je na začiatku vypnutý (inak by úvodná obrazovka chcela kľúč)
  if (settings.enabled.groq === undefined && !(settings.keys.groq && settings.keys.groq.enc)) settings.enabled.groq = false;
}

// ---------- pridaní agenti ----------

const MAX_CUSTOM = 20;
const CUSTOM_COLORS = ["#6366f1", "#0ea5e9", "#14b8a6", "#22c55e", "#eab308", "#f97316", "#ef4444", "#ec4899", "#a855f7", "#64748b"];

// Webová adresa: len https. API: https, alebo http na tomto počítači (Ollama, LM Studio).
function cleanUrl(value, kind) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  let u;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new Error(`${kind === "web" ? "Webová" : "API"} adresa nie je platná.`);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (u.protocol !== "https:" && !(kind === "api" && u.protocol === "http:" && local)) {
    throw new Error(kind === "web" ? "Webová adresa musí začínať https://." : "API adresa musí začínať https:// (http:// len pre localhost).");
  }
  if (u.username || u.password) throw new Error("Adresa nesmie obsahovať meno ani heslo.");
  u.hash = "";
  return kind === "api" ? u.toString().replace(/\/+$/, "") : u.toString();
}

function sanitizeCustom(list) {
  const out = [];
  const seen = new Set();
  for (const c of Array.isArray(list) ? list : []) {
    if (!c || typeof c !== "object" || !/^c-[0-9a-f]{6,16}$/.test(c.id) || seen.has(c.id)) continue;
    const name = String(c.name || "").trim().slice(0, 40);
    let webUrl = "";
    let apiUrl = "";
    try {
      webUrl = cleanUrl(c.web, "web");
      apiUrl = cleanUrl(c.api, "api");
    } catch {
      continue;
    }
    if (!name || (!webUrl && !apiUrl)) continue;
    // predvoľba podľa kľúča, alebo podľa adresy (vlastný agent na známej službe dostane jej ikonu)
    const host = (u) => {
      try {
        return new URL(u).hostname.replace(/^www\./, "");
      } catch {
        return "";
      }
    };
    const preset =
      providers.PRESETS.find((x) => x.key === c.preset) ||
      providers.PRESETS.find((x) => (webUrl && x.web && host(x.web) === host(webUrl)) || (apiUrl && x.api && !/localhost/.test(x.api) && host(x.api) === host(apiUrl)));
    seen.add(c.id);
    out.push({
      id: c.id,
      name,
      web: webUrl,
      api: apiUrl,
      model: String(c.model || "").trim().slice(0, 200),
      color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : CUSTOM_COLORS[out.length % CUSTOM_COLORS.length],
      preset: preset ? preset.key : "",
      vendor: preset ? preset.vendor : "",
      keyUrl: preset ? preset.keyUrl || "" : "",
      keyHint: preset ? preset.keyHint || "" : "",
      help: preset ? preset.help || "" : "",
    });
    if (out.length >= MAX_CUSTOM) break;
  }
  return out;
}

function applyCustom() {
  settings.custom = sanitizeCustom(settings.custom);
  providers.setCustom(settings.custom);
  PROVIDER_IDS.length = 0;
  PROVIDER_IDS.push(...providers.PROVIDERS.map((p) => p.id));
  web.setSites(settings.custom);
}

// ---------- obľúbené (pripnuté prompty a rozhovory) ----------
const MAX_FAVORITES = 200;
function sanitizeFavorites(list) {
  if (!Array.isArray(list)) return [];
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
  const seen = new Set();
  const out = [];
  for (const f of list) {
    if (!f || typeof f !== "object" || !["prompt", "conv", "web"].includes(f.kind)) continue;
    const item = { id: str(f.id, 80) || `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, kind: f.kind, title: str(f.title, 200).trim(), at: Number(f.at) || Date.now() };
    if (f.kind === "prompt") {
      item.text = str(f.text, 20000);
      if (!item.text.trim()) continue;
    } else if (f.kind === "conv") {
      item.conv = str(f.conv, 80);
      item.agent = str(f.agent, 80);
      if (!item.conv) continue;
    } else {
      item.url = str(f.url, 2000);
      item.agent = str(f.agent, 80);
      item.code = Boolean(f.code);
      if (!/^https:\/\//i.test(item.url) || !item.agent) continue;
    }
    const dedupe = item.kind + ":" + (item.text || item.conv || item.url);
    if (seen.has(item.id) || seen.has(dedupe)) continue;
    seen.add(item.id);
    seen.add(dedupe);
    out.push(item);
    if (out.length >= MAX_FAVORITES) break;
  }
  return out;
}
const favoritesList = () => sanitizeFavorites(settings.favorites);

const customOf = (id) => settings.custom.find((c) => c.id === id);

// Agenti v poradí, ktoré si používateľ nastavil (rýchla voľba, menu, nastavenia)
function orderedProviders() {
  const order = Array.isArray(settings.order) ? settings.order : [];
  const rank = (id) => {
    const i = order.indexOf(id);
    return i < 0 ? order.length + PROVIDER_IDS.indexOf(id) : i;
  };
  return providers.PROVIDERS.slice().sort((a, b) => rank(a.id) - rank(b.id));
}

function writeSettingsNow() {
  clearTimeout(saveTimer);
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), { mode: 0o600 });
  } catch (err) {
    console.error("Nastavenia sa nepodarilo uložiť:", err);
  }
}

let saveTimer = null;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
      fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), { mode: 0o600 });
    } catch (err) {
      console.error("Nastavenia sa nepodarilo uložiť:", err);
    }
  }, 150);
}

// jednoduché rozhranie pre updater.js
const store = {
  get: (k) => settings[k],
  set: (k, v) => {
    settings[k] = v;
    saveSettings();
  },
};

// ---------- API kľúče (macOS Kľúčenka cez safeStorage) ----------

function encryptKey(key) {
  if (safeStorage.isEncryptionAvailable()) {
    return { enc: safeStorage.encryptString(key).toString("base64"), plain: false };
  }
  // Len mimo macOS bez šifrovania (napr. testy na Linuxe)
  return { enc: Buffer.from(key, "utf8").toString("base64"), plain: true };
}

function getKey(id) {
  const k = settings.keys[id];
  if (!k || !k.enc) return "";
  try {
    const buf = Buffer.from(k.enc, "base64");
    return k.plain ? buf.toString("utf8") : safeStorage.decryptString(buf);
  } catch {
    return "";
  }
}

function hasKey(id) {
  return Boolean(settings.keys[id] && settings.keys[id].enc);
}

// "web" = webová stránka agenta v okne, "api" = vlastné rozhranie cez API kľúč
function modeOf(id) {
  if (providers.byId[id] && providers.byId[id].apiOnly) return "api";
  const c = customOf(id);
  if (c && !c.api) return "web";
  if (c && !c.web) return "api";
  return settings.modes[id] === "api" ? "api" : "web";
}

// Agent použiteľný v rozhovoroch cez API
function isEnabled(id) {
  return modeOf(id) === "api" && hasKey(id) && settings.enabled[id] !== false;
}

// Agent v prepínači (web alebo API s kľúčom)
function isVisible(id) {
  if (settings.enabled[id] === false) return false;
  return modeOf(id) === "web" || hasKey(id);
}

function modelFor(id) {
  const chosen = settings.models[id];
  if (chosen) return chosen;
  const cache = settings.modelCache[id];
  const p = providers.byId[id];
  if (p.custom && p.defaultModel) return p.defaultModel; // model zadaný pri pridaní agenta
  return providers.pickDefault(id, cache && cache.ids) || p.defaultModel || "";
}

function publicState() {
  return {
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    platform: process.platform,
    appearance: settings.appearance,
    fontSize: settings.fontSize,
    sendKey: settings.sendKey,
    system: settings.system,
    effort: settings.effort,
    provider: settings.provider,
    startAgent: settings.startAgent,
    summarizer: settings.summarizer,
    view: settings.view,
    onboarded: Boolean(settings.onboarded),
    sidebar: settings.sidebar,
    budget: settings.budget,
    monthCost: usage.monthTotal(settings.prices),
    encryption: safeStorage.isEncryptionAvailable(),
    rekey: (settings.migratedKeys || []).filter((id) => PROVIDER_IDS.includes(id) && !hasKey(id)),
    presets: providers.PRESETS.map((x) => ({ key: x.key, name: x.name, vendor: x.vendor, web: x.web || "", api: x.api || "", model: x.model || "", color: x.color, help: x.help || "" })),
    providers: orderedProviders().map((p) => ({
      id: p.id,
      name: p.name,
      vendor: p.vendor,
      custom: Boolean(p.custom),
      color: p.color || "",
      canWeb: Boolean(web.SITES[p.id]),
      canApi: !p.custom || Boolean(p.base),
      webUrl: p.custom ? p.web : "",
      apiUrl: p.custom ? p.base : "",
      customModel: p.custom ? p.defaultModel : "",
      apiOnly: Boolean(p.apiOnly),
      preset: p.preset || "",
      help: p.help || "",
      keyUrl: p.keyUrl,
      keyHint: p.keyHint,
      hasKey: hasKey(p.id),
      keyTail: hasKey(p.id) ? settings.keys[p.id].tail || "" : "",
      enabled: isEnabled(p.id),
      visible: isVisible(p.id),
      mode: modeOf(p.id),
      site: web.SITES[p.id] ? web.SITES[p.id].home : "",
      on: settings.enabled[p.id] !== false,
      model: modelFor(p.id),
      models: (settings.modelCache[p.id] && settings.modelCache[p.id].ids) || p.fallbackModels,
    })),
  };
}

function broadcastState() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("state", publicState());
}

function applyAppearance() {
  nativeTheme.themeSource = settings.appearance;
}

// ---------- rozhovory ----------

const convDir = () => path.join(app.getPath("userData"), "conversations");
const convPath = (id) => path.join(convDir(), `${id}.json`);
const indexPath = () => path.join(convDir(), "index.json");
const validId = (id) => typeof id === "string" && /^[a-z0-9-]{8,64}$/.test(id);

let index = []; // [{ id, title, updatedAt, provider }]
const convCache = new Map();

function loadIndex() {
  try {
    index = JSON.parse(fs.readFileSync(indexPath(), "utf8"));
    if (!Array.isArray(index)) index = [];
  } catch {
    index = [];
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

const pendingWrites = new Map();
function saveConv(conv, immediate = false) {
  conv.updatedAt = Date.now();
  convCache.set(conv.id, conv);
  const entry = { id: conv.id, title: conv.title, updatedAt: conv.updatedAt, provider: conv.provider };
  index = [entry, ...index.filter((c) => c.id !== conv.id)];
  const write = () => {
    pendingWrites.delete(conv.id);
    try {
      writeJson(convPath(conv.id), conv);
      writeJson(indexPath(), index);
    } catch (err) {
      console.error("Rozhovor sa nepodarilo uložiť:", err);
    }
  };
  clearTimeout(pendingWrites.get(conv.id));
  if (immediate) write();
  else pendingWrites.set(conv.id, setTimeout(write, 400));
}

function flushWrites() {
  for (const [id, t] of pendingWrites) {
    clearTimeout(t);
    const conv = convCache.get(id);
    if (conv) {
      try {
        writeJson(convPath(id), conv);
      } catch {
        /* nič */
      }
    }
  }
  pendingWrites.clear();
  try {
    writeJson(indexPath(), index);
  } catch {
    /* nič */
  }
}

function getConv(id) {
  if (!validId(id)) return null;
  if (convCache.has(id)) return convCache.get(id);
  try {
    const conv = JSON.parse(fs.readFileSync(convPath(id), "utf8"));
    convCache.set(id, conv);
    return conv;
  } catch {
    return null;
  }
}

function newId() {
  return crypto.randomUUID();
}

function makeTitle(text) {
  const t = String(text).replace(/\s+/g, " ").trim();
  return t.length > 60 ? `${t.slice(0, 57)}…` : t || "Nový rozhovor";
}

// Správa používateľa s prílohami: textové súbory sa vložia do textu,
// obrázky a PDF idú ako samostatné časti (files).
function userTurn(m, providerId) {
  const docs = [];
  const files = [];
  for (const meta of m.attachments || []) {
    const a = attachments.load(meta);
    if (!a) {
      docs.push(`[Príloha „${meta.name}“ už nie je k dispozícii.]`);
    } else if (a.kind === "text") {
      docs.push(`<dokument nazov="${a.name.replace(/"/g, "'")}">\n${a.text}\n</dokument>`);
    } else if (a.kind === "pdf" && (providerId === "grok" || providerId === "groq")) {
      docs.push(`[Príloha „${a.name}“ je PDF – ${providers.byId[providerId].name} PDF súbory nečíta.]`);
    } else {
      files.push({ kind: a.kind, mime: a.mime, name: a.name, data: a.data });
    }
  }
  const text = [...docs, m.text || ""].filter(Boolean).join("\n\n");
  return { role: "user", text: text || (files.length ? "Pozri si prílohu." : ""), files };
}

// História pre konkrétneho poskytovateľa a model (až po správu `uptoIndex`, bez nej).
function historyFor(conv, providerId, model, uptoIndex = conv.messages.length) {
  const out = [];
  for (const m of conv.messages.slice(0, uptoIndex)) {
    if (m.role === "user") out.push(userTurn(m, providerId));
    else if (m.role === "assistant") {
      if (m.error || !m.text) continue;
      out.push({ role: "assistant", text: m.text, raw: m.raw && m.raw.provider === providerId && m.raw.model === model ? m.raw : null });
    } else if (m.role === "compare") {
      const ok = m.answers.filter((a) => !a.error && a.text);
      const sum = m.summary && !m.summary.error && !m.summary.pending && m.summary.text ? m.summary : null;
      const pick =
        (sum && (m.chosen === "summary" || !m.chosen) ? { text: sum.text } : null) ||
        ok.find((a) => a.provider === m.chosen) || ok.find((a) => a.provider === providerId) || ok[0];
      if (pick) {
        out.push({ role: "assistant", text: pick.text, raw: pick.raw && pick.raw.provider === providerId && pick.raw.model === model ? pick.raw : null });
      }
    }
  }
  return out;
}

// ---------- odosielanie ----------

const running = new Map(); // convId -> Set<AbortController>

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

async function runAnswer(conv, providerId, target, history, msgId, slot = providerId) {
  // target: objekt odpovede, do ktorého sa píše (assistant správa alebo položka compare)
  const key = getKey(providerId);
  const model = target.model;
  const controller = new AbortController();
  if (!running.has(conv.id)) running.set(conv.id, new Set());
  running.get(conv.id).add(controller);
  target.text = "";
  target.pending = true;
  send("chat:update", { convId: conv.id, msgId: msgId, provider: slot, patch: { pending: true, text: "", model: model || null, provider: providerId }, running: true });

  let pendingDelta = "";
  let flushTimer = null;
  const flush = () => {
    flushTimer = null;
    if (!pendingDelta) return;
    send("chat:delta", { convId: conv.id, msgId: msgId, provider: slot, delta: pendingDelta });
    pendingDelta = "";
  };

  try {
    if (!key) throw new providers.ProviderError(`${providers.byId[providerId].name}: chýba API kľúč. Pridaj ho v Nastaveniach.`);
    if (!model) throw new providers.ProviderError(`${providers.byId[providerId].name}: nie je vybraný model. Vyber ho v Nastaveniach.`);
    const attempt = (m) =>
      providers.stream(
        providerId,
        { key, model: m, system: settings.system.trim(), messages: history, effort: settings.effort, signal: controller.signal },
        (delta) => {
          target.text += delta;
          pendingDelta += delta;
          if (!flushTimer) flushTimer = setTimeout(flush, 40);
        },
      );
    let result;
    try {
      result = await attempt(model);
    } catch (err) {
      // Model ukončený alebo neexistuje → načítame aktuálny zoznam a skúsime iný raz.
      const next = !controller.signal.aborted && !target.text ? await replacementModel(providerId, key, model, err) : null;
      if (!next) throw err;
      target.model = next;
      send("chat:update", { convId: conv.id, msgId: msgId, provider: slot, patch: { model: next } });
      result = await attempt(next);
      result.notice = `Model ${model} už nie je dostupný – použitý ${next} (nastavené natrvalo).`;
    }
    clearTimeout(flushTimer);
    flush();
    target.text = result.text;
    target.model = result.model || target.model;
    if (result.raw) target.raw = result.raw;
    else delete target.raw;
    if (result.notice) target.notice = result.notice;
    delete target.error;
    if (result.usage) {
      const entry = usage.record(providerId, target.model, result.usage);
      target.usage = result.usage;
      target.cost = entry ? usage.costOf(entry, settings.prices) : null;
      setImmediate(afterUsage);
    }
  } catch (err) {
    clearTimeout(flushTimer);
    flush();
    if (controller.signal.aborted) {
      target.notice = "Zastavené.";
      delete target.raw; // nedokončená odpoveď
    } else {
      target.error = err instanceof providers.ProviderError ? err.message : `${providers.byId[providerId].name}: ${err.message || err}`;
      delete target.raw;
    }
  } finally {
    delete target.pending;
    const set = running.get(conv.id);
    if (set) {
      set.delete(controller);
      if (!set.size) running.delete(conv.id);
    }
    saveConv(conv);
    send("chat:update", {
      convId: conv.id,
      msgId: msgId,
      provider: slot,
      patch: {
        pending: false,
        text: target.text,
        model: target.model,
        notice: target.notice || null,
        error: target.error || null,
        usage: target.usage || null,
        cost: target.cost === undefined ? null : target.cost,
      },
      running: running.has(conv.id),
    });
  }
}

const isModelGone = (err) =>
  err instanceof providers.ProviderError &&
  (err.status === 404 || /no longer available|not found|does not exist|model_not_found|unknown model|invalid model|decommissioned|deprecated/i.test(err.message));

async function replacementModel(providerId, key, model, err) {
  if (!isModelGone(err)) return null;
  let ids;
  try {
    ids = await providers.listModels(providerId, key);
  } catch {
    return null;
  }
  ids = ids.filter((id) => id !== model);
  if (!ids.length) return null;
  settings.modelCache[providerId] = { at: Date.now(), ids };
  // odporúčaný model priamo z chybovej hlášky (napr. „use models/gemini-3.5-flash-lite“)
  const hint = /use (?:models\/)?([a-z0-9][a-z0-9._-]*[a-z0-9])/i.exec(err.message);
  const next = hint && ids.includes(hint[1]) ? hint[1] : providers.pickDefault(providerId, ids);
  if (!next) return null;
  settings.models[providerId] = next;
  saveSettings();
  broadcastState();
  return next;
}

function startSingle(conv, providerId, uptoIndex) {
  const model = modelFor(providerId);
  const msg = { id: newId(), role: "assistant", provider: providerId, model, text: "", at: Date.now() };
  conv.messages.splice(uptoIndex, 0, msg);
  return { msg, run: () => runAnswer(conv, providerId, msg, historyFor(conv, providerId, model, uptoIndex), msg.id) };
}

function startCompare(conv, providerIds, uptoIndex) {
  const msg = {
    id: newId(),
    role: "compare",
    chosen: null,
    at: Date.now(),
    answers: providerIds.map((p) => ({ provider: p, model: modelFor(p), text: "" })),
  };
  conv.messages.splice(uptoIndex, 0, msg);
  const runs = msg.answers.map((a) => () => runAnswer(conv, a.provider, a, historyFor(conv, a.provider, a.model, uptoIndex), msg.id));
  return {
    msg,
    run: async () => {
      // rozhovor beží až do konca súhrnu (aj v krátkej pauze medzi odpoveďami a súhrnom)
      const guard = new AbortController();
      if (!running.has(conv.id)) running.set(conv.id, new Set());
      running.get(conv.id).add(guard);
      try {
        await Promise.all(runs.map((r) => r()));
        if (!guard.signal.aborted && !msg.answers.some((a) => a.notice === "Zastavené.")) await summarize(conv, msg);
      } finally {
        const set = running.get(conv.id);
        if (set) {
          set.delete(guard);
          if (!set.size) running.delete(conv.id);
        }
        send("chat:update", { convId: conv.id, msgId: msg.id, provider: msg.answers[0].provider, patch: {}, running: running.has(conv.id) });
      }
    },
  };
}

// ---------- súhrnná odpoveď ----------

function summarizerFor(answers) {
  if (settings.summarizer === "off") return null;
  if (settings.summarizer !== "auto" && isEnabled(settings.summarizer)) return settings.summarizer;
  if (isEnabled("claude")) return "claude";
  const ok = answers.find((a) => !a.error && a.text && isEnabled(a.provider));
  return ok ? ok.provider : PROVIDER_IDS.find(isEnabled) || null;
}

const SUMMARY_PROMPT = `Si skúsený redaktor. Používateľ položil otázku viacerým AI asistentom naraz a dostal od nich odpovede (nižšie). Používateľ ich nechce čítať všetky – chce JEDNU prehľadnú odpoveď.
Postup:
1. Vyhodnoť odpovede – čo je správne a najužitočnejšie, kde sa líšia alebo si protirečia, čo niektorá vynechala alebo uviedla nesprávne.
2. Napíš jednu ucelenú odpoveď na pôvodnú otázku, ktorá spojí to najlepšie zo všetkých:
   - začni 1–3 vetami s priamou odpoveďou,
   - potom podrobnosti, prehľadne členené (krátke odseky, odrážky, prípadne tabuľka),
   - nič neopakuj, nespomínaj, ktorý asistent čo napísal (okrem poslednej časti),
   - kde sa odpovede rozchádzajú, uveď správnu verziu, prípadne obe s vysvetlením.
3. Na koniec pridaj krátku časť „**Zhoda a rozdiely**“ (2–4 body): v čom sa asistenti zhodli, v čom sa líšili a ktorá odpoveď bola najlepšia.
Odpovedaj v jazyku otázky, formátuj v Markdowne. Nepíš úvod typu „Tu je súhrn“.`;

function summaryHistory(conv, msg, providerId, model) {
  const idx = conv.messages.indexOf(msg);
  const history = historyFor(conv, providerId, model, idx);
  const question = history.pop() || { role: "user", text: "", files: [] };
  const answers = msg.answers
    .filter((a) => !a.error && a.text)
    .map((a) => `<odpoved asistent="${providers.byId[a.provider] ? providers.byId[a.provider].name : a.provider}">\n${a.text}\n</odpoved>`)
    .join("\n\n");
  question.text = `${SUMMARY_PROMPT}\n\n<otazka>\n${question.text}\n</otazka>\n\n${answers}`;
  question.raw = null;
  return [...history, question];
}

async function summarize(conv, msg) {
  const ok = msg.answers.filter((a) => !a.error && a.text);
  if (ok.length < 2) return;
  const providerId = summarizerFor(msg.answers);
  if (!providerId) return;
  const model = modelFor(providerId);
  msg.summary = { provider: providerId, model, text: "" };
  await runAnswer(conv, providerId, msg.summary, summaryHistory(conv, msg, providerId, model), msg.id, "summary");
}

// ---------- útrata ----------

function afterUsage() {
  broadcastState();
  if (!settings.budget) return;
  const month = usage.monthKey(Date.now());
  const total = usage.monthTotal(settings.prices);
  const level = total >= settings.budget ? 100 : total >= settings.budget * 0.8 ? 80 : 0;
  if (!level) return;
  const mark = `${month}:${level}`;
  // upozorniť len raz za mesiac na každú hranicu (80 % a 100 %)
  if (settings.budgetWarned === mark || (level === 80 && settings.budgetWarned === `${month}:100`)) return;
  settings.budgetWarned = mark;
  saveSettings();
  send("usage:alert", { level, total, budget: settings.budget });
}

// ---------- počítanie tokenov ----------

const limitCache = new Map(); // "agent|model" -> { at, n }
const histCount = new Map(); // "agent|model|conv|počet správ" -> { tokens, exact }

async function limitFor(id, key, model) {
  const k = `${id}|${model}`;
  const c = limitCache.get(k);
  if (c && Date.now() - c.at < 24 * 3600 * 1000) return c.n;
  const n = await providers.contextLimit(id, key, model);
  limitCache.set(k, { at: Date.now(), n });
  return n;
}

async function countFor(id, conv, draft) {
  const key = getKey(id);
  const model = modelFor(id);
  const system = settings.system.trim();
  const history = conv ? historyFor(conv, id, model) : [];
  const limitP = limitFor(id, key, model).catch(() => null);
  let hist = { tokens: 0, exact: true };
  if (history.length) {
    const hk = `${id}|${model}|${conv.id}|${conv.messages.length}|${system.length}`;
    hist = histCount.get(hk);
    if (!hist) {
      hist = await providers.countTokens(id, { key, model, system, messages: history });
      if (histCount.size > 50) histCount.clear();
      histCount.set(hk, hist);
    }
  }
  let total = hist;
  if (draft) total = await providers.countTokens(id, { key, model, system, messages: [...history, draft] });
  const limit = await limitP;
  return {
    id,
    name: providers.byId[id].name,
    model,
    tokens: total.tokens,
    prompt: draft ? Math.max(0, total.tokens - hist.tokens) : 0,
    exact: total.exact && hist.exact,
    limit,
    remaining: limit ? Math.max(0, limit - total.tokens) : null,
    rate: providers.rateOf(id), // limit tokenov za minútu u poskytovateľa (z poslednej odpovede)
  };
}

// ---------- IPC ----------

function fromMain(event) {
  return mainWindow && event.sender === mainWindow.webContents;
}

function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!fromMain(event)) throw new Error("Nepovolený odosielateľ");
    return fn(...args);
  });
}

function registerIpc() {
  handle("state:get", () => publicState());

  handle("tokens:count", async ({ convId, text, attachments: ids } = {}) => {
    const conv = typeof convId === "string" ? getConv(convId) : null;
    const metas = attachments.peek(ids);
    const agents = PROVIDER_IDS.filter(isEnabled);
    return Promise.all(
      agents.map((id) => {
        const t = userTurn({ text: String(text || "").slice(0, 2000000), attachments: metas }, id);
        return countFor(id, conv, t.text || t.files.length ? t : null).catch(() => null);
      }),
    ).then((rows) => rows.filter(Boolean));
  });

  handle("settings:set", (patch) => {
    if (!patch || typeof patch !== "object") return publicState();
    if (APPEARANCES.includes(patch.appearance)) {
      settings.appearance = patch.appearance;
      applyAppearance();
    }
    if (Number.isFinite(patch.fontSize)) settings.fontSize = Math.min(20, Math.max(12, Math.round(patch.fontSize)));
    if (["enter", "mod-enter"].includes(patch.sendKey)) settings.sendKey = patch.sendKey;
    if (typeof patch.system === "string") settings.system = patch.system.slice(0, 20000);
    if (EFFORTS.includes(patch.effort)) settings.effort = patch.effort;
    if (PROVIDER_IDS.includes(patch.provider)) settings.provider = patch.provider;
    if (["last", "api", ...PROVIDER_IDS].includes(patch.startAgent)) settings.startAgent = patch.startAgent;
    if (["api", ...PROVIDER_IDS].includes(patch.view)) settings.view = patch.view;
    if (["auto", "off", ...PROVIDER_IDS].includes(patch.summarizer)) settings.summarizer = patch.summarizer;
    if (Array.isArray(patch.order)) {
      settings.order = [...new Set(patch.order.filter((id) => PROVIDER_IDS.includes(id)))];
      buildMenu(); // ⌘1–9 podľa nového poradia
    }
    if (typeof patch.sidebar === "boolean") settings.sidebar = patch.sidebar;
    if (Number.isFinite(patch.budget) && patch.budget >= 0 && patch.budget < 1e6) {
      settings.budget = Math.round(patch.budget * 100) / 100;
      settings.budgetWarned = "";
    }
    saveSettings();
    broadcastState();
    return publicState();
  });

  // Úvodná obrazovka: { agents: { claude: { on, mode } } }
  handle("onboarding:finish", ({ agents } = {}) => {
    for (const id of PROVIDER_IDS) {
      const a = agents && agents[id];
      if (!a) continue;
      settings.enabled[id] = Boolean(a.on);
      settings.modes[id] = a.mode === "api" ? "api" : "web";
    }
    const firstWeb = PROVIDER_IDS.find((id) => settings.enabled[id] !== false && modeOf(id) === "web");
    settings.view = PROVIDER_IDS.some(isEnabled) ? "api" : firstWeb || "api";
    settings.onboarded = true;
    saveSettings();
    broadcastState();
    return publicState();
  });
  handle("onboarding:reset", () => {
    settings.onboarded = false;
    saveSettings();
    broadcastState();
    return publicState();
  });

  // Pridanie/úprava agenta: { id?, preset?, name, web, api, model }
  handle("custom:save", (data) => {
    if (!data || typeof data !== "object") throw new Error("Chýbajú údaje.");
    const preset = providers.PRESETS.find((x) => x.key === data.preset);
    const old = data.id ? customOf(data.id) : null;
    if (data.id && !old) throw new Error("Agent neexistuje.");
    if (!old && settings.custom.length >= MAX_CUSTOM) throw new Error(`Pridať môžeš najviac ${MAX_CUSTOM} agentov.`);
    const name = String(data.name || (preset && preset.name) || "").trim();
    if (!name) throw new Error("Zadaj názov agenta.");
    if (name.length > 40) throw new Error("Názov je príliš dlhý (najviac 40 znakov).");
    const webUrl = cleanUrl(data.web !== undefined ? data.web : preset && preset.web, "web");
    const apiUrl = cleanUrl(data.api !== undefined ? data.api : preset && preset.api, "api");
    if (!webUrl && !apiUrl) throw new Error("Zadaj webovú adresu, API adresu alebo obe.");
    const entry = {
      id: old ? old.id : `c-${crypto.randomBytes(5).toString("hex")}`,
      name,
      web: webUrl,
      api: apiUrl,
      model: String(data.model !== undefined ? data.model : (preset && preset.model) || "").trim().slice(0, 200),
      color: old ? old.color : (preset && preset.color) || CUSTOM_COLORS[settings.custom.length % CUSTOM_COLORS.length],
      preset: old ? old.preset : preset ? preset.key : "",
    };
    if (old) {
      if (old.api !== entry.api) delete settings.modelCache[entry.id];
      settings.custom = settings.custom.map((c) => (c.id === entry.id ? entry : c));
    } else {
      settings.custom.push(entry);
      settings.enabled[entry.id] = true;
      settings.modes[entry.id] = entry.web ? "web" : "api";
    }
    applyCustom();
    if (settings.view === entry.id && modeOf(entry.id) !== "web") settings.view = "api";
    saveSettings();
    buildMenu();
    broadcastState();
    return { id: entry.id, state: publicState() };
  });

  handle("custom:delete", async (id) => {
    const c = customOf(id);
    if (!c) return { removed: false, state: publicState() };
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "warning",
      message: `Odstrániť agenta ${c.name}?`,
      detail: "Zmizne z prepínača aj z nastavení a jeho API kľúč sa vymaže. Rozhovory ostanú.",
      buttons: ["Odstrániť", "Zrušiť"],
      defaultId: 1,
      cancelId: 1,
    });
    if (response !== 0) return { removed: false, state: publicState() };
    settings.custom = settings.custom.filter((c) => c.id !== id);
    for (const k of ["keys", "models", "enabled", "modelCache", "modes"]) delete settings[k][id];
    if (settings.view === id) settings.view = "api";
    if (settings.startAgent === id) settings.startAgent = "last";
    if (settings.provider === id) settings.provider = "claude";
    applyCustom();
    web.remove(id);
    saveSettings();
    buildMenu();
    broadcastState();
    return { removed: true, state: publicState() };
  });

  handle("provider:set", (id, patch) => {
    if (!PROVIDER_IDS.includes(id) || !patch) return publicState();
    if (typeof patch.on === "boolean") settings.enabled[id] = patch.on;
    if (patch.mode === "web" || patch.mode === "api") settings.modes[id] = patch.mode;
    if (typeof patch.model === "string") settings.models[id] = patch.model.trim().slice(0, 200);
    saveSettings();
    broadcastState();
    return publicState();
  });

  handle("key:set", async (id, key) => {
    if (!PROVIDER_IDS.includes(id)) throw new Error("Neznámy poskytovateľ");
    key = String(key || "").trim();
    if (!key) {
      delete settings.keys[id];
      delete settings.modelCache[id];
      saveSettings();
      broadcastState();
      return { ok: true, state: publicState() };
    }
    // Kľúč sa najprv overí načítaním zoznamu modelov
    let ids;
    try {
      ids = await providers.listModels(id, key);
    } catch (err) {
      return { ok: false, error: err.message || String(err), state: publicState() };
    }
    settings.keys[id] = { ...encryptKey(key), tail: key.slice(-4) };
    settings.modelCache[id] = { at: Date.now(), ids };
    if (settings.enabled[id] === false) delete settings.enabled[id];
    if (settings.models[id] && !ids.includes(settings.models[id])) delete settings.models[id];
    saveSettings();
    broadcastState();
    return { ok: true, count: ids.length, state: publicState() };
  });

  handle("models:refresh", async (id, force) => {
    if (!PROVIDER_IDS.includes(id) || !hasKey(id)) return publicState();
    const cache = settings.modelCache[id];
    if (!force && cache && Date.now() - cache.at < MODEL_CACHE_MS) return publicState();
    try {
      settings.modelCache[id] = { at: Date.now(), ids: await providers.listModels(id, getKey(id)) };
      saveSettings();
    } catch (err) {
      return { ...publicState(), error: err.message };
    }
    broadcastState();
    return publicState();
  });

  handle("conv:list", () => index);

  handle("conv:get", (id) => {
    const conv = getConv(id);
    return conv ? { ...conv, running: running.has(id) } : null;
  });

  handle("conv:delete", (id) => {
    if (!validId(id)) return index;
    stopConv(id);
    try {
      attachments.removeFor(getConv(id));
    } catch {
      /* nič */
    }
    convCache.delete(id);
    index = index.filter((c) => c.id !== id);
    try {
      fs.rmSync(convPath(id), { force: true });
      writeJson(indexPath(), index);
    } catch {
      /* nič */
    }
    return index;
  });

  handle("conv:rename", (id, title) => {
    const conv = getConv(id);
    if (!conv) return index;
    conv.title = makeTitle(title);
    saveConv(conv, true);
    return index;
  });

  // Odoslanie správy. mode: "single" (aktuálny poskytovateľ) alebo "all".
  handle("chat:send", ({ convId, text, mode, provider, attachments: attachIds }) => {
    text = String(text || "").trim();
    const ids = Array.isArray(attachIds) ? attachIds.filter((x) => typeof x === "string") : [];
    if (!text && !ids.length) throw new Error("Prázdna správa");
    let conv = convId ? getConv(convId) : null;
    if (conv && running.has(conv.id)) throw new Error("Počkaj, kým sa dokončí predchádzajúca odpoveď.");
    const files = attachments.commit(ids);
    if (!text && !files.length) throw new Error("Prílohy sa nepodarilo pripraviť. Pridaj ich znova.");
    if (!conv) {
      conv = { id: newId(), title: makeTitle(text || files.map((f) => f.name).join(", ")), createdAt: Date.now(), provider: settings.provider, messages: [] };
    }
    if (PROVIDER_IDS.includes(provider)) conv.provider = provider;
    // agent rozhovoru sa medzitým prepol na web → pokračuje prvý agent s API kľúčom
    if (mode !== "all" && !isEnabled(conv.provider)) {
      const next = PROVIDER_IDS.find(isEnabled);
      if (!next) throw new Error("Nemáš žiadneho agenta s API kľúčom. Pridaj ho v Nastaveniach.");
      conv.provider = next;
    }

    // nevybraté porovnanie: pokračujeme s aktuálnym poskytovateľom
    const lastCompare = [...conv.messages].reverse().find((m) => m.role === "compare");
    if (mode !== "all" && lastCompare && !lastCompare.chosen) {
      const ok = lastCompare.answers.filter((a) => !a.error && a.text);
      const pick = ok.find((a) => a.provider === conv.provider) || ok[0];
      if (pick) lastCompare.chosen = pick.provider;
    }

    const userMsg = { id: newId(), role: "user", text, at: Date.now() };
    if (files.length) userMsg.attachments = files;
    conv.messages.push(userMsg);
    let job;
    if (mode === "all") {
      const ids = PROVIDER_IDS.filter(isEnabled);
      if (!ids.length) throw new Error("Nemáš pridaný žiadny API kľúč. Pridaj ho v Nastaveniach.");
      job = startCompare(conv, ids, conv.messages.length);
    } else {
      job = startSingle(conv, conv.provider, conv.messages.length);
    }
    saveConv(conv, true);
    setImmediate(() => job.run());
    return { ...conv, running: true };
  });

  // Nová odpoveď na rovnakú otázku (posledná odpoveď)
  handle("chat:retry", ({ convId, msgId, provider }) => {
    const conv = getConv(convId);
    if (!conv || running.has(conv.id)) return conv;
    const i = conv.messages.findIndex((m) => m.id === msgId);
    if (i < 0) return conv;
    const msg = conv.messages[i];
    if (msg.role === "assistant") {
      const p = PROVIDER_IDS.includes(provider) ? provider : msg.provider;
      conv.messages.splice(i, 1);
      conv.provider = p;
      const job = startSingle(conv, p, i);
      saveConv(conv, true);
      setImmediate(() => job.run());
    } else if (msg.role === "compare" && provider === "summary") {
      setImmediate(() => summarize(conv, msg));
    } else if (msg.role === "compare") {
      const a = msg.answers.find((x) => x.provider === provider);
      if (!a) return conv;
      a.model = modelFor(a.provider);
      delete a.error;
      delete a.notice;
      delete a.raw;
      delete a.usage;
      delete a.cost;
      saveConv(conv, true);
      setImmediate(async () => {
        await runAnswer(conv, a.provider, a, historyFor(conv, a.provider, a.model, i), msg.id);
        // nová odpoveď → súhrn sa urobí znova (ak sú aspoň dve)
        if (!a.error && !msg.chosen) await summarize(conv, msg);
      });
    }
    return { ...conv, running: true };
  });

  // Výber odpovede z porovnania – v rozhovore pokračuje vybraný model
  handle("chat:choose", ({ convId, msgId, provider }) => {
    const conv = getConv(convId);
    if (!conv || !(PROVIDER_IDS.includes(provider) || provider === "summary")) return conv;
    const msg = conv.messages.find((m) => m.id === msgId && m.role === "compare");
    if (!msg) return conv;
    msg.chosen = provider;
    if (provider !== "summary") conv.provider = provider;
    saveConv(conv, true);
    return { ...conv, running: running.has(conv.id) };
  });

  handle("conv:set-provider", ({ convId, provider }) => {
    if (!PROVIDER_IDS.includes(provider)) return null;
    settings.provider = provider;
    saveSettings();
    const conv = getConv(convId);
    if (conv) {
      conv.provider = provider;
      saveConv(conv);
    }
    broadcastState();
    return conv;
  });

  handle("chat:stop", (convId) => stopConv(convId));

  handle("usage:summary", (month) => {
    const m = typeof month === "string" && /^\d{4}-\d{2}$/.test(month) ? month : undefined;
    return { ...usage.summary(settings.prices, m), budget: settings.budget };
  });

  handle("usage:set-price", (model, price) => {
    model = String(model || "").slice(0, 200);
    if (!model) return null;
    const num = (v) => (v === "" || v === null || v === undefined ? NaN : Number(String(v).replace(",", ".")));
    if (!price) delete settings.prices[model];
    else {
      const p = { in: num(price.in), out: num(price.out), cacheRead: num(price.cacheRead) };
      if (!Number.isFinite(p.in) || !Number.isFinite(p.out) || p.in < 0 || p.out < 0) throw new Error("Zadaj ceny ako čísla");
      if (!Number.isFinite(p.cacheRead)) delete p.cacheRead;
      settings.prices[model] = p;
    }
    saveSettings();
    broadcastState();
    return true;
  });

  handle("usage:clear", async () => {
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "warning",
      message: "Vymazať prehľad útraty?",
      detail: "Odstráni sa záznam spotreby tokenov. Rozhovory ostanú. Skutočnú útratu vždy vidíš aj v konzole poskytovateľa.",
      buttons: ["Vymazať", "Zrušiť"],
      defaultId: 1,
      cancelId: 1,
    });
    if (response !== 0) return false;
    usage.clear();
    broadcastState();
    return true;
  });

  handle("app:check-updates", () => updater.check(true));
  handle("app:open-external", (url) => openExternalSafe(url));
  handle("app:open-data", () => shell.openPath(app.getPath("userData")));

  handle("data:export", async () => {
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: "Exportovať rozhovory",
      defaultPath: path.join(app.getPath("documents"), `Agenti-rozhovory-${new Date().toISOString().slice(0, 10)}.json`),
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (canceled || !filePath) return false;
    flushWrites();
    const all = index.map((c) => getConv(c.id)).filter(Boolean).map(({ id, title, createdAt, updatedAt, messages }) => ({
      id,
      title,
      createdAt,
      updatedAt,
      messages: messages.map(({ raw, ...m }) => {
        if (m.attachments) m.attachments = m.attachments.map(({ name, kind, size }) => ({ name, kind, size }));
        return m.answers ? { ...m, answers: m.answers.map(({ raw: _r, ...a }) => a) } : m;
      }),
    }));
    fs.writeFileSync(filePath, JSON.stringify(all, null, 2));
    return true;
  });

  // ---------- webové verzie agentov ----------

  handle("web:show", (id) => web.show(PROVIDER_IDS.includes(id) ? id : null));
  handle("web:layout", (rect) => {
    const zoom = mainWindow ? mainWindow.webContents.getZoomFactor() : 1;
    if (rect) web.layout({ x: rect.x * zoom, y: rect.y * zoom, width: rect.width * zoom, height: rect.height * zoom });
    return true;
  });
  handle("web:freeze", (on) => web.freeze(Boolean(on)));
  handle("favorites:list", () => favoritesList());
  handle("favorites:save", (list) => {
    settings.favorites = sanitizeFavorites(list);
    saveSettings();
    return favoritesList();
  });
  handle("web:insert", ({ id, text } = {}) => (PROVIDER_IDS.includes(id) ? web.insertText(id, String(text || "")) : false));
  handle("webhistory:list", () => web.historyList());
  handle("webhistory:remove", (key) => web.removeHistory(typeof key === "string" ? key : ""));
  handle("web:open", ({ id, url, fav } = {}) => (PROVIDER_IDS.includes(id) ? web.openUrl(id, String(url || ""), { fav: Boolean(fav) }) : null));
  handle("web:nav", ({ id, action } = {}) => (PROVIDER_IDS.includes(id) ? web.navigate(id, action) : null));
  handle("web:clear", () => web.clearData(mainWindow));


  // ---------- prílohy ----------

  handle("attach:add", (files) => {
    const added = [];
    const errors = [];
    for (const f of Array.isArray(files) ? files : []) {
      try {
        added.push(attachments.add(f && f.name, f && f.data));
      } catch (err) {
        errors.push(err.message);
      }
    }
    return { added, errors };
  });

  handle("attach:discard", (id) => {
    attachments.discard(id);
    return true;
  });

  handle("attach:pick", async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: "Priložiť súbory",
      buttonLabel: "Priložiť",
      properties: ["openFile", "multiSelections"],
    });
    const added = [];
    const errors = [];
    if (canceled) return { added, errors };
    for (const file of filePaths) {
      try {
        const st = fs.statSync(file);
        if (st.size > 50 * 1024 * 1024) throw new Error(`Súbor „${path.basename(file)}“ je príliš veľký (${attachments.sizeLabel(st.size)}).`);
        added.push(attachments.add(path.basename(file), fs.readFileSync(file)));
      } catch (err) {
        errors.push(err.message);
      }
    }
    return { added, errors };
  });

  handle("data:clear", async () => {
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "warning",
      message: "Vymazať všetky rozhovory?",
      detail: "Rozhovory sa natrvalo odstránia z tohto Macu. API kľúče a nastavenia ostanú.",
      buttons: ["Vymazať", "Zrušiť"],
      defaultId: 1,
      cancelId: 1,
    });
    if (response !== 0) return false;
    for (const id of running.keys()) stopConv(id);
    for (const t of pendingWrites.values()) clearTimeout(t);
    pendingWrites.clear();
    convCache.clear();
    index = [];
    fs.rmSync(convDir(), { recursive: true, force: true });
    attachments.clearAll();
    return true;
  });
}

function stopConv(id) {
  const set = running.get(id);
  if (set) for (const c of set) c.abort();
  return true;
}

function openExternalSafe(url) {
  if (/^(https?|mailto):/i.test(String(url))) shell.openExternal(url).catch(() => {});
}

// ---------- okno ----------

function command(name) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.webContents.send("command", name);
  }
}

function buildMenu() {
  const providerItems = orderedProviders().map((p, i) => ({
    label: p.name,
    accelerator: i < 9 ? `CmdOrCtrl+${i + 1}` : undefined,
    click: () => command(`provider:${p.id}`),
  }));
  const template = [
    ...(IS_MAC
      ? [
          {
            label: "Agenti",
            submenu: [
              { label: "O aplikácii Agenti", click: () => command("about") },
              { label: "Skontrolovať aktualizácie…", click: () => updater.check(true) },
              { type: "separator" },
              { label: "Nastavenia…", accelerator: "Cmd+,", click: () => command("settings") },
              { type: "separator" },
              { role: "services", label: "Služby" },
              { type: "separator" },
              { role: "hide", label: "Skryť Agenti" },
              { role: "hideOthers", label: "Skryť ostatné" },
              { role: "unhide", label: "Zobraziť všetko" },
              { type: "separator" },
              { role: "quit", label: "Ukončiť Agenti" },
            ],
          },
        ]
      : []),
    {
      label: "Rozhovor",
      submenu: [
        { label: "Nový rozhovor", accelerator: "CmdOrCtrl+N", click: () => command("new") },
        { label: "API – odpovede od všetkých", accelerator: "CmdOrCtrl+Shift+A", click: () => command("view:api") },
        { label: "Zastaviť odpoveď", accelerator: "CmdOrCtrl+.", click: () => command("stop") },
        { type: "separator" },
        ...providerItems,
        ...(IS_MAC ? [] : [{ type: "separator" }, { label: "Nastavenia…", accelerator: "Ctrl+,", click: () => command("settings") }]),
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
        { type: "separator" },
        { label: "Hľadať v rozhovoroch", accelerator: "CmdOrCtrl+F", click: () => command("search") },
      ],
    },
    {
      label: "Zobraziť",
      submenu: [
        { label: "Bočný panel", accelerator: "CmdOrCtrl+Shift+S", click: () => command("toggle-sidebar") },
        { type: "separator" },
        { label: "Späť na stránke", accelerator: "CmdOrCtrl+[", click: () => command("web:back") },
        { label: "Dopredu na stránke", accelerator: "CmdOrCtrl+]", click: () => command("web:forward") },
        { label: "Znova načítať stránku", accelerator: "CmdOrCtrl+R", click: () => command("web:reload") },
        { type: "separator" },
        { label: "Panel Sťahovanie", accelerator: "Alt+CmdOrCtrl+L", click: () => command("downloads:toggle") },
        { type: "separator" },
        { role: "resetZoom", label: "Skutočná veľkosť" },
        { role: "zoomIn", label: "Zväčšiť" },
        { role: "zoomOut", label: "Zmenšiť" },
        { type: "separator" },
        { role: "togglefullscreen", label: "Celá obrazovka" },
      ],
    },
    {
      label: "Okno",
      submenu: [{ role: "minimize", label: "Minimalizovať" }, { role: "zoom", label: "Zväčšiť okno" }, { type: "separator" }, { role: "close", label: "Zavrieť" }],
    },
    {
      role: "help",
      label: "Pomoc",
      submenu: [
        { label: "Pomocník Agenti", accelerator: "CmdOrCtrl+Shift+/", click: () => command("help") },
        { label: "Klávesové skratky", click: () => command("shortcuts") },
        { label: "Riešenie problémov", click: () => command("trouble") },
        { type: "separator" },
        { label: "Stránka projektu", click: () => openExternalSafe("https://github.com/s6f8ws6nmf-wq/Agenti") },
        { label: "Nahlásiť problém…", click: () => openExternalSafe("https://github.com/s6f8ws6nmf-wq/Agenti/issues/new") },
        ...(IS_MAC ? [] : [{ type: "separator" }, { label: "O aplikácii Agenti", click: () => command("about") }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Uložená poloha okna – len ak je aspoň čiastočne na niektorej obrazovke.
function savedBounds() {
  const w = settings.window;
  if (!w || ![w.width, w.height].every((n) => Number.isFinite(n) && n >= 200)) return { width: 1180, height: 820 };
  const size = { width: Math.max(640, Math.round(w.width)), height: Math.max(480, Math.round(w.height)) };
  if (!Number.isFinite(w.x) || !Number.isFinite(w.y)) return size;
  const visible = screen.getAllDisplays().some(({ workArea: a }) => w.x + 100 <= a.x + a.width && w.x + size.width - 100 >= a.x && w.y >= a.y - 10 && w.y + 40 <= a.y + a.height);
  return visible ? { ...size, x: Math.round(w.x), y: Math.round(w.y) } : size;
}

function rememberBounds() {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isFullScreen() || mainWindow.isMinimized()) return;
  const maximized = mainWindow.isMaximized();
  const b = maximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
  settings.window = { x: b.x, y: b.y, width: b.width, height: b.height, maximized };
  saveSettings();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    ...savedBounds(),
    minWidth: 640,
    minHeight: 480,
    title: "Agenti",
    show: false,
    ...(IS_MAC
      ? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 16, y: 18 }, vibrancy: "sidebar", visualEffectState: "followWindow", backgroundColor: "#00000000" }
      : { backgroundColor: nativeTheme.shouldUseDarkColors ? "#1c1c1e" : "#f5f5f7", autoHideMenuBar: true }),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });

  const wc = mainWindow.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: "deny" };
  });
  wc.on("will-navigate", (event, url) => {
    if (url !== wc.getURL()) {
      event.preventDefault();
      openExternalSafe(url);
    }
  });
  wc.on("will-attach-webview", (event) => event.preventDefault());

  mainWindow.loadFile(path.join(__dirname, "index.html"), { query: { mac: IS_MAC ? "1" : "0" } });
  mainWindow.once("ready-to-show", () => {
    if (settings.window && settings.window.maximized) mainWindow.maximize();
    mainWindow.show();
  });
  let boundsTimer = null;
  const onMove = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(rememberBounds, 400);
  };
  for (const ev of ["resize", "move", "maximize", "unmaximize"]) mainWindow.on(ev, onMove);
  mainWindow.on("close", () => {
    clearTimeout(boundsTimer);
    rememberBounds();
    writeSettingsNow();
  });
  mainWindow.on("enter-full-screen", () => wc.send("fullscreen", true));
  mainWindow.on("leave-full-screen", () => wc.send("fullscreen", false));
  mainWindow.on("closed", () => {
    web.reset();
    mainWindow = null;
  });
}

// ---------- štart ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    migrateFromAgenti();
    loadSettings();
    usage.init(app.getPath("userData"));
    attachments.init(app.getPath("userData"));
    downloads.init({
      getMainWindow: () => mainWindow,
      send,
      retry: (url) => web.downloadURL(url),
    });
    web.init({ getWindow: () => mainWindow, store, notify: send, nameOf: (id) => (providers.byId[id] ? providers.byId[id].name : "") });
    if (settings.startAgent !== "last") settings.view = settings.startAgent;
    loadIndex();
    applyAppearance();
    registerIpc();
    buildMenu();
    createWindow();
    app.setAboutPanelOptions({
      applicationName: "Agenti",
      applicationVersion: app.getVersion(),
      copyright: "Claude · ChatGPT · Grok · Gemini",
    });
    updater.start({ store, getWindow: () => mainWindow });
  });

  app.on("activate", () => {
    if (!mainWindow) createWindow();
  });

  app.on("before-quit", () => {
    for (const id of running.keys()) stopConv(id);
    flushWrites();
    usage.flush();
    clearTimeout(saveTimer);
    try {
      fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), { mode: 0o600 });
    } catch {
      /* nič */
    }
  });

  app.on("window-all-closed", () => {
    if (!IS_MAC) app.quit();
  });
}
