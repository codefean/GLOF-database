/* Glacier Lake Outburst Flood Database: interactive dashboard */
{
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n) => (n == null ? "–" : Number(n).toLocaleString("en-US"));
const sig = (n, d = 3) => (n == null ? "–" : Number(Number(n).toPrecision(d)).toLocaleString("en-US"));
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);

const TYPES = [
  { k: "ice", name: "Ice-dammed", desc: "Lake held back by a glacier", c: "#3d7bfe" },
  { k: "moraine", name: "Moraine-dammed", desc: "Lake behind glacial debris", c: "#f59e0b" },
  { k: "pocket", name: "Water pocket", desc: "Water stored inside the glacier", c: "#2dd4bf" },
  { k: "volcanic", name: "Volcanic ice", desc: "Melt from volcanic heat", c: "#e05cf0" },
  { k: "bedrock", name: "Bedrock-dammed", desc: "Lake in a rock basin", c: "#b8a1ff" },
  { k: "supraglacial", name: "Supraglacial", desc: "Lake on the glacier surface", c: "#9ee7ff" },
  { k: "unknown", name: "Unknown dam", desc: "Dam material not reported", c: "#8296a8" },
];
const TYPE = Object.fromEntries(TYPES.map((t) => [t.k, t]));
const GROUPS = [
  { k: "ice", name: "Ice-dammed", c: "#3d7bfe" },
  { k: "moraine", name: "Moraine-dammed", c: "#f59e0b" },
  { k: "other", name: "Other dam types", c: "#2dd4bf" },
];
const groupOf = (t) => (t === "ice" || t === "moraine" ? t : "other");
const YMIN = 1600, YMAX = 2026;
const DMG = { buildings: "Buildings", bridges: "Bridges", roads_paths: "Roads or paths", railroads: "Railroads", utilities: "Utilities", flood_protection: "Flood protection", environmental: "Environment", resettlement: "Resettlement needed" };

let LAKES = [], EVENTS = [], REFS = [];
const state = { types: new Set(TYPES.map((t) => t.k)), y0: YMIN, y1: YMAX, region: "", impacts: false, lake: null, q: "", sort: { k: "date", dir: -1 }, page: 0, base: "satellite", globe: true, terrain: true, glaciers: false, sel: null };

/* ---------- helpers on records ---------- */
const isCode = (s) => !s || /^n\d+/i.test(s) || /^RGI\d/i.test(s) || /^CN\d/i.test(s);
function lakeName(L) {
  if (!isCode(L.lake)) return L.lake;
  if (L.glacier && !isCode(L.glacier)) return `Lake at ${L.glacier.replace(/^Glacier du /, "Glacier du ")}`;
  return L.lake ? `Lake ${L.lake}` : "Unnamed lake";
}
function lakeSub(L) {
  const g = L.glacier && !isCode(L.glacier) && lakeName(L).indexOf(L.glacier) < 0 ? L.glacier : "";
  return [g, L.country].filter(Boolean).join(" · ");
}
function evDate(e) {
  if (e.d) return e.d;
  if (e.d0 && e.d1) return e.d0 === e.d1 ? e.d0 : `${e.d0} to ${e.d1}`;
  return e.d0 || e.d1 || (e.y ? String(e.y) : "Undated");
}
const okD = (s) => s && +s.slice(0, 4) <= 2026 ? s : "";
const evSortKey = (e) => okD(e.d) || okD(e.d1) || okD(e.d0) || (e.y ? String(e.y) : "0");
const km2 = (m2) => (m2 == null ? null : m2 / 1e6);

function passes(e, ignore = "") {
  const L = LAKES[e.l];
  if (ignore !== "type" && !state.types.has(L.type)) return false;
  if (state.region && L.region !== state.region) return false;
  if (state.impacts && !e.imp) return false;
  if (state.y0 > YMIN && !(e.y >= state.y0)) return false;
  if (state.y1 < YMAX && !(e.y <= state.y1)) return false;
  return true;
}
const filtered = () => EVENTS.filter((e) => passes(e));
const filtersActive = () => state.types.size < TYPES.length || state.region || state.impacts || state.y0 > YMIN || state.y1 < YMAX;

/* ---------- shared filter controls ---------- */
function yearsHTML(id) {
  return `<div class="range-pair"><div class="track"></div><div class="fill"></div>
    <input type="range" min="${YMIN}" max="${YMAX}" step="1" value="${state.y0}" aria-label="Earliest year" data-y="0" id="${id}-a">
    <input type="range" min="${YMIN}" max="${YMAX}" step="1" value="${state.y1}" aria-label="Latest year" data-y="1" id="${id}-b"></div>
    <div class="range-vals"><span data-yv="0"></span><span data-yv="1"></span></div>`;
}
function regionOptions() {
  const cnt = {};
  EVENTS.forEach((e) => { const r = LAKES[e.l].region; cnt[r] = (cnt[r] || 0) + 1; });
  return `<option value="">All regions</option>` + Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([r, n]) => `<option value="${esc(r)}">${esc(r)} (${fmt(n)})</option>`).join("");
}
function buildFilterBars() {
  $$("[data-filterbar]").forEach((bar, i) => {
    bar.innerHTML = `
      <div class="field" style="flex:3 1 340px"><span class="lbl">Dam type</span><div class="type-chips">${TYPES.map((t) => `<button type="button" class="chip" data-chip="${t.k}" aria-pressed="true"><span class="dot" style="background:${t.c}"></span>${t.name}</button>`).join("")}</div></div>
      <div class="field years"><span class="lbl">Outburst years</span>${yearsHTML("fb" + i)}</div>
      <div class="field"><label for="region-fb${i}">RGI region</label><select class="select" id="region-fb${i}" data-f="region">${regionOptions()}</select></div>
      <label class="check-row"><span>Reported impacts only</span><span class="switch"><input type="checkbox" data-f="impacts"><span></span></span></label>
      <button type="button" class="btn btn-ghost btn-sm" data-f="clear">Clear</button>`;
  });
  $("[data-f=years]", $("#layers")).innerHTML = yearsHTML("map");
  $("#region-map").innerHTML = regionOptions();

  document.addEventListener("input", (ev) => {
    const t = ev.target;
    if (t.dataset.y != null) {
      const pair = t.closest(".range-pair");
      let a = +$("[data-y='0']", pair).value, b = +$("[data-y='1']", pair).value;
      if (a > b) { if (t.dataset.y === "0") a = b; else b = a; }
      state.y0 = a; state.y1 = b; update();
    }
  });
  document.addEventListener("change", (ev) => {
    const t = ev.target;
    if (t.dataset.f === "region") { state.region = t.value; update(); }
    if (t.dataset.f === "impacts") { state.impacts = t.checked; update(); }
    if (t.dataset.type) { t.checked ? state.types.add(t.dataset.type) : state.types.delete(t.dataset.type); update(); }
  });
  document.addEventListener("click", (ev) => {
    const chip = ev.target.closest("[data-chip]");
    if (chip) { const k = chip.dataset.chip; state.types.has(k) ? state.types.delete(k) : state.types.add(k); update(); }
    if (ev.target.closest("[data-f=clear]")) clearFilters();
  });
}
function clearFilters() {
  state.types = new Set(TYPES.map((t) => t.k)); state.y0 = YMIN; state.y1 = YMAX; state.region = ""; state.impacts = false; update();
}
function syncControls() {
  $$("[data-y]").forEach((r) => (r.value = r.dataset.y === "0" ? state.y0 : state.y1));
  $$(".range-pair").forEach((p) => {
    const f = $(".fill", p), span = YMAX - YMIN;
    f.style.left = `${((state.y0 - YMIN) / span) * 100}%`; f.style.right = `${100 - ((state.y1 - YMIN) / span) * 100}%`;
  });
  $$("[data-yv='0']").forEach((s) => (s.textContent = state.y0 <= YMIN ? "All earlier" : state.y0));
  $$("[data-yv='1']").forEach((s) => (s.textContent = state.y1 >= YMAX ? "Present" : state.y1));
  $$("[data-f=region]").forEach((s) => (s.value = state.region));
  $$("[data-f=impacts]").forEach((c) => (c.checked = state.impacts));
  $$("[data-type]").forEach((c) => (c.checked = state.types.has(c.dataset.type)));
  $$("[data-chip]").forEach((c) => c.setAttribute("aria-pressed", state.types.has(c.dataset.chip)));
}

/* ---------- map ---------- */
/* Mapbox GL (satellite, 3D terrain, elevation) when a token is configured and reachable,
   MapLibre with bundled low-resolution imagery otherwise (offline / preview). Same API for both. */
