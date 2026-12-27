// Tramo — controlador de la interfaz (pantallas, grabación, copiloto y telemetría).

import { detectNotes, noteLabel } from './curves.js';
import { SpeedEstimator, makeProjection } from './geo.js';
import { Recorder } from './recorder.js';
import { CopilotEngine } from './copilot.js';
import { TelemetryEngine } from './telemetry.js';
import { Voice } from './voice.js';
import { Motion } from './motion.js';
import { store } from './storage.js';
import { esc, fmtKm, fmtMeters, fmtTime, fmtTimeTenths, fmtDate, fmtAgo, enDist, round10 } from './format.js';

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
  if (state.record || state.copilot || state.telemetry) {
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
  const list = $('#stages-list');
  const stages = state.stages.slice().sort((a, b) => b.createdAt - a.createdAt);
  setText('stages-count', stages.length ? `${stages.length} guardado${stages.length === 1 ? '' : 's'}` : '');
  if (!stages.length) {
    list.innerHTML = '<div class="card empty-card"><p><strong>Todavía no tienes tramos.</strong></p><p class="muted">Toca «Grabar un tramo» y maneja el recorrido una vez. Queda guardado aquí para correrlo sin internet.</p></div>';
    return;
  }
  list.innerHTML = stages
    .map((s) => {
      const curves = curveCountOf(s);
      const meta = `${fmtKm(s.lengthM)} · ${curves} ${curves === 1 ? 'curva' : 'curvas'}`;
      const lr = s.lastRun;
      const sub = lr ? `Última vez: ${fmtTime(lr.durationS)} · máx ${lr.maxKmh} km/h` : 'Todavía no lo has corrido';
      return `<button class="stage-card" type="button" data-stage-id="${esc(s.id)}"><span class="stage-main"><span class="stage-name">${esc(s.name)}</span><span class="stage-meta">${meta}</span><span class="stage-sub">${sub} · ${fmtAgo(s.createdAt)}</span></span><span class="stage-cta" aria-hidden="true">›</span></button>`;
    })
    .join('');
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
  setText('sd-name', stage.name);
  setText('sd-meta', `${fmtKm(stage.lengthM)} · ${curves} ${curves === 1 ? 'curva' : 'curvas'} · ${(stage.notes || []).length} notas · grabado ${fmtAgo(stage.createdAt)}`);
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
  const canvas = $('#rec-canvas');
  if (!canvas) return;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = Math.round(w * dpr);
  const ch = Math.round(h * dpr);
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const pts = run.recorder.points;
  if (!pts.length) return;
  const proj = makeProjection(pts[0].lat, pts[0].lon);
  const xy = pts.map((p) => proj.toXY(p.lat, p.lon));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of xy) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const pad = 20;
  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  const scale = Math.min((w - 2 * pad) / spanX, (h - 2 * pad) / spanY, 2.2);
  const offX = (w - spanX * scale) / 2 - minX * scale;
  const offY = (h - spanY * scale) / 2 + maxY * scale;
  const X = (x) => offX + x * scale;
  const Y = (y) => offY - y * scale;
  if (xy.length > 1) {
    ctx.beginPath();
    ctx.moveTo(X(xy[0][0]), Y(xy[0][1]));
    for (let i = 1; i < xy.length; i++) ctx.lineTo(X(xy[i][0]), Y(xy[i][1]));
    ctx.strokeStyle = '#ffc83d';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  // Punto de inicio (verde) y posición actual (blanca con borde ámbar).
  ctx.beginPath();
  ctx.arc(X(xy[0][0]), Y(xy[0][1]), 5, 0, Math.PI * 2);
  ctx.fillStyle = '#35d07f';
  ctx.fill();
  const last = xy[xy.length - 1];
  ctx.beginPath();
  ctx.arc(X(last[0]), Y(last[1]), 6.5, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#ffc83d';
  ctx.lineWidth = 3;
  ctx.stroke();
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
  badge.textContent = saved ? 'Listo' : 'Sin guardar';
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
    <p>Ubicación: hace falta para grabar y correr. Movimiento: hace falta para las fuerzas G de la telemetría.</p>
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
  'record-prep': renderRecordPrep,
  'record-done': renderRecordDone,
  stage: renderStage,
  'copilot-prep': renderCopilotPrep,
  'copilot-done': renderCopilotDone,
  'tele-prep': renderTelePrep,
  'tele-done': renderTeleDone,
};

// ---------------------------------------------------------------------------
// Eventos
// ---------------------------------------------------------------------------

function bindEvents() {
  $('#btn-settings').addEventListener('click', openSettings);
  $('#btn-go-record').addEventListener('click', () => go('record-prep'));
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

  // Redibujar el trazo al girar o cambiar de tamaño.
  let resizeRaf = 0;
  window.addEventListener('resize', () => {
    if (!state.record || resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      if (state.record) drawTrace(state.record);
    });
  });

  // Recuperar el bloqueo de pantalla al volver a la app.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const run = state.record || state.copilot || state.telemetry;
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
