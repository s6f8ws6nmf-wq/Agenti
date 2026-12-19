// Symboly agentov – rovnaké ako na ikone aplikácie (vlastné zjednodušené kresby).
// Použitie: el.innerHTML = AgentGlyph("claude")
(function () {
  const claude = () => {
    const lens = [88, 70, 82, 66, 90, 72, 84, 68, 86, 70, 80, 74];
    const lines = lens
      .map((len, i) => {
        const a = (i / lens.length) * Math.PI * 2 + 0.12;
        const f = (n) => n.toFixed(1);
        return `<line x1="${f(Math.cos(a) * 14)}" y1="${f(Math.sin(a) * 14)}" x2="${f(Math.cos(a) * len)}" y2="${f(Math.sin(a) * len)}"/>`;
      })
      .join("");
    return `<g stroke="#d9693f" stroke-width="19" stroke-linecap="round">${lines}</g><circle r="22" fill="#d9693f"/>`;
  };
  // každý výskyt má vlastný prechod – odkaz na prechod v skrytom prvku by sa nevykreslil
  let gemSeq = 0;
  const gemini = () => {
    const gid = `ag-gem-${++gemSeq}`;
    return `<defs><linearGradient id="${gid}" x1="-80" y1="80" x2="80" y2="-80" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#4f8bf9"/><stop offset=".55" stop-color="#7b6ff0"/><stop offset="1" stop-color="#d46fd8"/></linearGradient></defs>` +
    `<path fill="url(#${gid})" d="M0,-96 C6,-38 38,-6 96,0 C38,6 6,38 0,96 C-6,38 -38,6 -96,0 C-38,-6 -6,-38 0,-96 Z"/>`;
  };
  const chatgpt = () => {
    let out = "";
    for (let i = 0; i < 6; i++) {
      out += `<rect x="-22" y="-88" width="44" height="88" rx="22" transform="rotate(${i * 60}) translate(24 4)"/>`;
    }
    return `<g fill="none" stroke="currentColor" stroke-width="15">${out}</g>`;
  };
  const grok = () =>
    `<g fill="none" stroke="currentColor" stroke-linecap="round"><path stroke-width="19" d="M 46,-58 A 72 72 0 0 0 -58,46"/><path stroke-width="19" d="M 58,-34 A 72 72 0 0 1 20,62"/><path stroke-width="21" d="M -70,72 L 74,-76"/></g>`;

  // ---------- ďalší agenti (vlastné zjednodušené symboly, nie oficiálne logá) ----------
  let gseq = 0;
  const uid = (p) => `ag-${p}-${++gseq}`;

  // Groq – oranžový štvorec, rýchla „g“ slučka
  const groq = () =>
    `<rect x="-92" y="-92" width="184" height="184" rx="44" fill="#f55036"/>` +
    `<g fill="none" stroke="#fff" stroke-width="20" stroke-linecap="round"><circle cx="-4" cy="-10" r="38"/><path d="M34,-48 V34 A40 40 0 0 1 -40,52"/></g>`;

  // Perplexity – tyrkysová „kniha/hviezda“ zo šikmých línií
  const perplexity = () =>
    `<g fill="none" stroke="#20808d" stroke-width="13" stroke-linejoin="round" stroke-linecap="round">` +
    `<path d="M0,-92 V92"/><path d="M-62,-70 L0,-14 L62,-70 V-20 H-62 Z"/><path d="M-62,-20 V48 L0,0 L62,48 V-20"/><path d="M-62,48 L0,92 L62,48"/></g>`;

  // Le Chat (Mistral) – pixelové „M“ v teplých pruhoch
  const mistral = () => {
    const rows = ["#ffd800", "#ffaf00", "#ff8205", "#fa500f", "#e10500"];
    const pattern = ["X...X", "XX.XX", "X.X.X", "X...X", "X...X"];
    let out = "";
    pattern.forEach((row, r) =>
      [...row].forEach((c, k) => {
        if (c === "X") out += `<rect x="${-90 + k * 36}" y="${-90 + r * 36}" width="36" height="36" fill="${rows[r]}"/>`;
      }),
    );
    return out;
  };

  // DeepSeek – modrá veľryba
  const deepseek = () =>
    `<path fill="#4d6bfe" d="M-88,8 C-88,-40 -40,-62 6,-58 C52,-54 78,-24 80,6 C96,-6 98,-30 92,-44 C104,-30 104,-4 92,12 C84,52 44,74 0,72 C-56,70 -88,46 -88,8 Z"/>` +
    `<circle cx="-34" cy="-12" r="9" fill="#fff"/><path d="M-60,34 C-30,48 10,48 36,30" stroke="#fff" stroke-width="9" fill="none" stroke-linecap="round" opacity=".85"/>`;

  // Copilot – dve prekrývajúce sa farebné krídla
  const copilot = () => {
    const a = uid("cop");
    const b = uid("cop");
    return (
      `<defs><linearGradient id="${a}" x1="-90" y1="-90" x2="40" y2="90" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#2870ea"/><stop offset="1" stop-color="#1b4aef"/></linearGradient>` +
      `<linearGradient id="${b}" x1="90" y1="90" x2="-40" y2="-90" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#f3a72b"/><stop offset=".5" stop-color="#e5328e"/><stop offset="1" stop-color="#8a4bf5"/></linearGradient></defs>` +
      `<path fill="url(#${a})" d="M-30,-84 H34 C46,-84 52,-76 48,-64 L4,64 C0,76 -10,84 -22,84 H-78 C-90,84 -96,74 -92,62 L-52,-64 C-48,-76 -42,-84 -30,-84 Z"/>` +
      `<path fill="url(#${b})" d="M30,84 H-34 C-46,84 -52,76 -48,64 L-4,-64 C0,-76 10,-84 22,-84 H78 C90,-84 96,-74 92,-62 L52,64 C48,76 42,84 30,84 Z" opacity=".92"/>`
    );
  };

  // NolanAI – filmová klapka
  const nolanai = () =>
    `<rect x="-84" y="-20" width="168" height="104" rx="16" fill="#7c3aed"/>` +
    `<g transform="rotate(-14 -84 -28)"><rect x="-84" y="-62" width="168" height="34" rx="8" fill="#a78bfa"/>` +
    `<g fill="#fff"><path d="M-60,-62 h22 l-20,34 h-22 z"/><path d="M-10,-62 h22 l-20,34 h-22 z"/><path d="M40,-62 h22 l-20,34 h-22 z"/></g></g>` +
    `<path d="M-50,18 H50 M-50,46 H20" stroke="#fff" stroke-width="12" stroke-linecap="round" opacity=".9"/>`;

  // Meta AI – farebný prstenec
  const metaai = () => {
    const g = uid("meta");
    return (
      `<defs><linearGradient id="${g}" x1="-90" y1="90" x2="90" y2="-90" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#0064e0"/><stop offset=".5" stop-color="#7f3dff"/><stop offset="1" stop-color="#f13cb5"/></linearGradient></defs>` +
      `<circle r="66" fill="none" stroke="url(#${g})" stroke-width="30"/>`
    );
  };

  // Qwen – fialový šesťcípy uzol
  const qwen = () => {
    let out = "";
    for (let i = 0; i < 3; i++) out += `<rect x="-24" y="-92" width="48" height="128" rx="24" transform="rotate(${i * 120}) translate(0 6)"/>`;
    return `<g fill="none" stroke="#615ced" stroke-width="16" stroke-linejoin="round">${out}</g><circle r="16" fill="#615ced"/>`;
  };

  // Kimi – tmavý štvorec s „K“ a modrou bodkou
  const kimi = () =>
    `<rect x="-89" y="-89" width="178" height="178" rx="42" fill="#16181d" stroke="#4b5060" stroke-width="6"/>` +
    `<g stroke="#fff" stroke-width="20" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M-44,-52 V56"/><path d="M28,-52 L-40,6 L34,56"/></g><circle cx="52" cy="-50" r="16" fill="#1783ff"/>`;

  // Hugging Face – žltý usmievavý smajlík s rúčkami
  const huggingface = () =>
    `<circle r="74" fill="#ffd21e"/>` +
    `<g fill="#3a3b45"><ellipse cx="-28" cy="-18" rx="10" ry="13"/><ellipse cx="28" cy="-18" rx="10" ry="13"/></g>` +
    `<path d="M-34,14 Q0,50 34,14" fill="#3a3b45"/><path d="M-20,26 Q0,42 20,26 Q0,34 -20,26" fill="#f87171"/>` +
    `<g fill="#ff9d0b"><ellipse cx="-70" cy="48" rx="24" ry="18" transform="rotate(-30 -70 48)"/><ellipse cx="70" cy="48" rx="24" ry="18" transform="rotate(30 70 48)"/></g>`;

  // OpenRouter – rozvetvené šípky
  const openrouter = () =>
    `<g fill="none" stroke="#6467f2" stroke-width="18" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M-86,0 H-30 C0,0 10,-56 46,-56 H70"/><path d="M-30,0 C0,0 10,56 46,56 H70"/><path d="M-30,0 H70"/>` +
    `<path d="M56,-74 L78,-56 L56,-38"/><path d="M56,-18 L78,0 L56,18"/><path d="M56,38 L78,56 L56,74"/></g>`;

  // Ollama – obrys hlavy lamy
  const ollama = () =>
    `<g fill="none" stroke="currentColor" stroke-width="13" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M-46,-46 C-52,-70 -50,-92 -38,-92 C-26,-92 -22,-70 -24,-52"/><path d="M46,-46 C52,-70 50,-92 38,-92 C26,-92 22,-70 24,-52"/>` +
    `<path d="M-24,-52 C-8,-58 8,-58 24,-52 C52,-42 62,-12 58,16 C56,34 66,48 66,70 V90 M-58,16 C-62,-12 -52,-42 -24,-52 M-58,16 C-56,34 -66,48 -66,70 V90"/>` +
    `<ellipse cx="0" cy="34" rx="28" ry="20"/></g><g fill="currentColor"><circle cx="-28" cy="-6" r="8"/><circle cx="28" cy="-6" r="8"/></g>`;

  // Arena – dve bubliny oproti sebe (porovnanie dvoch modelov)
  const arena = () =>
    `<g fill="none" stroke="currentColor" stroke-width="13" stroke-linejoin="round" stroke-linecap="round">` +
    `<path d="M-84,-58 H-6 a14,14 0 0 1 14,14 V2 a14,14 0 0 1 -14,14 H-46 L-70,38 V16 H-84 a14,14 0 0 1 -14,-14 V-44 a14,14 0 0 1 14,-14 Z"/>` +
    `<path d="M24,-10 H84 a14,14 0 0 1 14,14 V48 a14,14 0 0 1 -14,14 H70 V84 L46,62 H24"/></g>` +
    `<g fill="currentColor"><circle cx="-66" cy="-21" r="8"/><circle cx="-36" cy="-21" r="8"/><circle cx="54" cy="26" r="8"/></g>`;

  const map = { claude, gemini, chatgpt, grok, groq };
  const presets = { perplexity, mistral, deepseek, copilot, nolanai, metaai, qwen, kimi, huggingface, arena, openrouter, ollama };
  // Pridaní agenti: farebný krúžok s prvým písmenom názvu (app.js plní window.AgentCustom).
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const letter = (info) => {
    const first = Array.from(String(info.name || "?").trim())[0] || "?";
    const ch = first.toUpperCase();
    const color = /^#[0-9a-f]{6}$/i.test(info.color) ? info.color : "#6366f1";
    return `<circle r="92" fill="${color}"/><text x="0" y="4" text-anchor="middle" dominant-baseline="middle" font-family="-apple-system, system-ui, sans-serif" font-size="118" font-weight="650" fill="#fff">${esc(ch)}</text>`;
  };
  window.AgentCustom = window.AgentCustom || {};
  window.AgentGlyph = (id) => {
    const info = !map[id] && window.AgentCustom[id];
    const draw = map[id] || (info && info.preset && presets[info.preset]);
    return `<svg class="glyph" viewBox="-100 -100 200 200" aria-hidden="true">${draw ? draw() : info ? letter(info) : claude()}</svg>`;
  };
})();
