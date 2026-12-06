#!/usr/bin/env node
// Vydanie novej verzie jednej z dvoch aplikácií.
//
//   Agenti Lite (predtým Agenti 1.x – webové stránky agentov):
//     node scripts/release.js classic --patch-only --notes "Čo je nové"
//
//   Agenti (predtým Agenti 2.0 – vlastné rozhranie, web aj API):
//     node scripts/release.js agenti2 --base "/cesta/k/Agenti" --notes "Čo je nové"
//     node scripts/release.js agenti2 --patch-only --notes "Oprava"
//
// --patch-only: len automatická aktualizácia (app.asar + ikona), bez nových ZIPov –
//   šetrí úložisko Git LFS (limit ~1 GB). Odkazy na celú appku ostanú na posledných ZIPoch.
// --base: priečinok s oboma .app pôvodnej aplikácie (Electron 37.10.3). Skript ich
//   skopíruje, premenuje, vloží app.asar a ikonu, upraví Info.plist (názov, verzia, hash
//   ElectronAsarIntegrity – bez neho by sa appka nespustila), odstráni nepotrebné jazyky
//   Chromia a zabalí do download/<prefix>-<verzia>-<arch>.zip.
// Aktualizácie: update/<kanál>/<verzia>/ a update/<kanál>/latest.json.
// Potom stačí commit + push.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const REPO = "s6f8ws6nmf-wq/Agenti";
const RAW = `https://raw.githubusercontent.com/${REPO}/main`;
const ROOT = path.resolve(__dirname, "..");

const TARGETS = {
  // pôvodný kanál update/latest.json – čítajú ho všetky nainštalované Agenti 1.x
  // Názvy: „Agenti Lite“ (predtým Agenti 1.x) a „Agenti“ (predtým Agenti 2.0). Identifikátory
  // (bundleId), kanály aktualizácií a interné názvy (productName → priečinok s údajmi a Kľúčenka)
  // ostávajú pôvodné, aby nainštalované appky ďalej fungovali a nestratili údaje ani kľúče.
  classic: { appDir: "classic/app", channel: "", bundleName: "Agenti Lite", bundleId: "app.agenti.window", zipPrefix: "Agenti-Lite", extras: "extras/classic", icon: "assets/icon/lite/AppIcon.icns" },
  agenti2: { appDir: "app", channel: "agenti2", bundleName: "Agenti", bundleId: "app.agenti.v2", zipPrefix: "Agenti", extras: "extras/agenti2", icon: "assets/icon/AppIcon.icns" },
};
// Jazyky Chromia, ktoré ostanú (ostatné len zaberajú miesto)
const KEEP_LOCALES = new Set(["en.lproj", "en_GB.lproj", "sk.lproj", "cs.lproj", "Base.lproj"]);

const args = process.argv.slice(2);
const target = TARGETS[args[0]];
if (!target) {
  console.error("Použitie: node scripts/release.js classic|agenti2 [--base /cesta/k/Agenti | --patch-only] --notes \"…\"");
  process.exit(1);
}
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const patchOnly = args.includes("--patch-only");
const base = opt("--base") ? path.resolve(opt("--base")) : null;
const notes = [];
for (let i = 0; i < args.length; i += 1) if (args[i] === "--notes") notes.push(args[i + 1]);
if (!patchOnly && !base) {
  console.error("Zadaj --base s pôvodnými .app alebo --patch-only");
  process.exit(1);
}

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const appRoot = path.join(ROOT, target.appDir);
const version = require(path.join(appRoot, "package.json")).version;
const updateRoot = path.join(ROOT, "update", target.channel);
const updateUrl = `${RAW}/update/${target.channel ? `${target.channel}/` : ""}${version}`;

