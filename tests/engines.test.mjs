// Pruebas de grabación, copiloto y telemetría con recorridos simulados.
// Ejecutar: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectNotes } from '../public/js/curves.js';
import { Recorder } from '../public/js/recorder.js';
import { CopilotEngine } from '../public/js/copilot.js';
import { TelemetryEngine } from '../public/js/telemetry.js';
import { makeRoute } from './helpers.mjs';

function makeVoice() {
  return {
    log: [],
    speak(text, priority = 1) {
      this.log.push({ text, priority });
    },
    texts() {
      return this.log.map((e) => e.text);
    },
  };
}

function makeStage(route, id = 't1') {
  const det = detectNotes(route.points);
  return {
    id,
    name: 'Tramo de prueba',
    createdAt: 0,
    points: route.points,
    lengthM: det.lengthM,
    notes: det.notes,
    refs: [],
    lastRun: null,
  };
}

/** Simula una pasada por la ruta con puntos cada `ds` metros. */
function simulate(engine, route, { ds = 15, speed = 15, t0 = 1_000_000, dt = 1000, maxS = null } = {}) {
  const total = route.total;
  const end = maxS ?? total + 25;
  for (let s = 0; s <= end; s += ds) {
    const [lat, lon] = route.pointAt(Math.min(s, total));
    engine.handleFix({ lat, lon, t: t0 + (s / speed) * 1000, speed, acc: 5 });
  }
  return t0 + (end / speed) * 1000;
}

test('grabadora: guarda un punto cada 5 m y descarta ruido', () => {
  const route = makeRoute([{ type: 'straight', len: 300 }], { step: 5 });
  const rec = new Recorder();
  let t = 1000;
  for (const p of route.points) {
    rec.addFix({ lat: p.lat, lon: p.lon, t: (t += 1000), acc: 6 });
  }
  assert.ok(rec.points.length >= 55, `puntos ${rec.points.length}`);
  assert.equal(rec.points.length, route.points.length);
  assert.ok(Math.abs(rec.distanceM - 295) < 12, `distancia ${rec.distanceM}`);

  // Quieto con temblor de 2 m: no guarda nada.
  const rec2 = new Recorder();
  const base = route.points[0];
  rec2.addFix({ lat: base.lat, lon: base.lon, t: 0, acc: 5 });
  const mPerDeg = 1 / 110540;
  for (let i = 1; i < 20; i++) {
    const jitter = i % 2 ? 2 : -2;
    rec2.addFix({ lat: base.lat + jitter * mPerDeg, lon: base.lon, t: i * 1000, acc: 5 });
  }
  assert.equal(rec2.points.length, 1, 'el temblor no debe crear puntos');

  // Precisión mala: se descarta.
  const rec3 = new Recorder();
  for (let i = 0; i < 10; i++) {
    rec3.addFix({ lat: base.lat + i * 20 * mPerDeg, lon: base.lon, t: i * 1000, acc: 80 });
  }
  assert.equal(rec3.points.length, 0);
});

function copilotRoute() {
  return makeRoute(
    [
      { type: 'straight', len: 200 },
      { type: 'curve', dir: 'left', radius: 45, angle: 90 },
      { type: 'straight', len: 300 },
    ],
    { step: 4, seed: 3 }
  );
}

