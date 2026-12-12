// Agenti (predtým Agenti 2.0) – logika okna.
(() => {
  const api = window.agenti;
  const $ = (id) => document.getElementById(id);
  const IS_MAC = new URLSearchParams(location.search).get("mac") === "1";
  if (IS_MAC) document.documentElement.classList.add("mac");
  const MOD = IS_MAC ? "⌘" : "Ctrl+";

  let S = null; // stav z hlavného procesu
  let convs = [];
  let favs = []; // obľúbené: pripnuté prompty a rozhovory
  let favOpen = true;
  const promptStars = new Map(); // hviezdičky pri vlastných správach → text promptu
  let current = null; // otvorený rozhovor
  let filter = "";
  let attached = []; // prílohy pripravené k ďalšej správe [{ id, name, kind, size, thumb, loading }]

  const thread = $("thread");
  const input = $("input");

  // ---------- pomocné ----------

  const providerOf = (id) => (S ? S.providers.find((p) => p.id === id) : null);
  const nameOf = (id) => (providerOf(id) || { name: id }).name;
  const enabledProviders = () => (S ? S.providers.filter((p) => p.enabled) : []);
  const visibleProviders = () => (S ? S.providers.filter((p) => p.visible) : []);
  // agent pre rozhovor cez API (agent v režime web sa preskočí)
  const activeProvider = () => {
    const ok = (id) => {
      const p = providerOf(id);
      return p && p.enabled;
    };
    if (current && ok(current.provider)) return current.provider;
    if (S && ok(S.provider)) return S.provider;
    const first = enabledProviders()[0];
    return first ? first.id : (current && current.provider) || (S && S.provider) || "claude";
  };
  let webId = null; // agent, ktorého webová stránka je práve zobrazená

  function el(tag, attrs = {}, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "html") e.innerHTML = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return e;
  }

  const ICONS = {
    file: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M11.5 2.5H6A1.5 1.5 0 0 0 4.5 4v12A1.5 1.5 0 0 0 6 17.5h8a1.5 1.5 0 0 0 1.5-1.5V6.5z"/><path d="M11.5 2.5v4h4"/><path d="M7.5 10.5h5M7.5 13.5h3.5" stroke-linecap="round"/></svg>',
    close: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m6 6 8 8M14 6l-8 8"/></svg>',
    copy: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><rect x="7" y="7" width="9.5" height="9.5" rx="2"/><path d="M13 7V5.5A2 2 0 0 0 11 3.5H5.5a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H7"/></svg>',
    retry: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15.5 10a5.5 5.5 0 1 1-1.7-4"/><path d="M14.3 2.8v3.6h-3.6"/></svg>',
    check: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 10.5 3.5 3.5 7.5-8"/></svg>',
    trash: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/></svg>',
    star: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="m10 2.8 2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 8.1l5-.7z"/></svg>',
    starOn: '<svg viewBox="0 0 20 20" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="m10 2.8 2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 8.1l5-.7z"/></svg>',
    prompt: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5h12M4 10h12M4 14.5h7"/></svg>',
    arrow: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10h11M11 5.5 15.5 10 11 14.5"/></svg>',
  };
  const icon = (name) => el("span", { class: "ic", html: ICONS[name] });
  const glyph = (id) => el("span", { class: "g", html: AgentGlyph(id) });

  let toastTimer = null;
  function toast(text, ms = 2600) {
    const t = $("toast");
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), ms);
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Skopírované");
    } catch {
      toast("Kopírovanie sa nepodarilo");
    }
  }

  // ---------- formátovanie ----------

  const nf = (n, d) => n.toLocaleString("sk-SK", { minimumFractionDigits: d, maximumFractionDigits: d });
  function money(n, precise) {
    if (!n) return "0 $";
    if (n < 0.001) return "< 0,001 $";
    if (precise && n < 1) return `${nf(n, n < 0.1 ? 3 : 2)} $`;
    if (n < 0.01) return "< 0,01 $";
    return `${nf(n, 2)} $`;
  }
  function tokens(n) {
    if (n >= 1e6) return `${nf(n / 1e6, 1)} mil.`;
    if (n >= 1e3) return `${nf(n / 1e3, 1)} tis.`;
    return String(n);
  }

  // ---------- markdown ----------

  marked.use({ gfm: true, breaks: false });
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A") {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    }
  });

  function renderMarkdown(target, text, streaming) {
    let html;
    try {
      html = DOMPurify.sanitize(marked.parse(text || ""), { FORBID_TAGS: ["style", "form", "input", "button", "iframe"], FORBID_ATTR: ["style"] });
    } catch {
      html = "";
      target.textContent = text;
      return;
    }
    target.innerHTML = html;
    target.classList.toggle("caret", Boolean(streaming));
    if (!streaming) {
      for (const pre of target.querySelectorAll("pre")) {
        const b = el("button", { class: "mini copy-code", type: "button", title: "Kopírovať kód" }, icon("copy"));
        b.addEventListener("click", () => copy(pre.querySelector("code") ? pre.querySelector("code").innerText : pre.innerText));
        pre.append(b);
      }
    }
  }

  // ---------- stav ----------

  function applyState(s) {
    S = s;
    window.AgentCustom = {};
    for (const p of s.providers) if (p.custom) window.AgentCustom[p.id] = { name: p.name, color: p.color, preset: p.preset };
    if (webId) {
      const p = providerOf(webId);
      if (!p || !p.visible || p.mode !== "web") showChat();
    }
    document.documentElement.style.setProperty("--fs", `${s.fontSize}px`);
    document.body.classList.toggle("no-sidebar", !s.sidebar);
    renderTokens();
    scheduleTokens(0);
    if (typeof renderHist === "function") renderHist();
    renderSwitcher();
    renderComposerHint();
    if (sidePage === "settings") renderSettings();
    if (sidePage === "usage") renderSpend();
    if (!$("setup").hidden && setupDraft) {
      for (const p of s.providers) if (!setupDraft[p.id]) setupDraft[p.id] = { on: p.on, mode: p.mode };
      renderSetup();
    }
    if (!current) renderThread();
  }

  // ---------- bočný panel ----------

  function renderConvs() {
    const nav = $("convs");
    nav.replaceChildren();
    const q = filter.trim().toLowerCase();
    const list = q ? convs.filter((c) => c.title.toLowerCase().includes(q)) : convs;
    // Bez nadpisov podľa dátumu (Dnes, Včera…); prázdny zoznam sa skryje celý.
    nav.classList.toggle("empty", !list.length && !q);
    if (!list.length) {
      if (q) nav.append(el("div", { class: "empty-list" }, "Nič sa nenašlo"));
      return;
    }
    for (const c of list) {
      const row = el(
        "div",
        { class: "conv", role: "button", tabindex: "0", "aria-current": current && current.id === c.id ? "true" : "false", title: c.title },
        glyph(c.provider || "claude"),
        el("span", { class: "t" }, c.title),
        favButton(isFav("conv", c.id), () => toggleFav({ kind: "conv", conv: c.id, agent: c.provider || "claude", title: c.title }), "rozhovor"),
        el("button", { class: "del", type: "button", title: "Vymazať", "aria-label": "Vymazať rozhovor", html: ICONS.trash }),
      );
      row.addEventListener("click", (e) => {
        if (e.target.closest(".fav-btn")) return;
        if (e.target.closest(".del")) {
          e.stopPropagation();
          deleteConv(c.id);
          return;
        }
        if (e.target.tagName !== "INPUT") openConv(c.id);
      });
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && e.target === row) openConv(c.id);
      });
      row.addEventListener("dblclick", () => startRename(row, c));
      nav.append(row);
    }
  }

  function startRename(row, c) {
    const t = row.querySelector(".t");
    const inp = el("input", { value: c.title, "aria-label": "Názov rozhovoru" });
    t.replaceWith(inp);
    inp.focus();
    inp.select();
    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      if (save && inp.value.trim()) {
        convs = await api.renameConv(c.id, inp.value);
        if (current && current.id === c.id) current.title = convs.find((x) => x.id === c.id).title;
        renderTitle();
      }
      renderConvs();
    };
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") finish(true);
      if (e.key === "Escape") finish(false);
      e.stopPropagation();
    });
    inp.addEventListener("blur", () => finish(true));
  }

  async function refreshConvs() {
    convs = await api.listConvs();
    renderConvs();
  }

  async function deleteConv(id) {
    convs = await api.deleteConv(id);
    if (favs.some((f) => f.kind === "conv" && f.conv === id)) saveFavs(favs.filter((f) => !(f.kind === "conv" && f.conv === id)));
    if (current && current.id === id) newConv();
    renderConvs();
  }

  // ---------- prepínač modelu ----------

  // Prepínač: jedno tlačidlo „API“ pre všetkých agentov cez API (otázka ide všetkým
  // naraz) a vlastné tlačidlo pre každého agenta cez web. Ak sú všetci cez API,
  // prepínač sa nezobrazí.
  const webProviders = () => visibleProviders().filter((p) => p.mode === "web");
  const apiAll = () => enabledProviders().length >= 2;

  function renderSwitcher() {
    const sw = $("switcher");
    sw.replaceChildren();
    if (!S) return;
    const apis = enabledProviders();
    const webs = webProviders();
    sw.hidden = webs.length === 0;
    if (sw.hidden) return;
    for (const p of webs) {
      const idx = S.providers.indexOf(p) + 1;
      const b = el(
        "button",
        { type: "button", class: "web", "aria-pressed": String(p.id === webId), title: `${p.name} · web ${p.site}${idx <= 9 ? ` (${MOD}${idx})` : ""}` },
        glyph(p.id),
        el("span", { class: "n" }, p.name),
      );
      b.addEventListener("click", () => {
        collapseSide();
        selectProvider(p.id);
      });
      sw.append(b);
    }
    // webové aplikácie prvé, agenti cez API na konci
    if (apis.length) {
      const b = el(
        "button",
        {
          type: "button",
          class: "api",
          "aria-pressed": String(!webId),
          title: `API – ${apis.length > 1 ? "odpovede od všetkých" : "odpovedá"}: ${apis.map((p) => p.name).join(", ")} (${MOD}⇧A)`,
        },
        el("span", { class: "stack" }, ...apis.map((p) => glyph(p.id))),
        el("span", { class: "n" }, "API"),
      );
      b.addEventListener("click", () => {
        collapseSide();
        selectApi();
      });
      sw.append(b);
    }
  }

  // Kliknutie na rýchly prepínač skryje bočný panel (aj s Nastaveniami).
  async function collapseSide() {
    if (sidePage) return closePage(true);
    if (S && S.sidebar) applyState(await api.setSettings({ sidebar: false }));
  }

  function selectApi() {
    if (!enabledProviders().length) {
      openSettings("models");
      toast("Žiadny agent nie je pripojený cez API");
      return;
    }
    showChat();
    api.setSettings({ view: "api" });
    renderSwitcher();
    renderComposerHint();
    input.focus();
  }

  function selectProvider(id) {
    const p = providerOf(id);
    if (!p) return;
    if (!p.visible) {
      openSettings("models");
      toast(p.on ? `Pre ${p.name} najprv pridaj API kľúč alebo ho prepni na web` : `${p.name} je vypnutý – zapni ho v Nastaveniach`);
      return;
    }
    if (p.mode === "web") {
      showWeb(id);
      api.setSettings({ view: id });
      return;
    }
    selectApi();
  }

  function renderComposerHint() {
    if (!S) return;
    const list = enabledProviders();
    const p = providerOf(activeProvider());
    let hint = "";
    if (!list.length) {
      input.placeholder = "Najprv pridaj API kľúč v Nastaveniach…";
    } else if (list.length > 1) {
      input.placeholder = `Opýtaj sa všetkých (${list.length})…`;
      hint = list.map((x) => x.name).join(" · ");
    } else {
      input.placeholder = p && p.enabled ? `Napíš správu pre ${p.name}…` : "Napíš správu…";
      hint = p && p.enabled ? p.model : "";
    }
    $("composer-hint").textContent = hint;
    const sendKey = S.sendKey === "mod-enter" ? `${MOD}Enter odošle` : "Enter odošle · Shift+Enter nový riadok";
    $("foot-note").textContent = sendKey;
    updateSendButton();
  }

  // ---------- webové verzie agentov ----------

  const webState = {};

  function layoutWeb() {
    if (!webId) return;
    const r = $("webhost").getBoundingClientRect();
    api.webLayout({ x: r.left, y: r.top, width: r.width, height: r.height });
  }
  new ResizeObserver(layoutWeb).observe($("webhost"));
  window.addEventListener("resize", layoutWeb);

  function renderWebNav() {
    const st = (webId && webState[webId]) || {};
    $("web-back").disabled = !st.canGoBack;
    $("web-forward").disabled = !st.canGoForward;
    $("webhost").classList.toggle("loading", !st.loaded || Boolean(st.loading));
  }

  // openUrl: rovno otvorí rozhovor (z pamäte, ak už bol otvorený) namiesto poslednej stránky agenta
  async function showWeb(id, openUrl, fav) {
    const p = providerOf(id);
    webId = id;
    document.body.classList.add("web-mode");
    $("thread").hidden = true;
    $("composer-wrap").hidden = true;
    $("webhost").hidden = false;
    $("webnav").hidden = false;
    $("web-loading-text").textContent = `Načítava sa ${p ? p.site : ""}…`;
    renderTitle();
    renderSwitcher();
    renderConvs();
    renderWebNav();
    layoutWeb();
    if (window.DownloadsPanel) window.DownloadsPanel.refresh();
    if (sheetOpen()) return; // zobrazí sa po zatvorení Nastavení / Pomocníka
    const st = openUrl ? await api.webOpen({ id, url: openUrl, fav: Boolean(fav) }) : await api.webShow(id);
    if (st) webState[id] = st;
    layoutWeb();
    renderWebNav();
  }

  function showChat() {
    if (!webId) return;
    webId = null;
    api.webShow(null);
    document.body.classList.remove("web-mode");
    $("thread").hidden = false;
    $("composer-wrap").hidden = false;
    $("webhost").hidden = true;
    $("webnav").hidden = true;
    $("web-status").hidden = true;
    if (window.DownloadsPanel) window.DownloadsPanel.refresh();
    renderTitle();
    renderSwitcher();
    renderConvs();
    renderComposerHint();
  }

  api.onWebState((st) => {
    webState[st.id] = st;
    if (st.id === webId) renderWebNav();
  });

  let statusTimer = null;
  function webStatus(text, ms = 4000) {
    const el2 = $("web-status");
    el2.textContent = text;
    el2.hidden = false;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => (el2.hidden = true), ms);
  }
  api.onWebError((e) => {
    if (e.id === webId) webStatus(e.message, 8000);
  });

  for (const [btn, action] of [["web-back", "back"], ["web-forward", "forward"], ["web-reload", "reload"]]) {
    $(btn).addEventListener("click", () => webId && api.webNav({ id: webId, action }));
  }

  // ---------- vlákno ----------

  function renderTitle() {
    const p = webId && providerOf(webId);
    $("conv-title").textContent = p ? `${p.name} · ${p.site}` : current ? current.title : "";
  }

  function isNearBottom() {
    return thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80;
  }

  function scrollToBottom() {
    thread.scrollTop = thread.scrollHeight;
  }

  function renderWelcome() {
    const list = enabledProviders();
    const wrap = el("div", { class: "welcome" });
    const glyphs = el("div", { class: "glyphs" });
    for (const p of S.providers) glyphs.append(el("span", { class: p.enabled ? "" : "off", html: AgentGlyph(p.id), title: p.name }));
    wrap.append(glyphs);
    if (!list.length) {
      wrap.append(
        el("h1", {}, "Vitaj v Agenti"),
        el("p", {}, "Agentov používaš cez ich webové stránky (prepínač hore). Pre vlastné rozhranie s porovnaním odpovedí a prílohami pridaj API kľúč."),
        el("button", { class: "btn primary", type: "button", onclick: () => openSettings("models") }, "Pridať API kľúč"),
      );
    } else {
      wrap.append(
        el("h1", {}, "Čo dnes vyriešime?"),
        el("p", {}, list.length > 1 ? `Otázka ide naraz všetkým ${list.length} agentom pripojeným cez API – odpovede uvidíš vedľa seba.` : "Pripoj v Nastaveniach cez API ďalších agentov a ich odpovede uvidíš vedľa seba."),
      );
      const sug = el("div", { class: "suggestions" });
      for (const s of ["Vysvetli mi jednoducho, ako funguje inflácia", "Napíš zdvorilý e-mail s ospravedlnením za meškanie", "Navrhni 5 nápadov na víkendový výlet na Slovensku", "Pomôž mi zlepšiť tento text: "]) {
        sug.append(el("button", { type: "button", onclick: () => { input.value = s; autosize(); input.focus(); updateSendButton(); } }, s));
      }
      wrap.append(sug);
    }
    return wrap;
  }

  function costLabel(ans) {
    if (!ans || ans.pending || !ans.usage) return null;
    const u = ans.usage;
    const total = u.input + u.cacheRead + u.cacheWrite + u.output;
    const title =
      `Vstup: ${tokens(u.input)} tokenov` +
      (u.cacheRead ? ` · z vyrovnávacej pamäte: ${tokens(u.cacheRead)}` : "") +
      (u.cacheWrite ? ` · zápis do pamäte: ${tokens(u.cacheWrite)}` : "") +
      ` · výstup: ${tokens(u.output)}`;
    const text = typeof ans.cost === "number" ? money(ans.cost, true) : `${tokens(total)} tokenov`;
    return el("span", { class: "cost", title }, text);
  }

  function whoLine(providerId, model, ans) {
    return el(
      "div",
      { class: "who" },
      glyph(providerId),
      el("span", {}, nameOf(providerId)),
      model ? el("span", { class: "model" }, model) : null,
      costLabel(ans),
    );
  }

  function fillAnswer(body, ans) {
    body.replaceChildren();
    if (ans.error) {
      if (ans.text) {
        const md = el("div", { class: "md" });
        renderMarkdown(md, ans.text, false);
        body.append(md);
      }
      const err = el("div", { class: "error" }, ans.error);
      if (/API kľúč|Nastaveniach/.test(ans.error)) {
        err.append(" ", el("button", { class: "link", type: "button", onclick: () => openSettings("models") }, "Otvoriť nastavenia"));
      }
      body.append(err);
      return;
    }
    if (ans.pending && !ans.text) {
      body.append(el("div", { class: "thinking", title: "Premýšľa…" }, el("i"), el("i"), el("i")));
      return;
    }
    const md = el("div", { class: "md" });
    renderMarkdown(md, ans.text, ans.pending);
    body.append(md);
    if (ans.notice && !ans.pending) body.append(el("div", { class: "notice" }, ans.notice));
  }

  function answerActions(msg, ans) {
    const box = el("div", { class: "actions" });
    if (ans.pending) return box;
    if (ans.text) box.append(el("button", { class: "mini", type: "button", title: "Kopírovať", onclick: () => copy(ans.text) }, icon("copy")));
    box.append(el("button", { class: "mini", type: "button", title: "Skúsiť znova", onclick: () => retry(msg.id, ans.provider) }, icon("retry")));
    return box;
  }

  function renderMessage(msg) {
    if (msg.role === "user") {
      const files = (msg.attachments || []).length
        ? el("div", { class: "msg-files" }, ...msg.attachments.map((a) => fileChip(a)))
        : null;
      return el(
        "div",
        { class: "msg user", "data-id": msg.id },
        el(
          "div",
          { class: "user-col" },
          files,
          msg.text ? el("div", { class: "bubble" }, msg.text) : null,
          msg.text ? el("div", { class: "user-actions" }, promptStar(msg.text), el("button", { class: "mini", type: "button", title: "Kopírovať prompt", onclick: () => copy(msg.text) }, icon("copy"))) : null,
        ),
      );
    }
    if (msg.role === "assistant") {
      const body = el("div", { class: "answer-body", "data-key": `${msg.id}:${msg.provider}` });
      fillAnswer(body, msg);
      const node = el("div", { class: "msg assistant", "data-id": msg.id }, whoLine(msg.provider, msg.model, msg), body, answerActions(msg, msg));
      return node;
    }
    if (msg.role === "compare") {
      const decided = Boolean(msg.chosen) && msg.chosen !== "summary";
      const wrap = el("div", { class: `msg compare${decided ? " decided" : ""}`, "data-id": msg.id });
      const sum = msg.summary;
      if (sum) {
        const body = el("div", { class: "answer-body", "data-key": `${msg.id}:summary` });
        fillAnswer(body, sum);
        const ok = msg.answers.filter((a) => !a.error && a.text);
        const actions = el("div", { class: "actions" });
        if (!sum.pending) {
          if (sum.text) actions.append(el("button", { class: "mini", type: "button", title: "Kopírovať", onclick: () => copy(sum.text) }, icon("copy")));
          actions.append(el("button", { class: "mini", type: "button", title: "Zhrnúť znova", onclick: () => retry(msg.id, "summary") }, icon("retry")));
        }
        wrap.append(
          el(
            "div",
            { class: "summary-card" },
            el(
              "div",
              { class: "who summary-who" },
              el("span", { class: "stack" }, ...ok.map((a) => glyph(a.provider))),
              el("span", {}, "Súhrnná odpoveď"),
              el("span", { class: "model" }, `z ${ok.length} odpovedí · vyhodnotil ${nameOf(sum.provider)}`),
              costLabel(sum),
            ),
            body,
            actions,
          ),
        );
      }
      const ok = msg.answers.filter((a) => !a.error && a.text);
      const isLast = current && current.messages[current.messages.length - 1] === msg;
      const gathering = msg.answers.some((a) => a.pending) || (!sum && isRunning && isLast && S.summarizer !== "off");
      if (!sum && gathering) {
        // kým odpovedajú, namiesto neprehľadných stĺpcov len stav – potom príde jedna súhrnná odpoveď
        wrap.append(
          el(
            "div",
            { class: "summary-card gathering" },
            el("div", { class: "who summary-who" }, el("span", { class: "stack" }, ...msg.answers.map((a) => glyph(a.provider))), el("span", {}, "Zbieram odpovede od agentov…")),
            el("div", { class: "thinking" }, el("i"), el("i"), el("i")),
            statusChips(msg),
          ),
        );
      } else if (!sum && ok.length === 1 && !decided) {
        // odpovedal len jeden agent – jeho odpoveď ako hlavná, chyby ostatných stručne
        const a = ok[0];
        const body = el("div", { class: "answer-body", "data-key": `${msg.id}:${a.provider}` });
        fillAnswer(body, a);
        const actions = el("div", { class: "actions" }, el("button", { class: "mini", type: "button", title: "Kopírovať", onclick: () => copy(a.text) }, icon("copy")));
        wrap.append(el("div", { class: "summary-card" }, whoLine(a.provider, a.model, a), body, actions));
      } else if (!sum && ok.length >= 2 && !decided) {
        wrap.append(
          el(
            "div",
            { class: "summary-card gathering" },
            el("div", { class: "who summary-who" }, el("span", { class: "stack" }, ...ok.map((a) => glyph(a.provider))), el("span", {}, `${ok.length} odpovede od agentov`)),
            el("button", { class: "btn primary", type: "button", onclick: () => retry(msg.id, "summary") }, "Zhrnúť do jednej odpovede"),
          ),
        );
      }
      if (!gathering) {
        const bad = msg.answers.filter((a) => a.error);
        if (bad.length && (sum || ok.length === 1)) wrap.append(problemsLine(msg, bad));
      }
      const showAll = openCompare.has(msg.id) || (!gathering && (!sum ? ok.length === 0 || (decided && ok.length > 1) : Boolean(sum.error)));
      const head = el(
        "button",
        { type: "button", class: "compare-head toggle", "aria-expanded": String(Boolean(showAll)), onclick: () => {
          if (openCompare.has(msg.id)) openCompare.delete(msg.id);
          else openCompare.add(msg.id);
          replaceMessage(msg);
        } },
        icon("arrow"),
        el("span", {}, decided ? "Ďalšie otázky nadväzujú na odpoveď: " : `Odpovede jednotlivých agentov (${msg.answers.length})`),
        decided ? el("b", {}, nameOf(msg.chosen)) : null,
      );
      wrap.append(head);
      if (!showAll) return wrap;
      const grid = el("div", { class: "grid" });
      for (const ans of msg.answers) {
        const body = el("div", { class: "body answer-body", "data-key": `${msg.id}:${ans.provider}` });
        fillAnswer(body, ans);
        const foot = el("div", { class: "foot" });
        if (msg.chosen === ans.provider) {
          foot.append(el("span", { class: "badge-chosen" }, icon("check"), "Vybraté"));
        } else if (!ans.pending && !ans.error && ans.text) {
          foot.append(el("button", { class: "btn small primary", type: "button", onclick: () => choose(msg.id, ans.provider) }, "Použiť túto odpoveď"));
        }
        foot.append(el("div", { class: "spacer" }), answerActions(msg, ans));
        grid.append(el("div", { class: `card${msg.chosen === ans.provider ? " chosen" : ""}` }, whoLine(ans.provider, ans.model, ans), body, foot));
      }
      wrap.append(grid);
      return wrap;
    }
    return el("div");
  }

  // Agenti, ktorí neodpovedali – krátko, s možnosťou skúsiť znova
  function problemsLine(msg, bad) {
    const short = (t) => String(t).replace(/^[^:]{1,40}:\s*/, "").replace(/\s*\(.*$/s, "").trim();
    return el(
      "div",
      { class: "problems" },
      ...bad.map((a) =>
        el(
          "span",
          { class: "problem", title: a.error },
          glyph(a.provider),
          el("b", {}, nameOf(a.provider)),
          el("span", {}, short(a.error) || "chyba"),
          el("button", { class: "link", type: "button", onclick: () => retry(msg.id, a.provider) }, "Skúsiť znova"),
          /kľúč|kredit|limit|Nastaveniach/i.test(a.error) ? el("button", { class: "link", type: "button", onclick: () => openSettings("models") }, "Nastavenia") : null,
        ),
      ),
    );
  }

  function statusChips(msg) {
    return el(
      "div",
      { class: "status-chips" },
      ...msg.answers.map((a) =>
        el(
          "span",
          { class: `chip ${a.pending ? "busy" : a.error ? "bad" : "ok"}`, title: a.error || "" },
          glyph(a.provider),
          nameOf(a.provider),
          el("em", {}, a.pending ? (a.text ? "píše…" : "premýšľa…") : a.error ? "chyba" : "hotovo"),
        ),
      ),
    );
  }

  function renderThread(keepScroll) {
    const stick = keepScroll ? isNearBottom() : true;
    thread.replaceChildren();
    const hasCompare = current && current.messages.some((m) => m.role === "compare");
    document.body.classList.toggle("wide", Boolean(hasCompare));
    if (!S) return;
    if (!current || !current.messages.length) {
      thread.append(renderWelcome());
      renderTitle();
      return;
    }
    const box = el("div", { class: "msgs" });
    for (const m of current.messages) box.append(renderMessage(m));
    thread.append(box);
    renderTitle();
    if (stick) scrollToBottom();
  }

  function replaceMessage(msg) {
    const old = thread.querySelector(`.msg[data-id="${msg.id}"]`);
    if (!old) return renderThread(true);
    const stick = isNearBottom();
    old.replaceWith(renderMessage(msg));
    if (stick) scrollToBottom();
  }

  // ---------- streamovanie ----------

  function findAnswer(msgId, provider) {
    if (!current) return null;
    const msg = current.messages.find((m) => m.id === msgId);
    if (!msg) return null;
    if (msg.role === "assistant") return { msg, ans: msg };
    if (msg.role === "compare" && provider === "summary") {
      if (!msg.summary) msg.summary = { provider: "", text: "" };
      return { msg, ans: msg.summary };
    }
    if (msg.role === "compare") {
      const ans = msg.answers.find((a) => a.provider === provider);
      return ans ? { msg, ans } : null;
    }
    return null;
  }

  const openCompare = new Set(); // porovnania s rozbalenými odpoveďami jednotlivých agentov
  const dirty = new Map();
  let frame = 0;
  function scheduleRender(msgId, provider) {
    dirty.set(`${msgId}:${provider}`, { msgId, provider });
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const stick = isNearBottom();
      for (const { msgId: id, provider: p } of dirty.values()) {
        const hit = findAnswer(id, p);
        const body = thread.querySelector(`[data-key="${id}:${p}"]`);
        if (hit && body) {
          fillAnswer(body, hit.ans);
          if (body.classList.contains("body") && hit.ans.pending) body.scrollTop = body.scrollHeight;
        }
      }
      dirty.clear();
      if (stick) scrollToBottom();
    });
  }

  api.onDelta(({ convId, msgId, provider, delta }) => {
    if (!current || current.id !== convId) return;
    const hit = findAnswer(msgId, provider);
    if (!hit) return;
    hit.ans.text = (hit.ans.text || "") + delta;
    hit.ans.pending = true;
    scheduleRender(msgId, provider);
  });

  api.onUpdate(({ convId, msgId, provider, patch, running }) => {
    if (running === false) refreshConvs();
    if (!current || current.id !== convId) return;
    const hit = findAnswer(msgId, provider);
    if (!hit) return;
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete hit.ans[k];
      else hit.ans[k] = v;
    }
    if (running !== undefined) setRunning(running);
    if (patch.pending === false || !thread.querySelector(`[data-key="${msgId}:${provider}"]`)) replaceMessage(hit.msg);
    else scheduleRender(msgId, provider);
  });

  let isRunning = false;
  function setRunning(on) {
    isRunning = Boolean(on);
    document.body.classList.toggle("running", isRunning);
    updateSendButton();
  }

  function updateSendButton() {
    scheduleTokens();
    const ready = attached.length && attached.every((a) => !a.loading);
    $("send").disabled = !isRunning && ((!input.value.trim() && !ready) || attached.some((a) => a.loading) || !enabledProviders().length);
    $("send").title = isRunning ? `Zastaviť (${MOD}.)` : "Odoslať";
  }

  // ---------- akcie ----------

  function newConv(fromWeb) {
    if (webId && fromWeb) {
      api.webNav({ id: webId, action: "home" });
      return;
    }
    showChat();
    current = null;
    setRunning(false);
    renderThread();
    renderConvs();
    renderSwitcher();
    renderComposerHint();
    input.focus();
  }

  async function openConv(id) {
    showChat();
    const conv = await api.getConv(id);
    if (!conv) {
      await refreshConvs();
      return;
    }
    current = conv;
    setRunning(conv.running);
    renderThread();
    renderConvs();
    renderSwitcher();
    renderComposerHint();
    input.focus();
  }

  async function sendMessage() {
    if (isRunning) {
      if (current) api.stop(current.id);
      return;
    }
    const text = input.value.trim();
    if (attached.some((a) => a.loading)) return;
    if (!text && !attached.length) return;
    if (!enabledProviders().length) {
      openSettings("models");
      return;
    }
    try {
      const conv = await api.send({
        convId: current && current.id,
        text,
        mode: apiAll() ? "all" : "single",
        provider: apiAll() ? undefined : activeProvider(),
        attachments: attached.map((a) => a.id),
      });
      input.value = "";
      updateFavPrompt();
      attached = [];
      renderTray();
      autosize();
      current = conv;
      setRunning(true);
      renderThread();
      await refreshConvs();
    } catch (err) {
      toast(cleanError(err));
    }
  }

  function cleanError(err) {
    return String((err && err.message) || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
  }

  async function retry(msgId, provider) {
    if (!current || isRunning) return;
    try {
      const conv = await api.retry({ convId: current.id, msgId, provider });
      if (conv) {
        current = conv;
        setRunning(true);
        renderThread(true);
      }
    } catch (err) {
      toast(cleanError(err));
    }
  }

  async function choose(msgId, provider) {
    if (!current) return;
    const conv = await api.choose({ convId: current.id, msgId, provider });
    if (conv) {
      current = conv;
      const msg = current.messages.find((m) => m.id === msgId);
      if (msg) replaceMessage(msg);
      renderSwitcher();
      renderComposerHint();
      refreshConvs();
      toast(`Ďalšie otázky nadviažu na odpoveď ${nameOf(provider)}`);
      input.focus();
    }
  }

  // ---------- prílohy ----------

  function sizeLabel(n) {
    if (n >= 1048576) return `${(n / 1048576).toFixed(1).replace(".", ",")} MB`;
    return `${Math.max(1, Math.round(n / 1024))} kB`;
  }

  function fileChip(a, onRemove) {
    const kindLabel = a.kind === "pdf" ? "PDF" : a.kind === "text" ? "Text" : "Obrázok";
    const node = a.thumb
      ? el("div", { class: "file thumb", title: `${a.name} · ${sizeLabel(a.size)}` }, el("img", { src: a.thumb, alt: a.name }))
      : el(
          "div",
          { class: `file doc${a.kind === "pdf" ? " pdf" : ""}`, title: `${a.name}${a.size ? ` · ${sizeLabel(a.size)}` : ""}` },
          icon("file"),
          el("div", { class: "file-meta" }, el("span", { class: "file-name" }, a.name), el("span", { class: "file-sub" }, a.loading ? "Pripravuje sa…" : `${kindLabel} · ${sizeLabel(a.size)}`)),
        );
    if (a.loading) node.classList.add("loading");
    if (onRemove) {
      node.append(el("button", { class: "file-x", type: "button", title: "Odstrániť", "aria-label": `Odstrániť ${a.name}`, onclick: onRemove }, icon("close")));
    }
    return node;
  }

  function renderTray() {
    const tray = $("tray");
    tray.hidden = !attached.length;
    tray.replaceChildren(
      ...attached.map((a) =>
        fileChip(a, () => {
          attached = attached.filter((x) => x !== a);
          if (a.id) api.discardAttachment(a.id);
          renderTray();
          input.focus();
        }),
      ),
    );
    updateSendButton();
  }

  function showAttachResult(res) {
    if (res && res.errors && res.errors.length) toast(res.errors.join("\n"), 5000);
  }

  async function addFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f && f.size !== undefined);
    if (!files.length) return;
    const placeholders = files.map((f) => ({ name: f.name || "obrázok", size: f.size, kind: /^image\//.test(f.type) ? "image" : /pdf/.test(f.type) ? "pdf" : "text", loading: true }));
    attached.push(...placeholders);
    renderTray();
    const errors = [];
    await Promise.all(
      files.map(async (f, i) => {
        const ph = placeholders[i];
        try {
          if (f.size > 50 * 1048576) throw new Error(`Súbor „${ph.name}“ je príliš veľký (${sizeLabel(f.size)}).`);
          const data = new Uint8Array(await f.arrayBuffer());
          const name = f.name || `obrázok-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-")}.${(f.type.split("/")[1] || "png").replace("jpeg", "jpg")}`;
          const res = await api.addAttachments([{ name, data }]);
          errors.push(...res.errors);
          const meta = res.added[0];
          if (meta && attached.includes(ph)) Object.assign(ph, meta, { loading: false });
          else {
            if (meta) api.discardAttachment(meta.id);
            attached = attached.filter((x) => x !== ph);
          }
        } catch (err) {
          errors.push(cleanError(err));
          attached = attached.filter((x) => x !== ph);
        }
        renderTray();
      }),
    );
    showAttachResult({ errors });
    input.focus();
  }

  $("attach").addEventListener("click", async () => {
    try {
      const res = await api.pickAttachments();
      attached.push(...res.added);
      renderTray();
      showAttachResult(res);
    } catch (err) {
      toast(cleanError(err));
    }
    input.focus();
  });

  input.addEventListener("paste", (e) => {
    const files = e.clipboardData && e.clipboardData.files;
    if (files && files.length) {
      e.preventDefault();
      addFiles(files);
    }
  });

  // Preťahovanie súborov do okna
  let dragDepth = 0;
  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files");
  const dropAllowed = () => !sheetOpen() && !webId;
  const showDrop = (on) => {
    $("drop").hidden = !on;
    document.body.classList.toggle("dragging", on);
  };
  window.addEventListener("dragenter", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth += 1;
    if (dropAllowed()) showDrop(true);
  });
  window.addEventListener("dragover", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = dropAllowed() ? "copy" : "none";
  });
  window.addEventListener("dragleave", (e) => {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) showDrop(false);
  });
  window.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    showDrop(false);
    if (dropAllowed()) addFiles(e.dataTransfer.files);
  });

  // ---------- písanie ----------

  function autosize() {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, window.innerHeight * 0.4)}px`;
  }

  input.addEventListener("input", () => {
    autosize();
    updateSendButton();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    const mod = e.metaKey || e.ctrlKey;
    const sendOnEnter = !S || S.sendKey !== "mod-enter";
    if ((sendOnEnter && !e.shiftKey && !mod) || (!sendOnEnter && mod)) {
      e.preventDefault();
      if (!isRunning) sendMessage();
    }
  });
  $("composer").addEventListener("submit", (e) => {
    e.preventDefault();
    sendMessage();
  });
  thread.addEventListener("scroll", () => $("topbar").classList.toggle("scrolled", thread.scrollTop > 4), { passive: true });

  // ---------- nastavenia ----------

  let settingsTab = "models";
  const keyDrafts = {}; // otvorené polia na kľúč
  const keyErrors = {};

  // Okná nad aplikáciou (Nastavenia, Pomocník, O aplikácii). Webová stránka agenta je
  // natívny panel nad oknom, takže kým je niektoré otvorené, stránka sa skryje.
  const SHEETS = ["about", "help", "setup", "addagent"];
  const sheetOpen = () => SHEETS.some((id) => !$(id).hidden);
  function afterSheetClosed() {
    if (sheetOpen()) return;
    if (!webId && !enabledProviders().length && webProviders().length) webId = webProviders()[0].id;
    if (webId) showWeb(webId);
    else input.focus();
  }

  let helpTab = "start";
  function renderHelp() {
    for (const b of $("help-tabs").querySelectorAll("button")) b.setAttribute("aria-selected", String(b.dataset.tab === helpTab));
    for (const sec of document.querySelectorAll("[data-help]")) sec.hidden = sec.dataset.help !== helpTab;
  }
  function openHelp(tab) {
    if (tab) helpTab = tab;
    if (webId) api.webShow(null);
    $("about").hidden = true;
    $("help").hidden = false;
    renderHelp();
  }
  function closeHelp() {
    $("help").hidden = true;
    afterSheetClosed();
  }
  $("help-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-tab]");
    if (!b) return;
    helpTab = b.dataset.tab;
    renderHelp();
  });
  $("help").addEventListener("click", (e) => {
    const a = e.target.closest("[data-goto]");
    if (!a) return;
    e.preventDefault();
    helpTab = a.dataset.goto;
    renderHelp();
  });

  function openAbout() {
    if (webId) api.webShow(null);
    $("about-version").textContent = S ? `Verzia ${S.version}` : "";
    $("about-electron").textContent = S ? S.electron : "";
    $("about-chrome").textContent = S ? S.chrome : "";
    $("about-glyphs").replaceChildren(...(S ? S.providers : []).map((p) => el("span", { title: p.name, html: AgentGlyph(p.id) })));
    $("about").hidden = false;
  }
  function closeAbout() {
    $("about").hidden = true;
    afterSheetClosed();
  }
  $("about-updates").addEventListener("click", () => api.checkUpdates());
  $("about-help").addEventListener("click", () => openHelp("start"));
  $("about-site").addEventListener("click", () => api.openExternal("https://github.com/s6f8ws6nmf-wq/Agenti"));
  $("open-help").addEventListener("click", () => openHelp());
  for (const id of ["help", "about"]) {
    $(id).querySelector("[data-close]").addEventListener("click", () => (id === "help" ? closeHelp() : closeAbout()));
    $(id).addEventListener("mousedown", (e) => {
      if (e.target === $(id)) id === "help" ? closeHelp() : closeAbout();
    });
  }

  // ---------- úvodná obrazovka (prvé spustenie) ----------

  let setupDraft = null; // { claude: { on, mode } }
  const setupKeyErr = {};
  const SUBS = { claude: "Claude Pro / Max", chatgpt: "ChatGPT Plus / Pro", grok: "SuperGrok / X Premium", gemini: "Google AI Pro" };

  function openSetup() {
    if (webId) api.webShow(null);
    setupDraft = {};
    for (const p of S.providers) setupDraft[p.id] = { on: p.on, mode: p.mode };
    hidePages();
    $("setup").hidden = false;
    renderSetup();
  }

  function setupProblems() {
    const out = [];
    const chosen = S.providers.filter((p) => setupDraft[p.id].on);
    if (!chosen.length) out.push("Vyber aspoň jedného agenta.");
    for (const p of chosen) if (setupDraft[p.id].mode === "api" && !p.hasKey) out.push(`${p.name}: vlož API kľúč alebo zvoľ Web.`);
    return out;
  }

  function renderSetup() {
    const grid = $("setup-agents");
    const focused = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.setupKey : null;
    grid.replaceChildren();
    for (const p of S.providers) {
      const d = setupDraft[p.id];
      const card = el("div", { class: `setup-card${d.on ? " on" : ""}` });
      const sw = el("button", { class: "switch", type: "button", role: "switch", "aria-checked": String(d.on), "aria-label": `Používať ${p.name}` });
      sw.addEventListener("click", () => {
        d.on = !d.on;
        renderSetup();
      });
      card.append(el("div", { class: "setup-head" }, glyph(p.id), el("div", { class: "setup-name" }, el("b", {}, p.name), el("span", {}, p.vendor)), el("div", { class: "spacer" }), sw));
      const modes = [["web", "Web"], ["api", "API"]].filter(([v]) => (v === "web" ? p.canWeb : p.canApi));
      if (!modes.some(([v]) => v === d.mode)) d.mode = modes[0][0];
      if (d.on) {
        const seg = el(
          "div",
          { class: "segmented" },
          ...modes.map(([v, label]) => {
            const b = el("button", { type: "button", "aria-pressed": String(d.mode === v) }, label);
            b.addEventListener("click", () => {
              d.mode = v;
              renderSetup();
            });
            return b;
          }),
        );
        if (modes.length > 1) card.append(seg);
        else card.append(el("p", { class: "setup-note" }, modes[0][0] === "web" ? "Len cez web" : "Len cez API"));
        if (d.mode === "web") {
          card.append(el("p", { class: "setup-note" }, `Stránka ${p.site} – prihlásiš sa svojím účtom (${SUBS[p.id] || "tvoje predplatné"} alebo zadarmo).`));
        } else if (p.hasKey) {
          card.append(el("p", { class: "setup-note ok" }, `API kľúč ••••${p.keyTail} je uložený.`));
        } else {
          const inp = el("input", { class: "text", type: "password", placeholder: p.keyHint, spellcheck: "false", "aria-label": `API kľúč ${p.name}`, "data-setup-key": p.id });
          const save = el("button", { class: "btn small primary", type: "button" }, "Overiť");
          const doSave = async () => {
            const v = inp.value.trim();
            if (!v) return;
            save.disabled = true;
            save.textContent = "Overujem…";
            const res = await api.setKey(p.id, v);
            if (res.ok) delete setupKeyErr[p.id];
            else setupKeyErr[p.id] = res.error;
            S = res.state;
            renderSetup();
          };
          save.addEventListener("click", doSave);
          inp.addEventListener("keydown", (e) => e.key === "Enter" && doSave());
          if (p.help) card.append(el("p", { class: "setup-note" }, p.help));
          card.append(el("div", { class: "setup-key" }, inp, save));
          if (setupKeyErr[p.id]) card.append(el("p", { class: "setup-note err" }, setupKeyErr[p.id]));
          if (p.keyUrl) card.append(el("button", { class: "link setup-link", type: "button", onclick: () => api.openExternal(p.keyUrl) }, `Získať API kľúč – ${p.custom ? p.name : p.vendor} ↗`));
          if (focused === p.id) setTimeout(() => inp.focus());
        }
      } else {
        card.append(el("p", { class: "setup-note" }, "Nepoužívať – v prepínači sa nezobrazí."));
      }
      grid.append(card);
    }
    const chosen = S.providers.filter((p) => setupDraft[p.id].on);
    const apis = chosen.filter((p) => setupDraft[p.id].mode === "api");
    const webs = chosen.filter((p) => setupDraft[p.id].mode === "web");
    const parts = [];
    if (apis.length) parts.push(`API: ${apis.map((p) => p.name).join(", ")}`);
    if (webs.length) parts.push(`Web: ${webs.map((p) => p.name).join(", ")}`);
    const problems = setupProblems();
    $("setup-summary").textContent = problems.length ? problems[0] : parts.join(" · ");
    $("setup-summary").classList.toggle("warn", problems.length > 0);
    $("setup-done").disabled = problems.length > 0;
  }

  $("setup-done").addEventListener("click", async () => {
    if (setupProblems().length) return;
    const st = await api.finishOnboarding({ agents: setupDraft });
    $("setup").hidden = true;
    applyState(st);
    startView();
  });
  $("rerun-setup").addEventListener("click", () => openSetup());
  $("summarizer").addEventListener("change", async (e) => applyState(await api.setSettings({ summarizer: e.target.value })));

  // Úvodné zobrazenie podľa nastavení (po štarte a po úvodnej obrazovke)
  function startView() {
    const start = providerOf(S.view);
    if (start && start.visible && start.mode === "web") showWeb(start.id);
    else if (!enabledProviders().length && webProviders().length) showWeb(webProviders()[0].id);
    else {
      showChat();
      renderSwitcher();
      renderComposerHint();
      renderThread();
      input.focus();
    }
  }

  // Nastavenia sú v ľavom bočnom paneli (rozšíri sa) – stránka agenta ostáva viditeľná vedľa.
  // ---------- stránky bočného panela: Sťahovanie, Útrata, Nastavenia ----------
  // Každá sa otvorí cez celý bočný panel; tlačidlá dole ostávajú, takže sa dá prepínať medzi nimi.

  let sidePage = null;
  function hidePages() {
    sidePage = null;
    for (const sec of document.querySelectorAll("section.side-page")) sec.hidden = true;
    document.body.classList.remove("side-page-open");
    delete document.body.dataset.page;
    for (const b of document.querySelectorAll(".side-btn[data-page]")) b.setAttribute("aria-pressed", "false");
  }
  function openPage(name) {
    hidePages();
    sidePage = name;
    document.querySelector(`section.side-page[data-page="${name}"]`).hidden = false;
    document.body.classList.add("side-page-open");
    document.body.dataset.page = name;
    for (const b of document.querySelectorAll(".side-btn[data-page]")) b.setAttribute("aria-pressed", String(b.dataset.page === name));
    if (name === "settings") {
      renderSettings();
      // zoznamy modelov sa načítajú až teraz (a najviac raz za deň)
      if (settingsTab === "models" && S) for (const p of S.providers) if (p.hasKey) api.refreshModels(p.id, false);
    } else if (name === "usage") {
      renderTokenTable();
      renderSpend();
    }
    if (window.DownloadsPanel) window.DownloadsPanel.refresh();
  }
  // hidePanel: zavrie aj celý bočný panel (× a prepínač panela), inak sa vráti zoznam rozhovorov
  async function closePage(hidePanel) {
    hidePages();
    if (window.DownloadsPanel) window.DownloadsPanel.refresh();
    if (hidePanel === true && S && S.sidebar) applyState(await api.setSettings({ sidebar: false }));
    if (!sheetOpen() && !webId) input.focus();
  }
  const togglePage = (name) => (sidePage === name ? closePage() : openPage(name));
  window.SidePage = { open: openPage, close: closePage, toggle: togglePage, current: () => sidePage };

  function openSettings(tab) {
    if (tab === "spend") return openPage("usage");
    if (tab) settingsTab = tab;
    openPage("settings");
  }
  const closeSettings = closePage;

  function selectSeg(container, value) {
    for (const b of container.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.v === String(value)));
  }

  function renderSettings() {
    if (!S) return;
    for (const b of $("settings-tabs").querySelectorAll("button")) b.setAttribute("aria-selected", String(b.dataset.tab === settingsTab));
    for (const pane of document.querySelectorAll("[data-pane]")) pane.hidden = pane.dataset.pane !== settingsTab;

    if (settingsTab === "models") {
      const sel = $("start-agent");
      sel.replaceChildren(
        el("option", { value: "last", selected: S.startAgent === "last" }, "Naposledy použité"),
        el("option", { value: "api", selected: S.startAgent === "api" || (providerOf(S.startAgent) && providerOf(S.startAgent).mode === "api") }, "API – odpovede od všetkých"),
        ...S.providers.filter((p) => p.mode === "web").map((p) => el("option", { value: p.id, selected: S.startAgent === p.id }, `${p.name} (web)`)),
      );
      renderOrder();
      renderProviders();
    }
    if (settingsTab === "answers") {
      const sm = $("summarizer");
      sm.replaceChildren(
        el("option", { value: "auto", selected: S.summarizer === "auto" }, "Zapnutá – vyhodnotí Claude (alebo prvý dostupný)"),
        ...enabledProviders().map((p) => el("option", { value: p.id, selected: S.summarizer === p.id }, `Zapnutá – vyhodnotí ${p.name}`)),
        el("option", { value: "off", selected: S.summarizer === "off" }, "Vypnutá – len odpovede vedľa seba"),
      );
      if (document.activeElement !== $("system")) $("system").value = S.system;
      selectSeg($("effort"), S.effort);
      selectSeg($("send-key"), S.sendKey);
    }
    if (settingsTab === "look") {
      selectSeg($("appearance"), S.appearance);
      selectSeg($("font-size"), S.fontSize);
    }
    if (settingsTab === "spend") renderSpend();
    if (settingsTab === "data") {
      $("version").textContent = S.version;
      $("about-runtime").textContent = `Electron ${S.electron} · funguje od macOS 11 Big Sur`;
    }
  }

  // Poradie v rýchlej voľbe: webové aplikácie (tlačidlo API je vždy posledné).
  async function saveOrder(ids) {
    // ostatní agenti (cez API, vypnutí) si ponechajú relatívne poradie za webovými
    const rest = S.providers.map((p) => p.id).filter((id) => !ids.includes(id));
    applyState(await api.setSettings({ order: [...ids, ...rest] }));
  }

  function renderOrder() {
    const list = $("order-list");
    const items = webProviders();
    list.replaceChildren();
    $("order-list").parentElement.hidden = items.length < 2;
    const ids = items.map((p) => p.id);
    const move = (from, to) => {
      if (to < 0 || to >= ids.length || from === to) return;
      const next = ids.slice();
      next.splice(to, 0, next.splice(from, 1)[0]);
      saveOrder(next);
    };
    items.forEach((p, i) => {
      const li = el(
        "li",
        { draggable: "true", "data-id": p.id },
        el("span", { class: "grip", "aria-hidden": "true" }, "⋮⋮"),
        el("span", { class: "num" }, String(i + 1)),
        glyph(p.id),
        el("span", { class: "nm" }, p.name),
        el("span", { class: "spacer" }),
        el("button", { class: "mini", type: "button", title: "Posunúť vyššie", "aria-label": `${p.name} vyššie`, disabled: i === 0, onclick: () => move(i, i - 1) }, "↑"),
        el("button", { class: "mini", type: "button", title: "Posunúť nižšie", "aria-label": `${p.name} nižšie`, disabled: i === items.length - 1, onclick: () => move(i, i + 1) }, "↓"),
      );
      li.addEventListener("dragstart", (e) => {
        e.dataTransfer.setData("text/agent-order", String(i));
        e.dataTransfer.effectAllowed = "move";
        li.classList.add("dragging");
      });
      li.addEventListener("dragend", () => li.classList.remove("dragging"));
      li.addEventListener("dragover", (e) => {
        if (!e.dataTransfer.types.includes("text/agent-order")) return;
        e.preventDefault();
        li.classList.add("over");
      });
      li.addEventListener("dragleave", () => li.classList.remove("over"));
      li.addEventListener("drop", (e) => {
        const from = Number(e.dataTransfer.getData("text/agent-order"));
        li.classList.remove("over");
        if (!Number.isInteger(from)) return;
        e.preventDefault();
        e.stopPropagation();
        move(from, i);
      });
      list.append(li);
    });
  }

  function renderProviders() {
    const rk = $("rekey");
    rk.hidden = !(S.rekey && S.rekey.length);
    if (!rk.hidden) rk.textContent = `Agenti majú vlastné údaje oddelené od aplikácie Agenti Lite. Rozhovory sa preniesli, API kľúče z bezpečnostných dôvodov nie – vlož znova: ${S.rekey.map(nameOf).join(", ")}.`;
    const list = $("provider-list");
    const focusedId = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.keyFor : null;
    list.replaceChildren();
    for (const p of S.providers) {
      const status = p.hasKey
        ? el("span", { class: "status ok" }, `Kľúč ••••${p.keyTail}`)
        : el("span", { class: "status" }, "Bez kľúča");
      const isWeb = p.mode === "web";
      const usable = isWeb || p.hasKey;
      const sw = el("button", { class: "switch", type: "button", role: "switch", "aria-checked": String(usable && p.on), "aria-label": `Zapnúť ${p.name}`, disabled: !usable });
      sw.addEventListener("click", async () => applyState(await api.setProvider(p.id, { on: !p.on })));
      const modes = [["web", "Web"], ["api", "API"]].filter(([v]) => (v === "web" ? p.canWeb : p.canApi));
      const modeSeg = el(
        "div",
        { class: "segmented mode", role: "radiogroup", "aria-label": `${p.name}: spôsob používania`, hidden: modes.length < 2 },
        ...modes.map(([v, label]) =>
          el("button", { type: "button", "data-v": v, "aria-pressed": String(p.mode === v), title: v === "web" ? `Stránka ${p.site} v okne` : "Vlastné rozhranie cez API kľúč", onclick: async () => p.mode !== v && applyState(await api.setProvider(p.id, { mode: v })) }, label),
        ),
      );
      const statusEl = isWeb ? el("span", { class: "status ok" }, `Web · ${p.site}`) : status;
      const head = el("div", { class: "prov-head" }, glyph(p.id), el("div", {}, el("div", { class: "name" }, `${p.name} `, el("span", { class: "small" }, p.vendor), p.custom ? el("span", { class: "custom-tag" }, "pridaný") : null), statusEl), el("div", { class: "spacer" }), modeSeg, sw);
      const body = el("div", { class: "prov-body" });

      if (isWeb) {
        body.append(
          el("span"),
          el(
            "div",
            { class: "web-note" },
            `Stránka ${p.site} priamo v okne – prihlásiš sa svojím účtom. `,
            el("button", { class: "link", type: "button", onclick: () => { closeSettings(); selectProvider(p.id); } }, "Otvoriť"),
          ),
        );
        if (p.custom) body.append(el("span"), customLinks(p));
        list.append(el("div", { class: "prov" }, head, body));
        continue;
      }

      // model
      if (p.hasKey && !p.models.length) {
        // služba nevracia zoznam modelov – názov sa napíše
        const inp = el("input", { class: "text", value: p.model, placeholder: "názov modelu", spellcheck: "false", "aria-label": `Model ${p.name}` });
        inp.addEventListener("change", async () => applyState(await api.setProvider(p.id, { model: inp.value })));
        body.append(el("label", {}, "Model"), inp, el("span"));
      } else if (p.hasKey) {
        const sel = el("select", { "aria-label": `Model ${p.name}` });
        const models = p.models.includes(p.model) || !p.model ? p.models : [p.model, ...p.models];
        for (const m of models) sel.append(el("option", { value: m, selected: m === p.model }, m));
        sel.addEventListener("change", async () => applyState(await api.setProvider(p.id, { model: sel.value })));
        const refresh = el("button", { class: "btn small", type: "button", title: "Načítať aktuálny zoznam modelov" }, "Obnoviť");
        refresh.addEventListener("click", async () => {
          refresh.disabled = true;
          const res = await api.refreshModels(p.id, true);
          if (res.error) toast(res.error, 5000);
          else toast(`${p.name}: zoznam modelov obnovený`);
          applyState(res);
        });
        body.append(el("label", {}, "Model"), sel, refresh);
      }

      // kľúč
      if (!p.hasKey || keyDrafts[p.id] !== undefined) {
        const inp = el("input", { class: "text", type: "password", placeholder: p.keyHint, "data-key-for": p.id, "aria-label": `API kľúč ${p.name}`, spellcheck: "false" });
        inp.value = keyDrafts[p.id] || "";
        inp.addEventListener("input", () => (keyDrafts[p.id] = inp.value));
        const save = el("button", { class: "btn small primary", type: "button" }, "Uložiť");
        const doSave = async () => {
          const v = inp.value.trim();
          if (!v) return;
          save.disabled = true;
          save.textContent = "Overujem…";
          const res = await api.setKey(p.id, v);
          if (res.ok) {
            delete keyDrafts[p.id];
            delete keyErrors[p.id];
            toast(`${p.name} je pripojený${res.count ? ` · ${res.count} modelov` : ""}`);
          } else {
            keyErrors[p.id] = res.error;
          }
          applyState(res.state);
        };
        save.addEventListener("click", doSave);
        inp.addEventListener("keydown", (e) => e.key === "Enter" && doSave());
        if (p.help) body.append(el("span"), el("div", { class: "key-help" }, p.help), el("span"));
        body.append(el("label", {}, "API kľúč"), inp, save);
        if (keyErrors[p.id]) body.append(el("div", { class: "err" }, keyErrors[p.id]));
        const links = el("div", { class: "links" });
        if (p.keyUrl) links.append(el("button", { class: "link", type: "button", onclick: () => api.openExternal(p.keyUrl) }, `Získať kľúč – ${p.custom ? p.name : p.vendor} ↗`));
        if (p.hasKey) links.append(el("button", { class: "link", type: "button", onclick: () => { delete keyDrafts[p.id]; delete keyErrors[p.id]; renderProviders(); } }, "Zrušiť"));
        body.append(el("span"), links);
        if (focusedId === p.id) setTimeout(() => inp.focus());
      } else {
        const links = el(
          "div",
          { class: "links" },
          el("button", { class: "link", type: "button", onclick: () => { keyDrafts[p.id] = ""; renderProviders(); } }, "Zmeniť kľúč"),
          el("button", { class: "link", type: "button", onclick: async () => applyState((await api.setKey(p.id, "")).state) }, "Odstrániť kľúč"),
        );
        body.append(el("span"), links);
      }
      if (p.custom) body.append(el("span"), customLinks(p));
      list.append(el("div", { class: "prov" }, head, body));
    }
  }

  function customLinks(p) {
    const where = [p.webUrl && `web ${p.site}`, p.apiUrl && `API ${p.apiUrl.replace(/^https?:\/\//, "")}`].filter(Boolean).join(" · ");
    return el(
      "div",
      { class: "links" },
      el("span", { class: "small" }, where),
      el("button", { class: "link", type: "button", onclick: () => openAddAgent(p) }, "Upraviť"),
      el("button", { class: "link danger", type: "button", onclick: () => removeCustom(p) }, "Odstrániť agenta"),
    );
  }

  async function removeCustom(p) {
    const res = await api.deleteCustom(p.id);
    if (!res || !res.removed) return;
    if (webId === p.id) webId = null;
    applyState(res.state);
    toast(`${p.name} odstránený`);
  }

  // ---------- pridanie agenta ----------

  let addEditing = null; // upravovaný agent (alebo null = nový)
  let addPreset = null;

  function presetGlyph(x) {
    window.AgentCustom[`preset-${x.key}`] = { name: x.name, color: x.color, preset: x.key };
    return glyph(`preset-${x.key}`);
  }

  function openAddAgent(edit) {
    if (webId) api.webShow(null);
    addEditing = edit || null;
    addPreset = null;
    $("addagent").hidden = false;
    $("add-err").hidden = true;
    if (addEditing) showAddForm(null);
    else renderPresets();
  }

  function renderPresets() {
    $("add-title").textContent = "Pridať agenta";
    $("add-pick").hidden = false;
    $("add-form").hidden = true;
    const used = new Set(S.providers.filter((p) => p.custom).map((p) => p.name.toLowerCase()));
    const grid = $("preset-grid");
    grid.replaceChildren();
    for (const x of S.presets) {
      const how = [x.web && "Web", x.api && "API"].filter(Boolean).join(" · ");
      const added = used.has(x.name.toLowerCase());
      grid.append(
        el("button", { class: "preset", type: "button", disabled: added, title: added ? "Už pridaný" : `Pridať ${x.name}`, onclick: () => showAddForm(x) },
          presetGlyph(x),
          el("span", { class: "pt" }, el("b", {}, x.name), el("span", {}, added ? "pridaný" : `${x.vendor} · ${how}`)),
        ),
      );
    }
    grid.append(
      el("button", { class: "preset own", type: "button", onclick: () => showAddForm({ key: "", name: "", own: true }) },
        el("span", { class: "g", html: '<svg class="glyph" viewBox="-100 -100 200 200"><circle r="88" fill="none" stroke="currentColor" stroke-width="10" stroke-dasharray="18 14"/><path d="M0 -42V42M-42 0H42" stroke="currentColor" stroke-width="14" stroke-linecap="round"/></svg>' }),
        el("span", { class: "pt" }, el("b", {}, "Vlastný"), el("span", {}, "ľubovoľná adresa")),
      ),
    );
  }

  function showAddForm(preset) {
    addPreset = preset && preset.key ? preset.key : null;
    $("add-pick").hidden = true;
    $("add-form").hidden = false;
    $("add-err").hidden = true;
    const src = addEditing
      ? { name: addEditing.name, web: addEditing.webUrl, api: addEditing.apiUrl, model: addEditing.customModel }
      : preset && preset.key
        ? S.presets.find((x) => x.key === preset.key) || { name: preset.name }
        : { name: "", web: "", api: "", model: "" };
    $("add-title").textContent = addEditing ? `Upraviť – ${addEditing.name}` : preset && preset.key ? `Pridať ${preset.name}` : "Vlastný agent";
    $("add-name").value = src.name || "";
    $("add-web").value = src.web || "";
    $("add-api").value = src.api || "";
    $("add-model").value = src.model || "";
    $("add-ready").hidden = !(preset && preset.key) || Boolean(addEditing);
    $("add-back").textContent = addEditing ? "Zrušiť" : "Späť";
    $("add-save").textContent = addEditing ? "Uložiť" : "Pridať";
    setTimeout(() => $("add-name").focus());
  }

  function closeAddAgent() {
    $("addagent").hidden = true;
    addEditing = null;
    if (sidePage === "settings") renderSettings();
    afterSheetClosed();
  }

  $("add-agent").addEventListener("click", () => openAddAgent());
  $("setup-add").addEventListener("click", () => openAddAgent());
  $("add-back").addEventListener("click", () => (addEditing ? closeAddAgent() : renderPresets()));
  $("addagent").querySelector("[data-close]").addEventListener("click", closeAddAgent);
  $("addagent").addEventListener("mousedown", (e) => {
    if (e.target === $("addagent")) closeAddAgent();
  });
  $("add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("add-save");
    btn.disabled = true;
    try {
      const data = { name: $("add-name").value, web: $("add-web").value, api: $("add-api").value, model: $("add-model").value };
      if (addEditing) data.id = addEditing.id;
      else if (addPreset) data.preset = addPreset;
      const res = await api.saveCustom(data);
      const wasEdit = Boolean(addEditing);
      applyState(res.state);
      closeAddAgent();
      const p = providerOf(res.id);
      toast(wasEdit ? `${p.name} uložený` : p.mode === "api" ? `${p.name} pridaný – vlož API kľúč` : `${p.name} pridaný`);
    } catch (err) {
      $("add-err").textContent = String((err && err.message) || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
      $("add-err").hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- útrata ----------

  function budgetClass(total, budget) {
    if (!budget) return "";
    return total >= budget ? "over" : total >= budget * 0.8 ? "warn" : "";
  }

  // ---------- tokeny ----------
  // Počet tokenov aktuálneho promptu (systémový prompt + rozhovor + rozpísaný text + prílohy)
  // pre každého agenta s API kľúčom a voľné miesto v kontextovom okne jeho modelu.

  let tokRows = [];
  let tokSeq = 0;
  let tokTimer = null;
  let tokSig = "";

  const fmtTok = (n) => {
    if (!Number.isFinite(n)) return "–";
    if (n < 1000) return String(n);
    if (n < 1e6) return `${nf(n / 1000, n < 10000 ? 1 : 0)}k`;
    return `${nf(n / 1e6, n < 1e7 ? 2 : 1)}M`;
  };
  const fmtFull = (n) => (Number.isFinite(n) ? n.toLocaleString("sk-SK") : "–");

  function scheduleTokens(delay = 700) {
    if (!S) return;
    const sig = JSON.stringify([
      current && current.id,
      current && current.messages ? current.messages.length : 0,
      isRunning,
      input.value,
      attached.filter((a) => !a.loading).map((a) => a.id),
      enabledProviders().map((p) => `${p.id}:${p.model || ""}`),
      S.system,
    ]);
    if (sig === tokSig) return;
    tokSig = sig;
    clearTimeout(tokTimer);
    tokTimer = setTimeout(countTokensNow, delay);
  }

  async function countTokensNow() {
    const seq = ++tokSeq;
    if (!enabledProviders().length) {
      tokRows = [];
      renderTokens();
      return;
    }
    let rows;
    try {
      rows = await api.countTokens({
        convId: current && current.id,
        text: input.value,
        attachments: attached.filter((a) => !a.loading).map((a) => a.id),
      });
    } catch {
      return;
    }
    if (seq !== tokSeq) return;
    tokRows = rows || [];
    renderTokens();
  }

  // Riadok, ktorý sa ukáže v bočnom paneli: aktívny agent, pri porovnávaní ten najplnší.
  function tokMain() {
    if (!tokRows.length) return null;
    if (!apiAll()) return tokRows.find((r) => r.id === activeProvider()) || tokRows[0];
    const frac = (r) => (r.limit ? r.tokens / r.limit : 0);
    return tokRows.slice().sort((a, b) => frac(b) - frac(a) || b.tokens - a.tokens)[0];
  }

  function levelOf(r) {
    if (!r) return "";
    if (r.rate && r.tokens > r.rate.remaining) return "over";
    if (!r.limit) return "";
    const f = r.tokens / r.limit;
    return f >= 0.95 ? "over" : f >= 0.75 ? "warn" : "";
  }

  function renderTokens() {
    const b = $("tokens");
    if (!b) return;
    const r = tokMain();
    const bar = $("tok-bar");
    b.classList.remove("warn", "over");
    if (!r) {
      $("tok-val").textContent = "";
      bar.hidden = true;
      b.title = enabledProviders().length ? "Tokeny" : "Tokeny – počítajú sa pre agentov s API kľúčom";
    } else {
      const shown = r.prompt || r.tokens;
      $("tok-val").textContent = r.limit ? `${r.exact ? "" : "≈"}${fmtTok(r.tokens)} / ${fmtTok(r.limit)}` : `${r.exact ? "" : "≈"}${fmtTok(shown)}`;
      bar.hidden = !r.limit;
      if (r.limit) bar.firstElementChild.style.width = `${Math.min(100, Math.max(r.tokens ? 1 : 0, (r.tokens / r.limit) * 100))}%`;
      const lv = levelOf(r);
      if (lv) b.classList.add(lv);
      b.title = tokRows
        .map((x) => `${x.name}: ${x.exact ? "" : "≈"}${fmtFull(x.tokens)} tokenov${x.prompt ? ` (prompt ${fmtFull(x.prompt)})` : ""}${x.limit ? `, zostáva ${fmtFull(x.remaining)} z ${fmtFull(x.limit)}` : ""}${x.rate ? `, limit za minútu ${fmtFull(x.rate.remaining)}` : ""}`)
        .join("\n");
    }
    if (sidePage === "usage") renderTokenTable();
  }

  function meterOf(pct, title) {
    const fill = el("i");
    fill.style.width = `${pct}%`;
    return el("i", { class: "tok-meter", title }, fill);
  }

  // limit tokenov za minútu u poskytovateľa (z poslednej odpovede); Gemini ho neposiela
  // po čase obnovenia sa limit u poskytovateľa vráti na plnú hodnotu
  function liveRate(r) {
    const rt = r.rate;
    if (rt && rt.resetAt && Date.now() >= rt.resetAt && rt.limit) return { ...rt, remaining: rt.limit, resetAt: null };
    return rt;
  }
  setInterval(() => {
    if (!tokRows.some((r) => r.rate && r.rate.resetAt)) return;
    for (const r of tokRows) r.rate = liveRate(r);
    renderTokens();
  }, 5000);

  function rateLine(r) {
    const rt = liveRate(r);
    if (!rt) return el("div", { class: "tok-rate small" }, r.id === "gemini" ? "Limit za minútu Gemini neoznamuje." : "Limit za minútu sa ukáže po prvej odpovedi.");
    const secs = rt.resetAt ? Math.max(0, Math.ceil((rt.resetAt - Date.now()) / 1000)) : 0;
    const wait = secs ? ` · obnoví sa o ${secs < 90 ? `${secs} s` : `${Math.ceil(secs / 60)} min`}` : "";
    const over = r.tokens > rt.remaining;
    return el(
      "div",
      { class: `tok-rate small${over ? " over" : ""}` },
      `Limit u poskytovateľa: ${fmtFull(rt.remaining)}${rt.limit ? ` z ${fmtFull(rt.limit)}` : ""} tokenov/min${wait}`,
      over ? el("div", {}, "Prompt je väčší než zostávajúci limit – počkaj na obnovenie, inak API odpovie chybou 429.") : "",
    );
  }

  function renderTokenTable() {
    const box = $("tok-table");
    if (!box) return;
    box.replaceChildren();
    if (!tokRows.length) {
      box.append(el("div", { class: "empty-list" }, enabledProviders().length ? "Počítam…" : "Žiadny agent nemá API kľúč. Tokeny sa počítajú len pri rozhovoroch cez API."));
      return;
    }
    for (const r of tokRows) {
      const lv = levelOf(r);
      const pct = r.limit ? Math.min(100, (r.tokens / r.limit) * 100) : 0;
      const approx = r.exact ? "" : "≈";
      box.append(
        el(
          "div",
          { class: `tok-row ${lv}`.trim() },
          el("div", { class: "tok-name" }, glyph(r.id), el("b", {}, r.name), el("span", { class: "small" }, r.model || "bez modelu")),
          el(
            "div",
            { class: "tok-nums" },
            el("span", {}, "Prompt ", el("b", {}, `${approx}${fmtFull(r.prompt)}`)),
            el("span", {}, "Spolu ", el("b", {}, `${approx}${fmtFull(r.tokens)}`)),
            el("span", {}, "Zostáva ", el("b", {}, r.limit ? `${approx}${fmtFull(r.remaining)}` : "neznáme")),
          ),
          r.limit ? meterOf(pct, `${nf(pct, 1)} % z ${fmtFull(r.limit)} tokenov`) : "",
          rateLine(r),
        ),
      );
    }
  }

  let spendMonth = null;
  let spendSeq = 0;
  const openPrice = new Set();

  const MONTHS = ["január", "február", "marec", "apríl", "máj", "jún", "júl", "august", "september", "október", "november", "december"];
  const monthLabel = (k) => `${MONTHS[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`;

  async function renderSpend() {
    const seq = ++spendSeq;
    const d = await api.getUsage(spendMonth);
    if (seq !== spendSeq) return;
    spendMonth = d.month;

    const sel = $("sp-month");
    sel.replaceChildren(...d.months.map((m) => el("option", { value: m, selected: m === d.month }, monthLabel(m))));
    $("sp-total").textContent = money(d.total);
    const requests = d.models.reduce((a, m) => a + m.requests, 0);
    $("sp-sub").textContent =
      `${monthLabel(d.month)} · ${requests} ${requests === 1 ? "odpoveď" : requests >= 2 && requests <= 4 ? "odpovede" : "odpovedí"}` +
      (d.saved >= 0.005 ? ` · vyrovnávacia pamäť ušetrila ${money(d.saved)}` : "");

    // limit
    const bar = $("sp-budget-bar");
    bar.className = `budget-bar ${budgetClass(d.total, d.budget)}`;
    bar.firstElementChild.style.width = d.budget ? `${Math.min(100, (d.total / d.budget) * 100)}%` : "0";
    if (document.activeElement !== $("sp-budget")) $("sp-budget").value = d.budget ? nf(d.budget, 2) : "";

    // dni v mesiaci
    const [y, mo] = d.month.split("-").map(Number);
    const count = new Date(y, mo, 0).getDate();
    const vals = [];
    for (let i = 1; i <= count; i++) vals.push(d.days[`${d.month}-${String(i).padStart(2, "0")}`] || 0);
    const max = Math.max(...vals, 0.0001);
    const now = new Date();
    const today = now.getFullYear() === y && now.getMonth() + 1 === mo ? now.getDate() : 0;
    $("sp-days").replaceChildren(
      ...vals.map((v, i) =>
        el("i", { class: `${v ? "" : "zero"}${i + 1 === today ? " today" : ""}`, style: `height:${v ? Math.max(4, (v / max) * 100) : 3}%`, title: `${i + 1}. ${MONTHS[mo - 1].slice(0, 3)}: ${money(v, true)}` }),
      ),
    );

    // modely
    const box = $("sp-models");
    box.replaceChildren();
    if (!d.models.length) box.append(el("div", { class: "empty-list" }, "Tento mesiac zatiaľ žiadna spotreba"));
    for (const m of d.models) {
      const det = el(
        "div",
        { class: "mdet" },
        el("span", {}, `${m.requests}× · vstup ${tokens(m.input + m.cacheWrite)}`),
        m.cacheRead ? el("span", {}, `z pamäte ${tokens(m.cacheRead)}`) : null,
        el("span", {}, `výstup ${tokens(m.output)}`),
        m.price ? el("span", {}, `${nf(m.price.in, 2)} / ${nf(m.price.out, 2)} $ za 1M${m.price.custom ? " (vlastná)" : ""}`) : null,
      );
      const editable = m.provider !== "claude" || (m.price && m.price.custom) || !m.price;
      if (editable && !openPrice.has(m.model)) {
        det.append(
          el("button", { class: "link", type: "button", onclick: () => { openPrice.add(m.model); renderSpend(); } }, m.price ? "Upraviť cenu" : "Zadať cenu"),
        );
      }
      const row = el(
        "div",
        { class: "mrow" },
        glyph(m.provider),
        el("span", { class: "mname", title: m.model }, m.model),
        el("span", { class: "mcost" }, m.priced ? money(m.cost) : "—"),
        det,
      );
      if (openPrice.has(m.model)) {
        const pin = el("input", { class: "text", inputmode: "decimal", placeholder: "vstup", value: m.price ? nf(m.price.in, 2) : "" });
        const pout = el("input", { class: "text", inputmode: "decimal", placeholder: "výstup", value: m.price ? nf(m.price.out, 2) : "" });
        const pc = el("input", { class: "text", inputmode: "decimal", placeholder: "z pamäte", value: m.price && m.price.custom && m.price.cacheRead !== m.price.in ? nf(m.price.cacheRead, 2) : "" });
        const save = el("button", { class: "btn small primary", type: "button" }, "Uložiť");
        save.addEventListener("click", async () => {
          try {
            await api.setPrice(m.model, { in: pin.value, out: pout.value, cacheRead: pc.value });
            openPrice.delete(m.model);
            renderSpend();
          } catch (err) {
            toast(cleanError(err));
          }
        });
        const edit = el("div", { class: "price-edit" }, "USD za 1M tokenov:", pin, pout, pc, save);
        if (m.price && m.price.custom) {
          edit.append(el("button", { class: "link", type: "button", onclick: async () => { await api.setPrice(m.model, null); openPrice.delete(m.model); renderSpend(); } }, "Zrušiť vlastnú cenu"));
        }
        edit.append(el("button", { class: "link", type: "button", onclick: () => { openPrice.delete(m.model); renderSpend(); } }, "Zavrieť"));
        const prov = providerOf(m.provider);
        const priceUrl = { chatgpt: "https://openai.com/api/pricing/", grok: "https://docs.x.ai/docs/models", gemini: "https://ai.google.dev/gemini-api/docs/pricing" }[m.provider];
        if (priceUrl) edit.append(el("button", { class: "link", type: "button", onclick: () => api.openExternal(priceUrl) }, `Cenník ${prov ? prov.vendor : ""} ↗`));
        row.append(edit);
      }
      box.append(row);
    }
  }

  $("sp-month").addEventListener("change", (e) => {
    spendMonth = e.target.value;
    renderSpend();
  });
  const saveBudget = async () => {
    const raw = $("sp-budget").value.trim().replace(/\s/g, "").replace(",", ".");
    const v = raw === "" ? 0 : Number(raw);
    if (!Number.isFinite(v) || v < 0) {
      toast("Limit zadaj ako číslo, napr. 20");
      return;
    }
    applyState(await api.setSettings({ budget: v }));
    toast(v ? `Mesačný limit: ${money(v)}` : "Limit vypnutý");
  };
  $("sp-budget").addEventListener("keydown", (e) => e.key === "Enter" && $("sp-budget").blur());
  $("sp-budget").addEventListener("change", saveBudget);
  $("sp-clear").addEventListener("click", async () => {
    if (await api.clearUsage()) renderSpend();
  });
  api.onUsageAlert(({ level, total, budget }) => {
    toast(
      level >= 100
        ? `Prekročil si mesačný limit: ${money(total)} z ${money(budget)}`
        : `Útrata dosiahla 80 % limitu: ${money(total)} z ${money(budget)}`,
      7000,
    );
  });

  $("settings-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    settingsTab = b.dataset.tab;
    renderSettings();
  });
  for (const b of document.querySelectorAll(".side-btn[data-page]")) b.addEventListener("click", () => togglePage(b.dataset.page));
  for (const b of document.querySelectorAll(".page-close")) b.addEventListener("click", () => closePage(true));


  const segHandler = (id, key, map = (v) => v) =>
    $(id).addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      if (b) applyState(await api.setSettings({ [key]: map(b.dataset.v) }));
    });
  segHandler("effort", "effort");
  segHandler("send-key", "sendKey");
  segHandler("appearance", "appearance");
  segHandler("font-size", "fontSize", Number);

  let systemTimer = null;
  $("system").addEventListener("input", () => {
    clearTimeout(systemTimer);
    systemTimer = setTimeout(() => api.setSettings({ system: $("system").value }).then((s) => (S = s)), 400);
  });

  $("export").addEventListener("click", async () => {
    if (await api.exportData()) toast("Rozhovory exportované");
  });
  $("open-data").addEventListener("click", () => api.openData());
  $("start-agent").addEventListener("change", async () => applyState(await api.setSettings({ startAgent: $("start-agent").value })));
  $("web-clear").addEventListener("click", async () => {
    if (await api.webClear()) toast("Odhlásené z webových verzií");
  });

  $("clear").addEventListener("click", async () => {
    if (await api.clearData()) {
      await refreshConvs();
      newConv();
      toast("Rozhovory vymazané");
    }
  });
  $("check-updates").addEventListener("click", () => api.checkUpdates());

  // ---------- posledné rozhovory z webových verzií (a úlohy Claude Code) ----------

  let webHist = [];
  let histOpen = true;
  let histAgent = "all"; // filter: "all", "code" alebo id agenta
  try {
    histOpen = localStorage.getItem("histOpen") !== "0";
    histAgent = localStorage.getItem("histAgent") || "all";
  } catch {
    /* nič */
  }
  const remember = (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* nič */
    }
  };

  function ago(ts) {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return "teraz";
    if (m < 60) return `${m} min`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} h`;
    const d = Math.round(h / 24);
    return d < 7 ? `${d} d` : new Date(ts).toLocaleDateString("sk-SK", { day: "numeric", month: "numeric" });
  }

  async function openHist(item) {
    const p = providerOf(item.agent);
    if (!p || !p.canWeb) return toast("Tento agent už nie je dostupný cez web.");
    if (!p.on) applyState(await api.setProvider(p.id, { on: true }));
    if (p.mode !== "web") applyState(await api.setProvider(p.id, { mode: "web" }));
    await showWeb(p.id, item.url, isFav("web", item.url));
  }

  function renderHist() {
    const box = $("web-hist");
    const known = webHist.filter((x) => providerOf(x.agent));
    box.hidden = !known.length;
    if (box.hidden) return;
    $("hist-toggle").setAttribute("aria-expanded", String(histOpen));
    // filter: Všetko · Code · agenti, ktorí majú záznamy
    const agents = [...new Set(known.map((x) => x.agent))];
    const hasCode = known.some((x) => x.kind === "code");
    const opts = [["all", "Všetko"], ...(hasCode ? [["code", "Code"]] : []), ...(agents.length > 1 ? agents.map((a) => [a, nameOf(a)]) : [])];
    if (!opts.some(([v]) => v === histAgent)) histAgent = "all";
    const fbox = $("hist-filter");
    fbox.hidden = !histOpen || opts.length < 2;
    fbox.replaceChildren(
      ...opts.map(([v, label]) =>
        el("button", { type: "button", "aria-pressed": String(v === histAgent), title: label, onclick: () => { histAgent = v; remember("histAgent", v); renderHist(); } }, v === "all" || v === "code" ? label : glyph(v)),
      ),
    );
    const list = $("hist-list");
    list.hidden = !histOpen;
    list.replaceChildren();
    const q = filter.trim().toLowerCase();
    const items = known.filter((x) => (histAgent === "all" ? true : histAgent === "code" ? x.kind === "code" : x.agent === histAgent) && (!q || (x.title || "").toLowerCase().includes(q)));
    if (!items.length) list.append(el("li", { class: "code-empty" }, q ? "Nič sa nenašlo" : "Zatiaľ nič"));
    for (const x of items) {
      const title = x.title || (x.kind === "code" ? "Úloha Claude Code" : "Rozhovor bez názvu");
      list.append(
        el(
          "li",
          {},
          el(
            "button",
            { type: "button", class: "code-item", title: `${nameOf(x.agent)}${x.kind === "code" ? " Code" : ""} · ${title}\n${x.url}`, onclick: () => openHist(x) },
            glyph(x.agent),
            el("span", { class: "t" }, title),
            x.kind === "code" ? el("span", { class: "tag" }, "Code") : null,
            el("span", { class: "when" }, ago(x.at)),
          ),
          favButton(isFav("web", x.url), () => toggleFav({ kind: "web", url: x.url, agent: x.agent, code: x.kind === "code", title }), "rozhovor"),
          el("button", { type: "button", class: "code-del", title: "Odstrániť zo zoznamu", "aria-label": "Odstrániť zo zoznamu", onclick: async () => { webHist = await api.removeWebHistory(x.key); renderHist(); } }, icon("trash")),
        ),
      );
    }
  }

  // ---------- obľúbené: pripnuté prompty a rozhovory ----------

  try {
    favOpen = localStorage.getItem("favOpen") !== "0";
  } catch {
    /* nič */
  }
  const favKey = (f) => (f.kind === "prompt" ? f.text : f.kind === "conv" ? f.conv : f.url);
  function isFav(kind, value) {
    return favs.some((f) => f.kind === kind && favKey(f) === value);
  }
  function promptStar(text) {
    const b = favButton(isFav("prompt", text), () => toggleFav({ kind: "prompt", text }), "prompt", true);
    promptStars.set(b, text);
    return b;
  }
  function favButton(on, onToggle, what, mini) {
    const label = on ? "Odopnúť z obľúbených" : `Pripnúť ${what} do obľúbených`;
    return el("button", { type: "button", class: `fav-btn${mini ? " mini" : ""}${on ? " on" : ""}`, title: label, "aria-label": label, "aria-pressed": String(on), onclick: (e) => { e.stopPropagation(); onToggle(); } }, icon(on ? "starOn" : "star"));
  }
  function renderAllFavs() {
    renderFavs();
    renderConvs();
    renderHist();
    for (const [b, text] of promptStars) {
      if (!b.isConnected) { promptStars.delete(b); continue; }
      const on = isFav("prompt", text);
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
      b.title = on ? "Odopnúť z obľúbených" : "Pripnúť prompt do obľúbených";
      b.setAttribute("aria-label", b.title);
      b.firstChild.innerHTML = ICONS[on ? "starOn" : "star"];
    }
    updateFavPrompt();
  }
  async function saveFavs(list) {
    favs = await api.saveFavorites(list);
    renderAllFavs();
  }
  function toggleFav(item) {
    const key = favKey(item);
    if (isFav(item.kind, key)) {
      saveFavs(favs.filter((f) => !(f.kind === item.kind && favKey(f) === key)));
      toast("Odopnuté z obľúbených");
    } else {
      if (!favOpen) { favOpen = true; remember("favOpen", "1"); }
      saveFavs([{ ...item, at: Date.now() }, ...favs]);
      toast(item.kind === "prompt" ? "Prompt pripnutý do obľúbených" : "Pripnuté do obľúbených");
    }
  }
  function favTitle(f) {
    if (f.title) return f.title;
    if (f.kind === "prompt") return f.text.trim().split("\n")[0].slice(0, 120);
    if (f.kind === "conv") {
      const c = convs.find((x) => x.id === f.conv);
      return c ? c.title : "Rozhovor";
    }
    return f.code ? "Úloha Claude Code" : "Rozhovor na webe";
  }

  // Pripnutý prompt: v API okne sa vloží do poľa na písanie, na webe priamo do stránky agenta.
  async function usePrompt(text) {
    if (webId) {
      const ok = await api.webInsert({ id: webId, text });
      if (ok) return toast(`Prompt vložený do ${nameOf(webId)} – odošli ho na stránke`);
      return copy(text).then(() => toast("Pole na písanie sa nenašlo – prompt je skopírovaný, vlož ho ⌘V"));
    }
    const cur = input.value.trim();
    input.value = cur ? `${input.value.replace(/\s+$/, "")}\n\n${text}` : text;
    autosize();
    updateSendButton();
    updateFavPrompt();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  async function openFav(f) {
    if (f.kind === "prompt") return usePrompt(f.text);
    if (f.kind === "conv") {
      if (!convs.some((c) => c.id === f.conv)) return toast("Tento rozhovor už neexistuje");
      if (webId) showChat();
      return openConv(f.conv);
    }
    return openHist({ agent: f.agent, url: f.url });
  }

  function startFavRename(li, f) {
    const t = li.querySelector(".t");
    const inp = el("input", { value: favTitle(f), "aria-label": "Názov v obľúbených" });
    t.replaceWith(inp);
    inp.focus();
    inp.select();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      if (save) saveFavs(favs.map((x) => (x.id === f.id ? { ...x, title: inp.value.trim() } : x)));
      else renderFavs();
    };
    inp.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") finish(true);
      if (e.key === "Escape") finish(false);
    });
    inp.addEventListener("blur", () => finish(true));
  }

  let favDrag = null;
  function renderFavs() {
    const box = $("favs");
    box.hidden = !favs.length;
    if (box.hidden) return;
    $("fav-toggle").setAttribute("aria-expanded", String(favOpen));
    $("fav-count").textContent = favs.length;
    const list = $("fav-list");
    list.hidden = !favOpen;
    list.replaceChildren();
    const q = filter.trim().toLowerCase();
    const items = favs.filter((f) => !q || favTitle(f).toLowerCase().includes(q) || (f.text || "").toLowerCase().includes(q));
    if (!items.length) list.append(el("li", { class: "code-empty" }, "Nič sa nenašlo"));
    for (const f of items) {
      const title = favTitle(f);
      const missing = (f.kind === "conv" && !convs.some((c) => c.id === f.conv)) || (f.kind === "web" && !providerOf(f.agent));
      const hint = f.kind === "prompt" ? `Prompt – kliknutím ho vložíš${webId ? ` do ${nameOf(webId)}` : " do poľa na písanie"}\n\n${f.text.slice(0, 600)}` : f.kind === "conv" ? `Rozhovor · ${title}` : `${nameOf(f.agent)}${f.code ? " Code" : ""} na webe · ${title}\n${f.url}`;
      const li = el(
        "li",
        { draggable: q ? null : "true", class: missing ? "missing" : null, "data-id": f.id },
        el(
          "button",
          { type: "button", class: "code-item", title: `${hint}\n\nDvojklik premenuje, ťahaním zmeníš poradie.`, onclick: () => openFav(f), ondblclick: (e) => { e.preventDefault(); startFavRename(li, f); } },
          f.kind === "prompt" ? el("span", { class: "g fav-prompt-ic" }, icon("prompt")) : glyph(f.agent || "claude"),
          el("span", { class: "t" }, title),
          f.kind === "web" && f.code ? el("span", { class: "tag" }, "Code") : f.kind === "web" ? el("span", { class: "tag web" }, "web") : null,
        ),
        el("button", { type: "button", class: "code-del", title: "Odopnúť z obľúbených", "aria-label": "Odopnúť z obľúbených", onclick: () => saveFavs(favs.filter((x) => x.id !== f.id)) }, icon("trash")),
      );
      li.addEventListener("dragstart", (e) => {
        favDrag = f.id;
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", f.kind === "prompt" ? f.text : f.url || title);
        li.classList.add("dragging");
      });
      li.addEventListener("dragend", () => {
        favDrag = null;
        li.classList.remove("dragging");
      });
      li.addEventListener("dragover", (e) => {
        if (!favDrag || favDrag === f.id) return;
        e.preventDefault();
        e.stopPropagation();
        const r = li.getBoundingClientRect();
        li.classList.toggle("drop-before", e.clientY < r.top + r.height / 2);
        li.classList.toggle("drop-after", e.clientY >= r.top + r.height / 2);
      });
      li.addEventListener("dragleave", () => li.classList.remove("drop-before", "drop-after"));
      li.addEventListener("drop", (e) => {
        if (!favDrag) return;
        e.preventDefault();
        e.stopPropagation();
        const after = li.classList.contains("drop-after");
        li.classList.remove("drop-before", "drop-after");
        const moving = favs.find((x) => x.id === favDrag);
        const rest = favs.filter((x) => x.id !== favDrag);
        const i = rest.findIndex((x) => x.id === f.id) + (after ? 1 : 0);
        rest.splice(i, 0, moving);
        saveFavs(rest);
      });
      list.append(li);
    }
  }

  function updateFavPrompt() {
    const b = $("fav-prompt");
    const text = input.value.trim();
    const on = Boolean(text) && isFav("prompt", input.value) ;
    b.disabled = !text;
    b.classList.toggle("on", on);
    b.innerHTML = ICONS[on ? "starOn" : "star"];
    b.title = on ? "Prompt je v obľúbených (klikni pre odopnutie)" : "Pripnúť prompt do obľúbených";
  }
  $("fav-prompt").addEventListener("click", () => {
    if (!input.value.trim()) return;
    toggleFav({ kind: "prompt", text: input.value });
  });
  input.addEventListener("input", updateFavPrompt);
  $("fav-toggle").addEventListener("click", () => {
    favOpen = !favOpen;
    remember("favOpen", favOpen ? "1" : "0");
    renderFavs();
  });
  api.getFavorites().then((list) => {
    favs = Array.isArray(list) ? list : [];
    renderAllFavs();
  });

  $("hist-toggle").addEventListener("click", () => {
    histOpen = !histOpen;
    remember("histOpen", histOpen ? "1" : "0");
    renderHist();
  });
  api.onWebHistory((list) => {
    webHist = Array.isArray(list) ? list : [];
    renderHist();
  });
  api.getWebHistory().then((list) => {
    webHist = Array.isArray(list) ? list : [];
    renderHist();
  });

  // ---------- skratky a príkazy ----------

  // Začalo sa sťahovať – krátke upozornenie; priebeh ukazuje tlačidlo Sťahovanie dole v paneli.
  document.addEventListener("downloads:started", () => {
    if (sidePage !== "downloads") toast(S && S.sidebar ? "Sťahuje sa – priebeh vidíš dole v bočnom paneli" : "Sťahuje sa – priebeh nájdeš v bočnom paneli (⌥⌘L)");
  });

  async function toggleSidebar() {
    // otvorená stránka (Nastavenia, Sťahovanie, Útrata) = otvorený panel → prepínač ho zavrie celý
    if (sidePage) return closePage(true);
    applyState(await api.setSettings({ sidebar: !S.sidebar }));
  }

  function runCommand(name) {
    if (name === "help") openHelp("start");
    else if (name === "shortcuts") openHelp("keys");
    else if (name === "trouble") openHelp("trouble");
    else if (name === "about") openAbout();
    else if (name === "new") newConv(true);
    else if (name === "downloads:toggle") togglePage("downloads");
    else if (name === "downloads:open") openPage("downloads");
    else if (name.startsWith("web:")) webId && api.webNav({ id: webId, action: name.slice(4) });
    else if (name === "settings") (sidePage === "settings" ? closePage() : openSettings());
    else if (name === "view:api") selectApi();
    else if (name === "stop") current && api.stop(current.id);
    else if (name === "toggle-sidebar") toggleSidebar();
    else if (name === "search") {
      if (!S.sidebar) toggleSidebar();
      $("search").focus();
    } else if (name.startsWith("provider:")) selectProvider(name.slice(9));
  }

  api.onCommand(runCommand);
  api.onFullscreen((on) => document.body.classList.toggle("fullscreen", on));
  $("new-chat").addEventListener("click", () => newConv(true));
  $("toggle-sidebar").addEventListener("click", toggleSidebar);
  $("search").addEventListener("input", (e) => {
    filter = e.target.value;
    renderConvs();
    renderHist();
    renderFavs();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("addagent").hidden) closeAddAgent();
      else if (!$("about").hidden) closeAbout();
      else if (!$("help").hidden) closeHelp();
      else if (sidePage) closePage();
      else if (isRunning && current) api.stop(current.id);
    }
  });
  window.addEventListener("resize", autosize);

  // ---------- štart ----------

  (async () => {
    applyState(await api.getState());
    api.onState(applyState);
    await refreshConvs();
    renderThread();
    if (!S.onboarded) openSetup();
    else if (!visibleProviders().length) openSettings("models");
    else startView();
  })();
})();
