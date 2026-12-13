// Karte: Daten laden, Länder/Zonen/Punkte zeichnen, Farben
import { DATA, UN195, EXT30, FB, OCE, ZC, ZO, pxC, pxO, R_CAR_IN, R_OCE_IN, RIPPLE, CONTVIEW } from './data.js';
import { REGION, regionFeatures } from './regions.js';
import { $, S, th, fid } from './state.js';
import { tr } from './i18n.js';
import { time } from './debug.js';
import { sanitizeFeatures } from './geofix.js';

export const parse = s => s.split('|').map(x => x.split(':'));

export function indexGeo() { // Länder über ADM0_A3 / ISO_A3 finden, Seterra-Namen setzen, fehlende Gebiete ergänzen
  const idx = S.idx = {};
  S.geo.forEach(f => { const p = f.properties; [p.ADM0_A3, p.ISO_A3, p.ISO_A3_EH].forEach(c => { if (c && c !== '-99' && !idx[c]) idx[c] = f; }); });
  [...parse(UN195), ...parse(EXT30)].forEach(([c, n]) => {
    if (!idx[c] && FB[c]) {
      const [la, lo, en] = FB[c], d = .15;
      const f = { type: 'Feature', properties: { ADM0_A3: c, NAME: en, NAME_LONG: en, POP_EST: 1 }, geometry: { type: 'Polygon', coordinates: [[[lo - d, la - d], [lo + d, la - d], [lo + d, la + d], [lo - d, la + d], [lo - d, la - d]]] } };
      S.geo.push(f); idx[c] = f;
    }
    if (idx[c]) { idx[c]._de = n; idx[c]._code = c; }
  });
}
export function prep(f) { // Mittelpunkt/Box des größten Teilstücks + Entscheidung, ob ein Klick-Punkt nötig ist
  const g = f.geometry, ps = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let best = [0, 0], lb = [0, 0, 0, 0], ba = -1, minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
  ps.forEach(p => {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    p[0].forEach(c => { x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); y0 = Math.min(y0, c[1]); y1 = Math.max(y1, c[1]); });
    minx = Math.min(minx, x0); maxx = Math.max(maxx, x1); miny = Math.min(miny, y0); maxy = Math.max(maxy, y1);
    const a = (x1 - x0) * (y1 - y0); if (a > ba) { ba = a; best = [(y0 + y1) / 2, (x0 + x1) / 2]; lb = [x0, y0, x1, y1]; }
  });
  f._lb = lb; f._b = [minx, miny, maxx, maxy]; f._c = best; f._dot = (maxx - minx < 3.5) || OCE.includes(fid(f));
}
const shiftGeom = g => { const m = c => typeof c[0] === 'number' ? [c[0] + 360, c[1]] : c.map(m); return { type: g.type, coordinates: m(g.coordinates) }; };

// Genauigkeit der Grenzen: Gleiche Punkte werden bei allen Ländern gleich auf ein Raster gelegt (Länder teilen sich Grenzpunkte). Dadurch bleiben gemeinsame Grenzen deckungsgleich;
// das frühere Ausdünnen je Land hat Lücken und Überlappungen erzeugt. Bei normal feinen Daten (wenige Punkte) bleibt alles unverändert (Raster 0).
export function vertexCount(feats) { let n = 0; const w = a => typeof a[0] === 'number' ? n++ : a.forEach(w); feats.forEach(f => f.geometry && w(f.geometry.coordinates)); return n; }
export const gridFor = n => n > 600000 ? .03 : n > 300000 ? .015 : n > 150000 ? .008 : 0; // je feiner die Daten, desto gröber das Raster (Grad)
export function simp(g, grid = 0) {
  if (!grid) return g;
  const q = v => Math.round(v / grid) * grid;
  const ring = r => { const o = []; r.forEach(c => { const p = [q(c[0]), q(c[1])], l = o[o.length - 1]; if (!l || l[0] !== p[0] || l[1] !== p[1]) o.push(p); }); return o.length >= 4 ? o : r; };
  const poly = p => p.map(ring);
  return g.type === 'Polygon' ? { type: 'Polygon', coordinates: poly(g.coordinates) } : { type: 'MultiPolygon', coordinates: g.coordinates.map(poly) };
}

