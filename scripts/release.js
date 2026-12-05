#!/usr/bin/env node
// Vydanie novej verzie Agenti.
//
//   node scripts/release.js "/cesta/k/Agenti" --notes "Čo je nové" --notes "Ďalšia novinka"
//   node scripts/release.js --patch-only --notes "Oprava"
//
// --patch-only: vydá len automatickú aktualizáciu (pár desiatok kB), bez nových
// ZIPov/DMG – šetrí úložisko Git LFS. Odkaz na celú appku zostane na poslednom DMG.
//
// "/cesta/k/Agenti" je priečinok s oboma .app (napr. rozbalený ZIP poslednej verzie).
// Skript:
//   1. zabalí app/ do app.asar,
//   2. vloží app.asar a ikonu (assets/icon/AppIcon.icns) do oboch .app a upraví Info.plist
//      (verzia + hash ElectronAsarIntegrity – bez neho by sa appka nespustila),
//   3. vytvorí download/Agenti-<verzia>-AppleSilicon.zip a -Intel.zip
//      (po pushnutí z nich GitHub Actions spraví download/Agenti-<verzia>.dmg),
//   4. zapíše update/<verzia>/ a update/latest.json – podľa neho sa nainštalované
//      aplikácie samy aktualizujú.
// Potom stačí commit + push.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const REPO = "s6f8ws6nmf-wq/Agenti";
const RAW = `https://raw.githubusercontent.com/${REPO}/main`;
const ROOT = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
const patchOnly = args.includes("--patch-only");
const dir = args[0] && !args[0].startsWith("--") ? path.resolve(args[0]) : null;
const notes = [];
for (let i = 0; i < args.length; i += 1) if (args[i] === "--notes") notes.push(args[i + 1]);
if (!dir && !patchOnly) {
  console.error('Použitie: node scripts/release.js "/cesta/k/Agenti" --notes "Čo je nové"');
  process.exit(1);
}

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const version = require(path.join(ROOT, "app", "package.json")).version;

// 1) app.asar
const dist = path.join(ROOT, "dist");
fs.mkdirSync(dist, { recursive: true });
const asarPath = path.join(dist, "app.asar");
// Do balíka ide app/ bez node_modules + len produkčné knižnice (a ich závislosti),
// osekané o zdrojové mapy, typy a ESM varianty – appka používa CommonJS.
const stage = path.join(dist, "stage");
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
for (const f of fs.readdirSync(path.join(ROOT, "app"))) {
  if (f === "node_modules" || f.startsWith(".")) continue;
  fs.cpSync(path.join(ROOT, "app", f), path.join(stage, f), { recursive: true });
}
const appModules = path.join(ROOT, "app", "node_modules");
const needed = new Set();
const queue = Object.keys(require(path.join(ROOT, "app", "package.json")).dependencies || {});
while (queue.length) {
  const name = queue.shift();
  if (needed.has(name)) continue;
  const pkgFile = path.join(appModules, name, "package.json");
  if (!fs.existsSync(pkgFile)) throw new Error(`Chýba knižnica ${name} – spusti: cd app && npm install`);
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
execFileSync("npx", ["--yes", "@electron/asar@3.4.1", "pack", stage, asarPath], { stdio: "inherit" });
const asar = fs.readFileSync(asarPath);
const headerLen = asar.readUInt32LE(12);
const headerHash = sha256(asar.subarray(16, 16 + headerLen).toString());
const icon = fs.readFileSync(path.join(ROOT, "assets", "icon", "AppIcon.icns"));

// 2) .app balíky
const apps = patchOnly ? [] : fs.readdirSync(dir).filter((n) => n.endsWith(".app"));
if (!patchOnly && !apps.length) throw new Error(`V ${dir} nie je žiadna .app`);
for (const name of apps) {
  const contents = path.join(dir, name, "Contents");
  fs.writeFileSync(path.join(contents, "Resources", "app.asar"), asar);
  fs.writeFileSync(path.join(contents, "Resources", "electron.icns"), icon);
  const plistPath = path.join(contents, "Info.plist");
  let plist = fs.readFileSync(plistPath, "utf8");
  plist = plist
    .replace(/(<key>Resources\/app\.asar<\/key>[\s\S]*?<key>hash<\/key>\s*<string>)[0-9a-f]+/, `$1${headerHash}`)
    .replace(/(<key>CFBundleShortVersionString<\/key>\s*<string>)[^<]*/, `$1${version}`)
    .replace(/(<key>CFBundleVersion<\/key>\s*<string>)[^<]*/, `$1${version}`);
  if (!plist.includes(headerHash)) throw new Error(`${name}: v Info.plist chýba ElectronAsarIntegrity`);
  fs.writeFileSync(plistPath, plist);
  console.log(`OK  ${name}  ${version}`);
}

// 3) ZIPy na stiahnutie (každá architektúra zvlášť, aby boli menšie)
const downloads = path.join(ROOT, "download");
fs.mkdirSync(downloads, { recursive: true });
let full = {};
if (patchOnly) {
  try {
    full = JSON.parse(fs.readFileSync(path.join(ROOT, "update", "latest.json"), "utf8")).full || {};
  } catch {}
}
const parent = dir ? path.dirname(dir) : "";
const base = dir ? path.basename(dir) : "";
for (const name of apps) {
  const arch = /Intel/i.test(name) ? "x64" : "arm64";
  const label = arch === "x64" ? "Intel" : "AppleSilicon";
  const zipName = `Agenti-${version}-${label}.zip`;
  const zipPath = path.join(downloads, zipName);
  fs.rmSync(zipPath, { force: true });
  const extras = ["Otvor Agenti.command", "CITAJ-MA.txt"].filter((f) => fs.existsSync(path.join(dir, f)));
  execFileSync("zip", ["-qry", "-9", zipPath, path.join(base, name), ...extras.map((f) => path.join(base, f))], {
    cwd: parent,
    stdio: "inherit",
  });
  full[arch] = `https://github.com/${REPO}/raw/main/download/${zipName}`;
  console.log(`ZIP download/${zipName}`);
}

// 4) manifest aktualizácie
const updateDir = path.join(ROOT, "update", version);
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
    { name: "app.asar", url: `${RAW}/update/${version}/app.asar`, sha256: sha256(asar), size: asar.length },
    { name: "electron.icns", url: `${RAW}/update/${version}/electron.icns`, sha256: sha256(icon), size: icon.length },
  ],
  full,
};
fs.writeFileSync(path.join(ROOT, "update", "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`update/latest.json -> ${version}`);
