const NADE_META = {
  smoke: { label: "Smoke", icon: "💨", color: "#cbd5e1" },
  flash: { label: "Flash", icon: "⚡", color: "#38bdf8" },
  molly: { label: "Molly", icon: "🔥", color: "#f97316" },
  he:    { label: "HE",    icon: "💣", color: "#84cc16" },
};

const LS_FAVS = "cs2pixels_favs_v1";
const LS_CUSTOM = "cs2pixels_custom_v1";
const LS_OVERRIDES = "cs2pixels_overrides_v1";

const PRACTICE_CFG_TEXT = `// =======================================================
// CS2 PIXELS · CFG DE TREINO DE GRANADAS
// Salve em: .../Counter-Strike Global Offensive/game/csgo/cfg/treino_granadas.cfg
// No console do CS2 (em mapa local): exec treino_granadas
// =======================================================
sv_cheats 1
mp_limitteams 0
mp_autoteambalance 0
mp_roundtime 60
mp_roundtime_defuse 60
mp_maxmoney 60000
mp_startmoney 60000
mp_freezetime 0
mp_buytime 9999
mp_buy_anywhere 1
sv_infinite_ammo 1
ammo_grenade_limit_total 5
sv_grenade_trajectory_prac_pipreview 1
sv_grenade_trajectory_prac_trailtime 6
sv_showimpacts 1
bot_kick
mp_warmup_end
mp_restartgame 1
echo ">>> [CS2 PIXELS] CFG de treino carregada!"
`;

const state = {
  staticMode: false,
  maps: [],
  lineups: [],
  execs: [],
  activeMapId: "mirage",
  side: "ALL",
  nade: "all",
  favOnly: false,
  furiaOnly: false,
  search: "",
  listTab: "pixels", // pixels | execs
  selectedLineupId: null,
  selectedExecId: null,
  playerSpeed: 1,
  playerZoom: false,
  showCallouts: true,
  nukeLower: false,
  pickStep: 0,
  pickFrom: { x: 50, y: 80 },
  pickTo: { x: 50, y: 40 },
  mobileUrl: "",
};

function lsGet(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function lsSet(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (e) {}
}

function extractYoutubeId(url) {
  if (!url) return "";
  const m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : "";
}

function normalizeAssetUrl(u) {
  if (!u) return u;
  if (state.staticMode && u.startsWith("/static/")) return "." + u;
  return u;
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove("show"), 2000);
}

function applyLocalStorageOverlays(baseLineups) {
  const favMap = lsGet(LS_FAVS, {});
  const overrides = lsGet(LS_OVERRIDES, {});
  const customs = lsGet(LS_CUSTOM, []);

  const mergedBase = baseLineups.map(l => {
    const copy = { ...l };
    if (copy.id in favMap) copy.favorite = !!favMap[copy.id];
    if (copy.id in overrides) Object.assign(copy, overrides[copy.id]);
    return copy;
  });

  const mergedCustom = customs.map(c => {
    const copy = { ...c, custom: true };
    if (copy.id in favMap) copy.favorite = !!favMap[copy.id];
    if (copy.id in overrides) Object.assign(copy, overrides[copy.id]);
    return copy;
  });

  return [...mergedCustom, ...mergedBase];
}

async function fetchData() {
  let data = null;
  try {
    const res = await fetch("/api/data");
    const ct = res.headers.get("content-type") || "";
    if (res.ok && ct.includes("application/json")) {
      data = await res.json();
      state.staticMode = false;
    }
  } catch (e) {}

  if (!data) {
    state.staticMode = true;
    const res = await fetch("./data/lineups.json");
    data = await res.json();
  }

  state.maps = (data.maps || []).map(m => ({
    ...m,
    radar_url: normalizeAssetUrl(m.radar_url),
    radar_lower_url: normalizeAssetUrl(m.radar_lower_url),
  }));
  state.execs = data.execs || [];
  state.lineups = state.staticMode
    ? applyLocalStorageOverlays(data.lineups || [])
    : (data.lineups || []);

  if (!state.maps.find(m => m.id === state.activeMapId) && state.maps.length) {
    state.activeMapId = state.maps[0].id;
  }

  // Hide server-only MP4 file uploads when hosted statically
  document.getElementById("p-upload-wrap").style.display = state.staticMode ? "none" : "inline-flex";
  document.getElementById("p-upload-sep").style.display = state.staticMode ? "none" : "block";
  document.getElementById("c-video-file-wrap").style.display = state.staticMode ? "none" : "flex";

  renderAll();
}

async function fetchInfo() {
  try {
    const res = await fetch("/api/info");
    const ct = res.headers.get("content-type") || "";
    if (res.ok && ct.includes("application/json")) {
      const info = await res.json();
      state.mobileUrl = info.mobile_url;
      document.getElementById("mobile-url-text").textContent = info.mobile_url;
      return;
    }
  } catch (e) {}
  state.mobileUrl = window.location.href.split("#")[0];
  document.getElementById("mobile-url-text").textContent = state.mobileUrl;
}

function getActiveMap() {
  return state.maps.find(m => m.id === state.activeMapId) || state.maps[0];
}

