// Tramo — controlador de la interfaz (pantallas, grabación, copiloto y telemetría).

import { detectNotes, noteLabel } from './curves.js';
import { SpeedEstimator } from './geo.js';
import { Recorder } from './recorder.js';
import { CopilotEngine } from './copilot.js';
import { TelemetryEngine } from './telemetry.js';
import { Voice } from './voice.js';
import { Motion } from './motion.js';
import { store } from './storage.js';
import { esc, fmtKm, fmtMeters, fmtTime, fmtTimeTenths, fmtDate, fmtAgo, enDist, round10 } from './format.js';
import { TramoMap, packStore, cacheApiOk, downloadTileBlob, savePackTile, deletePackTiles } from './map.js';
import { planPack, packSignature, pathLengthM, tileUrl, PACK } from './tiles.js';
import {
  NAV,
  nominatimSearchUrl,
  nominatimReverseUrl,
  osrmRouteUrl,
  parseNominatim,
  parseReverse,
  parseOsrm,
  fmtNavDist,
  NavEngine,
  stageFromRoute,
} from './nav.js';

// ---------------------------------------------------------------------------
// Base
// ---------------------------------------------------------------------------

const $ = (sel) => document.querySelector(sel);
const UA = navigator.userAgent || '';
const IS_IOS = /iP(hone|ad|od)/.test(UA) || (/Macintosh/.test(UA) && 'ontouchend' in document);
const IS_ANDROID = /Android/i.test(UA);
const GEO_OPTS = { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 };
const RUN_SCREENS = ['record-run', 'copilot-run', 'tele-run'];

const voice = new Voice();
const motion = new Motion();

const state = {
  settings: store.loadSettings(),
  stages: store.loadStages(),
  stageId: null,
  recName: null,
  record: null,
  recordResult: null,
  copilot: null,
  copilotResult: null,
  telemetry: null,
  teleResult: null,
  teleSelection: 'free',
  draw: null,
  drawMap: null,
  stageMap: null,
  recMap: null,
  copilotMap: null,
  copilotMapRun: null,
  offlineStageId: null,
  offlineDl: null,
  offlineFlash: null,
  // GPS normal.
  gps: null, // ruta GPS en marcha
  gpsMap: null,
  gpsMapRun: null,
  gpsPickMap: null,
  gpsPickOpen: false,
  gpsPickTapped: false,
  gpsLocating: false,
  gpsHomePos: null,
  gpsDest: null, // { name, display, lat, lon }
  gpsSearch: [],
  gpsSearchQ: '',
  gpsPickedIdx: -1,
  gpsSearchSeq: 0,
  gpsSearchBusy: false,
  gpsSearchPending: null,
  gpsSearchAt: 0,
  gpsSearchTimer: 0,
  gpsRouteBusy: false,
  gpsResult: null,
};
voice.setEnabled(state.settings.voiceOn);

let navStack = ['home'];

function setText(id, text) {
  const el = document.getElementById(id);
  if (el && el.textContent !== text) el.textContent = text;
}

function showBox(id, { title, html, tone = '' }) {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = 'alert-box' + (tone ? ' ' + tone : '');
  el.innerHTML = `<h3>${esc(title)}</h3>${html || ''}`;
  el.hidden = false;
}

