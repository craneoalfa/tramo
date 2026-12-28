// GPS normal de Tramo: busca lugares (Nominatim), calcula la ruta por calles
// (OSRM) y guía por voz paso a paso. Módulo puro: recibe posiciones con
// handleFix y la voz se inyecta, así se puede probar con Node.

import { resampleRoute, RouteProjector, SpeedEstimator, clamp } from './geo.js';
import { detectNotes } from './curves.js';
import { dropClosePoints } from './tiles.js';

export const NOMINATIM_HOST = 'https://nominatim.openstreetmap.org';
export const OSRM_HOST = 'https://router.project-osrm.org';

// Reglas de uso de los servicios gratuitos de OpenStreetMap:
// - Nominatim: máximo 1 búsqueda por segundo, sin autocompletado por tecla.
//   Tramo busca solo cuando escribes y tocas «Buscar» (o esperas un momento),
//   pide 5 resultados y guarda lo último para no repetir.
// - OSRM (servidor de prueba): una ruta por destino, sin abusar. Tramo calcula
//   una vez al empezar y solo vuelve a calcular si te sales de la ruta, con
//   una espera mínima entre intentos (NAV.recalcEveryMs).
export const NAV = {
  searchEveryMs: 1100, // espera mínima entre búsquedas (regla de Nominatim)
  announceFarM: 260, // primer aviso: «En 250 metros, gira a la derecha»
  announceNearM: 55, // aviso final: «Gira a la derecha»
  chainGapMs: 4500, // tras decir «gira…» se espera un poco antes de avisar la siguiente
  straightHintM: 450, // si falta más que esto: «Sigue recto 1 kilómetro»
  arriveM: 28, // a esta distancia del final: «Llegaste a tu destino»
  offRouteM: 50, // más lejos que esto de la ruta = fuera de ruta
  offRouteGraceMs: 4500, // tiempo fuera de ruta antes de pedir otra ruta
  recalcEveryMs: 9000, // espera mínima entre recálculos
  nowShowMs: 2600, // la tarjeta se ilumina un momento al decir «ahora»
  fetchTimeoutMs: 14000, // si el servicio no contesta a tiempo, se avisa y ya
};

// ---------------------------------------------------------------------------
// Direcciones de los servicios
// ---------------------------------------------------------------------------

export function nominatimSearchUrl(q) {
  const p = new URLSearchParams({
    format: 'jsonv2',
    q: String(q || '').trim(),
    limit: '5',
    addressdetails: '1',
    'accept-language': 'es',
  });
  return `${NOMINATIM_HOST}/search?${p.toString()}`;
}

export function nominatimReverseUrl(lat, lon) {
  const p = new URLSearchParams({
    format: 'jsonv2',
    lat: Number(lat).toFixed(6),
    lon: Number(lon).toFixed(6),
    zoom: '17',
    'accept-language': 'es',
  });
  return `${NOMINATIM_HOST}/reverse?${p.toString()}`;
}

export function osrmRouteUrl(from, to) {
  const a = `${Number(from.lon).toFixed(6)},${Number(from.lat).toFixed(6)}`;
  const b = `${Number(to.lon).toFixed(6)},${Number(to.lat).toFixed(6)}`;
  const p = new URLSearchParams({
    overview: 'full',
    geometries: 'geojson',
    steps: 'true',
    alternatives: 'false',
  });
  return `${OSRM_HOST}/route/v1/driving/${a};${b}?${p.toString()}`;
}

// ---------------------------------------------------------------------------
// Respuestas de Nominatim
// ---------------------------------------------------------------------------

