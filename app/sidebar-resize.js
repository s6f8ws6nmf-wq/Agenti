// Bočný panel s nastaviteľnou veľkosťou:
//  - ťahadlo na pravom okraji mení šírku panela (zvlášť pre zoznam rozhovorov a zvlášť
//    pre stránky Sťahovanie / Útrata / Nastavenia),
//  - ťahadlá medzi sekciami menia výšku sekcií Obľúbené a Na webe (Rozhovory zaberú zvyšok;
//    ak žiadne nie sú, zvyšok zaberie sekcia Na webe).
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

  grip.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    document.body.classList.add("side-resizing");
    const left = side.getBoundingClientRect().left;
    const move = (ev) => setWidth(ev.clientX - left);
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      document.body.classList.remove("side-resizing");
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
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

  // sekcia, jej zoznam (zbalená sekcia = skrytý zoznam) a smer: Obľúbené sú nad Rozhovormi, Na webe pod nimi
  const SECTIONS = [
    { id: "favs", list: "fav-list", key: "favsHeight", after: true },
    { id: "web-hist", list: "hist-list", key: "histHeight", after: false },
  ];
  const heights = {};

  function maxFor(sec) {
    const convs = $("convs");
    const el = $(sec.id);
    // voľné miesto = aktuálna výška sekcie + to, čo majú Rozhovory nad minimum
    return Math.max(MIN_SECTION, el.getBoundingClientRect().height + convs.getBoundingClientRect().height - (convs.classList.contains("empty") ? 0 : MIN_CONVS));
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
      const move = (ev) => setH(startH + (sec.after ? ev.clientY - startY : startY - ev.clientY));
      const up = () => {
        s.removeEventListener("pointermove", move);
        s.removeEventListener("pointerup", up);
        s.removeEventListener("pointercancel", up);
        document.body.classList.remove("split-resizing");
        s.classList.remove("active");
      };
      s.addEventListener("pointermove", move);
      s.addEventListener("pointerup", up);
      s.addEventListener("pointercancel", up);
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
    for (const sec of SECTIONS) {
      const el = $(sec.id);
      const open = !el.hidden && !$(sec.list).hidden;
      sec.split.hidden = !open;
      const h = open && heights[sec.id];
      el.classList.toggle("sized", Boolean(h));
      el.style.height = h ? `${h}px` : "";
    }
    // po zmenšení okna: sekcie nesmú vytlačiť Rozhovory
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