function hideBox(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.hidden = true;
  el.innerHTML = '';
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function getStage(id) {
  return state.stages.find((s) => s.id === id) || null;
}

function persistStageUpdate(updated) {
  const idx = state.stages.findIndex((s) => s.id === updated.id);
  if (idx >= 0) state.stages[idx] = updated;
  else state.stages.unshift(updated);
  return store.saveStages(state.stages);
}

function curveCountOf(stage) {
  return (stage.notes || []).filter((n) => n.type === 'curve').length;
}

function arrowUseId(note) {
  if (!note || note.type === 'straight') return 'i-straight';
  return note.dir === 'left' ? 'i-left' : 'i-right';
}

function shortLabel(note) {
  if (!note) return '';
  if (note.type === 'straight') return 'Recto';
  return `${note.dir === 'left' ? 'Izq' : 'Der'} ${note.grade}`;
}

function dec1(v) {
  return Number(v || 0).toFixed(1).replace('.', ',');
}

/** Tamaño en MB con palabras sencillas: «1,2 MB». */
function fmtMB(bytes) {
  const mb = Math.max(0.1, (Number(bytes) || 0) / (1024 * 1024));
  const txt = mb < 10 ? mb.toFixed(1) : String(Math.round(mb));
  return `${txt.replace('.', ',')} MB`;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// Modales
// ---------------------------------------------------------------------------

function closeModal() {
  $('#modal-root').innerHTML = '';
}

function showModal({ title, body, actions = [{ label: 'Entendido', kind: 'primary' }], wide = false }) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2><div class="modal-body">${body || ''}</div><div class="modal-actions"></div></div></div>`;
  const actionsEl = root.querySelector('.modal-actions');
  for (const a of actions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn ' + (a.kind === 'ghost' ? 'btn-secondary' : a.kind === 'danger' ? 'btn-danger' : a.kind === 'secondary' ? 'btn-secondary' : 'btn-primary');
    b.textContent = a.label;
    b.addEventListener('click', () => {
      let keep = false;
      if (a.onClick) keep = a.onClick() === false;
      if (!keep) closeModal();
    });
    actionsEl.appendChild(b);
  }
  if (wide) root.querySelector('.modal')?.classList.add('modal-wide');
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

// ---------------------------------------------------------------------------
// Permisos: ubicación y movimiento
// ---------------------------------------------------------------------------

function geoSupportProblem() {
  if (!window.isSecureContext) {
    return {
      kind: 'insecure',
      title: 'Abre Tramo con conexión segura',
      html: '<p>La ubicación solo funciona si la dirección empieza por <strong>https://</strong>. Abre la dirección completa de Tramo en Safari o Chrome y vuelve a intentar.</p>',
    };
  }
  if (!('geolocation' in navigator)) {
    return {
      kind: 'unsupported',
      title: 'Este navegador no da la ubicación',
      html: '<p>Abre Tramo en Safari (iPhone) o en Chrome (Android). Si ya estás ahí, actualiza el navegador.</p>',
    };
  }
  return null;
}

function geoError(kind) {
  const iphone = `<h3>En iPhone (Safari)</h3><ol><li>Toca el botón <strong>«aA»</strong> (o el ícono de ajustes) al lado de la dirección de Tramo.</li><li>Entra a <strong>«Configuración del sitio web»</strong>.</li><li>En <strong>«Ubicación»</strong> elige <strong>«Permitir»</strong>.</li><li>Recarga la página y vuelve a intentar.</li></ol><p>Si no aparece esa opción: ve a <strong>Ajustes → Safari → Ubicación</strong> y elige «Preguntar» o «Permitir». Revisa también <strong>Ajustes → Privacidad y seguridad → Localización</strong> y deja activados «Safari» (o «Tramo» si aparece).</p>`;
  const android = `<h3>En Android (Chrome)</h3><ol><li>Toca el <strong>candado</strong> o el ícono de ajustes a la izquierda de la dirección de Tramo.</li><li>Entra a <strong>«Permisos»</strong>.</li><li>En <strong>«Ubicación»</strong> elige <strong>«Permitir»</strong>.</li><li>Recarga la página y vuelve a intentar.</li></ol><p>Revisa también que la ubicación del teléfono esté encendida: desliza desde arriba de la pantalla y toca «Ubicación».</p>`;
  const desktop = `<h3>En el computador (Chrome)</h3><ol><li>Toca el candado al lado de la dirección de Tramo.</li><li>Entra a «Permisos» → «Ubicación» → «Permitir».</li><li>Recarga la página.</li></ol>`;
  if (kind === 'denied') {
    return {
      kind,
      title: 'El navegador no dejó usar la ubicación',
      html: (IS_IOS ? iphone : IS_ANDROID ? android : desktop + iphone) + '<p>Después de cambiar el permiso, toca otra vez el botón para empezar.</p>',
    };
  }
  if (kind === 'unavailable') {
    return {
      kind,
      title: 'No hay señal de ubicación',
      html: `<p>Revisa que la ubicación (GPS) del celular esté encendida y sal a un lugar despejado, sin techo.</p>${IS_IOS ? '<p>En iPhone: <strong>Ajustes → Privacidad y seguridad → Localización</strong> debe estar activado.</p>' : IS_ANDROID ? '<p>En Android: desliza desde arriba y activa <strong>«Ubicación»</strong>.</p>' : ''}<p>Luego toca otra vez el botón para empezar.</p>`,
    };
  }
  if (kind === 'timeout') {
    return {
      kind,
      title: 'El GPS tardó mucho en responder',
      html: '<p>La primera señal puede tardar unos segundos. Sal a un lugar despejado y toca otra vez el botón para empezar.</p>',
    };
  }
  return { kind, title: 'No se pudo usar la ubicación', html: '<p>Intenta otra vez. Si sigue igual, cierra y vuelve a abrir Tramo.</p>' };
}

function motionHelpHtml() {
  const iphone = `<h3>En iPhone (Safari)</h3><ol><li>Toca el botón <strong>«aA»</strong> al lado de la dirección de Tramo.</li><li>Entra a <strong>«Configuración del sitio web»</strong>.</li><li>Activa <strong>«Movimiento y orientación»</strong>.</li><li>Cierra y vuelve a abrir Tramo, y toca «Empezar telemetría» otra vez.</li></ol><p>Si no aparece esa opción, revisa <strong>Ajustes → Safari → Movimiento y orientación</strong> (según la versión de iPhone).</p>`;
  const android = `<h3>En Android (Chrome)</h3><ol><li>Toca el candado al lado de la dirección de Tramo.</li><li>Entra a «Permisos» y permite el acceso a movimiento o sensores.</li><li>Recarga la página y vuelve a intentar.</li></ol>`;
  const desktop = IS_IOS || IS_ANDROID ? '' : '<p>En un computador no hay acelerómetro: las fuerzas G se estiman con el GPS.</p>';
  return `<p>Las fuerzas G se miden con el acelerómetro del celular. Si el navegador no lo permite, la telemetría funciona igual: mide velocidad y frenadas, y estima las G con el GPS.</p>${IS_IOS ? iphone : IS_ANDROID ? android : desktop + iphone}`;
}

/** Primera posición GPS (también dispara el permiso del navegador). */
function getPositionOnce() {
  const support = geoSupportProblem();
  if (support) return Promise.resolve({ ok: false, ...support });
  return new Promise((resolve) => {
    let done = false;
    let watchId = null;
    let lastKind = 'timeout';
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (watchId != null) {
        try {
          navigator.geolocation.clearWatch(watchId);
        } catch {
          /* nada */
        }
      }
      resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: false, ...geoError(lastKind) }), 20000);
    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => finish({ ok: true, coords: pos.coords }),
        (err) => {
          const code = err && err.code;
          if (code === 1) finish({ ok: false, ...geoError('denied') });
          else lastKind = code === 2 ? 'unavailable' : 'timeout';
        },
        GEO_OPTS
      );
    } catch {
      finish({ ok: false, ...geoError('unsupported') });
    }
  });
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) return await navigator.wakeLock.request('screen');
  } catch {
    /* sin permiso o sin soporte: la pantalla se apagará según el celular */
  }
  return null;
}

function releaseWakeLock(lock) {
  try {
    if (lock && !lock.released) {
      const p = lock.release();
      if (p && p.catch) p.catch(() => {});
    }
  } catch {
    /* nada */
  }
}

function gpsPillInfo(g, now) {
  if (g.denied) return { text: 'GPS bloqueado', cls: 'bad' };
  if (!g.lastFixAt) return { text: 'Buscando GPS…', cls: 'warn' };
  const age = now - g.lastFixAt;
  if (age > 6000) return { text: 'Buscando GPS…', cls: 'warn' };
  const acc = g.acc;
  if (acc == null) return { text: 'GPS listo', cls: 'good' };
  if (acc <= 12) return { text: `GPS ±${Math.round(acc)} m`, cls: 'good' };
  if (acc <= 28) return { text: `GPS ±${Math.round(acc)} m`, cls: 'warn' };
  return { text: `GPS débil ±${Math.round(acc)} m`, cls: 'bad' };
}

function updateGpsPill(el, g) {
  if (!el) return;
  const info = gpsPillInfo(g, Date.now());
  const cls = 'gps-pill ' + info.cls;
  if (el.textContent !== info.text) el.textContent = info.text;
  if (el.className !== cls) el.className = cls;
}

// ---------------------------------------------------------------------------
// Navegación
// ---------------------------------------------------------------------------

function activate(name) {
  for (const sec of document.querySelectorAll('.screen')) {
    sec.classList.toggle('active', sec.id === 's-' + name);
  }
  window.scrollTo(0, 0);
  if (RUN_SCREENS.includes(name)) startTicker();
  else stopTicker();
  const render = RENDER[name];
  if (render) render();
  onScreenShown(name);
}

/** Ajustes al tamaño real de la pantalla después de mostrarla (mapas). */
function onScreenShown(name) {
  requestAnimationFrame(() => {
    if (name === 'home' && state.gpsPickMap && state.gpsPickOpen) state.gpsPickMap.resize();
    if (name === 'gps-run' && state.gpsMap) {
      state.gpsMap.resize();
      const run = state.gps;
      if (run) followGpsMap(run, run.lastPos.lat, run.lastPos.lon, true);
    }
    if (name === 'draw' && state.drawMap) state.drawMap.resize();
    if (name === 'stage' && state.stageMap) state.stageMap.resize();
    if (name === 'record-run' && state.recMap) {
      state.recMap.resize();
      if (state.record) state.recMap.setTrack(state.record.recorder.points);
    }
    if (name === 'copilot-run' && state.copilotMap) {
      state.copilotMap.resize();
      const run = state.copilot;
      if (run) {
        if (state.copilotMapRun !== run) {
          state.copilotMapRun = run;
          state.copilotMap.setRoute(run.stage.points, { fit: true });
        }
        if (run.pos) state.copilotMap.setCar(run.pos.lat, run.pos.lon);
      }
    }
  });
}

function go(name, opts = {}) {
  if (opts.replace) {
    navStack[navStack.length - 1] = name;
    try {
      history.replaceState({ nav: navStack.length }, '');
    } catch {
      /* nada */
    }
  } else {
    navStack.push(name);
    try {
      history.pushState({ nav: navStack.length }, '');
    } catch {
      /* nada */
    }
  }
  activate(name);
}

function goHome() {
  navStack = ['home'];
  try {
    history.replaceState({ nav: 1 }, '');
  } catch {
    /* nada */
  }
  activate('home');
}

window.addEventListener('popstate', () => {
  // Durante una pasada no se sale con "atrás" por accidente.
  if (state.record || state.copilot || state.telemetry || state.gps) {
    try {
      history.pushState({ nav: navStack.length }, '');
    } catch {
      /* nada */
    }
    return;
  }
  if (navStack.length > 1) {
    navStack.pop();
    activate(navStack[navStack.length - 1]);
  } else {
    try {
      history.pushState({ nav: 1 }, '');
    } catch {
      /* nada */
    }
  }
});

// ---------------------------------------------------------------------------
// Piezas de interfaz compartidas
// ---------------------------------------------------------------------------

function notesListHtml(notes, refs = null, opts = {}) {
  const { onlyCurves = false, prevRefs = null } = opts;
  let n = 0;
  const rows = [];
  notes.forEach((note, i) => {
    if (onlyCurves && note.type !== 'curve') return;
    n++;
    const iconId = arrowUseId(note);
    const iconClass = note.type === 'straight' ? 'note-icon straight' : 'note-icon';
    let sub;
    let ref = '';
    if (note.type === 'straight') {
      sub = `${fmtMeters(Math.max(0, note.length))} de largo · desde ${fmtMeters(round10(note.startS))}`;
      if (refs != null || prevRefs) ref = '<span class="note-ref none"></span>';
    } else {
      sub = `a ${fmtMeters(round10(note.startS))} del inicio`;
      if (prevRefs) {
        const now = refs ? refs[i] : null;
        const before = prevRefs[i];
        if (now == null) ref = '<span class="note-ref none">sin paso</span>';
        else if (before == null) ref = `<span class="note-ref none">${now} km/h · primera vez</span>`;
        else ref = `<span class="note-ref">${now} km/h · antes ${before}</span>`;
      } else if (refs != null) {
        const r = refs[i];
        ref = r != null ? `<span class="note-ref">${r} km/h</span>` : '<span class="note-ref none">—</span>';
      }
    }
    rows.push(
      `<li class="note-row"><span class="note-num">${n}</span><span class="${iconClass}"><svg viewBox="0 0 100 100" aria-hidden="true"><use href="#${iconId}"/></svg></span><span class="note-main"><span class="note-title">${noteLabel(note)}</span><span class="note-sub">${sub}</span></span>${ref}</li>`
    );
  });
  if (!rows.length) {
    return '<li class="note-row"><span class="note-main"><span class="note-sub">No hay curvas detectadas en este tramo.</span></span></li>';
  }
  return rows.join('');
}

function setArrow(el, note) {
  const id = arrowUseId(note);
  if (el.dataset.icon === id) return;
  el.dataset.icon = id;
  el.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><use href="#${id}"/></svg>`;
}

function setProgress(el, p) {
  el.style.width = `${Math.round(Math.max(0, Math.min(1, p || 0)) * 100)}%`;
}

function defaultRecName() {
  return `Tramo ${state.stages.length + 1}`;
}

// ---------------------------------------------------------------------------
// Pantalla: inicio
// ---------------------------------------------------------------------------

function renderHome() {
  // GPS normal: destino elegido y resultados de la última búsqueda.
  const input = $('#gps-dest');
  if (input && state.gpsDest && !input.value) input.value = state.gpsDest.name;
  const btn = $('#btn-gps-start');
  if (btn) {
    btn.disabled = !state.gpsDest || state.gpsRouteBusy;
    btn.textContent = state.gpsRouteBusy ? 'Calculando…' : 'Empezar ruta';
  }
  renderGpsChosen();
  renderGpsResults(state.gpsSearch);
  const pickBtn = $('#btn-gps-map');
  if (pickBtn) pickBtn.setAttribute('aria-expanded', String(state.gpsPickOpen));
  const pickWrap = $('#gps-pick-wrap');
  if (pickWrap) pickWrap.hidden = !state.gpsPickOpen;
  if (state.gpsPickOpen && state.gpsPickMap) state.gpsPickMap.resize();
}

/** Lista de tramos (vive en la pantalla «Rally»). */
function renderStagesList() {
  const list = $('#stages-list');
  if (!list) return;
  const stages = state.stages.slice().sort((a, b) => b.createdAt - a.createdAt);
  setText('stages-count', stages.length ? `${stages.length} guardado${stages.length === 1 ? '' : 's'}` : '');
  if (!stages.length) {
    list.innerHTML = '<div class="panel empty-card"><svg class="empty-ico" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-flag"/></svg><p><strong>Todavía no tienes tramos.</strong></p><p class="muted">Toca «Grabar un tramo» y maneja el recorrido una vez, o guarda una ruta del GPS. Queda guardado aquí para correrlo sin internet.</p></div>';
    return;
  }
  list.innerHTML = stages
    .map((s) => {
      const curves = curveCountOf(s);
      const tag = s.source === 'drawn' ? ' · dibujada' : s.source === 'gps' ? ' · ruta GPS' : '';
      const meta = `${fmtKm(s.lengthM)} · ${curves} ${curves === 1 ? 'curva' : 'curvas'}${tag}`;
      const lr = s.lastRun;
      const sub = lr ? `Última vez: ${fmtTime(lr.durationS)} · máx ${lr.maxKmh} km/h` : 'Todavía no lo has corrido';
      return `<button class="stage-card" type="button" data-stage-id="${esc(s.id)}"><span class="stage-main"><span class="stage-name">${esc(s.name)}</span><span class="stage-meta">${meta}</span><span class="stage-sub">${sub} · ${fmtAgo(s.createdAt)}</span></span><span class="stage-cta" aria-hidden="true"><svg viewBox="0 0 24 24"><use href="#i-chev"/></svg></span></button>`;
    })
    .join('');
}

function renderRally() {
  renderStagesList();
}

// ---------------------------------------------------------------------------
// Pantalla: detalle del tramo
// ---------------------------------------------------------------------------

function openStage(id) {
  state.stageId = id;
  go('stage');
}

function renderStage() {
  const stage = getStage(state.stageId);
  if (!stage) {
    goHome();
    return;
  }
  const curves = curveCountOf(stage);
  const drawn = stage.source === 'drawn';
  const fromGps = stage.source === 'gps';
  const badge = $('#sd-badge');
  if (badge) {
    badge.textContent = drawn ? 'Ruta dibujada' : fromGps ? 'Ruta GPS' : 'Tramo grabado';
    badge.className = 'badge ' + (drawn || fromGps ? 'badge-cyan' : 'badge-amber');
  }
  setText('sd-name', stage.name);
  setText(
    'sd-meta',
    `${fmtKm(stage.lengthM)} · ${curves} ${curves === 1 ? 'curva' : 'curvas'} · ${(stage.notes || []).length} notas · ${drawn ? 'dibujada' : fromGps ? 'ruta GPS' : 'grabado'} ${fmtAgo(drawn && stage.editedAt ? stage.editedAt : stage.createdAt)}`
  );
  // Mapa del tramo (solo se ve; para tocar está el editor).
  if (!state.stageMap && $('#sd-canvas')) {
    state.stageMap = new TramoMap($('#sd-canvas'), { fitPad: 22, fitMaxZoom: 16.2 });
  }
  if (state.stageMap) {
    state.stageMap.resize();
    state.stageMap.setRoute(stage.points || [], { fit: true });
  }
  // Mapa sin conexión.
  const editBtn = $('#btn-sd-edit');
  if (editBtn) editBtn.hidden = !drawn;
  const offBtn = $('#btn-sd-offline');
  const pack = packStore.get(stage.id);
  const plan = planPack(stage.points || []);
  if (pack && plan.ok && pack.sig === packSignature(plan.tiles)) {
    setText('sd-offline-info', `Mapa descargado: ocupa ${fmtMB(pack.bytes)}. Se ve también en modo avión.`);
    if (offBtn) offBtn.textContent = 'Ver mapa sin conexión';
  } else if (pack) {
    setText(
      'sd-offline-info',
      plan.ok
        ? 'La ruta cambió. Actualiza el mapa descargado para verlo sin conexión.'
        : 'El mapa descargado ya no sirve para esta ruta. Entra y bórralo para liberar espacio.'
    );
    if (offBtn) offBtn.textContent = 'Mapa sin conexión';
  } else {
    setText('sd-offline-info', 'Aún no has descargado el mapa. Descárgalo para ver el mapa sin señal.');
    if (offBtn) offBtn.textContent = 'Descargar mapa del tramo';
  }
  const lastCard = $('#sd-last');
  const lr = stage.lastRun;
  if (lr) {
    lastCard.hidden = false;
    setText('sd-last-body', `${fmtTimeTenths(lr.durationS)} · ${lr.maxKmh} km/h máx`);
    const parts = [`${fmtDate(lr.date)}`, `promedio ${lr.avgKmh} km/h`];
    if (lr.mode === 'copilot' || lr.curvesPassed != null) parts.push(`${lr.curvesPassed ?? 0} de ${lr.curveCount ?? curves} curvas`);
    if (lr.hardBrakes != null) parts.push(`${lr.hardBrakes} ${lr.hardBrakes === 1 ? 'frenada fuerte' : 'frenadas fuertes'}`);
    const best = stage.bestRun;
    if (best && best.date === lr.date) parts.push('¡Tu mejor tiempo!');
    else if (best) parts.push(`récord ${fmtTime(best.durationS)}`);
    setText('sd-last-hint', parts.join(' · '));
  } else {
    lastCard.hidden = true;
  }
  $('#sd-notes').innerHTML = notesListHtml(stage.notes || [], stage.refs || []);
}

function renameCurrentStage() {
  const stage = getStage(state.stageId);
  if (!stage) return;
  showModal({
    title: 'Cambiar nombre',
    body: `<label class="field-label" for="rename-input">Nombre del tramo</label><input id="rename-input" class="input" type="text" maxlength="40" autocomplete="off" value="${esc(stage.name)}">`,
    actions: [
      {
        label: 'Guardar',
        kind: 'primary',
        onClick() {
          const input = document.getElementById('rename-input');
          const name = (input ? input.value : '').trim().slice(0, 40);
          if (!name) return false;
          persistStageUpdate({ ...stage, name });
          renderStage();
          return true;
        },
      },
      { label: 'Cancelar', kind: 'secondary' },
    ],
  });
  const input = document.getElementById('rename-input');
  if (input) {
    input.focus();
    input.select();
  }
}

function deleteCurrentStage() {
  const stage = getStage(state.stageId);
  if (!stage) return;
  showModal({
    title: 'Borrar tramo',
    body: `<p>¿Seguro que quieres borrar «${esc(stage.name)}»?</p><p>Se pierden las notas y las velocidades guardadas. No se puede deshacer.</p>`,
    actions: [
      {
        label: 'Sí, borrar',
        kind: 'danger',
        onClick() {
          state.stages = state.stages.filter((s) => s.id !== stage.id);
          store.saveStages(state.stages);
          removePackOf(stage.id);
          if (state.draw && state.draw.stageId === stage.id) state.draw = null;
          state.stageId = null;
          goHome();
          return true;
        },
      },
      { label: 'Cancelar', kind: 'secondary' },
    ],
  });
}

// ---------------------------------------------------------------------------
// Grabar: preparación y pantalla en marcha
// ---------------------------------------------------------------------------

function renderRecordPrep() {
  hideBox('rec-prep-error');
  const nameInput = $('#rec-name');
  nameInput.value = state.recName != null ? state.recName : defaultRecName();
  const btn = $('#btn-rec-start');
  btn.disabled = false;
  btn.textContent = 'Empezar a grabar';
}

async function beginRecordFlow(btn) {
  hideBox('rec-prep-error');
  if (state.record) return;
  const support = geoSupportProblem();
  if (support) {
    showBox('rec-prep-error', support);
    return;
  }
  const input = $('#rec-name');
  const name = ((input ? input.value : state.recName) || '').trim().slice(0, 40) || defaultRecName();
  state.recName = name;
  btn.disabled = true;
  btn.textContent = 'Buscando GPS…';
  const res = await getPositionOnce();
  if (!res.ok) {
    btn.disabled = false;
    btn.textContent = 'Empezar a grabar';
    showBox('rec-prep-error', res);
    return;
  }
  btn.disabled = false;
  btn.textContent = 'Empezar a grabar';
  const now = Date.now();
  const c = res.coords;
  const rec = new Recorder();
  rec.addFix({ lat: c.latitude, lon: c.longitude, t: now, acc: c.accuracy });
  const speed = new SpeedEstimator();
  speed.add({ lat: c.latitude, lon: c.longitude, t: now / 1000, speed: Number.isFinite(c.speed) ? c.speed : null });
  const run = {
    recorder: rec,
    speed,
    name,
    watchId: null,
    wake: null,
    startedAt: now,
    lastFixAt: now,
    acc: Number.isFinite(c.accuracy) ? c.accuracy : null,
    error: null,
    stopping: false,
    curveCount: 0,
    lastDetectN: 0,
  };
  state.record = run;
  setText('rec-run-name', name);
  try {
    run.watchId = navigator.geolocation.watchPosition(
      (pos) => onRecordFix(run, pos),
      (err) => onRecordError(run, err),
      GEO_OPTS
    );
  } catch {
    state.record = null;
    showBox('rec-prep-error', geoError('unsupported'));
    return;
  }
  run.wake = await requestWakeLock();
  go('record-run');
  paintRecordHud(true);
}

function onRecordFix(run, pos) {
  if (state.record !== run || run.stopping) return;
  const now = Date.now();
  const c = pos.coords;
  run.lastFixAt = now;
  run.acc = Number.isFinite(c.accuracy) ? c.accuracy : null;
  run.error = null;
  run.speed.add({ lat: c.latitude, lon: c.longitude, t: now / 1000, speed: Number.isFinite(c.speed) ? c.speed : null });
  const accepted = run.recorder.addFix({ lat: c.latitude, lon: c.longitude, t: now, acc: c.accuracy });
  if (accepted) {
    const n = run.recorder.points.length;
    if (n - run.lastDetectN >= 6) {
      run.lastDetectN = n;
      try {
        const det = detectNotes(run.recorder.points);
        if (det) run.curveCount = det.curveCount;
      } catch {
        /* si falla el cálculo parcial, se corrige al guardar */
      }
    }
    paintRecordHud(true);
  } else {
    paintRecordHud(false);
  }
}

function onRecordError(run, err) {
  if (state.record !== run || run.stopping) return;
  if (err && err.code === 1) {
    haltRecordRun(run);
    state.record = null;
    go('record-prep', { replace: true });
    showBox('rec-prep-error', geoError('denied'));
  } else {
    run.error = err && err.code === 2 ? 'unavailable' : 'timeout';
    paintRecordHud(false);
  }
}

function paintRecordHud(redrawTrace) {
  const run = state.record;
  if (!run) return;
  const now = Date.now();
  const st = run.recorder.stats(now);
  setText('rec-dist', fmtKm(st.distanceM));
  setText('rec-time', fmtTime(st.elapsedS));
  setText('rec-speed', String(Math.round(run.speed.kmh || 0)));
  setText('rec-curves', String(run.curveCount));
  updateGpsPill($('#rec-gps'), { lastFixAt: run.lastFixAt, acc: run.acc, denied: false });
  const alertEl = $('#rec-alert');
  if (now - run.lastFixAt > 8000) {
    alertEl.hidden = false;
    alertEl.className = 'run-alert warn';
    setText('rec-alert-text', 'Sin señal de GPS. Busca cielo abierto.');
  } else {
    alertEl.hidden = true;
  }
  if (redrawTrace) drawTrace(run);
}

function haltRecordRun(run) {
  run.stopping = true;
  if (run.watchId != null) {
    try {
      navigator.geolocation.clearWatch(run.watchId);
    } catch {
      /* nada */
    }
    run.watchId = null;
  }
  releaseWakeLock(run.wake);
  run.wake = null;
}

function drawTrace(run) {
  if (!state.recMap) return;
  state.recMap.setTrack(run.recorder.points);
}

/** Pantalla de grabar en marcha: el mapa se crea una vez y muestra el trazo. */
function renderRecordRun() {
  if (!state.recMap && $('#rec-canvas')) {
    state.recMap = new TramoMap($('#rec-canvas'), { fitPad: 26, fitMaxZoom: 16.2 });
  }
  if (state.recMap) {
    state.recMap.resize();
    state.recMap.setTrack(state.record ? state.record.recorder.points : []);
  }
}

function stopRecordingAndSave() {
  const run = state.record;
  if (!run) return;
  haltRecordRun(run);
  state.record = null;
  const pts = run.recorder.points.slice();
  const dist = run.recorder.distanceM;
  const elapsed = (Date.now() - run.startedAt) / 1000;
  if (pts.length < 10 || dist < 80) {
    showModal({
      title: 'El tramo quedó muy corto',
      body: `<p>Se grabaron ${fmtMeters(dist)} en ${fmtTime(elapsed)}. Para que sirva, graba al menos 100 metros.</p><p>Revisa que la ubicación esté encendida y que el GPS tenga buena señal (arriba debe decir «GPS ±15 m» o menos).</p>`,
      actions: [
        { label: 'Volver a grabar', kind: 'primary', onClick: () => go('record-prep', { replace: true }) },
        { label: 'Volver al inicio', kind: 'secondary', onClick: () => goHome() },
      ],
    });
    return;
  }
  const det = detectNotes(pts);
  if (!det) {
    showModal({
      title: 'No se pudo leer el recorrido',
      body: '<p>Los puntos del GPS no alcanzan para armar el tramo. Intenta otra vez, con buena señal.</p>',
      actions: [{ label: 'Entendido', kind: 'primary', onClick: () => goHome() }],
    });
    return;
  }
  const stage = {
    id: newId(),
    name: run.name,
    createdAt: run.startedAt,
    points: pts.map((p) => ({ lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), t: Math.round(p.t) })),
    lengthM: Math.round(det.lengthM * 10) / 10,
    notes: det.notes,
    refs: det.notes.map(() => null),
    lastRun: null,
    bestRun: null,
  };
  let saved = store.available();
  if (saved) {
    state.stages = [stage, ...state.stages];
    saved = store.saveStages(state.stages);
    if (!saved) state.stages = state.stages.filter((s) => s.id !== stage.id);
  }
  state.recName = null;
  state.recordResult = { stage, saved };
  go('record-done', { replace: true });
}

