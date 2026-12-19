// Priame napojenie na modely cez ich API – bez webových stránok.
//
//   claude  – Anthropic Messages API (oficiálne SDK @anthropic-ai/sdk)
//   chatgpt – OpenAI Chat Completions
//   grok    – xAI (rozhranie kompatibilné s OpenAI)
//   gemini  – Google Gemini API
//
// Všetko beží v hlavnom procese; kľúče sa do okna nikdy neposielajú.

const Anthropic = require("@anthropic-ai/sdk").default;

// Na testovanie s falošným serverom (AGENTI_TEST_BASE='{"claude":"http://…"}')
let TEST_BASE = {};
try {
  TEST_BASE = JSON.parse(process.env.AGENTI_TEST_BASE || "{}");
} catch {
  TEST_BASE = {};
}

const PROVIDERS = [
  {
    id: "claude",
    name: "Claude",
    vendor: "Anthropic",
    keyUrl: "https://platform.claude.com/settings/keys",
    keyHint: "sk-ant-…",
    defaultModel: "claude-opus-5-5",
    fallbackModels: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"],
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    vendor: "OpenAI",
    keyUrl: "https://platform.openai.com/api-keys",
    keyHint: "sk-…",
    base: "https://api.openai.com/v1",
    defaultModel: "",
    fallbackModels: [],
  },
  {
    id: "grok",
    name: "Grok",
    vendor: "xAI",
    keyUrl: "https://console.x.ai/",
    keyHint: "xai-…",
    base: "https://api.x.ai/v1",
    defaultModel: "",
    fallbackModels: [],
  },
  {
    id: "gemini",
    name: "Gemini",
    vendor: "Google",
    keyUrl: "https://aistudio.google.com/apikey",
    keyHint: "AIza…",
    base: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "",
    fallbackModels: [],
  },
  {
    id: "groq",
    name: "Groq",
    vendor: "rýchle otvorené modely",
    keyUrl: "https://console.groq.com/keys",
    keyHint: "gsk_…",
    base: "https://api.groq.com/openai/v1",
    defaultModel: "openai/gpt-oss-120b",
    fallbackModels: ["openai/gpt-oss-120b", "llama-3.3-70b-versatile"],
    apiOnly: true, // Groq nemá webový chat – len cez API
    help: "Kľúč vytvoríš zadarmo na console.groq.com → API Keys → Create API Key (začína gsk_). Groq je veľmi rýchly a má štedrý bezplatný limit.",
  },
];

const BUILTIN = PROVIDERS.slice();
const BUILTIN_IDS = new Set(BUILTIN.map((p) => p.id));

