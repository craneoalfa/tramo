// Pruebas de la detección de curvas con recorridos sintéticos.
// Ejecutar: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectNotes, gradeForRadius, TUNING } from '../public/js/curves.js';
import { makeRoute } from './helpers.mjs';

// "GPS típico": un punto por segundo a ~36 km/h (10 m) con ruido de 2,5 m.
const GPS = { step: 10, noise: 2.5 };

function summarize(notes) {
  return notes.map((n) =>
    n.type === 'curve'
      ? `${n.dir}${n.grade}@${Math.round(n.startS)}-${Math.round(n.endS)}(R${Math.round(n.radius)})`
      : `recto@${Math.round(n.startS)}-${Math.round(n.endS)}`
  );
}

function curves(notes) {
  return notes.filter((n) => n.type === 'curve');
}

test('recto largo: sin curvas y un solo recto', () => {
  const r = makeRoute([{ type: 'straight', len: 600 }], { step: 10 });
  const res = detectNotes(r.points);
  assert.equal(res.curveCount, 0);
  assert.equal(res.notes.length, 1);
  assert.equal(res.notes[0].type, 'straight');
  assert.ok(Math.abs(res.notes[0].length - 600) < 15, `largo ${res.notes[0].length}`);
});

test('curva izquierda de 90° con radio 45 m → izquierda 3', () => {
  const r = makeRoute(
    [
      { type: 'straight', len: 200 },
      { type: 'curve', dir: 'left', radius: 45, angle: 90 },
      { type: 'straight', len: 300 },
    ],
    { step: 6 }
  );
  const res = detectNotes(r.points);
  assert.equal(res.curveCount, 1, summarize(res.notes).join(' | '));
  const c = curves(res.notes)[0];
  assert.equal(c.dir, 'left');
  assert.equal(c.grade, 3, `radio estimado ${c.radius}`);
  assert.ok(Math.abs(c.startS - 200) < 25, `inicio ${c.startS}`);
  assert.ok(Math.abs(c.angle - 90) < 20, `ángulo ${c.angle}`);
  // recto antes y recto después
  assert.equal(res.notes[0].type, 'straight');
  assert.equal(res.notes[2].type, 'straight');
});

test('horquilla derecha de 180° con radio 14 m → derecha 1', () => {
  const r = makeRoute(
    [
      { type: 'straight', len: 150 },
      { type: 'curve', dir: 'right', radius: 14, angle: 180 },
      { type: 'straight', len: 200 },
    ],
    { step: 4 }
  );
  const res = detectNotes(r.points);
  const cc = curves(res.notes);
  assert.equal(cc.length, 1, summarize(res.notes).join(' | '));
  assert.equal(cc[0].dir, 'right');
  assert.equal(cc[0].grade, 1, `radio ${cc[0].radius}`);
});

test('curva suave de 60° con radio 150 m → grado 6', () => {
  const r = makeRoute(
    [
      { type: 'straight', len: 120 },
      { type: 'curve', dir: 'left', radius: 150, angle: 60 },
      { type: 'straight', len: 300 },
    ],
    { step: 8, noise: 2, seed: 3 }
  );
  const res = detectNotes(r.points);
  const cc = curves(res.notes);
  assert.equal(cc.length, 1, summarize(res.notes).join(' | '));
  assert.equal(cc[0].grade, 6, `radio ${cc[0].radius}`);
  assert.equal(cc[0].dir, 'left');
});

test('ese: izquierda 4 y derecha 4', () => {
  const r = makeRoute(
    [
      { type: 'straight', len: 150 },
      { type: 'curve', dir: 'left', radius: 70, angle: 65 },
      { type: 'straight', len: 40 },
      { type: 'curve', dir: 'right', radius: 70, angle: 65 },
      { type: 'straight', len: 200 },
    ],
    { step: 6 }
  );
  const res = detectNotes(r.points);
  const cc = curves(res.notes);
  assert.equal(cc.length, 2, summarize(res.notes).join(' | '));
  assert.deepEqual(cc.map((c) => `${c.dir}${c.grade}`), ['left4', 'right4']);
  // no debe haber un "recto" de 40 m entre las dos curvas
  assert.equal(res.notes.filter((n) => n.type === 'straight').length, 2);
});

test('grados según el radio con GPS típico', () => {
  const cases = [
    [16, 130, 1],
    [22, 120, 1],
    [32, 110, 2],
    [48, 90, 3],
    [72, 70, 4],
    [112, 75, 5],
    [170, 70, 6],
  ];
  for (const [radius, angle, expected] of cases) {
    const r = makeRoute(
      [
        { type: 'straight', len: 160 },
        { type: 'curve', dir: 'right', radius, angle },
        { type: 'straight', len: 200 },
      ],
      { ...GPS, seed: 11 }
    );
    const res = detectNotes(r.points);
    const cc = curves(res.notes);
    assert.equal(cc.length, 1, `R${radius}: ${summarize(res.notes).join(' | ')}`);
    assert.equal(cc[0].dir, 'right', `R${radius}`);
    assert.equal(cc[0].grade, expected, `R${radius} → ${Math.round(cc[0].radius)} (${summarize(res.notes)})`);
    assert.ok(Math.abs(cc[0].startS - 160) < 65, `R${radius} inicio ${Math.round(cc[0].startS)}`);
  }
});

test('aguanta ruido sin inventar curvas en rectos', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const r = makeRoute([{ type: 'straight', len: 800 }], { ...GPS, seed });
    const res = detectNotes(r.points);
    assert.equal(res.curveCount, 0, `semilla ${seed}: ${summarize(res.notes).join(' | ')}`);
  }
});

test('dos curvas opuestas con ruido: dirección correcta', () => {
  const r = makeRoute(
    [
      { type: 'straight', len: 250 },
      { type: 'curve', dir: 'left', radius: 40, angle: 90 },
      { type: 'straight', len: 250 },
      { type: 'curve', dir: 'right', radius: 32, angle: 85 },
      { type: 'straight', len: 220 },
    ],
    { ...GPS, seed: 5 }
  );
  const res = detectNotes(r.points);
  const cc = curves(res.notes);
  assert.equal(cc.length, 2, summarize(res.notes).join(' | '));
  assert.equal(cc[0].dir, 'left');
  assert.equal(cc[1].dir, 'right');
  assert.ok(cc[0].grade >= 2 && cc[0].grade <= 4, `izq grado ${cc[0].grade}`);
  assert.ok(cc[1].grade >= 1 && cc[1].grade <= 3, `der grado ${cc[1].grade}`);
  assert.ok(Math.abs(cc[0].startS - 250) < 45, `inicio 1: ${Math.round(cc[0].startS)}`);
  assert.ok(Math.abs(cc[1].startS - (250 + 63 + 250)) < 70, `inicio 2: ${Math.round(cc[1].startS)}`);
});

test('tramos cortos o vacíos no rompen nada', () => {
  assert.equal(detectNotes([]), null);
  assert.equal(detectNotes([{ lat: 4.65, lon: -74.08 }]), null);
  const res = detectNotes([
    { lat: 4.65, lon: -74.08 },
    { lat: 4.6501, lon: -74.08 },
  ]);
  assert.equal(res.curveCount, 0);
});

test('gradeForRadius respeta los límites', () => {
  assert.equal(gradeForRadius(10), 1);
  assert.equal(gradeForRadius(TUNING.gradeRadii[0] - 0.1), 1);
  assert.equal(gradeForRadius(TUNING.gradeRadii[0] + 0.1), 2);
  assert.equal(gradeForRadius(500), 6);
});