/** Lista de lugares de una búsqueda. Devuelve [] si la respuesta no sirve. */
export function parseNominatim(json) {
  if (!Array.isArray(json)) return [];
  const out = [];
  for (const r of json) {
    if (!r) continue;
    const lat = Number(r.lat);
    const lon = Number(r.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const display = String(r.display_name || r.name || '').trim();
    const name = String(r.name || display.split(',')[0] || 'Lugar').trim();
    out.push({ name, display, lat, lon });
    if (out.length >= 5) break;
  }
  return out;
}

/** Un punto del mapa tocado por el usuario: nombre corto y claro. */
export function parseReverse(json) {
  if (!json || typeof json !== 'object') return null;
  const lat = Number(json.lat);
  const lon = Number(json.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const display = String(json.display_name || '').trim();
  const addr = json.address && typeof json.address === 'object' ? json.address : {};
  const road = addr.road || addr.pedestrian || addr.footway || '';
  const name = String(json.name || road || display.split(',')[0] || 'Punto en el mapa').trim();
  return { name, display, lat, lon };
}

// ---------------------------------------------------------------------------
// Respuesta de OSRM: ruta + maniobras con texto en español
// ---------------------------------------------------------------------------

function cleanRoad(name) {
  let s = String(name || '').trim();
  if (!s) return '';
  // Nombres compuestos: «Calle 26;Avenida El Dorado» → «Calle 26».
  if (s.includes(';')) s = s.split(';')[0].trim();
  if (!s || /^\d+$/.test(s)) return '';
  if (s.length > 42) s = s.slice(0, 42).trim();
  return s;
}

function sideText(mod) {
  if (mod === 'left' || mod === 'slight left') return 'a la izquierda';
  if (mod === 'right' || mod === 'slight right') return 'a la derecha';
  if (mod === 'sharp left') return 'cerrada a la izquierda';
  if (mod === 'sharp right') return 'cerrada a la derecha';
  return '';
}

/**
 * Texto de una maniobra para la pantalla y la voz.
 * Devuelve { text, voice, arrow }:
 *   text  = frase completa para pantalla («Gira a la derecha en Calle 26»)
 *   voice = frase corta para la voz
 *   arrow = left | right | straight | round | arrive
 */
export function instructionFor(maneuver = {}, name = '', exit = null) {
  const type = maneuver.type || 'continue';
  const mod = maneuver.modifier || 'straight';
  const road = cleanRoad(name);
  const withRoad = (t) => (road ? `${t} en ${road}` : t);

  if (type === 'depart') {
    return road
      ? { text: `Empieza por ${road}`, voice: `Empieza por ${road}`, arrow: 'straight' }
      : { text: 'Empieza a avanzar', voice: 'Empieza a avanzar', arrow: 'straight' };
  }
  if (type === 'arrive') {
    const side = sideText(mod);
    const text = side ? `Llegaste a tu destino, ${side}` : 'Llegaste a tu destino';
    return { text, voice: text, arrow: 'arrive' };
  }
  if (type === 'roundabout' || type === 'rotary' || type === 'roundabout turn') {
    const n = Number.isInteger(exit) && exit > 0 ? exit : Number.isInteger(maneuver.exit) && maneuver.exit > 0 ? maneuver.exit : null;
    const take = n ? `toma la salida ${n}` : 'toma la salida correcta';
    return {
      text: road ? `En la rotonda ${take} hacia ${road}` : `En la rotonda ${take}`,
      voice: `En la rotonda, ${take}`,
      arrow: 'round',
    };
  }
  if (type === 'fork') {
    if (mod.includes('left')) return { text: withRoad('Toma la izquierda'), voice: 'Toma la izquierda', arrow: 'left' };
    if (mod.includes('right')) return { text: withRoad('Toma la derecha'), voice: 'Toma la derecha', arrow: 'right' };
    return { text: withRoad('Sigue recto'), voice: 'Sigue recto', arrow: 'straight' };
  }
  if (type === 'off ramp' || type === 'ramp') {
    const side = sideText(mod);
    const t = side ? `Toma la salida ${side}` : 'Toma la salida';
    return { text: withRoad(t), voice: t, arrow: mod.includes('left') ? 'left' : mod.includes('right') ? 'right' : 'straight' };
  }
  if (type === 'on ramp' || type === 'merge') {
    return { text: withRoad('Sigue recto'), voice: 'Sigue recto', arrow: 'straight' };
  }
  if (type === 'end of road' && (mod.includes('left') || mod.includes('right'))) {
    const t = mod.includes('left') ? 'Gira a la izquierda' : 'Gira a la derecha';
    return { text: withRoad(t), voice: t, arrow: mod.includes('left') ? 'left' : 'right' };
  }
  if (mod === 'uturn') {
    return { text: withRoad('Da la vuelta en U'), voice: 'Da la vuelta en U', arrow: 'left' };
  }
  if (type === 'turn' || type === 'new name' || type === 'continue' || type === 'end of road' || type === 'notification') {
    if (mod.includes('sharp left')) {
      return { text: withRoad('Gira cerrada a la izquierda'), voice: 'Gira cerrada a la izquierda', arrow: 'left' };
    }
    if (mod.includes('sharp right')) {
      return { text: withRoad('Gira cerrada a la derecha'), voice: 'Gira cerrada a la derecha', arrow: 'right' };
    }
    if (mod.includes('left')) return { text: withRoad('Gira a la izquierda'), voice: 'Gira a la izquierda', arrow: 'left' };
    if (mod.includes('right')) return { text: withRoad('Gira a la derecha'), voice: 'Gira a la derecha', arrow: 'right' };
  }
  return { text: withRoad('Sigue recto'), voice: 'Sigue recto', arrow: 'straight' };
}

/**
 * Lee la respuesta de OSRM. Devuelve { ok: true, route } o { ok: false, reason }.
 * route = { points, distanceM, durationS, steps }
 * Cada step = { index, startM, distanceM, durationS, type, modifier, exit,
 *               name, text, voice, arrow }  (startM = distancia desde el inicio).
 */
export function parseOsrm(json) {
  if (!json || typeof json !== 'object') return { ok: false, reason: 'invalid' };
  if (json.code && json.code !== 'Ok') return { ok: false, reason: 'no-route' };
  const r = Array.isArray(json.routes) ? json.routes[0] : null;
  if (!r) return { ok: false, reason: 'no-route' };
  const total = Number(r.distance);
  const durationS = Number(r.duration);
  if (!Number.isFinite(total) || !Number.isFinite(durationS) || total < 0) return { ok: false, reason: 'invalid' };

  // Trazo de la ruta.
  let pts = [];
  const coords = r.geometry && Array.isArray(r.geometry.coordinates) ? r.geometry.coordinates : null;
  if (coords) {
    for (const c of coords) {
      if (Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1])) pts.push({ lat: c[1], lon: c[0] });
    }
  }
  const rawSteps = r.legs && r.legs[0] && Array.isArray(r.legs[0].steps) ? r.legs[0].steps : [];
  if (pts.length < 2) {
    // Sin trazo general: se arma con las maniobras y lo que haya.
    for (const st of rawSteps) {
      const loc = st && st.maneuver && st.maneuver.location;
      if (Array.isArray(loc) && Number.isFinite(loc[0]) && Number.isFinite(loc[1])) pts.push({ lat: loc[1], lon: loc[0] });
    }
  }
  if (pts.length < 2) return { ok: false, reason: 'no-geometry' };
  if (total < 1) return { ok: false, reason: 'too-short' };

  // Maniobras: cada step empieza en su maniobra. La distancia de cada una es
  // lo que se recorre desde esa maniobra hasta la siguiente.
  let sum = 0;
  let sumDur = 0;
  for (const st of rawSteps) {
    if (st && Number.isFinite(Number(st.distance))) sum += Number(st.distance);
    if (st && Number.isFinite(Number(st.duration))) sumDur += Number(st.duration);
  }
  const factor = sum > 0 ? total / sum : 0;
  const durFactor = sumDur > 0 ? durationS / sumDur : 0;
  let acc = 0;
  const steps = [];
  for (let i = 0; i < rawSteps.length; i++) {
    const st = rawSteps[i] || {};
    const man = st.maneuver && typeof st.maneuver === 'object' ? st.maneuver : {};
    const type = String(man.type || (i === rawSteps.length - 1 ? 'arrive' : 'continue'));
    const modifier = man.modifier ? String(man.modifier) : 'straight';
    const exit = Number.isInteger(man.exit) ? man.exit : null;
    const name = cleanRoad(st.name);
    const ins = instructionFor({ type, modifier, exit }, name, exit);
    const dist = Math.max(0, Number(st.distance) || 0) * factor;
    const dur = Math.max(0, Number(st.duration) || 0) * durFactor;
    steps.push({
      index: i,
      startM: type === 'arrive' ? total : Math.min(total, acc),
      distanceM: type === 'arrive' ? 0 : dist,
      durationS: type === 'arrive' ? 0 : dur,
      type,
      modifier,
      exit,
      name,
      text: ins.text,
      voice: ins.voice,
      arrow: ins.arrow,
    });
    acc += dist;
  }
  if (!steps.some((s) => s.type === 'arrive')) {
    steps.push({
      index: steps.length,
      startM: total,
      distanceM: 0,
      durationS: 0,
      type: 'arrive',
      modifier: 'straight',
      exit: null,
      name: '',
      text: 'Llegaste a tu destino',
      voice: 'Llegaste a tu destino',
      arrow: 'arrive',
    });
  }
  // La primera maniobra (salida) empieza en 0.
  if (steps.length && steps[0].type === 'depart') steps[0].startM = 0;

  return { ok: true, route: { points: pts, distanceM: total, durationS, steps } };
}

