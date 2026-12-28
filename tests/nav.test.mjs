// Pruebas del GPS normal: búsqueda (Nominatim), ruta por calles (OSRM),
// maniobras en español y guía paso a paso (NavEngine).

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NAV,
  nominatimSearchUrl,
  nominatimReverseUrl,
  osrmRouteUrl,
  parseNominatim,
  parseReverse,
  parseOsrm,
  instructionFor,
  sayDistance,
  fmtNavDist,
  NavEngine,
  stageFromRoute,
} from '../public/js/nav.js';

// ---------------------------------------------------------------------------
// Ayudas: rutas de prueba (rumbo al este, ~5 m entre puntos)
// ---------------------------------------------------------------------------

const LAT0 = 4.65;
const M_LON = 111320 * Math.cos((LAT0 * Math.PI) / 180);

function eastPoint(m) {
  return { lat: LAT0, lon: -74.08 + m / M_LON };
}

function lineRoute(totalM, steps) {
  const points = [];
  for (let d = 0; d <= totalM; d += 5) points.push(eastPoint(d));
  if (points.length < 2 || (totalM % 5) !== 0) points.push(eastPoint(totalM));
  return {
    points,
    distanceM: totalM,
    durationS: totalM / 10,
    steps: steps.map((s, i) => {
      const ins = instructionFor(s.maneuver, s.name || '', s.maneuver.exit);
      return {
        index: i,
        startM: s.startM,
        distanceM: Math.max(0, s.dist),
        durationS: Math.max(0, s.dur),
        type: s.maneuver.type,
        modifier: s.maneuver.modifier || 'straight',
        exit: s.maneuver.exit ?? null,
        name: s.name || '',
        text: ins.text,
        voice: ins.voice,
        arrow: ins.arrow,
      };
    }),
  };
}

function fakeVoice() {
  const events = [];
  return {
    events,
    speak(text, priority = 1, ttl = 6000) {
      events.push({ text, priority, ttl });
    },
  };
}

/** Maneja por la ruta avanzando `stepM` metros por cada fix de `dtMs`. */
function drive(engine, route, { stepM = 10, dtMs = 1000, fromM = 0, toM = null, t0 = 10000, speed = 8 } = {}) {
  const end = toM == null ? route.distanceM : toM;
  let t = t0;
  for (let d = fromM; d <= end + 1e-6; d += stepM) {
    const p = eastPoint(Math.min(d, route.distanceM));
    engine.handleFix({ lat: p.lat, lon: p.lon, t, speed });
    t += dtMs;
  }
  return t;
}

// ---------------------------------------------------------------------------
// Direcciones de los servicios (reglas de uso)
// ---------------------------------------------------------------------------

test('URL de búsqueda: Nominatim, 5 resultados, en español y con la consulta codificada', () => {
  const u = new URL(nominatimSearchUrl('  Parque Simón Bolívar, Bogotá '));
  assert.equal(u.origin + u.pathname, 'https://nominatim.openstreetmap.org/search');
  assert.equal(u.searchParams.get('format'), 'jsonv2');
  assert.equal(u.searchParams.get('q'), 'Parque Simón Bolívar, Bogotá');
  assert.equal(u.searchParams.get('limit'), '5');
  assert.equal(u.searchParams.get('accept-language'), 'es');
});

test('URL de punto tocado en el mapa (reverse) y de ruta (OSRM: primero lon, luego lat)', () => {
  const r = new URL(nominatimReverseUrl(4.6587, -74.0941));
  assert.equal(r.pathname, '/reverse');
  assert.equal(r.searchParams.get('lat'), '4.658700');
  assert.equal(r.searchParams.get('lon'), '-74.094100');

  const o = new URL(osrmRouteUrl({ lat: 4.65, lon: -74.0799 }, { lat: 4.66, lon: -74.065 }));
  assert.equal(o.origin + o.pathname, 'https://router.project-osrm.org/route/v1/driving/-74.079900,4.650000;-74.065000,4.660000');
  assert.equal(o.searchParams.get('overview'), 'full');
  assert.equal(o.searchParams.get('geometries'), 'geojson');
  assert.equal(o.searchParams.get('steps'), 'true');
});

// ---------------------------------------------------------------------------
// Lectura de respuestas
// ---------------------------------------------------------------------------

