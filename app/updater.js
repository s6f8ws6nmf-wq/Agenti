// Automatické aktualizácie Agenti.
//
// Aplikácia nie je podpísaná certifikátom Apple, takže vstavaný Squirrel.Mac
// nefunguje. Preto sa aktualizuje sama: stiahne z GitHubu malý manifest
// (update/agenti2/latest.json – vlastný kanál Agenti, predtým Agenti 2.0), potom len zmenené súbory (app.asar, ikonu), overí ich
// SHA-256, nahradí ich v .app balíku, prepočíta ElectronAsarIntegrity
// v Info.plist a reštartuje sa. Ak nová verzia potrebuje novší Electron,
// ponúkne stiahnutie celej aplikácie.

const { app, dialog, net, shell } = require("electron");
const ofs = require("original-fs"); // bez asar „magie“ – potrebujeme zapisovať priamo do app.asar
const path = require("path");
const crypto = require("crypto");

const REPO = "s6f8ws6nmf-wq/Agenti";
const MANIFEST_URL = `https://raw.githubusercontent.com/${REPO}/main/update/agenti2/latest.json`;
// raw.githubusercontent.com drží súbor v cache až 5 minút – API GitHubu vráti vždy aktuálny
const MANIFEST_API = `https://api.github.com/repos/${REPO}/contents/update/agenti2/latest.json?ref=main`;
const RELEASES_PAGE = `https://github.com/${REPO}#stiahnutie`;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 20 * 1000;
// Súbory, ktoré smie aktualizácia meniť (relatívne k Contents/Resources).
const ALLOWED_FILES = new Set(["app.asar", "electron.icns"]);

let busy = false;
let timer = null;
let getWindow = () => null;
let store = { get: () => undefined, set: () => {} };

