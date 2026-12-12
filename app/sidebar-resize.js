// Bočný panel s nastaviteľnou veľkosťou:
//  - ťahadlo na pravom okraji mení šírku panela (zvlášť pre zoznam rozhovorov a zvlášť
//    pre stránky Sťahovanie / Útrata / Nastavenia),
//  - ťahadlá medzi sekciami menia výšku sekcií Obľúbené a Na webe (Rozhovory zaberú zvyšok;
//    ak žiadne nie sú, zvyšok zaberie sekcia Na webe, prípadne Obľúbené).
// Dvojklik na ťahadlo vráti predvolenú veľkosť. Veľkosti sa pamätajú v tomto počítači.
(() => {
  const $ = (id) => document.getElementById(id);
  const side = $("sidebar");
  const root = document.documentElement;
  const LIMITS = { side: [200, 520, 260], page: [360, 760, 460] }; // min, max, predvolená
  const MIN_CONVS = 90; // Rozhovory musia ostať aspoň takto vysoké
  const MIN_SECTION = 70;

  const load = (k) => {
    try {
      const v = Number(localStorage.getItem(k));
      return Number.isFinite(v) && v > 0 ? v : 0;
    } catch {
      return 0;
    }
  };
  const save = (k, v) => {
    try {
      if (v) localStorage.setItem(k, String(Math.round(v)));
      else localStorage.removeItem(k);
    } catch {
      /* nič */
    }
  };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const pageMode = () => document.body.classList.contains("side-page-open");

  // ---------- šírka ----------

  const width = { side: load("sideWidth"), page: load("pageWidth") };
  function applyWidth() {
    const maxByWindow = Math.max(240, window.innerWidth - 360); // hlavnej ploche nechaj aspoň 360 px
    for (const k of ["side", "page"]) {
      const [lo, hi, def] = LIMITS[k];
      root.style.setProperty(`--${k}-w`, `${clamp(width[k] || def, lo, Math.min(hi, maxByWindow))}px`);
    }
  }

  const grip = document.createElement("div");
  grip.id = "side-resizer";
  grip.setAttribute("role", "separator");
  grip.setAttribute("aria-orientation", "vertical");
  grip.setAttribute("aria-label", "Šírka bočného panela");
  grip.tabIndex = 0;
  grip.title = "Ťahaním zmeníš šírku panela · dvojklik vráti pôvodnú";
  side.append(grip);

  function setWidth(px) {
    const k = pageMode() ? "page" : "side";
    const [lo, hi] = LIMITS[k];
    width[k] = clamp(px, lo, Math.min(hi, Math.max(240, window.innerWidth - 360)));
    applyWidth();
    save(k === "page" ? "pageWidth" : "sideWidth", width[k]);
  }

  // webová stránka je natívny panel nad oknom – počas ťahania ju nahradí jej snímka
  let shot = null;
  let freezing = null;
  function freezeWeb() {
    const host = $("webhost");
    if (!window.agenti || !window.agenti.webFreeze || !host || host.hidden) return;
    const w = host.getBoundingClientRect().width;
    freezing = window.agenti.webFreeze(true).then((url) => {
      if (!url || !document.body.classList.contains("side-resizing")) return;
      shot = document.createElement("img");
      shot.className = "web-shot";
      shot.alt = "";
      shot.src = url;
      shot.style.width = `${w}px`;
      host.append(shot);
    }).catch(() => {});
  }
  async function thawWeb() {
    if (!freezing) return;
    await freezing;
    freezing = null;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // nové rozmery už odoslané
    try {
      await window.agenti.webFreeze(false);
    } catch {
      /* nič */
    }
    if (shot) shot.remove();
    shot = null;
  }

  grip.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try {
      grip.setPointerCapture(e.pointerId);
    } catch {
      /* nič */
    }
    document.body.classList.add("side-resizing");
    freezeWeb();
    const left = side.getBoundingClientRect().left;
    // udalosti sa sledujú na celom okne – zachytenie myši sa môže stratiť pri skrytí webovej stránky
    const move = (ev) => {
      if (ev.buttons === 0) return; // falošný pohyb pri skrytí webovej stránky
      setWidth(ev.clientX - left);
    };
    const up = () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("blur", up);
      if (!document.body.classList.contains("side-resizing")) return;
      document.body.classList.remove("side-resizing");
      thawWeb();
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("blur", up);
  });
  grip.addEventListener("dblclick", () => {
    const k = pageMode() ? "page" : "side";
    width[k] = 0;
    save(k === "page" ? "pageWidth" : "sideWidth", 0);
    applyWidth();
  });
  grip.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setWidth(side.getBoundingClientRect().width + (e.key === "ArrowRight" ? 16 : -16));
  });

  // ---------- výška sekcií ----------

  // Sekcia, jej zoznam (zbalená sekcia = skrytý zoznam) a smer: Obľúbené sú nad Rozhovormi,
  // Na webe pod nimi. Zvyšok miesta vyplní „výplň“: Rozhovory, a ak žiadne nie sú, sekcia Na webe.
  const SECTIONS = [
    { id: "favs", list: "fav-list", key: "favsHeight", after: true },
    { id: "web-hist", list: "hist-list", key: "histHeight", after: false },
  ];
  const heights = {};
  const isOpen = (sec) => !$(sec.id).hidden && !$(sec.list).hidden;

  // výplň: Rozhovory; ak nie sú, Na webe; ak ani tá nie je otvorená, Obľúbené
  function filler() {
    const convs = $("convs");
    if (!convs.classList.contains("empty")) return { el: convs, min: MIN_CONVS };
    for (const sec of [SECTIONS[1], SECTIONS[0]]) if (isOpen(sec)) return { el: $(sec.id), min: MIN_SECTION, sec };
    return null;
  }

  // prázdne miesto nad spodnými tlačidlami (keď nič nevypĺňa zvyšok panela)
  function gap() {
    const bottom = side.querySelector(".side-bottom");
    if (!bottom) return 0;
    let last = 0;
    for (const c of side.children) {
      if (c === bottom || c.id === "side-resizer" || c.classList.contains("side-page")) continue;
      const r = c.getBoundingClientRect();
      if (r.height) last = Math.max(last, r.bottom);
    }
    return Math.max(0, bottom.getBoundingClientRect().top - last);
  }

  function maxFor(sec) {
    const el = $(sec.id);
    const f = filler();
    const spare = f && f.el !== el ? Math.max(0, f.el.getBoundingClientRect().height - f.min) : 0;
    return Math.max(MIN_SECTION, el.getBoundingClientRect().height + spare + gap());
  }

  function makeSplit(sec) {
    const s = document.createElement("div");
    s.className = "side-split";
    s.dataset.for = sec.id;
    s.setAttribute("role", "separator");
    s.setAttribute("aria-orientation", "horizontal");
    s.setAttribute("aria-label", sec.id === "favs" ? "Výška sekcie Obľúbené" : "Výška sekcie Na webe");
    s.tabIndex = 0;
    s.title = "Ťahaním zmeníš výšku sekcie · dvojklik vráti pôvodnú";
    const el = $(sec.id);
    if (sec.after) el.after(s);
    else el.before(s);

    const setH = (px) => {
      heights[sec.id] = clamp(px, MIN_SECTION, maxFor(sec));
      save(sec.key, heights[sec.id]);
      sync();
    };
    s.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      s.setPointerCapture(e.pointerId);
      document.body.classList.add("split-resizing");
      s.classList.add("active");
      const startY = e.clientY;
      const startH = el.getBoundingClientRect().height;
      const move = (ev) => {
        if (ev.buttons === 0) return; // falošný pohyb pri skrytí webovej stránky
        setH(startH + (sec.after ? ev.clientY - startY : startY - ev.clientY));
      };
      const up = () => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", up, true);
        window.removeEventListener("blur", up);
        document.body.classList.remove("split-resizing");
        s.classList.remove("active");
      };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", up, true);
      window.addEventListener("blur", up);
    });
    s.addEventListener("dblclick", () => {
      heights[sec.id] = 0;
      save(sec.key, 0);
      sync();
    });
    s.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      const d = (e.key === "ArrowDown" ? 16 : -16) * (sec.after ? 1 : -1);
      setH(el.getBoundingClientRect().height + d);
    });
    sec.split = s;
  }

  let syncing = false;
  function sync() {
    if (syncing) return;
    syncing = true;
    const f = filler();
    for (const sec of SECTIONS) {
      const el = $(sec.id);
      const isFiller = Boolean(f && f.sec === sec); // výplň má vždy zvyšok miesta, ťahadlo netreba
      sec.split.hidden = !isOpen(sec) || isFiller;
      el.classList.toggle("fill", isFiller);
      const h = !sec.split.hidden && heights[sec.id];
      el.classList.toggle("sized", Boolean(h));
      el.style.height = h ? `${h}px` : "";
    }
    // po zmenšení okna: sekcie nesmú vytlačiť výplň
    for (const sec of SECTIONS) {
      const el = $(sec.id);
      if (!heights[sec.id] || sec.split.hidden) continue;
      const max = maxFor(sec);
      if (el.getBoundingClientRect().height > max + 1) el.style.height = `${max}px`;
    }
    syncing = false;
  }

  for (const sec of SECTIONS) {
    heights[sec.id] = load(sec.key);
    makeSplit(sec);
  }
  const mo = new MutationObserver(sync);
  mo.observe($("convs"), { attributes: true, attributeFilter: ["class"] });
  for (const sec of SECTIONS) {
    mo.observe($(sec.id), { attributes: true, attributeFilter: ["hidden"] });
    mo.observe($(sec.list), { attributes: true, attributeFilter: ["hidden"] });
  }
  window.addEventListener("resize", () => {
    applyWidth();
    sync();
  });
  applyWidth();
  sync();
})();