test('parseNominatim: nombre corto, dirección completa y coordenadas; máximo 5', () => {
  const json = [];
  for (let i = 0; i < 8; i++) {
    json.push({ name: i === 0 ? '' : `Lugar ${i}`, display_name: `Lugar ${i}, Bogotá, Colombia`, lat: String(4.6 + i / 100), lon: String(-74.1 + i / 100) });
  }
  json.push({ display_name: 'Sin coordenadas' });
  const list = parseNominatim(json);
  assert.equal(list.length, 5);
  assert.equal(list[0].name, 'Lugar 0');
  assert.equal(list[1].display, 'Lugar 1, Bogotá, Colombia');
  assert.ok(Math.abs(list[1].lat - 4.61) < 1e-9);
  assert.deepEqual(parseNominatim(null), []);
  assert.deepEqual(parseNominatim({ error: 'x' }), []);
});

test('parseReverse: nombre de la calle o del lugar; null si no sirve', () => {
  const a = parseReverse({ lat: '4.65', lon: '-74.08', address: { road: 'Calle 26' }, display_name: 'Calle 26, Bogotá' });
  assert.equal(a.name, 'Calle 26');
  assert.equal(a.lat, 4.65);
  const b = parseReverse({ lat: '4.65', lon: '-74.08', name: 'Parque Nacional', display_name: 'Parque Nacional, Bogotá' });
  assert.equal(b.name, 'Parque Nacional');
  const c = parseReverse({ lat: '4.65', lon: '-74.08', display_name: 'Bogotá, Colombia' });
  assert.equal(c.name, 'Bogotá');
  assert.equal(parseReverse({ lat: 'x', lon: 'y' }), null);
  assert.equal(parseReverse(null), null);
});

test('instructionFor: maniobras comunes en español de Colombia, con su flecha', () => {
  assert.deepEqual(instructionFor({ type: 'turn', modifier: 'right' }, 'Calle 26'), {
    text: 'Gira a la derecha en Calle 26',
    voice: 'Gira a la derecha',
    arrow: 'right',
  });
  assert.equal(instructionFor({ type: 'turn', modifier: 'left' }, 'Carrera 7').text, 'Gira a la izquierda en Carrera 7');
  assert.equal(instructionFor({ type: 'turn', modifier: 'slight left' }).text, 'Gira a la izquierda');
  assert.equal(instructionFor({ type: 'turn', modifier: 'sharp right' }).text, 'Gira cerrada a la derecha');
  assert.equal(instructionFor({ type: 'end of road', modifier: 'left' }, 'Calle 1').arrow, 'left');
  assert.equal(instructionFor({ type: 'continue', modifier: 'straight' }, 'Avenida 19').text, 'Sigue recto en Avenida 19');
  assert.equal(instructionFor({ type: 'new name', modifier: 'straight' }).text, 'Sigue recto');
  assert.equal(instructionFor({ type: 'merge', modifier: 'slight left' }).text, 'Sigue recto');
  assert.equal(instructionFor({ type: 'on ramp', modifier: 'slight right' }).arrow, 'straight');
  assert.equal(instructionFor({ type: 'off ramp', modifier: 'right' }, 'Salida 5').text, 'Toma la salida a la derecha en Salida 5');
  assert.equal(instructionFor({ type: 'fork', modifier: 'left' }).text, 'Toma la izquierda');
  assert.equal(instructionFor({ type: 'fork', modifier: 'right' }).text, 'Toma la derecha');
  assert.equal(instructionFor({ type: 'turn', modifier: 'uturn' }).text, 'Da la vuelta en U');
  assert.equal(instructionFor({ type: 'depart' }, 'Calle 59').text, 'Empieza por Calle 59');
  assert.equal(instructionFor({ type: 'depart' }).text, 'Empieza a avanzar');
  const rot = instructionFor({ type: 'roundabout', modifier: 'right', exit: 2 }, 'Calle 5');
  assert.equal(rot.text, 'En la rotonda toma la salida 2 hacia Calle 5');
  assert.equal(rot.voice, 'En la rotonda, toma la salida 2');
  assert.equal(rot.arrow, 'round');
  assert.equal(instructionFor({ type: 'rotary' }).voice, 'En la rotonda, toma la salida correcta');
  assert.deepEqual(instructionFor({ type: 'arrive', modifier: 'right' }), {
    text: 'Llegaste a tu destino, a la derecha',
    voice: 'Llegaste a tu destino, a la derecha',
    arrow: 'arrive',
  });
  assert.equal(instructionFor({ type: 'arrive' }).text, 'Llegaste a tu destino');
  // Nombres compuestos o raros: se limpian.
  assert.equal(instructionFor({ type: 'turn', modifier: 'right' }, 'Calle 26;Avenida El Dorado').text, 'Gira a la derecha en Calle 26');
  assert.equal(instructionFor({ type: 'turn', modifier: 'right' }, '12345').text, 'Gira a la derecha');
  assert.equal(instructionFor({ type: 'desconocido' }).text, 'Sigue recto');
});