function renderRecordDone() {
  const R = state.recordResult;
  if (!R) {
    goHome();
    return;
  }
  const { stage, saved } = R;
  const curves = curveCountOf(stage);
  const badge = $('#rd-badge');
  badge.textContent = saved ? (stage.source === 'drawn' ? 'Ruta dibujada' : 'Listo') : 'Sin guardar';
  badge.className = 'badge ' + (saved ? 'badge-green' : 'badge-amber');
  setText('rd-name', stage.name);
  setText('rd-meta', `${fmtKm(stage.lengthM)} · ${curves} ${curves === 1 ? 'curva' : 'curvas'} · ${fmtDate(stage.createdAt)}`);
  setText('rd-dist', fmtKm(stage.lengthM));
  setText('rd-curves', String(curves));
  setText('rd-notes', String(stage.notes.length));
  $('#rd-notes-list').innerHTML = notesListHtml(stage.notes, null);
  const warn = $('#rd-warning');
  if (!saved) {
    warn.hidden = false;
    warn.className = 'alert-box warn';
    warn.innerHTML = '<h3>No se pudo guardar en este celular</h3><p>Puede que no haya espacio o que el navegador esté en modo privado. Puedes correrlo ahora, pero si cierras la app se pierde. Libera espacio y vuelve a grabar.</p>';
  } else {
    warn.hidden = true;
    warn.innerHTML = '';
  }
  $('#btn-rd-run').disabled = !saved;
}

// ---------------------------------------------------------------------------
// Copiloto
// ---------------------------------------------------------------------------

function openCopilotPrep(stageId) {
  state.stageId = stageId;
  go('copilot-prep');
}

function renderCopilotPrep() {
  const stage = getStage(state.stageId);
  if (!stage) {
    goHome();
    return;
  }
  hideBox('cp-prep-error');
  const btn = $('#btn-cp-start');
  btn.disabled = false;
  btn.textContent = 'Empezar a correr';
  const curves = curveCountOf(stage);
  setText('cp-prep-name', stage.name);
  setText('cp-prep-meta', `${fmtKm(stage.lengthM)} · ${curves} ${curves === 1 ? 'curva' : 'curvas'} · ${(stage.notes || []).length} notas`);
  const lr = stage.lastRun;
  setText(
    'cp-prep-last',
    lr
      ? `Tu última vez: ${fmtTime(lr.durationS)} · máx ${lr.maxKmh} km/h. La app ya tiene tu velocidad en cada curva para avisarte si llegas muy rápido.`
      : 'Primera vez con copiloto: la app guardará tu velocidad en cada curva para avisarte en la próxima pasada.'
  );
}

async function beginCopilotFlow(btn) {
  hideBox('cp-prep-error');
  if (state.copilot) return;
  const stage = getStage(state.stageId);
  if (!stage) {
    goHome();
    return;
  }
  const support = geoSupportProblem();
  if (support) {
    showBox('cp-prep-error', support);
    return;
  }
  // Desbloquear la voz dentro del toque (iPhone lo exige).
  voice.speak('Copiloto listo', 2, 3000);
  btn.disabled = true;
  btn.textContent = 'Buscando GPS…';
  const res = await getPositionOnce();
  if (!res.ok) {
    btn.disabled = false;
    btn.textContent = 'Empezar a correr';
    voice.stop();
    showBox('cp-prep-error', res);
    return;
  }
  btn.disabled = false;
  btn.textContent = 'Empezar a correr';
  const now = Date.now();
  let engine;
  try {
    engine = new CopilotEngine({ stage, voice });
  } catch {
    showBox('cp-prep-error', { title: 'No se pudo preparar el copiloto', html: '<p>Vuelve a grabar este tramo.</p>' });
    return;
  }
  const run = {
    engine,
    stage,
    watchId: null,
    wake: null,
    ended: false,
    startedAt: now,
    pos: { lat: res.coords.latitude, lon: res.coords.longitude },
    gps: { lastFixAt: now, acc: Number.isFinite(res.coords.accuracy) ? res.coords.accuracy : null, denied: false },
  };
  state.copilot = run;
  engine.onUpdate = (st) => {
    if (state.copilot === run) renderCopilotHud(st, run);
  };
  setText('cp-run-name', stage.name);
  try {
    run.watchId = navigator.geolocation.watchPosition(
      (pos) => onCopilotFix(run, pos),
      (err) => onCopilotError(run, err),
      GEO_OPTS
    );
  } catch {
    state.copilot = null;
    voice.stop();
    showBox('cp-prep-error', geoError('unsupported'));
    return;
  }
  run.wake = await requestWakeLock();
  go('copilot-run');
  renderCopilotHud(engine.getState(Date.now()), run);
}

function onCopilotFix(run, pos) {
  if (state.copilot !== run || run.ended) return;
  const c = pos.coords;
  const now = Date.now();
  run.gps.lastFixAt = now;
  run.gps.acc = Number.isFinite(c.accuracy) ? c.accuracy : null;
  run.pos = { lat: c.latitude, lon: c.longitude };
  if (state.copilotMap && state.copilotMapRun === run) state.copilotMap.setCar(c.latitude, c.longitude);
  const st = run.engine.handleFix({
    lat: c.latitude,
    lon: c.longitude,
    t: now,
    speed: Number.isFinite(c.speed) ? c.speed : null,
    acc: c.accuracy,
  });
  updateGpsPill($('#cp-gps'), run.gps);
  if (st && st.finished) finishCopilot(true);
}

function onCopilotError(run, err) {
  if (state.copilot !== run || run.ended) return;
  if (err && err.code === 1) {
    run.ended = true;
    if (run.watchId != null) navigator.geolocation.clearWatch(run.watchId);
    releaseWakeLock(run.wake);
    state.copilot = null;
    voice.stop();
    go('copilot-prep', { replace: true });
    showBox('cp-prep-error', geoError('denied'));
    return;
  }
  updateGpsPill($('#cp-gps'), { lastFixAt: 0, acc: null, denied: false });
}

function renderCopilotHud(st, run) {
  if (!st) return;
  const card = $('#cp-next-card');
  const distEl = $('#cp-dist');
  const nowNote = st.nowNote && st.nowNote.note;
  if (nowNote) {
    card.className = 'next-card is-now';
    setText('cp-state', '¡AHORA!');
    setArrow($('#cp-arrow'), nowNote);
    setText('cp-note', noteLabel(nowNote));
    distEl.classList.add('secondary');
    if (st.nextNote) setText('cp-dist', `Luego: ${noteLabel(st.nextNote).toLowerCase()} ${enDist(Math.max(st.nextDist, 1))}`);
    else setText('cp-dist', st.remainingM > 15 ? `Meta ${enDist(st.remainingM)}` : '¡Meta!');
  } else if (st.nextNote) {
    card.className = 'next-card';
    setText('cp-state', 'SIGUIENTE');
    setArrow($('#cp-arrow'), st.nextNote);
    setText('cp-note', noteLabel(st.nextNote));
    distEl.classList.remove('secondary');
    setText('cp-dist', enDist(Math.max(st.nextDist, 1)));
  } else {
    card.className = 'next-card is-meta';
    setText('cp-state', 'META');
    setArrow($('#cp-arrow'), { type: 'straight' });
    setText('cp-note', 'Meta');
    distEl.classList.remove('secondary');
    setText('cp-dist', enDist(Math.max(st.remainingM, 1)));
  }
  setText('cp-speed', String(Math.round(st.kmh || 0)));
  setText('cp-elapsed', fmtTime(st.elapsedS));
  setText('cp-remain', st.remainingM > 3 ? `Meta ${enDist(st.remainingM)}` : '¡Meta!');
  setProgress($('#cp-progress'), st.progress);
  updateGpsPill($('#cp-gps'), run ? run.gps : { lastFixAt: 0, acc: null });

  const alertEl = $('#cp-alert');
  let alert = st.alert;
  if (run && Date.now() - run.gps.lastFixAt > 8000) alert = { type: 'gps', text: 'Sin señal de GPS. Busca cielo abierto.' };
  if (alert) {
    alertEl.hidden = false;
    alertEl.className = 'run-alert' + (alert.type === 'toofast' ? '' : ' warn');
    setText('cp-alert-text', alert.type === 'toofast' ? '¡Muy rápido! Frena' : alert.text);
  } else {
    alertEl.hidden = true;
  }
  // Mapa pequeño: el carro avanza sobre la ruta.
  if (state.copilotMap && run && run.pos) state.copilotMap.setCar(run.pos.lat, run.pos.lon);
}

function bestOf(prevBest, run) {
  if (!run.finishedAtMeta) return prevBest || null;
  const cur = { date: run.date, durationS: run.durationS, maxKmh: run.maxKmh, avgKmh: run.avgKmh };
  if (!prevBest || durationS(cur) < durationS(prevBest)) return cur;
  return prevBest;
}

function durationS(r) {
  return Number(r && r.durationS) || 0;
}

function finishCopilot(atMeta) {
  const run = state.copilot;
  if (!run || run.ended) return;
  run.ended = true;
  if (run.watchId != null) {
    try {
      navigator.geolocation.clearWatch(run.watchId);
    } catch {
      /* nada */
    }
  }
  releaseWakeLock(run.wake);
  stopTicker();
  const summary = run.engine.summary();
  const stage = getStage(run.stage.id) || run.stage;
  const refs = run.engine.mergedRefs();
  const runRecord = {
    mode: 'copilot',
    date: summary.date,
    durationS: summary.durationS,
    distanceM: Math.round(summary.distanceM),
    maxKmh: summary.maxKmh,
    avgKmh: summary.avgKmh,
    curvesPassed: summary.curvesPassed,
    curveCount: summary.curveCount,
    finishedAtMeta: summary.finishedAtMeta,
  };
  const updated = { ...stage, refs, lastRun: runRecord, bestRun: bestOf(stage.bestRun, runRecord) };
  const saved = persistStageUpdate(updated);
  store.addRun({ ...summary, mode: 'copilot', stageName: stage.name });
  state.copilot = null;
  state.copilotResult = { summary, stage: updated, saved };
  go('copilot-done', { replace: true });
}