// Ďalší agenti na pridanie jedným klikom (web a/alebo API kompatibilné s OpenAI).
const PRESETS = [
  { key: "perplexity", name: "Perplexity", vendor: "Perplexity AI", web: "https://www.perplexity.ai/", api: "https://api.perplexity.ai", model: "sonar-pro", keyUrl: "https://www.perplexity.ai/account/api", keyHint: "pplx-…", color: "#20808d" },
  { key: "mistral", name: "Le Chat", vendor: "Mistral AI", web: "https://chat.mistral.ai/chat", api: "https://api.mistral.ai/v1", keyUrl: "https://console.mistral.ai/api-keys", keyHint: "kľúč Mistral", color: "#fa520f" },
  { key: "deepseek", name: "DeepSeek", vendor: "DeepSeek", web: "https://chat.deepseek.com/", api: "https://api.deepseek.com/v1", keyUrl: "https://platform.deepseek.com/api_keys", keyHint: "sk-…", color: "#4d6bfe" },
  { key: "copilot", name: "Copilot", vendor: "Microsoft", web: "https://copilot.microsoft.com/", color: "#0f6cbd" },
  { key: "nolanai", name: "NolanAI", vendor: "scenáre a filmová tvorba", web: "https://nolanai.app/", color: "#7c3aed" },
  { key: "metaai", name: "Meta AI", vendor: "Meta", web: "https://www.meta.ai/", color: "#0866ff" },
  { key: "qwen", name: "Qwen", vendor: "Alibaba", web: "https://chat.qwen.ai/", api: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", keyUrl: "https://modelstudio.console.alibabacloud.com/", keyHint: "sk-…", color: "#615ced" },
  { key: "kimi", name: "Kimi", vendor: "Moonshot AI", web: "https://www.kimi.com/", api: "https://api.moonshot.ai/v1", keyUrl: "https://platform.moonshot.ai/console/api-keys", keyHint: "sk-…", color: "#1f2937" },
  { key: "huggingface", name: "Hugging Face", vendor: "tisíce otvorených modelov", web: "https://huggingface.co/chat/", api: "https://router.huggingface.co/v1", model: "openai/gpt-oss-120b", keyUrl: "https://huggingface.co/settings/tokens/new?ownUserPermissions=inference.serverless.write&tokenType=fineGrained", keyHint: "hf_…", color: "#ff9d00",
    help: "Kľúč (token) vytvoríš na huggingface.co → Settings → Access Tokens → Create new token: typ Fine-grained, zaškrtni „Make calls to Inference Providers“, ulož a skopíruj (začína hf_). Bezplatný účet má mesačne len veľmi malý kredit (pár centov) – minie sa aj na „free“ modeloch a potom API hlási, že nemáš kredit. Zadarmo cez API je lepší Groq alebo Gemini; Hugging Face môžeš používať zadarmo aj cez web (huggingface.co/chat)." },
  { key: "arena", name: "Arena", vendor: "porovnanie modelov naslepo (LMArena)", web: "https://arena.ai/", color: "#111827",
    help: "Arena (predtým LMArena) je bezplatný web na porovnávanie AI modelov: pošleš otázku, odpovedia dva anonymné modely a ty vyberieš lepšiu odpoveď. V režime Direct si vyberieš konkrétny model. Funguje len cez web – verejné API na rozhovory nemá." },
  { key: "openrouter", name: "OpenRouter", vendor: "stovky modelov cez jeden kľúč", api: "https://openrouter.ai/api/v1", keyUrl: "https://openrouter.ai/keys", keyHint: "sk-or-…", color: "#6467f2" },
  { key: "ollama", name: "Ollama", vendor: "modely na tomto Macu", api: "http://localhost:11434/v1", keyUrl: "https://ollama.com/download", keyHint: "ľubovoľný text, napr. ollama", color: "#6b7280" },
];

// Vlastní agenti: { id, name, vendor, web, api, model, keyUrl, keyHint, color }
// Rozhovor cez API ide cez Chat Completions (kompatibilné s OpenAI).
const byId = {};
function setCustom(list) {
  PROVIDERS.length = 0;
  PROVIDERS.push(...BUILTIN);
  for (const c of list || []) {
    PROVIDERS.push({
      id: c.id,
      name: c.name,
      vendor: c.vendor || "Vlastný agent",
      custom: true,
      web: c.web || "",
      base: c.api || "",
      color: c.color || "",
      keyUrl: c.keyUrl || "",
      keyHint: c.keyHint || "API kľúč",
      help: c.help || "",
      preset: c.preset || "",
      defaultModel: c.model || "",
      fallbackModels: c.model ? [c.model] : [],
    });
  }
  for (const k of Object.keys(byId)) delete byId[k];
  for (const p of PROVIDERS) byId[p.id] = p;
}
setCustom([]);
const isCustom = (id) => Boolean(byId[id] && byId[id].custom);
const baseOf = (id) => String(TEST_BASE[id] || byId[id].base).replace(/\/+$/, "");

// Modely Claude, ktoré podporujú serverovú zálohu pri odmietnutí
// (beta „server-side-fallback-2026-07-01“ s fallbacks: "default").
const CLAUDE_SERVER_FALLBACK = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);
// Modely Claude, ktoré poznajú nastavenie úsilia (output_config.effort)
const claudeSupportsEffort = (model) =>
  /^claude-(opus|sonnet|haiku|fable|mythos)-5/.test(model) || /^claude-opus-4-[5-8]/.test(model);

