// MacauLife — app logic (vanilla JS, no framework)
// Depends on: Leaflet (window.L), I18N table from i18n.js

(function () {
  "use strict";

  const state = {
    lang: localStorage.getItem("ml-lang") || "zh",
    theme: localStorage.getItem("ml-theme") || "light",
    tab: "home",
    routeData: null,   // { bounds, routes: [...] }
    stopsByCode: {},   // parentCode -> stop record (with .routes = [codes])
    map: null,
    allRoutesLayer: null,
    routeLayers: {},   // code -> [L.Polyline, ...]
    hotMarkers: null,  // L.LayerGroup for the currently selected route's stop pins
    fxData: null
  };

  // ---------------- i18n / theme / tabs ----------------
  function applyTranslations() {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(state.lang, el.getAttribute("data-i18n"));
    });
    document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
      el.setAttribute("placeholder", t(state.lang, el.getAttribute("data-i18n-ph")));
    });
    document.querySelectorAll(".lang-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.lang === state.lang);
    });
    document.documentElement.lang = state.lang === "zh" ? "zh-Hant" : state.lang;
  }

  function setLang(lang) {
    state.lang = lang;
    localStorage.setItem("ml-lang", lang);
    applyTranslations();
    renderHeroDate();
    renderHolidays();
    renderSignalTable();
    renderCivicCards();
    if (state.routeData) {
      populateRouteList();
      renderRouteTable();
      applyRouteFilter(document.getElementById("route-search").value);
    }
  }

  function setTheme(theme) {
    state.theme = theme;
    localStorage.setItem("ml-theme", theme);
    document.documentElement.classList.toggle("dark", theme === "dark");
  }

  function gotoTab(tab) {
    state.tab = tab;
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    document.getElementById("view-" + tab).classList.add("active");
    document.querySelectorAll(".tab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    if (tab === "map" && state.map) {
      setTimeout(() => {
        state.map.invalidateSize();
        if (state.routeData) applyRouteFilter(state.lastQuery || "");
      }, 60);
    }
  }

  document.querySelectorAll(".lang-btn").forEach((b) => b.addEventListener("click", () => setLang(b.dataset.lang)));
  document.querySelectorAll(".tab-btn").forEach((b) => b.addEventListener("click", () => gotoTab(b.dataset.tab)));
  document.querySelectorAll("[data-goto]").forEach((b) => b.addEventListener("click", () => gotoTab(b.dataset.goto)));
  document.getElementById("theme-toggle").addEventListener("click", () => setTheme(state.theme === "dark" ? "light" : "dark"));

  function renderHeroDate() {
    const loc = state.lang === "zh" ? "zh-Hant" : state.lang === "pt" ? "pt-PT" : "en-GB";
    const d = new Date();
    document.getElementById("hero-date").textContent = d.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }

  // ---------------- Leaflet map ----------------
  function initMap() {
    const map = L.map("leaflet-map", { zoomControl: true }).setView([22.1736, 113.552], 13);
    state.map = map;

    const osm = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: "&copy; OpenStreetMap contributors"
    }).addTo(map);

    const positron = L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
      maxZoom: 20, attribution: "&copy; OpenStreetMap contributors &copy; CARTO"
    });

    const darkMatter = L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
      maxZoom: 20, attribution: "&copy; OpenStreetMap contributors &copy; CARTO"
    });

    const esriSat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 19, attribution: "Tiles &copy; Esri — Esri, Maxar, Earthstar Geographics"
    });

    L.control.layers({
      "OpenStreetMap (streets, shops & POIs)": osm,
      "CartoDB Positron (light)": positron,
      "CartoDB Dark Matter (dark)": darkMatter,
      "Esri World Imagery (satellite)": esriSat
    }, {}, { position: "topright", collapsed: true }).addTo(map);

    // ---- Locate Me control ----
    const LocateControl = L.Control.extend({
      options: { position: "topleft" },
      onAdd: function () {
        const div = L.DomUtil.create("div", "leaflet-bar leaflet-control leaflet-control-locate");
        div.title = "Locate me";
        div.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="#17486b" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';
        L.DomEvent.disableClickPropagation(div);
        div.addEventListener("click", locateMe);
        return div;
      }
    });
    map.addControl(new LocateControl());

    state.allRoutesLayer = L.layerGroup().addTo(map);
    state.hotMarkers = L.layerGroup().addTo(map);
  }

  let locateMarker = null;
  function locateMe() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      const ll = [pos.coords.latitude, pos.coords.longitude];
      if (locateMarker) state.map.removeLayer(locateMarker);
      locateMarker = L.circleMarker(ll, { radius: 8, color: "#2563eb", fillColor: "#60a5fa", fillOpacity: 0.9, weight: 2 }).addTo(state.map);
      state.map.setView(ll, 16);
    }, () => {}, { enableHighAccuracy: true, timeout: 8000 });
  }

  // ---------------- bus route data ----------------
  function loadBusData() {
    Promise.all([
      fetch("data/routes.json").then((r) => r.json()),
      fetch("data/stops.json").then((r) => r.json())
    ]).then(([routeData, stops]) => {
      state.routeData = routeData;
      stops.forEach((s) => { state.stopsByCode[s.code] = s; });
      buildRouteLayers();
      populateRouteList();
      renderRouteTable();
      applyRouteFilter("");
      const b = routeData.bounds;
      state.map.fitBounds([b[0], b[1]], { padding: [20, 20] });
    }).catch(() => {
      document.getElementById("map-status").textContent = "Could not load bus route data (data/routes.json & data/stops.json).";
    });
  }

  function buildRouteLayers() {
    state.routeLayers = {};
    state.routeData.routes.forEach((route) => {
      const lines = route.paths.map((pts) =>
        L.polyline(pts, { color: "#64748b", weight: 2, opacity: 0.55 }).addTo(state.allRoutesLayer)
      );
      state.routeLayers[route.code] = lines;
    });
  }

  function populateRouteList() {
    const dl = document.getElementById("route-list");
    dl.innerHTML = "";
    state.routeData.routes.forEach((r) => {
      const opt = document.createElement("option");
      opt.value = r.code;
      opt.label = (state.lang === "zh" ? r.cht : r.por) || r.code;
      dl.appendChild(opt);
    });
  }

  function renderRouteTable() {
    const body = document.getElementById("route-table-body");
    body.innerHTML = "";
    state.routeData.routes.forEach((r) => {
      const tr = document.createElement("tr");
      tr.className = "route-row border-t border-slate-100 dark:border-slate-700";
      tr.dataset.code = r.code;
      tr.innerHTML =
        '<td class="px-3 py-2"><span class="route-badge">' + r.code + "</span></td>" +
        '<td class="px-3 py-2">' + (r.cht || "—") + "</td>" +
        '<td class="px-3 py-2">' + (r.por || "—") + "</td>" +
        '<td class="px-3 py-2">' + (r.agency || "—") + "</td>";
      tr.addEventListener("click", () => {
        document.getElementById("route-search").value = r.code;
        applyRouteFilter(r.code);
      });
      body.appendChild(tr);
    });
  }

  function matchRoutes(query) {
    if (!state.routeData) return [];
    const q = (query || "").trim().toUpperCase();
    if (!q) return [];
    const exact = state.routeData.routes.filter((r) => r.code.toUpperCase() === q);
    if (exact.length) return exact;
    return state.routeData.routes.filter(
      (r) =>
        r.code.toUpperCase().indexOf(q) === 0 ||
        (r.cht && r.cht.indexOf(query.trim()) !== -1) ||
        (r.por && r.por.toUpperCase().indexOf(q) !== -1)
    );
  }

  function stopLabel(rec) {
    return state.lang === "zh" ? rec.cht || rec.por : rec.por || rec.cht;
  }

  function applyRouteFilter(query) {
    if (!state.routeData) return;
    state.lastQuery = query;
    const matches = matchRoutes(query);
    const matchSet = new Set(matches.map((r) => r.code));
    const anyFilter = (query || "").trim().length > 0;

    Object.keys(state.routeLayers).forEach((code) => {
      const hot = anyFilter && matchSet.has(code);
      state.routeLayers[code].forEach((line) => {
        if (hot) {
          line.setStyle({ color: "#e11d48", weight: 5, opacity: 1 });
          line.bringToFront();
          const el = line.getElement && line.getElement();
          if (el) el.classList.add("route-hot-glow");
        } else {
          line.setStyle({ color: "#64748b", weight: 2, opacity: anyFilter ? 0.12 : 0.55 });
          const el = line.getElement && line.getElement();
          if (el) el.classList.remove("route-hot-glow");
        }
      });
    });

    state.hotMarkers.clearLayers();

    if (anyFilter && matches.length) {
      const allPts = [];
      matches.forEach((r) => r.paths.forEach((pts) => allPts.push(...pts)));
      if (allPts.length) state.map.fitBounds(allPts, { padding: [40, 40] });
      matches.forEach((r) => addStopMarkersForRoute(r));
    } else if (!anyFilter && state.routeData) {
      const b = state.routeData.bounds;
      state.map.fitBounds([b[0], b[1]], { padding: [20, 20] });
    }

    const status = document.getElementById("map-status");
    if (!anyFilter) {
      status.textContent = t(state.lang, "map.statusAll", { n: state.routeData.routes.length });
    } else if (matches.length) {
      status.textContent = t(state.lang, "map.statusHot", { code: matches.map((r) => r.code).join(", ") });
    } else {
      status.textContent = t(state.lang, "map.statusNone", { q: query.trim() });
    }

    document.querySelectorAll("tr.route-row").forEach((tr) => {
      tr.classList.toggle("hot", anyFilter && matchSet.has(tr.dataset.code));
    });
  }

  function addStopMarkersForRoute(route) {
    route.directions.forEach((dir) => {
      const stops = dir.stops;
      stops.forEach((s, i) => {
        const isEnd = i === 0 || i === stops.length - 1;
        const rec = state.stopsByCode[s.code] || s;
        const marker = L.circleMarker([s.lat, s.lng], {
          radius: isEnd ? 7 : 4.5,
          color: isEnd ? "#16a34a" : "#e11d48",
          fillColor: isEnd ? "#4ade80" : "#fb7185",
          fillOpacity: 0.95,
          weight: 2
        }).addTo(state.hotMarkers);

        const label = stopLabel(rec);
        const roleLabel = i === 0 ? t(state.lang, "map.origin") : i === stops.length - 1 ? t(state.lang, "map.terminus") : "";
        const others = (rec.routes || []).filter((c) => c !== route.code);

        let html = '<div class="bm-popup"><b>' + label + "</b>";
        if (roleLabel) html += '<div class="text-xs font-bold text-azulejo">' + roleLabel + "</div>";
        if (others.length) {
          html += '<div class="connects">' + t(state.lang, "map.connects") + "<br>";
          others.slice(0, 12).forEach((c) => {
            html += '<button data-jump="' + c + '">' + c + "</button>";
          });
          html += "</div>";
        }
        html += "</div>";
        marker.bindPopup(html);
        marker.on("popupopen", (e) => {
          e.popup.getElement().querySelectorAll("[data-jump]").forEach((btn) => {
            btn.addEventListener("click", () => {
              document.getElementById("route-search").value = btn.dataset.jump;
              applyRouteFilter(btn.dataset.jump);
            });
          });
        });
      });
    });
  }

  document.getElementById("route-search").addEventListener("input", function () {
    applyRouteFilter(this.value);
  });
  document.getElementById("reset-view").addEventListener("click", function () {
    document.getElementById("route-search").value = "";
    applyRouteFilter("");
  });

  // ---------------- weather (Open-Meteo) ----------------
  function loadWeather() {
    fetch(
      "https://api.open-meteo.com/v1/forecast?latitude=22.1987&longitude=113.5439&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=Asia%2FMacau"
    )
      .then((r) => r.json())
      .then((data) => {
        const cw = data.current;
        document.getElementById("hero-temp").textContent = Math.round(cw.temperature_2m) + "°";
        document.getElementById("hero-wdesc").textContent = cw.relative_humidity_2m + "% RH · " + Math.round(cw.wind_speed_10m) + " km/h";
        document.getElementById("w-temp").textContent = Math.round(cw.temperature_2m) + "°C";
        document.getElementById("w-desc").textContent = Math.round(cw.wind_speed_10m) + " km/h wind";
        document.getElementById("w-hum").textContent = cw.relative_humidity_2m + "%";
        document.getElementById("w-wind").textContent = Math.round(cw.wind_speed_10m) + " km/h";
      })
      .catch(() => {
        document.getElementById("hero-wdesc").textContent = t(state.lang, "weather.failed");
        document.getElementById("w-desc").textContent = t(state.lang, "weather.failed");
      });
  }

  // ---------------- currency (open.er-api.com, base MOP) ----------------
  function loadFx() {
    fetch("https://open.er-api.com/v6/latest/MOP")
      .then((r) => r.json())
      .then((data) => {
        if (data.result !== "success") throw new Error("bad");
        state.fxData = data;
        renderFx();
      })
      .catch(() => {
        document.getElementById("fx-rows").innerHTML = "";
        document.getElementById("fx-updated").textContent = t(state.lang, "fx.failed");
        document.getElementById("home-fx").textContent = "—";
        document.getElementById("fx-result").textContent = "—";
      });
  }

  function renderFx() {
    if (!state.fxData) return;
    const rows = document.getElementById("fx-rows");
    rows.innerHTML = "";
    ["HKD", "CNY", "USD", "EUR", "JPY"].forEach((cur) => {
      const rate = state.fxData.rates[cur];
      if (rate == null) return;
      const row = document.createElement("div");
      row.className = "flex justify-between border-b border-slate-100 dark:border-slate-700 py-1";
      row.innerHTML = "<span>1 MOP → " + cur + "</span><span class='font-bold tabular-nums'>" + rate.toFixed(4) + "</span>";
      rows.appendChild(row);
    });
    const hk = state.fxData.rates.HKD;
    if (hk) document.getElementById("home-fx").textContent = "1 MOP = " + hk.toFixed(3) + " HKD";
    updateConverter();
  }

  function updateConverter() {
    const result = document.getElementById("fx-result");
    if (!state.fxData) { result.textContent = "—"; return; }
    const amt = parseFloat(document.getElementById("fx-amount").value) || 0;
    const cur = document.getElementById("fx-currency").value;
    const rate = state.fxData.rates[cur];
    if (rate == null) { result.textContent = "—"; return; }
    result.textContent = amt.toLocaleString(undefined, { maximumFractionDigits: 2 }) + " MOP = " +
      (amt * rate).toLocaleString(undefined, { maximumFractionDigits: 2 }) + " " + cur;
  }
  document.getElementById("fx-amount").addEventListener("input", updateConverter);
  document.getElementById("fx-currency").addEventListener("change", updateConverter);

  // ---------------- holidays (static reference list) ----------------
  const HOLIDAYS = [
    { d: "2026-12-20", en: "Macao SAR Establishment Day", pt: "Dia da RAEM", zh: "澳門特別行政區成立紀念日" },
    { d: "2026-12-24", en: "Christmas Eve", pt: "Véspera de Natal", zh: "聖誕節前夕" },
    { d: "2026-12-25", en: "Christmas Day", pt: "Natal", zh: "聖誕節" },
    { d: "2027-01-01", en: "New Year's Day", pt: "Ano Novo", zh: "元旦" },
    { d: "2027-02-06", en: "Lunar New Year's Eve", pt: "Véspera do Ano Novo Lunar", zh: "農曆除夕" },
    { d: "2027-02-07", en: "Lunar New Year (Day 1)", pt: "Ano Novo Lunar (1º dia)", zh: "農曆正月初一" },
    { d: "2027-02-08", en: "Lunar New Year (Day 2)", pt: "Ano Novo Lunar (2º dia)", zh: "農曆正月初二" }
  ];
  function renderHolidays() {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const next = HOLIDAYS.find((h) => new Date(h.d + "T00:00:00") >= today);
    if (!next) return;
    document.getElementById("home-holiday").textContent = next[state.lang];
    const loc = state.lang === "zh" ? "zh-Hant" : state.lang === "pt" ? "pt-PT" : "en-GB";
    document.getElementById("home-holiday-date").textContent = new Date(next.d + "T00:00:00").toLocaleDateString(loc, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  }

  // ---------------- typhoon signal table (static reference; SMG has no open API) ----------------
  function renderSignalTable() {
    const body = document.getElementById("signal-table-body");
    body.innerHTML = "";
    ["1", "3", "8", "9", "10"].forEach((s) => {
      const tr = document.createElement("tr");
      tr.innerHTML = '<td class="py-1.5 pr-3 align-top"><span class="route-badge">' + s + "</span></td><td class='py-1.5 text-sm'>" + t(state.lang, "sig." + s) + "</td>";
      body.appendChild(tr);
    });
  }

  // ---------------- civic cards (border / emergency / news / gov) ----------------
  function iconSvg(path) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + path + "</svg>";
  }
  const IC = {
    border: iconSvg('<path d="M3 10 12 3l9 7"/><path d="M5 9v11h14V9"/><path d="M10 20v-6h4v6"/>'),
    phone: iconSvg('<path d="M12 21s-7-4.6-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6c-2.5 4.4-9.5 9-9.5 9Z"/>'),
    news: iconSvg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h7M7 12h10M7 16h7"/>'),
    gov: iconSvg('<path d="M3 10 12 3l9 7"/><path d="M5 9v11h14V9"/><path d="M10 20v-6h4v6"/>')
  };

  function linkCard(icon, titleKey, descKey, href) {
    const a = document.createElement("a");
    a.href = href; a.target = "_blank"; a.rel = "noopener"; a.className = "link-card";
    a.innerHTML = '<div class="ic">' + icon + '</div><div><h4 data-i18n="' + titleKey + '"></h4><p data-i18n="' + descKey + '"></p></div>';
    return a;
  }

  function renderCivicCards() {
    const borderWrap = document.getElementById("border-cards");
    borderWrap.innerHTML = "";
    [
      ["border.cerco.t", "border.cerco.d", "https://www.fsm.gov.mo"],
      ["border.hengqin.t", "border.hengqin.d", "https://www.fsm.gov.mo"],
      ["border.hzmb.t", "border.hzmb.d", "https://www.fsm.gov.mo"],
      ["border.ferry.t", "border.ferry.d", "https://www.turbojet.com.hk"]
    ].forEach(([tt, dd, href]) => borderWrap.appendChild(linkCard(IC.border, tt, dd, href)));
    const checkA = document.createElement("a");
    checkA.href = "https://www.fsm.gov.mo"; checkA.target = "_blank"; checkA.rel = "noopener";
    checkA.className = "text-azulejo dark:text-sky-300 text-xs font-bold underline underline-offset-2 inline-block mt-1";
    checkA.setAttribute("data-i18n", "border.checkLink");
    borderWrap.parentElement.appendChild(checkA);

    const emWrap = document.getElementById("emergency-cards");
    emWrap.innerHTML = "";
    [["em.police", "999"], ["em.psp", "2857 3333"], ["em.hospital", "2831 3731"], ["em.pharmacy", "2857 3636"]].forEach(([key, num]) => {
      const div = document.createElement("div");
      div.className = "info-card text-center";
      div.innerHTML = '<div class="text-2xl font-display font-bold text-lotus tabular-nums">' + num + '</div><p class="muted mt-1" data-i18n="' + key + '"></p>';
      emWrap.appendChild(div);
    });

    const newsWrap = document.getElementById("news-cards");
    newsWrap.innerHTML = "";
    [
      ["news.1.t", "news.1.d", "https://www.tdm.com.mo"],
      ["news.2.t", "news.2.d", "https://www.macaodaily.com"],
      ["news.3.t", "news.3.d", "https://hojemacau.com.mo"],
      ["news.4.t", "news.4.d", "https://www.macaubusiness.com"]
    ].forEach(([tt, dd, href]) => newsWrap.appendChild(linkCard(IC.news, tt, dd, href)));

    const govWrap = document.getElementById("gov-cards");
    govWrap.innerHTML = "";
    [
      ["gov.1.t", "gov.1.d", "https://www.gov.mo"],
      ["gov.2.t", "gov.2.d", "https://www.dsat.gov.mo"],
      ["gov.3.t", "gov.3.d", "https://www.ssm.gov.mo"]
    ].forEach(([tt, dd, href]) => govWrap.appendChild(linkCard(IC.gov, tt, dd, href)));

    applyTranslations();
  }

  // ---------------- boot ----------------
  function boot() {
    setTheme(state.theme);
    applyTranslations();
    renderHeroDate();
    renderHolidays();
    renderSignalTable();
    renderCivicCards();
    gotoTab("home");
    initMap();
    loadBusData();
    loadWeather();
    loadFx();
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