function renderCopilotDone() {
  const R = state.copilotResult;
  if (!R) {
    goHome();
    return;
  }
  const { summary: s, stage, saved } = R;
  const full = s.finishedAtMeta;
  setText('cd-heading', full ? 'Meta' : 'Pasada terminada');
  const badge = $('#cd-badge');
  badge.textContent = full ? 'Meta' : 'Terminaste antes';
  badge.className = 'badge ' + (full ? 'badge-green' : 'badge-amber');
  setText('cd-title', stage.name);
  setText('cd-sub', `${fmtDate(s.date)} · ${fmtKm(s.distanceM)} recorridos`);
  setText('cd-time', fmtTimeTenths(s.durationS));
  setText('cd-max', `${s.maxKmh} km/h`);
  setText('cd-avg', `${s.avgKmh} km/h`);
  setText('cd-curves', `${s.curvesPassed} de ${s.curveCount}`);
  let note;
  if (full && s.curvesPassed >= s.curveCount) {
    note = '¡Tramo completo! Guardamos tu velocidad en cada curva. La próxima vez el copiloto te avisa si llegas muy rápido.';
  } else if (s.curvesPassed > 0) {
    note = 'Guardamos tu velocidad en las curvas que pasaste. La próxima vez el copiloto te avisa si llegas muy rápido.';
  } else {
    note = 'No pasaste ninguna curva de este tramo. Revisa que hayas arrancado desde el mismo punto de la grabación.';
  }
  if (!saved) note += ' Ojo: no se pudo guardar en el celular (revisa el espacio libre).';
  setText('cd-note', note);
}

// ---------------------------------------------------------------------------
// Telemetría
// ---------------------------------------------------------------------------

function openTelePrep(sel) {
  state.teleSelection = sel || state.teleSelection || 'free';
  go('tele-prep');
}

function renderTelePrep() {
  hideBox('tele-prep-error');
  const btn = $('#btn-tele-start');
  btn.disabled = false;
  btn.textContent = 'Empezar telemetría';
  if (state.teleSelection !== 'free' && !getStage(state.teleSelection)) state.teleSelection = 'free';
  const chips = ['<button class="chip" type="button" data-tele="free" aria-pressed="' + (state.teleSelection === 'free') + '">Sin tramo</button>'];
  for (const s of state.stages.slice().sort((a, b) => b.createdAt - a.createdAt)) {
    chips.push(`<button class="chip" type="button" data-tele="${esc(s.id)}" aria-pressed="${state.teleSelection === s.id}" title="${esc(s.name)}">${esc(s.name)}</button>`);
  }
  $('#tele-chips').innerHTML = chips.join('');
  const stage = state.teleSelection !== 'free' ? getStage(state.teleSelection) : null;
  setText(
    'tele-expl',
    stage
      ? `Vas a medir «${stage.name}». Te avisa si llegas muy rápido a una curva, guarda tu velocidad en cada curva y la compara con la pasada anterior.`
      : 'Sin tramo: mide velocidad, fuerzas G, aceleraciones y frenadas, y cuenta las curvas al final. Si eliges un tramo, además te avisa si llegas muy rápido a una curva y compara tu velocidad con la pasada anterior.'
  );
}

function beginTelemetryFlow(btn, opts = {}) {
  hideBox('tele-prep-error');
  if (state.telemetry) return;
  const support = geoSupportProblem();
  if (support) {
    showBox('tele-prep-error', support);
    return;
  }
  const sel = state.teleSelection;
  const stage = sel && sel !== 'free' ? getStage(sel) : null;

  // Dentro del toque: desbloquear la voz y pedir permiso de movimiento (iPhone).
  voice.speak('Telemetría lista', 2, 3000);
  const motionSupported = Motion.supported();
  let permPromise;
  if (opts.skipMotion) permPromise = Promise.resolve('skipped');
  else if (Motion.needsPermission()) permPromise = motion.requestPermission();
  else permPromise = Promise.resolve(motionSupported ? 'granted' : 'unsupported');

  btn.disabled = true;
  btn.textContent = 'Preparando…';
  (async () => {
    const resetBtn = () => {
      btn.disabled = false;
      btn.textContent = 'Empezar telemetría';
    };
    let perm = 'unsupported';
    try {
      perm = await permPromise;
    } catch {
      perm = 'denied';
    }
    if (perm === 'denied') {
      resetBtn();
      voice.stop();
      showModal({
        title: 'El navegador no dejó usar el movimiento',
        body: motionHelpHtml(),
        actions: [
          { label: 'Empezar sin acelerómetro', kind: 'primary', onClick: () => beginTelemetryFlow(btn, { skipMotion: true }) },
          { label: 'Cancelar', kind: 'secondary' },
        ],
      });
      return;
    }
    btn.textContent = 'Buscando GPS…';
    const res = await getPositionOnce();
    if (!res.ok) {
      resetBtn();
      motion.stop();
      voice.stop();
      showBox('tele-prep-error', res);
      return;
    }
    resetBtn();
    const now = Date.now();
    const engine = new TelemetryEngine({ stage, voice });
    const run = {
      engine,
      stage,
      watchId: null,
      wake: null,
      motion: null,
      motionPerm: perm,
      ended: false,
      startedAt: now,
      raf: 0,
      gps: { lastFixAt: now, acc: Number.isFinite(res.coords.accuracy) ? res.coords.accuracy : null, denied: false },
    };
    state.telemetry = run;
    engine.onUpdate = () => scheduleTeleRender(run);
    setText('tl-run-name', stage ? stage.name : 'Salida libre');
    // Acelerómetro.
    if (motionSupported && perm === 'granted') {
      run.motion = motion;
      try {
        motion.start((g) => {
          if (state.telemetry === run && !run.ended) engine.handleG(g);
        });
      } catch {
        run.motion = null;
      }
    }
    try {
      run.watchId = navigator.geolocation.watchPosition(
        (pos) => onTeleFix(run, pos),
        (err) => onTeleError(run, err),
        GEO_OPTS
      );
    } catch {
      motion.stop();
      state.telemetry = null;
      voice.stop();
      showBox('tele-prep-error', geoError('unsupported'));
      return;
    }
    run.wake = await requestWakeLock();
    go('tele-run');
    renderTeleHud(engine.getState(Date.now()));
  })();
}

function onTeleFix(run, pos) {
  if (state.telemetry !== run || run.ended) return;
  const c = pos.coords;
  const now = Date.now();
  run.gps.lastFixAt = now;
  run.gps.acc = Number.isFinite(c.accuracy) ? c.accuracy : null;
  run.engine.handleFix({
    lat: c.latitude,
    lon: c.longitude,
    t: now,
    speed: Number.isFinite(c.speed) ? c.speed : null,
    acc: c.accuracy,
  });
}

function onTeleError(run, err) {
  if (state.telemetry !== run || run.ended) return;
  if (err && err.code === 1) {
    cleanupTeleRun(run);
    state.telemetry = null;
    voice.stop();
    go('tele-prep', { replace: true });
    showBox('tele-prep-error', geoError('denied'));
    return;
  }
  run.gps.lastFixAt = 0;
}

function cleanupTeleRun(run) {
  run.ended = true;
  if (run.watchId != null) {
    try {
      navigator.geolocation.clearWatch(run.watchId);
    } catch {
      /* nada */
    }
    run.watchId = null;
  }
  if (run.motion) motion.stop();
  if (run.raf) {
    cancelAnimationFrame(run.raf);
    run.raf = 0;
  }
  releaseWakeLock(run.wake);
  run.wake = null;
}

function scheduleTeleRender(run) {
  if (run.raf || state.telemetry !== run || run.ended) return;
  run.raf = requestAnimationFrame(() => {
    run.raf = 0;
    if (state.telemetry !== run || run.ended) return;
    renderTeleHud(run.engine.getState(Date.now()));
  });
}

function renderTeleHud(st) {
  const run = state.telemetry;
  if (!st || !run) return;
  setText('tl-speed', String(Math.round(st.kmh || 0)));
  setText('tl-g', dec1(st.g));
  const bar = $('#tl-g-bar');
  const w = `${Math.min(100, Math.round(((st.g || 0) / 1.6) * 100))}%`;
  if (bar.style.width !== w) bar.style.width = w;
  setText('tl-time', fmtTime(st.elapsedS));
  setText('tl-brakes', String(st.hardBrakes));

  // Acelerómetro: etiqueta y aviso si no llegan datos.
  const age = Date.now() - run.startedAt;
  const chip = $('#tl-motion-help');
  const active = run.motion && run.motion.active;
  if (active) {
    setText('tl-g-tag', 'acelerómetro');
    chip.hidden = true;
  } else if (run.motion && age < 5000) {
    setText('tl-g-tag', 'acelerómetro');
    chip.hidden = true;
  } else {
    setText('tl-g-tag', 'estimada con GPS');
    chip.hidden = false;
    chip.textContent = Motion.supported() ? 'Sin acelerómetro · ver cómo activarlo' : 'Sin acelerómetro en este equipo';
  }

  const wrap = $('#tl-next-wrap');
  if (st.hasStage) {
    wrap.hidden = false;
    if (st.nextNote) {
      setText('tl-next', shortLabel(st.nextNote));
      setText('tl-next-lab', enDist(Math.max(st.nextDist, 1)));
    } else {
      setText('tl-next', 'Meta');
      setText('tl-next-lab', enDist(Math.max(st.remainingM, 1)));
    }
  } else {
    wrap.hidden = true;
  }
  setProgress($('#tl-progress'), st.progress);
  updateGpsPill($('#tl-gps'), run.gps);

  const alertEl = $('#tl-alert');
  let banner = st.banner;
  if (Date.now() - run.gps.lastFixAt > 8000) banner = { type: 'gps', text: 'Sin señal de GPS. Busca cielo abierto.' };
  if (banner) {
    alertEl.hidden = false;
    alertEl.className = 'run-alert' + (banner.type === 'brake' || banner.type === 'toofast' ? '' : ' warn');
    setText('tl-alert-text', banner.text);
  } else {
    alertEl.hidden = true;
  }
}

function finishTelemetry() {
  const run = state.telemetry;
  if (!run || run.ended) return;
  if (run.engine.lastFixAt == null) {
    cleanupTeleRun(run);
    state.telemetry = null;
    go('tele-prep', { replace: true });
    showBox('tele-prep-error', geoError('unavailable'));
    return;
  }
  cleanupTeleRun(run);
  stopTicker();
  const summary = run.engine.finish();
  let stage = run.stage ? getStage(run.stage.id) || run.stage : null;
  let prevRefs = null;
  let saved = true;
  if (stage) {
    prevRefs = Array.isArray(stage.refs) ? stage.refs.slice() : [];
    const refs = run.engine.mergedRefs();
    const runRecord = {
      mode: 'telemetry',
      date: summary.date,
      durationS: summary.durationS,
      distanceM: Math.round(summary.distanceM),
      maxKmh: summary.maxKmh,
      avgKmh: summary.avgKmh,
      hardBrakes: summary.hardBrakes,
      curveCount: summary.curveCount,
    };
    const updated = { ...stage, refs, lastRun: runRecord };
    saved = persistStageUpdate(updated);
    stage = updated;
  }
  store.addRun({ ...summary, mode: stage ? 'telemetry' : 'libre', stageName: stage ? stage.name : 'Libre' });
  state.telemetry = null;
  state.teleResult = { summary, stage, prevRefs, saved };
  go('tele-done', { replace: true });
}

function renderTeleDone() {
  const R = state.teleResult;
  if (!R) {
    goHome();
    return;
  }
  const { summary: s, stage, prevRefs, saved } = R;
  setText('td-title', stage ? stage.name : 'Salida libre');
  setText('td-sub', `${fmtDate(s.date)} · ${fmtKm(s.distanceM)} recorridos`);
  setText('td-time', fmtTimeTenths(s.durationS));
  setText('td-max', `${s.maxKmh} km/h`);
  setText('td-avg', `${s.avgKmh} km/h`);
  setText('td-brakes', String(s.hardBrakes));
  setText('td-curves', String(s.curveCount));
  setText('td-dist', fmtKm(s.distanceM));
  const gTxt = s.gPeak > 0.05 ? `${dec1(s.gPeak)} G` : 'sin dato';
  let extra = `Aceleradas fuertes: ${s.hardAccels} · Fuerza G máxima: ${gTxt}`;
  if (!saved) extra += ' · Ojo: no se pudo guardar en el celular (revisa el espacio libre).';
  setText('td-extra', extra);
  const card = $('#td-curves-card');
  if (stage) {
    card.hidden = false;
    const hasPrev = Array.isArray(prevRefs) && prevRefs.some((r) => r != null);
    setText(
      'td-curves-note',
      hasPrev
        ? 'Comparado con tu pasada anterior. A la derecha ves la velocidad de esta pasada y la de antes.'
        : 'Esta es tu primera pasada con telemetría en este tramo. Desde la próxima comparamos tu velocidad en cada curva.'
    );
    $('#td-curves-list').innerHTML = notesListHtml(stage.notes || [], s.curveSpeeds || [], { onlyCurves: true, prevRefs });
  } else {
    card.hidden = true;
  }
  $('#btn-td-again').textContent = stage ? 'Repetir este tramo' : 'Repetir';
}

// ---------------------------------------------------------------------------
// Copiloto: mapa pequeño en marcha
// ---------------------------------------------------------------------------

function renderCopilotRun() {
  if (!state.copilotMap && $('#cp-canvas')) {
    state.copilotMap = new TramoMap($('#cp-canvas'), { fitPad: 12, fitMaxZoom: 16.2, thin: true });
  }
  const map = state.copilotMap;
  const run = state.copilot;
  if (!map) return;
  map.resize();
  if (!run) return;
  if (state.copilotMapRun !== run) {
    state.copilotMapRun = run;
    map.setRoute(run.stage.points, { fit: true });
  }
  if (run.pos) map.setCar(run.pos.lat, run.pos.lon);
}

// ---------------------------------------------------------------------------
// Dibujar ruta
// ---------------------------------------------------------------------------

function openDrawEditor(stageId = null) {
  const stage = stageId ? getStage(stageId) : null;
  state.draw = {
    stageId: stage ? stage.id : null,
    name: stage ? stage.name : '',
    points: stage ? stage.points.map((p) => ({ lat: p.lat, lon: p.lon })) : [],
    mode: 'points',
    selected: -1,
    insertAfter: null,
    undo: [],
    fitted: false,
    located: !!stage,
  };
  state.recordResult = null;
  hideBox('draw-error');
  go('draw');
}

