// Modo copiloto: sigue la posición sobre un tramo grabado y canta las notas.
// Módulo puro (recibe posiciones con handleFix); la voz se inyecta.

import { resampleRoute, RouteProjector, SpeedEstimator, clamp } from './geo.js';
import { noteSpeech, noteLabel } from './curves.js';

export const COPILOT = {
  announceAtM: 90, // aviso previo: "izquierda 3 en 80 metros"
  nowOffsetM: 8, // "ahora" se dice un poco antes del inicio de la curva
  minPreM: 25, // si falta menos que esto, no hay aviso previo
  chainGapM: 12, // espera tras el "ahora" anterior antes de avisar la siguiente nota
  offRouteM: 45, // más lejos que esto de la ruta = fuera de ruta
  offRouteEveryMs: 12000,
  tooFastRangeM: 160, // se compara la velocidad con esta anticipación
  tooFastFactor: 1.12,
  tooFastMarginKmh: 8,
  tooFastEveryMs: 7000,
  metaOffsetM: 15,
  nowShowMs: 2600,
};

export class CopilotEngine {
  constructor({ stage, voice = null, now = () => Date.now() }) {
    this.stage = stage;
    this.notes = stage.notes || [];
    this.refs = Array.isArray(stage.refs) ? stage.refs.slice() : [];
    this.voice = voice;
    this.startT = now();
    this.route = resampleRoute(stage.points, 5);
    this.projector = new RouteProjector(this.route);
    this.total = this.route ? this.route.total : stage.lengthM || 0;
    this.speed = new SpeedEstimator();
    this.s = 0;
    this.hasFix = false;
    this.next = 0;
    this.pre = new Set();
    this.passedAt = new Array(this.notes.length).fill(null);
    this.refsNew = new Array(this.notes.length).fill(null);
    this.tooFastAt = new Array(this.notes.length).fill(-1e9);
    this.justPassed = null;
    this.offRoute = false;
    this.offRouteSpokenAt = -1e9;
    this.alert = null;
    this.kmh = 0;
    this.maxKmh = 0;
    this.elapsedS = 0;
    this.finished = false;
    this.endedAt = null;
    this.lastFixAt = null;
    this.onUpdate = null;
    this.events = []; // registro para pruebas
  }

  _say(text, priority = 1, ttl = 6000) {
    this.events.push({ t: lastFixT(this) ?? this.startT + this.elapsedS * 1000, text, priority });
    if (this.voice) this.voice.speak(text, priority, ttl);
  }

  handleFix(fix) {
    if (this.finished || !this.route) return this.getState();
    const { lat, lon, t } = fix;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return this.getState();
    this.elapsedS = Math.max(this.elapsedS, (t - this.startT) / 1000);
    this.lastFixAt = t;

    const v = this.speed.add({ lat, lon, t: t / 1000, speed: fix.speed ?? null });
    this.kmh = v.kmh;
    if (this.kmh > this.maxKmh) this.maxKmh = this.kmh;

    // 1. Posición sobre la ruta.
    const m = this.hasFix
      ? this.projector.match(lat, lon, this.s)
      : this.projector.match(lat, lon, null);
    this.hasFix = true;
    if (m.dist > COPILOT.offRouteM) {
      if (!this.offRoute) this.offRoute = true;
      if (t - this.offRouteSpokenAt > COPILOT.offRouteEveryMs) {
        this.offRouteSpokenAt = t;
        this._say('fuera de ruta', 2, 4000);
        this.events.push({ t, text: '(alerta) fuera de ruta' });
      }
      this.alert = { type: 'offroute', text: 'Fuera de ruta', until: t + 3000 };
    } else {
      this.offRoute = false;
      if (m.s > this.s) this.s = m.s;
    }

    // 2. Notas: aviso previo, "ahora" y velocidad de paso.
    this._processNotes(t);

    // 3. ¿Demasiado rápido para la próxima curva?
    this._checkTooFast(t);

    // 4. ¿Llegamos al final?
    if (!this.finished && this.s >= Math.max(0, this.total - COPILOT.metaOffsetM)) {
      this.finished = true;
      this.endedAt = t;
      this._say('Meta', 2, 5000);
    }

    const state = this.getState(t);
    if (this.onUpdate) this.onUpdate(state);
    return state;
  }