// ---------------------------------------------------------------------------
// Frases de distancia para la voz
// ---------------------------------------------------------------------------

/** «250 metros», «1 kilómetro», «1,5 kilómetros», «12 kilómetros». */
export function sayDistance(m) {
  const d = Math.max(1, Number(m) || 0);
  if (d < 1000) {
    const r = Math.max(10, Math.round(d / 10) * 10);
    return `${r} metros`;
  }
  if (d < 10000) {
    const km = Math.round(d / 100) / 10;
    return km === 1 ? '1 kilómetro' : `${String(km).replace('.', ',')} kilómetros`;
  }
  return `${Math.round(d / 1000)} kilómetros`;
}

function lowerFirst(s) {
  const t = String(s || '');
  return t ? t[0].toLowerCase() + t.slice(1) : t;
}

/** Número grande de la tarjeta: «200 m», «1,2 km» o «Ahora». */
export function fmtNavDist(m) {
  const d = Math.max(0, Number(m) || 0);
  if (d < 25) return 'Ahora';
  if (d < 1000) return `${Math.round(d / 10) * 10} m`;
  return `${(d / 1000).toFixed(1).replace('.', ',')} km`;
}

// ---------------------------------------------------------------------------
// Motor de guía paso a paso
// ---------------------------------------------------------------------------

