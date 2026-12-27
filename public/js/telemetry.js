// Modo telemetría: velocidad, fuerzas G, aceleraciones y frenadas fuertes.
// Módulo puro: recibe datos GPS y del acelerómetro; la voz se inyecta.

import { resampleRoute, RouteProjector, SpeedEstimator, clamp, haversine } from './geo.js';
import { noteSpeech, detectNotes } from './curves.js';

export const TELE = {
  brakeOn: -3.0, // m/s² para contar una frenada fuerte (≈ -0.31 g)
  brakeOff: -1.2, // histéresis
  brakeMinKmh: 15,
  brakeEveryMs: 2500,
  accelOn: 2.6, // m/s² para contar una acelerada fuerte
  accelOff: 1.0,
  accelMinKmh: 8,
  accelEveryMs: 2500,
  nowOffsetM: 8,
  tooFastRangeM: 160,
  tooFastFactor: 1.12,
  tooFastMarginKmh: 8,
  tooFastEveryMs: 7000,
  bannerMs: 2600,
  trackStepM: 4,
};

const G0 = 9.80665;

export class TelemetryEngine {
  constructor({ stage = null, voice = null, now = () => Date.now() }) {
    this.stage = stage;
    this.notes = stage && stage.notes ? stage.notes : [];
    this.refs = stage && Array.isArray(stage.refs) ? stage.refs.slice() : [];
    this.voice = voice;
    this.startT = now();
    this.speed = new SpeedEstimator();
    this.route = stage ? resampleRoute(stage.points, 5) : null;
    this.projector = this.route ? new RouteProjector(this.route) : null;
    this.total = this.route ? this.route.total : 0;
    this.s = 0;
    this.hasFix = false;
    this.offRoute = false;
    this.next = 0;
    this.refsNew = new Array(this.notes.length).fill(null);
    this.tooFastAt = new Array(this.notes.length).fill(-1e9);

    this.kmh = 0;
    this.maxKmh = 0;
    this.elapsedS = 0;
    this.hardBrakes = 0;
    this.hardAccels = 0;
    this.braking = false;
    this.accelerating = false;
    this.lastBrakeAt = -1e9;
    this.lastAccelAt = -1e9;

    this.g = null; // magnitud del acelerómetro (g), suavizada
    this.gShown = null; // valor que se muestra (acelerómetro o GPS)
    this.gPeak = 0;
    this.gEvents = 0;
    this.gAt = null;

    this.banner = null;
    this.finished = false;
    this.endedAt = null;
    this.lastFixAt = null;
    this.onUpdate = null;

    this.track = []; // para detectar curvas en modo libre
    this.lastTrackLatLon = null;
    this.detectedNotes = null;
  }

  _say(text, priority = 1, ttl = 5000, t = null) {
    if (this.voice) this.voice.speak(text, priority, ttl);
  }

  /** Fuerza G medida por el acelerómetro (magnitud, en g). */
  handleG(g) {
    if (!Number.isFinite(g) || g < 0) return;
    this.gEvents++;
    this.gAt = Date.now();
    const lim = clamp(g, 0, 6);
    this.g = this.g == null ? lim : this.g + 0.2 * (lim - this.g);
    this._updateGShown();
    if (this.onUpdate) this.onUpdate(this.getState());
  }

  _updateGShown() {
    const gAcc = this.g ?? 0;
    const gGps = Math.abs(this.speed.accel ?? 0) / G0;
    const now = Math.max(gAcc, gGps);
    this.gShown = this.gShown == null ? now : this.gShown + 0.22 * (now - this.gShown);
    if (this.gShown > this.gPeak) this.gPeak = this.gShown;
  }

  handleFix(fix) {
    if (this.finished) return this.getState();
    const { lat, lon, t } = fix;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return this.getState();
    this.elapsedS = Math.max(this.elapsedS, (t - this.startT) / 1000);
    this.lastFixAt = t;

    const v = this.speed.add({ lat, lon, t: t / 1000, speed: fix.speed ?? null });
    this.kmh = v.kmh;
    if (this.kmh > this.maxKmh) this.maxKmh = this.kmh;
    this._updateGShown();

    // Aceleraciones y frenadas fuertes (según el cambio de velocidad).
    const a = v.accel;
    if (a != null) {
      if (
        !this.braking &&
        a <= TELE.brakeOn &&
        this.kmh >= TELE.brakeMinKmh &&
        t - this.lastBrakeAt > TELE.brakeEveryMs
      ) {
        this.braking = true;
        this.lastBrakeAt = t;
        this.hardBrakes++;
        this.banner = { type: 'brake', text: '¡Frenada fuerte!', until: t + TELE.bannerMs };
        this._say('frenada fuerte', 2, 4000, t);
      } else if (this.braking && (a > TELE.brakeOff || this.kmh < 5)) {
        this.braking = false;
      }

      if (
        !this.accelerating &&
        a >= TELE.accelOn &&
        this.kmh >= TELE.accelMinKmh &&
        t - this.lastAccelAt > TELE.accelEveryMs
      ) {
        this.accelerating = true;
        this.lastAccelAt = t;
        this.hardAccels++;
        this.banner = { type: 'accel', text: 'Aceleración fuerte', until: t + 1800 };
      } else if (this.accelerating && (a < TELE.accelOff || this.kmh < 3)) {
        this.accelerating = false;
      }
    }

    // Tramo (si hay uno): posición, curvas y comparación de velocidad.
    if (this.projector) {
      const m = this.hasFix
        ? this.projector.match(lat, lon, this.s, { back: 35, ahead: 260 })
        : this.projector.match(lat, lon, null);
      this.hasFix = true;
      if (m.dist > 60) {
        this.offRoute = true;
      } else {
        this.offRoute = false;
        if (m.s > this.s) this.s = m.s;
        this._processCurves(t);
      }
    } else {
      // Modo libre: guardar puntos para detectar las curvas al final.
      if (!this.lastTrackLatLon) {
        this.lastTrackLatLon = { lat, lon };
        this.track.push({ lat, lon });
      } else if (haversine(this.lastTrackLatLon.lat, this.lastTrackLatLon.lon, lat, lon) >= TELE.trackStepM) {
        this.lastTrackLatLon = { lat, lon };
        this.track.push({ lat, lon });
      }
    }

    const state = this.getState(t);
    if (this.onUpdate) this.onUpdate(state);
    return state;
  }

