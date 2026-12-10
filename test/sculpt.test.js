import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spField, spEll, spCone, spBounds, spMesh, spShade, spSkin, spSmin } from '../src/core/sculpt.js';

const volume = (m) => {
  let v = 0;
  for (let t = 0; t < m.idx.length; t += 3) {
    const [a, b, c] = [m.idx[t], m.idx[t + 1], m.idx[t + 2]].map((i) => [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]]);
    v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return v;
};

test('sculpture : une sphère donne un maillage fermé, tourné vers l’extérieur, au bon volume', () => {
  const prims = [spEll([0.1, 0.2, -0.05], [0.1, 0.1, 0.1])];
  const f = spField(prims);
  const [lo, hi] = spBounds(prims);
  const m = spMesh(f, lo, hi, 0.006);
  const v = volume(m);
  const ref = (4 / 3) * Math.PI * 0.001;
  assert.ok(Math.abs(v - ref) / ref < 0.04, `volume ${v} / ${ref}`);
  // fermé : chaque arête est partagée par deux triangles, dans les deux sens
  const E = new Map();
  for (let t = 0; t < m.idx.length; t += 3) for (let e = 0; e < 3; e++) { const a = m.idx[t + e], b = m.idx[t + (e + 1) % 3]; const k = `${a},${b}`; E.set(k, (E.get(k) || 0) + 1); }
  for (const [k, n] of E) { const [a, b] = k.split(','); assert.equal(n, 1); assert.ok(E.has(`${b},${a}`), 'arête ouverte'); }
  // les valeurs loin de la surface ne sont pas calculées une à une
  assert.ok(m.evals < m.grid * 0.6, `${m.evals} / ${m.grid}`);
  const { N, AO } = spShade(f, m.pos, 0.006);
  for (let i = 0; i < m.pos.length; i += 3) {
    const d = [m.pos[i] - 0.1, m.pos[i + 1] - 0.2, m.pos[i + 2] + 0.05];
    const l = Math.hypot(...d);
    assert.ok((N[i] * d[0] + N[i + 1] * d[1] + N[i + 2] * d[2]) / l > 0.97);
  }
  assert.ok(Math.min(...AO) > 0.9);  // une sphère n'a pas de creux
});

test('sculpture : formes fondues (bras + torse), creux plus sombres, poids de peau', () => {
  const prims = [spEll([0, 0, 0], [0.15, 0.25, 0.1], { bone: 'chest' }), spCone([0.13, 0.18, 0], [0.4, -0.05, 0], 0.05, 0.04, { k: 0.03, bone: 'arm' }), spCone([0.4, -0.05, 0], [0.6, -0.3, 0], 0.04, 0.03, { k: 0.01, bone: 'fore' })];
  const f = spField(prims);
  assert.ok(f(0.25, 0.08, 0) < 0);  // dans le bras
  assert.ok(f(0.3, 0.25, 0) > 0);
  assert.ok(f(0.135, 0.15, 0) <= spSmin(prims[0].d(0.135, 0.15, 0), prims[1].d(0.135, 0.15, 0), 0.03) + 1e-9);
  const [lo, hi] = spBounds(prims);
  const m = spMesh(f, lo, hi, 0.008);
  const { AO } = spShade(f, m.pos, 0.008);
  assert.ok(Math.min(...AO) < 0.9, 'l’aisselle est plus sombre');
  const joint = { chest: [0, -0.2, 0], arm: [0.13, 0.18, 0], fore: [0.4, -0.05, 0] };
  const parent = { arm: 'chest', fore: 'arm' };
  const R = { chest: 0.1, arm: 0.05, fore: 0.04 };
  const names = ['chest', 'arm', 'fore'];
  const own = (v) => f.nearest(m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]).bone;
  const { SI, SW } = spSkin(m.pos, own, joint, parent, R, names);
  for (let v = 0; v < m.pos.length / 3; v++) {
    const s = SW[v * 4] + SW[v * 4 + 1] + SW[v * 4 + 2] + SW[v * 4 + 3];
    assert.ok(Math.abs(s - 1) < 1e-4);
    const x = m.pos[v * 3];
    if (x > 0.55) assert.equal(names[SI[v * 4 + [0, 1, 2].reduce((b, i) => (SW[v * 4 + i] > SW[v * 4 + b] ? i : b), 0)]], 'fore');
    if (x < 0.05 && m.pos[v * 3 + 1] < 0.1) assert.equal(names[SI[v * 4 + [0, 1, 2].reduce((b, i) => (SW[v * 4 + i] > SW[v * 4 + b] ? i : b), 0)]], 'chest');
  }
});