function renderDraw() {
  const D = state.draw;
  if (!D) {
    goHome();
    return;
  }
  hideBox('draw-error');
  if (!state.drawMap && $('#draw-canvas')) {
    state.drawMap = new TramoMap($('#draw-canvas'), {
      interactive: true,
      vertices: true,
      fitPad: 36,
      fitMaxZoom: 16.4,
      onTap: onDrawTap,
      onMarkerGrab: onDrawMarkerGrab,
      onMarkerDrag: onDrawMarkerDrag,
      onMarkerDrop: onDrawMarkerDrop,
      onDraw: onDrawStroke,
    });
  }
  const map = state.drawMap;
  if (map) {
    map.resize();
    map.setMode(D.mode);
    map.setSelected(D.selected);
    map.setRoute(D.points);
    if (!D.fitted) {
      D.fitted = true;
      if (D.points.length) map.fit(D.points);
      else locateDrawMap();
    }
  }
  $('#draw-name').value = D.name || '';
  setText('draw-title', D.stageId ? 'Editar ruta' : 'Dibujar ruta');
  refreshDraw();
}

/** Si la ruta es nueva, centra el mapa donde está Gabriel (si da permiso). */
function locateDrawMap() {
  if (!state.draw || state.draw.located) return;
  state.draw.located = true;
  if (geoSupportProblem()) return;
  getPositionOnce().then((res) => {
    if (!res.ok) return;
    const D = state.draw;
    if (!D || D.points.length || !state.drawMap) return;
    state.drawMap.fit([{ lat: res.coords.latitude, lon: res.coords.longitude }], { maxZoom: 16.2 });
  });
}

function refreshDraw() {
  const D = state.draw;
  if (!D) return;
  const map = state.drawMap;
  if (map) {
    map.setMode(D.mode);
    map.setSelected(D.selected);
    map.setRoute(D.points);
  }
  const pointsMode = D.mode !== 'finger';
  const mp = $('#draw-mode-points');
  const mf = $('#draw-mode-finger');
  if (mp) mp.setAttribute('aria-pressed', String(pointsMode));
  if (mf) mf.setAttribute('aria-pressed', String(!pointsMode));
  const sel = pointsMode && D.selected >= 0 && D.selected < D.points.length;
  const insertBtn = $('#draw-insert');
  if (insertBtn) {
    insertBtn.disabled = !sel || D.insertAfter != null;
    insertBtn.setAttribute('aria-pressed', String(D.insertAfter != null));
    insertBtn.textContent = D.insertAfter != null ? 'Cancelar meter punto' : 'Meter punto al lado';
  }
  const delBtn = $('#draw-delete');
  if (delBtn) {
    delBtn.disabled = !sel;
    delBtn.textContent = sel ? `Borrar punto ${D.selected + 1}` : 'Borrar punto';
  }
  const undoBtn = $('#draw-undo');
  if (undoBtn) undoBtn.disabled = D.undo.length === 0;
  const clearBtn = $('#draw-clear');
  if (clearBtn) clearBtn.disabled = D.points.length === 0;

  let hint;
  if (!pointsMode) {
    hint = D.points.length
      ? 'Dibuja otra vez para reemplazar la ruta. Con dos dedos mueves y acercas el mapa.'
      : 'Dibuja la ruta con un dedo, de un solo trazo.';
  } else if (D.insertAfter != null) {
    hint = 'Toca el mapa donde quieres meter el punto.';
  } else if (!D.points.length) {
    hint = 'Toca el mapa para marcar el inicio.';
  } else if (sel) {
    hint = 'Arrastra el punto para moverlo, o toca otro punto para elegirlo.';
  } else {
    hint = 'Toca el mapa para agregar el siguiente punto. Arrastra el mapa para moverte.';
  }
  setText('draw-hint', hint);

  const stats = $('#draw-stats');
  if (stats) {
    if (D.points.length < 2) {
      stats.textContent =
        D.points.length === 1
          ? 'Marca al menos un punto más para unir la ruta.'
          : 'Marca al menos 2 puntos (o dibuja con el dedo) para armar la ruta.';
    } else {
      const len = pathLengthM(D.points);
      let curves = null;
      try {
        const det = len >= 30 ? detectNotes(D.points) : null;
        if (det) curves = det.notes.filter((n) => n.type === 'curve').length;
      } catch {
        curves = null;
      }
      stats.textContent = `Ruta: ${fmtKm(len)} · ${D.points.length} puntos${curves != null ? ` · ${curves} ${curves === 1 ? 'curva' : 'curvas'}` : ''}`;
    }
  }
}

function drawSnapshot() {
  const D = state.draw;
  if (!D) return;
  D.undo.push({ points: D.points.map((p) => ({ ...p })), selected: D.selected, insertAfter: D.insertAfter });
  if (D.undo.length > 40) D.undo.shift();
}

function onDrawTap(ll, hit) {
  const D = state.draw;
  if (!D) return;
  hideBox('draw-error');
  if (D.mode !== 'points') return;
  if (hit >= 0 && hit < D.points.length) {
    D.selected = D.selected === hit ? -1 : hit;
    D.insertAfter = null;
    refreshDraw();
    return;
  }
  drawSnapshot();
  const p = { lat: +ll.lat.toFixed(6), lon: +ll.lon.toFixed(6) };
  if (D.insertAfter != null && D.insertAfter >= 0 && D.insertAfter < D.points.length) {
    D.points.splice(D.insertAfter + 1, 0, p);
    D.selected = D.insertAfter + 1;
    D.insertAfter = null;
  } else {
    D.points.push(p);
    D.selected = D.points.length - 1;
  }
  refreshDraw();
}

function onDrawMarkerGrab(i) {
  const D = state.draw;
  if (!D || !D.points[i]) return;
  D.insertAfter = null;
  D.selected = i;
  drawSnapshot();
  if (state.drawMap) state.drawMap.setSelected(i);
}

function onDrawMarkerDrag(i, ll) {
  const D = state.draw;
  if (!D || !D.points[i]) return;
  D.points[i] = { lat: +ll.lat.toFixed(6), lon: +ll.lon.toFixed(6) };
  refreshDraw();
}

function onDrawMarkerDrop() {
  refreshDraw();
}

function onDrawStroke(pts) {
  const D = state.draw;
  if (!D) return;
  if (!pts || pts.length < 2) return;
  drawSnapshot();
  D.points = pts.map((p) => ({ lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6) }));
  D.selected = -1;
  D.insertAfter = null;
  hideBox('draw-error');
  refreshDraw();
}

function setDrawMode(mode) {
  const D = state.draw;
  if (!D) return;
  D.mode = mode === 'finger' ? 'finger' : 'points';
  D.insertAfter = null;
  D.selected = -1;
  hideBox('draw-error');
  refreshDraw();
}

function toggleDrawInsert() {
  const D = state.draw;
  if (!D) return;
  if (D.insertAfter != null) {
    D.insertAfter = null;
  } else if (D.selected >= 0 && D.selected < D.points.length) {
    D.insertAfter = D.selected;
    D.selected = -1;
  }
  refreshDraw();
}

function deleteDrawPoint() {
  const D = state.draw;
  if (!D || D.selected < 0 || D.selected >= D.points.length) return;
  drawSnapshot();
  D.points.splice(D.selected, 1);
  D.selected = -1;
  D.insertAfter = null;
  refreshDraw();
}

function drawUndo() {
  const D = state.draw;
  if (!D || !D.undo.length) return;
  const s = D.undo.pop();
  D.points = s.points;
  D.selected = s.selected;
  D.insertAfter = s.insertAfter;
  hideBox('draw-error');
  refreshDraw();
}

function clearDraw() {
  const D = state.draw;
  if (!D || !D.points.length) return;
  drawSnapshot();
  D.points = [];
  D.selected = -1;
  D.insertAfter = null;
  refreshDraw();
}

function sameNotes(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (!x || !y || x.type !== y.type) return false;
    if (x.type === 'curve' && (x.dir !== y.dir || x.grade !== y.grade)) return false;
    if (Math.abs((x.startS || 0) - (y.startS || 0)) > 60) return false;
  }
  return true;
}

function saveDrawnRoute() {
  const D = state.draw;
  if (!D) return;
  hideBox('draw-error');
  const input = $('#draw-name');
  const name = ((input ? input.value : D.name) || '').trim().slice(0, 40) || `Ruta dibujada ${state.stages.length + 1}`;
  if (D.points.length < 2) {
    showBox('draw-error', {
      title: 'Falta la ruta',
      html: '<p>Marca al menos 2 puntos en el mapa (o dibuja con el dedo) para poder guardar.</p>',
    });
    return;
  }
  const len = pathLengthM(D.points);
  if (len < 60) {
    showBox('draw-error', {
      title: 'La ruta quedó muy corta',
      html: `<p>Mide ${fmtMeters(len)}. Para que sirva, que tenga al menos 100 metros.</p>`,
    });
    return;
  }
  let det = null;
  try {
    det = detectNotes(D.points);
  } catch {
    det = null;
  }
  if (!det) {
    showBox('draw-error', {
      title: 'No se pudo leer la ruta',
      html: '<p>Los puntos están muy juntos o repetidos. Borra algunos y vuelve a intentar.</p>',
    });
    return;
  }
  const existing = D.stageId ? getStage(D.stageId) : null;
  const keepRefs = existing && sameNotes(existing.notes, det.notes);
  const now = Date.now();
  const stage = {
    id: existing ? existing.id : newId(),
    name,
    createdAt: existing ? existing.createdAt : now,
    source: 'drawn',
    editedAt: now,
    points: D.points.map((p) => ({ lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6) })),
    lengthM: Math.round(det.lengthM * 10) / 10,
    notes: det.notes,
    refs: keepRefs ? existing.refs || det.notes.map(() => null) : det.notes.map(() => null),
    lastRun: existing ? existing.lastRun || null : null,
    bestRun: existing ? existing.bestRun || null : null,
  };
  let saved = store.available();
  if (saved) {
    if (existing) {
      saved = persistStageUpdate(stage);
    } else {
      state.stages = [stage, ...state.stages];
      saved = store.saveStages(state.stages);
      if (!saved) state.stages = state.stages.filter((s) => s.id !== stage.id);
    }
  }
  state.draw = null;
  if (state.drawMap) state.drawMap.setRoute([]);
  state.recordResult = { stage, saved };
  go('record-done', { replace: true });
}

// ---------------------------------------------------------------------------
// Mapa sin conexión (descargar y borrar)
// ---------------------------------------------------------------------------

function openOffline(stageId) {
  state.offlineStageId = stageId;
  state.offlineFlash = null;
  go('offline');
}

/** Quita el mapa descargado de un tramo (sin tocar las piezas de otros tramos). */
function removePackOf(stageId) {
  const meta = packStore.get(stageId);
  if (!meta) return;
  const others = packStore.urlsInUse(stageId);
  packStore.remove(stageId);
  const stale = (meta.urls || []).filter((u) => !others.has(u));
  deletePackTiles(stale).catch(() => {});
}

function renderOffline() {
  const stage = getStage(state.offlineStageId);
  if (!stage) {
    goHome();
    return;
  }
  const plan = planPack(stage.points || []);
  const meta = packStore.get(stage.id);
  const dl = state.offlineDl;
  const sig = plan.ok ? packSignature(plan.tiles) : null;
  const complete = !!(plan.ok && meta && meta.sig === sig);
  setText('off-name', stage.name);

  const progWrap = $('#off-progress-wrap');
  const btn = $('#btn-off-download');
  const delBtn = $('#btn-off-delete');
  const ruleEl = $('#off-rule');
  const stateEl = $('#off-state');
  const sizeEl = $('#off-size');
  const explEl = $('#off-explain');
  if (!state.offlineFlash && !dl) hideBox('off-error');

  if (dl) {
    stateEl.textContent = 'Descargando el mapa de tu tramo…';
    sizeEl.textContent = `Esta zona ocupa unos ${fmtMB(plan.estBytes)}`;
    explEl.textContent = 'Se descargan las piezas de a una, despacio, para cuidar el servidor del mapa. Si cancelas, se borra lo que ya bajó.';
    ruleEl.hidden = true;
    progWrap.hidden = false;
    setProgress($('#off-progress'), dl.done / Math.max(1, dl.total));
    setText('off-progress-text', `${dl.done} de ${dl.total} piezas`);
    btn.hidden = false;
    btn.disabled = false;
    btn.className = 'btn btn-danger-ghost btn-xl';
    btn.textContent = 'Cancelar descarga';
    delBtn.hidden = true;
    return;
  }

  progWrap.hidden = true;
  btn.className = 'btn btn-primary btn-xl';
  btn.disabled = false;

  if (!cacheApiOk()) {
    stateEl.textContent = 'Este navegador no puede guardar mapas sin conexión';
    sizeEl.textContent = '';
    explEl.textContent = 'Abre Tramo en Safari (iPhone) o Chrome (Android) actualizado, y con conexión segura (https://). Así podrás descargar el mapa del tramo.';
    ruleEl.hidden = true;
    btn.hidden = true;
    delBtn.hidden = !meta;
    return;
  }

  if (!plan.ok) {
    btn.hidden = true;
    delBtn.hidden = !meta;
    delBtn.className = 'btn btn-danger-ghost btn-xl';
    delBtn.textContent = 'Borrar mapa descargado';
    ruleEl.hidden = true;
    sizeEl.textContent = '';
    if (plan.reason === 'too-big') {
      stateEl.textContent = 'Esta ruta es muy larga para el mapa sin conexión';
      explEl.textContent = `Tu ruta mide ${fmtKm(stage.lengthM)}. Para cuidar el servidor gratuito del mapa, Tramo descarga solo zonas pequeñas: rutas de hasta unos 10 km. Si divides la ruta en tramos más cortos, cada uno se puede descargar.`;
    } else {
      stateEl.textContent = 'Esta ruta no tiene puntos suficientes';
      explEl.textContent = 'Vuelve a dibujar o a grabar el tramo para poder descargar su mapa.';
    }
    return;
  }

  if (complete) {
    stateEl.textContent = 'Mapa descargado';
    sizeEl.textContent = `Ocupa ${fmtMB(meta.bytes)} en este celular`;
    explEl.textContent =
      'Ya puedes ver este mapa sin internet, también en modo avión: en el tramo, al grabar y en el copiloto. Si quieres liberar espacio, bórralo: el tramo y sus notas se quedan guardados.';
    ruleEl.hidden = true;
    btn.hidden = true;
    delBtn.hidden = false;
    delBtn.className = 'btn btn-danger-ghost btn-xl';
    delBtn.textContent = 'Borrar mapa descargado';
    if (state.offlineFlash === 'done') {
      showBox('off-error', {
        title: 'Mapa listo',
        html: '<p>El mapa de tu tramo ya está guardado. Pruébalo activando el modo avión: en el tramo y en el copiloto se debe seguir viendo.</p>',
        tone: 'ok',
      });
    }
    return;
  }

  const online = navigator.onLine !== false;
  stateEl.textContent = meta ? 'La ruta cambió. Actualiza el mapa descargado.' : 'Sin descargar';
  sizeEl.textContent = `Esta zona ocupa unos ${fmtMB(plan.estBytes)}`;
  explEl.textContent = `${plan.count} ${plan.count === 1 ? 'pieza' : 'piezas'} de mapa${plan.reduced ? ' (la ruta es larga, así que va con menos detalle)' : ''}, con unos ${PACK.padM} m a cada lado de la ruta.${meta ? ' El mapa anterior se reemplaza cuando termine la descarga.' : ''}`;
  ruleEl.hidden = false;
  btn.hidden = false;
  btn.textContent = meta ? 'Actualizar mapa descargado' : 'Descargar mapa';
  btn.disabled = !online;
  delBtn.hidden = !meta;
  delBtn.className = 'btn btn-danger-ghost btn-xl';
  delBtn.textContent = 'Borrar mapa descargado';
  if (!online) {
    showBox('off-error', {
      title: 'Estás sin internet',
      html: '<p>Para descargar el mapa necesitas conexión. Cuando la tengas, toca «Descargar mapa» otra vez.</p>',
      tone: 'warn',
    });
  } else if (state.offlineFlash === 'cancelled') {
    showBox('off-error', {
      title: 'Descarga cancelada',
      html: '<p>No se guardó el mapa nuevo. Puedes intentarlo cuando quieras.</p>',
      tone: 'warn',
    });
  }
}