const CFG = window.GLOF_CONFIG || {};
let map, GL, engine = "", hoverPopup, glacierPopup, mapReady = false;
const HOME = innerWidth < 700 ? { center: [-95, 38], zoom: 0.9, pitch: 0, bearing: 0 } : { center: [-60, 38], zoom: 1.55, pitch: 15, bearing: 0 };
const MB_STYLES = { satellite: "mapbox://styles/mapbox/satellite-streets-v12", topo: "mapbox://styles/mapbox/outdoors-v12", dark: "mapbox://styles/mapbox/dark-v11" };
const PAD = () => (innerWidth > 860 ? { left: 330, top: 90, right: 0, bottom: 0 } : { left: 0, top: 60, right: 0, bottom: 0 });
let GLACIER_INDEX = [], glacierTilesetOK = false;
const glaciersLoaded = new Set();

function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}
async function pickEngine() {
  if (window.mapboxgl && CFG.mapboxToken) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 5000);
      // Probe tile access, not just the style: a URL-restricted or under-scoped token can read styles but not tiles
      const tok = encodeURIComponent(CFG.mapboxToken);
      const r = await fetch(`https://api.mapbox.com/v4/mapbox.mapbox-terrain-dem-v1.json?access_token=${tok}`, { signal: ctl.signal });
      clearTimeout(t);
      if (r.ok) {
        if (CFG.glacierTileset) {
          const id = CFG.glacierTileset.replace(/^mapbox:\/\//, "");
          glacierTilesetOK = await fetch(`https://api.mapbox.com/v4/${id}.json?access_token=${tok}`).then((x) => x.ok).catch(() => false);
          if (!glacierTilesetOK) console.warn("Glacier tileset not readable with this token; using per-region GeoJSON instead");
        }
        return "mapbox";
      }
      console.warn(`Mapbox tiles refused (HTTP ${r.status}); check the token's URL restrictions and scopes. Using the offline preview map.`);
    } catch { /* blocked or offline */ }
  }
  const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "vendor/maplibre-gl.css"; document.head.appendChild(css);
  await loadScript("vendor/maplibre-gl.js");
  return "maplibre";
}
function localStyle(base) {
  return {
    version: 8,
    projection: { type: state.globe ? "globe" : "mercator" },
    sources: {
      countries: { type: "geojson", data: "data/countries.geojson", attribution: "Natural Earth" },
      borders: { type: "geojson", data: "data/borders.geojson" },
      bluemarble: { type: "image", url: "data/bluemarble-mercator.jpg", coordinates: [[-180, 85.0511], [180, 85.0511], [180, -85.0511], [-180, -85.0511]] },
    },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": "#06121f" } },
      base === "satellite"
        ? { id: "imagery", type: "raster", source: "bluemarble", paint: { "raster-fade-duration": 0 } }
        : { id: "land", type: "fill", source: "countries", paint: { "fill-color": "#16324c", "fill-antialias": false } },
      { id: "borders", type: "line", source: "borders", paint: { "line-color": base === "satellite" ? "rgba(255,255,255,0.35)" : "rgba(201,216,229,0.22)", "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.4, 6, 1] } },
    ],
  };
}
async function initMap() {
  engine = await pickEngine();
  GL = engine === "mapbox" ? window.mapboxgl : window.maplibregl;
  document.body.dataset.engine = engine;
  if (engine === "mapbox") GL.accessToken = CFG.mapboxToken;
  const opts = { container: "map", center: HOME.center, zoom: HOME.zoom, pitch: HOME.pitch, bearing: HOME.bearing, minZoom: 0.5, maxZoom: 17, maxPitch: 85 };
  map = engine === "mapbox"
    ? new GL.Map({ ...opts, style: MB_STYLES[state.base], projection: state.globe ? "globe" : "mercator", attributionControl: true })
    : new GL.Map({ ...opts, style: localStyle(state.base), attributionControl: { compact: true } });
  map.setPadding(PAD());
  map.addControl(new GL.NavigationControl({ showCompass: true, visualizePitch: true }), "top-right");
  hoverPopup = new GL.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: "lake-hover" });
  glacierPopup = new GL.Popup({ closeButton: false, closeOnClick: false, offset: 14, anchor: "bottom", className: "glacier-popup", maxWidth: "260px" });
  map.on("style.load", onStyleLoad);
  map.on("load", () => { mapReady = true; refreshMap(); updateTerrainUI(); syncTilt(); readout(map.getCenter()); if (state.sel != null) { highlight(state.sel); flyToLake(LAKES[state.sel]); showLakeElevation(LAKES[state.sel]); } });
  map.on("mousemove", "lakes", (ev) => {
    map.getCanvas().style.cursor = "pointer";
    const p = ev.features[0].properties, L = LAKES[p.i];
    const yrs = L.y0 ? (L.y0 === L.y1 ? ` · ${L.y0}` : ` · ${L.y0}–${L.y1}`) : "";
    glacierPopup.remove();
    const t = TYPE[L.type];
    hoverPopup.setLngLat([L.lon, L.lat]).setHTML(`<div class="lake-card"><span class="lc-type"><i style="background:${t.c}"></i>${t.name}${p.imp ? ' · <em>reported impacts</em>' : ""}</span><b>${esc(lakeName(L))}</b><span>${fmt(p.n)} outburst${p.n === 1 ? "" : "s"}${esc(yrs)}${L.country ? " · " + esc(L.country) : ""}</span><span class="lc-hint">Click for the full record</span></div>`).addTo(map);
  });
  map.on("mouseleave", "lakes", () => { map.getCanvas().style.cursor = ""; hoverPopup.remove(); });
  map.on("click", "lakes", (ev) => openLake(ev.features[0].properties.i, { fly: false }));
  map.on("mousemove", onPointer);
  map.on("mouseout", () => { glacierPopup.remove(); setGlacierOutline(null); });
  map.on("move", () => { if (isTouch) readout(map.getCenter()); syncTilt(); });
  map.on("moveend", () => { loadVisibleGlaciers(); if (Date.now() - lastPointer > 1200) readout(map.getCenter()); });
  map.on("click", (ev) => { if (isTouch) onPointer(ev, true); });
  map.on("error", (ev) => { if (ev && ev.error) console.warn("map:", ev.error.message || ev.error); });
  window.addEventListener("resize", () => map.setPadding(PAD()));
  if (engine === "mapbox" && CFG.glacierTileset && glacierTilesetOK) {
    // Every RGI 7.0 glacier as vector tiles (glaciers_rgi7_global.mbtiles uploaded to Mapbox), layer "glaciers"
    GLACIER_INDEX = [{ id: "all", tileset: CFG.glacierTileset, bbox: [-180, -90, 180, 90] }];
  } else {
    try { GLACIER_INDEX = await fetch("data/glaciers/index.json").then((r) => (r.ok ? r.json() : [])); } catch { GLACIER_INDEX = []; }
  }
  $("#glacier-row").hidden = !GLACIER_INDEX.length;
  if (engine !== "mapbox") toast("Preview: low-resolution imagery, no terrain or elevation. Full Mapbox detail loads on the hosted site.");
}
const isTouch = matchMedia("(hover: none)").matches;

