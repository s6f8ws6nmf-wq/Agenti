// Prílohy k správam – súbory pretiahnuté do okna, vložené (⌘V) alebo vybrané spinkou.
//
//   obrázky (PNG, JPEG, GIF, WebP)  – všetky modely; veľké sa zmenšia
//   PDF                             – Claude, ChatGPT, Gemini (Grok PDF nečíta)
//   textové súbory (kód, txt, md, csv, json …) – vložia sa do správy ako text
//
// Súbor pripravený na odoslanie čaká v pamäti; po odoslaní sa uloží do
// <userData>/attachments/<id> a v rozhovore ostanú len jeho údaje (názov, typ, náhľad).

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { nativeImage } = require("electron");

const MB = 1024 * 1024;
const MAX_INPUT = 50 * MB; // čo vôbec prijmeme na spracovanie
const MAX_PDF = 20 * MB;
const MAX_TEXT = 1 * MB;
const MAX_IMAGE = 4.5 * MB; // Claude prijme najviac 5 MB na obrázok
const MAX_EDGE = 2000; // dlhšia strana obrázka v pixeloch
const MAX_PENDING = 20;

const TEXT_EXT = new Set(
  ("txt md markdown csv tsv json jsonl xml yaml yml toml ini cfg conf log html htm css scss less js mjs cjs jsx ts tsx " +
    "py rb php java kt kts swift m mm h hpp c cc cpp cs go rs scala sh bash zsh fish ps1 bat sql r lua pl dart vue svelte " +
    "tex bib srt vtt rtf env gitignore dockerfile makefile gradle properties plist ics vcf")
    .split(" "),
);

let dir = null;
const pending = new Map(); // id -> { meta, data: Buffer }

function init(userData) {
  dir = path.join(userData, "attachments");
}

const validId = (id) => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);
const fileOf = (id) => path.join(dir, id);
const extOf = (name) => {
  const base = path.basename(String(name || "")).toLowerCase();
  const i = base.lastIndexOf(".");
  return i > 0 ? base.slice(i + 1) : base;
};

function sniffImage(b) {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 6 && b.toString("ascii", 0, 4) === "GIF8") return "image/gif";
  if (b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

function isHeic(b) {
  return b.length > 12 && b.toString("ascii", 4, 8) === "ftyp" && /^(heic|heix|hevc|mif1|msf1|avif)/.test(b.toString("ascii", 8, 12));
}

function decodeText(b) {
  if (b.subarray(0, 8192).includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b).replace(/^﻿/, "");
  } catch {
    return null;
  }
}

const sizeLabel = (n) => (n >= MB ? `${(n / MB).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1024))} kB`);

function thumbOf(img) {
  const { width, height } = img.getSize();
  if (!width || !height) return null;
  const h = Math.min(160, height);
  const small = img.resize({ height: h, width: Math.max(1, Math.round((width * h) / height)), quality: "good" });
  return `data:image/jpeg;base64,${small.toJPEG(72).toString("base64")}`;
}

// Obrázok: zmenší sa na najviac 2000 px a 4,5 MB (GIF ostáva, ak sa zmestí – môže byť animovaný).
function prepareImage(name, data, mime) {
  const img = nativeImage.createFromBuffer(data);
  if (img.isEmpty()) throw new Error(`Obrázok „${name}“ sa nepodarilo otvoriť.`);
  const { width, height } = img.getSize();
  let out = data;
  let outMime = mime;
  const tooBig = Math.max(width, height) > MAX_EDGE || data.length > MAX_IMAGE;
  if (tooBig && !(mime === "image/gif" && data.length <= MAX_IMAGE)) {
    const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
    const resized = scale < 1 ? img.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: "best" }) : img;
    out = mime === "image/png" ? resized.toPNG() : null;
    outMime = "image/png";
    if (!out || out.length > MAX_IMAGE) {
      for (const q of [88, 78, 65]) {
        out = resized.toJPEG(q);
        outMime = "image/jpeg";
        if (out.length <= MAX_IMAGE) break;
      }
    }
    if (out.length > MAX_IMAGE) throw new Error(`Obrázok „${name}“ je príliš veľký.`);
  }
  return { kind: "image", mime: outMime, data: out, thumb: thumbOf(img) };
}