function getFilteredLineups() {
  const q = state.search.trim().toLowerCase();
  return state.lineups.filter(l => {
    if (l.map_id !== state.activeMapId) return false;
    if (state.side !== "ALL" && l.side !== state.side) return false;
    if (state.nade !== "all" && l.grenade !== state.nade) return false;
    if (state.favOnly && !l.favorite) return false;
    if (state.furiaOnly && !l.furia_major) return false;
    if (q) {
      const hay = `${l.title} ${l.from_callout} ${l.to_callout} ${l.aim_guide} ${l.throw_type} ${l.pro_player || ""} ${l.major_match || ""} ${l.furia_major ? "furia major" : ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderMapStrip() {
  const strip = document.getElementById("map-strip");
  strip.innerHTML = state.maps.map(m => {
    const count = state.furiaOnly
      ? state.lineups.filter(l => l.map_id === m.id && l.furia_major).length
      : state.lineups.filter(l => l.map_id === m.id).length;
    const active = m.id === state.activeMapId ? "active" : "";
    return `
      <button class="map-pill ${active}" data-map="${m.id}">
        <span class="dot" style="background:${m.accent}"></span>
        <span>${m.name}</span>
        <span class="count">${count}</span>
      </button>
    `;
  }).join("");

  strip.querySelectorAll(".map-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      state.activeMapId = btn.dataset.map;
      state.selectedLineupId = null;
      state.selectedExecId = null;
      renderAll();
    });
  });
}

function renderBaseMapSvg(mapObj, opts = {}) {
  if (!mapObj) return "";
  const showLabels = opts.forceLabels !== undefined ? opts.forceLabels : state.showCallouts;
  const imgUrl = (mapObj.id === "nuke" && state.nukeLower && mapObj.radar_lower_url)
    ? mapObj.radar_lower_url
    : mapObj.radar_url;

  const defs = `
    <defs>
      <pattern id="tacGrid" width="10" height="10" patternUnits="userSpaceOnUse">
        <path d="M 10 0 L 0 0 0 10" fill="none" stroke="#1e293b" stroke-width="0.22" opacity="0.45"/>
      </pattern>
      <marker id="nadeArrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
      </marker>
      <filter id="labelShadow" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="0.25" stdDeviation="0.45" flood-color="#000000" flood-opacity="0.95"/>
      </filter>
    </defs>
    <rect width="100" height="100" fill="url(#tacGrid)"/>
  `;

  const radarImg = imgUrl
    ? `<image href="${imgUrl}" x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid meet" style="pointer-events:none"/>`
    : "";

  const callouts = showLabels ? (mapObj.callouts || []).map(c => {
    const fill = c.site ? "#ffffff" : "#e2e8f0";
    const bg = c.site ? `${mapObj.accent}cc` : "rgba(8, 12, 20, 0.72)";
    const size = c.site ? "2.45" : "1.85";
    const padX = c.label.length * (c.site ? 0.85 : 0.62) + 1.6;
    const h = c.site ? 3.8 : 3.0;
    return `
      <g style="pointer-events:none" filter="url(#labelShadow)">
        <rect x="${c.x - padX / 2}" y="${c.y - h / 2}" width="${padX}" height="${h}" rx="1.1" fill="${bg}"/>
        <text x="${c.x}" y="${c.y + 0.15}" text-anchor="middle" dominant-baseline="middle" font-size="${size}" font-weight="800" fill="${fill}" style="letter-spacing:0.03em">${c.label}</text>
      </g>
    `;
  }).join("") : "";

  return defs + radarImg + callouts;
}

function getFilteredExecs() {
  const q = state.search.trim().toLowerCase();
  return state.execs.filter(e => {
    if (e.map_id !== state.activeMapId) return false;
    if (state.side !== "ALL" && e.side !== state.side) return false;
    if (state.furiaOnly && !e.furia_major) return false;
    if (q) {
      const hay = `${e.title} ${e.description || ""} ${e.category || ""} ${e.igl_call || ""} ${e.one_spot || ""} ${e.major_proof || ""} ${e.furia_major ? "furia major" : ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderRadar() {
  const mapObj = getActiveMap();
  if (!mapObj) return;

  document.getElementById("map-title").textContent = mapObj.name;
  document.getElementById("map-subtitle").textContent = mapObj.subtitle || "Toque no pin da granada para abrir o vídeo";
  const floorBtn = document.getElementById("btn-floor-toggle");
  floorBtn.style.display = mapObj.radar_lower_url ? "inline-flex" : "none";
  floorBtn.textContent = state.nukeLower ? "⬆ Superior (A)" : "⬇ Subsolo (B)";
  floorBtn.classList.toggle("active", state.nukeLower);

  const svg = document.getElementById("radar-svg");
  const execBanner = document.getElementById("active-exec-banner");
  const legendTip = document.getElementById("legend-tip");
  let html = renderBaseMapSvg(mapObj);

  // EXEC PLAYBOOK MODE: draw ALL trajectories of the selected Exec numbered 1..N!
  if (state.listTab === "execs") {
    const mapExecs = getFilteredExecs();
    let activeExec = mapExecs.find(e => e.id === state.selectedExecId) || mapExecs[0];
    if (activeExec) state.selectedExecId = activeExec.id;
    document.getElementById("map-count-tag").textContent = `${mapExecs.length} execs`;
    if (legendTip) legendTip.textContent = "Toque nos números 1–N → abre vídeo";

    if (activeExec) {
      if (execBanner) {
        execBanner.style.display = "flex";
        execBanner.innerHTML = `
          <span>⚡ <strong>${activeExec.title}</strong></span>
          <span class="tag tag-${activeExec.side}">${activeExec.side === "T" ? "TR" : "CT"}</span>
        `;
      }
      const execSteps = (activeExec.steps && activeExec.steps.length)
        ? activeExec.steps
        : (activeExec.lineup_ids || []).map((lid, idx) => ({ lineup_id: lid, role: `J${idx + 1}` }));

      const resolved = execSteps
        .map((st, idx) => ({ ...st, stepNum: idx + 1, item: state.lineups.find(l => l.id === st.lineup_id) }))
        .filter(x => x.item);

      // Draw all parabolic trajectories first
      resolved.forEach(({ item }) => {
        const nm = NADE_META[item.grenade] || NADE_META.smoke;
        const mx = (item.from_x + item.to_x) / 2;
        const my = (item.from_y + item.to_y) / 2 - 5;
        const strokeColor = item.one_spot ? "#34d399" : nm.color;
        html += `
          <path d="M ${item.from_x} ${item.from_y} Q ${mx} ${my} ${item.to_x} ${item.to_y}"
                fill="none" stroke="${strokeColor}" stroke-width="${item.one_spot ? "1.1" : "0.95"}" stroke-dasharray="2.4 1.5"
                class="traj-flow" marker-end="url(#nadeArrow)" opacity="0.94" />
          ${item.one_spot
            ? `<circle cx="${item.from_x}" cy="${item.from_y}" r="3.4" fill="rgba(16,185,129,0.2)" stroke="#34d399" stroke-width="0.65"/>
               <circle cx="${item.from_x}" cy="${item.from_y}" r="1.75" fill="#10b981" stroke="#080c14" stroke-width="0.55"/>
               <text x="${item.from_x}" y="${item.from_y + 5.2}" text-anchor="middle" font-size="2.0" font-weight="900" fill="#6ee7b7" filter="url(#labelShadow)">1 CANTO</text>`
            : `<circle cx="${item.from_x}" cy="${item.from_y}" r="1.65" fill="#080c14" stroke="${nm.color}" stroke-width="0.7"/>`}
        `;
      });

      // Draw numbered clickable destination pins on top (with generous mobile tap hit-target)
      resolved.forEach(({ stepNum, item }) => {
        const nm = NADE_META[item.grenade] || NADE_META.smoke;
        html += `
          <g class="radar-pin" data-id="${item.id}" style="cursor:pointer">
            <circle cx="${item.to_x}" cy="${item.to_y}" r="5.6" fill="transparent"/>
            <circle cx="${item.to_x}" cy="${item.to_y}" r="3.7" fill="#0b1120" stroke="${nm.color}" stroke-width="0.95"/>
            <text x="${item.to_x}" y="${item.to_y + 0.2}" text-anchor="middle" dominant-baseline="middle" font-size="2.7">${nm.icon}</text>
            <circle cx="${item.to_x + 2.8}" cy="${item.to_y - 2.8}" r="1.85" fill="#f59e0b" stroke="#080c14" stroke-width="0.4"/>
            <text x="${item.to_x + 2.8}" y="${item.to_y - 2.65}" text-anchor="middle" dominant-baseline="middle" font-size="2.0" font-weight="900" fill="#080c14">${stepNum}</text>
          </g>
        `;
      });
    } else if (execBanner) {
      execBanner.style.display = "none";
    }

    svg.innerHTML = html;
    svg.querySelectorAll(".radar-pin").forEach(pin => {
      pin.addEventListener("click", () => openPlayer(pin.dataset.id));
    });
    return;
  }

  if (execBanner) execBanner.style.display = "none";
  if (legendTip) legendTip.textContent = "Toque no pin → abre vídeo em loop";

  const items = getFilteredLineups();
  document.getElementById("map-count-tag").textContent = `${items.length} ${items.length === 1 ? "pixel" : "pixels"}`;

  // Draw trajectory for selected or hovered lineup
  const sel = items.find(i => i.id === state.selectedLineupId);
  if (sel) {
    const nm = NADE_META[sel.grenade] || NADE_META.smoke;
    const mx = (sel.from_x + sel.to_x) / 2;
    const my = (sel.from_y + sel.to_y) / 2 - 6;
    html += `
      <path d="M ${sel.from_x} ${sel.from_y} Q ${mx} ${my} ${sel.to_x} ${sel.to_y}"
            fill="none" stroke="${nm.color}" stroke-width="0.9" stroke-dasharray="2.4 1.6"
            class="traj-flow" marker-end="url(#nadeArrow)" />
      <circle cx="${sel.from_x}" cy="${sel.from_y}" r="2.2" fill="#080c14" stroke="${nm.color}" stroke-width="0.8"/>
      <text x="${sel.from_x}" y="${sel.from_y + 4.4}" text-anchor="middle" font-size="2.1" font-weight="800" fill="${nm.color}">ORIGEM</text>
    `;
  }

  // Landing pins (with invisible generous mobile tap hit-target)
  items.forEach(item => {
    const nm = NADE_META[item.grenade] || NADE_META.smoke;
    const isSel = item.id === state.selectedLineupId;
    const r = isSel ? 3.8 : 3.1;
    const sideRing = item.furia_major ? "#facc15" : (item.side === "T" ? "#f59e0b" : "#38bdf8");
    const strokeClr = item.furia_major ? "#facc15" : nm.color;
    html += `
      <g class="radar-pin" data-id="${item.id}" style="cursor:pointer">
        <circle cx="${item.to_x}" cy="${item.to_y}" r="5.5" fill="transparent"/>
        ${item.furia_major ? `<circle cx="${item.to_x}" cy="${item.to_y}" r="${r + 1.35}" fill="none" stroke="#facc15" stroke-width="0.45" opacity="0.65"/>` : ""}
        ${isSel ? `<circle cx="${item.to_x}" cy="${item.to_y}" r="5.5" fill="none" stroke="${strokeClr}" stroke-width="0.65" opacity="0.8"/>` : ""}
        <circle cx="${item.to_x}" cy="${item.to_y}" r="${r}" fill="#0b1120" stroke="${strokeClr}" stroke-width="0.85"/>
        <circle cx="${item.to_x + r * 0.65}" cy="${item.to_y - r * 0.65}" r="1.05" fill="${sideRing}" stroke="#080c14" stroke-width="0.3"/>
        <text x="${item.to_x}" y="${item.to_y + 0.3}" text-anchor="middle" dominant-baseline="middle" font-size="2.7">${nm.icon}</text>
      </g>
    `;
  });

  svg.innerHTML = html;
  svg.querySelectorAll(".radar-pin").forEach(pin => {
    pin.addEventListener("click", () => {
      const id = pin.dataset.id;
      state.selectedLineupId = id;
      renderRadar();
      renderList();
      openPlayer(id);
    });
  });
}

function renderList() {
  const container = document.getElementById("lineup-list");
  const mapObj = getActiveMap();
  const filteredLineups = getFilteredLineups();
  const filteredExecs = getFilteredExecs();

  const filterPanel = document.getElementById("filter-panel");
  if (filterPanel) filterPanel.classList.toggle("execs-mode", state.listTab === "execs");
  document.getElementById("tab-pixels").textContent = `Pixels (${filteredLineups.length})`;
  document.getElementById("tab-execs").textContent = `Execs (${filteredExecs.length})`;
  const listTitleEl = document.getElementById("list-card-title");
  if (listTitleEl) {
    listTitleEl.textContent = state.listTab === "execs" ? "Playbook · Execs" : "Pixels do Mapa";
  }

  if (state.listTab === "execs") {
    const mapExecs = filteredExecs;
    document.getElementById("list-subtitle").textContent = mapExecs.length
      ? `${mapExecs.length} execuções prontas · toque num passo para abrir o vídeo`
      : "Nenhuma execução com esse filtro";
    if (!mapExecs.length) {
      container.innerHTML = `
        <div class="empty-box">
          <h3>Nenhuma execução encontrada em ${mapObj ? mapObj.name : ""}</h3>
          <p>Troque o filtro TR / CT acima ou limpe a busca para ver todas as execuções deste mapa.</p>
        </div>
      `;
      return;
    }
    if (!mapExecs.find(e => e.id === state.selectedExecId)) {
      state.selectedExecId = mapExecs[0].id;
    }
    container.innerHTML = mapExecs.map(ex => {
      const isSel = ex.id === state.selectedExecId;
      const sideLbl = ex.side === "T" ? "TR" : "CT";
      const steps = (ex.steps && ex.steps.length)
        ? ex.steps
        : (ex.lineup_ids || []).map((lid, idx) => ({ lineup_id: lid, role: `J${idx + 1}` }));
      return `
        <div class="exec-card ${isSel ? "selected" : ""} ${ex.furia_major ? "is-furia" : ""}" data-exec-id="${ex.id}">
          <div class="exec-head">
            <div class="exec-badges">
              <span class="tag tag-${ex.side}">${sideLbl}</span>
              ${ex.furia_major ? `<span class="tag tag-furia">🏆 FURIA Major</span>` : ""}
              ${ex.one_spot ? `<span class="tag tag-onespot">📍 1 Canto Só</span>` : ""}
              ${ex.category ? `<span class="tag tag-cat">${ex.category}</span>` : ""}
              ${ex.timing ? `<span class="tag tag-throw">⏱ ${ex.timing}</span>` : ""}
              <button type="button" class="exec-map-btn" data-show-radar="${ex.id}">🗺 ${isSel ? "No radar" : "Ver mapa"}</button>
            </div>
            <div class="exec-title">${ex.title}</div>
          </div>
          <div class="exec-desc">${ex.description}</div>
          ${ex.major_proof ? `<div class="exec-furia-proof">🏆 <strong>PGL Major Singapore 2026:</strong> ${ex.major_proof}</div>` : ""}
          ${ex.one_spot ? `<div class="exec-onespot"><strong>📍 Smokes de 1 canto só:</strong> ${ex.one_spot}</div>` : ""}
          ${ex.igl_call ? `<div class="exec-call"><strong>🎙 Call no mic:</strong> ${ex.igl_call}</div>` : ""}
          <div class="exec-steps">
            ${steps.map((st, idx) => {
              const l = state.lineups.find(x => x.id === st.lineup_id);
              if (!l) return "";
              const nm = NADE_META[l.grenade] || NADE_META.smoke;
              return `
                <button type="button" class="exec-step-btn ${l.one_spot ? "is-onespot" : ""}" onclick="event.stopPropagation(); openPlayer('${l.id}')">
                  <span class="step-num-dot">${idx + 1}</span>
                  <span class="exec-step-body">
                    <span class="exec-step-title">${nm.icon} ${l.title}</span>
                    <span class="exec-step-meta">
                      ${l.furia_major ? `<span class="tag tag-furia">🏆 ${l.pro_player || "FURIA"}</span>` : ""}
                      ${l.one_spot ? `<span class="tag tag-onespot">📍 1 Canto</span>` : ""}
                      <span class="role-pill">${st.role || `J${idx + 1}`}</span>
                      <span class="tag tag-throw">${l.throw_type}</span>
                    </span>
                  </span>
                  <span class="exec-step-play" aria-hidden="true">▶</span>
                </button>
              `;
            }).join("")}
          </div>
          ${ex.post_tip ? `<div class="exec-tip">💡 <strong>Pós-exec:</strong> ${ex.post_tip}</div>` : ""}
        </div>
      `;
    }).join("");

    container.querySelectorAll(".exec-card").forEach(card => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-show-radar]")) return;
        state.selectedExecId = card.dataset.execId;
        renderRadar();
        renderList();
      });
    });

    container.querySelectorAll("[data-show-radar]").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.selectedExecId = btn.dataset.showRadar;
        renderRadar();
        renderList();
        const radarCard = document.getElementById("radar-card");
        if (radarCard) radarCard.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    return;
  }

  const items = filteredLineups;
  document.getElementById("list-subtitle").textContent = items.length
    ? `${items.length} ${items.length === 1 ? "pixel pronto" : "pixels prontos"} para abrir em loop`
    : "Pronto para receber as granadas deste mapa";

  if (!items.length) {
    const totalOnMap = state.lineups.filter(l => l.map_id === state.activeMapId).length;
    container.innerHTML = `
      <div class="empty-box">
        <h3>${totalOnMap ? "Nenhum pixel com esse filtro" : `Mapa ${mapObj ? mapObj.name : ""} pronto para as bombas!`}</h3>
        <p>${totalOnMap
          ? "Limpe os filtros acima (TR/CT, tipo de granada ou favoritos) para ver os outros pixels."
          : "A estrutura do app e o mapa 2D já estão prontos. Agora podemos carregar os pacotes de granadas de 2 em 2 mapas — ou você pode testar clicando em + Pixel."}
        </p>
        <button class="btn btn-primary" onclick="openCreateModal()">+ Cadastrar pixel manual</button>
      </div>
    `;
    return;
  }

  container.innerHTML = items.map(item => {
    const nm = NADE_META[item.grenade] || NADE_META.smoke;
    const sel = item.id === state.selectedLineupId ? "selected" : "";
    const hasVideo = item.video_url || item.youtube_id;
    const sideLbl = item.side === "T" ? "TR" : "CT";
    return `
      <div class="lineup-card ${sel} ${item.furia_major ? "is-furia" : ""}" data-id="${item.id}">
        <div class="nade-badge nade-${item.grenade}">${nm.icon}</div>
        <div class="lineup-meta">
          <div class="lineup-title">${item.title}</div>
          <div class="lineup-sub">
            <span class="tag tag-${item.side}">${sideLbl}</span>
            ${item.furia_major ? `<span class="tag tag-furia">🏆 ${item.pro_player || "FURIA"}</span>` : ""}
            ${item.one_spot ? `<span class="tag tag-onespot">📍 1 Canto</span>` : ""}
            <span class="tag tag-throw">${item.throw_type}</span>
            ${hasVideo ? `<span class="tag tag-video">▶ Vídeo</span>` : (item.furia_major ? `<span class="tag tag-setpos">🎯 Radar + setpos</span>` : "")}
            <span>${item.from_callout} → ${item.to_callout}</span>
          </div>
        </div>
        <button class="fav-btn ${item.favorite ? "active" : ""}" data-fav="${item.id}" title="Favoritar">
          ${item.favorite ? "★" : "☆"}
        </button>
      </div>
    `;
  }).join("");

  container.querySelectorAll(".lineup-card").forEach(card => {
    card.addEventListener("click", (e) => {
      if (e.target.closest("[data-fav]")) return;
      const id = card.dataset.id;
      state.selectedLineupId = id;
      renderRadar();
      renderList();
      openPlayer(id);
    });
  });

  container.querySelectorAll("[data-fav]").forEach(btn => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await toggleFavorite(btn.dataset.fav);
    });
  });
}

async function toggleFavorite(id) {
  const target = state.lineups.find(l => l.id === id);
  if (!target) return;

  if (state.staticMode) {
    target.favorite = !target.favorite;
    const favMap = lsGet(LS_FAVS, {});
    favMap[id] = target.favorite;
    lsSet(LS_FAVS, favMap);
  } else if (item.furia_major) {
    stage.classList.remove("is-short");
    stage.classList.add("is-furia-stage");
    stage.innerHTML = renderFuriaMajorStage(item, nm);
    const copyBtn = document.getElementById("btn-furia-copy-setpos");
    if (copyBtn && item.setpos) {
      copyBtn.onclick = () => {
        navigator.clipboard?.writeText(item.setpos).catch(() => {});
        showToast("setpos do Major copiado! Cole no console do CS2");
      };
    }
  } else {
    const res = await fetch(`/api/lineups/${id}/favorite`, { method: "POST" });
    if (!res.ok) return;
    const data = await res.json();
    target.favorite = data.favorite;
  }

  renderAll();
  if (document.getElementById("player-modal").classList.contains("open") && state.selectedLineupId === id) {
    renderPlayerModal(target);
  }
  showToast(target.favorite ? "Salvo nos seus Favoritos ★" : "Removido dos Favoritos");
}

function syncBodyModalLock() {
  const anyOpen = !!document.querySelector(".modal-backdrop.open");
  document.body.classList.toggle("modal-open", anyOpen);
}

// ==================== LOOPING VIDEO PLAYER MODAL ====================
function openPlayer(id) {
  const item = state.lineups.find(l => l.id === id);
  if (!item) return;
  state.selectedLineupId = id;
  state.playerSpeed = 1;
  state.playerZoom = false;
  renderPlayerModal(item);
  document.getElementById("player-modal").classList.add("open");
  syncBodyModalLock();
}

function renderFuriaMajorStage(item, nm) {
  const mapObj = state.maps.find(m => m.id === item.map_id) || getActiveMap();
  const minX = Math.min(item.from_x, item.to_x);
  const maxX = Math.max(item.from_x, item.to_x);
  const minY = Math.min(item.from_y, item.to_y);
  const maxY = Math.max(item.from_y, item.to_y);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const spanX = Math.max(maxX - minX + 26, 46);
  const spanY = Math.max(maxY - minY + 22, spanX * 0.625);
  const vw = Math.min(100, Math.max(spanX, spanY * 1.6));
  const vh = Math.min(100, vw * 0.625);
  const vx = Math.max(0, Math.min(100 - vw, cx - vw / 2));
  const vy = Math.max(0, Math.min(100 - vh, cy - vh / 2));
  const mx = (item.from_x + item.to_x) / 2;
  const my = (item.from_y + item.to_y) / 2 - 4.5;
  const baseSvg = renderBaseMapSvg(mapObj, { forceLabels: false })
    .replaceAll('id="tacGrid"', 'id="tacGridFuria"')
    .replaceAll('url(#tacGrid)', 'url(#tacGridFuria)')
    .replaceAll('id="nadeArrow"', 'id="nadeArrowFuria"')
    .replaceAll('url(#nadeArrow)', 'url(#nadeArrowFuria)')
    .replaceAll('id="labelShadow"', 'id="labelShadowFuria"')
    .replaceAll('url(#labelShadow)', 'url(#labelShadowFuria)');

  return `
    <div class="furia-stage-inner">
      <div class="furia-stage-head">
        <span class="furia-stage-brand">🏆 FURIA · ${item.pro_player || "PGL Major 2026"}</span>
        <span class="throw-pill-big">${item.throw_type}</span>
      </div>
      <div class="furia-radar-frame">
        <svg viewBox="${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}" preserveAspectRatio="xMidYMid slice">
          ${baseSvg}
          <path d="M ${item.from_x} ${item.from_y} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${item.to_x} ${item.to_y}"
                fill="none" stroke="#facc15" stroke-width="0.95" stroke-dasharray="2.1 1.3"
                class="traj-flow" marker-end="url(#nadeArrowFuria)" />
          <circle cx="${item.from_x}" cy="${item.from_y}" r="3.4" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="0.6"/>
          <circle cx="${item.from_x}" cy="${item.from_y}" r="1.7" fill="#080c14" stroke="#38bdf8" stroke-width="0.8"/>
          <text x="${item.from_x}" y="${item.from_y + 4.8}" text-anchor="middle" font-size="2.3" font-weight="900" fill="#7dd3fc" filter="url(#labelShadowFuria)">VOCÊ</text>
          <circle cx="${item.to_x}" cy="${item.to_y}" r="3.6" fill="#0b1120" stroke="#facc15" stroke-width="0.9"/>
          <text x="${item.to_x}" y="${item.to_y + 0.3}" text-anchor="middle" dominant-baseline="middle" font-size="2.6">${nm.icon}</text>
          <text x="${item.to_x}" y="${item.to_y - 4.7}" text-anchor="middle" font-size="2.2" font-weight="900" fill="#fde047" filter="url(#labelShadowFuria)">CAI AQUI</text>
        </svg>
      </div>
      <div class="furia-proof-bar">
        <div class="furia-proof-match">📍 ${item.major_event || "PGL Major Singapore 2026"} · ${item.major_match || "Demo oficial HLTV"}</div>
        <div class="furia-proof-stat">${item.major_proof || "Extraída direto da demo oficial da FURIA no Major."}</div>
      </div>
      <div class="furia-stage-actions">
        <button type="button" class="btn btn-primary" id="btn-furia-copy-setpos">📋 Copiar setpos exato da demo</button>
      </div>
    </div>
  `;
}

function renderPlayerModal(item) {
  const nm = NADE_META[item.grenade] || NADE_META.smoke;
  document.getElementById("p-title").textContent = item.title;
  document.getElementById("p-badges").innerHTML = `
    <span class="tag tag-${item.side}">${item.side === "T" ? "TR" : "CT"}</span>
    ${item.furia_major ? `<span class="tag tag-furia">🏆 FURIA · ${item.pro_player || "Major"}</span>` : ""}
    ${item.one_spot ? `<span class="tag tag-onespot">📍 1 Canto Só</span>` : ""}
    <span class="tag tag-throw">${nm.icon} ${nm.label}</span>
    <span class="tag tag-throw">${item.difficulty || "Fácil"}</span>
  `;
  document.getElementById("p-from").textContent = item.from_callout;
  document.getElementById("p-to").textContent = item.to_callout;
  document.getElementById("p-aim").textContent = item.aim_guide;
  document.getElementById("p-why").textContent = item.why_use ? `💡 Por que usar: ${item.why_use}` : "";
  document.getElementById("btn-p-fav").textContent = item.favorite ? "★ Favoritado" : "☆ Favoritar";
  document.getElementById("btn-p-setpos").style.display = item.setpos ? "inline-flex" : "none";
  document.getElementById("btn-p-delete").style.display = item.custom ? "inline-flex" : "none";
  document.getElementById("p-yt-url").value = item.youtube_id ? `https://youtu.be/${item.youtube_id}` : "";
  document.getElementById("p-yt-start").value = item.video_start || 0;
  document.getElementById("p-yt-end").value = item.video_end || 0;
  document.getElementById("media-attach-panel").open = false;

  const stage = document.getElementById("video-stage");
  stage.classList.toggle("zoomed", state.playerZoom);
  stage.classList.toggle("is-short", !!(item.youtube_id && item.is_short));
  stage.classList.remove("is-furia-stage");

  if (item.video_url) {
    stage.classList.remove("is-short");
    const isGif = item.video_url.toLowerCase().endsWith(".gif");
    if (isGif) {
      stage.innerHTML = `
        <div class="stage-overlay-top"><span class="throw-pill-big">${item.throw_type}</span></div>
        <img src="${item.video_url}" style="width:100%;height:100%;object-fit:cover" alt="${item.title}"/>
      `;
    } else if (item.furia_major) {
    stage.classList.remove("is-short");
    stage.classList.add("is-furia-stage");
    stage.innerHTML = renderFuriaMajorStage(item, nm);
    const copyBtn = document.getElementById("btn-furia-copy-setpos");
    if (copyBtn && item.setpos) {
      copyBtn.onclick = () => {
        navigator.clipboard?.writeText(item.setpos).catch(() => {});
        showToast("setpos do Major copiado! Cole no console do CS2");
      };
    }
  } else {
      stage.innerHTML = `
        <div class="stage-overlay-top"><span class="throw-pill-big">${item.throw_type}</span></div>
        <video id="loop-video" src="${item.video_url}" autoplay loop muted playsinline></video>
        <div class="stage-controls">
          <button class="stage-btn ${state.playerSpeed === 0.5 ? "active" : ""}" id="btn-slow">0.5x</button>
          <button class="stage-btn ${state.playerZoom ? "active" : ""}" id="btn-zoom">🔍 Zoom Mira</button>
        </div>
      `;
      const vid = document.getElementById("loop-video");
      vid.playbackRate = state.playerSpeed;
      document.getElementById("btn-slow").onclick = () => {
        state.playerSpeed = state.playerSpeed === 1 ? 0.5 : 1;
        vid.playbackRate = state.playerSpeed;
        document.getElementById("btn-slow").classList.toggle("active", state.playerSpeed === 0.5);
      };
      document.getElementById("btn-zoom").onclick = () => {
        state.playerZoom = !state.playerZoom;
        stage.classList.toggle("zoomed", state.playerZoom);
        document.getElementById("btn-zoom").classList.toggle("active", state.playerZoom);
      };
    }
  } else if (item.youtube_id) {
    const params = new URLSearchParams({
      autoplay: "1",
      mute: "1",
      loop: "1",
      playlist: item.youtube_id,
      playsinline: "1",
      rel: "0",
      modestbranding: "1",
    });
    if (item.video_start > 0) params.set("start", String(item.video_start));
    if (item.video_end > 0) params.set("end", String(item.video_end));
    const ytHref = item.is_short
      ? `https://www.youtube.com/shorts/${item.youtube_id}`
      : `https://www.youtube.com/watch?v=${item.youtube_id}`;
    stage.innerHTML = `
      <div class="stage-overlay-top">
        <span class="throw-pill-big">${item.throw_type}</span>
        <a href="${ytHref}" target="_blank" rel="noopener" class="stage-btn" style="pointer-events:auto;text-decoration:none">YouTube ↗</a>
      </div>
      <iframe src="https://www.youtube.com/embed/${item.youtube_id}?${params.toString()}"
              allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>
    `;
  } else if (item.furia_major) {
    stage.classList.remove("is-short");
    stage.classList.add("is-furia-stage");
    stage.innerHTML = renderFuriaMajorStage(item, nm);
    const copyBtn = document.getElementById("btn-furia-copy-setpos");
    if (copyBtn && item.setpos) {
      copyBtn.onclick = () => {
        navigator.clipboard?.writeText(item.setpos).catch(() => {});
        showToast("setpos do Major copiado! Cole no console do CS2");
      };
    }
  } else {
    stage.classList.remove("is-short");
    stage.innerHTML = `
      <div class="storyboard-fallback">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <span class="throw-pill-big">${item.throw_type}</span>
          <span class="tag tag-throw">Sem clipe ainda</span>
        </div>
        <div class="step-row">
          <div class="step-box">
            <div class="num">1. Encoste</div>
            <div class="val">${item.from_callout}</div>
          </div>
          <div class="step-box">
            <div class="num">2. Mire</div>
            <div class="val">${item.aim_guide.slice(0, 48)}${item.aim_guide.length > 48 ? "…" : ""}</div>
          </div>
          <div class="step-box">
            <div class="num">3. Jogue</div>
            <div class="val">${item.throw_type} → ${item.to_callout}</div>
          </div>
        </div>
        <div style="display:flex;justify-content:center">
          <button class="btn btn-primary" onclick="document.getElementById('media-attach-panel').open = true">
            🎬 Anexar vídeo curto (.mp4 / YouTube)
          </button>
        </div>
      </div>
    `;
  }
}

function stepPlayer(dir) {
  const items = getFilteredLineups();
  if (!items.length) return;
  const idx = items.findIndex(x => x.id === state.selectedLineupId);
  const next = items[(idx + dir + items.length) % items.length];
  openPlayer(next.id);
}

// ==================== NEW PIXEL MODAL & 2D PICKER ====================
function openCreateModal() {
  const mapObj = getActiveMap();
  document.getElementById("c-map-name").textContent = mapObj ? mapObj.name : "";
  document.getElementById("create-form").reset();
  state.pickStep = 0;
  state.pickFrom = { x: 50, y: 78 };
  state.pickTo = { x: 50, y: 38 };
  renderPickerMap();
  document.getElementById("create-modal").classList.add("open");
  syncBodyModalLock();
}

function renderPickerMap() {
  const mapObj = getActiveMap();
  const svg = document.getElementById("picker-svg");
  let html = renderBaseMapSvg(mapObj, { forceLabels: false });
  html += `
    <line x1="${state.pickFrom.x}" y1="${state.pickFrom.y}" x2="${state.pickTo.x}" y2="${state.pickTo.y}"
          stroke="#f59e0b" stroke-width="0.9" stroke-dasharray="2 1.5" marker-end="url(#nadeArrow)"/>
    <circle cx="${state.pickFrom.x}" cy="${state.pickFrom.y}" r="2.6" fill="#080c14" stroke="#38bdf8" stroke-width="0.9"/>
    <text x="${state.pickFrom.x}" y="${state.pickFrom.y + 4.8}" text-anchor="middle" font-size="2.3" font-weight="800" fill="#38bdf8">VOCÊ</text>
    <circle cx="${state.pickTo.x}" cy="${state.pickTo.y}" r="2.8" fill="#f59e0b" stroke="#080c14" stroke-width="0.6"/>
    <text x="${state.pickTo.x}" y="${state.pickTo.y - 4.2}" text-anchor="middle" font-size="2.3" font-weight="800" fill="#f59e0b">BOMBA</text>
  `;
  svg.innerHTML = html;
  document.getElementById("c-pick-hint").textContent = state.pickStep === 0
    ? "Toque no mapa para marcar ONDE VOCÊ FICA (azul)"
    : "Agora toque no mapa para marcar ONDE A BOMBA CAI (amarelo)";
}

function renderAll() {
  renderMapStrip();
  renderRadar();
  renderList();
}

// ==================== EVENT WIRING ====================
document.getElementById("side-filter").querySelectorAll(".seg-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    state.side = btn.dataset.side;
    document.querySelectorAll("#side-filter .seg-btn").forEach(b => {
      b.classList.remove("active", "side-T", "side-CT");
    });
    btn.classList.add("active");
    if (state.side === "T") btn.classList.add("side-T");
    if (state.side === "CT") btn.classList.add("side-CT");
    renderRadar();
    renderList();
  });
});

document.getElementById("nade-filter").querySelectorAll(".nade-chip").forEach(chip => {
  chip.addEventListener("click", () => {
    state.nade = chip.dataset.nade;
    document.querySelectorAll("#nade-filter .nade-chip").forEach(c => c.classList.remove("active"));
    chip.classList.add("active");
    renderRadar();
    renderList();
  });
});

document.getElementById("btn-fav-only").addEventListener("click", (e) => {
  state.favOnly = !state.favOnly;
  e.currentTarget.classList.toggle("active", state.favOnly);
  renderRadar();
  renderList();
});

document.getElementById("btn-furia-only").addEventListener("click", (e) => {
  state.furiaOnly = !state.furiaOnly;
  e.currentTarget.classList.toggle("active", state.furiaOnly);
  renderAll();
});

document.getElementById("search-input").addEventListener("input", (e) => {
  state.search = e.target.value;
  renderRadar();
  renderList();
});

document.getElementById("tab-pixels").addEventListener("click", () => {
  state.listTab = "pixels";
  document.getElementById("tab-pixels").classList.add("active");
  document.getElementById("tab-execs").classList.remove("active");
  renderRadar();
  renderList();
});

document.getElementById("tab-execs").addEventListener("click", () => {
  state.listTab = "execs";
  document.getElementById("tab-execs").classList.add("active");
  document.getElementById("tab-pixels").classList.remove("active");
  renderRadar();
  renderList();
});

// Player modal actions
document.getElementById("btn-close-player").onclick = () => {
  document.getElementById("player-modal").classList.remove("open");
  document.getElementById("video-stage").innerHTML = "";
  syncBodyModalLock();
};
document.getElementById("player-modal").addEventListener("click", (e) => {
  if (e.target.id === "player-modal") {
    document.getElementById("btn-close-player").click();
  }
});
document.getElementById("btn-p-fav").onclick = () => toggleFavorite(state.selectedLineupId);
document.getElementById("btn-p-prev").onclick = () => stepPlayer(-1);
document.getElementById("btn-p-next").onclick = () => stepPlayer(1);
document.getElementById("btn-p-setpos").onclick = () => {
  const item = state.lineups.find(l => l.id === state.selectedLineupId);
  if (item && item.setpos) {
    navigator.clipboard?.writeText(item.setpos).catch(() => {});
    showToast("setpos copiado! Cole no console do CS2");
  }
};
document.getElementById("btn-p-delete").onclick = async () => {
  const id = state.selectedLineupId;
  if (!id || !confirm("Excluir este pixel?")) return;
  if (state.staticMode) {
    const customs = lsGet(LS_CUSTOM, []).filter(x => x.id !== id);
    lsSet(LS_CUSTOM, customs);
    state.lineups = state.lineups.filter(x => x.id !== id);
    document.getElementById("btn-close-player").click();
    renderAll();
    showToast("Pixel removido deste aparelho");
    return;
  }
  const res = await fetch(`/api/lineups/${id}`, { method: "DELETE" });
  if (res.ok) {
    document.getElementById("btn-close-player").click();
    await fetchData();
    showToast("Pixel removido");
  }
};

document.getElementById("btn-save-yt").onclick = async () => {
  const id = state.selectedLineupId;
  const youtube_url = document.getElementById("p-yt-url").value.trim();
  const video_start = parseInt(document.getElementById("p-yt-start").value || "0", 10);
  const video_end = parseInt(document.getElementById("p-yt-end").value || "0", 10);

  if (state.staticMode) {
    const yt_id = extractYoutubeId(youtube_url);
    if (youtube_url && !yt_id) {
      showToast("Link do YouTube inválido");
      return;
    }
    const patch = {
      youtube_id: yt_id,
      is_short: youtube_url.includes("/shorts/"),
      video_start: Math.max(0, video_start || 0),
      video_end: Math.max(0, video_end || 0),
      video_url: "",
    };
    const overrides = lsGet(LS_OVERRIDES, {});
    overrides[id] = patch;
    lsSet(LS_OVERRIDES, overrides);
    const target = state.lineups.find(x => x.id === id);
    if (target) Object.assign(target, patch);
    renderAll();
    renderPlayerModal(target);
    showToast("Vídeo salvo neste aparelho!");
    return;
  }

  const res = await fetch(`/api/lineups/${id}/youtube`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ youtube_url, video_start, video_end }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    showToast(err.detail || "Link inválido");
    return;
  }
  const updated = await res.json();
  const idx = state.lineups.findIndex(x => x.id === id);
  if (idx >= 0) state.lineups[idx] = updated;
  renderAll();
  renderPlayerModal(updated);
  showToast("Vídeo YouTube salvo!");
};

document.getElementById("p-file-upload").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file || !state.selectedLineupId) return;
  const fd = new FormData();
  fd.append("file", file);
  showToast("Enviando vídeo...");
  const res = await fetch(`/api/lineups/${state.selectedLineupId}/upload`, { method: "POST", body: fd });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    showToast(err.detail || "Erro no upload");
    return;
  }
  const updated = await res.json();
  const idx = state.lineups.findIndex(x => x.id === updated.id);
  if (idx >= 0) state.lineups[idx] = updated;
  renderAll();
  renderPlayerModal(updated);
  showToast("Clipe em loop salvo!");
  e.target.value = "";
});

