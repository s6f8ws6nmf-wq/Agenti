// Zabezpečenie prehliadača a prihlásenie do Google.
//
// Google blokuje prihlásenie, keď identita prehliadača nesedí sama so sebou
// („Tento prehliadač alebo aplikácia nemusí byť bezpečná“): napr. hlavička
// tvrdí Firefox alebo Google Chrome, ale JavaScript a Client Hints hovoria
// Chromium. Merania iných Electron aplikácií (2026) ukazujú, že spoľahlivo
// prejde jedine poctivá, neupravená identita Electronu – rovnaká v hlavičke,
// v JavaScripte aj v Client Hints, počas celej cesty vrátane presmerovaní.
//
// Preto: všetko, čo patrí Google (Gemini, prihlásenie, gstatic…), a celá
// stránka, ktorá je na Google, dostane nezmenenú identitu Electronu a Client
// Hints sa nemenia. Ostatné stránky (Claude, Grok, ChatGPT) ostávajú ako v 1.1.0.

const { app, dialog, session, shell } = require("electron");

// Pôvodná identita Electronu – zachytená skôr, než ju prepíšeme.
const ELECTRON_UA = app.userAgentFallback;

const CHROME_MAJOR = String(process.versions.chrome || "138").split(".")[0];
const CHROME_UA =
  `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_MAJOR}.0.0.0 Safari/537.36`;
const CHROME_BRANDS =
  `"Google Chrome";v="${CHROME_MAJOR}", "Chromium";v="${CHROME_MAJOR}", "Not/A)Brand";v="24"`;

// Stránky, na ktorých prebieha prihlásenie do Google
const GOOGLE_SIGNIN_HOSTS = new Set(["accounts.google.com", "accounts.youtube.com", "myaccount.google.com"]);

// Stránky, ktoré smú žiadať mikrofón/kameru (diktovanie, hlasový režim)
const TRUSTED_SITES = [
  "claude.ai",
  "anthropic.com",
  "grok.com",
  "x.ai",
  "x.com",
  "chatgpt.com",
  "openai.com",
  "gemini.google.com",
  "google.com",
];

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function hostMatches(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}

function isGoogleSignIn(url) {
  const host = hostOf(url);
  return GOOGLE_SIGNIN_HOSTS.has(host) || /^accounts\.google\.[a-z.]+$/.test(host);
}

function isTrusted(url) {
  const host = hostOf(url);
  return TRUSTED_SITES.some((d) => hostMatches(host, d));
}

// Všetky domény Google, cez ktoré ide Gemini a prihlásenie
function isGoogle(url) {
  const host = hostOf(url);
  return (
    /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host) ||
    ["googleusercontent.com", "gstatic.com", "googleapis.com", "google.dev", "youtube.com", "ggpht.com", "googlevideo.com", "doubleclick.net"].some(
      (d) => hostMatches(host, d),
    )
  );
}

function userAgentFor(url) {
  return isGoogle(url) ? ELECTRON_UA : CHROME_UA;
}

// Povolené adresy vnútri aplikácie: len zabezpečené https (+ technické blob/data/about).
function isInAppUrl(url) {
  if (url === "about:blank" || url === "") return true;
  if (/^(blob|data):/i.test(url)) return true;
  return /^https:\/\//i.test(url);
}

function pageUrlOf(details) {
  try {
    if (details.resourceType === "mainFrame") return details.url;
    return (details.webContents && details.webContents.getURL()) || "";
  } catch {
    return "";
  }
}

function installHeaderRules(ses) {
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = details.requestHeaders;
    if (isGoogle(details.url) || isGoogle(pageUrlOf(details))) {
      // Google: neupravená identita Electronu, Client Hints ostávajú pôvodné
      headers["User-Agent"] = ELECTRON_UA;
    } else {
      headers["User-Agent"] = CHROME_UA;
      for (const name of Object.keys(headers)) {
        if (/^sec-ch-ua$/i.test(name)) headers[name] = CHROME_BRANDS;
        if (/^sec-ch-ua-full-version-list$/i.test(name)) delete headers[name];
      }
    }
    callback({ requestHeaders: headers });
  });
}

