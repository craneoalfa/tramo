// Pruebas de los mapas: cuentas de teselas, plan de descarga sin conexión,
// simplificación del trazo con el dedo y detección de curvas en rutas dibujadas.
// Ejecutar: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  lonToTileX,
  latToTileY,
  tileXToLon,
  tileYToLat,
  metersPerPixel,
  bboxOf,
  padBBox,
  tileRangeForBBox,
  planPack,
  packSignature,
  pathLengthM,
  dropClosePoints,
  simplifyDrawn,
  PACK,
  MAP_TILE,
} from '../public/js/tiles.js';
import { detectNotes } from '../public/js/curves.js';
import { makeRoute } from './helpers.mjs';

const BOGOTA = { lat: 4.65, lon: -74.08 };

test('teselas: ida y vuelta entre coordenadas y tesela', () => {
  for (const z of [13, 14, 15, 16, 17]) {
    // coordenada → tesela → coordenada (mismo punto)
    const x = lonToTileX(BOGOTA.lon, z);
    const y = latToTileY(BOGOTA.lat, z);
    assert.ok(Math.abs(tileXToLon(x, z) - BOGOTA.lon) < 1e-9, `lon z${z}`);
    assert.ok(Math.abs(tileYToLat(y, z) - BOGOTA.lat) < 1e-9, `lat z${z}`);
    // tesela (con fracción) → coordenada → tesela
    const tx = Math.floor(x) + 0.37;
    const ty = Math.floor(y) + 0.61;
    assert.ok(Math.abs(lonToTileX(tileXToLon(tx, z), z) - tx) < 1e-9, `x z${z}`);
    assert.ok(Math.abs(latToTileY(tileYToLat(ty, z), z) - ty) < 1e-9, `y z${z}`);
    // una tesela mide 360/2^z grados de longitud
    assert.ok(Math.abs(tileXToLon(Math.floor(x) + 1, z) - tileXToLon(Math.floor(x), z) - 360 / 2 ** z) < 1e-9);
  }
  // El norte queda arriba: y crece hacia el sur.
  assert.ok(latToTileY(4.7, 15) < latToTileY(4.6, 15));
});

test('teselas: metros por píxel', () => {
  const m16 = metersPerPixel(4.65, 16);
  assert.ok(m16 > 2.2 && m16 < 2.5, `m/px z16: ${m16}`);
  const m14 = metersPerPixel(4.65, 14);
  assert.ok(Math.abs(m14 / m16 - 4) < 1e-9);
});

test('teselas: el recuadro cubre la ruta con margen', () => {
  const pts = [
    { lat: 4.65, lon: -74.08 },
    { lat: 4.66, lon: -74.07 },
  ];
  const bb = bboxOf(pts);
  assert.equal(bb.minLat, 4.65);
  assert.equal(bb.maxLon, -74.07);
  const padded = padBBox(bb, 250);
  assert.ok(padded.minLat < bb.minLat && padded.maxLat > bb.maxLat);
  assert.ok(padded.minLon < bb.minLon && padded.maxLon > bb.maxLon);
  // Unos 250 m por lado (0,00226 grados de latitud).
  assert.ok(Math.abs((bb.minLat - padded.minLat) - 250 / 110540) < 1e-9);

  const r = tileRangeForBBox(padded, 15);
  assert.ok(r.x0 <= r.x1 && r.y0 <= r.y1);
  // Las dos esquinas de la ruta caen dentro de las piezas del recuadro.
  const c = [Math.floor(lonToTileX(-74.08, 15)), Math.floor(latToTileY(4.65, 15))];
  assert.ok(c[0] >= r.x0 && c[0] <= r.x1 && c[1] >= r.y0 && c[1] <= r.y1);
  const c2 = [Math.floor(lonToTileX(-74.07, 15)), Math.floor(latToTileY(4.66, 15))];
  assert.ok(c2[0] >= r.x0 && c2[0] <= r.x1 && c2[1] >= r.y0 && c2[1] <= r.y1);
});

