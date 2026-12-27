// Grabación de un tramo: guarda un punto cada pocos metros.
// Módulo puro: recibe datos GPS y decide cuáles guardar.

import { haversine } from './geo.js';

export const REC = {
  minStepM: 4.5, // distancia mínima entre puntos guardados (≈ cada 5 m)
  maxAccM: 35, // precisión aceptable (metros)
  firstAccM: 70, // precisión aceptable para el primer punto
  maxSpeedMps: 75, // salto imposible
};

export class Recorder {
  constructor() {
    this.points = [];
    this.distanceM = 0;
    this.startT = null;
    this.lastT = null;
    this.lastAcc = null;
    this.rejected = 0;
  }

  /**
   * @param {{lat:number, lon:number, t:number, acc?:number|null}} fix  t en ms
   * @returns {boolean} true si el punto se guardó
   */
  addFix(fix) {
    const { lat, lon, t } = fix;
    const acc = Number.isFinite(fix.acc) ? fix.acc : null;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(t)) return false;

    if (this.points.length === 0) {
      if (acc != null && acc > REC.firstAccM) {
        this.rejected++;
        return false;
      }
      this.points.push({ lat, lon, t, acc });
      this.startT = t;
      this.lastT = t;
      this.lastAcc = acc;
      return true;
    }

    const last = this.points[this.points.length - 1];
    const d = haversine(last.lat, last.lon, lat, lon);
    const dt = Math.max(0.001, (t - this.lastT) / 1000);
    if (acc != null && acc > REC.maxAccM) {
      this.rejected++;
      this.lastT = t;
      return false;
    }
    if (d < REC.minStepM || d / dt > REC.maxSpeedMps) {
      this.rejected++;
      this.lastT = t;
      return false;
    }
    this.points.push({ lat, lon, t, acc });
    this.distanceM += d;
    this.lastT = t;
    this.lastAcc = acc;
    return true;
  }

  stats(nowT) {
    const t = nowT ?? this.lastT ?? Date.now();
    return {
      points: this.points.length,
      distanceM: this.distanceM,
      elapsedS: this.startT != null ? Math.max(0, (t - this.startT) / 1000) : 0,
      accuracyM: this.lastAcc,
      lastFixT: this.lastT,
    };
  }
}