  _processCurves(t) {
    while (this.next < this.notes.length && this.s >= this.notes[this.next].startS - TELE.nowOffsetM) {
      const note = this.notes[this.next];
      if (note.type === 'curve' && this.kmh > 3) this.refsNew[this.next] = Math.round(this.kmh);
      this.next++;
    }
    for (let k = Math.max(0, this.next - 1); k < this.notes.length; k++) {
      const note = this.notes[k];
      if (note.type !== 'curve') continue;
      const rem = note.startS - this.s;
      if (rem > TELE.tooFastRangeM) break;
      const prev = this.refs[k];
      if (!prev || prev < 15) break;
      const limit = prev * TELE.tooFastFactor + TELE.tooFastMarginKmh;
      if (rem > 0 && this.kmh > limit && t - this.tooFastAt[k] > TELE.tooFastEveryMs) {
        this.tooFastAt[k] = t;
        this._say(`muy rápido para la ${noteSpeech(note)}, frena`, 2, 5000, t);
        this.banner = { type: 'toofast', text: '¡Muy rápido! Frena', until: t + 3500 };
      }
      break;
    }
  }

  getState(t = this.startT + this.elapsedS * 1000) {
    let banner = this.banner && t < this.banner.until ? this.banner : null;
    let nextNote = null;
    let nextDist = 0;
    if (this.projector && this.next < this.notes.length) {
      nextNote = this.notes[this.next];
      nextDist = Math.max(0, nextNote.startS - this.s);
    }
    return {
      kmh: this.kmh,
      g: this.gShown ?? 0,
      gAcc: this.g,
      gPeak: this.gPeak,
      elapsedS: this.elapsedS,
      distanceM: this.speed.odo,
      hardBrakes: this.hardBrakes,
      hardAccels: this.hardAccels,
      banner,
      nextNote,
      nextDist,
      hasStage: !!this.projector,
      progress: this.total > 0 ? clamp(this.s / this.total, 0, 1) : 0,
      remainingM: this.projector ? Math.max(0, this.total - this.s) : 0,
      finished: this.finished,
    };
  }

  finish(t = null) {
    const endT = t ?? this.lastFixAt ?? this.startT + this.elapsedS * 1000;
    if (this.finished) return this.summaryCache;
    this.finished = true;
    this.endedAt = endT;
    const dur = Math.max(0, (endT - this.startT) / 1000);
    let curveCount = this.notes.filter((n) => n.type === 'curve').length;
    let curveSpeeds = this.refsNew;
    if (!this.projector) {
      const det = this.track.length >= 3 ? detectNotes(this.track) : null;
      this.detectedNotes = det ? det.notes : [];
      curveCount = det ? det.curveCount : 0;
      curveSpeeds = det ? det.notes.map((n) => (n.type === 'curve' ? null : null)) : [];
    }
    const dist = this.speed.odo;
    this.summaryCache = {
      mode: 'telemetry',
      stageId: this.stage ? this.stage.id : null,
      stageName: this.stage ? this.stage.name : null,
      date: Date.now(),
      durationS: dur,
      distanceM: dist,
      maxKmh: Math.round(this.maxKmh),
      avgKmh: dur > 1 ? Math.round((dist / dur) * 3.6) : 0,
      hardBrakes: this.hardBrakes,
      hardAccels: this.hardAccels,
      gPeak: Math.round(this.gPeak * 10) / 10,
      curveCount,
      curveSpeeds,
      notes: this.projector ? this.notes : this.detectedNotes || [],
      finishedAtMeta: false,
      endedAt: endT,
      gpsElapsedS: this.elapsedS,
    };
    return this.summaryCache;
  }

  /** Velocidades por nota para guardar como referencia (solo si hay tramo). */
  mergedRefs() {
    if (!this.projector) return null;
    return this.notes.map((n, i) =>
      n.type === 'curve' ? this.refsNew[i] ?? this.refs[i] ?? null : null
    );
  }
}
