// Geometría, emparejamiento con la ruta y estimación de velocidad.
// Todo en metros y segundos; sin dependencias del navegador.

const RAD = Math.PI / 180;
const EARTH_R = 6371008.8;
const M_LAT = 110540;
const M_LON_EQ = 111320;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Distancia en metros entre dos coordenadas (haversine). */
export function haversine(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Proyección local plana alrededor de un punto. x = este, y = norte. */
export function makeProjection(lat0, lon0) {
  const kx = Math.cos(lat0 * RAD) * M_LON_EQ;
  return {
    toXY(lat, lon) {
      return [(lon - lon0) * kx, (lat - lat0) * M_LAT];
    },
    toLatLon(x, y) {
      return [lat0 + y / M_LAT, lon0 + x / kx];
    },
  };
}

/** Ángulo (grados) con signo en (-180, 180]. */
export function wrapDeg(a) {
  a = ((a + 180) % 360 + 360) % 360 - 180;
  return a;
}

/**
 * Convierte los puntos GPS en una polilínea uniforme (cada `step` metros).
 * Acepta puntos {lat, lon} o [lat, lon]. Devuelve coordenadas locales y
 * coordenadas geográficas remuestreadas, más la distancia acumulada.
 */
export function resampleRoute(points, step = 5) {
  const raw = [];
  for (const p of points) {
    const lat = Array.isArray(p) ? p[0] : p.lat;
    const lon = Array.isArray(p) ? p[1] : p.lon;
    if (Number.isFinite(lat) && Number.isFinite(lon)) raw.push([lat, lon]);
  }
  if (raw.length < 2) return null;
  const proj = makeProjection(raw[0][0], raw[0][1]);
  const rxy = raw.map(([lat, lon]) => proj.toXY(lat, lon));
  const rs = [0];
  for (let i = 1; i < raw.length; i++) {
    rs.push(rs[i - 1] + haversine(raw[i - 1][0], raw[i - 1][1], raw[i][0], raw[i][1]));
  }
  const total = rs[rs.length - 1];
  if (!(total > 1)) return null;

  const xs = [];
  const ys = [];
  const lats = [];
  const lons = [];
  const s = [];
  let seg = 0;
  for (let d = 0; d < total - step * 0.5; d += step) {
    while (seg < raw.length - 2 && rs[seg + 1] < d) seg++;
    const span = rs[seg + 1] - rs[seg];
    const t = span > 0 ? clamp((d - rs[seg]) / span, 0, 1) : 0;
    xs.push(rxy[seg][0] + (rxy[seg + 1][0] - rxy[seg][0]) * t);
    ys.push(rxy[seg][1] + (rxy[seg + 1][1] - rxy[seg][1]) * t);
    lats.push(raw[seg][0] + (raw[seg + 1][0] - raw[seg][0]) * t);
    lons.push(raw[seg][1] + (raw[seg + 1][1] - raw[seg][1]) * t);
    s.push(d);
  }
  // Último punto (el final exacto de la ruta).
  xs.push(rxy[raw.length - 1][0]);
  ys.push(rxy[raw.length - 1][1]);
  lats.push(raw[raw.length - 1][0]);
  lons.push(raw[raw.length - 1][1]);
  s.push(total);

  return { proj, xs, ys, lats, lons, s, step, total };
}

/**
 * Empareja una posición GPS con la ruta grabada y devuelve la distancia
 * recorrida sobre ella (s) y la distancia lateral a la ruta.
 */
export class RouteProjector {
  constructor(route) {
    this.route = route;
  }

  match(lat, lon, hintS = null, { back = 35, ahead = 240 } = {}) {
    const r = this.route;
    const n = r.xs.length;
    if (n < 2) return { s: 0, dist: Infinity };
    const [x, y] = r.proj.toXY(lat, lon);
    let i0 = 0;
    let i1 = n - 2;
    if (hintS != null) {
      i0 = clamp(Math.floor((hintS - back) / r.step), 0, n - 2);
      // Se permite un poco más de avance si el GPS salta (túneles, señal débil).
      i1 = clamp(Math.ceil((hintS + ahead) / r.step), 0, n - 2);
    }
    let bestDist2 = Infinity;
    let bestS = 0;
    for (let i = i0; i <= i1; i++) {
      const ax = r.xs[i];
      const ay = r.ys[i];
      const dx = r.xs[i + 1] - ax;
      const dy = r.ys[i + 1] - ay;
      const len2 = dx * dx + dy * dy;
      let t = len2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / len2 : 0;
      t = clamp(t, 0, 1);
      const px = ax + dx * t;
      const py = ay + dy * t;
      const d2 = (x - px) * (x - px) + (y - py) * (y - py);
      if (d2 < bestDist2) {
        bestDist2 = d2;
        bestS = r.s[i] + (r.s[i + 1] - r.s[i]) * t;
      }
    }
    return { s: bestS, dist: Math.sqrt(bestDist2) };
  }
}

/**
 * Velocidad y aceleración a partir de los datos del GPS.
 * Usa la velocidad que reporta el GPS cuando existe; si no, la calcula
 * con la distancia entre puntos. La aceleración sale de una regresión
 * lineal de la velocidad en los últimos segundos.
 */
export class SpeedEstimator {
  constructor() {
    this.odo = 0;
    this.last = null; // {lat, lon, t}
    this.odoHist = []; // {t, odo}
    this.rawHist = []; // {t, raw}
    this.smooth = 0;
    this.hasSmooth = false;
    this.kmh = 0;
    this.accel = null; // m/s²
  }

  add({ lat, lon, t, speed = null }) {
    let d = 0;
    let dt = 0;
    if (this.last) {
      dt = t - this.last.t;
      if (dt > 0) {
        d = haversine(this.last.lat, this.last.lon, lat, lon);
        if (d / dt > 75) d = 0; // salto imposible del GPS
        if (d >= 1.5) this.odo += d;
        this.last = { lat, lon, t };
      }
    } else {
      this.last = { lat, lon, t };
    }
    this.odoHist.push({ t, odo: this.odo });
    while (this.odoHist.length > 2 && t - this.odoHist[0].t > 4) this.odoHist.shift();

    // Velocidad derivada de la distancia (m/s) en una ventana de ~1 s.
    let derived = null;
    if (this.odoHist.length >= 2) {
      let old = null;
      let prev = null;
      for (const h of this.odoHist) {
        const age = t - h.t;
        if (age >= 0.2 && age <= 1.4) {
          old = h;
          break;
        }
        if (age >= 0.2) prev = h;
      }
      // Si el GPS se demora más de 1,4 s entre puntos, se usa el anterior.
      if (!old && prev && t - prev.t <= 6) old = prev;
      if (old) {
        derived = (this.odo - old.odo) / (t - old.t);
        if (derived < 1.4) derived = 0; // ruido del GPS quieto
      }
    }

    const gps = Number.isFinite(speed) && speed >= 0 ? speed : null;
    let raw;
    if (gps != null && !(gps < 1 && derived != null && derived > 1.5)) raw = gps;
    else if (derived != null) raw = derived;
    else raw = this.hasSmooth ? this.smooth : 0;
    raw = clamp(raw, 0, 75);

    // Suavizado: sube rápido, baja rápido (para que el número no baile).
    if (!this.hasSmooth) {
      this.smooth = raw;
      this.hasSmooth = true;
    } else if (raw === 0) {
      this.smooth *= 0.4;
      if (this.smooth < 0.35) this.smooth = 0;
    } else {
      this.smooth += 0.55 * (raw - this.smooth);
    }
    this.kmh = this.smooth * 3.6;

    this.rawHist.push({ t, raw: gps != null ? gps : raw });
    while (this.rawHist.length > 2 && t - this.rawHist[0].t > 4) this.rawHist.shift();
    this.accel = this._slope(t);

    return { mps: this.smooth, kmh: this.kmh, accel: this.accel, odo: this.odo };
  }

  _slope(t) {
    const pts = this.rawHist.filter((p) => t - p.t <= 2.2);
    if (pts.length < 3) return null;
    const span = pts[pts.length - 1].t - pts[0].t;
    if (span < 0.9) return null;
    let mt = 0;
    let mv = 0;
    for (const p of pts) {
      mt += p.t - t;
      mv += p.raw;
    }
    mt /= pts.length;
    mv /= pts.length;
    let num = 0;
    let den = 0;
    for (const p of pts) {
      const dt = p.t - t - mt;
      num += dt * (p.raw - mv);
      den += dt * dt;
    }
    if (den <= 0) return null;
    return clamp(num / den, -12, 12);
  }
}

/** Grados entre dos coordenadas (para dibujar flechas). */
export function bearing(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * RAD;
  const p2 = lat2 * RAD;
  const dl = (lon2 - lon1) * RAD;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