test('plan sin conexión: ruta de ~1 km → zona pequeña con 4 niveles', () => {
  const route = makeRoute(
    [
      { type: 'straight', len: 400 },
      { type: 'curve', dir: 'left', radius: 45, angle: 90 },
      { type: 'straight', len: 400 },
    ],
    { step: 10 }
  );
  const plan = planPack(route.points);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.zooms, PACK.zooms);
  assert.equal(plan.reduced, false);
  assert.ok(plan.count <= PACK.maxTiles, `piezas ${plan.count}`);
  assert.ok(plan.count >= 8 && plan.count <= 80, `piezas ${plan.count}`);
  assert.equal(plan.estBytes, plan.count * PACK.avgBytes);
  // cada pieza está en el rango de su nivel y no se repite
  const keys = new Set();
  for (const t of plan.tiles) {
    assert.ok(plan.zooms.includes(t.z));
    const n = 2 ** t.z;
    assert.ok(t.x >= 0 && t.x < n && t.y >= 0 && t.y < n);
    assert.equal(t.k, `${t.z}/${t.x}/${t.y}`);
    assert.ok(!keys.has(t.k), `repetida ${t.k}`);
    keys.add(t.k);
  }
  // el recuadro incluye la ruta completa
  const bb = bboxOf(route.points);
  assert.ok(plan.bbox.minLat < bb.minLat && plan.bbox.maxLat > bb.maxLat);
});

test('plan sin conexión: ruta larga → quita detalle o avisa que no cabe', () => {
  // ~20 km de recta: cabe con menos detalle
  const long1 = makeRoute([{ type: 'straight', len: 20000 }], { step: 20 });
  const p1 = planPack(long1.points);
  assert.equal(p1.ok, true, JSON.stringify({ reason: p1.reason, needAll: p1.needAll }));
  assert.ok(p1.count <= PACK.maxTiles);
  assert.ok(p1.zooms[p1.zooms.length - 1] < MAP_TILE.maxZoom, `zoom máx ${p1.zooms}`);
  // ~600 km: no cabe ni con el nivel más lejano (no se descargan zonas grandes)
  const huge = makeRoute([{ type: 'straight', len: 600000 }], { step: 300 });
  const p2 = planPack(huge.points);
  assert.equal(p2.ok, false);
  assert.equal(p2.reason, 'too-big');
  assert.ok(p2.needAll > PACK.maxTiles);
  // sin puntos
  assert.equal(planPack([]).ok, false);
});

test('plan sin conexión: el límite manda y el máximo es pequeño', () => {
  assert.ok(PACK.maxTiles <= 150, 'no descargar muchas piezas de golpe');
  assert.ok(PACK.padM <= 400, 'solo la zona del tramo');
  const route = makeRoute([{ type: 'straight', len: 2000 }], { step: 10 });
  const plan = planPack(route.points, { maxTiles: 4 });
  assert.equal(plan.ok, true);
  assert.ok(plan.count <= 4, `piezas ${plan.count}`);
  assert.equal(plan.zooms.length, 1);
  assert.equal(plan.reduced, true);
});

test('firma del plan: estable y cambia si cambia la ruta', () => {
  const a = makeRoute([{ type: 'straight', len: 900 }], { step: 10 });
  const b = makeRoute([{ type: 'straight', len: 900 }], { step: 10, seed: 2 });
  const pa = planPack(a.points);
  const pb = planPack(b.points);
  assert.equal(packSignature(pa.tiles), packSignature(pa.tiles.slice().reverse()));
  assert.equal(packSignature(pa.tiles), packSignature(pa.tiles.map((t) => t.k)));
  const far = makeRoute([{ type: 'straight', len: 4000 }], { step: 10 });
  assert.notEqual(packSignature(pa.tiles), packSignature(planPack(far.points).tiles));
});

test('largo de la ruta y puntos muy juntos', () => {
  const route = makeRoute([{ type: 'straight', len: 300 }], { step: 10 });
  const d = pathLengthM(route.points);
  assert.ok(Math.abs(d - 300) < 1.5, `largo ${d}`);
  const dup = dropClosePoints([
    { lat: 4.65, lon: -74.08 },
    { lat: 4.65, lon: -74.0800001 },
    { lat: 4.6501, lon: -74.08 },
  ], 3);
  assert.equal(dup.length, 2);
});

function arc(cx, cy, r, a0, a1, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return out;
}