function onStyleLoad() {
  if (engine === "mapbox") {
    if (!map.getSource("mapbox-dem")) map.addSource("mapbox-dem", { type: "raster-dem", url: "mapbox://mapbox.mapbox-terrain-dem-v1", tileSize: 512, maxzoom: 14 });
    map.setTerrain(state.terrain ? { source: "mapbox-dem", exaggeration: 1.2 } : null);
    map.setFog({ color: "rgb(186, 210, 235)", "high-color": "rgb(36, 92, 223)", "horizon-blend": 0.03, "space-color": "rgb(7, 21, 35)", "star-intensity": 0.35 });
  } else {
    try { map.setSky({ "sky-color": "#0a1c2e", "horizon-color": "#3d7bfe", "fog-color": "#0a1c2e", "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.8, 6, 0] }); } catch { /* older engines */ }
  }
  for (const id of glaciersLoaded) addGlacierLayers(GLACIER_INDEX.find((g) => g.id === id));
  if (!map.getSource("lakes")) map.addSource("lakes", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: "lakes", type: "circle", source: "lakes",
    layout: { "circle-sort-key": ["-", 0, ["get", "n"]] },
    paint: {
      "circle-color": ["match", ["get", "t"], ...TYPES.flatMap((t) => [t.k, t.c]), "#8296a8"],
      "circle-opacity": 0.92,
      "circle-radius": ["interpolate", ["linear"], ["zoom"],
        1, ["interpolate", ["linear"], ["sqrt", ["get", "n"]], 1, 2.8, 4, 4.6, 12, 9],
        6, ["interpolate", ["linear"], ["sqrt", ["get", "n"]], 1, 6, 4, 10, 12, 20]],
      "circle-stroke-color": ["case", ["==", ["get", "imp"], 1], "#ff3b42", "#ffffff"],
      "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 1, ["case", ["==", ["get", "imp"], 1], 1.6, 0.8], 6, ["case", ["==", ["get", "imp"], 1], 3, 1.6]],
    },
  });
  map.addLayer({ id: "lake-sel", type: "circle", source: "lakes", filter: ["==", ["get", "i"], state.sel == null ? -1 : state.sel], paint: { "circle-color": "rgba(0,0,0,0)", "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 10, 8, 26], "circle-stroke-color": "#6fd3e8", "circle-stroke-width": 3 } });
  if (mapReady) refreshMap();
  loadVisibleGlaciers();
}
function refreshMap() {
  if (!map || !map.getSource("lakes")) return;
  const per = new Map();
  for (const e of EVENTS) {
    if (!passes(e)) continue;
    const o = per.get(e.l) || { n: 0, imp: 0 };
    o.n++; if (e.imp) o.imp = 1; per.set(e.l, o);
  }
  const features = [];
  per.forEach((o, i) => { const L = LAKES[i]; features.push({ type: "Feature", geometry: { type: "Point", coordinates: [L.lon, L.lat] }, properties: { i, n: o.n, imp: o.imp, t: L.type } }); });
  map.getSource("lakes").setData({ type: "FeatureCollection", features });
}
function highlight(i) { if (map && map.getLayer("lake-sel")) map.setFilter("lake-sel", ["==", ["get", "i"], i == null ? -1 : i]); }
function setBase(b) {
  if (b === state.base) return;
  state.base = b;
  $$("[data-base]").forEach((x) => x.classList.toggle("is-on", x.dataset.base === b));
  if (!map) return;
  map.setStyle(engine === "mapbox" ? MB_STYLES[b] : localStyle(b), { diff: false });
}
function setProjection(globe) {
  state.globe = globe;
  const btn = $("[data-toggle=globe]"); if (btn) btn.checked = globe;
  if (!map) return;
  if (engine === "mapbox") map.setProjection(globe ? "globe" : "mercator");
  else map.setProjection({ type: globe ? "globe" : "mercator" });
}
function setTerrain(on) {
  state.terrain = on;
  if (engine === "mapbox" && map && map.isStyleLoaded()) map.setTerrain(on ? { source: "mapbox-dem", exaggeration: 1.2 } : null);
}
function updateTerrainUI() {
  const t = $("[data-toggle=terrain]");
  if (engine !== "mapbox") { t.checked = false; t.disabled = true; t.closest(".check-row").title = "3D terrain needs the Mapbox key on the hosted site"; }
}

/* glaciers: Alaska-dashboard styling, an invisible fill for hit-testing and a dashed outline for the hovered glacier */
const NO_MATCH = ["==", ["literal", 1], 0];
let glacierName = null;
function addGlacierLayers(g) {
  if (!g) return;
  const src = `glaciers-${g.id}`;
  if (!map.getSource(src)) {
    map.addSource(src, g.tileset
      ? { type: "vector", url: g.tileset.startsWith("mapbox://") ? g.tileset : `mapbox://${g.tileset}` }
      : { type: "geojson", data: `data/glaciers/${g.file}`, tolerance: 0.5, attribution: "Glacier outlines: RGI 7.0 Consortium (NSIDC)" });
  }
  const before = map.getLayer("lakes") ? "lakes" : undefined;
  const sl = g.tileset ? { "source-layer": "glaciers" } : {};
  if (!map.getLayer(`${src}-fill`)) map.addLayer({ id: `${src}-fill`, type: "fill", source: src, ...sl, minzoom: 4, paint: { "fill-color": "#ffffff", "fill-opacity": 0.001 } }, before);
  if (!map.getLayer(`${src}-all`)) map.addLayer({ id: `${src}-all`, type: "line", source: src, ...sl, minzoom: 4, layout: { visibility: state.glaciers ? "visible" : "none" }, paint: { "line-color": "rgba(201,233,243,0.55)", "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.4, 12, 1.1] } }, before);
  if (!map.getLayer(`${src}-outline`)) map.addLayer({ id: `${src}-outline`, type: "line", source: src, ...sl, filter: outlineFilter(glacierName), paint: { "line-color": "#6fd3e8", "line-opacity": 0.9, "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.8, 12, 1.6], "line-dasharray": [2, 1.5] } }, before);
}
function loadVisibleGlaciers() {
  if (!map || !GLACIER_INDEX.length || map.getZoom() < 3.5 || !map.isStyleLoaded()) return;
  const b = map.getBounds();
  for (const g of GLACIER_INDEX) {
    if (glaciersLoaded.has(g.id)) continue;
    const [w, s, e, n] = g.bbox;
    if (e < b.getWest() || w > b.getEast() || n < b.getSouth() || s > b.getNorth()) continue;
    glaciersLoaded.add(g.id); addGlacierLayers(g);
  }
}
const outlineFilter = (key) => (key ? ["==", ["to-string", ["get", key[0]]], key[1]] : NO_MATCH);
function setGlacierOutline(key) {
  if ((key && key.join("|")) === (glacierName && glacierName.join("|"))) return;
  glacierName = key;
  for (const id of glaciersLoaded) { const l = `glaciers-${id}-outline`; if (map.getLayer(l)) map.setFilter(l, outlineFilter(key)); }
}
function setGlacierOutlinesVisible(on) {
  state.glaciers = on;
  for (const id of glaciersLoaded) { const l = `glaciers-${id}-all`; if (map && map.getLayer(l)) map.setLayoutProperty(l, "visibility", on ? "visible" : "none"); }
}
function glacierAt(point) {
  const layers = [...glaciersLoaded].map((id) => `glaciers-${id}-fill`).filter((l) => map.getLayer(l));
  if (!layers.length) return null;
  for (const f of map.queryRenderedFeatures(point, { layers })) {
    const n = String(f.properties.name ?? "").trim();
    const named = n && !/^unnamed/i.test(n) && !["none", "null", "na", "n/a"].includes(n.toLowerCase());
    if (named) return { name: n, key: ["name", n], area: f.properties.area, rgi: f.properties.rgi };
    if (f.properties.rgi) return { name: "Unnamed glacier", key: ["rgi", f.properties.rgi], area: f.properties.area, rgi: f.properties.rgi };
  }
  return null;
}
let pointerRaf = 0, lastPointer = 0;
function onPointer(ev, tap = false) {
  lastPointer = Date.now();
  if (pointerRaf) cancelAnimationFrame(pointerRaf);
  pointerRaf = requestAnimationFrame(() => {
    if (!tap) readout(ev.lngLat);
    if (map.getLayer("lakes") && map.queryRenderedFeatures(ev.point, { layers: ["lakes"] }).length) { glacierPopup.remove(); setGlacierOutline(null); return; }
    const g = glacierAt(ev.point);
    if (!g) { glacierPopup.remove(); setGlacierOutline(null); return; }
    setGlacierOutline(g.key);
    const sub = [g.area ? `${sig(g.area)} km²` : "", g.rgi || ""].filter(Boolean).join(" · ");
    glacierPopup.setLngLat(ev.lngLat).setHTML(`<div class="glacier-card"><span class="glacier-card-kicker">Glacier</span><span class="glacier-label">${esc(g.name)}</span>${sub ? `<span class="glacier-sub">${esc(sub)}</span>` : ""}</div>`).addTo(map);
  });
}

/* coordinate + elevation readout */
function elevationAt(ll) {
  if (engine !== "mapbox" || !state.terrain || !map.queryTerrainElevation) return null;
  try { const v = map.queryTerrainElevation(ll, { exaggerated: false }); return Number.isFinite(v) ? v : null; } catch { return null; }
}
const fmtLat = (v) => `${Math.abs(v).toFixed(4)}° ${v >= 0 ? "N" : "S"}`;
const fmtLon = (v) => { const w = ((v + 540) % 360) - 180; return `${Math.abs(w).toFixed(4)}° ${w >= 0 ? "E" : "W"}`; };
function readout(ll) {
  if (!ll) return;
  $("#ro-lat").textContent = fmtLat(ll.lat);
  $("#ro-lon").textContent = fmtLon(ll.lng);
  const z = elevationAt(ll);
  $("#ro-elev").textContent = z == null ? (engine === "mapbox" ? (state.terrain ? "loading…" : "terrain off") : "hosted site only") : `${fmt(Math.round(z))} m`;
}

/* tilt + rotate, as on the Alaska map */
function syncTilt() {
  const p = $("#tilt"), r = $("#rotate");
  if (document.activeElement !== p) p.value = Math.round(map.getPitch());
  if (document.activeElement !== r) r.value = Math.round(map.getBearing());
  $("#tilt-v").textContent = `${Math.round(map.getPitch())}°`;
  $("#rotate-v").textContent = `${Math.round(map.getBearing())}°`;
}

let toastT;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("is-on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("is-on"), 7000); }

function renderMapPanel(list) {
  const lakesByType = {};
  const seen = new Set();
  EVENTS.forEach((e) => { if (passes(e, "type") && !seen.has(e.l)) { seen.add(e.l); const t = LAKES[e.l].type; lakesByType[t] = (lakesByType[t] || 0) + 1; } });
  $("#type-rows").innerHTML = TYPES.map((t) => `<label class="layer-row" title="${t.desc}"><span class="dot" style="background:${t.c}"></span>
      <span class="name">${t.name}</span>
      <span class="count num">${fmt(lakesByType[t.k] || 0)}</span>
      <span class="switch"><input type="checkbox" data-type="${t.k}" ${state.types.has(t.k) ? "checked" : ""} aria-label="Show ${t.name} lakes"><span></span></span></label>`).join("");
  const lakes = new Set(list.map((e) => e.l)), imp = list.filter((e) => e.imp).length;
  $("#map-kpis").innerHTML = [
    [fmt(list.length), "outbursts"], [fmt(lakes.size), "lakes"], [fmt(new Set([...lakes].map((i) => LAKES[i].country)).size), "countries"], [fmt(imp), "with impacts", "hazard"],
  ].map(([b, s, c]) => `<div class="panel kpi ${c || ""}"><b>${b}</b><span>${s}</span></div>`).join("");
}

/* ---------- search ---------- */
let sugg = [], sIdx = -1;
function runSearch(q) {
  q = q.trim().toLowerCase();
  const box = $("#suggest"), inp = $("#lake-search");
  if (q.length < 2) { box.innerHTML = ""; inp.setAttribute("aria-expanded", "false"); return; }
  sugg = LAKES.map((L, i) => ({ L, i, hay: [L.lake, L.glacier, L.river, L.country, L.range, L.region, L.rgi].join(" ").toLowerCase() }))
    .filter((x) => x.hay.includes(q))
    .sort((a, b) => (lakeName(b.L).toLowerCase().startsWith(q) - lakeName(a.L).toLowerCase().startsWith(q)) || b.L.n - a.L.n)
    .slice(0, 12);
  sIdx = -1;
  box.innerHTML = sugg.length ? sugg.map((x, k) => `<li role="option"><button type="button" data-s="${k}"><span class="dot" style="background:${TYPE[x.L.type].c}"></span>
    <span><span class="s-name">${esc(lakeName(x.L))}</span><span class="s-sub">${esc([lakeSub(x.L), x.L.river && `River ${x.L.river}`].filter(Boolean).join(" · "))}</span></span>
    <span class="badge num">${fmt(x.L.n)}</span></button></li>`).join("") : `<li class="empty" style="padding:12px">No lakes match “${esc(q)}”</li>`;
  inp.setAttribute("aria-expanded", "true");
}
function pickSuggestion(k) {
  const x = sugg[k]; if (!x) return;
  $("#suggest").innerHTML = ""; $("#lake-search").value = lakeName(x.L);
  openLake(x.i, { fly: true });
}

/* ---------- lake drawer ---------- */
function openLake(i, { fly = true } = {}) {
  const L = LAKES[i]; if (!L) return;
  state.sel = i; highlight(i);
  const evs = EVENTS.filter((e) => e.l === i).sort((a, b) => evSortKey(b).localeCompare(evSortKey(a)));
  const imp = evs.filter((e) => e.imp).length;
  const fat = evs.reduce((s, e) => s + (e.fat > 0 ? e.fat : 0), 0);
  const t = TYPE[L.type];
  $("#drawer-head").innerHTML = `<div class="drawer-top"><div style="display:flex;gap:6px;flex-wrap:wrap">
      <span class="badge" style="background:${t.c}22;color:${t.c}"><span class="dot" style="background:${t.c};width:9px;height:9px;border-width:1.5px"></span>${t.name}</span>
      ${imp ? `<span class="badge badge-hazard">Reported impacts</span>` : ""}</div>
      <button class="icon-btn" id="drawer-close"><span class="sr-only">Close lake record</span><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    <h2>${esc(lakeName(L))}</h2>
    <p class="where">${esc([L.glacier && !isCode(L.glacier) ? L.glacier : "", L.range, L.country].filter(Boolean).join(" · "))}</p>
    <p class="coords">${L.lat.toFixed(4)}°, ${L.lon.toFixed(4)}°${L.river ? ` · River ${esc(L.river)}` : ""}${L.rgi ? ` · ${esc(L.rgi)}` : ""}${L.rgiArea ? ` · glacier ${sig(L.rgiArea)} km²` : ""}<span id="lake-elev"></span></p>`;
  const unit = (v, u) => `${v}<small>${u}</small>`;
  const stats = [
    [fmt(evs.length), evs.length === 1 ? "Recorded outburst" : "Recorded outbursts"],
    [L.y0 ? (L.y0 === L.y1 ? L.y0 : `${L.y0}–${L.y1}`) : "–", "First and last outburst"],
    [imp ? fmt(imp) : "None", "With reported impacts", imp ? "hazard" : ""],
    [L.qp ? unit(sig(L.qp), "m³/s") : "–", "Largest peak discharge"],
    [L.v0 ? unit(sig(L.v0), "million m³") : "–", "Largest flood volume"],
    [fat ? fmt(fat) : "None", "Reported fatalities", fat ? "hazard" : ""],
  ];
  $("#drawer-body").innerHTML = `<div class="stats">${stats.map(([b, s, c]) => `<div class="stat ${c || ""}"><b>${b}</b><span>${s}</span></div>`).join("")}</div>
    <h3 id="tl-title">Outburst history</h3><div class="timeline" id="timeline"></div><p class="tl-note" id="tl-note"></p>
    <h3>Outburst records <span style="color:var(--c-muted);font-weight:400">· newest first, select one for details</span></h3>
    <ul class="ev-list">${evs.map((e) => evItem(e)).join("")}</ul>
    <div class="drawer-actions">
      <button class="btn btn-primary btn-sm" data-act="zoom">Zoom to lake</button>
      <button class="btn btn-ghost btn-sm" data-act="table">Show in data table</button>
      <button class="btn btn-ghost btn-sm" data-act="link">Copy link</button>
    </div>`;
  drawTimeline(evs);
  const dr = $("#drawer");
  dr.classList.add("is-open"); dr.setAttribute("aria-hidden", "false");
  if (innerWidth < 860) $("#scrim").classList.add("is-on");
  $("#drawer-close").focus({ preventScroll: true });
  if (location.hash !== `#lake-${i}`) history.replaceState(null, "", `#lake-${i}`);
  if (fly && mapReady && $("#view-map").classList.contains("is-active")) flyToLake(L);
  showLakeElevation(L);
}
function flyToLake(L) {
  map.flyTo({ center: [L.lon, L.lat], zoom: engine === "mapbox" ? 12 : 6.5, pitch: engine === "mapbox" ? 50 : 20, speed: 1.6, padding: { ...PAD(), right: innerWidth > 860 ? 500 : 0 }, essential: true });
}
function showLakeElevation(L) {
  const el = $("#lake-elev"); if (!el) return;
  const tryIt = (n) => {
    const z = map && elevationAt({ lng: L.lon, lat: L.lat });
    if (z != null) { el.textContent = ` · elevation ≈ ${fmt(Math.round(z))} m`; return; }
    if (n > 0 && engine === "mapbox" && state.terrain) map.once("idle", () => tryIt(n - 1));
  };
  tryIt(3);
}
function evItem(e) {
  const meta = [e.m, e.v0 != null && `${sig(e.v0)} million m³`, e.qp != null && `${sig(e.qp)} m³/s`].filter(Boolean).join(" · ") || (e.ab ? `lake ${sig(km2(e.ab))} km² before` : "No measurements");
  const rows = [
    ["Date", e.d ? e.d : e.d0 || e.d1 ? `between ${e.d0 || "?"} and ${e.d1 || "?"}` : e.y || "Undated"],
    ["Mechanism", e.m],
    ["Lake volume", e.vl != null && `${sig(e.vl)} million m³`],
    ["Flood volume", e.v0 != null && `${sig(e.v0)} million m³`],
    ["Peak discharge", e.qp != null && `${sig(e.qp)} m³/s${e.qpm ? ` (${e.qpm})` : ""}`],
    ["Lake area before", e.ab != null && `${sig(km2(e.ab))} km²${e.sb ? ` · ${e.sb}` : ""}`],
    ["Lake area after", e.aa != null && `${sig(km2(e.aa))} km²`],
    ["Impacts", e.it],
    ["Damage", e.dmg && e.dmg.map((k) => DMG[k] || k).join(", ")],
    ["Fatalities", e.fat > 0 ? fmt(e.fat) : e.fat === -1 ? "Reported, number unknown" : ""],
    ["Comments", e.c],
    ["First reported", e.fr],
  ].filter(([, v]) => v);
  return `<li><button class="ev-btn" aria-expanded="false"><span class="ev-date">${esc(e.d || (e.d1 || e.d0 || "").slice(0, 7) || e.y || "Undated")}</span>
    <span class="ev-meta">${esc(meta)}</span>${e.imp ? `<span class="badge badge-hazard">Impacts</span>` : "<span></span>"}</button>
    <div class="ev-detail"><dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
    ${e.r != null ? `<div class="ref">${esc(REFS[e.r])}</div>` : ""}</div></li>`;
}
function drawTimeline(evs) {
  const box = $("#timeline");
  const dated = evs.filter((e) => e.y);
  if (!dated.length) { box.innerHTML = `<p class="note">No dated outbursts.</p>`; $("#tl-note").textContent = ""; return; }
  // Plot a measured quantity when the lake has enough of it, otherwise one tick per outburst
  const withV = dated.filter((e) => e.v0 > 0), withQ = dated.filter((e) => e.qp > 0);
  const metric = withV.length >= 3 ? { k: "v0", label: "Flood volume per outburst", u: "million m³" } : withQ.length >= 3 ? { k: "qp", label: "Peak discharge per outburst", u: "m³/s" } : null;
  $("#tl-title").textContent = metric ? `${metric.label}, ${metric.u}` : "Outburst history";
  const nMeasured = metric ? dated.filter((e) => e[metric.k] > 0).length : 0;
  $("#tl-note").textContent = metric ? `${fmt(nMeasured)} of ${fmt(dated.length)} dated outbursts have a value; grey ticks mark the rest. Red: reported impacts.` : `${fmt(dated.length)} dated outburst${dated.length === 1 ? "" : "s"}. Red: reported impacts.`;
  const draw = () => {
    const W = box.clientWidth, H = box.clientHeight; if (!W) return;
    const m = { l: metric ? 40 : 8, r: 8, t: 8, b: 22 };
    let a = Math.min(...dated.map((e) => e.y)), b = Math.max(...dated.map((e) => e.y));
    if (b - a < 10) { a -= 5; b += 5; }
    const x = (y) => m.l + ((y - a) / (b - a)) * (W - m.l - m.r);
    const base = H - m.b;
    const step = [5, 10, 20, 25, 50, 100, 200].find((s) => (b - a) / s <= (W < 400 ? 4 : 6)) || 500;
    let g = "";
    for (let y = Math.ceil(a / step) * step; y <= b; y += step) g += `<line x1="${x(y)}" x2="${x(y)}" y1="${m.t}" y2="${base}" stroke="rgba(255,255,255,.07)"/><text x="${x(y)}" y="${H - 6}" text-anchor="middle" fill="#9fb4c7" font-size="11">${y}</text>`;
    g += `<line x1="${m.l}" x2="${W - m.r}" y1="${base}" y2="${base}" stroke="rgba(255,255,255,.25)"/>`;
    const col = (e) => (e.imp ? "#ff3b42" : TYPE[LAKES[e.l].type].c);
    if (metric) {
      const vals = dated.filter((e) => e[metric.k] > 0);
      const max = Math.max(...vals.map((e) => e[metric.k]));
      const nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000].find((s) => max / s <= 3) || 100000;
      const top = Math.ceil(max / nice) * nice;
      const Y = (v) => base - (v / top) * (base - m.t - 4);
      for (let v = nice; v <= top; v += nice) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgba(255,255,255,.07)"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end" fill="#9fb4c7" font-size="10.5">${fmt(v)}</text>`;
      g += dated.filter((e) => !(e[metric.k] > 0)).map((e) => `<line x1="${x(e.y)}" x2="${x(e.y)}" y1="${base}" y2="${base - 6}" stroke="${e.imp ? "#ff3b42" : "rgba(201,216,229,.45)"}" stroke-width="1.5"><title>${esc(evDate(e))}: no value</title></line>`).join("");
      g += vals.sort((p, q) => p.imp - q.imp).map((e) => `<line x1="${x(e.y)}" x2="${x(e.y)}" y1="${base}" y2="${Y(e[metric.k])}" stroke="${col(e)}" stroke-opacity=".35"/><circle cx="${x(e.y)}" cy="${Y(e[metric.k])}" r="3.4" fill="${col(e)}"><title>${esc(evDate(e))}: ${sig(e[metric.k])} ${metric.u}</title></circle>`).join("");
    } else {
      const count = {};
      g += dated.sort((p, q) => p.imp - q.imp).map((e) => { count[e.y] = (count[e.y] || 0) + 1; const yy = base - 8 - (count[e.y] - 1) * 8; return `<circle cx="${x(e.y)}" cy="${Math.max(m.t + 4, yy)}" r="3.4" fill="${col(e)}"><title>${esc(evDate(e))}</title></circle>`; }).join("");
    }
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${metric ? metric.label : "Outburst history"} for ${dated.length} dated outbursts">${g}</svg>`;
  };
  draw(); requestAnimationFrame(draw);
}
function closeDrawer() {
  const dr = $("#drawer"); dr.classList.remove("is-open"); dr.setAttribute("aria-hidden", "true");
  $("#scrim").classList.remove("is-on"); state.sel = null; highlight(null);
  if (location.hash.startsWith("#lake-")) history.replaceState(null, "", "#map");
}

/* ---------- trends ---------- */
function renderTrends(list) {
  const N = list.length;
  const since = list.filter((e) => e.y >= 1985);
  const iceSince = since.filter((e) => LAKES[e.l].type === "ice").length;
  const mor = list.filter((e) => LAKES[e.l].type === "moraine").length;
  const imp = list.filter((e) => e.imp);
  const morImp = imp.filter((e) => LAKES[e.l].type === "moraine").length;
  $("#trends-title").textContent = N ? `${pct(since.length, N)}% of the ${fmt(N)} recorded outbursts happened in 1985 or later` : "No outbursts match these filters";
  $("#trends-sub").textContent = N ? `${pct(iceSince, since.length)}% of those drained from ice-dammed lakes, many first detected on satellite images. Moraine-dammed lakes account for ${pct(mor, N)}% of all outbursts but ${pct(morImp, imp.length)}% of those with reported damage or fatalities.` : "Clear some filters to see the trends.";
  const lakes = new Set(list.map((e) => e.l));
  const fat = list.reduce((s, e) => s + (e.fat > 0 ? e.fat : 0), 0);
  $("#trend-kpis").innerHTML = [
    [fmt(N), "recorded outbursts"], [fmt(lakes.size), "lakes"], [fmt(new Set([...lakes].map((i) => LAKES[i].country)).size), "countries"],
    [fmt(imp.length), "with reported impacts", "hazard"], [fmt(fat), "reported fatalities", "hazard"], [fmt(list.filter((e) => e.qp != null).length), "with peak discharge"],
  ].map(([b, s, c]) => `<div class="card kpi-card ${c || ""}"><b>${b}</b><span>${s}</span></div>`).join("");

  drawDecades(list);
  barsBy(list, "#bars-region", (e) => LAKES[e.l].region, 20);
  barsBy(list, "#bars-country", (e) => LAKES[e.l].country, 12);
  const withM = list.filter((e) => e.m);
  $("#mech-sub").textContent = `Reported for ${fmt(withM.length)} of ${fmt(N)} outbursts (${pct(withM.length, N)}%)`;
  barsBy(withM, "#bars-mech", (e) => normMech(e.m), 10);
  drawScatter(list);
  const dead = list.filter((e) => e.fat > 0).sort((a, b) => b.fat - a.fat).slice(0, 10);
  $("#tbl-deadly").innerHTML = dead.length ? `<thead><tr><th>Year</th><th>Lake</th><th>Country</th><th class="r">Fatalities</th></tr></thead><tbody>${dead.map((e) => {
    const L = LAKES[e.l];
    return `<tr><td class="num">${esc(e.y || "–")}</td><td><button class="link-btn" data-lake="${e.l}">${esc(lakeName(L))}</button><br><span style="color:var(--c-muted);font-size:12.5px">${esc(TYPE[L.type].name)}</span></td><td>${esc(L.country)}</td><td class="r">${fmt(e.fat)}</td></tr>`;
  }).join("")}</tbody>` : `<tbody><tr><td class="empty">No fatalities reported for these filters.</td></tr></tbody>`;
  $("#decade-legend").innerHTML = $("#scatter-legend").innerHTML = GROUPS.map((g) => `<span><i style="background:${g.c}"></i>${g.name}</span>`).join("");
}
function normMech(m) {
  const s = m.toLowerCase();
  if (s.includes("overtop")) return "Overtopping";
  if (s.includes("breach") || s.includes("collapse") || s.includes("failure")) return "Breach or collapse";
  if (s.includes("subglacial") || s.includes("tunnel") || s.includes("englacial") || s.includes("flotation")) return "Drainage under the ice";
  if (s.includes("jökulhlaup")) return "Jökulhlaup, unspecified";
  if (s.includes("ice") && s.includes("avalanche") || s.includes("landslide") || s.includes("rockfall")) return "Landslide or ice avalanche";
  return "Other";
}
function barsBy(list, sel, keyFn, top) {
  const agg = {};
  list.forEach((e) => { const k = keyFn(e) || "Unknown"; const g = groupOf(LAKES[e.l].type); (agg[k] = agg[k] || { n: 0, ice: 0, moraine: 0, other: 0 }); agg[k].n++; agg[k][g]++; });
  const rows = Object.entries(agg).sort((a, b) => b[1].n - a[1].n).slice(0, top);
  const max = rows.length ? rows[0][1].n : 1;
  $(sel).innerHTML = rows.length ? rows.map(([k, v]) => `<div class="bar-row" title="${esc(k)}: ${fmt(v.ice)} ice, ${fmt(v.moraine)} moraine, ${fmt(v.other)} other">
    <span class="lbl">${esc(k)}</span><span class="bar-track"><span style="display:flex;width:${(v.n / max) * 100}%">${GROUPS.map((g) => v[g.k] ? `<i style="width:${(v[g.k] / v.n) * 100}%;background:${g.c}"></i>` : "").join("")}</span></span>
    <span class="v">${fmt(v.n)}</span></div>`).join("") : `<p class="empty">No data</p>`;
}
const svgBox = (id, fn) => { const el = $(id); const ro = new ResizeObserver(() => fn()); ro.observe(el); fn(); };
let decadeData = [], scatterData = [];
function drawDecades(list) {
  const dec = {};
  let early = 0;
  list.forEach((e) => {
    if (!e.y) return;
    if (e.y < 1800) { early++; return; }
    const d = Math.floor(e.y / 10) * 10; dec[d] = dec[d] || { ice: 0, moraine: 0, other: 0 }; dec[d][groupOf(LAKES[e.l].type)]++;
  });
  decadeData = [];
  for (let d = 1800; d <= 2020; d += 10) decadeData.push({ d, ...(dec[d] || { ice: 0, moraine: 0, other: 0 }) });
  $("#decade-sub").textContent = `Since 1800, by dam type. ${early ? `${fmt(early)} earlier outburst${early === 1 ? "" : "s"} not shown. ` : ""}2020s covers 2020–2026 only.`;
  paintDecades();
}
function paintDecades() {
  const box = $("#fig-decades"), W = box.clientWidth, H = box.clientHeight; if (!W) return;
  const m = { l: 44, r: 8, t: 10, b: 26 };
  const max = Math.max(1, ...decadeData.map((x) => x.ice + x.moraine + x.other));
  const nice = [10, 20, 50, 100, 200, 250, 500, 1000, 2000].find((s) => max / s <= 5) || 5000;
  const top = Math.ceil(max / nice) * nice;
  const bw = (W - m.l - m.r) / decadeData.length;
  const y = (v) => H - m.b - (v / top) * (H - m.t - m.b);
  let g = "";
  for (let v = 0; v <= top; v += nice) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(255,255,255,${v ? 0.07 : 0.25})"/><text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#9fb4c7">${fmt(v)}</text>`;
  decadeData.forEach((x, i) => {
    let acc = 0; const x0 = m.l + i * bw + bw * 0.14, w = bw * 0.72;
    GROUPS.forEach((gr) => { const v = x[gr.k]; if (!v) return; g += `<rect x="${x0}" y="${y(acc + v)}" width="${w}" height="${y(acc) - y(acc + v)}" fill="${gr.c}"><title>${x.d}s · ${gr.name}: ${fmt(v)}</title></rect>`; acc += v; });
    const every = W < 520 ? 5 : 2;
    if (i % every === 0) g += `<text x="${x0 + w / 2}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#9fb4c7">${W < 520 ? x.d : x.d + "s"}</text>`;
  });
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Stacked column chart of recorded outbursts per decade since 1800">${g}</svg>`;
}
function drawScatter(list) {
  scatterData = list.filter((e) => e.qp > 0 && e.v0 > 0);
  $("#scatter-sub").textContent = `${fmt(scatterData.length)} outbursts with both values reported · log scales`;
  paintScatter();
}
function paintScatter() {
  const box = $("#fig-scatter"), W = box.clientWidth, H = box.clientHeight; if (!W) return;
  if (!scatterData.length) { box.innerHTML = `<p class="empty">No outbursts with both values for these filters.</p>`; return; }
  const m = { l: 62, r: 10, t: 24, b: 40 };
  const lx = (v) => Math.log10(v), xs = scatterData.map((e) => lx(e.v0)), ys = scatterData.map((e) => lx(e.qp));
  const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs)), y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys));
  const X = (v) => m.l + ((lx(v) - x0) / Math.max(1, x1 - x0)) * (W - m.l - m.r);
  const Y = (v) => H - m.b - ((lx(v) - y0) / Math.max(1, y1 - y0)) * (H - m.t - m.b);
  const lab = (p) => (p >= 0 ? fmt(10 ** p) : String(10 ** p));
  let g = "";
  for (let p = x0; p <= x1; p++) g += `<line x1="${X(10 ** p)}" x2="${X(10 ** p)}" y1="${m.t}" y2="${H - m.b}" stroke="rgba(255,255,255,.07)"/><text x="${X(10 ** p)}" y="${H - m.b + 16}" text-anchor="middle" font-size="11" fill="#9fb4c7">${lab(p)}</text>`;
  for (let p = y0; p <= y1; p++) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(10 ** p)}" y2="${Y(10 ** p)}" stroke="rgba(255,255,255,.07)"/><text x="${m.l - 8}" y="${Y(10 ** p) + 4}" text-anchor="end" font-size="11" fill="#9fb4c7">${lab(p)}</text>`;
  g += `<text x="${(W + m.l) / 2}" y="${H - 4}" text-anchor="middle" font-size="12" fill="#c9d8e5">Flood volume, million m³</text>`;
  g += `<text x="${m.l - 8}" y="12" text-anchor="start" font-size="12" fill="#c9d8e5">Peak discharge, m³/s</text>`;
  g += scatterData.map((e) => { const gr = GROUPS.find((q) => q.k === groupOf(LAKES[e.l].type)); return `<circle cx="${X(e.v0).toFixed(1)}" cy="${Y(e.qp).toFixed(1)}" r="3.4" fill="${gr.c}" fill-opacity=".7" stroke="${e.imp ? "#ff3b42" : "none"}" stroke-width="1.2" data-lake="${e.l}" style="cursor:pointer"><title>${esc(lakeName(LAKES[e.l]))}, ${esc(evDate(e))}: ${sig(e.v0)} million m³, ${sig(e.qp)} m³/s</title></circle>`; }).join("");
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Scatter plot of peak discharge against flood volume">${g}</svg>`;
}

/* ---------- data table ---------- */
const COLS = [
  { k: "date", h: "Date", v: (e) => evDate(e), s: (e) => evSortKey(e), cls: "num" },
  { k: "lake", h: "Lake", v: (e) => lakeName(LAKES[e.l]), html: (e) => `<button class="link-btn" data-lake="${e.l}">${esc(lakeName(LAKES[e.l]))}</button>` },
  { k: "glacier", h: "Glacier", v: (e) => LAKES[e.l].glacier },
  { k: "country", h: "Country", v: (e) => LAKES[e.l].country },
  { k: "region", h: "RGI region", v: (e) => LAKES[e.l].region },
  { k: "type", h: "Dam type", v: (e) => TYPE[LAKES[e.l].type].name },
  { k: "mech", h: "Mechanism", v: (e) => e.m || "" },
  { k: "vl", h: "Lake vol. (Mm³)", v: (e) => e.vl, n: 1 },
  { k: "v0", h: "Flood vol. (Mm³)", v: (e) => e.v0, n: 1 },
  { k: "qp", h: "Peak Q (m³/s)", v: (e) => e.qp, n: 1 },
  { k: "ab", h: "Area before (km²)", v: (e) => km2(e.ab), n: 1 },
  { k: "aa", h: "Area after (km²)", v: (e) => km2(e.aa), n: 1 },
  { k: "imp", h: "Impacts", v: (e) => (e.imp ? "Yes" : ""), html: (e) => (e.imp ? `<span class="badge badge-hazard">Yes</span>` : "") },
  { k: "fat", h: "Fatalities", v: (e) => (e.fat > 0 ? e.fat : null), n: 1 },
  { k: "ref", h: "Reference", v: (e) => (e.r != null ? REFS[e.r] : ""), wrap: 1 },
];
const PAGE = 50;
function tableRows(list) {
  let rows = list;
  if (state.lake != null) rows = rows.filter((e) => e.l === state.lake);
  const q = state.q.trim().toLowerCase();
  if (q) rows = rows.filter((e) => { const L = LAKES[e.l]; return [lakeName(L), L.lake, L.glacier, L.river, L.country, L.region, L.range, e.m, e.r != null ? REFS[e.r] : "", e.d, e.d0, e.d1].join(" ").toLowerCase().includes(q); });
  const c = COLS.find((x) => x.k === state.sort.k), dir = state.sort.dir;
  const key = c.s || c.v;
  return rows.slice().sort((a, b) => {
    const A = key(a), B = key(b);
    if (A == null || A === "") return 1; if (B == null || B === "") return -1;
    return (c.n ? A - B : String(A).localeCompare(String(B))) * dir;
  });
}
let lastRows = [];
function renderTable(list) {
  const rows = (lastRows = tableRows(list));
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  state.page = Math.min(state.page, pages - 1);
  const slice = rows.slice(state.page * PAGE, state.page * PAGE + PAGE);
  $("#data-count").textContent = `${fmt(rows.length)} outburst${rows.length === 1 ? "" : "s"}`;
  $("#lake-chip").innerHTML = state.lake != null ? `<button class="chip" id="clear-lake" aria-pressed="true">${esc(lakeName(LAKES[state.lake]))} ✕</button>` : "";
  $("#data-table").innerHTML = `<thead><tr>${COLS.map((c) => `<th class="${c.n ? "r" : ""}"><button class="th-sort" data-sort="${c.k}" ${state.sort.k === c.k ? `aria-sort="${state.sort.dir > 0 ? "ascending" : "descending"}"` : ""}>${c.h}</button></th>`).join("")}</tr></thead>
    <tbody>${slice.length ? slice.map((e) => `<tr>${COLS.map((c) => {
      const v = c.v(e);
      const body = c.html ? c.html(e) : c.n ? (v == null ? "" : sig(v)) : esc(v);
      return `<td class="c-${c.k} ${c.n ? "r" : ""} ${c.wrap ? "wrap" : ""} ${c.cls || ""}" data-l="${esc(c.h)}" ${c.wrap && v ? `title="${esc(v)}"` : ""}>${c.wrap && body ? `<span class="clamp">${body}</span>` : body}</td>`;
    }).join("")}</tr>`).join("") : `<tr><td colspan="${COLS.length}" class="empty">No outbursts match. Try clearing filters or the search.</td></tr>`}</tbody>`;
  $("#pager").innerHTML = `<span>Page ${state.page + 1} of ${pages}</span>
    <button class="btn btn-ghost btn-sm" data-page="-1" ${state.page === 0 ? "disabled" : ""}>Previous</button>
    <button class="btn btn-ghost btn-sm" data-page="1" ${state.page >= pages - 1 ? "disabled" : ""}>Next</button>`;
}
function toCSV(rows) {
  const q = (v) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ["date", "date_min", "date_max", "lake", "glacier", "country", "rgi_region", "mountain_range", "river", "longitude", "latitude", "dam_type", "mechanism", "lake_volume_1e6m3", "flood_volume_1e6m3", "peak_discharge_m3s", "lake_area_before_km2", "lake_area_after_km2", "reported_impacts", "fatalities", "reference"];
  return [head.join(","), ...rows.map((e) => { const L = LAKES[e.l]; return [e.d, e.d0, e.d1, L.lake, L.glacier, L.country, L.region, L.range, L.river, L.lon, L.lat, L.typeRaw || L.type, e.m, e.vl, e.v0, e.qp, km2(e.ab), km2(e.aa), e.imp ? "yes" : "", e.fat > 0 ? e.fat : "", e.r != null ? REFS[e.r] : ""].map(q).join(","); })].join("\n");
}
async function copyText(txt, btn) {
  try { await navigator.clipboard.writeText(txt); const o = btn.textContent; btn.textContent = "Copied"; setTimeout(() => (btn.textContent = o), 1600); return true; }
  catch { btn.textContent = "Copy not allowed here"; return false; }
}

/* ---------- versions ---------- */
const VERSIONS = [
  { v: "4.2", d: "2026-07-28", n: "Hundreds more ice-dam failures in Alaska, Patagonia and Iceland, with lake areas mapped before and after each outburst, plus newly reported moraine-dam failures in the Southern Andes. 255 GLOFs without coordinates, precise timing or satellite evidence were removed.", f: [["ODS", "downloads/glofdatabase_v4-2.ods"], ["CSV", "data/glofdatabase_v4.2.csv"]] },
  { v: "4.1", d: "2024-12-09", n: "New cases added.", f: [["ODS", "downloads/glofdatabase_v4-1.ods"]] },
  { v: "4.0", d: "2024-03-04", n: "Updated to 2023, previously unreported cases in the Southern Andes, and GLOF lake areas from the late 1980s to 2023.", f: [["ODS", "downloads/glofdatabase_v4.ods"]] },
  { v: "3.0", d: "2022-11-17", n: "Categorised impact data added. Archived on Zenodo.", f: [["ODS", "downloads/glofdatabase_v3.ods"], ["Zenodo", "https://doi.org/10.5281/zenodo.7330345"]] },
  { v: "2.0", d: "2022-03-01", n: "Lake area changes added.", f: [["CSV", "downloads/glofdatabase_v2.csv"]] },
  { v: "1.0", d: "2021-06-10", n: "Initial release.", f: [["CSV", "downloads/glofdatabase_v1.csv"]] },
];
function renderVersions() {
  $("#version-list").innerHTML = VERSIONS.map((x, i) => `<div class="card version ${i === 0 ? "is-current" : ""}">
    <span class="v-num">v${x.v}${i === 0 ? ` <span class="badge" style="vertical-align:middle">Current</span>` : ""}</span>
    <span class="v-date">${new Date(x.d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
    <span class="v-notes">${esc(x.n)}</span>
    <span style="display:flex;gap:6px;flex-wrap:wrap">${x.f.map(([l, h], j) => `<a class="btn ${i === 0 && j === 0 ? "btn-primary" : "btn-outline"} btn-sm" href="${h}" ${h.startsWith("http") ? "" : "download"}>${l}</a>`).join("")}</span></div>`).join("");
}

/* ---------- report ---------- */
function initReport() {
  $("#report-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const v = (id) => $(id).value.trim();
    const email = v("#r-email"), date = v("#r-date"), loc = v("#r-loc");
    const errs = [];
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errs.push("a valid email address");
    if (!/\d{4}/.test(date)) errs.push("the date of the GLOF (at least a year)");
    const m = loc.match(/(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)/);
    if (!m || Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) errs.push("the location as latitude, longitude");
    $("#r-err").textContent = errs.length ? `Please add ${errs.join(", ")}.` : "";
    if (errs.length) return;
    const txt = `GLOF report for the Glacier Lake Outburst Flood Database\n\nName: ${v("#r-name") || "–"}\nContact: ${email}\nDate of GLOF: ${date}\nLocation (lat, lon): ${m[1]}, ${m[2]}\n\nReference:\n${v("#r-ref") || "–"}\n\nAdditional information:\n${v("#r-info") || "–"}\n`;
    $("#report-text").textContent = txt;
    $("#report-mail").href = `mailto:georg.veh@uni-potsdam.de,natalie.luetzow@uni-potsdam.de?subject=${encodeURIComponent(`GLOF report: ${date}, ${m[1]}, ${m[2]}`)}&body=${encodeURIComponent(txt)}`;
    $("#report-result").hidden = false;
    $("#report-result").scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  $("#report-copy").addEventListener("click", (ev) => copyText($("#report-text").textContent, ev.currentTarget));
}

/* ---------- routing ---------- */
const VIEWS = ["map", "trends", "data", "about", "versions", "report"];
function showView(v) {
  if (!location.hash.startsWith("#lake-") && $("#drawer").classList.contains("is-open")) closeDrawer();
  $$(".view").forEach((s) => s.classList.toggle("is-active", s.id === `view-${v}`));
  $$(".nav-link").forEach((a) => a.classList.toggle("is-active", a.dataset.view === v));
  document.body.classList.toggle("on-map", v === "map");
  $("#main-nav").classList.remove("is-open");
  if (v === "map" && map) requestAnimationFrame(() => map.resize());
  if (v === "trends") requestAnimationFrame(() => { paintDecades(); paintScatter(); });
  if (v !== "map") window.scrollTo(0, 0);
}
function route() {
  const h = location.hash.slice(1);
  const lk = h.match(/^lake-(\d+)$/);
  if (lk) { showView("map"); if (LAKES.length) openLake(+lk[1], { fly: true }); return; }
  showView(VIEWS.includes(h) ? h : "map");
}

/* ---------- update all ---------- */
function update() {
  syncControls();
  const fd = $("#filter-dot"); if (fd) fd.hidden = !(state.region || state.y0 > YMIN || state.y1 < YMAX);
  const list = filtered();
  renderMapPanel(list); refreshMap(); renderTrends(list); state.page = 0; renderTable(list);
}

/* ---------- events ---------- */
function bind() {
  window.addEventListener("hashchange", route);
  $("#menu-toggle").addEventListener("click", (ev) => { const n = $("#main-nav"); n.classList.toggle("is-open"); ev.currentTarget.setAttribute("aria-expanded", n.classList.contains("is-open")); });
  $("#layers-toggle").addEventListener("click", (ev) => { const p = $("#layers"); p.classList.toggle("is-collapsed"); ev.currentTarget.setAttribute("aria-expanded", !p.classList.contains("is-collapsed")); });
  if (innerWidth < 860) { $("#layers").classList.add("is-collapsed"); $("#layers-toggle").setAttribute("aria-expanded", "false"); }
  $$("[data-base]").forEach((b) => b.addEventListener("click", () => setBase(b.dataset.base)));
  const tabs = $$(".ptabs [role=tab]");
  const selectTab = (t) => { tabs.forEach((x) => { const on = x === t; x.classList.toggle("is-on", on); x.setAttribute("aria-selected", on); x.tabIndex = on ? 0 : -1; $("#" + x.getAttribute("aria-controls")).hidden = !on; }); };
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => selectTab(t));
    t.addEventListener("keydown", (ev) => { if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") { const n = tabs[(i + (ev.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]; selectTab(n); n.focus(); } });
  });
  $("[data-toggle=globe]").addEventListener("change", (ev) => setProjection(ev.target.checked));
  $("[data-toggle=terrain]").addEventListener("change", (ev) => setTerrain(ev.target.checked));
  $("[data-toggle=glaciers]").addEventListener("change", (ev) => setGlacierOutlinesVisible(ev.target.checked));
  $("#tilt").addEventListener("input", (ev) => { map && map.setPitch(+ev.target.value); });
  $("#rotate").addEventListener("input", (ev) => { map && map.setBearing(+ev.target.value); });
  $("#reset-view").addEventListener("click", () => { closeDrawer(); map && map.flyTo({ ...HOME, essential: true }); });
  const inp = $("#lake-search");
  inp.addEventListener("input", () => runSearch(inp.value));
  inp.addEventListener("keydown", (ev) => {
    const btns = $$("#suggest button");
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") { ev.preventDefault(); sIdx = (sIdx + (ev.key === "ArrowDown" ? 1 : -1) + btns.length) % btns.length; btns.forEach((b, k) => b.classList.toggle("is-focus", k === sIdx)); }
    if (ev.key === "Enter") { ev.preventDefault(); pickSuggestion(sIdx < 0 ? 0 : sIdx); }
    if (ev.key === "Escape") { $("#suggest").innerHTML = ""; }
  });
  document.addEventListener("click", (ev) => {
    const s = ev.target.closest("[data-s]"); if (s) pickSuggestion(+s.dataset.s);
    if (!ev.target.closest(".searchbar")) $("#suggest").innerHTML = "";
    const lk = ev.target.closest("[data-lake]"); if (lk) openLake(+lk.dataset.lake, { fly: true });
    if (ev.target.closest("#drawer-close") || ev.target === $("#scrim")) closeDrawer();
    const evb = ev.target.closest(".ev-btn"); if (evb) { const li = evb.parentElement; li.classList.toggle("is-open"); evb.setAttribute("aria-expanded", li.classList.contains("is-open")); }
    const act = ev.target.closest("[data-act]");
    if (act && state.sel != null) {
      const L = LAKES[state.sel];
      if (act.dataset.act === "zoom") { if (location.hash !== `#lake-${state.sel}`) history.replaceState(null, "", `#lake-${state.sel}`); showView("map"); requestAnimationFrame(() => { map.resize(); flyToLake(L); }); }
      if (act.dataset.act === "table") { state.lake = state.sel; state.q = ""; $("#data-q").value = ""; state.page = 0; renderTable(filtered()); closeDrawer(); location.hash = "data"; }
      if (act.dataset.act === "link") copyText(location.href.split("#")[0] + `#lake-${state.sel}`, act);
    }
    const so = ev.target.closest("[data-sort]");
    if (so) { const k = so.dataset.sort; state.sort = { k, dir: state.sort.k === k ? -state.sort.dir : (COLS.find((c) => c.k === k).n ? -1 : 1) }; state.page = 0; renderTable(filtered()); }
    const pg = ev.target.closest("[data-page]"); if (pg) { state.page += +pg.dataset.page; renderTable(filtered()); $("#data-table").scrollIntoView({ block: "start" }); }
    if (ev.target.closest("#clear-lake")) { state.lake = null; renderTable(filtered()); }
  });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && $("#drawer").classList.contains("is-open")) closeDrawer(); });
  let qt; $("#data-q").addEventListener("input", (ev) => { clearTimeout(qt); qt = setTimeout(() => { state.q = ev.target.value; state.page = 0; renderTable(filtered()); }, 150); });
  $("#copy-csv").addEventListener("click", (ev) => copyText(toCSV(lastRows), ev.currentTarget));
  $("#dl-csv").addEventListener("click", (ev) => {
    try {
      const url = URL.createObjectURL(new Blob([toCSV(lastRows)], { type: "text/csv" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: "glof_v4.2_filtered.csv" });
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch { copyText(toCSV(lastRows), ev.currentTarget); }
  });
  const hdr = () => document.documentElement.style.setProperty("--header-h", `${$("#site-header").offsetHeight}px`);
  new ResizeObserver(hdr).observe($("#site-header")); hdr();
  svgBox("#fig-decades", paintDecades); svgBox("#fig-scatter", paintScatter);
}

/* ---------- boot ---------- */
async function boot() {
  bind(); initReport(); renderVersions();
  initMap().catch((err) => { $("#map").innerHTML = `<p class="empty">The map could not start in this browser (${esc(err.message)}).</p>`; });
  route();
  try {
    const [l, e, r] = await Promise.all(["data/lakes.json", "data/events.json", "data/refs.json"].map((u) => fetch(u).then((x) => { if (!x.ok) throw new Error(u); return x.json(); })));
    LAKES = l; EVENTS = e; REFS = r;
  } catch (err) {
    $("#map-kpis").innerHTML = `<div class="panel kpi"><b>Data unavailable</b><span>${esc(err.message)} could not be loaded</span></div>`; return;
  }
  buildFilterBars(); update();
  route();
}
boot();
}