async function startOfflineDownload() {
  // Si ya hay una descarga en curso, el botón la cancela.
  if (state.offlineDl) {
    state.offlineDl.cancel = true;
    return;
  }
  const stage = getStage(state.offlineStageId);
  if (!stage) return;
  const plan = planPack(stage.points || []);
  if (!plan.ok || !cacheApiOk()) {
    renderOffline();
    return;
  }
  if (navigator.onLine === false) {
    renderOffline();
    return;
  }
  hideBox('off-error');
  state.offlineFlash = null;
  const meta = packStore.get(stage.id);
  const oldUrls = meta && Array.isArray(meta.urls) ? meta.urls : [];
  const dl = { cancel: false, done: 0, total: plan.tiles.length, bytes: 0, saved: [] };
  state.offlineDl = dl;
  renderOffline();
  // Si el navegador puede, se le pide que no borre estos datos.
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  } catch {
    /* nada */
  }

  let failed = 0;
  try {
    for (let i = 0; i < plan.tiles.length; i++) {
      if (dl.cancel) break;
      const t = plan.tiles[i];
      const url = tileUrl(t.z, t.x, t.y);
      let ok = false;
      for (let attempt = 0; attempt < 2 && !ok && !dl.cancel; attempt++) {
        try {
          const blob = await downloadTileBlob(url);
          await savePackTile(url, blob);
          dl.bytes += blob.size;
          dl.saved.push(url);
          ok = true;
        } catch {
          if (attempt === 0) await sleep(350);
        }
      }
      if (!ok) failed++;
      dl.done = i + 1;
      if (!dl.cancel) {
        renderOffline();
        await sleep(45); // pausa corta entre piezas: de a una, sin atropellar el servidor
      }
    }
  } catch {
    failed = Math.max(failed, 1);
  }
  state.offlineDl = null;
  const newSig = packSignature(plan.tiles);
  const oldSig = meta ? meta.sig : null;

  if (dl.cancel) {
    const oldSet = new Set(oldUrls);
    const extra = dl.saved.filter((u) => !oldSet.has(u));
    try {
      await deletePackTiles(extra);
    } catch {
      /* nada */
    }
    state.offlineFlash = 'cancelled';
    renderOffline();
    return;
  }

  if (failed > 0 || dl.saved.length < plan.tiles.length) {
    // No se guarda un mapa a medias.
    const oldSet = new Set(oldUrls);
    const extra = dl.saved.filter((u) => !oldSet.has(u));
    try {
      await deletePackTiles(extra);
    } catch {
      /* nada */
    }
    state.offlineFlash = null;
    renderOffline();
    showBox('off-error', {
      title: 'No se pudo descargar todo el mapa',
      html: '<p>Revisa tu conexión a internet e intenta otra vez. No se guardó un mapa incompleto.</p>',
    });
    return;
  }

  const urls = plan.tiles.map((t) => tileUrl(t.z, t.x, t.y));
  const newSet = new Set(urls);
  const others = packStore.urlsInUse(stage.id);
  packStore.set(stage.id, {
    urls,
    bytes: dl.bytes,
    count: urls.length,
    createdAt: Date.now(),
    sig: newSig,
    zooms: plan.zooms,
  });
  if (oldSig !== newSig) {
    const stale = oldUrls.filter((u) => !newSet.has(u) && !others.has(u));
    try {
      await deletePackTiles(stale);
    } catch {
      /* nada */
    }
  }
  state.offlineFlash = 'done';
  renderOffline();
}

function deleteOfflineMap() {
  const stage = getStage(state.offlineStageId);
  if (!stage) return;
  const meta = packStore.get(stage.id);
  if (!meta) return;
  showModal({
    title: 'Borrar mapa descargado',
    body: `<p>¿Borrar el mapa descargado de «${esc(stage.name)}»?</p><p>Se liberan unos ${fmtMB(meta.bytes)}. La ruta y las notas se quedan guardadas; solo se borra el mapa.</p>`,
    actions: [
      {
        label: 'Sí, borrar',
        kind: 'danger',
        onClick() {
          removePackOf(stage.id);
          state.offlineFlash = null;
          renderOffline();
          return true;
        },
      },
      { label: 'Cancelar', kind: 'secondary' },
    ],
  });
}

// ---------------------------------------------------------------------------
// GPS normal: destino, búsqueda por calles, ruta y guía paso a paso
// ---------------------------------------------------------------------------

/** Pide un JSON con tiempo límite: si el servicio no contesta, se avisa y ya. */
async function fetchJson(url, ms = NAV.fetchTimeoutMs) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      if (ctl) ctl.abort();
    } catch {
      /* nada */
    }
  }, ms);
  try {
    const r = await fetch(url, { signal: ctl ? ctl.signal : undefined, credentials: 'omit' });
    if (!r || !r.ok) return { ok: false, kind: 'http', status: r ? r.status : 0 };
    return { ok: true, json: await r.json() };
  } catch {
    if (timedOut) return { ok: false, kind: 'timeout' };
    return { ok: false, kind: navigator.onLine === false ? 'offline' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

function routeErrorBox(kind) {
  switch (kind) {
    case 'offline':
      return {
        title: 'Sin internet no puedo calcular la ruta',
        html: '<p>Para calcular la ruta por las calles necesito internet. Conéctate y vuelve a intentar. Tus tramos de rally sí funcionan sin internet.</p>',
        tone: 'warn',
      };
    case 'timeout':
      return {
        title: 'El servicio de rutas tardó mucho',
        html: '<p>El servicio gratuito de calles (OSRM) no contestó a tiempo. Toca «Empezar ruta» otra vez en un momento.</p>',
      };
    case 'too-short':
      return { title: 'Ya estás en ese lugar', html: '<p>El destino queda a menos de unos metros de donde estás. Elige otro destino.</p>' };
    case 'no-route':
      return {
        title: 'No encontré una ruta por calles',
        html: '<p>No hay una ruta en carro hasta ese punto, o queda muy lejos. Prueba con otro lugar o con otro punto del mapa.</p>',
      };
    default:
      return {
        title: 'No pude calcular la ruta',
        html: '<p>Revisa tu internet: sin internet no puedo calcular la ruta por calles. Si ya tienes señal, el servicio gratuito de calles (OSRM) no respondió; toca «Empezar ruta» otra vez en un momento.</p>',
      };
  }
}

function searchErrorBox(kind) {
  if (kind === 'offline') {
    return {
      title: 'Sin internet no puedo buscar lugares',
      html: '<p>Para buscar un lugar o una dirección necesito internet. Conéctate y vuelve a intentar. También puedes usar tus tramos en «Rally» sin internet.</p>',
      tone: 'warn',
    };
  }
  return {
    title: 'No pude buscar el lugar',
    html: '<p>Revisa tu internet: sin internet no puedo buscar lugares. Si ya tienes señal, el buscador gratuito de OpenStreetMap (Nominatim) no respondió; intenta otra vez en un momento.</p>',
  };
}

/** Ruta por calles (OSRM). Nunca lanza error: devuelve { ok, route } o { ok: false, kind }. */
async function fetchStreetRoute(from, dest) {
  if (navigator.onLine === false) return { ok: false, kind: 'offline' };
  const res = await fetchJson(osrmRouteUrl(from, dest));
  if (!res.ok) return res;
  const parsed = parseOsrm(res.json);
  if (!parsed.ok) {
    return { ok: false, kind: parsed.reason === 'too-short' ? 'too-short' : parsed.reason === 'no-route' ? 'no-route' : 'network' };
  }
  return { ok: true, route: parsed.route };
}

function renderGpsResults(list) {
  const box = $('#gps-results');
  if (!box) return;
  if (!list || !list.length) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = list
    .map(
      (r, i) =>
        `<button class="gps-result" type="button" role="option" data-idx="${i}" aria-selected="${i === state.gpsPickedIdx}"><strong>${esc(r.name)}</strong><span>${esc(r.display || '')}</span></button>`
    )
    .join('');
}

function renderGpsChosen() {
  const box = $('#gps-chosen');
  const d = state.gpsDest;
  if (!box) return;
  if (!d) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  setText('gps-chosen-name', d.name);
  setText('gps-chosen-addr', d.display && d.display !== d.name ? d.display : '');
}

/** El usuario elige un lugar de la lista (o un punto del mapa). */
function chooseGpsDest(d, idx = -1) {
  if (!d) return;
  state.gpsDest = { name: d.name || 'Destino', display: d.display || '', lat: +d.lat, lon: +d.lon };
  state.gpsPickedIdx = idx;
  hideBox('gps-error');
  renderGpsChosen();
  renderGpsResults(state.gpsSearch);
  const btn = $('#btn-gps-start');
  if (btn && !state.gpsRouteBusy) btn.disabled = false;
}

/** Busca lugares (Nominatim). Respeta su regla: máximo 1 búsqueda por segundo. */
async function searchDestination(rawQ, auto = false) {
  const q = String(rawQ || '').trim();
  if (q.length < 3) {
    if (!auto) showBox('gps-error', { title: 'Escribe un lugar', html: '<p>Escribe el nombre de un lugar o una dirección (al menos 3 letras) y toca «Buscar».</p>', tone: 'warn' });
    return;
  }
  if (state.gpsSearchBusy) {
    state.gpsSearchPending = q; // se busca al terminar la que está en curso
    return;
  }
  if (navigator.onLine === false) {
    showBox('gps-error', searchErrorBox('offline'));
    return;
  }
  const wait = NAV.searchEveryMs - (Date.now() - state.gpsSearchAt);
  if (wait > 0) await sleep(wait);
  state.gpsSearchBusy = true;
  state.gpsSearchAt = Date.now();
  const seq = ++state.gpsSearchSeq;
  const btn = $('#btn-gps-search');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Buscando…';
  }
  const res = await fetchJson(nominatimSearchUrl(q));
  if (seq === state.gpsSearchSeq) {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Buscar';
    }
    state.gpsSearchBusy = false;
  }
  const pending = state.gpsSearchPending;
  state.gpsSearchPending = null;
  if (pending && pending !== q) searchDestination(pending, true);
  if (seq !== state.gpsSearchSeq) return;
  if (!res.ok) {
    state.gpsSearch = [];
    state.gpsPickedIdx = -1;
    renderGpsResults([]);
    showBox('gps-error', searchErrorBox(res.kind));
    return;
  }
  const list = parseNominatim(res.json);
  state.gpsSearch = list;
  state.gpsSearchQ = q;
  state.gpsPickedIdx = -1;
  renderGpsResults(list);
  if (!list.length) {
    showBox('gps-error', {
      title: 'No encontré ese lugar',
      html: '<p>Prueba con el nombre de la calle y la ciudad, por ejemplo «Calle 26, Bogotá». O toca un punto en el mapa.</p>',
      tone: 'warn',
    });
  } else {
    hideBox('gps-error');
  }
}

function onGpsQueryInput() {
  clearTimeout(state.gpsSearchTimer);
  const q = ($('#gps-dest').value || '').trim();
  if (q.length < 3) return;
  // No se busca en cada tecla: se espera un momento y se hace una sola búsqueda.
  state.gpsSearchTimer = setTimeout(() => searchDestination(q, true), 900);
}

/** Abre o cierra el mapa para elegir el destino con el dedo. */
function toggleGpsPicker(force) {
  const open = typeof force === 'boolean' ? force : !state.gpsPickOpen;
  state.gpsPickOpen = open;
  const wrap = $('#gps-pick-wrap');
  if (wrap) wrap.hidden = !open;
  const btn = $('#btn-gps-map');
  if (btn) btn.setAttribute('aria-expanded', String(open));
  if (!open) return;
  if (!state.gpsPickMap && $('#gps-pick-canvas')) {
    state.gpsPickMap = new TramoMap($('#gps-pick-canvas'), { interactive: true, fitPad: 40, onTap: onGpsPickTap });
  }
  const map = state.gpsPickMap;
  if (!map) return;
  map.resize();
  if (state.gpsDest) map.setRoute([state.gpsDest]);
  if (!state.gpsPickTapped) {
    state.gpsPickTapped = true;
    const pos = state.gpsHomePos;
    if (pos) {
      map.center = { lat: pos.lat, lon: pos.lon };
      map.zoom = 15.2;
      map.setCar(pos.lat, pos.lon);
      map.requestDraw();
    }
    locateGpsPicker();
  }
}