// Create modal & map picker
document.getElementById("btn-new-pixel").onclick = openCreateModal;
document.getElementById("btn-close-create").onclick = () => {
  document.getElementById("create-modal").classList.remove("open");
  syncBodyModalLock();
};
document.getElementById("btn-cancel-create").onclick = () => {
  document.getElementById("create-modal").classList.remove("open");
  syncBodyModalLock();
};
document.getElementById("create-modal").addEventListener("click", (e) => {
  if (e.target.id === "create-modal") {
    document.getElementById("create-modal").classList.remove("open");
    syncBodyModalLock();
  }
});

document.getElementById("picker-svg").addEventListener("click", (e) => {
  const rect = e.currentTarget.getBoundingClientRect();
  const x = Math.max(4, Math.min(96, ((e.clientX - rect.left) / rect.width) * 100));
  const y = Math.max(4, Math.min(96, ((e.clientY - rect.top) / rect.height) * 100));
  if (state.pickStep === 0) {
    state.pickFrom = { x, y };
    state.pickStep = 1;
  } else if (item.furia_major) {
    stage.classList.remove("is-short");
    stage.classList.add("is-furia-stage");
    stage.innerHTML = renderFuriaMajorStage(item, nm);
    const copyBtn = document.getElementById("btn-furia-copy-setpos");
    if (copyBtn && item.setpos) {
      copyBtn.onclick = () => {
        navigator.clipboard?.writeText(item.setpos).catch(() => {});
        showToast("setpos do Major copiado! Cole no console do CS2");
      };
    }
  } else {
    state.pickTo = { x, y };
    state.pickStep = 0;
  }
  renderPickerMap();
});

