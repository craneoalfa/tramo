// Detección de curvas y notas de rally a partir de la forma del recorrido.
//
// Idea: se remuestrea la ruta cada 5 m, se suaviza la posición, se calcula
// el rumbo por regresión lineal y luego cuánto gira el rumbo por metro
// (curvatura). Se agrupan los tramos donde la curvatura pasa un umbral:
// cada grupo es una curva. Su dirección es el signo del giro, su radio es
// largo / ángulo y el grado sale del radio (1 = cerrada, 6 = suave).
// Los huecos largos entre curvas se marcan como "recto".
//
// Módulo puro (sin navegador) para poder probarlo con Node.

import { resampleRoute, wrapDeg } from './geo.js';

const DEG = 180 / Math.PI;

export const TUNING = {
  step: 5, // m entre puntos de la ruta
  posSmooth: 20, // m: radio del suavizado de posición (gaussiano)
  headHalf: 22, // m a cada lado para estimar el rumbo
  kappaHalf: 18, // m a cada lado para estimar la curvatura
  smoothHalf: 20, // m a cada lado para suavizar la curvatura
  kappaMin: 0.2, // grados por metro (radio menor a ~285 m)
  minAngle: 24, // giro total mínimo para llamarlo curva
  minLen: 25, // m mínimo de zona curva
  mergeGap: 20, // m de huecos que se unen dentro de una misma curva
  mergeSameSign: 35, // m de huecos que se unen si el giro va hacia el mismo lado
  minStraight: 90, // m mínimo para marcar un "recto"
  radiusScale: 0.84, // corrección por el suavizado (ver pruebas)
  // radio máximo (m) para grado 1..5; más = 6. Calibrados con las pruebas.
  gradeRadii: [45, 56, 69, 92, 124],
};

/** Grado de rally según el radio de la curva. 1 = cerrada, 6 = suave. */
export function gradeForRadius(radius) {
  const gr = TUNING.gradeRadii;
  for (let i = 0; i < gr.length; i++) {
    if (radius <= gr[i]) return i + 1;
  }
  return 6;
}

export function dirWord(dir) {
  return dir === 'left' ? 'izquierda' : 'derecha';
}

/** Texto corto para la pantalla: "Izquierda 3", "Derecha 1", "Recto". */
export function noteLabel(note) {
  if (note.type === 'straight') return 'Recto';
  const d = note.dir === 'left' ? 'Izquierda' : 'Derecha';
  return `${d} ${note.grade}`;
}

/** Texto para la voz: "izquierda 3", "recto". */
export function noteSpeech(note) {
  return note.type === 'straight' ? 'recto' : `${dirWord(note.dir)} ${note.grade}`;
}

function smoothGaussian(arr, half, sigma) {
  const n = arr.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let wsum = 0;
    for (let k = -half; k <= half; k++) {
      const j = i + k;
      if (j < 0 || j >= n) continue;
      const w = Math.exp(-(k * k) / (2 * sigma * sigma));
      sum += arr[j] * w;
      wsum += w;
    }
    out[i] = sum / wsum;
  }
  return out;
}

/**
 * Detecta curvas y rectos.
 * @param {Array<{lat:number, lon:number}>|Array<[number, number]>} points
 * @returns {{notes: Array, lengthM: number, curveCount: number, route: object}|null}
 */