function onGpsPickTap(ll) {
  if (!ll) return;
  const d = { name: 'Punto en el mapa', display: '', lat: +ll.lat.toFixed(6), lon: +ll.lon.toFixed(6) };
  if (state.gpsPickMap) state.gpsPickMap.setRoute([d]);
  chooseGpsDest(d, -1);
  // Se cierra el mapa para dejar a la vista el destino y el botón «Empezar ruta».
  toggleGpsPicker(false);
  const chosen = $('#gps-chosen');
  if (chosen && chosen.scrollIntoView) {
    try {
      chosen.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } catch {
      /* nada */
    }
  }
  setText('gps-pick-hint', 'Buscando el nombre del punto…');
  reverseGeocode(d);
}

/** Nombre del punto tocado. El punto ya sirve como destino aunque falle el nombre. */
async function reverseGeocode(d) {
  if (navigator.onLine === false) {
    setText('gps-pick-hint', 'Listo: ese es tu destino (sin internet no puedo ver su nombre).');
    return;
  }
  const wait = NAV.searchEveryMs - (Date.now() - state.gpsSearchAt);
  if (wait > 0) await sleep(wait);
  state.gpsSearchAt = Date.now();
  const res = await fetchJson(nominatimReverseUrl(d.lat, d.lon));
  if (!state.gpsDest || state.gpsDest.lat !== d.lat || state.gpsDest.lon !== d.lon) return;
  const r = res.ok ? parseReverse(res.json) : null;
  if (r && r.name) {
    state.gpsDest = { name: r.name, display: r.display || '', lat: d.lat, lon: d.lon };
    renderGpsChosen();
    setText('gps-pick-hint', 'Listo. Toca «Empezar ruta».');
  } else {
    setText('gps-pick-hint', 'Listo: ese es tu destino. Toca «Empezar ruta».');
  }
}

/** Centra el mapa donde está Gabriel la primera vez que abre el selector. */
async function locateGpsPicker() {
  if (state.gpsHomePos || state.gpsLocating) return;
  state.gpsLocating = true;
  const res = await getPositionOnce();
  state.gpsLocating = false;
  if (!res.ok) return;
  state.gpsHomePos = { lat: res.coords.latitude, lon: res.coords.longitude };
  if (state.gpsPickOpen && state.gpsPickMap && !state.gpsPickMap.route.length) {
    state.gpsPickMap.center = { lat: state.gpsHomePos.lat, lon: state.gpsHomePos.lon };
    state.gpsPickMap.zoom = 15.2;
    state.gpsPickMap.setCar(state.gpsHomePos.lat, state.gpsHomePos.lon);
    state.gpsPickMap.requestDraw();
  }
}

/** Botón grande «Empezar ruta»: ubicación, ruta por calles y guía por voz. */
async function beginGpsFlow(btn) {
  if (state.gps || state.gpsRouteBusy) return;
  const dest = state.gpsDest;
  hideBox('gps-error');
  if (!dest) {
    showBox('gps-error', { title: 'Falta el destino', html: '<p>Escribe un lugar o una dirección, o toca un punto en el mapa.</p>', tone: 'warn' });
    return;
  }
  const support = geoSupportProblem();
  if (support) {
    showBox('gps-error', support);
    return;
  }
  if (navigator.onLine === false) {
    showBox('gps-error', routeErrorBox('offline'));
    return;
  }
  // Desbloquear la voz dentro del toque (iPhone lo exige).
  voice.speak('Vamos', 2, 3000);
  state.gpsRouteBusy = true;
  btn.disabled = true;
  btn.textContent = 'Buscando tu ubicación…';
  const pos = await getPositionOnce();
  if (!pos.ok) {
    state.gpsRouteBusy = false;
    btn.disabled = false;
    btn.textContent = 'Empezar ruta';
    voice.stop();
    showBox('gps-error', pos);
    return;
  }
  const from = { lat: pos.coords.latitude, lon: pos.coords.longitude };
  btn.textContent = 'Calculando la ruta…';
  const res = await fetchStreetRoute(from, dest);
  state.gpsRouteBusy = false;
  btn.disabled = false;
  btn.textContent = 'Empezar ruta';
  if (!res.ok) {
    voice.stop();
    showBox('gps-error', routeErrorBox(res.kind));
    return;
  }
  startGpsRun(res.route, dest, from, pos.coords);
}

function startGpsRun(route, dest, from, coords) {
  const engine = new NavEngine({ route, voice });
  const now = Date.now();
  const run = {
    engine,
    dest,
    gotRoute: route,
    watchId: null,
    wake: null,
    ended: false,
    recalculating: false,
    recalcFailAt: 0,
    lastPos: { lat: from.lat, lon: from.lon },
    zoomCur: 16.4,
    gps: { lastFixAt: now, acc: Number.isFinite(coords.accuracy) ? coords.accuracy : null, denied: false },
  };
  state.gps = run;
  state.gpsMapRun = null;
  engine.onUpdate = (st) => {
    if (state.gps === run) renderGpsHud(st, run);
  };
  setText('gps-name', dest.name);
  hideBox('gps-error');
  // Primera posición: el motor ya sabe dónde estás y avisa la primera maniobra.
  engine.handleFix({ lat: from.lat, lon: from.lon, t: now, speed: Number.isFinite(coords.speed) ? coords.speed : null, acc: coords.accuracy });
  try {
    run.watchId = navigator.geolocation.watchPosition(
      (pos) => onGpsFix(run, pos),
      (err) => onGpsError(run, err),
      GEO_OPTS
    );
  } catch {
    state.gps = null;
    voice.stop();
    showBox('gps-error', geoError('unsupported'));
    return;
  }
  requestWakeLock().then((w) => {
    if (state.gps === run && !run.ended) run.wake = w;
    else releaseWakeLock(w);
  });
  go('gps-run');
  renderGpsHud(engine.getState(now), run);
}

function onGpsFix(run, pos) {
  if (state.gps !== run || run.ended) return;
  const c = pos.coords;
  const now = Date.now();
  run.gps.lastFixAt = now;
  run.gps.acc = Number.isFinite(c.accuracy) ? c.accuracy : null;
  run.lastPos = { lat: c.latitude, lon: c.longitude };
  const st = run.engine.handleFix({
    lat: c.latitude,
    lon: c.longitude,
    t: now,
    speed: Number.isFinite(c.speed) ? c.speed : null,
    acc: c.accuracy,
  });
  if (!st) return;
  if (st.needRecalc) maybeRecalc(run);
  if (st.finished) finishGps(true);
}

function onGpsError(run, err) {
  if (state.gps !== run || run.ended) return;
  if (err && err.code === 1) {
    run.ended = true;
    if (run.watchId != null) {
      try {
        navigator.geolocation.clearWatch(run.watchId);
      } catch {
        /* nada */
      }
      run.watchId = null;
    }
    releaseWakeLock(run.wake);
    state.gps = null;
    voice.stop();
    goHome();
    showBox('gps-error', geoError('denied'));
    return;
  }
  run.gps.lastFixAt = 0;
  renderGpsHud(run.engine.getState(Date.now()), run);
}

/** Si te sales de la ruta, pide otra desde donde estás (con espera mínima entre intentos). */
async function maybeRecalc(run) {
  if (!run || state.gps !== run || run.ended || run.recalculating) return;
  const now = Date.now();
  if (now - run.engine.lastRecalcAt < NAV.recalcEveryMs) return;
  if (now - run.recalcFailAt < NAV.recalcEveryMs) return;
  run.engine.markRecalc(now);
  if (navigator.onLine === false) {
    run.recalcFailAt = now;
    run.engine.noteRecalcFailed();
    voice.speak('Sin internet para otra ruta. Sigue por tu cuenta.', 2, 5000);
    renderGpsHud(run.engine.getState(now), run);
    return;
  }
  run.recalculating = true;
  voice.speak('Buscando otra ruta.', 2, 5000);
  renderGpsHud(run.engine.getState(now), run);
  const from = run.engine.pos || run.lastPos;
  const res = await fetchStreetRoute(from, run.dest);
  run.recalculating = false;
  if (state.gps !== run || run.ended) return;
  if (res.ok) {
    run.engine.setRoute(res.route);
    run.gotRoute = res.route;
    renderGpsHud(run.engine.getState(Date.now()), run);
    voice.speak('Nueva ruta lista.', 2, 4000);
  } else {
    run.recalcFailAt = Date.now();
    run.engine.noteRecalcFailed();
    voice.speak(res.kind === 'offline' ? 'Sin internet para otra ruta. Sigue por tu cuenta.' : 'No pude recalcular la ruta. Revisa tu internet.', 2, 5000);
    renderGpsHud(run.engine.getState(Date.now()), run);
  }
}