test('parseOsrm: si el servicio falla o no hay ruta, lo dice claro y no revienta', () => {
  assert.deepEqual(parseOsrm(null), { ok: false, reason: 'invalid' });
  assert.deepEqual(parseOsrm({ code: 'NoRoute', routes: [] }), { ok: false, reason: 'no-route' });
  assert.deepEqual(parseOsrm({ code: 'Ok', routes: [] }), { ok: false, reason: 'no-route' });
  assert.deepEqual(parseOsrm({ code: 'Ok', routes: [{ distance: 100, duration: 10 }] }), { ok: false, reason: 'no-geometry' });
  assert.deepEqual(parseOsrm({ code: 'Ok', routes: [{ distance: 0, duration: 0, geometry: { coordinates: [[-74, 4.6], [-74.001, 4.6]] } }] }), {
    ok: false,
    reason: 'too-short',
  });
});

test('parseOsrm: trazo, distancia, tiempo y maniobras con su distancia desde el inicio', () => {
  const json = {
    code: 'Ok',
    routes: [
      {
        distance: 450,
        duration: 45,
        geometry: {
          type: 'LineString',
          coordinates: [
            [-74.08, 4.65],
            [-74.079, 4.65],
            [-74.078, 4.65],
          ],
        },
        legs: [
          {
            steps: [
              { maneuver: { type: 'depart', modifier: 'right', location: [-74.08, 4.65] }, name: 'Calle 59', distance: 100, duration: 10 },
              { maneuver: { type: 'turn', modifier: 'right', location: [-74.079, 4.65] }, name: 'Carrera 36', distance: 200, duration: 20 },
              { maneuver: { type: 'turn', modifier: 'left', location: [-74.078, 4.65] }, name: 'Calle 63', distance: 150, duration: 15 },
              { maneuver: { type: 'arrive', modifier: 'left', location: [-74.077, 4.65] }, name: 'Calle 63', distance: 0, duration: 0 },
            ],
          },
        ],
      },
    ],
  };
  const res = parseOsrm(json);
  assert.equal(res.ok, true);
  const r = res.route;
  assert.equal(r.points.length, 3);
  assert.deepEqual(r.points[0], { lat: 4.65, lon: -74.08 });
  assert.equal(r.distanceM, 450);
  assert.equal(r.durationS, 45);
  assert.equal(r.steps.length, 4);
  assert.deepEqual(
    r.steps.map((s) => [s.index, Math.round(s.startM), s.type, s.arrow]),
    [
      [0, 0, 'depart', 'straight'],
      [1, 100, 'turn', 'right'],
      [2, 300, 'turn', 'left'],
      [3, 450, 'arrive', 'arrive'],
    ]
  );
  assert.equal(r.steps[1].text, 'Gira a la derecha en Carrera 36');
  assert.equal(r.steps[3].text, 'Llegaste a tu destino, a la izquierda');
  const totalDur = r.steps.reduce((a, s) => a + s.durationS, 0);
  assert.ok(Math.abs(totalDur - 45) < 1e-9);

  // Si OSRM no trae el paso final «arrive», se agrega.
  delete json.routes[0].legs[0].steps[3];
  const res2 = parseOsrm(json);
  assert.equal(res2.ok, true);
  assert.equal(res2.route.steps[res2.route.steps.length - 1].type, 'arrive');
  assert.equal(res2.route.steps[res2.route.steps.length - 1].startM, 450);
});