export function detectNotes(points) {
  const T = TUNING;
  const route = resampleRoute(points, T.step);
  if (!route) return null;
  const { xs, ys, s, total, step } = route;
  const n = xs.length;
  if (n < 5) return { notes: [], lengthM: total, curveCount: 0, route };

  // 1. Suavizar la posición (kernel gaussiano; un círculo sigue siendo círculo).
  const ps = Math.max(1, Math.round(T.posSmooth / step));
  const sx = smoothGaussian(xs, ps, ps / 2);
  const sy = smoothGaussian(ys, ps, ps / 2);

  // 2. Rumbo en cada punto por regresión lineal sobre ±headHalf.
  const hb = Math.max(1, Math.round(T.headHalf / step));
  const theta = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - hb);
    const b = Math.min(n - 1, i + hb);
    let sk = 0;
    let sx0 = 0;
    let sy0 = 0;
    let skk = 0;
    let skx = 0;
    let sky = 0;
    let cnt = 0;
    for (let j = a; j <= b; j++) {
      const k = s[j] - s[i];
      sk += k;
      sx0 += sx[j];
      sy0 += sy[j];
      skk += k * k;
      skx += k * sx[j];
      sky += k * sy[j];
      cnt++;
    }
    const den = cnt * skk - sk * sk;
    const bx = den !== 0 ? (cnt * skx - sk * sx0) / den : 1;
    const by = den !== 0 ? (cnt * sky - sk * sy0) / den : 0;
    theta[i] = Math.atan2(by, bx);
  }

  // 3. Curvatura (grados por metro) y suavizado.
  const kh = Math.max(1, Math.round(T.kappaHalf / step));
  const kappa = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - kh);
    const b = Math.min(n - 1, i + kh);
    const ds = s[b] - s[a];
    if (ds > 0) kappa[i] = wrapDeg((theta[b] - theta[a]) * DEG) / ds;
  }
  const sh = Math.max(1, Math.round(T.smoothHalf / step));
  const ksm = smoothGaussian(kappa, sh, sh / 2);

  // 4. Zonas candidatas: |curvatura| mayor al umbral. Se unen huecos cortos
  // solo si el giro sigue hacia el mismo lado (una ese son dos curvas).
  const mergeSamples = Math.round(T.mergeGap / step);
  let zones = [];
  let cur = null;
  let lastHit = -1;
  for (let i = 0; i < n; i++) {
    const k = ksm[i];
    if (Math.abs(k) >= T.kappaMin) {
      const sg = k > 0 ? 1 : -1;
      if (cur && sg !== cur.sign) {
        zones.push({ a: cur.a, b: lastHit });
        cur = null;
      }
      if (!cur) cur = { a: i, sign: sg };
      lastHit = i;
    } else if (cur && i - lastHit > mergeSamples) {
      zones.push({ a: cur.a, b: lastHit });
      cur = null;
    }
  }
  if (cur) zones.push({ a: cur.a, b: lastHit });

  // 4b. Unir zonas del mismo lado separadas por un hueco corto (una curva
  // larga y suave que el ruido parte en dos).
  const signOf = (z) => {
    let sum = 0;
    for (let i = z.a; i <= z.b; i++) sum += ksm[i];
    return sum >= 0 ? 1 : -1;
  };
  const merged = [];
  for (const z of zones) {
    const prev = merged[merged.length - 1];
    if (prev && signOf(prev) === signOf(z) && s[z.a] - s[prev.b] <= T.mergeSameSign) {
      prev.b = z.b;
    } else {
      merged.push({ ...z });
    }
  }
  zones = merged;

  // 5. Convertir zonas en curvas con dirección, grado y radio.
  const curves = [];
  let lastEnd = -1e9;
  for (const z of zones) {
    let a = z.a;
    let b = z.b;
    while (a < b && Math.abs(ksm[a]) < T.kappaMin) a++;
    while (b > a && Math.abs(ksm[b]) < T.kappaMin) b--;
    const len = s[b] - s[a];
    if (len < T.minLen) continue;
    // Ángulo total girado = integral de la curvatura en la zona.
    let angle = 0;
    for (let i = a; i <= b; i++) angle += ksm[i] * step;
    const absAngle = Math.abs(angle);
    if (absAngle < T.minAngle) continue;
    if (s[a] - lastEnd < 8) continue; // no repetir la misma curva
    const radius = (len / (absAngle / DEG)) * T.radiusScale;
    curves.push({
      type: 'curve',
      dir: angle > 0 ? 'left' : 'right',
      grade: gradeForRadius(radius),
      startS: s[a],
      endS: s[b],
      length: len,
      angle: absAngle,
      radius,
    });
    lastEnd = s[b];
  }

  // 6. Notas finales: curvas + rectos largos (antes, entre y después).
  const notes = [];
  for (let i = 0; i <= curves.length; i++) {
    const prevEnd = i === 0 ? 0 : curves[i - 1].endS;
    const nextStart = i === curves.length ? total : curves[i].startS;
    const gapLen = nextStart - prevEnd;
    if (gapLen >= T.minStraight) {
      notes.push({ type: 'straight', startS: prevEnd, endS: nextStart, length: gapLen });
    }
    if (i < curves.length) notes.push(curves[i]);
  }

  return { notes, lengthM: total, curveCount: curves.length, route };
}