  _processNotes(t) {
    while (this.next < this.notes.length) {
      const k = this.next;
      const note = this.notes[k];
      const nowLine = note.startS - COPILOT.nowOffsetM;

      // Aviso previo.
      if (!this.pre.has(k) && this.s >= note.startS - COPILOT.announceAtM && this.s < nowLine) {
        const rem = note.startS - this.s;
        let allowed = true;
        if (k > 0) {
          const prev = this.notes[k - 1];
          allowed = this.passedAt[k - 1] != null && this.s >= prev.startS + COPILOT.chainGapM;
        }
        if (allowed && rem >= COPILOT.minPreM) {
          this.pre.add(k);
          const meters = Math.max(10, Math.round(rem / 10) * 10);
          this._say(`${noteSpeech(note)} en ${meters} metros`, 1, 6000);
        }
      }

      // "Ahora".
      if (this.s >= nowLine) {
        const late = this.s - nowLine > 40;
        this.passedAt[k] = t;
        // Si el tramo arranca con un recto, no hace falta decir ni mostrar "ahora, recto".
        const silentStart = k === 0 && note.type === 'straight' && note.startS <= 10 && this.s < 25;
        if (!late && !silentStart) {
          this.justPassed = { k, at: t };
          if (this.pre.has(k)) this._say('ahora', 1, 4000);
          else this._say(`ahora, ${noteSpeech(note)}`, 1, 4000);
        }
        if (note.type === 'curve' && this.kmh > 3) {
          this.refsNew[k] = Math.round(this.kmh);
        }
        this.next++;
        continue;
      }
      break;
    }
  }

  _checkTooFast(t) {
    if (this.alert && this.alert.type === 'offroute' && t < this.alert.until) return;
    for (let k = Math.max(0, this.next - 1); k < this.notes.length; k++) {
      const note = this.notes[k];
      if (note.type !== 'curve') continue;
      const rem = note.startS - this.s;
      if (rem > COPILOT.tooFastRangeM) break;
      const prev = this.refs[k];
      if (!prev || prev < 15) break; // sin referencia: no hay con qué comparar
      const limit = prev * COPILOT.tooFastFactor + COPILOT.tooFastMarginKmh;
      if (rem > -COPILOT.nowOffsetM && this.kmh > limit && t - this.tooFastAt[k] > COPILOT.tooFastEveryMs) {
        this.tooFastAt[k] = t;
        this._say(`muy rápido para la ${noteSpeech(note)}, frena`, 2, 5000);
        this.alert = { type: 'toofast', text: '¡Muy rápido! Frena', until: t + 3500 };
      }
      break;
    }
  }

  getState(t = this.startT + this.elapsedS * 1000) {
    let nowNote = null;
    if (this.justPassed && t - this.justPassed.at <= COPILOT.nowShowMs) {
      nowNote = { note: this.notes[this.justPassed.k], index: this.justPassed.k };
    }
    const nextNote = this.next < this.notes.length ? this.notes[this.next] : null;
    let alert = null;
    if (this.alert && t < this.alert.until) alert = this.alert;
    return {
      s: this.s,
      total: this.total,
      progress: this.total > 0 ? clamp(this.s / this.total, 0, 1) : 0,
      kmh: this.kmh,
      elapsedS: this.elapsedS,
      nowNote,
      nextIndex: this.next,
      nextNote,
      nextDist: nextNote ? Math.max(0, nextNote.startS - this.s) : 0,
      remainingM: Math.max(0, this.total - this.s),
      offRoute: this.offRoute,
      alert,
      finished: this.finished,
    };
  }

  /** Resumen al terminar (por meta o por el botón). */
  summary(t = null) {
    const endT = t ?? this.endedAt ?? (this.lastFixAt != null ? Math.max(this.lastFixAt, this.startT + this.elapsedS * 1000) : null);
    const dur = endT != null ? Math.max(0, (endT - this.startT) / 1000) : this.elapsedS;
    return {
      mode: 'copilot',
      stageId: this.stage.id,
      stageName: this.stage.name,
      date: Date.now(),
      durationS: dur,
      distanceM: this.s,
      maxKmh: Math.round(this.maxKmh),
      avgKmh: dur > 1 ? Math.round((this.s / dur) * 3.6) : 0,
      curvesPassed: this.passedAt.filter((x, i) => x != null && this.notes[i].type === 'curve').length,
      curveCount: this.notes.filter((n) => n.type === 'curve').length,
      curveSpeeds: this.refsNew,
      finishedAtMeta: this.finished,
      endedAt: endT,
    };
  }

  /** Velocidades por nota para guardar como referencia de la próxima pasada. */
  mergedRefs() {
    return this.notes.map((n, i) =>
      n.type === 'curve' ? this.refsNew[i] ?? this.refs[i] ?? null : null
    );
  }
}

function lastFixT(engine) {
  return engine.lastFixAt;
}

export { noteLabel };