async function fetchGeo(list) { // 1. lokale Datei, danach Internet-Quellen mit Zeitlimit; liefert die Features oder null
  for (let i = 0; i < list.length; i++) {
    $('target-prompt').textContent = tr('Karte wird geladen …') + ' (' + tr('Quelle') + ' ' + (i + 1) + '/' + list.length + ')';
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), i === 0 ? 20000 : 45000);
    try { const r = await fetch(list[i], { signal: ctl.signal }); if (!r.ok) continue; const j = await r.json(); if (j && j.features) return j.features; } catch (e) {} finally { clearTimeout(to); }
  }
  return null;
}
export async function loadData() { const f = await fetchGeo(DATA); return f && f.filter(x => fid(x) !== 'ATA'); }
// Bundesländer / US-Staaten: laden, über die Namen zuordnen, einmal auf die Weltkarte bauen. Gibt eine Fehlermeldung zurück oder null.
export async function ensureRegion(kind) {
  if (S.reg[kind]) return null;
  const R = REGION[kind], raw = await fetchGeo(R.src);
  if (!raw) return tr('Kartendaten konnten nicht geladen werden:') + ' ' + R.file + ' (README)';
  const rf = regionFeatures(kind, raw), fx = sanitizeFeatures(rf.feats), feats = fx.features, missing = rf.missing;
  if (fx.removed) return tr('Kartendaten fehlerhaft:') + ' ' + fx.report[0] + ' (' + R.file + ')';
  if (missing.length) return tr('In den Kartendaten fehlen:') + ' ' + missing.join(', ') + ' (' + R.file + ')';
  let b = [90, 180, -90, -180];
  feats.forEach(f => { prep(f); S.idx[fid(f)] = f; b = [Math.min(b[0], f._b[1]), Math.min(b[1], f._b[0]), Math.max(b[2], f._b[3]), Math.max(b[3], f._b[2])]; });
  build(S.mapWorld, feats);
  S.reg[kind] = { feats, bounds: [[b[0], b[1]], [b[2], b[3]]] };
  return null;
}