// ---------- chyby ----------

class ProviderError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function friendlyError(providerId, status, detail) {
  const name = byId[providerId] ? byId[providerId].name : providerId;
  const d = detail ? ` (${String(detail).slice(0, 200)})` : "";
  if (status === 401) return `${name}: neplatný API kľúč. Skontroluj ho v Nastaveniach.`;
  const p = byId[providerId] || {};
  const hf = p.preset === "huggingface" || /huggingface\.co/i.test(String(p.base || p.api || ""));
  if (hf && (status === 402 || /credit|exceeded your monthly/i.test(String(detail || ""))))
    return `${name}: bezplatný mesačný kredit Hugging Face je minutý (bezplatný účet má len pár centov mesačne, aj na „free“ modely). Obnoví sa začiatkom mesiaca, alebo si ho dobi / zaplať PRO. Zadarmo cez API odporúčam Groq alebo Gemini.`;
  if (status === 402) return `${name}: na účte nie je kredit. Dobi ho u poskytovateľa.${d}`;
  if (status === 403) return `${name}: prístup zamietnutý.${d}`;
  if (status === 404) return `${name}: model neexistuje alebo k nemu nemáš prístup.${d}`;
  if (status === 429) return `${name}: prekročený limit požiadaviek alebo kreditu. Skús to o chvíľu.${d}`;
  if (status === 529 || status === 503) return `${name}: služba je preťažená. Skús to o chvíľu.`;
  if (status >= 500) return `${name}: chyba na strane servera (${status}).`;
  if (status) return `${name}: chyba ${status}.${d}`;
  return `${name}: ${detail || "nepodarilo sa spojiť so serverom. Skontroluj pripojenie."}`;
}

async function httpError(providerId, res) {
  let detail = "";
  try {
    const body = await res.text();
    try {
      const j = JSON.parse(body);
      detail = (j.error && (j.error.message || j.error)) || j.message || body;
      if (Array.isArray(j) && j[0] && j[0].error) detail = j[0].error.message;
    } catch {
      detail = body;
    }
  } catch {
    /* nič */
  }
  return new ProviderError(friendlyError(providerId, res.status, typeof detail === "string" ? detail : JSON.stringify(detail)), res.status);
}

// ---------- história rozhovoru ----------

// messages: [{ role: "user"|"assistant", text, raw?, files? }]
//   files: [{ kind: "image"|"pdf", mime, name, data (base64) }] – len pri správach používateľa
// Po sebe idúce správy s rovnakou rolou sa zlúčia (niektoré API to vyžadujú).
function normalize(messages) {
  const out = [];
  for (const m of messages) {
    const files = m.files || [];
    if (!m.text && !m.raw && !files.length) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) {
      last.text = [last.text, m.text].filter(Boolean).join("\n\n");
      last.raw = null;
      last.files = last.files.concat(files);
    } else {
      out.push({ role: m.role, text: m.text || "", raw: m.raw || null, files: files.slice() });
    }
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

// ---------- SSE ----------

async function* sseEvents(res, signal) {
  const decoder = new TextDecoder();
  let buf = "";
  const reader = res.body.getReader();
  try {
    while (true) {
      if (signal && signal.aborted) return;
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.search(/\r?\n\r?\n/)) !== -1) {
        const chunk = buf.slice(0, idx);
        buf = buf.slice(idx).replace(/^\r?\n\r?\n/, "");
        const data = chunk
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).replace(/^ /, ""))
          .join("\n");
        if (data) yield data;
      }
    }
    if (buf.trim().startsWith("data:")) yield buf.trim().slice(5).trim();
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* nič */
    }
  }
}

// ---------- Claude (Anthropic SDK) ----------