export class NavEngine {
  constructor({ route, voice = null, now = () => Date.now() }) {
    this.voice = voice;
    this.now = now;
    this.startT = now();
    this.speed = new SpeedEstimator();
    this.kmh = 0;
    this.maxKmh = 0;
    this.elapsedS = 0;
    this.startedAt = null;
    this.lastFixAt = null;
    this.hasFix = false;
    this.pos = null;
    this.offRoute = false;
    this.offRouteSince = null;
    this.offRouteSpokenAt = -1e9;
    this.needRecalc = false;
    this.lastRecalcAt = -1e9;
    this.finished = false;
    this.arrivedAt = null;
    this.onUpdate = null;
    this.events = []; // registro para pruebas: { t, text, priority }
    this._applyRoute(route);
  }

  _say(text, priority = 1, ttl = 7000) {
    if (!text) return;
    this.events.push({ t: this.lastFixAt ?? this.now(), text, priority });
    if (this.voice) this.voice.speak(text, priority, ttl);
  }

  /** Cambia la ruta (al empezar o al recalcular). No pierde tu posición. */
  setRoute(route) {
    this._applyRoute(route);
    if (this.lastFixAt != null) this._locate(this.pos, this.lastFixAt, true);
  }

  _applyRoute(route) {
    this.route = route;
    this.steps = (route.steps || []).map((s) => ({ ...s }));
    this.total = Number(route.distanceM) || 0;
    const res = resampleRoute(route.points || [], 5);
    this.res = res;
    this.projector = res ? new RouteProjector(res) : null;
    this.spokenFar = new Set();
    this.spokenNear = new Set();
    this.spokenStraight = new Set();
    this.nextIdx = null;
    this.lastNear = null;
    this.s = 0;
    this.offRoute = false;
    this.offRouteSince = null;
    this.needRecalc = false;
    this.finished = false;
    this.arrivedAt = null;
  }