// 1) app.asar – app/ bez node_modules + len produkčné knižnice (a ich závislosti),
//    osekané o zdrojové mapy, typy a ESM varianty (appka používa CommonJS).
const dist = path.join(ROOT, "dist", args[0]);
const stage = path.join(dist, "stage");
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
for (const f of fs.readdirSync(appRoot)) {
  if (f === "node_modules" || f.startsWith(".")) continue;
  fs.cpSync(path.join(appRoot, f), path.join(stage, f), { recursive: true });
}
const appModules = path.join(appRoot, "node_modules");
const needed = new Set();
const queue = Object.keys(require(path.join(appRoot, "package.json")).dependencies || {});
while (queue.length) {
  const name = queue.shift();
  if (needed.has(name)) continue;
  const pkgFile = path.join(appModules, name, "package.json");
  if (!fs.existsSync(pkgFile)) throw new Error(`Chýba knižnica ${name} – spusti: cd ${target.appDir} && npm install`);
  needed.add(name);
  queue.push(...Object.keys(JSON.parse(fs.readFileSync(pkgFile, "utf8")).dependencies || {}));
}
const keepFile = (f) => !/\.(map|d\.ts|d\.mts|d\.cts|mjs|mts|ts|md)$/i.test(f) || /^(LICENSE|README)/i.test(f);
for (const name of needed) {
  fs.cpSync(path.join(appModules, name), path.join(stage, "node_modules", name), {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(path.join(appModules, name), src);
      if (/(^|\/)(src|test|tests|docs|bin|node_modules)(\/|$)/.test(rel)) return false;
      return fs.statSync(src).isDirectory() || keepFile(path.basename(src));
    },
  });
}
const asarPath = path.join(dist, "app.asar");
execFileSync("npx", ["--yes", "@electron/asar@3.4.1", "pack", stage, asarPath], { stdio: "inherit" });
const asar = fs.readFileSync(asarPath);
const headerHash = sha256(asar.subarray(16, 16 + asar.readUInt32LE(12)).toString());
const icon = fs.readFileSync(path.join(ROOT, target.icon)); // Agenti: oranžová, Agenti Lite: pôvodná biela