// ---------- limity tokenov u poskytovateľa (z hlavičiek odpovedí) ----------
// Anthropic: anthropic-ratelimit-input-tokens-*, OpenAI / xAI / Groq: x-ratelimit-*-tokens.
// Gemini tieto hlavičky neposiela.

const rateLimits = {}; // agent -> { remaining, limit, resetAt, at }

function parseDuration(v) {
  // "6m0s", "1.5s", "250ms", "2h1m" -> milisekundy
  let ms = 0;
  let hit = false;
  for (const [, n, u] of String(v).matchAll(/([\d.]+)(ms|h|m|s)/g)) {
    hit = true;
    ms += parseFloat(n) * { ms: 1, s: 1000, m: 60000, h: 3600000 }[u];
  }
  return hit ? ms : null;
}

function recordRate(providerId, headers) {
  if (!headers || typeof headers.get !== "function") return;
  const num = (name) => {
    const v = headers.get(name);
    const n = v === null || v === undefined || v === "" ? NaN : Number(v);
    return Number.isFinite(n) ? n : null;
  };
  let remaining;
  let limit;
  let resetAt = null;
  if (providerId === "claude") {
    const pre = num("anthropic-ratelimit-input-tokens-remaining") !== null ? "anthropic-ratelimit-input-tokens" : "anthropic-ratelimit-tokens";
    remaining = num(`${pre}-remaining`);
    limit = num(`${pre}-limit`);
    const r = Date.parse(headers.get(`${pre}-reset`) || "");
    if (Number.isFinite(r)) resetAt = r;
  } else {
    remaining = num("x-ratelimit-remaining-tokens");
    limit = num("x-ratelimit-limit-tokens");
    const d = parseDuration(headers.get("x-ratelimit-reset-tokens") || "");
    if (d !== null) resetAt = Date.now() + d;
  }
  if (remaining === null) return;
  rateLimits[providerId] = { remaining, limit, resetAt, at: Date.now() };
}

// Posledný známy limit; po jeho obnovení (resetAt) sa počíta s plným limitom.
function rateOf(providerId) {
  const r = rateLimits[providerId];
  if (!r) return null;
  if (r.resetAt && Date.now() >= r.resetAt && r.limit) return { ...r, remaining: r.limit, resetAt: null };
  return { ...r };
}

function claudeClient(key) {
  return new Anthropic({
    apiKey: key,
    baseURL: TEST_BASE.claude || undefined,
    maxRetries: 2,
    fetch: async (url, init) => {
      const res = await fetch(url, init);
      if (/\/v1\/messages(\?|$)/.test(String(url))) recordRate("claude", res.headers);
      return res;
    },
  });
}

function claudeHistory(model, messages) {
  return normalize(messages).map((m) => {
    // Odpoveď od rovnakého modelu Claude sa vracia nezmenená (aj s blokmi uvažovania).
    if (m.raw && m.raw.provider === "claude" && m.raw.model === model) return { role: m.role, content: m.raw.content };
    if (!m.files.length) return { role: m.role, content: m.text };
    const content = m.files.map((f) =>
      f.kind === "pdf"
        ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data }, title: f.name }
        : { type: "image", source: { type: "base64", media_type: f.mime, data: f.data } },
    );
    if (m.text) content.push({ type: "text", text: m.text });
    return { role: m.role, content };
  });
}