document.getElementById("create-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const ytRaw = document.getElementById("c-yt").value.trim();
  const payload = {
    map_id: state.activeMapId,
    title: document.getElementById("c-title").value.trim(),
    side: document.getElementById("c-side").value,
    grenade: document.getElementById("c-grenade").value,
    throw_type: document.getElementById("c-throw").value,
    difficulty: document.getElementById("c-diff").value,
    from_callout: document.getElementById("c-from").value.trim(),
    to_callout: document.getElementById("c-to").value.trim(),
    from_x: Math.round(state.pickFrom.x * 10) / 10,
    from_y: Math.round(state.pickFrom.y * 10) / 10,
    to_x: Math.round(state.pickTo.x * 10) / 10,
    to_y: Math.round(state.pickTo.y * 10) / 10,
    aim_guide: document.getElementById("c-aim").value.trim(),
    youtube_url: ytRaw,
    setpos: document.getElementById("c-setpos").value.trim(),
  };

  if (state.staticMode) {
    const created = {
      id: `local-${Date.now().toString(36)}`,
      ...payload,
      why_use: "",
      video_url: "",
      youtube_id: extractYoutubeId(ytRaw),
      is_short: ytRaw.includes("/shorts/"),
      video_start: 0,
      video_end: 0,
      favorite: true,
      custom: true,
    };
    const customs = lsGet(LS_CUSTOM, []);
    customs.unshift(created);
    lsSet(LS_CUSTOM, customs);
    state.lineups.unshift(created);
    document.getElementById("create-modal").classList.remove("open");
    syncBodyModalLock();
    renderAll();
    openPlayer(created.id);
    showToast("Pixel salvo no seu celular! ★");
    return;
  }

  const res = await fetch("/api/lineups", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    showToast("Erro ao salvar pixel");
    return;
  }
  const created = await res.json();

  const vidFile = document.getElementById("c-video-file").files[0];
  if (vidFile) {
    const fd = new FormData();
    fd.append("file", vidFile);
    await fetch(`/api/lineups/${created.id}/upload`, { method: "POST", body: fd });
  }

  document.getElementById("create-modal").classList.remove("open");
  syncBodyModalLock();
  await fetchData();
  openPlayer(created.id);
  showToast("Pixel criado!");
});