test('copiloto: avisa "izquierda 3 en 80 metros", luego "ahora" y "Meta"', () => {
  const route = copilotRoute();
  const stage = makeStage(route);
  assert.equal(stage.notes.filter((n) => n.type === 'curve').length, 1);
  const voice = makeVoice();
  const eng = new CopilotEngine({ stage, voice, now: () => 1_000_000 });
  const updates = [];
  eng.onUpdate = (st) => updates.push(st);
  simulate(eng, route, { ds: 15, speed: 15 });

  const texts = voice.texts();
  assert.ok(texts.includes('izquierda 3 en 80 metros'), texts.join(' | '));
  assert.ok(texts.includes('ahora'), texts.join(' | '));
  assert.ok(texts.includes('Meta'), texts.join(' | '));
  // orden: aviso previo → ahora → meta
  const iPre = texts.indexOf('izquierda 3 en 80 metros');
  const iNow = texts.indexOf('ahora');
  const iMeta = texts.indexOf('Meta');
  assert.ok(iPre < iNow && iNow < iMeta, texts.join(' | '));
  // "ahora" suena cerca del inicio real de la curva (200 m)
  const curve = stage.notes.find((n) => n.type === 'curve');
  const preState = updates.find((u) => u.nextDist <= 90 && !u.nowNote);
  assert.ok(preState && preState.nextDist <= 90, 'el HUD muestra la distancia');
  assert.ok(Math.abs(curve.startS - 200) < 25);

  const sum = eng.summary();
  assert.equal(sum.curvesPassed, 1);
  assert.ok(Math.abs(sum.maxKmh - 54) <= 2, `max ${sum.maxKmh}`);
  assert.ok(Math.abs(sum.avgKmh - 54) <= 6, `prom ${sum.avgKmh}`);
  assert.ok(sum.finishedAtMeta);
  assert.ok(Math.abs(sum.durationS - route.total / 15) < 3, `duración ${sum.durationS}`);

  // Velocidad de paso guardada en la curva
  const refs = eng.mergedRefs();
  const ci = stage.notes.indexOf(curve);
  assert.ok(Math.abs(refs[ci] - 54) <= 2, `ref ${refs[ci]}`);
  assert.equal(refs.filter((r) => r != null).length, 1);
});

test('copiloto: avisa "muy rápido" si vas más rápido que la vez anterior', () => {
  const route = copilotRoute();
  const stage = makeStage(route);
  const ci = stage.notes.findIndex((n) => n.type === 'curve');
  stage.refs = stage.notes.map((n, i) => (i === ci ? 45 : null));
  const voice = makeVoice();
  const eng = new CopilotEngine({ stage, voice, now: () => 1_000_000 });
  let sawAlert = null;
  eng.onUpdate = (st) => {
    if (st.alert && st.alert.type === 'toofast') sawAlert = st.alert;
  };
  simulate(eng, route, { ds: 15, speed: 21 }); // 75,6 km/h vs referencia 45
  const texts = voice.texts();
  assert.ok(
    texts.some((t) => t === 'muy rápido para la izquierda 3, frena'),
    texts.join(' | ')
  );
  assert.ok(sawAlert, 'la pantalla debe mostrar la alerta');
});

test('copiloto: no avisa "muy rápido" si vas por debajo de la referencia', () => {
  const route = copilotRoute();
  const stage = makeStage(route);
  const ci = stage.notes.findIndex((n) => n.type === 'curve');
  stage.refs = stage.notes.map((n, i) => (i === ci ? 60 : null));
  const voice = makeVoice();
  const eng = new CopilotEngine({ stage, voice, now: () => 1_000_000 });
  simulate(eng, route, { ds: 15, speed: 13 }); // 46,8 km/h
  assert.ok(!voice.texts().some((t) => t.startsWith('muy rápido')), voice.texts().join(' | '));
});

test('copiloto: encadena curva, curva y recto sin atropellar los avisos', () => {
  const route = makeRoute(
    [
      { type: 'straight', len: 150 },
      { type: 'curve', dir: 'left', radius: 35, angle: 90 },
      { type: 'straight', len: 30 },
      { type: 'curve', dir: 'right', radius: 35, angle: 90 },
      { type: 'straight', len: 200 },
    ],
    { step: 4, seed: 9 }
  );
  const stage = makeStage(route);
  const voice = makeVoice();
  const eng = new CopilotEngine({ stage, voice, now: () => 1_000_000 });
  simulate(eng, route, { ds: 10, speed: 12 });
  const texts = voice.texts();
  const pre = texts.filter((t) => /^(izquierda|derecha) \d en \d+ metros$/.test(t));
  assert.equal(pre.length, 2, texts.join(' | '));
  assert.match(pre[0], /^izquierda \d en \d+ metros$/);
  assert.match(pre[1], /^derecha \d en \d+ metros$/);
  // dos curvas + el recto final = tres "ahora"
  assert.equal(texts.filter((t) => t === 'ahora').length, 3, texts.join(' | '));
  // recto final
  assert.ok(texts.some((t) => /^recto en \d+ metros$/.test(t)), texts.join(' | '));
  assert.equal(texts[texts.length - 1], 'Meta');
  // el tramo arranca con un recto: no se anuncia "ahora, recto" al inicio
  assert.ok(!texts.some((t) => t.startsWith('ahora, recto')), texts.join(' | '));
  // el orden aviso → ahora se respeta para la primera curva
  const i1 = texts.findIndex((t) => t.startsWith('izquierda'));
  assert.equal(texts[i1 + 1], 'ahora', texts.join(' | '));
});

