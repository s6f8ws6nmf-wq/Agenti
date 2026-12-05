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

  const map = { claude, gemini, chatgpt, grok };
  // Pridaní agenti: farebný krúžok s prvým písmenom názvu (app.js plní window.AgentCustom).
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const letter = (info) => {
    const first = Array.from(String(info.name || "?").trim())[0] || "?";
    const ch = info.name === "g" ? "g" : first.toUpperCase();
    const color = /^#[0-9a-f]{6}$/i.test(info.color) ? info.color : "#6366f1";
    return `<circle r="92" fill="${color}"/><text x="0" y="4" text-anchor="middle" dominant-baseline="middle" font-family="-apple-system, system-ui, sans-serif" font-size="118" font-weight="650" fill="#fff">${esc(ch)}</text>`;
  };
  window.AgentCustom = window.AgentCustom || {};
  window.AgentGlyph = (id) => {
    const info = id === "groq" ? { name: "g", color: "#f55036" } : !map[id] && window.AgentCustom[id];
    return `<svg class="glyph" viewBox="-100 -100 200 200" aria-hidden="true">${info ? letter(info) : (map[id] || claude)()}</svg>`;
  };
})();