function compareVersions(a, b) {
  const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

// Rovnaký hash, aký Electron kontroluje pri štarte (hlavička asar archívu).
function asarHeaderHash(buf) {
  const len = buf.readUInt32LE(12);
  if (buf.readUInt32LE(0) !== 4 || len <= 0 || 16 + len > buf.length) {
    throw new Error("Súbor app.asar je poškodený.");
  }
  return sha256(buf.subarray(16, 16 + len).toString());
}

function bundlePath() {
  // .../Agenti.app/Contents/MacOS/Agenti -> .../Agenti.app
  return path.resolve(path.dirname(process.execPath), "..", "..");
}

function archKey() {
  return process.arch === "arm64" ? "arm64" : "x64";
}

async function fetchBuffer(url, maxBytes, headers) {
  const res = await net.fetch(url, { cache: "no-store", headers: headers || {} });
  if (!res.ok) throw new Error(`Server vrátil ${res.status} pre ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (maxBytes && buf.length > maxBytes) throw new Error("Súbor je väčší, ako sa čakalo.");
  return buf;
}

async function fetchManifest() {
  let buf;
  try {
    buf = await fetchBuffer(MANIFEST_API, 1024 * 1024, { Accept: "application/vnd.github.raw", "User-Agent": "Agenti-updater" });
  } catch {
    buf = await fetchBuffer(`${MANIFEST_URL}?t=${Date.now()}`, 1024 * 1024);
  }
  const m = JSON.parse(buf.toString("utf8"));
  if (!m || typeof m.version !== "string") throw new Error("Neplatný manifest aktualizácie.");
  return m;
}

function canPatchInPlace(manifest) {
  if (process.platform !== "darwin" || !app.isPackaged) return false;
  if (!Array.isArray(manifest.files) || !manifest.files.length) return false;
  if (manifest.minElectron && compareVersions(process.versions.electron, manifest.minElectron) < 0) {
    return false;
  }
  return manifest.files.every((f) => f && ALLOWED_FILES.has(f.name) && /^https:\/\//.test(f.url) && /^[0-9a-f]{64}$/.test(f.sha256));
}

function locationProblem() {
  const bundle = bundlePath();
  if (!bundle.endsWith(".app")) return "Aplikácia nebeží z .app balíka.";
  if (bundle.includes("/AppTranslocation/")) {
    return "macOS spustil Agenti z dočasného umiestnenia. Presuň aplikáciu do priečinka Aplikácie a otvor ju znova.";
  }
  if (bundle.startsWith("/Volumes/")) {
    return "Agenti beží priamo z disku alebo obrazu DMG. Presuň aplikáciu do priečinka Aplikácie.";
  }
  try {
    ofs.accessSync(path.join(bundle, "Contents", "Resources"), ofs.constants.W_OK);
    ofs.accessSync(path.join(bundle, "Contents", "Info.plist"), ofs.constants.W_OK);
  } catch {
    return "Do priečinka s aplikáciou sa nedá zapisovať. Presuň Agenti do priečinka Aplikácie.";
  }
  return null;
}

function patchPlist(text, version, asarHash) {
  let out = text.replace(
    /(<key>Resources\/app\.asar<\/key>[\s\S]*?<key>hash<\/key>\s*<string>)[0-9a-f]+/,
    `$1${asarHash}`,
  );
  out = out.replace(/(<key>CFBundleShortVersionString<\/key>\s*<string>)[^<]*/, `$1${version}`);
  out = out.replace(/(<key>CFBundleVersion<\/key>\s*<string>)[^<]*/, `$1${version}`);
  if (!out.includes(asarHash)) throw new Error("V Info.plist chýba ElectronAsarIntegrity.");
  return out;
}

async function installPatch(manifest, bundle = bundlePath()) {
  const win = getWindow();
  if (win) win.setProgressBar(2, { mode: "indeterminate" });
  const resources = path.join(bundle, "Contents", "Resources");
  const plistPath = path.join(bundle, "Contents", "Info.plist");

  // 1) stiahnuť a overiť všetko ešte pred zmenou čohokoľvek
  const files = [];
  for (const f of manifest.files) {
    const buf = await fetchBuffer(f.url, 200 * 1024 * 1024);
    if (sha256(buf) !== f.sha256) throw new Error(`Kontrolný súčet súboru ${f.name} nesedí.`);
    files.push({ name: f.name, buf });
  }
  const asar = files.find((f) => f.name === "app.asar");
  const plistOld = ofs.readFileSync(plistPath, "utf8");
  const plistNew = asar ? patchPlist(plistOld, manifest.version, asarHeaderHash(asar.buf)) : plistOld;

  // 2) zapísať vedľa (.new), potom atomicky premenovať; staré verzie zálohovať
  const done = [];
  try {
    for (const f of files) {
      const target = path.join(resources, f.name);
      ofs.writeFileSync(`${target}.new`, f.buf);
      if (ofs.existsSync(target)) ofs.copyFileSync(target, `${target}.bak`);
      ofs.renameSync(`${target}.new`, target);
      done.push(target);
    }
    ofs.writeFileSync(`${plistPath}.new`, plistNew);
    ofs.renameSync(`${plistPath}.new`, plistPath);
  } catch (err) {
    for (const target of done) {
      try {
        ofs.renameSync(`${target}.bak`, target);
      } catch {}
    }
    throw err;
  }
  for (const target of done) {
    try {
      ofs.unlinkSync(`${target}.bak`);
    } catch {}
  }
  // Finder/Dock si tak všimne prípadnú novú ikonu
  const now = new Date();
  try {
    ofs.utimesSync(bundle, now, now);
  } catch {}
  if (win) win.setProgressBar(-1);
}

function notesText(manifest) {
  const notes = Array.isArray(manifest.notes) ? manifest.notes : manifest.notes ? [manifest.notes] : [];
  return notes.length ? notes.map((n) => `• ${n}`).join("\n") : "";
}

async function offer(manifest, manual) {
  const current = app.getVersion();
  const parent = getWindow() || undefined;
  const detail = [`Máš verziu ${current}.`, notesText(manifest)].filter(Boolean).join("\n\n");

  if (!canPatchInPlace(manifest)) {
    const { response } = await dialog.showMessageBox(parent, {
      type: "info",
      message: `Je dostupná nová verzia Agenti ${manifest.version}`,
      detail: `${detail}\n\nTáto verzia sa musí stiahnuť celá.`,
      buttons: ["Stiahnuť", "Neskôr", "Preskočiť túto verziu"],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) shell.openExternal((manifest.full && manifest.full[archKey()]) || RELEASES_PAGE);
    if (response === 2) store.set("skipVersion", manifest.version);
    return;
  }

  const problem = locationProblem();
  if (problem) {
    if (manual) {
      await dialog.showMessageBox(parent, {
        type: "warning",
        message: `Je dostupná nová verzia Agenti ${manifest.version}`,
        detail: `${problem}\n\nPotom sa bude aktualizovať automaticky.`,
        buttons: ["OK"],
      });
    }
    return;
  }

  const { response } = await dialog.showMessageBox(parent, {
    type: "info",
    message: `Je dostupná nová verzia Agenti ${manifest.version}`,
    detail: `${detail}\n\nAktualizácia trvá pár sekúnd, potom sa Agenti reštartuje.`,
    buttons: ["Aktualizovať a reštartovať", "Neskôr", "Preskočiť túto verziu"],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 2) store.set("skipVersion", manifest.version);
  if (response !== 0) return;

  try {
    await installPatch(manifest);
  } catch (err) {
    const win = getWindow();
    if (win) win.setProgressBar(-1);
    await dialog.showMessageBox(parent, {
      type: "error",
      message: "Aktualizácia sa nepodarila",
      detail: `${err.message}\n\nAplikácia zostala v pôvodnej verzii. Novú verziu môžeš stiahnuť aj ručne.`,
      buttons: ["Stiahnuť ručne", "Zavrieť"],
      cancelId: 1,
    }).then(({ response: r }) => {
      if (r === 0) shell.openExternal(RELEASES_PAGE);
    });
    return;
  }
  app.relaunch();
  app.exit(0);
}

async function check(manual = false) {
  if (busy) return;
  busy = true;
  try {
    const manifest = await fetchManifest();
    const newer = compareVersions(manifest.version, app.getVersion()) > 0;
    if (!newer) {
      if (manual) {
        await dialog.showMessageBox(getWindow() || undefined, {
          type: "info",
          message: "Agenti je aktuálny",
          detail: `Máš najnovšiu verziu ${app.getVersion()}.`,
          buttons: ["OK"],
        });
      }
      return;
    }
    if (!manual && store.get("skipVersion") === manifest.version) return;
    await offer(manifest, manual);
  } catch (err) {
    if (manual) {
      await dialog.showMessageBox(getWindow() || undefined, {
        type: "warning",
        message: "Nepodarilo sa overiť aktualizácie",
        detail: err.message,
        buttons: ["OK"],
      });
    }
  } finally {
    busy = false;
  }
}

function start(options) {
  getWindow = options.getWindow || getWindow;
  store = options.store || store;
  if (!app.isPackaged) return;
  setTimeout(() => check(false), FIRST_CHECK_MS);
  clearInterval(timer);
  timer = setInterval(() => check(false), CHECK_EVERY_MS);
}

module.exports = { start, check, compareVersions, asarHeaderHash, patchPlist, installPatch };