async function streamClaude({ key, model, system, messages, effort, signal }, onText) {
  const client = claudeClient(key);
  const history = claudeHistory(model, messages);

  // cache_control na úrovni požiadavky = automatické ukladanie histórie do vyrovnávacej
  // pamäte; ďalšia správa v rozhovore potom platí za zopakovanú históriu len zlomok ceny.
  const params = { model, max_tokens: 64000, messages: history, cache_control: { type: "ephemeral" } };
  if (system) params.system = system;
  if (effort && claudeSupportsEffort(model)) params.output_config = { effort };

  let stream;
  if (CLAUDE_SERVER_FALLBACK.has(model)) {
    stream = client.beta.messages.stream(
      { ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" },
      { signal },
    );
  } else {
    stream = client.messages.stream(params, { signal });
  }
  stream.on("text", (delta) => onText(delta));

  let final;
  try {
    final = await stream.finalMessage();
  } catch (err) {
    if (err instanceof Anthropic.APIUserAbortError || (signal && signal.aborted)) throw err;
    if (err instanceof Anthropic.APIConnectionError) throw new ProviderError(friendlyError("claude", 0), 0);
    if (err instanceof Anthropic.APIError) {
      const msg = err.error && err.error.error && err.error.error.message;
      throw new ProviderError(friendlyError("claude", err.status, msg || err.message), err.status);
    }
    throw err;
  }

  const text = final.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("");
  const u = final.usage || {};
  const result = {
    text,
    model: final.model || model,
    usage: {
      input: u.input_tokens || 0,
      cacheRead: u.cache_read_input_tokens || 0,
      cacheWrite: u.cache_creation_input_tokens || 0,
      output: u.output_tokens || 0,
    },
    raw: { provider: "claude", model: final.model || model, content: final.content },
  };
  if (final.stop_reason === "refusal") {
    result.notice = "Claude túto požiadavku odmietol.";
    if (final.stop_details && final.stop_details.explanation) result.notice += ` ${final.stop_details.explanation}`;
    result.raw = null; // odmietnutú odpoveď do histórie nevraciame
  } else if (final.stop_reason === "max_tokens") {
    result.notice = "Odpoveď bola skrátená – dosiahla maximálnu dĺžku.";
  }
  return result;
}

async function listClaude(key) {
  const client = claudeClient(key);
  const ids = [];
  try {
    for await (const m of client.models.list({ limit: 100 })) ids.push(m.id);
  } catch (err) {
    if (err instanceof Anthropic.APIConnectionError) throw new ProviderError(friendlyError("claude", 0), 0);
    if (err instanceof Anthropic.APIError) throw new ProviderError(friendlyError("claude", err.status, err.message), err.status);
    throw err;
  }
  return ids.filter((id) => id.startsWith("claude"));
}

// ---------- OpenAI a xAI ----------

async function streamOpenAI(providerId, { key, model, system, messages, signal }, onText) {
  const msgs = [];
  if (system) msgs.push({ role: "system", content: system });
  for (const m of normalize(messages)) {
    if (!m.files.length) {
      msgs.push({ role: m.role, content: m.text });
      continue;
    }
    const content = [];
    if (m.text) content.push({ type: "text", text: m.text });
    for (const f of m.files) {
      if (f.kind === "image") content.push({ type: "image_url", image_url: { url: `data:${f.mime};base64,${f.data}` } });
      else if (providerId === "chatgpt") content.push({ type: "file", file: { filename: f.name, file_data: `data:application/pdf;base64,${f.data}` } });
      else content.push({ type: "text", text: `[Príloha „${f.name}“ je PDF – tento model PDF súbory nečíta.]` });
    }
    msgs.push({ role: m.role, content });
  }

  const post = (withUsage) =>
    fetch(`${baseOf(providerId)}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: msgs, stream: true, ...(withUsage ? { stream_options: { include_usage: true } } : {}) }),
      signal,
    });
  let res;
  try {
    res = await post(true);
    // ak by server nepoznal stream_options, skúsime to bez počítania tokenov
    if (res.status === 400) {
      const body = await res.clone().text();
      if (/stream_options|include_usage/i.test(body)) res = await post(false);
    }
  } catch (err) {
    if (signal && signal.aborted) throw err;
    throw new ProviderError(friendlyError(providerId, 0), 0);
  }
  recordRate(providerId, res.headers);
  if (!res.ok) throw await httpError(providerId, res);

  let text = "";
  let finish = null;
  let servedModel = model;
  let usage = null;
  for await (const data of sseEvents(res, signal)) {
    if (data === "[DONE]") break;
    let j;
    try {
      j = JSON.parse(data);
    } catch {
      continue;
    }
    if (j.error) throw new ProviderError(friendlyError(providerId, 0, j.error.message || JSON.stringify(j.error)));
    if (j.model) servedModel = j.model;
    if (j.usage) usage = j.usage;
    const choice = j.choices && j.choices[0];
    if (!choice) continue;
    const delta = choice.delta && choice.delta.content;
    if (delta) {
      text += delta;
      onText(delta);
    }
    if (choice.finish_reason) finish = choice.finish_reason;
  }
  const result = { text, model: servedModel };
  if (usage) {
    const cached = (usage.prompt_tokens_details && usage.prompt_tokens_details.cached_tokens) || 0;
    result.usage = {
      input: Math.max(0, (usage.prompt_tokens || 0) - cached),
      cacheRead: cached,
      cacheWrite: 0,
      output: usage.completion_tokens || 0,
    };
  }
  if (finish === "length") result.notice = "Odpoveď bola skrátená – dosiahla maximálnu dĺžku.";
  if (finish === "content_filter") result.notice = "Odpoveď zastavil filter obsahu.";
  return result;
}

const OPENAI_EXCLUDE = /(audio|realtime|tts|transcribe|image|embedding|search|instruct|moderation|dall-e|whisper|babbage|davinci|codex|computer-use|deep-research)/i;

async function listOpenAI(providerId, key) {
  let res;
  try {
    res = await fetch(`${baseOf(providerId)}/models`, { headers: { authorization: `Bearer ${key}` } });
  } catch {
    throw new ProviderError(friendlyError(providerId, 0), 0);
  }
  if (isCustom(providerId) && [404, 405].includes(res.status)) return []; // služba bez zoznamu modelov
  if (!res.ok) throw await httpError(providerId, res);
  const j = await res.json();
  const ids = (j.data || j.models || []).map((m) => m.id || m.name).filter(Boolean);
  if (isCustom(providerId)) return ids;
  if (providerId === "groq") return ids.filter((id) => !/(whisper|guard|tts|playai|orpheus|prompt-guard|safeguard|distil|compound)/i.test(id));
  if (providerId === "grok") return ids.filter((id) => /^grok/i.test(id) && !/(image|imagine|video)/i.test(id));
  return ids.filter((id) => /^(gpt-|o\d|chatgpt)/i.test(id) && !OPENAI_EXCLUDE.test(id));
}

// ---------- Gemini ----------

function geminiContents(messages) {
  return normalize(messages).map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [...m.files.map((f) => ({ inlineData: { mimeType: f.mime, data: f.data } })), ...(m.text ? [{ text: m.text }] : [])],
  }));
}

async function streamGemini({ key, model, system, messages, signal }, onText) {
  const body = { contents: geminiContents(messages) };
  if (system) body.systemInstruction = { parts: [{ text: system }] };

  let res;
  try {
    res = await fetch(`${baseOf("gemini")}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (signal && signal.aborted) throw err;
    throw new ProviderError(friendlyError("gemini", 0), 0);
  }
  if (!res.ok) throw await httpError("gemini", res);

  let text = "";
  let finish = null;
  let blocked = null;
  let usage = null;
  for await (const data of sseEvents(res, signal)) {
    let j;
    try {
      j = JSON.parse(data);
    } catch {
      continue;
    }
    if (j.error) throw new ProviderError(friendlyError("gemini", j.error.code, j.error.message));
    if (j.usageMetadata) usage = j.usageMetadata;
    if (j.promptFeedback && j.promptFeedback.blockReason) blocked = j.promptFeedback.blockReason;
    const cand = j.candidates && j.candidates[0];
    if (!cand) continue;
    const parts = (cand.content && cand.content.parts) || [];
    for (const p of parts) {
      if (p.text && !p.thought) {
        text += p.text;
        onText(p.text);
      }
    }
    if (cand.finishReason) finish = cand.finishReason;
  }
  const result = { text, model };
  if (usage) {
    const cached = usage.cachedContentTokenCount || 0;
    result.usage = {
      input: Math.max(0, (usage.promptTokenCount || 0) - cached),
      cacheRead: cached,
      cacheWrite: 0,
      output: (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0),
    };
  }
  if (blocked) result.notice = `Gemini požiadavku zablokoval (${blocked}).`;
  else if (finish === "MAX_TOKENS") result.notice = "Odpoveď bola skrátená – dosiahla maximálnu dĺžku.";
  else if (finish && !["STOP", "FINISH_REASON_UNSPECIFIED"].includes(finish) && !text) result.notice = `Gemini odpoveď zastavil (${finish}).`;
  return result;
}

const GEMINI_EXCLUDE = /(embedding|image|tts|audio|live|robotics|computer-use|aqa|learnlm|veo|imagen)/i;

async function listGemini(key) {
  let res;
  try {
    res = await fetch(`${baseOf("gemini")}/models?pageSize=1000`, { headers: { "x-goog-api-key": key } });
  } catch {
    throw new ProviderError(friendlyError("gemini", 0), 0);
  }
  if (!res.ok) throw await httpError("gemini", res);
  const j = await res.json();
  return (j.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
    .map((m) => String(m.name || "").replace(/^models\//, ""))
    .filter((id) => /^gemini/i.test(id) && !GEMINI_EXCLUDE.test(id));
}

// ---------- počítanie tokenov ----------
// Claude a Gemini majú bezplatné API na presné spočítanie; ostatní (OpenAI, xAI, Groq,
// vlastní agenti) také API nemajú, preto sa počet odhadne (≈ 1 token na 3,5 znaku,
// obrázok ≈ 1 600, PDF ≈ 1 500 na každých ~100 kB).

function estimateTokens({ system, messages }) {
  let chars = (system || "").length;
  let extra = 0;
  for (const m of normalize(messages)) {
    chars += (m.text || "").length;
    extra += 4; // réžia na správu
    for (const f of m.files) extra += f.kind === "pdf" ? Math.max(1500, Math.round(((f.data || "").length * 0.75) / 100000) * 1500) : 1600;
  }
  return Math.ceil(chars / 3.5) + extra;
}

async function countClaude({ key, model, system, messages }) {
  const client = claudeClient(key);
  const params = { model, messages: claudeHistory(model, messages) };
  if (system) params.system = system;
  const r = await client.messages.countTokens(params);
  return r.input_tokens;
}

async function countGemini({ key, model, system, messages }) {
  const req = { model: `models/${model}`, contents: geminiContents(messages) };
  if (system) req.systemInstruction = { parts: [{ text: system }] };
  const res = await fetch(`${baseOf("gemini")}/models/${encodeURIComponent(model)}:countTokens`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ generateContentRequest: req }),
  });
  if (!res.ok) throw await httpError("gemini", res);
  const j = await res.json();
  return j.totalTokens;
}

// Vráti { tokens, exact }. Pri chybe presného počítania sa použije odhad.
async function countTokens(providerId, options) {
  const fn = providerId === "claude" ? countClaude : providerId === "gemini" ? countGemini : null;
  if (fn && options.key && options.model) {
    try {
      const n = await fn(options);
      if (Number.isFinite(n)) return { tokens: n, exact: true };
    } catch {
      /* odhad nižšie */
    }
  }
  return { tokens: estimateTokens(options), exact: false };
}

// Známe veľkosti kontextu, ak ich API neprezradí.
const CONTEXT_FALLBACK = [
  [/^claude-(opus|sonnet)-(4-[6-9]|5)/i, 1000000],
  [/^claude/i, 200000],
  [/^gpt-5/i, 400000],
  [/^gpt-4\.1/i, 1047576],
  [/^(gpt-4o|gpt-4-turbo|chatgpt-4o)/i, 128000],
  [/^o\d/i, 200000],
  [/^grok-4.*fast/i, 2000000],
  [/^grok-4/i, 256000],
  [/^grok/i, 131072],
  [/^gemini/i, 1048576],
  [/(llama|qwen|kimi|gpt-oss|deepseek|mistral)/i, 131072],
];

function fallbackLimit(model) {
  const hit = CONTEXT_FALLBACK.find(([re]) => re.test(model || ""));
  return hit ? hit[1] : null;
}

// Veľkosť kontextového okna modelu (koľko tokenov vstupu znesie), alebo null.
async function contextLimit(providerId, key, model) {
  if (!model) return null;
  try {
    if (providerId === "claude") {
      const m = await claudeClient(key).models.retrieve(model);
      if (m && m.max_input_tokens) return m.max_input_tokens;
    } else if (providerId === "gemini") {
      const res = await fetch(`${baseOf("gemini")}/models/${encodeURIComponent(model)}`, { headers: { "x-goog-api-key": key } });
      if (res.ok) {
        const j = await res.json();
        if (j.inputTokenLimit) return j.inputTokenLimit;
      }
    } else {
      const res = await fetch(`${baseOf(providerId)}/models/${encodeURIComponent(model)}`, { headers: { authorization: `Bearer ${key}` } });
      if (res.ok) {
        const j = await res.json();
        const n = j.context_window || j.context_length || j.max_context_length || (j.data && j.data.context_window);
        if (Number.isFinite(n) && n > 0) return n;
      }
    }
  } catch {
    /* záložná tabuľka */
  }
  return fallbackLimit(model);
}

// ---------- výber predvoleného modelu ----------

function versionOf(id) {
  const m = id.match(/(\d+(?:[.-]\d+)?)/);
  return m ? parseFloat(m[1].replace("-", ".")) : 0;
}

// Najlepší rozumný model zo zoznamu: najnovšia verzia, plnohodnotný (nie mini/lite),
// stabilný (nie preview) a bez dátumu v názve.
function pickDefault(providerId, ids) {
  if (!ids || !ids.length) return "";
  const p = byId[providerId];
  if (p.defaultModel && ids.includes(p.defaultModel)) return p.defaultModel;
  const score = (id) => {
    let s = versionOf(id) * 100;
    if (/(mini|nano|lite|flash-8b|small)/i.test(id)) s -= 40;
    if (/flash/i.test(id)) s -= 15;
    if (/(preview|exp|experimental|beta)/i.test(id)) s -= 20;
    if (/\d{4}-?\d{2}-?\d{2}|\d{4}$/.test(id)) s -= 5;
    if (/(pro|opus)/i.test(id)) s += 10;
    if (/latest/i.test(id)) s += 2;
    s -= id.length * 0.01;
    return s;
  };
  return ids.slice().sort((a, b) => score(b) - score(a))[0];
}

// ---------- verejné rozhranie ----------

async function stream(providerId, options, onText) {
  if (providerId === "claude") return streamClaude(options, onText);
  if (providerId === "chatgpt" || providerId === "grok" || providerId === "groq" || isCustom(providerId)) return streamOpenAI(providerId, options, onText);
  if (providerId === "gemini") return streamGemini(options, onText);
  throw new Error(`Neznámy poskytovateľ ${providerId}`);
}

async function listModels(providerId, key) {
  let ids;
  if (providerId === "claude") ids = await listClaude(key);
  else if (providerId === "gemini") ids = await listGemini(key);
  else ids = await listOpenAI(providerId, key);
  return Array.from(new Set(ids)).sort();
}

module.exports = { PROVIDERS, PRESETS, BUILTIN_IDS, setCustom, isCustom, byId, stream, listModels, countTokens, contextLimit, rateOf, estimateTokens, pickDefault, normalize, ProviderError, friendlyError };
