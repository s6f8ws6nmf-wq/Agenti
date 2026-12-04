// Zabezpečenie prehliadača a prihlásenie do Google.
//
// Google blokuje prihlásenie vo „vstavaných prehliadačoch“ (hláška „Tento
// prehliadač alebo aplikácia nemusí byť bezpečná“). Rozpozná ich podľa toho, že
// identifikácia prehliadača nesedí so skutočným prehliadačom. Na stránkach
// prihlásenia Google sa preto Agenti predstaví ako Firefox (bez Chromium
// Client Hints), čo Google akceptuje. Všade inde sa predstavuje ako Chrome
// s rovnakou verziou, akú má vstavaný Chromium.

const { app, dialog, session, shell } = require("electron");

const CHROME_MAJOR = String(process.versions.chrome || "138").split(".")[0];
const CHROME_UA =
  `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_MAJOR}.0.0.0 Safari/537.36`;
const FIREFOX_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0";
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

function userAgentFor(url) {
  return isGoogleSignIn(url) ? FIREFOX_UA : CHROME_UA;
}

// Povolené adresy vnútri aplikácie: len zabezpečené https (+ technické blob/data/about).
function isInAppUrl(url) {
  if (url === "about:blank" || url === "") return true;
  if (/^(blob|data):/i.test(url)) return true;
  return /^https:\/\//i.test(url);
}

function installHeaderRules(ses) {
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = details.requestHeaders;
    if (isGoogleSignIn(details.url)) {
      headers["User-Agent"] = FIREFOX_UA;
      for (const name of Object.keys(headers)) {
        if (/^sec-ch-ua/i.test(name)) delete headers[name];
      }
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
          detail: "Voľbu si Agenti zapamätá. Zmeniť ju môžeš v menu Agenti → Vymazať údaje prehliadača.",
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
  // aby aj JavaScript na stránke prihlásenia Google videl Firefox.
  contents.on("did-start-navigation", (details) => {
    if (!details.isMainFrame || details.isSameDocument) return;
    const ua = userAgentFor(details.url);
    if (contents.getUserAgent() !== ua) contents.setUserAgent(ua);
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
  FIREFOX_UA,
  install,
  isInAppUrl,
  isGoogleSignIn,
  userAgentFor,
  clearBrowsingData,
  openExternalSafe,
};