// Pripraví súbor na odoslanie. Vráti údaje pre okno (bez obsahu súboru).
function add(name, bytes) {
  name = path.basename(String(name || "súbor")).slice(0, 200) || "súbor";
  const data = Buffer.from(bytes || []);
  if (!data.length) throw new Error(`Súbor „${name}“ je prázdny.`);
  if (data.length > MAX_INPUT) throw new Error(`Súbor „${name}“ je príliš veľký (${sizeLabel(data.length)}).`);
  if (pending.size >= MAX_PENDING) throw new Error(`Naraz môžeš priložiť najviac ${MAX_PENDING} súborov.`);

  let prepared;
  const imageMime = sniffImage(data);
  const ext = extOf(name);
  if (imageMime) {
    prepared = prepareImage(name, data, imageMime);
  } else if (data.subarray(0, 5).toString("ascii") === "%PDF-") {
    if (data.length > MAX_PDF) throw new Error(`PDF „${name}“ je príliš veľké (${sizeLabel(data.length)}, najviac 20 MB).`);
    prepared = { kind: "pdf", mime: "application/pdf", data };
  } else if (isHeic(data) || ext === "heic" || ext === "heif") {
    throw new Error(`Obrázok HEIC „${name}“ modely neprijímajú. Ulož ho ako JPEG (Ukážka → Exportovať).`);
  } else {
    if (/\.(docx?|xlsx?|pptx?|odt|ods|odp|rtfd|pages|numbers|key)$/i.test(name)) {
      throw new Error(`Súbor „${name}“ sa nedá poslať priamo – ulož ho ako PDF (Súbor → Exportovať ako PDF).`);
    }
    const text = decodeText(data);
    if (text === null) {
      throw new Error(`Súbor „${name}“ sa nedá poslať – podporované sú obrázky, PDF a textové súbory.`);
    }
    if (data.length > MAX_TEXT) throw new Error(`Textový súbor „${name}“ je príliš dlhý (${sizeLabel(data.length)}, najviac 1 MB).`);
    prepared = { kind: "text", mime: "text/plain", data: Buffer.from(text, "utf8") };
  }

  const meta = { id: crypto.randomUUID(), name, kind: prepared.kind, mime: prepared.mime, size: prepared.data.length };
  if (prepared.thumb) meta.thumb = prepared.thumb;
  pending.set(meta.id, { meta, data: prepared.data });
  return meta;
}

// Údaje ešte neodoslaných príloh (na počítanie tokenov pred odoslaním).
function peek(ids) {
  return (Array.isArray(ids) ? ids : []).map((id) => pending.get(id)).filter(Boolean).map((p) => p.meta);
}

function discard(id) {
  pending.delete(id);
}

// Pri odoslaní: čakajúce súbory sa uložia na disk. Vráti ich údaje pre rozhovor.
function commit(ids) {
  const out = [];
  for (const id of Array.isArray(ids) ? ids : []) {
    const p = pending.get(id);
    if (!p) continue;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(fileOf(id), p.data, { mode: 0o600 });
    pending.delete(id);
    out.push(p.meta);
  }
  return out;
}

// Obsah prílohy pre odoslanie modelu: obrázok/PDF ako base64, text ako reťazec.
function load(meta) {
  if (!meta || !validId(meta.id)) return null;
  let data;
  const p = pending.get(meta.id);
  if (p) data = p.data;
  else {
    try {
      data = fs.readFileSync(fileOf(meta.id));
    } catch {
      return null;
    }
  }
  if (meta.kind === "text") return { ...meta, text: data.toString("utf8") };
  return { ...meta, data: data.toString("base64") };
}

function removeFor(conv) {
  for (const m of (conv && conv.messages) || []) {
    for (const a of m.attachments || []) {
      if (validId(a.id)) fs.rmSync(fileOf(a.id), { force: true });
    }
  }
}

function clearAll() {
  pending.clear();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}

module.exports = { init, add, peek, discard, commit, load, removeFor, clearAll, sizeLabel };