test('Frases de distancia: voz y número grande de la pantalla', () => {
  assert.equal(sayDistance(940), '940 metros');
  assert.equal(sayDistance(252), '250 metros');
  assert.equal(sayDistance(10), '10 metros');
  assert.equal(sayDistance(1000), '1 kilómetro');
  assert.equal(sayDistance(1450), '1,5 kilómetros');
  assert.equal(sayDistance(12345), '12 kilómetros');
  assert.equal(fmtNavDist(8), 'Ahora');
  assert.equal(fmtNavDist(196), '200 m');
  assert.equal(fmtNavDist(1450), '1,4 km');
});

// ---------------------------------------------------------------------------
// Motor de guía
// ---------------------------------------------------------------------------

function sampleRoute() {
  // Sale recto 100 m, gira a la derecha, sigue 200 m, gira a la izquierda,
  // sigue 150 m y llega.
  return lineRoute(450, [
    { startM: 0, dist: 100, dur: 10, maneuver: { type: 'depart', modifier: 'right' }, name: 'Calle 59' },
    { startM: 100, dist: 200, dur: 20, maneuver: { type: 'turn', modifier: 'right' }, name: 'Carrera 36' },
    { startM: 300, dist: 150, dur: 15, maneuver: { type: 'turn', modifier: 'left' }, name: 'Calle 63' },
    { startM: 450, dist: 0, dur: 0, maneuver: { type: 'arrive', modifier: 'left' }, name: 'Calle 63' },
  ]);
}

test('NavEngine: guía paso a paso con avisos previos, «ahora» y llegada', () => {
  const route = sampleRoute();
  const voice = fakeVoice();
  const eng = new NavEngine({ route, voice, now: () => 0 });
  const st0 = eng.getState(10000);
  assert.equal(Math.round(st0.remainingM), 450);
  assert.equal(Math.round(st0.remainingS), 45);
  assert.equal(st0.next.arrow, 'right');
  assert.equal(st0.next.arrowId, 'i-right');
  assert.equal(st0.next.road, 'Carrera 36');

  const tEnd = drive(eng, route, { stepM: 5, dtMs: 500 });
  const texts = voice.events.map((e) => e.text);
  // Aviso previo al primer giro (a 100 m), luego el aviso final.
  assert.equal(texts[0], 'En 100 metros, gira a la derecha');
  assert.equal(texts[1], 'Gira a la derecha');
  assert.equal(voice.events[1].priority, 2);
  // Después del primer giro, aviso previo del siguiente y su aviso final.
  const farLeft = texts.findIndex((t) => /^En \d+ metros, gira a la izquierda$/.test(t));
  const nearLeft = texts.indexOf('Gira a la izquierda');
  assert.ok(farLeft > 1, 'debe avisar el giro a la izquierda con distancia');
  assert.ok(nearLeft > farLeft, 'el aviso final va después del previo');
  // Llegada.
  assert.equal(texts[texts.length - 1], 'Llegaste a tu destino, a la izquierda');
  assert.equal(voice.events[voice.events.length - 1].priority, 2);
  // No repite avisos.
  assert.equal(texts.filter((t) => t === 'Gira a la derecha').length, 1);
  assert.equal(texts.filter((t) => t === 'Gira a la izquierda').length, 1);
  const st = eng.getState(tEnd);
  assert.equal(st.finished, true);
  assert.equal(st.remainingM, 0);
  assert.equal(st.remainingS, 0);
  assert.ok(tEnd >= 10000);
});

test('NavEngine: la tarjeta se ilumina un momento al decir «ahora» y luego se apaga', () => {
  const route = sampleRoute();
  const eng = new NavEngine({ route, voice: fakeVoice(), now: () => 0 });
  let tNear = null;
  let t = 10000;
  for (let d = 0; d <= 80; d += 5) {
    eng.handleFix({ lat: LAT0, lon: -74.08 + d / M_LON, t, speed: 8 });
    if (tNear == null && eng.lastNear && eng.lastNear.idx === 1) tNear = t;
    t += 500;
  }
  assert.ok(tNear != null, 'debió decir «Gira a la derecha» antes de los 80 m');
  // Justo en el aviso: la tarjeta se ilumina.
  const eng2 = new NavEngine({ route, voice: fakeVoice(), now: () => 0 });
  let lit = null;
  t = 10000;
  for (let d = 0; d <= 80; d += 5) {
    const st = eng2.handleFix({ lat: LAT0, lon: -74.08 + d / M_LON, t, speed: 8 });
    if (st.now && lit == null) lit = { t, dist: st.next.distM };
    t += 500;
  }
  assert.ok(lit, 'debe marcar now al anunciar el giro');
  assert.ok(lit.dist <= NAV.announceNearM);
  // Pasado el tiempo, se apaga.
  const stLater = eng2.getState(t + NAV.nowShowMs + 1000);
  assert.equal(stLater.now, false);
});