// ---------- Farben ----------
const solvedColor = id => S.tmp[id] || (S.solved[id] !== undefined ? th().att[(S.solved[id] || 4) - 1] : null); // solved: 1–4 = Versuch, 0 = nicht gewusst
/* Pin-Modus: Land unter der Maus lila (wie das blinkende Land nach dem 4. Versuch); nur für offene, anklickbare Länder */
const hoverOk = id => S.hover === id && S.inGame && S.mode === 'click' && S.target && !S.locked && !S.practice && !S.reviewing && !S.over && S.valid.has(id) && S.solved[id] === undefined;
export function hover(id) { const old = S.hover; if (old === id) return; S.hover = id; if (old) refresh(old); if (id) refresh(id); }
const hov = (l, id) => l.on('mouseover', () => hover(id)).on('mouseout', () => hover(null));
/* Ländergrenzen schneiden den Ausschnitt v = [[Süd, West], [Nord, Ost]]; b = [West, Süd, Ost, Nord], sh = Verschiebung der Länge (Ozeanien) */
export const inView = (f, v, sh = 0) => f._b[0] + sh <= v[1][1] && f._b[2] + sh >= v[0][1] && f._b[1] <= v[1][0] && f._b[3] >= v[0][0];
function fillOf(id) {
  const c = solvedColor(id); if (c) return c;
  if (S.mode === 'type' && S.target && id === fid(S.target)) return th().hi;
  if (hoverOk(id)) return th().hi;
  return S.valid.has(id) ? th().land : th().off;
}
// S.show: null = alle Länder zeichnen (Weltkarte); sonst nur diese Ids (Kontinent, Bundesländer ...), alle anderen Ebenen sind unsichtbar und nicht anklickbar
const shown = id => !S.show || S.show.has(id), HIDE = { fill: false, stroke: false };
// Fläche: ein Hauch Rand in Füllfarbe schließt feine Lücken zwischen Nachbarn. Die sichtbare Grenzlinie ist eine eigene Ebene (lineSt) über allen Flächen, so wird keine Linie vom Nachbarn halb überdeckt.
const polySt = id => { if (!shown(id)) return HIDE; const c = fillOf(id); return { fill: true, stroke: true, fillColor: c, fillOpacity: 1, color: c, weight: .7, opacity: 1 }; };
const lineSt = id => { if (!shown(id)) return HIDE; const sv = solvedColor(id); return { fill: false, stroke: true, color: sv ? th().solvedLine : th().line, weight: sv ? 1.2 : .8, opacity: 1 }; }; // gelöste Länder: dunklere, kräftigere Grenzen
const dotOn = (id, l) => shown(id) && S.valid.has(id) && (l.always || l.wdeg < S.dotThr); // Klick-Punkt nur für schmale Länder dieser Karte
/* Punkte: zuerst groß (gut zu treffen), nach der Abgabe kleiner, mit kräftigem Rand in der Farbe des Versuchs */
const dotSt = (id, l) => {
  if (!dotOn(id, l)) return { radius: 4, fill: false, stroke: false };
  const c = solvedColor(id) || ((S.mode === 'type' && S.target && id === fid(S.target)) || hoverOk(id) ? th().hi : '#ffffff');
  return S.solved[id] !== undefined ? { radius: 4.5, fill: true, stroke: true, fillColor: c, fillOpacity: 1, color: th().ring, weight: 2, opacity: 1 }
    : { radius: 7, fill: true, stroke: true, fillColor: c, fillOpacity: 1, color: '#0f3d22', weight: 1.6, opacity: 1 };
};
const zoneSt = id => { if (!shown(id)) return HIDE; const c = solvedColor(id), v = S.valid.has(id), hv = hoverOk(id); return { stroke: true, color: th().zone, weight: c && v ? 2.4 : 1.5, dashArray: '6 5', opacity: v ? 1 : .85, fill: true, fillColor: c || (hv ? th().hi : '#fff'), fillOpacity: c && v ? .65 : hv ? .5 : .001 }; };

export function refresh(id) {
  const vis = shown(id), v = S.valid.has(id);
  (S.layers[id] || []).forEach(l => {
    // Karte ohne Ansicht (z. B. die kleinen Felder beim Start eines Kontinents): Leaflet kann Punkte dort nicht umstylen und bricht mit "reading 'subtract'" ab.
    // Übersprungen; fit() lädt die Karte beim nächsten Weltstart und resetDeck() färbt dann alles um.
    if (!l._map || !l._map._loaded) return;
    try {
      if (l.isLine) { setSt(l, lineSt(id)); return; } // Grenzlinie: nur Stil, nicht anklickbar
      l.options.interactive = l.zone ? vis && v : l.isDot ? dotOn(id, l) : vis; // unsichtbare oder ungültige Ebenen blockieren keine Klicks
      setSt(l, l.zone ? zoneSt(id) : l.isDot ? dotSt(id, l) : polySt(id));
    } catch (e) { console.warn('Ebene nicht umgefärbt:', id, e.message); } // eine Ebene darf nie das ganze Umfärben abbrechen
  });
}
export const refreshAll = () => { const t = performance.now(); Object.keys(S.layers).forEach(refresh); time('Umfärben (alle)', performance.now() - t); };
/* Stil nur setzen, wenn er sich geändert hat: spart bei jedem Umfärben die meisten Neuzeichnungen (weniger Ruckeln) */
function setSt(l, s) {
  const p = l._st; if (p) { let same = true; for (const k in s) if (p[k] !== s[k]) { same = false; break; } if (same) return; }
  l._st = { ...s }; l.setStyle(s);
}