test('simplificar trazo con el dedo: conserva la forma y quita puntos de más', () => {
  // Semicírculo de 60 m de radio con 120 muestras pequeñas (como el dedo)
  const raw = arc(0, 0, 60, 90, 270, 120);
  const proj = { lat0: 4.65, lon0: -74.08 };
  const mPerDegLat = 110540;
  const mPerDegLon = 111320 * Math.cos((proj.lat0 * Math.PI) / 180);
  const pts = raw.map((p) => ({ lat: proj.lat0 + p.y / mPerDegLat, lon: proj.lon0 + p.x / mPerDegLon }));
  const simp = simplifyDrawn(pts, 4);
  assert.ok(simp.length < pts.length / 3, `quedaron ${simp.length} de ${pts.length}`);
  assert.ok(simp.length >= 4, `quedaron ${simp.length}`);
  // cada punto original queda a menos de la tolerancia de la línea simplificada
  const orig = raw;
  for (const p of orig) {
    let best = Infinity;
    for (let i = 0; i < simp.length - 1; i++) {
      const a = { x: (simp[i].lon - proj.lon0) * mPerDegLon, y: (simp[i].lat - proj.lat0) * mPerDegLat };
      const b = { x: (simp[i + 1].lon - proj.lon0) * mPerDegLon, y: (simp[i + 1].lat - proj.lat0) * mPerDegLat };
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      let t = l2 > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
      if (d < best) best = d;
    }
    assert.ok(best <= 4.5, `desvío ${best}`);
  }
  // una recta con temblores queda en 2 puntos
  const straight = [];
  for (let i = 0; i <= 40; i++) straight.push({ lat: 4.65 + (i * 5) / mPerDegLat, lon: -74.08 + ((i % 2 ? 0.4 : -0.4) / mPerDegLon) });
  const s2 = simplifyDrawn(straight, 4);
  assert.ok(s2.length <= 4, `puntos ${s2.length}`);
  // pocos puntos: se devuelven tal cual
  assert.equal(simplifyDrawn([{ lat: 4.65, lon: -74.08 }], 5).length, 1);
  assert.equal(simplifyDrawn([], 5).length, 0);
});

test('ruta dibujada (puntos tocados en el mapa): salen las mismas curvas', () => {
  const route = makeRoute(
    [
      { type: 'straight', len: 200 },
      { type: 'curve', dir: 'left', radius: 45, angle: 90 },
      { type: 'straight', len: 250 },
    ],
    { step: 4 }
  );
  // Gabriel marca un punto cada 30 m (líneas rectas entre puntos)
  const drawn = [];
  for (let s = 0; s <= route.total; s += 30) {
    const [lat, lon] = route.pointAt(Math.min(s, route.total));
    drawn.push({ lat: +lat.toFixed(6), lon: +lon.toFixed(6) });
  }
  const det = detectNotes(drawn);
  assert.ok(det, 'detectNotes debe aceptar la ruta dibujada');
  const cc = det.notes.filter((n) => n.type === 'curve');
  assert.equal(cc.length, 1, JSON.stringify(det.notes));
  assert.equal(cc[0].dir, 'left');
  assert.equal(cc[0].grade, 3, `radio ${Math.round(cc[0].radius)}`);
  // Uniendo puntos en línea recta la ruta queda un poco más corta que la curva real.
  assert.ok(Math.abs(det.lengthM - route.total) < 20, `largo ${det.lengthM} vs ${route.total}`);
  // también con puntos más separados (cada 45 m)
  const drawn2 = [];
  for (let s = 0; s <= route.total; s += 45) {
    const [lat, lon] = route.pointAt(Math.min(s, route.total));
    drawn2.push({ lat: +lat.toFixed(6), lon: +lon.toFixed(6) });
  }
  const det2 = detectNotes(drawn2);
  const cc2 = det2.notes.filter((n) => n.type === 'curve');
  assert.equal(cc2.length, 1, JSON.stringify(det2.notes));
  assert.equal(cc2[0].dir, 'left');
  assert.ok(cc2[0].grade >= 2 && cc2[0].grade <= 4, `grado ${cc2[0].grade}`);
});

test('ruta dibujada a mano: horquilla y ese dan los grados esperados', () => {
  const route = makeRoute(
    [
      { type: 'straight', len: 150 },
      { type: 'curve', dir: 'right', radius: 14, angle: 180 },
      { type: 'straight', len: 200 },
    ],
    { step: 3 }
  );
  // puntos cada 9 m (como marcar con el dedo una horquilla)
  const drawn = [];
  for (let s = 0; s <= route.total; s += 9) {
    const [lat, lon] = route.pointAt(Math.min(s, route.total));
    drawn.push({ lat: +lat.toFixed(6), lon: +lon.toFixed(6) });
  }
  const det = detectNotes(drawn);
  const cc = det.notes.filter((n) => n.type === 'curve');
  assert.equal(cc.length, 1, JSON.stringify(det.notes));
  assert.equal(cc[0].dir, 'right');
  assert.equal(cc[0].grade, 1, `radio ${Math.round(cc[0].radius)}`);
});