// Client-side / Server CFG download
document.getElementById("btn-cfg").onclick = () => {
  if (!state.staticMode) {
    window.location.href = "/api/practice-cfg";
    return;
  }
  const blob = new Blob([PRACTICE_CFG_TEXT], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "treino_granadas.cfg";
  a.click();
  URL.revokeObjectURL(a.href);
  showToast("treino_granadas.cfg baixada!");
};

// QR / Share Modal
document.getElementById("btn-qr").onclick = () => {
  const shareUrl = state.staticMode ? window.location.href.split("#")[0] : state.mobileUrl;
  state.mobileUrl = shareUrl;
  document.getElementById("mobile-url-text").textContent = shareUrl;
  const qrBox = document.getElementById("qr-frame-box");
  if (state.staticMode) {
    qrBox.style.display = "none";
    document.getElementById("qr-modal-title").textContent = "Compartilhar com o Time";
  } else if (item.furia_major) {
    stage.classList.remove("is-short");
    stage.classList.add("is-furia-stage");
    stage.innerHTML = renderFuriaMajorStage(item, nm);
    const copyBtn = document.getElementById("btn-furia-copy-setpos");
    if (copyBtn && item.setpos) {
      copyBtn.onclick = () => {
        navigator.clipboard?.writeText(item.setpos).catch(() => {});
        showToast("setpos do Major copiado! Cole no console do CS2");
      };
    }
  } else {
    qrBox.style.display = "grid";
    document.getElementById("qr-img").src = `/api/qr.svg?t=${Date.now()}`;
    document.getElementById("qr-modal-title").textContent = "Abrir no Celular (Wi-Fi)";
  }
  const nativeBtn = document.getElementById("btn-native-share");
  nativeBtn.style.display = navigator.share ? "inline-flex" : "none";
  document.getElementById("qr-modal").classList.add("open");
  syncBodyModalLock();
};
document.getElementById("btn-native-share").onclick = () => {
  navigator.share?.({
    title: "CS2 Pixels · Lineups Mobile",
    text: "192 pixels (incluindo 30 bombas oficiais da FURIA no PGL Major 2026 + combos de 1 canto só) e 47 execuções nos 7 mapas do CS2!",
    url: state.mobileUrl,
  }).catch(() => {});
};
document.getElementById("btn-close-qr").onclick = () => {
  document.getElementById("qr-modal").classList.remove("open");
  syncBodyModalLock();
};
document.getElementById("qr-modal").addEventListener("click", (e) => {
  if (e.target.id === "qr-modal") {
    document.getElementById("qr-modal").classList.remove("open");
    syncBodyModalLock();
  }
});
document.getElementById("btn-copy-url").onclick = () => {
  if (state.mobileUrl) {
    navigator.clipboard?.writeText(state.mobileUrl).catch(() => {});
    showToast("Link copiado! Mande no Discord/WhatsApp");
  }
};

// Register PWA Service Worker when hosted over HTTPS or localhost
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

// Expose for inline handlers
window.openPlayer = openPlayer;
window.openCreateModal = openCreateModal;

// Callouts & Nuke floor toggles
document.getElementById("btn-callouts-toggle").addEventListener("click", (e) => {
  state.showCallouts = !state.showCallouts;
  e.currentTarget.classList.toggle("active", state.showCallouts);
  renderRadar();
});

document.getElementById("btn-floor-toggle").addEventListener("click", () => {
  state.nukeLower = !state.nukeLower;
  renderRadar();
});

// Auto-snap origin pin on real CS2 minimap when user pastes a setpos command
document.getElementById("c-setpos").addEventListener("input", (e) => {
  const m = e.target.value.match(/setpos(?:_exact)?\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/i);
  const mapObj = getActiveMap();
  if (m && mapObj && mapObj.overview) {
    const wx = parseFloat(m[1]);
    const wy = parseFloat(m[2]);
    const { pos_x, pos_y, scale } = mapObj.overview;
    const rx = ((wx - pos_x) / scale) / 10.24;
    const ry = ((pos_y - wy) / scale) / 10.24;
    if (rx >= 0 && rx <= 100 && ry >= 0 && ry <= 100) {
      state.pickFrom = { x: rx, y: ry };
      renderPickerMap();
      showToast("Origem alinhada no minimapa pelo setpos!");
    }
  }
});

fetchInfo();
fetchData();