test('copiloto: fuera de ruta avisa y no inventa avances', () => {
  const route = copilotRoute();
  const stage = makeStage(route);
  const voice = makeVoice();
  const eng = new CopilotEngine({ stage, voice, now: () => 1_000_000 });
  const [lat0, lon0] = route.pointAt(0);
  // 300 m al norte de la ruta
  for (let i = 0; i < 5; i++) {
    eng.handleFix({ lat: lat0 + (300 + i * 10) / 110540, lon: lon0, t: 1_000_000 + i * 1000, speed: 10 });
  }
  assert.ok(voice.texts().includes('fuera de ruta'), voice.texts().join(' | '));
  const st = eng.getState(1_000_000 + 4000);
  assert.equal(st.offRoute, true);
  assert.equal(st.s, 0);
});

test('copiloto: si el GPS salta, no dice "ahora" de notas viejas', () => {
  const route = copilotRoute();
  const stage = makeStage(route);
  const voice = makeVoice();
  const eng = new CopilotEngine({ stage, voice, now: () => 1_000_000 });
  // arranca en s=0 y "aparece" en s=280 (después de la curva)
  const [la0, lo0] = route.pointAt(0);
  eng.handleFix({ lat: la0, lon: lo0, t: 1_000_000, speed: 0 });
  const [la1, lo1] = route.pointAt(280);
  eng.handleFix({ lat: la1, lon: lo1, t: 1_001_000, speed: 15 });
  const texts = voice.texts();
  assert.ok(!texts.some((t) => t.includes('izquierda')), texts.join(' | '));
});

function telemetryRoute() {
  return makeRoute([{ type: 'straight', len: 1200 }], { step: 5 });
}

test('telemetría libre: frenada fuerte, acelerada, resumen y voz', () => {
  const route = telemetryRoute();
  const voice = makeVoice();
  const eng = new TelemetryEngine({ stage: null, voice, now: () => 1_000_000 });
  let t = 1_000_000;
  let s = 0;
  let v = 0;
  const feed = (newV, dt = 1) => {
    v = newV;
    s += v * dt;
    t += dt * 1000;
    const [lat, lon] = route.pointAt(Math.min(s, route.total));
    eng.handleFix({ lat, lon, t, speed: null, acc: 4 });
  };
  // 2 s quieto
  feed(0); feed(0);
  // acelera a 3 m/s² hasta 15 m/s
  for (const nv of [3, 6, 9, 12, 15]) feed(nv);
  // crucero
  feed(15); feed(15); feed(15);
  // frena a -5 m/s² hasta 0
  for (const nv of [10, 5, 0]) feed(nv);
  feed(0); feed(0);
  // arranca suave (2 m/s²): no debe contar como acelerada fuerte
  for (const nv of [2, 4, 6, 8, 10]) feed(nv);
  feed(10);

  for (let i = 0; i < 12; i++) eng.handleG(1.2);
  const st = eng.getState(t);
  assert.equal(st.hardBrakes, 1, `frenadas ${st.hardBrakes}`);
  assert.equal(st.hardAccels, 1, `aceleradas ${st.hardAccels}`);
  assert.ok(Math.abs(st.kmh - 36) < 3, `velocidad ${st.kmh}`);
  assert.ok(st.g > 0.85 && st.g <= 1.25, `g ${st.g}`);
  assert.ok(voice.texts().includes('frenada fuerte'), voice.texts().join(' | '));

  const sum = eng.finish(t);
  assert.equal(sum.hardBrakes, 1);
  assert.equal(sum.hardAccels, 1);
  assert.ok(Math.abs(sum.durationS - 21) < 0.01, `duración ${sum.durationS}`);
  assert.ok(Math.abs(sum.maxKmh - 54) <= 1, `max ${sum.maxKmh}`);
  assert.ok(Math.abs(sum.avgKmh - (s / 21) * 3.6) <= 2, `prom ${sum.avgKmh}`);
  assert.equal(sum.curveCount, 0);
  assert.equal(sum.gPeak > 0.8, true);
});