function permissionKey(origin, permission) {
  return `${hostOf(origin)}|${permission}`;
}

function installPermissions(ses, store) {
  const remembered = () => store.get("permissions") || {};

  ses.setPermissionCheckHandler((_wc, permission, origin) => {
    if (permission === "notifications" || permission === "clipboard-sanitized-write" || permission === "fullscreen") {
      return isTrusted(origin);
    }
    if (permission === "media") return remembered()[permissionKey(origin, "media")] === true;
    return false;
  });

  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const origin = details.requestingUrl || (wc && wc.getURL()) || "";
    if (!isTrusted(origin)) return callback(false);

    if (["notifications", "clipboard-sanitized-write", "fullscreen"].includes(permission)) {
      return callback(true);
    }
    if (permission === "clipboard-read" || permission === "media") {
      const key = permissionKey(origin, permission);
      const saved = remembered()[key];
      if (saved !== undefined) return callback(saved);
      const what =
        permission === "media"
          ? (details.mediaTypes || []).includes("video")
            ? "kameru a mikrofón"
            : "mikrofón"
          : "čítanie schránky";
      dialog
        .showMessageBox({
          type: "question",
          message: `${hostOf(origin)} chce použiť ${what}.`,
          detail: "Voľbu si Agenti Lite zapamätá. Zmeniť ju môžeš v menu aplikácie → Vymazať údaje prehliadača.",
          buttons: ["Povoliť", "Zakázať"],
          defaultId: 0,
          cancelId: 1,
        })
        .then(({ response }) => {
          const allow = response === 0;
          store.set("permissions", { ...remembered(), [key]: allow });
          callback(allow);
        })
        .catch(() => callback(false));
      return;
    }
    // poloha, MIDI, USB, HID, sériový port, ovládanie okien… nie sú potrebné
    callback(false);
  });

  ses.setDevicePermissionHandler(() => false);
}

function hardenContents(contents) {
  // Žiadne <webview> – zbytočné a rizikové
  contents.on("will-attach-webview", (event) => event.preventDefault());

  // Identita prehliadača sa prispôsobí stránke ešte pred jej načítaním,
  // aby JavaScript na stránkach Google videl tú istú identitu ako hlavička.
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
    if (!details.isMainFrame || details.isSameDocument) return;
    sync(details.url);
  });

  // Okná nastavení a sťahovania nesmú nikam odísť
  if (contents.getType() === "window") {
    contents.on("will-redirect", (event, url) => {
      if (!isInAppUrl(url)) event.preventDefault();
    });
  }
}

function install(store) {
  const ses = session.defaultSession;
  app.userAgentFallback = CHROME_UA;
  ses.setUserAgent(CHROME_UA);
  installHeaderRules(ses);
  installPermissions(ses, store);

  app.on("web-contents-created", (_event, contents) => hardenContents(contents));
}

async function clearBrowsingData(parent, store) {
  const { response } = await dialog.showMessageBox(parent, {
    type: "warning",
    message: "Vymazať údaje prehliadača?",
    detail:
      "Odhlási ťa zo všetkých agentov (Claude, Grok, ChatGPT, Gemini), vymaže cookies, vyrovnávaciu pamäť a uložené povolenia pre mikrofón.",
    buttons: ["Vymazať", "Zrušiť"],
    defaultId: 1,
    cancelId: 1,
  });
  if (response !== 0) return false;
  const ses = session.defaultSession;
  await ses.clearStorageData();
  await ses.clearCache();
  await ses.clearAuthCache();
  if (store) store.set("permissions", {});
  return true;
}

function openExternalSafe(url) {
  if (/^(https?|mailto|tel):/i.test(url)) shell.openExternal(url).catch(() => {});
}

module.exports = {
  GOOGLE_SIGNIN_HOSTS,
  CHROME_UA,
  ELECTRON_UA,
  isGoogle,
  install,
  isInAppUrl,
  isGoogleSignIn,
  userAgentFor,
  clearBrowsingData,
  openExternalSafe,
};
