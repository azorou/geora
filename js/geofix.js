// Kartendaten prüfen und reparieren, bevor Leaflet sie bekommt: ein einziges kaputtes Land darf nie den Kartenaufbau abbrechen.
// Entfernt: Einträge ohne Form, ohne Namen/Kürzel, mit unbrauchbaren Linien. Repariert: ungültige Punkte (NaN, fehlende Werte), doppelte Punkte, nicht geschlossene Linien, Breite über 85°.
const num = v => typeof v === 'number' && isFinite(v);
const okPt = c => Array.isArray(c) && c.length >= 2 && num(c[0]) && num(c[1]);

export function sanitizeFeatures(features) {
  const out = [], bad = [], st = { pts: 0, rings: 0, polys: 0, lat: 0 };
  const ring = r => {
    if (!Array.isArray(r)) return null;
    const o = []; let ch = false; /* ch: wurde etwas verändert? Sonst bleibt die ursprüngliche Linie (spart Speicher) */
    for (const c of r) {
      if (!okPt(c)) { st.pts++; ch = true; continue; }
      let p = c;
      if (c[1] > 85 || c[1] < -85) { p = [c[0], Math.max(-85, Math.min(85, c[1]))]; st.lat++; ch = true; } /* Leaflets Karte endet bei 85°; darüber wird die Rechnung unendlich */
      const l = o[o.length - 1];
      if (l && l[0] === p[0] && l[1] === p[1]) { st.pts++; ch = true; continue; }
      o.push(p);
    }
    if (o.length < 3) return null;
    const f = o[0], e = o[o.length - 1];
    if (f[0] !== e[0] || f[1] !== e[1]) { o.push([f[0], f[1]]); st.pts++; ch = true; }
    if (o.length < 4) return null;
    return ch ? o : r;
  };
  const poly = p => {
    if (!Array.isArray(p) || !p.length) return null;
    const outer = ring(p[0]); if (!outer) return null;
    const holes = p.slice(1).map(ring), good = holes.filter(Boolean); st.rings += holes.length - good.length;
    return outer === p[0] && good.length === holes.length && good.every((h, i) => h === p[i + 1]) ? p : [outer, ...good];
  };
  (features || []).forEach((f, i) => {
    const name = f && f.properties && (f.properties.ADM0_A3 || f.properties.ISO_A3 || f.properties.NAME) || 'Eintrag ' + (i + 1), g = f && f.geometry;
    if (!f || !f.properties || !(f.properties.ADM0_A3 || f.properties.ISO_A3 || f.properties.NAME)) { bad.push(name + ' (ohne Namen)'); return; }
    if (!g || !g.coordinates || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) { bad.push(name + ' (keine Fläche)'); return; }
    let coords;
    if (g.type === 'Polygon') coords = poly(g.coordinates);
    else {
      const ps = g.coordinates.map(poly), good = ps.filter(Boolean); st.polys += ps.length - good.length;
      coords = !good.length ? null : good.length === ps.length && good.every((x, i) => x === g.coordinates[i]) ? g.coordinates : good;
    }
    if (!coords) { bad.push(name + ' (keine gültige Linie)'); return; }
    out.push(coords === g.coordinates ? f : { ...f, geometry: { type: g.type, coordinates: coords } });
  });
  const report = [];
  if (bad.length) report.push(bad.length + ' Einträge entfernt: ' + bad.slice(0, 6).join(', ') + (bad.length > 6 ? ' …' : ''));
  if (st.pts || st.rings || st.polys || st.lat) report.push('repariert: ' + st.pts + ' Punkte, ' + st.rings + ' Löcher, ' + st.polys + ' Teilflächen, ' + st.lat + ' Breitenwerte');
  return { features: out, report, removed: bad.length };
}
