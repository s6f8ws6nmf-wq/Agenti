// Sťahovanie v ľavom bočnom paneli (nad Nastaveniami). Zoznam sa rozbalí sám, keď sa
// začne sťahovať súbor zo stránky agenta; po dokončení sa o 10 s zbalí, ak si naň
// medzitým neklikol. Ručne: tlačidlo Sťahovanie dole v paneli, ⌥⌘L alebo Esc.
(() => {
  const api = window.agenti;
  const $ = (id) => document.getElementById(id);
  const panel = $("dlpanel");
  const list = $("dl-list");
  const empty = $("dl-empty");
  const rows = new Map();
  let items = [];
  let summary = { count: 0, active: 0, progress: 0 };
  let autoOpened = false;
  let touched = false;
  let hideTimer = null;
  const ACTIVE = ["progressing", "paused", "stalled"];

  // ---------- formát ----------

  function size(bytes) {
    if (!bytes || bytes < 0) return "0 B";
    const units = ["B", "kB", "MB", "GB", "TB"];
    let i = 0;
    let n = bytes;
    while (n >= 1000 && i < units.length - 1) {
      n /= 1000;
      i += 1;
    }
    const digits = i === 0 || n >= 100 ? 0 : 1;
    return `${n.toLocaleString("sk-SK", { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${units[i]}`;
  }
  function eta(seconds) {
    if (!isFinite(seconds) || seconds <= 0) return "";
    if (seconds < 60) return `ešte ${Math.ceil(seconds)} s`;
    const m = Math.floor(seconds / 60);
    return m < 60 ? `ešte ${m} min` : `ešte ${Math.floor(m / 60)} h ${m % 60} min`;
  }
  const ext = (name) => {
    const m = /\.([a-z0-9]{1,5})$/i.exec(name || "");
    return m ? m[1].toLowerCase() : "";
  };
  const kind = (e) => (e === "pdf" ? "pdf" : /^(png|jpe?g|gif|webp|heic|svg)$/.test(e) ? "img" : /^(zip|gz|tgz|rar|7z|dmg)$/.test(e) ? "zip" : "");

  // ---------- zoznam ----------

  function button(label, action, id, cls, title) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.className = `dl-act${cls ? ` ${cls}` : ""}`;
    if (title) b.title = title;
    b.addEventListener("click", () => api.downloadAction(id, action));
    return b;
  }

  function buildRow(d) {
    const li = document.createElement("li");
    li.innerHTML =
      '<div class="dl-top"><div class="dl-icon"></div><div class="dl-text"><div class="dl-name"></div><div class="dl-meta"></div></div></div><div class="dl-bar"><div class="dl-fill"></div></div><div class="dl-actions"></div>';
    const e = ext(d.filename);
    const icon = li.querySelector(".dl-icon");
    icon.textContent = e || "súbor";
    if (kind(e)) icon.classList.add(kind(e));
    li.querySelector(".dl-name").textContent = d.filename;
    li.querySelector(".dl-name").title = d.filename;
    li.addEventListener("dblclick", () => {
      if (li.dataset.state === "completed") api.downloadAction(d.id, "open");
    });
    return li;
  }

  function update(li, d) {
    const meta = li.querySelector(".dl-meta");
    const bar = li.querySelector(".dl-bar");
    const fill = li.querySelector(".dl-fill");
    const actions = li.querySelector(".dl-actions");
    const known = d.total > 0;
    const pct = known ? Math.min(100, (d.received / d.total) * 100) : 0;
    const prev = li.dataset.key;
    const key = d.state + (d.exists ? "" : "!");
    li.dataset.state = d.state;
    li.dataset.key = key;
    meta.className = "dl-meta";
    bar.className = "dl-bar";
    bar.hidden = false;

    if (ACTIVE.includes(d.state)) {
      let parts = [];
      if (known) parts.push(`${Math.floor(pct)} %`, `${size(d.received)} z ${size(d.total)}`);
      else parts.push(`${size(d.received)} stiahnuté`);
      if (d.state === "paused") parts.push("pozastavené");
      else if (d.state === "stalled") parts.push("spojenie prerušené");
      else {
        if (d.speed > 0) parts.push(`${size(d.speed)}/s`);
        if (known && d.speed > 0) parts.push(eta((d.total - d.received) / d.speed));
        if (!d.received) parts = ["Pripravuje sa…"];
      }
      meta.textContent = parts.filter(Boolean).join(" · ");
      if (!known) bar.classList.add("indeterminate");
      if (d.state !== "progressing") bar.classList.add("paused");
      fill.style.width = known ? `${pct}%` : "";
    } else if (d.state === "completed") {
      meta.textContent = d.exists ? `Hotovo · ${size(d.total || d.received)}` : "Súbor bol presunutý alebo vymazaný";
      if (d.exists) meta.classList.add("done");
      bar.hidden = true;
    } else if (d.state === "cancelled") {
      meta.textContent = "Zrušené";
      bar.hidden = true;
    } else {
      meta.textContent = "Sťahovanie zlyhalo";
      meta.classList.add("bad");
      bar.hidden = true;
    }

    if (prev !== key) {
      actions.replaceChildren();
      if (d.state === "progressing") {
        actions.append(button("Pozastaviť", "pause", d.id), button("Zrušiť", "cancel", d.id));
      } else if (d.state === "paused" || d.state === "stalled") {
        actions.append(button("Pokračovať", "resume", d.id, "primary"), button("Zrušiť", "cancel", d.id));
      } else {
        if (d.state === "completed" && d.exists) actions.append(button("Otvoriť", "open", d.id), button("Vo Finderi", "reveal", d.id, "primary", "Zobraziť vo Finderi"));
        if (d.state !== "completed" && /^https:/i.test(d.url || "")) actions.append(button("Skúsiť znova", "retry", d.id, "primary"));
        actions.append(button("Odstrániť", "remove", d.id, "quiet", "Odstrániť zo zoznamu (súbor ostane)"));
      }
      actions.hidden = !actions.childElementCount;
    }
  }

  function renderList() {
    const ids = new Set(items.map((d) => d.id));
    for (const [id, li] of rows) {
      if (!ids.has(id)) {
        li.remove();
        rows.delete(id);
      }
    }
    items.forEach((d, index) => {
      let li = rows.get(d.id);
      if (!li) {
        li = buildRow(d);
        rows.set(d.id, li);
      }
      if (list.children[index] !== li) list.insertBefore(li, list.children[index] || null);
      update(li, d);
    });
    empty.hidden = items.length > 0;
    $("dl-clear").disabled = !items.some((d) => !ACTIVE.includes(d.state));
  }

  // tlačidlo hore v okne (krúžok priebehu)
  function renderButton() {
    const b = $("open-downloads");
    b.classList.toggle("active", summary.active > 0);
    const count = $("dl-count");
    count.hidden = !summary.active;
    count.textContent = summary.progress > 0 ? `${Math.round(summary.progress * 100)} %` : String(summary.active);
    b.classList.toggle("indeterminate", summary.progress < 0);
    b.setAttribute("aria-pressed", String(isOpen()));
    b.querySelector(".dl-progress").setAttribute("stroke-dasharray", `${Math.round(Math.max(0, summary.progress) * 100)} 100`);
    const n = summary.active;
    b.title = n ? `Sťahovanie – ${n} ${n === 1 ? "súbor" : n < 5 ? "súbory" : "súborov"} (⌥⌘L)` : "Sťahovanie (⌥⌘L)";
  }

  // ---------- otvorenie / skrytie ----------

  const isOpen = () => !document.body.classList.contains("no-dlpanel");

  function setOpen(open, auto = false) {
    clearTimeout(hideTimer);
    if (open && !isOpen()) {
      autoOpened = auto;
      touched = false;
    }
    if (!open) autoOpened = false;
    // panel je v ľavom bočnom paneli – musí byť viditeľný (a nie v režime Nastavení)
    if (open) document.dispatchEvent(new CustomEvent("dlpanel:open"));
    document.body.classList.toggle("no-dlpanel", !open);
    panel.setAttribute("aria-hidden", String(!open));
    renderButton();
    scheduleHide();
  }

  // Panel, ktorý sa otvoril sám a nikto naň neklikol, sa po dokončení skryje.
  function scheduleHide() {
    clearTimeout(hideTimer);
    if (!isOpen() || !autoOpened || touched) return;
    if (items.some((d) => ACTIVE.includes(d.state) || (d.state === "interrupted" && !d.seen))) return;
    hideTimer = setTimeout(() => {
      if (autoOpened && !touched) setOpen(false);
    }, 10000);
  }

  panel.addEventListener("pointerdown", () => {
    touched = true;
    clearTimeout(hideTimer);
  });

  function apply(data) {
    if (!data) return;
    items = data.items || [];
    summary = data.summary || summary;
    renderList();
    renderButton();
    scheduleHide();
  }

  api.onDownloads(apply);
  api.onDownloadStarted(() => {
    if (!isOpen()) setOpen(true, true);
  });
  $("open-downloads").addEventListener("click", () => setOpen(!isOpen()));
  $("dl-close").addEventListener("click", () => setOpen(false));
  $("dl-clear").addEventListener("click", () => api.downloadAction(0, "clear"));
  $("dl-folder").addEventListener("click", () => api.downloadAction(0, "folder"));
  api.getDownloads().then(apply);

  window.DownloadsPanel = {
    isOpen,
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!isOpen()),
    refresh: renderButton,
  };
})();