let blinkT = null, blinkId = null;
export function setBlink(id, on) { // blinkt per Timer (funktioniert mit Canvas)
  clearInterval(blinkT);
  if (blinkId) { const o = blinkId; blinkId = null; delete S.tmp[o]; refresh(o); }
  if (!on) return;
  blinkId = id; let k = 0; blinkT = setInterval(() => { S.tmp[id] = (k++ % 2) ? '#ffffff' : th().hi; refresh(id); }, 400);
}
export function flyToBoundsInside(m, b, o) { // wie flyToBounds, nur wird der Ausschnitt vorher in die Kartengrenzen geschoben; sonst springt Leaflet nach dem Flug zurück
  const bounds = L.latLngBounds(b), tl = L.point(o.paddingTopLeft || [0, 0]), br = L.point(o.paddingBottomRight || [0, 0]);
  let z = m.getBoundsZoom(bounds, false, tl.add(br)); if (o.maxZoom) z = Math.min(z, o.maxZoom);
  if (!isFinite(z)) return;
  let c = m.project(bounds.getSouthWest(), z).add(m.project(bounds.getNorthEast(), z)).divideBy(2).add(br.subtract(tl).divideBy(2)); // gleicher Mittelpunkt wie bei Leaflet
  if (m.options.maxBounds) {
    const mb = L.latLngBounds(m.options.maxBounds), nw = m.project(mb.getNorthWest(), z), se = m.project(mb.getSouthEast(), z), h = m.getSize().divideBy(2);
    const lim = (v, lo, hi) => lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)); // Ansicht ganz in die Karte; ist die Karte kleiner als die Ansicht: mittig
    c = L.point(lim(c.x, nw.x + h.x, se.x - h.x), lim(c.y, nw.y + h.y, se.y - h.y));
  }
  m.flyTo(m.unproject(c, z), z, o);
}
export function ripple(m, ll, color) { // Abgabe-Effekt wie bei Seterra: durchsichtiger Ring wächst vom Landesmittelpunkt nach außen und verblasst
  if (!m || !ll || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  if (m === S.mapOce && ll[1] < 0) ll = [ll[0], ll[1] + 360]; // Ozeanien-Karte läuft über die Datumsgrenze
  const c = L.circleMarker(ll, { radius: 4, color, weight: 3, opacity: .9, fillColor: color, fillOpacity: .35, interactive: false }).addTo(m), t0 = performance.now();
  const go = now => {
    const k = Math.min(1, (now - t0) / RIPPLE.ms), e = 1 - (1 - k) * (1 - k); // läuft am Anfang schnell, am Ende langsam
    c.setStyle({ opacity: .9 * (1 - k), fillOpacity: .35 * (1 - k) }); c.setRadius(4 + (RIPPLE.r - 4) * e);
    if (k < 1) requestAnimationFrame(go); else m.removeLayer(c);
  };
  requestAnimationFrame(go);
}
export function flash(id) { S.tmp[id] = '#ff4b4b'; refresh(id); setTimeout(() => { delete S.tmp[id]; refresh(id); }, 450); }

// ---------- Ebenen bauen ----------
// Klick-Punkt sicher in die Zone legen: Liegt der Landesmittelpunkt knapp am Rand oder außerhalb, wandert der Punkt zum nächsten Punkt IM Inneren (mind. 40 % des größten Randabstands der Zone).
const mY = la => Math.log(Math.tan(Math.PI / 4 + la * Math.PI / 360)) * 180 / Math.PI, unY = y => (2 * Math.atan(Math.exp(y * Math.PI / 180)) - Math.PI / 2) * 180 / Math.PI;
export function dotSpot(poly, ll) { // poly: Zone als [[lat, lng], ...]; ll: Wunschposition [lat, lng]; Rechnung in der Mercator-Ebene
  const P = poly.map(c => [c[1], mY(c[0])]), p = [ll[1], mY(ll[0])], n = P.length;
  const inside = (x, y) => { let c = false; for (let i = 0, j = n - 1; i < n; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
  const edge = (x, y) => { let d = Infinity; for (let i = 0, j = n - 1; i < n; j = i++) { const ax = P[j][0], ay = P[j][1], dx = P[i][0] - ax, dy = P[i][1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); d = Math.min(d, Math.hypot(x - ax - t * dx, y - ay - t * dy)); } return d; };
  const xs = P.map(c => c[0]), ys = P.map(c => c[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), N = 40, cand = []; let best = 0;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) { const x = x0 + (x1 - x0) * i / N, y = y0 + (y1 - y0) * j / N; if (!inside(x, y)) continue; const d = edge(x, y); cand.push([x, y, d]); if (d > best) best = d; }
  const need = best * .4;
  if (!best || (inside(p[0], p[1]) && edge(p[0], p[1]) >= need)) return ll; // schon sicher drin
  let bp = null, bd = Infinity; cand.forEach(([x, y, d]) => { if (d < need) return; const q = Math.hypot(x - p[0], y - p[1]); if (q < bd) { bd = q; bp = [x, y]; } });
  return bp ? [unY(bp[1]), bp[0]] : ll;
}
function addZones(m, Z, conv) { // gestrichelte Zonen, unter dem Land gezeichnet; große zuerst
  const area = p => Math.abs(p.reduce((a, c, i) => { const d = p[(i + 1) % p.length]; return a + c[0] * d[1] - d[0] * c[1]; }, 0)) / 2;
  Object.entries(Z).sort((a, b) => area(b[1]) - area(a[1])).forEach(([c, p]) => {
    const f = S.idx[c]; if (!f) return;
    const id = fid(f), pl = p.map(conv), z = L.polygon(pl, zoneSt(id)).addTo(m); z.zone = true; (m._zp = m._zp || {})[id] = pl; // Zone merken (für die Lage der Klick-Punkte)
    (S.layers[id] = S.layers[id] || []).push(z); z.on('click', e => { L.DomEvent.stopPropagation(e); S.onClick(f, z); }); hov(z, id);
  });
}
/* Ein einzelnes kaputtes Land darf den Kartenaufbau nie abbrechen: erst alles auf einmal, bei einem Fehler Land für Land (das Land mit dem Fehler fehlt dann nur). */
function addGeo(m, data, opts) {
  try { L.geoJSON(data, opts).addTo(m); return; } catch (e) { console.warn('Karte: Sammelaufbau fehlgeschlagen, baue Land für Land:', e.message); }
  Object.keys(S.layers).forEach(id => { S.layers[id] = S.layers[id].filter(l => l._map); }); /* halb angelegte Ebenen verwerfen */
  data.forEach(f => { try { L.geoJSON(f, opts).addTo(m); } catch (e) { console.warn('Karte: ' + fid(f) + ' übersprungen:', e.message); } });
}
/* Alle Karten abbauen (zum Neuaufbau nach einem Fehler). Die Kartendaten bleiben erhalten. */
export function destroyMaps() {
  [S.mapWorld, S.mapCar, S.mapOce].forEach(m => { try { if (m) m.remove(); } catch (e) { /* war schon weg */ } });
  S.mapWorld = S.mapCar = S.mapOce = S.map = null; S.layers = {}; S.reg = {}; S.hover = null;
}
function build(m, data, zones, conv) { // Ebenen werden EINMAL gebaut und später nur umgefärbt
  if (zones) addZones(m, zones, conv);
  const reg = (f, l) => (S.layers[fid(f)] = S.layers[fid(f)] || []).push(l);
  /* Flächen: smoothFactor 0 = Leaflet vereinfacht die Linien nicht noch einmal je Land (das verschob gemeinsame Grenzen). */
  addGeo(m, data, {
    smoothFactor: 0, style: f => polySt(fid(f)),
    onEachFeature: (f, l) => { reg(f, l); l.on('click', e => { L.DomEvent.stopPropagation(e); S.onClick(f, l); }); hov(l, fid(f)); }
  });
  /* Grenzlinien zuletzt: liegen über allen Flächen */
  addGeo(m, data, { smoothFactor: 0, interactive: false, style: f => lineSt(fid(f)), onEachFeature: (f, l) => { l.isLine = true; reg(f, l); } });
  data.forEach(f => {
    if (!f._dot) return;
    const zp = m._zp && m._zp[fid(f)], d = L.circleMarker(zp ? dotSpot(zp, f._c) : f._c, { radius: 4 }).addTo(m); d.isDot = true; /* mit Zone: Punkt liegt sicher darin */ d.wdeg = f._b[2] - f._b[0]; d.always = OCE.includes(fid(f)); d.setStyle(dotSt(fid(f), d));
    (S.layers[fid(f)] = S.layers[fid(f)] || []).push(d);
    d.on('click', e => { L.DomEvent.stopPropagation(e); S.onClick(f, d); }); hov(d, fid(f));
  });
}
function mk(id, o) {
  // Zeichenfläche (Renderer) ZUERST anmelden, sonst fehlt ihr beim Laden die Größe und Leaflet bricht mit "reading 'min'" ab
  /* Zeichenfläche: 25 % über den sichtbaren Rand hinaus, damit beim Verschieben nichts leer bleibt (mehr kostet Speicher und Zeichenzeit) */
  const rend = L.canvas({ padding: .25 });
  const m = L.map(id, Object.assign({ renderer: rend, zoomControl: false, attributionControl: false, zoomSnap: .25 }, o));
  m.addLayer(rend);
  return m;
}
export async function initMaps(step) {
  S.map = S.mapWorld = mk('map', { minZoom: 1, maxBounds: [[-85, -180], [85, 180]], maxBoundsViscosity: 1 });
  S.mapCar = mk('map-car', { minZoom: 1, maxBounds: [[3, -90], [34, -52]], maxBoundsViscosity: 1 });
  S.mapOce = mk('map-oce', { minZoom: 1, maxBounds: [[-45, 120], [32, 245]], maxBoundsViscosity: 1 });
  const geo = S.geo;
  const hit = (b, w, so, e, n) => b[0] <= e && b[2] >= w && b[1] <= n && b[3] >= so;
  const wide = f => f._b[2] - f._b[0] >= 100 && !OCE.includes(fid(f)) && fid(f) !== 'NZL'; // z. B. Russland/USA nicht in Ozeanien
  const oce = f => !wide(f) && fid(f) !== 'CHN';
  // Ozeanien liegt an der Datumsgrenze: verschobene Kopie, damit Fidschi, Tonga, Samoa, Polynesien sichtbar sind
  const sh = f => ({ type: 'Feature', properties: f.properties, geometry: shiftGeom(f.geometry), _c: [f._c[0], f._c[1] + 360], _dot: f._dot, _de: f._de, _b: [f._b[0] + 360, f._b[1], f._b[2] + 360, f._b[3]] });
  await step(tr('Karte wird gebaut: Weltkarte …'));
  build(S.map, geo);
  await step(tr('Karte wird gebaut: Karibik …'));
  build(S.mapCar, geo.filter(f => hit(f._b, -90, 5, -52, 32)), ZC, pxC);
  await step(tr('Karte wird gebaut: Ozeanien …'));
  build(S.mapOce, geo.filter(f => oce(f) && hit(f._b, 115, -42, 240, 28)), ZO, pxO);
  build(S.mapOce, geo.filter(f => oce(f) && hit([f._b[0] + 360, f._b[1], f._b[2] + 360, f._b[3]], 115, -42, 240, 28)).map(sh));
  initGrips();
}

// ---------- Größe und Ausschnitt ----------
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export function layoutInsets() { // Standardhöhe nach Kartenhöhe; eine vom Spieler gezogene Größe bleibt erhalten
  if (S.cat !== 'world') { S.insetH = 0; return; } // die kleinen Karten gibt es nur bei der Weltkarte
  const fr = document.querySelector('.map-frame'), fh = fr.clientHeight, fw = fr.clientWidth, dh = clampN(Math.round(fh * .3), 90, 230);
  S.insetH = 0;
  document.querySelectorAll('.inset-box').forEach(e => {
    const z = S.insetSize[e.dataset.box], h = z ? clampN(z.h, 80, Math.round(fh * .7)) : dh;
    e.style.height = h + 'px'; S.insetH = Math.max(S.insetH, h); // die Weltkarte lässt unten so viel Platz wie das höchste Feld
    if (z) { e.style.maxWidth = 'none'; e.style.minWidth = '0'; e.style.width = clampN(z.w, 120, Math.round(fw * .7)) + 'px'; }
    else { e.style.width = ''; e.style.maxWidth = ''; e.style.minWidth = ''; } // Standardbreite aus dem Stylesheet
  });
}
let gripsReady = false;
function initGrips() { // Griff an der oberen Ecke: das Feld wächst nach oben und zur Mitte, bleibt aber in seiner Ecke
  if (gripsReady) return; gripsReady = true;
  document.querySelectorAll('.inset-grip').forEach(g => {
    const box = g.parentElement, k = box.dataset.box, dir = k === 'car' ? 1 : -1; // Karibik: Griff oben rechts, Ozeanien: oben links
    const other = () => document.querySelector('.inset-box:not([data-box="' + k + '"])'), map = () => k === 'car' ? S.mapCar : S.mapOce;
    g.addEventListener('pointerdown', e => {
      e.preventDefault(); g.setPointerCapture(e.pointerId);
      const x0 = e.clientX, y0 = e.clientY, w0 = box.offsetWidth, h0 = box.offsetHeight, fr = document.querySelector('.map-frame');
      const move = ev => {
        S.insetSize[k] = { w: clampN(w0 + dir * (ev.clientX - x0), 120, fr.clientWidth - other().offsetWidth - 4), h: clampN(h0 + (y0 - ev.clientY), 80, Math.round(fr.clientHeight * .7)) };
        layoutInsets(); map().invalidateSize({ animate: false });
      };
      const up = () => {
        ['pointermove', 'pointerup', 'pointercancel'].forEach((t, i) => g.removeEventListener(t, [move, up, up][i]));
        const m = map(); m.setMinZoom(0); m.fitBounds(k === 'car' ? R_CAR_IN : R_OCE_IN, { animate: false }); m.setMinZoom(m.getZoom()); // Ausschnitt neu einpassen
      };
      g.addEventListener('pointermove', move); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
    });
  });
}
window.addEventListener('resize', () => { if (S.mapCar) { layoutInsets(); [S.mapWorld, S.mapCar, S.mapOce].forEach(m => m.invalidateSize()); } });
const WORLD = [[-85, -180], [85, 180]], WORLD_VIEW = [[-58, -180], [84, 180]]; /* WORLD_VIEW: nur der wichtige Ausschnitt (ohne Antarktis und leeres Polarmeer) */
const padB = b => { const dy = (b[1][0] - b[0][0]) * .06, dx = (b[1][1] - b[0][1]) * .06; return [[Math.max(-85, b[0][0] - dy), Math.max(-180, b[0][1] - dx)], [Math.min(85, b[1][0] + dy), Math.min(180, b[1][1] + dx)]]; }; // Rand zum Verschieben
export function fit() { // Hauptkarte und Ausschnitt passend zur Auswahl (Welt, Kontinent, Bundesländer, US-Staaten)
  const fr = document.querySelector('.map-frame'), world = S.cat === 'world', oc = S.cat === 'cont' && S.cont === 'oc';
  fr.dataset.scope = world ? 'world' : oc ? 'oc' : 'other'; // steuert per CSS, welche Felder sichtbar sind
  S.map = oc ? S.mapOce : S.mapWorld; // Ozeanien: die Karte mit Datumsgrenze füllt das ganze Feld
  layoutInsets();
  [S.mapWorld, S.mapCar, S.mapOce].forEach(m => { m.invalidateSize(); m.setMinZoom(0); });
  const m = S.map;
  if (world) {
    m.setMaxBounds(WORLD); m.fitBounds([[-56, -170], [78, 180]], { animate: false, paddingBottomRight: [0, S.insetH + 6] }); m.setMinZoom(m.getZoom()); m.setMaxBounds(WORLD_VIEW);
    S.mapCar.fitBounds(R_CAR_IN, { animate: false }); S.mapOce.fitBounds(R_OCE_IN, { animate: false });
    S.mapCar.setMinZoom(S.mapCar.getZoom()); S.mapOce.setMinZoom(S.mapOce.getZoom()); // nicht weiter heraus als der Ausschnitt
  } else if (oc) { m.fitBounds(R_OCE_IN, { animate: false }); m.setMinZoom(m.getZoom()); }
  else { const b = S.cat === 'cont' ? CONTVIEW[S.cont] : S.reg[S.cat].bounds; m.setMaxBounds(WORLD); m.fitBounds(b, { animate: false }); m.setMinZoom(m.getZoom()); m.setMaxBounds(padB(b)); }
  S.fitZ = m.getZoom();
}