test('NavEngine: «sigue recto 1 kilómetro» cuando falta mucho para la próxima maniobra', () => {
  const route = lineRoute(1200, [
    { startM: 0, dist: 1200, dur: 120, maneuver: { type: 'depart', modifier: 'right' }, name: 'Vía La Calera' },
    { startM: 1200, dist: 0, dur: 0, maneuver: { type: 'arrive' }, name: 'Vía La Calera' },
  ]);
  const voice = fakeVoice();
  const eng = new NavEngine({ route, voice, now: () => 0 });
  drive(eng, route, { stepM: 20, dtMs: 1000 });
  const texts = voice.events.map((e) => e.text);
  assert.equal(texts[0], 'Sigue recto 1,2 kilómetros');
  assert.ok(texts.includes('En 250 metros, llega a tu destino') || texts.some((t) => /^En \d+ metros, /.test(t) && t.includes('llegaste a tu destino')));
  assert.equal(texts[texts.length - 1], 'Llegaste a tu destino');
  assert.equal(texts.filter((t) => t.startsWith('Sigue recto')).length, 1, 'solo lo dice una vez');
  assert.equal(eng.getState(999999).finished, true);
});

test('NavEngine: distancia que falta, tiempo estimado y velocidad bajan mientras avanzas', () => {
  const route = sampleRoute();
  const eng = new NavEngine({ route, voice: fakeVoice(), now: () => 0 });
  const a = eng.handleFix({ lat: LAT0, lon: -74.08, t: 10000, speed: 10 });
  const b = eng.handleFix({ lat: LAT0, lon: -74.08 + 150 / M_LON, t: 20000, speed: 10 });
  assert.ok(b.remainingM < a.remainingM - 100);
  assert.ok(b.remainingS < a.remainingS);
  assert.ok(b.eta < a.eta);
  assert.ok(b.progress > 0.3 && b.progress < 0.36);
  assert.equal(Math.round(b.kmh / 5) * 5, 35, 'la velocidad se muestra en km/h');
  assert.equal(b.next.arrow, 'left', 'tras pasar el primer giro, el siguiente es a la izquierda');
  assert.ok(b.next.distM > 130 && b.next.distM < 170);
});

test('NavEngine: fuera de ruta avisa, pide otra ruta tras unos segundos y no avanza', () => {
  const route = sampleRoute();
  const voice = fakeVoice();
  const eng = new NavEngine({ route, voice, now: () => 0 });
  eng.handleFix({ lat: LAT0, lon: -74.08, t: 10000, speed: 8 });
  const sBefore = eng.getState(10000).s;
  // 100 m al norte de la ruta: fuera de ruta.
  const off = { lat: LAT0 + 100 / 110540, lon: -74.08 };
  let st = eng.handleFix({ lat: off.lat, lon: off.lon, t: 11000, speed: 8 });
  assert.equal(st.offRoute, true);
  assert.equal(st.needRecalc, false, 'primero espera unos segundos');
  assert.equal(eng.getState(11000).s, sBefore, 'fuera de ruta no avanza');
  assert.ok(voice.events.some((e) => e.text === 'Te saliste de la ruta' && e.priority === 2));
  // A los 2 s sigue esperando; a los 5 s ya pide recálculo.
  st = eng.handleFix({ lat: off.lat, lon: off.lon, t: 13000, speed: 8 });
  assert.equal(st.needRecalc, false);
  st = eng.handleFix({ lat: off.lat, lon: off.lon, t: 16000, speed: 8 });
  assert.equal(st.needRecalc, true);
  // No pide otro recálculo hasta que pase la espera.
  eng.markRecalc(16000);
  assert.equal(eng.getState(16000).needRecalc, false);
  eng.noteRecalcFailed();
  st = eng.handleFix({ lat: off.lat, lon: off.lon, t: 17000, speed: 8 });
  assert.equal(st.needRecalc, true);
  eng.markRecalc(17000);
  st = eng.handleFix({ lat: off.lat, lon: off.lon, t: 18000, speed: 8 });
  assert.equal(st.needRecalc, false, 'no insiste en cada fix');
  assert.ok(voice.events.filter((e) => e.text === 'Te saliste de la ruta').length <= 2);
  // Vuelve a la ruta.
  st = eng.handleFix({ lat: LAT0, lon: -74.08 + 60 / M_LON, t: 19000, speed: 8 });
  assert.equal(st.offRoute, false);
  assert.ok(st.s >= 55);
});