/** Mapa grande del GPS: la cámara sigue tu posición sobre la ruta. */
function followGpsMap(run, lat, lon, force = false) {
  const map = state.gpsMap;
  if (!map || !run) return;
  const route = run.engine.route;
  if (map._gpsRoute !== route) {
    map._gpsRoute = route;
    map.setRoute(route.points);
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  const kmh = run.engine.kmh || 0;
  const target = run.engine.offRoute ? 16 : kmh > 55 ? 15.3 : kmh > 22 ? 15.9 : 16.4;
  run.zoomCur = force ? target : run.zoomCur + (target - run.zoomCur) * 0.2;
  map.center = { lat, lon };
  map.zoom = run.zoomCur;
  map.setCar(lat, lon);
  map.requestDraw();
}

function renderGpsRun() {
  if (!state.gpsMap && $('#gps-canvas')) {
    // La ruta va en cian para que se distinga de las vías amarillas del mapa.
    state.gpsMap = new TramoMap($('#gps-canvas'), { fitPad: 30, fitMaxZoom: 16.4, routeColor: '#38c6f4', routeWidth: 6 });
  }
  const map = state.gpsMap;
  const run = state.gps;
  if (!map) return;
  map.resize();
  if (!run) return;
  followGpsMap(run, run.lastPos.lat, run.lastPos.lon, true);
  renderGpsHud(run.engine.getState(Date.now()), run);
}

const GPS_ARROW_SYMBOLS = {
  left: ['i-left', '0 0 100 100'],
  right: ['i-right', '0 0 100 100'],
  straight: ['i-straight', '0 0 100 100'],
  round: ['i-round', '0 0 100 100'],
  arrive: ['i-arrive', '0 0 24 24'],
};

function setGpsArrow(el, arrow) {
  const def = GPS_ARROW_SYMBOLS[arrow] || GPS_ARROW_SYMBOLS.straight;
  if (!el || el.dataset.icon === def[0]) return;
  el.dataset.icon = def[0];
  el.innerHTML = `<svg viewBox="${def[1]}" aria-hidden="true"><use href="#${def[0]}"/></svg>`;
}

/** Tiempo que falta, corto: «8 min», «1 h 05 min». */
function fmtMinutes(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return '<1 min';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')} min` : `${h} h`;
}

/** Hora de llegada en formato de 24 horas: «14:32». */
function fmtClock(ts) {
  const d = new Date(Number.isFinite(ts) ? ts : Date.now());
  try {
    return new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  } catch {
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

function renderGpsHud(st, run) {
  if (!st || !run) return;
  const card = $('#gps-next-card');
  if (card) {
    if (st.finished) {
      card.className = 'next-card gps-next is-meta';
      setText('gps-state', 'LLEGADA');
      setGpsArrow($('#gps-arrow'), 'arrive');
      setText('gps-instr', 'Llegaste a tu destino');
      setText('gps-dist', 'Listo');
      setText('gps-road', run.dest.name || '');
    } else if (st.next) {
      card.className = 'next-card gps-next' + (st.now ? ' is-now' : st.next.type === 'arrive' ? ' is-meta' : '');
      setText('gps-state', st.now ? '¡AHORA!' : st.next.type === 'arrive' ? 'DESTINO' : 'SIGUIENTE');
      setGpsArrow($('#gps-arrow'), st.next.arrow);
      setText('gps-instr', st.next.voice);
      setText('gps-dist', fmtNavDist(st.next.distM));
      let road = '';
      if (st.next.type !== 'arrive' && st.next.road) {
        road = st.next.text.includes('hacia') ? `hacia ${st.next.road}` : `en ${st.next.road}`;
      }
      setText('gps-road', road);
    } else {
      card.className = 'next-card gps-next';
      setText('gps-state', 'SIGUIENTE');
      setGpsArrow($('#gps-arrow'), 'straight');
      setText('gps-instr', '—');
      setText('gps-dist', '—');
      setText('gps-road', '');
    }
  }
  setText('gps-remain', fmtKm(st.remainingM));
  setText('gps-time', fmtMinutes(st.remainingS));
  setText('gps-eta', fmtClock(st.eta));
  setText('gps-speed', String(Math.round(st.kmh || 0)));
  setProgress($('#gps-progress'), st.progress);
  updateGpsPill($('#gps-gps'), run.gps);

  const alertEl = $('#gps-alert');
  if (alertEl) {
    let alert = null;
    if (st.offRoute) {
      alert = { text: run.recalculating ? 'Buscando otra ruta…' : 'Te saliste de la ruta. Vuelve a la línea celeste.', warn: true };
    } else if (st.stale) {
      alert = { text: 'Sin señal de GPS. Busca cielo abierto.', warn: true };
    }
    if (alert) {
      alertEl.hidden = false;
      alertEl.className = 'run-alert' + (alert.warn ? ' warn' : '');
      setText('gps-alert-text', alert.text);
    } else {
      alertEl.hidden = true;
    }
  }
  if (st.pos) followGpsMap(run, st.pos.lat, st.pos.lon);
}

/** Al llegar o al tocar «Terminar»: se cierra la guía y se muestra el resumen. */
function finishGps(arrived) {
  const run = state.gps;
  if (!run || run.ended) return;
  run.ended = true;
  if (run.watchId != null) {
    try {
      navigator.geolocation.clearWatch(run.watchId);
    } catch {
      /* nada */
    }
    run.watchId = null;
  }
  releaseWakeLock(run.wake);
  run.wake = null;
  stopTicker();
  // Al llegar se deja terminar la voz («Llegaste a tu destino»); al cortar, se calla.
  if (!arrived) voice.stop();
  const now = Date.now();
  const st = run.engine.getState(now);
  const distM = arrived ? run.engine.total : st.s;
  const elapsedS = st.elapsedS;
  const avgKmh = elapsedS > 5 && distM > 0 ? Math.min(250, Math.round((distM / elapsedS) * 3.6)) : 0;
  state.gpsResult = {
    dest: run.dest,
    arrived: !!arrived,
    distM,
    elapsedS,
    maxKmh: Math.round(st.maxKmh || 0),
    avgKmh,
    route: run.gotRoute || run.engine.route,
    saved: false,
    savedStage: null,
    saveError: null,
  };
  state.gps = null;
  state.gpsMapRun = null;
  if (state.gpsMap) state.gpsMap._gpsRoute = null;
  go('gps-done', { replace: true });
}

function renderGpsDone() {
  const R = state.gpsResult;
  if (!R) {
    goHome();
    return;
  }
  setText('gd-heading', R.arrived ? 'Llegada' : 'Ruta terminada');
  const badge = $('#gd-badge');
  if (badge) {
    badge.textContent = R.arrived ? 'Destino' : 'Terminaste antes';
    badge.className = 'badge ' + (R.arrived ? 'badge-green' : 'badge-amber');
  }
  setText('gd-title', R.dest.name);
  setText('gd-sub', `${R.arrived ? 'Llegaste a tu destino' : 'Recorriste'} ${fmtKm(R.distM)} · ${fmtDate(Date.now())}`);
  setText('gd-dist', fmtKm(R.distM));
  setText('gd-time', fmtTime(R.elapsedS));
  setText('gd-avg', `${R.avgKmh} km/h`);
  setText('gd-max', `${R.maxKmh} km/h`);
  const saveBtn = $('#btn-gd-save');
  const stageBtn = $('#btn-gd-stage');
  const hint = $('#gd-save-hint');
  if (R.saved) {
    saveBtn.hidden = true;
    stageBtn.hidden = false;
    hint.textContent = `«${R.savedStage.name}» quedó en Rally → Tus tramos. Puedes correrlo con el copiloto por voz y descargar su mapa para usarlo sin internet.`;
  } else {
    saveBtn.hidden = false;
    saveBtn.disabled = false;
    saveBtn.textContent = 'Guardar como tramo';
    stageBtn.hidden = true;
    hint.textContent = R.saveError || 'Puedes guardar esta ruta como un tramo de rally. Queda en «Rally» para correrla con el copiloto por voz y descargar su mapa para usarlo sin internet.';
  }
}

function saveGpsStage() {
  const R = state.gpsResult;
  if (!R || R.saved) return;
  const stage = stageFromRoute(R.route, R.dest.name, { id: newId(), createdAt: Date.now() });
  if (!stage) {
    R.saveError = 'No se pudo armar el tramo: la ruta es muy corta (menos de 100 metros).';
    renderGpsDone();
    return;
  }
  let ok = store.available();
  if (ok) {
    state.stages = [stage, ...state.stages];
    ok = store.saveStages(state.stages);
    if (!ok) state.stages = state.stages.filter((s) => s.id !== stage.id);
  }
  if (!ok) {
    R.saveError = 'No se pudo guardar en este celular (revisa el espacio libre o el modo privado).';
    renderGpsDone();
    return;
  }
  R.saved = true;
  R.savedStage = stage;
  renderGpsDone();
}

// ---------------------------------------------------------------------------
// Ajustes
// ---------------------------------------------------------------------------

function openSettings() {
  const supported = voice.supported;
  const info = !supported
    ? 'Este navegador no tiene voz. Prueba en Safari (iPhone) o Chrome (Android).'
    : voice.hasSpanishVoice
      ? `Voz: ${esc(voice.voiceName)}`
      : 'Tu navegador no tiene voces en español. La voz puede sonar en otro idioma o no sonar.';
  const install = IS_IOS
    ? '<p><strong>iPhone (Safari):</strong> abre Tramo en Safari → toca <strong>Compartir</strong> (el cuadro con la flecha hacia arriba) → <strong>«Agregar a inicio»</strong> → <strong>«Agregar»</strong>. Queda un ícono de Tramo, como una app.</p><p>Ojo: iPhone guarda los datos por separado entre Safari y el ícono. Si grabas desde el ícono, corre los tramos desde el ícono.</p>'
    : IS_ANDROID
      ? '<p><strong>Android (Chrome):</strong> abre Tramo en Chrome → toca el menú <strong>⋮</strong> (arriba a la derecha) → <strong>«Instalar app»</strong> o <strong>«Agregar a pantalla principal»</strong> → <strong>«Instalar»</strong>.</p>'
      : '<p><strong>En el celular:</strong> en iPhone usa Safari (Compartir → «Agregar a inicio»). En Android usa Chrome (menú ⋮ → «Instalar app»).</p>';
  const body = `
    <div class="setting-row"><div><strong>Voz del copiloto</strong><span>${info}</span></div><button class="switch" type="button" id="set-voice" role="switch" aria-checked="${voice.enabled}" aria-label="Voz del copiloto"></button></div>
    <button class="btn btn-secondary btn-sm" type="button" id="set-test-voice">Probar la voz</button>
    <h3>Instalar Tramo en el celular</h3>
    ${install}
    <h3>Permisos</h3>
    <p>Ubicación: hace falta para el GPS, para grabar y para correr. Movimiento: hace falta para las fuerzas G de la telemetría.</p>
    <p>Para cambiar un permiso: ${IS_IOS ? 'toca «aA» al lado de la dirección → «Configuración del sitio web».' : IS_ANDROID ? 'toca el candado al lado de la dirección → «Permisos».' : 'toca el candado al lado de la dirección → «Permisos».'} Si algo sigue fallando, cierra y vuelve a abrir Tramo.</p>
    <p>Tus tramos y tus datos se guardan solo en este celular.</p>
  `;
  showModal({ title: 'Ajustes', body, actions: [{ label: 'Cerrar', kind: 'ghost' }] });
  const sw = document.getElementById('set-voice');
  if (sw) {
    sw.addEventListener('click', () => {
      const on = !voice.enabled;
      voice.setEnabled(on);
      state.settings.voiceOn = on;
      store.saveSettings(state.settings);
      sw.setAttribute('aria-checked', String(on));
    });
  }
  const testBtn = document.getElementById('set-test-voice');
  if (testBtn) {
    if (!supported) testBtn.disabled = true;
    testBtn.addEventListener('click', () => {
      if (!voice.enabled) return;
      voice.test();
    });
  }
}

function openMotionHelp() {
  showModal({ title: 'Fuerzas G con el acelerómetro', body: motionHelpHtml(), actions: [{ label: 'Cerrar', kind: 'ghost' }] });
}

// ---------------------------------------------------------------------------
// Reloj de las pantallas de marcha
// ---------------------------------------------------------------------------

let tickTimer = null;

function startTicker() {
  if (!tickTimer) tickTimer = setInterval(tick, 500);
}

function stopTicker() {
  if (tickTimer) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
}

function tick() {
  const now = Date.now();
  if (state.record) paintRecordHud(false);
  if (state.copilot) {
    const run = state.copilot;
    renderCopilotHud(run.engine.getState(now), run);
  }
  if (state.gps) {
    const run = state.gps;
    renderGpsHud(run.engine.getState(now), run);
  }
  if (state.telemetry) {
    const run = state.telemetry;
    if (!run.raf) renderTeleHud(run.engine.getState(now));
  }
}

// ---------------------------------------------------------------------------
// Renderizadores por pantalla
// ---------------------------------------------------------------------------

const RENDER = {
  home: renderHome,
  rally: renderRally,
  'record-prep': renderRecordPrep,
  'record-run': renderRecordRun,
  'record-done': renderRecordDone,
  stage: renderStage,
  'copilot-prep': renderCopilotPrep,
  'copilot-run': renderCopilotRun,
  'copilot-done': renderCopilotDone,
  'tele-prep': renderTelePrep,
  'tele-done': renderTeleDone,
  'gps-run': renderGpsRun,
  'gps-done': renderGpsDone,
  draw: renderDraw,
  offline: renderOffline,
};

// ---------------------------------------------------------------------------
// Eventos
// ---------------------------------------------------------------------------

function bindEvents() {
  $('#btn-settings').addEventListener('click', openSettings);
  $('#btn-go-record').addEventListener('click', () => go('record-prep'));

  // GPS normal.
  $('#btn-go-rally').addEventListener('click', () => go('rally'));
  $('#gps-dest').addEventListener('input', onGpsQueryInput);
  $('#gps-dest').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    clearTimeout(state.gpsSearchTimer);
    searchDestination(e.target.value, false);
  });
  $('#gps-dest').addEventListener('search', () => {
    clearTimeout(state.gpsSearchTimer);
    const q = ($('#gps-dest').value || '').trim();
    if (q.length >= 3) searchDestination(q, true);
  });
  $('#btn-gps-search').addEventListener('click', () => {
    clearTimeout(state.gpsSearchTimer);
    searchDestination($('#gps-dest').value, false);
  });
  $('#gps-results').addEventListener('click', (e) => {
    const b = e.target.closest('[data-idx]');
    if (!b) return;
    const idx = Number(b.dataset.idx);
    const item = state.gpsSearch[idx];
    if (item) chooseGpsDest(item, idx);
  });
  $('#btn-gps-map').addEventListener('click', () => toggleGpsPicker());
  $('#btn-gps-start').addEventListener('click', (e) => beginGpsFlow(e.currentTarget));
  $('#btn-gps-stop').addEventListener('click', () => finishGps(false));
  $('#btn-gd-save').addEventListener('click', saveGpsStage);
  $('#btn-gd-stage').addEventListener('click', () => {
    const R = state.gpsResult;
    if (R && R.savedStage) openStage(R.savedStage.id);
  });
  $('#btn-gd-home').addEventListener('click', goHome);
  $('#btn-go-telemetry').addEventListener('click', () => openTelePrep('free'));

  $('#stages-list').addEventListener('click', (e) => {
    const card = e.target.closest('[data-stage-id]');
    if (card) openStage(card.dataset.stageId);
  });

  document.querySelectorAll('[data-back]').forEach((b) => {
    b.addEventListener('click', () => {
      if (navStack.length > 1) history.back();
      else goHome();
    });
  });

  // Grabar.
  $('#rec-name').addEventListener('input', (e) => {
    state.recName = e.target.value;
  });
  $('#btn-rec-start').addEventListener('click', (e) => beginRecordFlow(e.currentTarget));
  $('#btn-rec-stop').addEventListener('click', stopRecordingAndSave);
  $('#btn-rd-run').addEventListener('click', () => {
    const R = state.recordResult;
    if (R && R.saved) openCopilotPrep(R.stage.id);
  });
  $('#btn-rd-home').addEventListener('click', goHome);

  // Detalle del tramo.
  $('#btn-sd-copilot').addEventListener('click', () => openCopilotPrep(state.stageId));
  $('#btn-sd-tele').addEventListener('click', () => openTelePrep(state.stageId));
  $('#btn-sd-rename').addEventListener('click', renameCurrentStage);
  $('#btn-sd-delete').addEventListener('click', deleteCurrentStage);
  $('#btn-sd-edit').addEventListener('click', () => {
    const st = getStage(state.stageId);
    if (st && st.source === 'drawn') openDrawEditor(st.id);
  });
  $('#btn-sd-offline').addEventListener('click', () => openOffline(state.stageId));

  // Dibujar ruta.
  $('#btn-go-draw').addEventListener('click', () => openDrawEditor(null));
  $('#draw-name').addEventListener('input', (e) => {
    if (state.draw) state.draw.name = e.target.value;
  });
  $('#draw-mode-points').addEventListener('click', () => setDrawMode('points'));
  $('#draw-mode-finger').addEventListener('click', () => setDrawMode('finger'));
  $('#draw-insert').addEventListener('click', toggleDrawInsert);
  $('#draw-delete').addEventListener('click', deleteDrawPoint);
  $('#draw-undo').addEventListener('click', drawUndo);
  $('#draw-clear').addEventListener('click', clearDraw);
  $('#draw-save').addEventListener('click', saveDrawnRoute);

  // Mapa sin conexión.
  $('#btn-off-download').addEventListener('click', startOfflineDownload);
  $('#btn-off-delete').addEventListener('click', deleteOfflineMap);

  // Copiloto.
  $('#btn-cp-test').addEventListener('click', () => {
    if (voice.enabled) voice.test();
  });
  $('#btn-cp-start').addEventListener('click', (e) => beginCopilotFlow(e.currentTarget));
  $('#btn-cp-stop').addEventListener('click', () => finishCopilot(false));
  $('#btn-cd-again').addEventListener('click', () => {
    const st = getStage(state.stageId);
    if (st) go('copilot-prep');
    else goHome();
  });
  $('#btn-cd-home').addEventListener('click', goHome);

  // Telemetría.
  $('#tele-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-tele]');
    if (!chip) return;
    state.teleSelection = chip.dataset.tele;
    renderTelePrep();
  });
  $('#btn-tele-start').addEventListener('click', (e) => beginTelemetryFlow(e.currentTarget));
  $('#btn-tl-stop').addEventListener('click', finishTelemetry);
  $('#tl-motion-help').addEventListener('click', openMotionHelp);
  $('#btn-td-again').addEventListener('click', () => go('tele-prep'));
  $('#btn-td-home').addEventListener('click', goHome);

  // Ajustar los mapas al girar o cambiar de tamaño.
  let resizeRaf = 0;
  window.addEventListener('resize', () => {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      for (const m of [state.drawMap, state.stageMap, state.recMap, state.copilotMap, state.gpsMap, state.gpsPickMap]) {
        if (m) m.resize();
      }
    });
  });

  // Recuperar el bloqueo de pantalla al volver a la app.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const run = state.record || state.copilot || state.telemetry || state.gps;
    if (run && (!run.wake || run.wake.released)) {
      requestWakeLock().then((w) => {
        if (w && run && !run.stopping && !run.ended) run.wake = w;
        else releaseWakeLock(w);
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------

try {
  history.replaceState({ nav: 1 }, '');
} catch {
  /* nada */
}

bindEvents();
activate('home');

// Service worker para que funcione sin internet después de abrirla una vez.
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
