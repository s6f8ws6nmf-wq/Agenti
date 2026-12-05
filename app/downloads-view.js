// Okno Sťahovanie – vykreslenie zoznamu
(() => {
  const list = document.getElementById("list");
  const empty = document.getElementById("empty");
  const rows = new Map();
  const api = window.downloads;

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

  function button(label, action, id, cls, title) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    if (cls) b.className = cls;
    if (title) b.title = title;
    b.addEventListener("click", () => api.action(id, action));
    return b;
  }

  function buildRow(d) {
    const li = document.createElement("li");
    li.innerHTML = '<div class="top"><div class="icon"></div><div class="text"><div class="name"></div><div class="meta"></div></div><div class="actions"></div></div><div class="bar"><div class="fill"></div></div>';
    const e = ext(d.filename);
    const icon = li.querySelector(".icon");
    icon.textContent = e || "súbor";
    if (kind(e)) icon.classList.add(kind(e));
    li.querySelector(".name").textContent = d.filename;
    li.querySelector(".name").title = d.filename;
    li.addEventListener("dblclick", () => {
      if (li.dataset.state === "completed") api.action(d.id, "open");
    });
    return li;
  }

  function update(li, d) {
    const meta = li.querySelector(".meta");
    const bar = li.querySelector(".bar");
    const fill = li.querySelector(".fill");
    const actions = li.querySelector(".actions");
    const known = d.total > 0;
    const pct = known ? Math.min(100, (d.received / d.total) * 100) : 0;
    const prev = li.dataset.state + (d.exists ? "" : "!");
    li.dataset.state = d.state;
    meta.className = "meta";
    bar.className = "bar";
    bar.hidden = false;

    if (d.state === "progressing" || d.state === "paused" || d.state === "stalled") {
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

    const now = d.state + (d.exists ? "" : "!");
    if (prev !== now || !actions.childElementCount) {
      actions.replaceChildren();
      if (d.state === "progressing") {
        actions.append(button("Pozastaviť", "pause", d.id), button("Zrušiť", "cancel", d.id));
      } else if (d.state === "paused" || d.state === "stalled") {
        actions.append(button("Pokračovať", "resume", d.id, "primary"), button("Zrušiť", "cancel", d.id));
      } else {
        if (d.state === "completed" && d.exists) actions.append(button("Otvoriť", "open", d.id), button("Vo Finderi", "reveal", d.id, "primary", "Zobraziť vo Finderi"));
        if (d.state !== "completed" && /^https:/i.test(d.url || "")) actions.append(button("Skúsiť znova", "retry", d.id, "primary"));
        actions.append(button("×", "remove", d.id, "x", "Odstrániť zo zoznamu"));
      }
    }
  }

  function render(items) {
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
    document.getElementById("clear").disabled = !items.some((d) => !["progressing", "paused", "stalled"].includes(d.state));
  }

  document.getElementById("clear").addEventListener("click", () => api.action(0, "clear"));
  document.getElementById("folder").addEventListener("click", () => api.action(0, "folder"));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || (e.metaKey && e.key.toLowerCase() === "w")) window.close();
  });
  api.get().then(render);
  api.onChange(render);
})();
