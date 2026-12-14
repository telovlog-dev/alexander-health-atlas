// =============================================================================
// Интерактивная логика Холистического Атласа Здоровья — Александр
// 3D-разворот тела · SVG-дуги связей · Фильтры · Chart.js · Живой облачный опросник
// =============================================================================

(function () {
  "use strict";

  const state = {
    activeTab: "map",
    view: "front", // 'front' | 'back'
    layerFilter: "all",
    selectedZoneId: "gut_microbiome",
    cycleMode: "down",
    labStatusFilter: "attention",
    labCatFilter: "all",
    labSearch: "",
    // Quiz state
    quizZones: new Set(["neck_c1c2", "gut_microbiome"]),
    quizSymptoms: new Set(),
    quizChoices: {
      insoles: "Постоянно",
      lateFood: "Иногда",
      routine: "Пару раз",
      workload: "Средняя"
    },
    // Cloud checkins
    checkins: [],
    inspectingCheckinId: null,
    charts: {}
  };

  const SYMPTOM_CHIPS = [
    "Вздутие после еды",
    "Горечь утром/вечером",
    "Тошнота в течение дня",
    "Изжога вечером",
    "Тянет правый/левый бок",
    "Скачок давления",
    "Шум или тяжесть в голове",
    "Мёрзнут руки и ноги",
    "Судороги в икрах",
    "Спазм ягодиц / живота",
    "Ничего из этого"
  ];

  const CYCLE_DATA = {
    down: [
      { n: "01", color: "#6E38E0", title: "Неизменный ритм жизни", text: "Часы на ногах без стелек, тренировки на износ, стресс, поздний ужин и дефицит глубокого сна." },
      { n: "02", color: "#0B8A68", title: "ЖКТ и желчный в спазме", text: "Брожение (СИБР/СИГР), сладж желчи, стеаторея «сплошь» и креаторея — белок, жиры, медь и D не усваиваются." },
      { n: "03", color: "#D67B0E", title: "Голод хрящей и нервов", text: "Падает плазмалоген (21/50), медь (10.8), витамин D (27.9) — ткани суставов и миелин не успевают чиниться." },
      { n: "04", color: "#E0482F", title: "Опорный каскад вверх", text: "Плоскостопие II → ТБС (коксартроз II) → листез L5 → экструзия Th7–Th8 → плечи → зажим шеи C1–C2." },
      { n: "05", color: "#2558E8", title: "Откат после приёма", text: "Пережатие позвоночных артерий (50–60%) запускает кризы АД и усталость — эффект остеопатии тает быстрее." }
    ],
    up: [
      { n: "01", color: "#0B8A68", title: "Режим еды и долечивание ЖКТ", text: "Лёгкий ужин минимум за 3 ч до сна + контроль по 3-му этапу (Урсосан, слизистая, флора) → уходит вздутие и давление на диафрагму." },
      { n: "02", color: "#E0482F", title: "Фундамент: стельки каждый день", text: "Индивидуальные стельки в КАЖДУЮ обувь + дозировка ударной нагрузки на поле → разгружаются стопы, ТБС и поясница L5." },
      { n: "03", color: "#D67B0E", title: "Восстановление стройматериала", text: "Когда желчь и ЖКТ работают — усваиваются белок, витамин D (цель 40–60), медь, B9/B12 и жиры для плазмалогена." },
      { n: "04", color: "#2558E8", title: "Остеопатия + мягкая ЛФК", text: "Приёмы Ильи Анатольевича закрепляются ежедневной 10-минутной разгрузкой грудного отдела, диафрагмы, лопаток и C1–C2." },
      { n: "05", color: "#6E38E0", title: "Устойчивый плюс на годы", text: "Кровоток в ВББ стабилизируется, кризы АД отступают, сон восстанавливает силы, а суставы сохраняются без операций." }
    ]
  };

  // Helpers
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const getZone = (id) => window.BODY_ZONES.find((z) => z.id === id) || window.BODY_ZONES[0];
  const getSys = (id) => window.SYSTEMS[id] || window.SYSTEMS.msk;

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ==================== CLOUD STORAGE (KVDB.IO + LOCAL FALLBACK) ====================
  function setCloudPill(mode, text) {
    const pill = $("#cloudStatus");
    const label = $("#cloudStatusText");
    if (!pill || !label) return;
    pill.classList.remove("is-syncing", "is-offline");
    if (mode === "syncing") pill.classList.add("is-syncing");
    if (mode === "offline") pill.classList.add("is-offline");
    label.textContent = text;
  }

  function loadLocalCheckins() {
    try {
      const raw = localStorage.getItem(window.ATLAS_CONFIG.localKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveLocalCheckins(list) {
    try {
      localStorage.setItem(window.ATLAS_CONFIG.localKey, JSON.stringify(list));
    } catch { /* ignore quota */ }
  }

  function mergeCheckins(a, b) {
    const map = new Map();
    [...a, ...b].forEach((item) => {
      if (item && item.id) map.set(item.id, item);
    });
    return Array.from(map.values()).sort((x, y) => (y.timestamp || "").localeCompare(x.timestamp || ""));
  }

  async function syncFromCloud() {
    setCloudPill("syncing", "Синхронизация...");
    const localList = loadLocalCheckins();
    try {
      const res = await fetch(window.ATLAS_CONFIG.cloudUrl + "?t=" + Date.now(), {
        method: "GET",
        cache: "no-store"
      });
      if (res.ok) {
        const text = await res.text();
        const data = text ? JSON.parse(text) : { checkins: [] };
        const remoteList = Array.isArray(data.checkins) ? data.checkins : [];
        state.checkins = mergeCheckins(remoteList, localList);
        saveLocalCheckins(state.checkins);
        setCloudPill("online", `Облако · записей: ${state.checkins.length}`);
      } else {
        state.checkins = localList;
        setCloudPill("offline", "Локальный режим");
      }
    } catch {
      state.checkins = localList;
      setCloudPill("offline", "Оффлайн-кэш");
    }
    updateHistoryCount();
    if (state.activeTab === "history") renderHistory();
  }

  async function pushCheckinToCloud(newEntry) {
    setCloudPill("syncing", "Сохраняю в облако...");
    let remoteList = [];
    try {
      const getRes = await fetch(window.ATLAS_CONFIG.cloudUrl + "?t=" + Date.now(), { cache: "no-store" });
      if (getRes.ok) {
        const txt = await getRes.text();
        const parsed = txt ? JSON.parse(txt) : { checkins: [] };
        if (Array.isArray(parsed.checkins)) remoteList = parsed.checkins;
      }
    } catch { /* fallback to current state */ }

    const merged = mergeCheckins([newEntry], mergeCheckins(remoteList, state.checkins));
    state.checkins = merged;
    saveLocalCheckins(merged);
    updateHistoryCount();

    try {
      const putRes = await fetch(window.ATLAS_CONFIG.cloudUrl, {
        method: "PUT",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({
          version: 1,
          patient: "Alexander",
          updatedAt: new Date().toISOString(),
          checkins: merged
        })
      });
      if (putRes.ok) {
        setCloudPill("online", `Сохранено · записей: ${merged.length}`);
        return true;
      }
    } catch { /* network error */ }

    setCloudPill("offline", "Сохранено локально");
    return false;
  }

  async function deleteCheckinById(id) {
    setCloudPill("syncing", "Удаляю...");
    state.checkins = state.checkins.filter((c) => c.id !== id);
    if (state.inspectingCheckinId === id) state.inspectingCheckinId = null;
    saveLocalCheckins(state.checkins);
    updateHistoryCount();
    try {
      await fetch(window.ATLAS_CONFIG.cloudUrl, {
        method: "PUT",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({
          version: 1,
          patient: "Alexander",
          updatedAt: new Date().toISOString(),
          checkins: state.checkins
        })
      });
      setCloudPill("online", `Облако · записей: ${state.checkins.length}`);
    } catch {
      setCloudPill("offline", "Обновлено локально");
    }
    renderHistory();
    renderBodyOverlays();
  }

  function updateHistoryCount() {
    const badge = $("#navHistoryCount");
    if (badge) badge.textContent = String(state.checkins.length);
  }

  // ==================== BODY STAGE RENDERING & 3D FLIP ====================
  function setBodyView(view) {
    state.view = view;
    const flipper = $("#bodyFlipper");
    if (flipper) flipper.classList.toggle("is-back", view === "back");
    $("#btnViewFront")?.classList.toggle("is-active", view === "front");
    $("#btnViewBack")?.classList.toggle("is-active", view === "back");
    const cta = $("#flipCtaLabel");
    if (cta) cta.textContent = view === "front" ? "Повернуть на спину" : "Повернуть на торс";
  }

  function renderHotspotsForFace(face) {
    const container = face === "front" ? $("#hotspotsFront") : $("#hotspotsBack");
    const svg = face === "front" ? $("#svgLinksFront") : $("#svgLinksBack");
    if (!container || !svg) return;

    const isQuizMode = state.activeTab === "quiz";
    const inspectedCheckin =
      state.activeTab === "history" && state.inspectingCheckinId
        ? state.checkins.find((c) => c.id === state.inspectingCheckinId)
        : null;
    const inspectedZones = inspectedCheckin ? new Set(inspectedCheckin.zones || []) : null;

    const activeZone = getZone(state.selectedZoneId);
    const linkedIds = new Set(activeZone.links || []);

    // Build SVG holistic curves on this face (only in map/labs/timeline mode)
    let arcsHtml = "";
    if (!isQuizMode && !inspectedZones && activeZone.coords[face]) {
      const from = activeZone.coords[face];
      const accent = getSys(activeZone.system).color;
      linkedIds.forEach((lid) => {
        const target = getZone(lid);
        const to = target?.coords?.[face];
        if (!to) return;
        const mx = (from.x + to.x) / 2 + (from.x <= 50 ? -7 : 7);
        const my = (from.y + to.y) / 2;
        arcsHtml += `<path class="holistic-arc" d="M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}" stroke="${accent}" />`;
      });
    }
    svg.innerHTML = arcsHtml;

    // Render clickable hotspots
    const ptsHtml = [];
    window.BODY_ZONES.forEach((z) => {
      const mainPt = z.coords[face];
      if (!mainPt) return;
      const sys = getSys(z.system);
      const points = [{ pt: mainPt, mirror: false }];
      if (z.mirrorCoords && z.mirrorCoords[face]) {
        points.push({ pt: z.mirrorCoords[face], mirror: true });
      }

      points.forEach(({ pt, mirror }) => {
        const classes = ["hotspot"];
        if (mirror) classes.push("is-mirror");

        if (isQuizMode) {
          if (state.quizZones.has(z.id)) classes.push("is-quiz-checked");
        } else if (inspectedZones) {
          if (inspectedZones.has(z.id)) classes.push("is-quiz-checked");
          else classes.push("is-dimmed");
        } else {
          const matchesLayer = state.layerFilter === "all" || z.system === state.layerFilter;
          if (!matchesLayer && z.id !== state.selectedZoneId) {
            classes.push("is-dimmed");
          } else if (z.id === state.selectedZoneId) {
            classes.push("is-selected");
          } else if (linkedIds.has(z.id)) {
            classes.push("is-linked");
          }
        }

        const side = pt.x > 54 ? "right" : "left";
        ptsHtml.push(`
          <button type="button"
            class="${classes.join(" ")}"
            data-zone="${z.id}"
            data-side="${side}"
            style="left:${pt.x}%;top:${pt.y}%;--pt-color:${sys.color}"
            aria-label="${escapeHtml(z.shortTitle)}">
            <span class="hotspot-pulse"></span>
            <span class="hotspot-core"></span>
            <span class="hotspot-label">${escapeHtml(z.shortTitle)}</span>
          </button>
        `);
      });
    });

    container.innerHTML = ptsHtml.join("");

    // Bind clicks
    $$(".hotspot", container).forEach((btn) => {
      btn.addEventListener("click", () => {
        const zid = btn.dataset.zone;
        if (state.activeTab === "quiz") {
          toggleQuizZone(zid);
        } else {
          selectZone(zid, false);
          if (state.activeTab !== "map") switchTab("map");
        }
      });
    });
  }

  function renderBodyOverlays() {
    const stageCard = $("#stageCard");
    const isQuiz = state.activeTab === "quiz";
    if (stageCard) stageCard.classList.toggle("quiz-select-mode", isQuiz);

    const kicker = $("#stageKickerText");
    const hint = $("#stageHint");
    if (isQuiz) {
      if (kicker) kicker.textContent = "Отметь зоны дискомфорта на теле";
      if (hint) hint.textContent = "Переверни на спину, чтобы отметить поясницу, грудной отдел или шею";
      const cnt = $("#quizSelectedCount");
      if (cnt) cnt.textContent = `Выбрано: ${state.quizZones.size}`;
    } else if (state.activeTab === "history" && state.inspectingCheckinId) {
      const ch = state.checkins.find((c) => c.id === state.inspectingCheckinId);
      if (kicker) kicker.textContent = ch ? `Зоны чек-ина от ${formatDateShort(ch.timestamp)}` : "История зон";
      if (hint) hint.textContent = "Красным подсвечены зоны, отмеченные Александром в этот день";
    } else {
      if (kicker) kicker.textContent = "Интерактивная анатомия · 11 зон";
      if (hint) hint.textContent = "Кликни по точке — покажу связи и анализы";
    }

    renderHotspotsForFace("front");
    renderHotspotsForFace("back");
  }

  function selectZone(zoneId, autoFlip = true) {
    state.selectedZoneId = zoneId;
    const z = getZone(zoneId);
    if (autoFlip && z.preferredView) {
      setBodyView(z.preferredView);
    } else if (!z.coords[state.view] && z.preferredView) {
      setBodyView(z.preferredView);
    }
    renderZoneStrip();
    renderZoneDetail();
    renderBodyOverlays();
  }

  // Subtle GPU-composited 3D tilt on desktop hover
  function initStageTilt() {
    const vp = $("#bodyViewport");
    const flipper = $("#bodyFlipper");
    if (!vp || !flipper || window.matchMedia("(pointer: coarse)").matches) return;

    vp.addEventListener("mousemove", (e) => {
      const r = vp.getBoundingClientRect();
      const nx = (e.clientX - r.left) / r.width - 0.5;
      const ny = (e.clientY - r.top) / r.height - 0.5;
      const baseRot = state.view === "back" ? 180 : 0;
      flipper.style.transition = "transform 0.14s ease-out";
      flipper.style.transform = `rotateY(${baseRot + nx * 9}deg) rotateX(${-ny * 6}deg)`;
    });

    vp.addEventListener("mouseleave", () => {
      flipper.style.transition = "transform 0.72s cubic-bezier(0.22, 1, 0.36, 1)";
      flipper.style.transform = state.view === "back" ? "rotateY(180deg)" : "rotateY(0deg)";
    });
  }

  // ==================== MINI SYSTEM BALANCE CARDS ====================
  function renderMiniBalance() {
    const wrap = $("#miniBalance");
    if (!wrap) return;
    wrap.innerHTML = Object.values(window.SYSTEMS)
      .map(
        (s) => `
      <button type="button" class="mini-sys-card ${state.layerFilter === s.id ? "is-active" : ""}" data-sys="${s.id}" style="--c:${s.color}">
        <div class="mini-sys-name">${escapeHtml(s.short)}</div>
        <div class="mini-sys-val">${s.score}%</div>
        <div class="mini-sys-bar"><div class="mini-sys-fill" style="width:${s.score}%"></div></div>
      </button>
    `
      )
      .join("");

    $$(".mini-sys-card", wrap).forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = state.layerFilter === btn.dataset.sys ? "all" : btn.dataset.sys;
        setLayerFilter(next);
      });
    });
  }

  function setLayerFilter(sysId) {
    state.layerFilter = sysId;
    $$(".layer-chip", $("#layerBar")).forEach((b) => b.classList.toggle("is-active", b.dataset.sys === sysId));
    renderMiniBalance();
    if (sysId !== "all") {
      const firstInSys = window.BODY_ZONES.find((z) => z.system === sysId);
      if (firstInSys) {
        selectZone(firstInSys.id, true);
        return;
      }
    }
    renderBodyOverlays();
  }

  // ==================== TAB 1: ZONE STRIP, DETAIL CARD, CYCLE & STRENGTHS ====================
  function renderZoneStrip() {
    const wrap = $("#zoneStrip");
    if (!wrap) return;
    wrap.innerHTML = window.BODY_ZONES.map((z) => {
      const sys = getSys(z.system);
      return `
        <button type="button" class="zone-pill ${z.id === state.selectedZoneId ? "is-active" : ""}" data-zone="${z.id}">
          <span class="dot" style="background:${sys.color}"></span>
          <span>${escapeHtml(z.shortTitle)}</span>
        </button>
      `;
    }).join("");

    $$(".zone-pill", wrap).forEach((btn) => {
      btn.addEventListener("click", () => selectZone(btn.dataset.zone, true));
    });
  }

  function renderZoneDetail() {
    const card = $("#zoneDetailCard");
    if (!card) return;
    const z = getZone(state.selectedZoneId);
    const sys = getSys(z.system);

    const causesHtml = z.causes
      .map((c) => {
        const tz = getZone(c.zoneId);
        const ts = getSys(tz.system);
        return `
          <button type="button" class="chain-link-btn" data-jump="${tz.id}">
            <span class="chain-link-dot" style="background:${ts.color}"></span>
            <span>
              <span class="chain-link-target" style="color:${ts.color}">От: ${escapeHtml(tz.shortTitle)} →</span>
              ${escapeHtml(c.text)}
            </span>
          </button>
        `;
      })
      .join("");

    const effectsHtml = z.effects
      .map((e) => {
        const tz = getZone(e.zoneId);
        const ts = getSys(tz.system);
        return `
          <button type="button" class="chain-link-btn" data-jump="${tz.id}">
            <span class="chain-link-dot" style="background:${ts.color}"></span>
            <span>
              <span class="chain-link-target" style="color:${ts.color}">Влияет на: ${escapeHtml(tz.shortTitle)} →</span>
              ${escapeHtml(e.text)}
            </span>
          </button>
        `;
      })
      .join("");

    card.style.setProperty("--zone-accent", sys.color);
    card.innerHTML = `
      <div class="card-header-row" style="margin-bottom:4px">
        <span class="eyebrow" style="background:${sys.soft};color:${sys.color}">
          ${escapeHtml(sys.label)} · ${escapeHtml(z.severityLabel)}
        </span>
        <span style="font-family:var(--font-mono);font-size:12px;color:var(--text-muted)">
          Проекция: ${z.preferredView === "front" ? "Торс (спереди)" : "Спина (сзади)"}
        </span>
      </div>

      <h1 class="editorial-h1">${escapeHtml(z.title)}</h1>
      <p class="lead-text">${escapeHtml(z.plainSummary)}</p>

      <div class="metric-ribbon" style="background:${sys.soft};color:${sys.color};border:1px solid ${sys.border}">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>
        <span>${escapeHtml(z.headlineMetric)}</span>
      </div>

      <div class="facts-box">
        <div class="sub-heading">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8"/></svg>
          <span>Подтверждено твоими обследованиями и анализами</span>
        </div>
        <ul class="facts-list">
          ${z.facts.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}
        </ul>
      </div>

      <div class="chain-grid">
        <div class="chain-col">
          <div class="sub-heading">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 19V5M5 12l7-7 7 7"/></svg>
            <span>Что тянет сюда (Причины)</span>
          </div>
          ${causesHtml}
        </div>
        <div class="chain-col">
          <div class="sub-heading">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 5v14M19 12l-7 7-7-7"/></svg>
            <span>Куда отдаёт дальше (Следствия)</span>
          </div>
          ${effectsHtml}
        </div>
      </div>

      <div class="osteopath-note">
        <div class="osteopath-head">
          <div class="osteopath-author">
            <span class="osteopath-avatar">ИТ</span>
            <span>Комментарий остеопата · Илья Анатольевич (@telovlog)</span>
          </div>
        </div>
        <p>${escapeHtml(z.osteopathNote)}</p>
      </div>
    `;

    $$("[data-jump]", card).forEach((btn) => {
      btn.addEventListener("click", () => {
        selectZone(btn.dataset.jump, true);
        card.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    });
  }

  function renderCycleSteps() {
    const wrap = $("#cycleSteps");
    if (!wrap) return;
    const list = CYCLE_DATA[state.cycleMode] || CYCLE_DATA.down;
    wrap.innerHTML = list
      .map(
        (s) => `
      <div class="cycle-step">
        <span class="cycle-num" style="background:${s.color}">${s.n}</span>
        <h4>${escapeHtml(s.title)}</h4>
        <p>${escapeHtml(s.text)}</p>
      </div>
    `
      )
      .join("");
  }

  function renderStrengths() {
    const wrap = $("#strengthsGrid");
    if (!wrap) return;
    wrap.innerHTML = window.STRENGTHS.map(
      (s) => `
      <div class="strength-item">
        <h4>${escapeHtml(s.label)}</h4>
        <div class="strength-val">${escapeHtml(s.value)}</div>
        <p>${escapeHtml(s.note)}</p>
      </div>
    `
    ).join("");
  }

  // ==================== TAB 2: LABS & CHARTS ====================
  function renderLabs() {
    const listWrap = $("#labList");
    if (!listWrap) return;

    const q = state.labSearch.trim().toLowerCase();
    const filtered = window.LAB_MARKERS.filter((m) => {
      if (state.labStatusFilter === "attention" && m.status === "normal") return false;
      if (state.labStatusFilter === "normal" && m.status !== "normal") return false;
      if (state.labCatFilter !== "all" && m.category !== state.labCatFilter) return false;
      if (q) {
        const hay = `${m.name} ${m.value} ${m.explain} ${m.ref}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      listWrap.innerHTML = `<div class="empty-state"><h3>По этому фильтру ничего не найдено</h3><p>Попробуй сбросить поиск или переключить фильтр «Все показатели».</p></div>`;
      return;
    }

    const statusText = {
      high: "Повышено",
      low: "Снижено",
      borderline: "На границе",
      normal: "Норма"
    };

    listWrap.innerHTML = filtered
      .map((m) => {
        const zone = getZone(m.zoneId);
        let rangeBarHtml = "";
        if (typeof m.num === "number" && typeof m.scaleMin === "number" && typeof m.scaleMax === "number") {
          const span = m.scaleMax - m.scaleMin || 1;
          const normLeft = Math.max(0, Math.min(100, ((m.min - m.scaleMin) / span) * 100));
          const normRight = Math.max(0, Math.min(100, ((m.max - m.scaleMin) / span) * 100));
          const markerPos = Math.max(2, Math.min(98, ((m.num - m.scaleMin) / span) * 100));
          const dotColor =
            m.status === "normal" ? "#0E8A61" : m.status === "borderline" ? "#C9760B" : "#D93D26";
          rangeBarHtml = `
            <div class="range-track" title="Зелёная зона: референс ${escapeHtml(m.ref)}">
              <div class="range-norm" style="left:${normLeft}%;width:${Math.max(4, normRight - normLeft)}%"></div>
              <div class="range-marker" style="left:${markerPos}%;background:${dotColor}"></div>
            </div>
          `;
        }

        const valColor =
          m.status === "normal" ? "var(--status-ok)" : m.status === "borderline" ? "var(--status-warn)" : "var(--status-high)";

        return `
          <div class="lab-row st-${m.status}">
            <div>
              <div class="lab-name-line">
                <span class="lab-name">${escapeHtml(m.name)}</span>
                <span class="status-tag st-${m.status}">${statusText[m.status] || m.status}</span>
                <span class="lab-date">${escapeHtml(m.date)}</span>
              </div>
              <p class="lab-explain">${escapeHtml(m.explain)}</p>
              <button type="button" class="lab-jump-btn" data-lab-zone="${zone.id}">
                <span>Показать на теле: ${escapeHtml(zone.shortTitle)} →</span>
              </button>
            </div>
            <div class="lab-meter">
              <div class="lab-val-top">
                <span class="lab-value" style="color:${valColor}">${escapeHtml(m.value)} <small style="font-size:11px;font-weight:500">${escapeHtml(m.unit)}</small></span>
                <span class="lab-ref">норма: ${escapeHtml(m.ref)}</span>
              </div>
              ${rangeBarHtml}
            </div>
          </div>
        `;
      })
      .join("");

    $$("[data-lab-zone]", listWrap).forEach((btn) => {
      btn.addEventListener("click", () => {
        selectZone(btn.dataset.labZone, true);
        switchTab("map");
      });
    });
  }

  // ==================== TAB 3: TIMELINE & PROTOCOLS ====================
  function renderTimelineAndProtocols() {
    const tl = $("#timelineList");
    if (tl) {
      tl.innerHTML = window.TIMELINE_EVENTS.map((ev) => {
        const sys = getSys(ev.system);
        return `
          <div class="tl-item">
            <span class="tl-dot" style="background:${sys.color}"></span>
            <div class="tl-top">
              <span class="tl-date">${escapeHtml(ev.date)}</span>
              <span class="tl-badge" style="background:${sys.soft};color:${sys.color}">${escapeHtml(ev.badge)}</span>
            </div>
            <h4>${escapeHtml(ev.title)}</h4>
            <p>${escapeHtml(ev.desc)}</p>
          </div>
        `;
      }).join("");
    }

    const pg = $("#protocolsGrid");
    if (pg) {
      pg.innerHTML = window.PROTOCOLS.map(
        (p) => `
        <div class="proto-card">
          <span class="proto-stage" style="background:${p.color}">${escapeHtml(p.stage)}</span>
          <h4>${escapeHtml(p.title)}</h4>
          <ul>${p.items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>
        </div>
      `
      ).join("");
    }

    const cl = $("#controlChecklist");
    if (cl) {
      cl.innerHTML = window.CONTROL_CHECKLIST.map(
        (item, idx) => `
        <div class="check-item">
          <span style="font-family:var(--font-mono);font-weight:700;color:var(--sys-spine)">0${idx + 1}</span>
          <span>${escapeHtml(item)}</span>
        </div>
      `
      ).join("");
    }
  }

  // ==================== TAB 4: INTERACTIVE QUESTIONNAIRE ====================
  function renderQuizControls() {
    const zGrid = $("#quizZonesGrid");
    if (zGrid) {
      zGrid.innerHTML = window.QUIZ_BODY_POINTS.map(
        (pt) => `
        <button type="button" class="zone-check-btn ${state.quizZones.has(pt.id) ? "is-checked" : ""}" data-qzone="${pt.id}">
          <span>${escapeHtml(pt.label)}</span>
        </button>
      `
      ).join("");

      $$("[data-qzone]", zGrid).forEach((btn) => {
        btn.addEventListener("click", () => toggleQuizZone(btn.dataset.qzone));
      });
    }

    const sGrid = $("#quizSymptomsGrid");
    if (sGrid) {
      sGrid.innerHTML = SYMPTOM_CHIPS.map(
        (s) => `
        <button type="button" class="zone-check-btn ${state.quizSymptoms.has(s) ? "is-checked" : ""}" data-qsym="${escapeHtml(s)}">
          <span>${escapeHtml(s)}</span>
        </button>
      `
      ).join("");

      $$("[data-qsym]", sGrid).forEach((btn) => {
        btn.addEventListener("click", () => {
          const val = btn.dataset.qsym;
          if (val === "Ничего из этого") {
            state.quizSymptoms.clear();
            state.quizSymptoms.add(val);
          } else {
            state.quizSymptoms.delete("Ничего из этого");
            if (state.quizSymptoms.has(val)) state.quizSymptoms.delete(val);
            else state.quizSymptoms.add(val);
          }
          renderQuizControls();
        });
      });
    }
  }

  function toggleQuizZone(zoneId) {
    if (state.quizZones.has(zoneId)) state.quizZones.delete(zoneId);
    else state.quizZones.add(zoneId);
    renderQuizControls();
    renderBodyOverlays();
    updateQuizPreview();
  }

  function getSliderVal(id) {
    const el = $("#" + id);
    return el ? Number(el.value) : 5;
  }

  function computeQuizScores() {
    // Lower pain sliders = higher score (100 - val*10), positive sliders = val*10
    const mskPainAvg = (getSliderVal("q_neck") + getSliderVal("q_back") + getSliderVal("q_joints") + getSliderVal("q_stiffness")) / 4;
    const mskScore = Math.max(0, Math.min(100, Math.round(100 - mskPainAvg * 10)));

    const giBadAvg = (getSliderVal("q_gi_bloat") + getSliderVal("q_gi_reflux") + getSliderVal("q_bp_head") + getSliderVal("q_cold")) / 4;
    const giGoodAvg = (getSliderVal("q_energy") + getSliderVal("q_sleep")) / 2;
    const giScore = Math.max(0, Math.min(100, Math.round(((10 - giBadAvg) * 0.55 + giGoodAvg * 0.45) * 10)));

    const neuroBadAvg = (getSliderVal("q_stress") + getSliderVal("q_burnout")) / 2;
    const neuroGoodAvg = (getSliderVal("q_mood") + getSliderVal("q_overall")) / 2;
    const neuroScore = Math.max(0, Math.min(100, Math.round(((10 - neuroBadAvg) * 0.45 + neuroGoodAvg * 0.55) * 10)));

    const totalScore = Math.round((mskScore + giScore + neuroScore) / 3);
    return { mskScore, giScore, neuroScore, totalScore };
  }

  function updateQuizPreview() {
    const sliders = [
      "q_neck", "q_back", "q_joints", "q_stiffness",
      "q_gi_bloat", "q_gi_reflux", "q_bp_head", "q_energy", "q_sleep", "q_cold",
      "q_stress", "q_mood", "q_burnout", "q_overall"
    ];
    sliders.forEach((id) => {
      const badge = $("#val_" + id);
      if (badge) badge.textContent = `${getSliderVal(id)} / 10`;
    });

    const sc = computeQuizScores();
    if ($("#prevMsk")) $("#prevMsk").textContent = sc.mskScore + "%";
    if ($("#prevGi")) $("#prevGi").textContent = sc.giScore + "%";
    if ($("#prevNeuro")) $("#prevNeuro").textContent = sc.neuroScore + "%";
    if ($("#prevTotal")) $("#prevTotal").textContent = sc.totalScore + "%";
  }

  function initQuizBindings() {
    $$("#checkinForm .range-input").forEach((inp) => {
      inp.addEventListener("input", updateQuizPreview);
    });

    $$("#checkinForm .seg-group").forEach((grp) => {
      const field = grp.dataset.field;
      $$(".seg-btn", grp).forEach((btn) => {
        btn.addEventListener("click", () => {
          $$(".seg-btn", grp).forEach((b) => b.classList.remove("is-active"));
          btn.classList.add("is-active");
          state.quizChoices[field] = btn.dataset.val;
        });
      });
    });

    const form = $("#checkinForm");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = $("#btnSubmitCheckin");
        if (btn) btn.disabled = true;

        const scores = computeQuizScores();
        const entry = {
          id: "chk_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          timestamp: new Date().toISOString(),
          scores,
          zones: Array.from(state.quizZones),
          symptoms: Array.from(state.quizSymptoms),
          sliders: {
            neck: getSliderVal("q_neck"),
            back: getSliderVal("q_back"),
            joints: getSliderVal("q_joints"),
            stiffness: getSliderVal("q_stiffness"),
            giBloat: getSliderVal("q_gi_bloat"),
            giReflux: getSliderVal("q_gi_reflux"),
            bpHead: getSliderVal("q_bp_head"),
            energy: getSliderVal("q_energy"),
            sleep: getSliderVal("q_sleep"),
            cold: getSliderVal("q_cold"),
            stress: getSliderVal("q_stress"),
            mood: getSliderVal("q_mood"),
            burnout: getSliderVal("q_burnout"),
            overall: getSliderVal("q_overall")
          },
          rhythm: { ...state.quizChoices },
          note: ($("#q_note")?.value || "").trim()
        };

        const okCloud = await pushCheckinToCloud(entry);
        if (btn) btn.disabled = false;

        const toast = $("#savedToast");
        const msg = $("#savedToastMsg");
        if (toast && msg) {
          msg.textContent = okCloud
            ? `Общий индекс: ${scores.totalScore}% (Мышцы ${scores.mskScore}% · Органы ${scores.giScore}% · Эмоции ${scores.neuroScore}%). Автоматически сохранено в облаке — Илья Анатольевич увидит это в любой момент.`
            : `Общий индекс: ${scores.totalScore}%. Сохранено на устройстве (облако временно недоступно — синхронизируется позже).`;
          toast.classList.add("is-visible");
          toast.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        if ($("#q_note")) $("#q_note").value = "";
        state.inspectingCheckinId = entry.id;
      });
    }

    $("#btnViewHistoryAfterSave")?.addEventListener("click", () => switchTab("history"));
    renderQuizControls();
    updateQuizPreview();
  }

  // ==================== TAB 5: CLOUD HISTORY & DOCTOR VIEW ====================
  function formatDateShort(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleString("ru-RU", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch {
      return iso || "";
    }
  }

  function renderHistory() {
    const listWrap = $("#historyList");
    const chartWrap = $("#historyChartWrap");
    if (!listWrap) return;

    if (!state.checkins.length) {
      if (chartWrap) chartWrap.style.display = "none";
      listWrap.innerHTML = `
        <div class="card">
          <div class="empty-state">
            <h3>Пока нет сохранённых чек-инов</h3>
            <p>Как только Александр пройдёт вкладку «Опросник», его ответы, отмеченные зоны на теле и баллы по мышцам, органам и эмоциям автоматически появятся здесь — и Илья Анатольевич сможет смотреть всю динамику онлайн.</p>
            <button type="button" class="primary-cta" id="btnEmptyGoQuiz">Перейти к опроснику</button>
          </div>
        </div>
      `;
      $("#btnEmptyGoQuiz")?.addEventListener("click", () => switchTab("quiz"));
      return;
    }

    if (!state.inspectingCheckinId && state.checkins[0]) {
      state.inspectingCheckinId = state.checkins[0].id;
    }

    if (chartWrap) {
      chartWrap.style.display = "block";
      renderHistoryTrendChart();
    }

    listWrap.innerHTML = state.checkins
      .map((c) => {
        const isInsp = c.id === state.inspectingCheckinId;
        const zoneNames = (c.zones || []).map((zid) => {
          const z = window.QUIZ_BODY_POINTS.find((p) => p.id === zid) || getZone(zid);
          return z ? z.label || z.shortTitle : zid;
        });
        const syms = c.symptoms || [];
        const r = c.rhythm || {};
        const s = c.sliders || {};

        return `
          <article class="checkin-card ${isInsp ? "is-inspecting" : ""}" data-cid="${escapeHtml(c.id)}">
            <div class="card-header-row" style="margin-bottom:0">
              <div>
                <div style="font-family:var(--font-mono);font-size:12.5px;font-weight:700;color:var(--text-main)">
                  ${escapeHtml(formatDateShort(c.timestamp))}
                </div>
                <div style="font-size:12px;color:var(--text-muted)">
                  ${isInsp ? "Показано на теле слева · " : ""}Стельки: ${escapeHtml(r.insoles || "—")} · Поздняя еда: ${escapeHtml(r.lateFood || "—")} · Нагрузка: ${escapeHtml(r.workload || "—")}
                </div>
              </div>
              <button type="button" class="secondary-cta" data-del-cid="${escapeHtml(c.id)}" style="padding:5px 10px;min-height:30px;font-size:11.5px">Удалить</button>
            </div>

            <div class="checkin-scores">
              <div class="score-mini">
                <span>Общий индекс</span>
                <strong style="color:var(--bg-ink)">${c.scores?.totalScore ?? "—"}%</strong>
              </div>
              <div class="score-mini">
                <span>Мышцы / спина</span>
                <strong style="color:var(--sys-msk)">${c.scores?.mskScore ?? "—"}%</strong>
              </div>
              <div class="score-mini">
                <span>Органы / ЖКТ</span>
                <strong style="color:var(--sys-gi)">${c.scores?.giScore ?? "—"}%</strong>
              </div>
              <div class="score-mini">
                <span>Эмоции / ресурс</span>
                <strong style="color:var(--sys-neuro)">${c.scores?.neuroScore ?? "—"}%</strong>
              </div>
            </div>

            <div style="font-size:12.5px;color:var(--text-secondary)">
              <strong>Детали (0–10):</strong>
              Шея ${s.neck ?? "—"} · Спина ${s.back ?? "—"} · Суставы ${s.joints ?? "—"} · Вздутие ${s.giBloat ?? "—"} · АД/голова ${s.bpHead ?? "—"} · Энергия ${s.energy ?? "—"} · Сон ${s.sleep ?? "—"} · Стресс ${s.stress ?? "—"} · Настроение ${s.mood ?? "—"} · Рекомендации: ${escapeHtml(r.routine || "—")}
            </div>

            ${
              zoneNames.length
                ? `<div class="tags-wrap">${zoneNames.map((n) => `<span class="mini-tag is-pain">${escapeHtml(n)}</span>`).join("")}</div>`
                : ""
            }
            ${
              syms.length
                ? `<div class="tags-wrap">${syms.map((n) => `<span class="mini-tag">${escapeHtml(n)}</span>`).join("")}</div>`
                : ""
            }
            ${
              c.note
                ? `<div style="padding:11px 13px;border-radius:11px;background:var(--bg-paper);border:1px solid var(--border-hair);font-size:13.5px;color:var(--text-main)"><strong>Комментарий Александра:</strong> «${escapeHtml(c.note)}»</div>`
                : ""
            }
          </article>
        `;
      })
      .join("");

    $$(".checkin-card", listWrap).forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-del-cid]")) return;
        state.inspectingCheckinId = card.dataset.cid;
        renderHistory();
        renderBodyOverlays();
      });
    });

    $$("[data-del-cid]", listWrap).forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        deleteCheckinById(btn.dataset.delCid);
      });
    });
  }

  function buildTextReport() {
    if (!state.checkins.length) return "Чек-инов Александра пока нет.";
    const c = state.checkins[0];
    const zones = (c.zones || []).map((id) => getZone(id).shortTitle).join(", ") || "не отмечены";
    const syms = (c.symptoms || []).join(", ") || "не отмечены";
    return [
      `АТЛАС ЗДОРОВЬЯ — АЛЕКСАНДР (${formatDateShort(c.timestamp)})`,
      `Общий индекс: ${c.scores.totalScore}% | Мышцы/спина: ${c.scores.mskScore}% | Органы/ЖКТ: ${c.scores.giScore}% | Эмоции: ${c.scores.neuroScore}%`,
      `Зоны на теле: ${zones}`,
      `Симптомы: ${syms}`,
      `Ритм: Стельки — ${c.rhythm?.insoles}; Поздняя еда — ${c.rhythm?.lateFood}; Рекомендации — ${c.rhythm?.routine}; Нагрузка — ${c.rhythm?.workload}`,
      `Шкалы: Шея ${c.sliders?.neck}/10, Спина ${c.sliders?.back}/10, Суставы ${c.sliders?.joints}/10, Вздутие ${c.sliders?.giBloat}/10, АД/голова ${c.sliders?.bpHead}/10, Энергия ${c.sliders?.energy}/10, Сон ${c.sliders?.sleep}/10, Стресс ${c.sliders?.stress}/10`,
      c.note ? `Комментарий: ${c.note}` : ""
    ]
      .filter(Boolean)
      .join("\n");
  }

  // ==================== CHART.JS INITIALIZATION ====================
  function renderRadarChart() {
    const ctx = $("#radarSystemsChart");
    if (!ctx || typeof Chart === "undefined") return;
    if (state.charts.radar) state.charts.radar.destroy();

    const systems = Object.values(window.SYSTEMS);
    state.charts.radar = new Chart(ctx, {
      type: "radar",
      data: {
        labels: systems.map((s) => s.short),
        datasets: [
          {
            label: "Текущий ресурс (2026)",
            data: systems.map((s) => s.score),
            backgroundColor: "rgba(224, 72, 47, 0.16)",
            borderColor: "#E0482F",
            borderWidth: 2.5,
            pointBackgroundColor: systems.map((s) => s.color),
            pointBorderColor: "#FFFFFF",
            pointBorderWidth: 2,
            pointRadius: 5
          },
          {
            label: "Целевой баланс (90 дней)",
            data: [78, 76, 80, 84, 80],
            backgroundColor: "rgba(11, 138, 104, 0.08)",
            borderColor: "#0B8A68",
            borderWidth: 1.5,
            borderDash: [5, 5],
            pointRadius: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          r: {
            min: 0,
            max: 100,
            ticks: { stepSize: 25, display: false },
            grid: { color: "rgba(28, 26, 23, 0.09)" },
            angleLines: { color: "rgba(28, 26, 23, 0.09)" },
            pointLabels: { font: { family: "Golos Text", size: 12, weight: "600" }, color: "#1C1A17" }
          }
        },
        plugins: {
          legend: { position: "bottom", labels: { font: { family: "Golos Text", size: 12 }, usePointStyle: true, padding: 14 } }
        }
      }
    });
  }

  function renderLabCharts() {
    if (typeof Chart === "undefined") return;

    const mCtx = $("#microbiomeChart");
    if (mCtx && !state.charts.microbiome) {
      const items = [
        { label: "Герпес HHV-1,2 (вирус)", pct: 321, col: "#6E38E0" },
        { label: "Candida spp (грибы)", pct: 277, col: "#E0482F" },
        { label: "Streptococcus mutans", pct: 273, col: "#E0482F" },
        { label: "Clostridium ramosum", pct: 229, col: "#E0482F" },
        { label: "Грибы (суммарно)", pct: 208, col: "#D67B0E" },
        { label: "Lactobacillus (норма!)", pct: 46, col: "#2558E8" },
        { label: "Плазмалоген (мембраны!)", pct: 42, col: "#2558E8" },
        { label: "Bifidobacterium (норма!)", pct: 23, col: "#2558E8" }
      ];
      state.charts.microbiome = new Chart(mCtx, {
        type: "bar",
        data: {
          labels: items.map((i) => i.label),
          datasets: [
            {
              label: "% от оптимума (100% = норма)",
              data: items.map((i) => i.pct),
              backgroundColor: items.map((i) => i.col),
              borderRadius: 6
            }
          ]
        },
        options: {
          indexAxis: "y",
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: {
              grid: { color: "rgba(28, 26, 23, 0.07)" },
              ticks: { callback: (v) => v + "%", font: { family: "JetBrains Mono", size: 11 } }
            },
            y: {
              grid: { display: false },
              ticks: { font: { family: "Golos Text", size: 11.5, weight: "500" }, color: "#1C1A17" }
            }
          },
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: (c) => ` ${c.raw}% от нормы (норма = 100%)` } }
          }
        }
      });
    }

    const dCtx = $("#dynamicsChart");
    if (dCtx && !state.charts.dynamics) {
      const dynLabels = [
        "ТТГ (0.055 → 0.813)",
        "Фолиевая B9 (3.9 → 5.52)",
        "Медь (10.8 / цель 15)",
        "Витамин D (27.9 / цель 50)",
        "Плазмалоген (21 / цель 50)"
      ];
      state.charts.dynamics = new Chart(dCtx, {
        type: "bar",
        data: {
          labels: dynLabels,
          datasets: [
            {
              label: "Исходный / текущий уровень (% от цели)",
              data: [14, 39, 72, 56, 42],
              backgroundColor: "rgba(214, 123, 14, 0.82)",
              borderRadius: 7
            },
            {
              label: "Достигнуто / целевой оптимум (%)",
              data: [100, 55, 100, 100, 100],
              backgroundColor: "rgba(11, 138, 104, 0.86)",
              borderRadius: 7
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: {
              min: 0,
              max: 110,
              grid: { color: "rgba(28, 26, 23, 0.07)" },
              ticks: { callback: (v) => v + "%", font: { family: "JetBrains Mono", size: 11 } }
            },
            x: { grid: { display: false }, ticks: { font: { family: "Golos Text", size: 11 }, maxRotation: 18 } }
          },
          plugins: {
            legend: { position: "bottom", labels: { font: { family: "Golos Text", size: 11.5 }, usePointStyle: true } },
            tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${c.raw}%` } }
          }
        }
      });
    }
  }

  function renderHistoryTrendChart() {
    const ctx = $("#historyTrendChart");
    if (!ctx || typeof Chart === "undefined") return;
    if (state.charts.history) state.charts.history.destroy();

    const ordered = [...state.checkins].reverse();
    const labels = ordered.map((c) => {
      const d = new Date(c.timestamp);
      return d.toLocaleDateString("ru-RU", { day: "2-digit", month: "short" });
    });

    state.charts.history = new Chart(ctx, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "Общий индекс",
            data: ordered.map((c) => c.scores?.totalScore ?? 0),
            borderColor: "#171614",
            backgroundColor: "rgba(23, 22, 20, 0.06)",
            borderWidth: 3,
            tension: 0.35,
            fill: true,
            pointRadius: 5
          },
          {
            label: "Мышцы и спина",
            data: ordered.map((c) => c.scores?.mskScore ?? 0),
            borderColor: "#E0482F",
            borderWidth: 2,
            tension: 0.35,
            pointRadius: 4
          },
          {
            label: "Органы и ЖКТ",
            data: ordered.map((c) => c.scores?.giScore ?? 0),
            borderColor: "#0B8A68",
            borderWidth: 2,
            tension: 0.35,
            pointRadius: 4
          },
          {
            label: "Эмоции и ресурс",
            data: ordered.map((c) => c.scores?.neuroScore ?? 0),
            borderColor: "#6E38E0",
            borderWidth: 2,
            tension: 0.35,
            pointRadius: 4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          y: { min: 0, max: 100, ticks: { callback: (v) => v + "%", font: { family: "JetBrains Mono", size: 11 } } },
          x: { grid: { display: false }, ticks: { font: { family: "Golos Text", size: 12 } } }
        },
        plugins: {
          legend: { position: "bottom", labels: { font: { family: "Golos Text", size: 12 }, usePointStyle: true } }
        }
      }
    });
  }

  // ==================== NAVIGATION & BOOTSTRAP ====================
  function switchTab(tabId) {
    state.activeTab = tabId;
    $$(".nav-tab").forEach((b) => {
      const act = b.dataset.tab === tabId;
      b.classList.toggle("is-active", act);
      b.setAttribute("aria-selected", act ? "true" : "false");
    });
    $$(".tab-panel").forEach((p) => p.classList.toggle("is-active", p.id === "panel-" + tabId));

    if (tabId === "labs") {
      renderLabs();
      setTimeout(renderLabCharts, 30);
    }
    if (tabId === "history") {
      renderHistory();
    }
    renderBodyOverlays();
    if (window.scrollY > 120) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function init() {
    // Tabs
    $$(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // View switcher & 3D flip
    $("#btnViewFront")?.addEventListener("click", () => setBodyView("front"));
    $("#btnViewBack")?.addEventListener("click", () => setBodyView("back"));
    $("#btnFlipBody")?.addEventListener("click", () => setBodyView(state.view === "front" ? "back" : "front"));

    // Layer chips
    $$(".layer-chip", $("#layerBar")).forEach((btn) => {
      btn.addEventListener("click", () => setLayerFilter(btn.dataset.sys));
    });

    // Cycle toggle
    $$(".cycle-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.cycleMode = btn.dataset.mode;
        $$(".cycle-btn").forEach((b) => b.classList.toggle("is-active", b === btn));
        renderCycleSteps();
      });
    });

    // Labs filters
    $("#labSearch")?.addEventListener("input", (e) => {
      state.labSearch = e.target.value;
      renderLabs();
    });
    $$("#labStatusFilters .filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.labStatusFilter = btn.dataset.st;
        $$("#labStatusFilters .filter-pill").forEach((b) => b.classList.toggle("is-active", b === btn));
        renderLabs();
      });
    });
    $$("#labCatFilters .filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.labCatFilter = btn.dataset.cat;
        $$("#labCatFilters .filter-pill").forEach((b) => b.classList.toggle("is-active", b === btn));
        renderLabs();
      });
    });

    // Go to quiz CTA
    $("#btnGoQuizFromMap")?.addEventListener("click", () => {
      switchTab("quiz");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    // History tools
    $("#btnRefreshCloud")?.addEventListener("click", syncFromCloud);
    $("#btnCopySummary")?.addEventListener("click", async () => {
      const txt = buildTextReport();
      try {
        await navigator.clipboard.writeText(txt);
        const btn = $("#btnCopySummary span");
        if (btn) {
          btn.textContent = "Скопировано!";
          setTimeout(() => (btn.textContent = "Скопировать отчёт"), 2000);
        }
      } catch {
        alert(txt);
      }
    });
    $("#btnExportJson")?.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify({ patient: "Alexander", exportedAt: new Date().toISOString(), checkins: state.checkins }, null, 2)], {
        type: "application/json"
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `alexander-checkins-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
    });

    // KPI counts
    const abnCount = window.LAB_MARKERS.filter((m) => m.status === "high" || m.status === "low").length;
    const borderCount = window.LAB_MARKERS.filter((m) => m.status === "borderline").length;
    if ($("#kpiAbnCount")) $("#kpiAbnCount").textContent = String(abnCount);
    if ($("#kpiBorderCount")) $("#kpiBorderCount").textContent = String(borderCount);

    // Initial renders
    renderMiniBalance();
    renderZoneStrip();
    renderZoneDetail();
    renderCycleSteps();
    renderStrengths();
    renderTimelineAndProtocols();
    renderBodyOverlays();
    initQuizBindings();
    initStageTilt();
    renderRadarChart();

    // Sync cloud checkins immediately
    syncFromCloud();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