// 2) .app balíky a ZIPy
const downloads = path.join(ROOT, "download");
let full = {};
if (patchOnly) {
  try {
    full = JSON.parse(fs.readFileSync(path.join(updateRoot, "latest.json"), "utf8")).full || {};
  } catch {}
} else {
  fs.mkdirSync(downloads, { recursive: true });
  const work = path.join(dist, target.bundleName);
  fs.mkdirSync(work, { recursive: true });
  const extrasDir = path.join(ROOT, target.extras);
  const extras = fs.existsSync(extrasDir) ? fs.readdirSync(extrasDir) : [];
  for (const f of extras) fs.copyFileSync(path.join(extrasDir, f), path.join(work, f));

  for (const srcName of fs.readdirSync(base).filter((n) => n.endsWith(".app"))) {
    const archLabel = /Intel/i.test(srcName) ? "Intel" : "Apple Silicon";
    const arch = archLabel === "Intel" ? "x64" : "arm64";
    const appName = `${target.bundleName} (${archLabel}).app`;
    const dest = path.join(work, appName);
    execFileSync("cp", ["-R", path.join(base, srcName), dest]);
    const contents = path.join(dest, "Contents");
    fs.writeFileSync(path.join(contents, "Resources", "app.asar"), asar);
    fs.writeFileSync(path.join(contents, "Resources", "electron.icns"), icon);

    const plistPath = path.join(contents, "Info.plist");
    let plist = fs.readFileSync(plistPath, "utf8")
      .replace(/(<key>Resources\/app\.asar<\/key>[\s\S]*?<key>hash<\/key>\s*<string>)[0-9a-f]+/, `$1${headerHash}`)
      .replace(/(<key>CFBundleShortVersionString<\/key>\s*<string>)[^<]*/, `$1${version}`)
      .replace(/(<key>CFBundleVersion<\/key>\s*<string>)[^<]*/, `$1${version}`)
      .replace(/(<key>CFBundleName<\/key>\s*<string>)[^<]*/, `$1${target.bundleName}`)
      .replace(/(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]*/, `$1${target.bundleName} (${archLabel})`)
      .replace(/(<key>CFBundleIdentifier<\/key>\s*<string>)[^<]*/, `$1${target.bundleId}`);
    if (!plist.includes(headerHash)) throw new Error(`${appName}: v Info.plist chýba ElectronAsarIntegrity`);
    fs.writeFileSync(plistPath, plist);

    // Pomocné procesy: Electron ich pri štarte hľadá podľa CFBundleName hlavnej appky
    // („<CFBundleName> Helper.app/Contents/MacOS/<CFBundleName> Helper“). Keď sa
    // nenájdu, appka hneď spadne (LOG(FATAL) „Unable to find helper app“) – preto
    // sa premenujú spolu s appkou. Identifikátor: <bundleId>.helper.
    const frameworks = path.join(contents, "Frameworks");
    for (const helper of fs.readdirSync(frameworks).filter((n) => /Helper.*\.app$/.test(n))) {
      const suffix = helper.replace(/^.*? Helper/, " Helper").replace(/\.app$/, ""); // " Helper (GPU)"
      const oldName = helper.replace(/\.app$/, "");
      const newName = `${target.bundleName}${suffix}`;
      const hp = path.join(frameworks, helper, "Contents", "Info.plist");
      const text = fs
        .readFileSync(hp, "utf8")
        .replace(/(<key>CFBundleIdentifier<\/key>\s*<string>)[^<]*\.helper/, `$1${target.bundleId}.helper`)
        .replace(/(<key>CFBundleExecutable<\/key>\s*<string>)[^<]*/, `$1${newName}`)
        .replace(/(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]*/, `$1${newName}`)
        .replace(/(<key>CFBundleName<\/key>\s*<string>)[^<]*/, `$1${suffix === " Helper" ? target.bundleName : newName}`);
      fs.writeFileSync(hp, text);
      if (oldName !== newName) {
        fs.renameSync(path.join(frameworks, helper, "Contents", "MacOS", oldName), path.join(frameworks, helper, "Contents", "MacOS", newName));
        fs.renameSync(path.join(frameworks, helper), path.join(frameworks, `${newName}.app`));
      }
    }
    for (const suffix of ["", " (GPU)", " (Renderer)", " (Plugin)"]) {
      const exe = path.join(frameworks, `${target.bundleName} Helper${suffix}.app`, "Contents", "MacOS", `${target.bundleName} Helper${suffix}`);
      if (!fs.existsSync(exe)) throw new Error(`${appName}: chýba pomocný proces ${exe} – appka by pri štarte spadla`);
    }
    const mainName = (plist.match(/<key>CFBundleName<\/key>\s*<string>([^<]*)/) || [])[1];
    if (mainName !== target.bundleName) throw new Error(`${appName}: CFBundleName ${mainName} nesedí s pomocnými procesmi`);
    // nepotrebné jazyky Chromia
    const res = path.join(frameworks, "Electron Framework.framework", "Resources");
    for (const loc of fs.readdirSync(res).filter((n) => n.endsWith(".lproj") && !KEEP_LOCALES.has(n))) {
      fs.rmSync(path.join(res, loc), { recursive: true, force: true });
    }

    const zipName = `${target.zipPrefix}-${version}-${archLabel.replace(" ", "")}.zip`;
    const zipPath = path.join(downloads, zipName);
    fs.rmSync(zipPath, { force: true });
    const parts = [appName, ...extras].map((f) => path.join(target.bundleName, f));
    execFileSync("zip", ["-qry", "-9", zipPath, ...parts], { cwd: dist, stdio: "inherit" });
    full[arch] = `https://github.com/${REPO}/raw/main/download/${encodeURIComponent(zipName)}`;
    console.log(`ZIP download/${zipName}  (${(fs.statSync(zipPath).size / 1e6).toFixed(1)} MB)`);
    fs.rmSync(dest, { recursive: true, force: true });
  }
}

// 3) manifest aktualizácie
const updateDir = path.join(updateRoot, version);
fs.mkdirSync(updateDir, { recursive: true });
fs.writeFileSync(path.join(updateDir, "app.asar"), asar);
fs.writeFileSync(path.join(updateDir, "electron.icns"), icon);
const manifest = {
  version,
  date: new Date().toISOString().slice(0, 10),
  notes,
  // Electron 37 (Chromium 138) je posledný s podporou macOS 11 Big Sur – nezvyšovať.
  minElectron: "37.0.0",
  files: [
    { name: "app.asar", url: `${updateUrl}/app.asar`, sha256: sha256(asar), size: asar.length },
    { name: "electron.icns", url: `${updateUrl}/electron.icns`, sha256: sha256(icon), size: icon.length },
  ],
  full,
};
fs.writeFileSync(path.join(updateRoot, "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`${path.relative(ROOT, path.join(updateRoot, "latest.json"))} -> ${version}`);
