// Fehlerprotokoll (läuft immer mit, kostet fast nichts) und Debug-Fenster (erscheint, wenn in den Einstellungen "Debug-Fenster" an ist; gilt nur für dieses Gerät).
import { S } from './state.js';

const LOG = [], TM = {}, MAX = 300;
let panel = null, btn = null, raf = 0, shown = false, fps = { n: 0, fps: 0, worst: 0, long: 0 };
const hhmmss = () => new Date().toTimeString().slice(0, 8);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const flat = a => a.map(x => x && x.message ? x.message : typeof x === 'object' ? (() => { try { return JSON.stringify(x); } catch (e) { return String(x); } })() : x).join(' ');

export function log(level, text) { LOG.push({ t: hhmmss(), level, text: String(text).slice(0, 500) }); if (LOG.length > MAX) LOG.shift(); if (shown) draw(); }
export function time(label, ms) { const e = TM[label] || (TM[label] = { n: 0, sum: 0, max: 0, last: 0 }); e.n++; e.sum += ms; e.last = ms; if (ms > e.max) e.max = ms; }
export const timed = (label, fn) => { const t = performance.now(); try { return fn(); } finally { time(label, performance.now() - t); } };
export const isDebug = () => { try { return localStorage.getItem('geora-debug') === '1'; } catch (e) { return false; } };
export function setDebug(on) { try { localStorage.setItem('geora-debug', on ? '1' : '0'); } catch (e) { /* ohne Speicher bleibt es aus */ } sync(); }

export function initDebug() {
  ['error', 'warn'].forEach(k => { const o = console[k].bind(console); console[k] = (...a) => { log(k, flat(a)); o(...a); }; });
  window.addEventListener('error', e => log('error', (e.message || 'Fehler') + (e.filename ? ' (' + e.filename.split('/').slice(-2).join('/') + ':' + e.lineno + ')' : '')));
  window.addEventListener('unhandledrejection', e => log('error', 'Promise: ' + ((e.reason && e.reason.message) || e.reason)));
  btn = document.createElement('button'); btn.id = 'dbg-btn'; btn.type = 'button'; btn.textContent = 'DBG'; btn.setAttribute('data-act', 'dbgToggle'); btn.setAttribute('aria-label', 'Debug-Fenster');
  panel = document.createElement('div'); panel.id = 'dbg';
  document.body.appendChild(btn); document.body.appendChild(panel); sync();
  log('info', 'Start, Version ' + (window.GEORA_BUILD || '?'));
}
function sync() { if (!btn) return; btn.style.display = isDebug() ? 'block' : 'none'; if (!isDebug() && shown) toggle(false); }
export function toggle(on) {
  shown = on === undefined ? !shown : on; panel.classList.toggle('show', shown);
  cancelAnimationFrame(raf);
  if (shown) { fps = { n: 0, fps: 0, worst: 0, long: 0 }; let last = performance.now(), prev = last, frames = 0, worst = 0; const loop = t => { frames++; const d = t - prev; prev = t; if (d > worst) worst = d; if (d > 50) fps.long++; if (t - last >= 1000) { fps.fps = Math.round(frames * 1000 / (t - last)); fps.worst = Math.round(worst); frames = 0; worst = 0; last = t; draw(); } raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop); draw(); }
}
const layerCount = m => Object.values(S.layers).reduce((n, a) => n + a.filter(l => l._map === m).length, 0);
export function report() { // alles als Text, zum Kopieren und Weitergeben
  const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB' : 'n/a';
  const L = ['Geora v' + (window.GEORA_BUILD || '?') + ' (' + (window.GEORA_DATE || '') + ')', navigator.userAgent, 'Fenster ' + innerWidth + 'x' + innerHeight + ' @' + (window.devicePixelRatio || 1) + ', Speicher ' + mem,
    'Karte: ' + S.cat + (S.cat === 'cont' ? '/' + S.cont + '/' + S.variant : S.cat === 'world' ? '/' + S.diff : '') + ' | Modus: ' + S.mode + (S.drill ? ' (Übung)' : '') + ' | Sprache: ' + S.lang,
    'Aufgaben: ' + (S.deck ? S.deck.length : 0) + ' offen, ' + (S.total || 0) + ' gesamt | gültig ' + (S.valid ? S.valid.size : 0) + ' | gezeigt ' + (S.show ? S.show.size : 'alle') + ' | fertig ' + (S.done || 0),
    'Ebenen: Welt ' + layerCount(S.mapWorld) + ', Karibik ' + layerCount(S.mapCar) + ', Ozeanien ' + layerCount(S.mapOce) + ' | geladen: ' + [S.mapWorld, S.mapCar, S.mapOce].map(m => m ? (m._loaded ? 'ja' : 'nein') : '-').join('/'),
    'FPS ' + fps.fps + ', längster Frame ' + fps.worst + ' ms, Ruckler (>50 ms) ' + fps.long, '', '--- Zeiten (ms: zuletzt / Schnitt / max / Anzahl)'];
  Object.entries(TM).forEach(([k, e]) => L.push(k + ': ' + Math.round(e.last) + ' / ' + Math.round(e.sum / e.n) + ' / ' + Math.round(e.max) + ' / ' + e.n));
  L.push('', '--- Protokoll'); LOG.slice(-80).forEach(e => L.push(e.t + ' ' + e.level + ' ' + e.text));
  return L.join('\n');
}
function draw() {
  if (!panel) return;
  const t = Object.entries(TM).map(([k, e]) => '<tr><td>' + esc(k) + '</td><td>' + Math.round(e.last) + '</td><td>' + Math.round(e.sum / e.n) + '</td><td>' + Math.round(e.max) + '</td><td>' + e.n + '</td></tr>').join('');
  const lg = LOG.slice(-40).reverse().map(e => '<div class="d-' + e.level + '">' + e.t + ' ' + esc(e.text) + '</div>').join('');
  const lines = report().split('\n').slice(0, 7).map(esc).join('<br>');
  panel.innerHTML = '<div class="dbg-h"><b>Debug</b><button type="button" data-act="dbgToggle" aria-label="Schließen">✕</button></div><div class="dbg-s">' + lines + '</div>'
    + '<div class="dbg-a"><button type="button" data-act="dbgReveal">Lösung zeigen</button><button type="button" data-act="dbgSkip">Überspringen</button><button type="button" data-act="dbgEnd">Runde beenden</button><button type="button" data-act="dbgRebuild">Karte neu aufbauen</button><button type="button" data-act="dbgCopy">Bericht kopieren</button><button type="button" data-act="dbgClear">Protokoll leeren</button></div>'
    + '<div class="dbg-n">Eingriffe (Lösung, Überspringen, Beenden) verhindern das Speichern der Runde.</div>'
    + (t ? '<table><tr><th>Zeit (ms)</th><th>zuletzt</th><th>Ø</th><th>max</th><th>n</th></tr>' + t + '</table>' : '') + '<div class="dbg-l">' + lg + '</div>';
}
export function clearLog() { LOG.length = 0; if (shown) draw(); }
export async function copyReport() {
  const txt = report();
  try { await navigator.clipboard.writeText(txt); log('info', 'Bericht kopiert'); }
  catch (e) { const ta = document.createElement('textarea'); ta.value = txt; ta.style.cssText = 'position:fixed;left:-999px'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); log('info', 'Bericht kopiert'); } catch (e2) { log('warn', 'Kopieren nicht möglich'); } ta.remove(); }
}
