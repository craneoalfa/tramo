// Recorridos sintéticos para las pruebas y la calibración.
import { makeProjection } from '../public/js/geo.js';

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Crea un recorrido sintético por segmentos: rectos y curvas. */
export function makeRoute(segments, { step = 4, noise = 0, seed = 7 } = {}) {
  const rand = mulberry32(seed);
  const gauss = () => {
    let u = 0;
    let v = 0;
    while (u === 0) u = rand();
    while (v === 0) v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const proj = makeProjection(4.65, -74.08);
  const segLen = (g) => (g.type === 'straight' ? g.len : (g.radius * g.angle * Math.PI) / 180);
  const fine = 0.5;
  const finePath = [{ x: 0, y: 0, s: 0, h: 0 }];
  const samples = []; // sin ruido: {x, y, s}
  let x = 0;
  let y = 0;
  let h = 0;
  let s = 0;
  let segIdx = 0;
  let segDone = 0;
  let nextSample = 0;
  while (segIdx < segments.length) {
    const g = segments[segIdx];
    if (s >= nextSample - 1e-9) {
      samples.push({ x, y, s });
      nextSample += step;
    }
    if (g.type === 'curve') h += (g.dir === 'left' ? 1 : -1) * (fine / g.radius);
    x += Math.cos(h) * fine;
    y += Math.sin(h) * fine;
    s += fine;
    segDone += fine;
    finePath.push({ x, y, s, h });
    if (segDone >= segLen(g) - 1e-9) {
      segIdx++;
      segDone = 0;
    }
  }
  samples.push({ x, y, s });
  const points = samples.map((p) => {
    const [lat, lon] = proj.toLatLon(p.x + gauss() * noise, p.y + gauss() * noise);
    return { lat, lon };
  });
  const pointAt = (dist) => {
    const i = Math.max(0, Math.min(finePath.length - 1, Math.round(dist / fine)));
    const p = finePath[i];
    return proj.toLatLon(p.x, p.y);
  };
  return { points, pointAt, total: s, proj };
}