test('NavEngine: al recalcular la ruta sigue desde donde estás y vuelve a guiar', () => {
  const route = sampleRoute();
  const voice = fakeVoice();
  const eng = new NavEngine({ route, voice, now: () => 0 });
  eng.handleFix({ lat: LAT0, lon: -74.08, t: 10000, speed: 8 });
  // Ruta nueva: sale desde el punto donde estás, 800 m rectos y llega.
  const nueva = lineRoute(800, [
    { startM: 0, dist: 800, dur: 80, maneuver: { type: 'depart' }, name: 'Calle Nueva' },
    { startM: 800, dist: 0, dur: 0, maneuver: { type: 'arrive' }, name: 'Calle Nueva' },
  ]);
  const before = voice.events.length;
  eng.setRoute(nueva);
  let st = eng.getState(10000);
  assert.equal(st.finished, false);
  assert.ok(st.remainingM > 780 && st.remainingM <= 800);
  assert.equal(st.next.road, 'Calle Nueva');
  // Ya ubicado en la ruta nueva: el primer aviso se da al avanzar.
  eng.handleFix({ lat: LAT0, lon: -74.08 + 5 / M_LON, t: 11000, speed: 8 });
  const nuevos = voice.events.slice(before).map((e) => e.text);
  assert.ok(nuevos.includes('Sigue recto 800 metros'), `avisos tras recalcular: ${JSON.stringify(nuevos)}`);
  // Llega por la ruta nueva (avanzando como un carro de verdad).
  let t = 12000;
  for (let d = 15; d <= 800; d += 10) {
    st = eng.handleFix({ lat: LAT0, lon: -74.08 + d / M_LON, t, speed: 8 });
    t += 1000;
  }
  assert.equal(st.finished, true);
  assert.equal(voice.events[voice.events.length - 1].text, 'Llegaste a tu destino');
});

test('NavEngine: datos inválidos del GPS no rompen nada', () => {
  const route = sampleRoute();
  const eng = new NavEngine({ route, voice: fakeVoice(), now: () => 0 });
  eng.handleFix(null);
  eng.handleFix({ lat: NaN, lon: 4, t: 1 });
  eng.handleFix({ lat: 4.65, lon: -74.08, t: NaN });
  const st = eng.getState(10000);
  assert.equal(st.hasFix, false);
  assert.equal(st.remainingM, 450);
  assert.equal(st.offRoute, false);
});

// ---------------------------------------------------------------------------
// Guardar la ruta como tramo
// ---------------------------------------------------------------------------

test('stageFromRoute: convierte la ruta calculada en un tramo con notas', () => {
  // Ruta con una curva de verdad: recto, giro y recto.
  const pts = [];
  for (let d = 0; d <= 300; d += 5) pts.push(eastPoint(d));
  for (let d = 5; d <= 300; d += 5) pts.push({ lat: LAT0 + d / 110540, lon: -74.08 + 300 / M_LON });
  const route = { points: pts, distanceM: 600, durationS: 60, steps: sampleRoute().steps };
  const stage = stageFromRoute(route, 'Parque Simón Bolívar', { id: 'gps1', createdAt: 1234 });
  assert.ok(stage);
  assert.equal(stage.id, 'gps1');
  assert.equal(stage.name, 'Parque Simón Bolívar');
  assert.equal(stage.source, 'gps');
  assert.equal(stage.createdAt, 1234);
  assert.ok(stage.points.length > 2);
  assert.ok(stage.lengthM > 550 && stage.lengthM < 650);
  assert.ok(Array.isArray(stage.notes) && stage.notes.length > 0);
  assert.equal(stage.refs.length, stage.notes.length);
  assert.equal(stage.lastRun, null);
  assert.equal(stageFromRoute({ points: [eastPoint(0), eastPoint(3)] }, 'Corta'), null);
  assert.equal(stageFromRoute(null, 'Nada'), null);
  assert.equal(stageFromRoute(route, '   ').name, 'Ruta GPS');
});