  handleFix(fix) {
    if (this.finished || !this.projector) return this.getState();
    const { lat, lon, t } = fix || {};
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(t)) return this.getState();
    this.lastFixAt = t;
    if (this.startedAt == null) this.startedAt = t;
    this.elapsedS = Math.max(0, (t - this.startedAt) / 1000);
    const v = this.speed.add({ lat, lon, t: t / 1000, speed: fix.speed ?? null });
    this.kmh = v.kmh;
    if (this.kmh > this.maxKmh) this.maxKmh = this.kmh;
    this.pos = { lat, lon };
    this._locate(this.pos, t, false);
    const st = this.getState(t);
    if (this.onUpdate) this.onUpdate(st);
    return st;
  }

  _locate(pos, t, quiet) {
    if (!this.projector || !pos) return;
    const m = this.hasFix ? this.projector.match(pos.lat, pos.lon, this.s) : this.projector.match(pos.lat, pos.lon, null);
    this.hasFix = true;
    this.lateralM = m.dist;
    if (m.dist > NAV.offRouteM) {
      // Fuera de ruta: no se avanza; tras unos segundos se pide otra ruta.
      if (!this.offRoute) {
        this.offRoute = true;
        this.offRouteSince = t;
      }
      if (!quiet && t - this.offRouteSpokenAt > NAV.recalcEveryMs) {
        this.offRouteSpokenAt = t;
        this._say('Te saliste de la ruta', 2, 4000);
      }
      if (t - this.offRouteSince >= NAV.offRouteGraceMs && t - this.lastRecalcAt >= NAV.recalcEveryMs) this.needRecalc = true;
      return;
    }
    this.offRoute = false;
    this.offRouteSince = null;
    this.needRecalc = false;
    if (m.s > this.s) this.s = Math.min(this.total, m.s);
    this._guide(t, quiet);
  }

  /** Avisa que se está recalculando: no se vuelve a pedir hasta que pase la espera. */
  markRecalc(t = this.now()) {
    this.lastRecalcAt = t;
    this.needRecalc = false;
  }

  noteRecalcFailed() {
    this.needRecalc = true;
  }

  _passedIndex() {
    const n = this.steps.length;
    let k = 0;
    while (k + 1 < n && this.steps[k + 1].startM <= this.s + 0.5) k++;
    return k;
  }

  _guide(t, quiet) {
    const n = this.steps.length;
    if (!n) return;
    // ¿Llegamos? Se mira siempre, aunque el GPS caiga justo en el final.
    if (!this.finished && this.total - this.s <= NAV.arriveM) {
      const last = this.steps[n - 1];
      this.finished = true;
      this.arrivedAt = t;
      this.s = this.total;
      this.nextIdx = null;
      this._say(last && last.type === 'arrive' ? last.voice : 'Llegaste a tu destino', 2, 6000);
      return;
    }
    if (this.finished) return;
    const nextIdx = this._passedIndex() + 1;
    this.nextIdx = nextIdx < n ? nextIdx : null;
    if (nextIdx >= n) return;
    const next = this.steps[nextIdx];
    const rem = Math.max(0, next.startM - this.s);
    if (quiet) return;

    // «Sigue recto 1 kilómetro»: una sola vez, cuando la próxima maniobra queda lejos.
    if (rem >= NAV.straightHintM && !this.spokenStraight.has(nextIdx)) {
      this.spokenStraight.add(nextIdx);
      this._say(`Sigue recto ${sayDistance(rem)}`, 1, 7000);
      return;
    }
    // Si se acaba de decir la maniobra anterior, se espera un momento antes
    // de avisar la siguiente (para no hablar encima).
    const justSaid = this.lastNear && this.lastNear.idx === nextIdx - 1 && t - this.lastNear.at < NAV.chainGapMs;
    // Aviso previo: «En 250 metros, gira a la derecha».
    if (!justSaid && !this.spokenFar.has(nextIdx) && rem <= NAV.announceFarM && rem > NAV.announceNearM) {
      this.spokenFar.add(nextIdx);
      this._say(`En ${sayDistance(rem)}, ${lowerFirst(next.voice)}`, 1, 7000);
      return;
    }
    // Aviso final: «Gira a la derecha».
    if (!this.spokenNear.has(nextIdx) && rem <= NAV.announceNearM) {
      this.spokenNear.add(nextIdx);
      this.spokenFar.add(nextIdx);
      this.lastNear = { idx: nextIdx, at: t };
      this._say(next.voice, next.arrow === 'straight' ? 1 : 2, 6000);
    }
  }

  _remainingTime() {
    const n = this.steps.length;
    const k = this._passedIndex();
    if (k + 1 >= n) return 0;
    let time = 0;
    const cur = this.steps[k];
    const remCur = Math.max(0, this.steps[k + 1].startM - this.s);
    if (cur && cur.distanceM > 0) time += cur.durationS * clamp(remCur / cur.distanceM, 0, 1);
    for (let j = k + 1; j < n; j++) time += this.steps[j].durationS || 0;
    return Math.max(0, time);
  }

  getState(t = this.now()) {
    const n = this.steps.length;
    const k = this._passedIndex();
    const nextIdx = k + 1 < n ? k + 1 : null;
    if (this.nextIdx == null && !this.finished) this.nextIdx = nextIdx;
    const nextStep = nextIdx != null ? this.steps[nextIdx] : null;
    const remainingM = this.finished ? 0 : Math.max(0, this.total - this.s);
    const remainingS = this.finished ? 0 : this._remainingTime();
    let next = null;
    if (nextStep) {
      const rem = Math.max(0, nextStep.startM - this.s);
      next = {
        idx: nextIdx,
        text: nextStep.type === 'arrive' && this.finished ? 'Llegaste a tu destino' : nextStep.text,
        voice: nextStep.voice,
        arrow: nextStep.arrow,
        arrowId: nextStep.arrow === 'arrive' ? 'i-arrive' : `i-${nextStep.arrow}`,
        road: nextStep.name,
        distM: rem,
        type: nextStep.type,
      };
    }
    const now = this.lastNear && t - this.lastNear.at < NAV.nowShowMs && next && this.lastNear.idx === next.idx;
    return {
      kmh: this.kmh,
      maxKmh: this.maxKmh,
      elapsedS: this.elapsedS,
      remainingM,
      remainingS,
      eta: t + remainingS * 1000,
      s: this.s,
      total: this.total,
      progress: this.total > 0 ? clamp(this.s / this.total, 0, 1) : 0,
      next,
      now: !!now,
      offRoute: this.offRoute,
      needRecalc: this.needRecalc,
      finished: this.finished,
      arrivedAt: this.arrivedAt,
      hasFix: this.lastFixAt != null,
      stale: this.lastFixAt != null && t - this.lastFixAt > 8000,
      pos: this.pos,
    };
  }
}

// ---------------------------------------------------------------------------
// Guardar una ruta como tramo (para el copiloto y el mapa sin conexión)
// ---------------------------------------------------------------------------

/** Convierte la ruta calculada en un tramo con notas, como uno grabado. */
export function stageFromRoute(route, name, { id, createdAt } = {}) {
  if (!route || !Array.isArray(route.points)) return null;
  const pts = dropClosePoints(route.points, 4).map((p) => ({ lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6) }));
  if (pts.length < 2) return null;
  let det = null;
  try {
    det = detectNotes(pts);
  } catch {
    det = null;
  }
  if (!det || det.lengthM < 100) return null;
  return {
    id: id || `gps${Date.now().toString(36)}`,
    name: String(name || 'Ruta GPS').trim().slice(0, 40) || 'Ruta GPS',
    createdAt: createdAt || Date.now(),
    source: 'gps',
    points: pts,
    lengthM: Math.round(det.lengthM * 10) / 10,
    notes: det.notes,
    refs: det.notes.map(() => null),
    lastRun: null,
    bestRun: null,
  };
}
