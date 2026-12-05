// Prehľad útraty: záznam spotrebovaných tokenov a výpočet ceny.
//
// Ukladajú sa len počty tokenov; cena sa počíta až pri zobrazení, takže keď si
// používateľ doplní alebo opraví cenu modelu, prepočíta sa aj história.

const fs = require("fs");
const path = require("path");

// Cenník Claude (USD za 1 milión tokenov): vstup, výstup, čítanie z vyrovnávacej pamäte.
// Zápis do vyrovnávacej pamäte (5 min) stojí 1,25× vstup.
const CLAUDE_PRICES = [
  [/^claude-(fable|mythos)-5-2/, { in: 8, out: 40, cacheRead: 0.2 }],
  [/^claude-(fable|mythos)-5-1/, { in: 10, out: 50, cacheRead: 0.25 }],
  [/^claude-(fable|mythos)-5(?!-)/, { in: 10, out: 50, cacheRead: 1 }],
  [/^claude-opus-5-5/, { in: 4, out: 20, cacheRead: 0.2 }],
  [/^claude-opus-5(?!-)/, { in: 5, out: 25, cacheRead: 0.5 }],
  [/^claude-opus-4-[5-8]/, { in: 5, out: 25, cacheRead: 0.5 }],
  [/^claude-sonnet-5-5/, { in: 2, out: 10, cacheRead: 0.1 }],
  [/^claude-sonnet-5(?!-)/, { in: 2, out: 10, cacheRead: 0.2 }],
  [/^claude-sonnet-4/, { in: 3, out: 15, cacheRead: 0.3 }],
  // Haiku 5.5: nad 100 tis. tokenov vstupu platí vyššia sadzba (pozri priceFor)
  [/^claude-haiku-5-5/, { in: 0.1, out: 0.5, cacheRead: 0.01, longIn: 0.5, longOut: 2.5, longFrom: 100000 }],
  [/^claude-haiku-4-5/, { in: 1, out: 5, cacheRead: 0.1 }],
];

const KEEP_MS = 400 * 24 * 60 * 60 * 1000; // ~13 mesiacov

let file = "";
let log = []; // [{ t, p, m, i, cr, cw, o }]
let saveTimer = null;

function init(userData) {
  file = path.join(userData, "usage.json");
  try {
    log = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(log)) log = [];
  } catch {
    log = [];
  }
  const cutoff = Date.now() - KEEP_MS;
  log = log.filter((e) => e && e.t > cutoff);
}

function save(now = false) {
  clearTimeout(saveTimer);
  const write = () => {
    try {
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(log), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch (err) {
      console.error("Prehľad útraty sa nepodarilo uložiť:", err);
    }
  };
  if (now) write();
  else saveTimer = setTimeout(write, 500);
}

// custom: { [model]: { in, out, cacheRead? } } – ceny zadané používateľom
function priceFor(provider, model, custom = {}, promptTokens = 0) {
  if (custom[model] && Number.isFinite(custom[model].in) && Number.isFinite(custom[model].out)) {
    const c = custom[model];
    return { in: c.in, out: c.out, cacheRead: Number.isFinite(c.cacheRead) ? c.cacheRead : c.in, cacheWrite: c.in, custom: true };
  }
  if (provider === "claude") {
    const hit = CLAUDE_PRICES.find(([re]) => re.test(model));
    if (hit) {
      const p = hit[1];
      const long = p.longFrom && promptTokens > p.longFrom;
      const inPrice = long ? p.longIn : p.in;
      return { in: inPrice, out: long ? p.longOut : p.out, cacheRead: p.cacheRead, cacheWrite: inPrice * 1.25, custom: false };
    }
  }
  return null;
}

function costOf(e, custom) {
  const prompt = e.i + e.cr + e.cw;
  const p = priceFor(e.p, e.m, custom, prompt);
  if (!p) return null;
  return (e.i * p.in + e.cr * p.cacheRead + e.cw * p.cacheWrite + e.o * p.out) / 1e6;
}

// Koľko ušetrila vyrovnávacia pamäť oproti plnej cene vstupu
function savingsOf(e, custom) {
  if (!e.cr) return 0;
  const p = priceFor(e.p, e.m, custom, e.i + e.cr + e.cw);
  return p ? (e.cr * (p.in - p.cacheRead)) / 1e6 : 0;
}

function record(provider, model, usage) {
  if (!usage) return null;
  const e = {
    t: Date.now(),
    p: provider,
    m: model,
    i: usage.input || 0,
    cr: usage.cacheRead || 0,
    cw: usage.cacheWrite || 0,
    o: usage.output || 0,
  };
  if (!e.i && !e.cr && !e.cw && !e.o) return null;
  log.push(e);
  save();
  return e;
}

const monthKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const dayKey = (t) => {
  const d = new Date(t);
  return `${monthKey(t)}-${String(d.getDate()).padStart(2, "0")}`;
};

function monthTotal(custom, month = monthKey(Date.now())) {
  let cost = 0;
  for (const e of log) if (monthKey(e.t) === month) cost += costOf(e, custom) || 0;
  return cost;
}

function summary(custom, month = monthKey(Date.now())) {
  const months = Array.from(new Set([monthKey(Date.now()), ...log.map((e) => monthKey(e.t))])).sort().reverse();
  const entries = log.filter((e) => monthKey(e.t) === month);
  const byProvider = {};
  const byModel = {};
  const days = {};
  let total = 0;
  let saved = 0;
  for (const e of entries) {
    const cost = costOf(e, custom);
    const tokens = e.i + e.cr + e.cw + e.o;
    const bp = (byProvider[e.p] = byProvider[e.p] || { provider: e.p, cost: 0, tokens: 0, requests: 0, unpriced: 0 });
    bp.tokens += tokens;
    bp.requests += 1;
    if (cost === null) bp.unpriced += tokens;
    else bp.cost += cost;
    const key = `${e.p}|${e.m}`;
    const bm = (byModel[key] = byModel[key] || { provider: e.p, model: e.m, cost: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, requests: 0, priced: cost !== null });
    bm.input += e.i;
    bm.cacheRead += e.cr;
    bm.cacheWrite += e.cw;
    bm.output += e.o;
    bm.requests += 1;
    if (cost !== null) bm.cost += cost;
    const dk = dayKey(e.t);
    days[dk] = (days[dk] || 0) + (cost || 0);
    total += cost || 0;
    saved += savingsOf(e, custom);
  }
  const models = Object.values(byModel).sort((a, b) => b.cost - a.cost || b.output - a.output);
  for (const m of models) {
    const p = priceFor(m.provider, m.model, custom);
    m.price = p ? { in: p.in, out: p.out, cacheRead: p.cacheRead, custom: p.custom } : null;
  }
  return {
    month,
    months,
    total,
    saved,
    byProvider: Object.values(byProvider).sort((a, b) => b.cost - a.cost),
    models,
    days,
  };
}

function clear() {
  log = [];
  save(true);
}

function flush() {
  if (saveTimer) save(true);
}

module.exports = { init, record, costOf, priceFor, summary, monthTotal, monthKey, clear, flush };