test('telemetría libre: detecta las curvas del recorrido al final', () => {
  const route = makeRoute(
    [
      { type: 'straight', len: 200 },
      { type: 'curve', dir: 'left', radius: 40, angle: 90 },
      { type: 'straight', len: 250 },
    ],
    { step: 5, noise: 2, seed: 4 }
  );
  const voice = makeVoice();
  const eng = new TelemetryEngine({ stage: null, voice, now: () => 0 });
  let t = 0;
  let s = 0;
  // avanza de 8 en 8 m (1 Hz a 8 m/s); el GPS redondea con algo de ruido
  for (let i = 0; s <= route.total; i++) {
    const [lat, lon] = route.pointAt(Math.min(s, route.total));
    t = i * 1000;
    eng.handleFix({ lat, lon, t, speed: 8, acc: 4 });
    s += 8;
  }
  const sum = eng.finish(t);
  assert.equal(sum.curveCount, 1, JSON.stringify(sum.notes));
  assert.ok(sum.notes.some((n) => n.type === 'curve' && n.dir === 'left'));
});

test('telemetría con tramo: avisa "muy rápido" y guarda la velocidad de la curva', () => {
  const route = makeRoute(
    [
      { type: 'straight', len: 220 },
      { type: 'curve', dir: 'left', radius: 40, angle: 90 },
      { type: 'straight', len: 250 },
    ],
    { step: 4, seed: 6 }
  );
  const stage = makeStage(route);
  const ci = stage.notes.findIndex((n) => n.type === 'curve');
  stage.refs = stage.notes.map((n, i) => (i === ci ? 30 : null));
  const voice = makeVoice();
  const eng = new TelemetryEngine({ stage, voice, now: () => 1_000_000 });
  let sawBanner = null;
  eng.onUpdate = (st) => {
    if (st.banner) sawBanner = st.banner;
  };
  simulate(eng, route, { ds: 14, speed: 16 }); // 57,6 km/h
  const texts = voice.texts();
  const warn = texts.find((x) => /^muy rápido para la izquierda \d, frena$/.test(x));
  assert.ok(warn, texts.join(' | '));
  assert.ok(texts.includes('frenada fuerte') === false, 'sin frenada fuerte en crucero');
  const sum = eng.finish(1_000_000 + 40000);
  assert.ok(sum.curveCount === 1, `curvas ${sum.curveCount}`);
  const refs = eng.mergedRefs();
  assert.ok(Math.abs(refs[ci] - 58) <= 2, `ref ${refs[ci]}`);
  const merged = eng.getState();
  assert.ok(merged.hasStage);
});

test('telemetría: sin acelerómetro funciona igual (G por GPS)', () => {
  const route = telemetryRoute();
  const eng = new TelemetryEngine({ stage: null, voice: null, now: () => 0 });
  eng.handleFix({ lat: route.points[0].lat, lon: route.points[0].lon, t: 0, speed: 0 });
  const [la, lo] = route.pointAt(10);
  eng.handleFix({ lat: la, lon: lo, t: 1000, speed: 10 });
  const [la2, lo2] = route.pointAt(20);
  eng.handleFix({ lat: la2, lon: lo2, t: 2000, speed: 10 });
  const st = eng.getState(2000);
  assert.equal(st.gAcc, null);
  assert.ok(Number.isFinite(st.g));
});
