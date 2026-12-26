import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/core/machine.js';

const { MACHINE_STATIONS, MACHINE_SHAPES, machineSculpt, machineLayout, MEUBLE, TAPIS, slatFlip, risePose, plunge, swapPose, swapTime, traceLoops, loopArea, solidMesh } = M;

test('chaque poste a un nom, une icône, une forme et une couleur', () => {
  const ids = new Set();
  for (const s of MACHINE_STATIONS) {
    assert.ok(s.label && s.icon && s.hint, s.id);
    assert.ok(s.tall > 0 && s.wide > 0, s.id);
    assert.ok(!ids.has(s.id), `doublon ${s.id}`);
    ids.add(s.id);
  }
  for (const id of ['search', 'promo', 'sounds', 'saved', 'history', 'recs', 'train', 'pc', 'verify']) assert.ok(ids.has(id), id);
});

test('toutes les formes se sculptent : volume non vide, index et nombres valides', () => {
  for (const id of MACHINE_SHAPES) {
    const g = machineSculpt(id, 0.2, 0x884422, 0xeeddcc);
    const n = g.pos.length / 3;
    assert.ok(n > 100, `${id} : ${n} points`);
    assert.equal(g.nor.length, g.pos.length, id);
    assert.equal(g.idx.length % 3, 0, id);
    assert.ok(g.idx.every((i) => i < n), id);
    assert.ok(g.pos.every(Number.isFinite) && g.nor.every(Number.isFinite), id);
  }
});

test('le meuble : chaque poste a sa niche, sans chevauchement, à toutes les tailles', () => {
  const all = MACHINE_STATIONS.map((s) => s.id);
  assert.ok(TAPIS.x1 > TAPIS.x0 && TAPIS.x1 <= MEUBLE.bay);
  for (const portrait of [false, true]) for (let n = 3; n <= all.length; n++) {
    const L = machineLayout(all.slice(0, n), portrait);
    assert.equal(L.cells.length, n - 1);
    for (const [i, a] of L.cells.entries()) {
      assert.ok(a.x - a.w / 2 >= L.x0 - 1e-9 && a.x + a.w / 2 <= L.x1 + 1e-9 && a.y >= L.y0, a.id);
      if (portrait) assert.ok(a.y + L.row <= 1e-9, a.id); else assert.ok(a.y < 0 || Math.abs(a.x) - a.w / 2 >= MEUBLE.bay - 1e-9, a.id);
      for (const b of L.cells.slice(i + 1)) assert.ok(a.y !== b.y || Math.abs(a.x - b.x) >= (a.w + b.w) / 2 - 1e-9, `${a.id} ${b.id}`);
    }
  }
});

test('Melofinds PC : FLmake, Réglages et Appareils ont leur étage, aligné sur le reste', () => {
  const ids = MACHINE_STATIONS.map((s) => s.id).filter((x) => x !== 'phone'), L = machineLayout(ids, false), web = machineLayout(ids.filter((x) => !['flmake', 'settings', 'devices'].includes(x)), false);
  assert.equal(L.y0, -L.row); assert.equal(web.y0, 0);
  assert.deepEqual(L.cells.filter((c) => c.y < 0).map((c) => c.id), ['flmake', 'settings', 'devices']);
  assert.equal(L.cells.find((c) => c.id === 'settings').x, 0);
  assert.deepEqual(L.cells.filter((c) => c.y >= 0), web.cells);  // le reste ne bouge pas
});

test('passages : tout est à sa place au repos, parti à la fin', () => {
  for (const d of [0, 0.4, 1]) {
    assert.equal(slatFlip(0, d), 0); assert.ok(Math.abs(slatFlip(1, d) - Math.PI) < 1e-9);
  }
  for (const f of [(k) => risePose(k, 0.7), (k) => swapPose(k, 1, 0.3)]) {
    const a = f(0), b = f(1);
    for (const k of ['x', 'y', 'z', 'rx', 'ry', 'rz']) assert.ok(Math.abs(a[k]) < 1e-9, k);
    assert.equal(a.s, 1); assert.equal(a.o, 1); assert.equal(b.o, 0); assert.ok(b.z < -2);
  }
});

test('entrer dans un objet : la caméra part du menu, finit à la porte et ne recule jamais', () => {
  assert.ok(Math.abs(plunge(30, 0.6, 0) - 30) < 1e-9 && Math.abs(plunge(30, 0.6, 1) - 0.6) < 1e-9);
  let d = 31; for (let i = 0; i <= 20; i++) { const n = plunge(30, 0.6, i / 20); assert.ok(n < d); d = n; }
});

test('contours : un anneau donne deux boucles, l’extérieur et le trou en sens contraire', () => {
  const w = 60, a = new Uint8Array(w * w);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const r = Math.hypot(x - 30, y - 30); a[y * w + x] = Math.max(0, Math.min(255, 127.5 + 127.5 * Math.min(22 - r, r - 10))); }
  const L = traceLoops(a, w, w), ar = L.map(loopArea).sort((p, q) => Math.abs(q) - Math.abs(p));
  assert.equal(L.length, 2);
  assert.ok(ar[0] * ar[1] < 0);
  assert.ok(Math.abs(Math.abs(ar[0]) - Math.PI * 484) < 40 && Math.abs(Math.abs(ar[1]) - Math.PI * 100) < 20, String(ar));
});

test('le bloc et le creux sont des volumes fermés, faces vers l’extérieur', () => {
  for (const tray of [false, true]) {
    const m = solidMesh(tray), h = [2, 1, 0.3], P = [0.2, 0.05, 0.1, 0.2], pos = [];
    for (let i = 0; i < m.n; i++) {
      const [sx, sy, dx, dy] = m.aC.slice(i * 4, i * 4 + 4), [ob, ot] = m.aOff.slice(i * 3, i * 3 + 3), [zh, zb, zd] = m.aZk.slice(i * 3, i * 3 + 3), o = ob * P[1] + ot * P[2];
      pos.push([sx * (h[0] - Math.max(P[0], o)) + dx * Math.max(P[0] - o, 0), sy * (h[1] - Math.max(P[0], o)) + dy * Math.max(P[0] - o, 0), zh * h[2] + zb * P[1] + zd * P[3]]);
    }
    let vol = 0;
    for (let i = 0; i < m.idx.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => pos[m.idx[i + k]]); vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; }
    const full = 4 * 2 * 0.6, want = tray ? full - 3.7 * 1.7 * 0.2 : full;
    assert.ok(Math.abs(vol - want) < 0.12, `${tray} ${vol} ${want}`);
  }
});

test('d’une page à l’autre : un objet ne traverse le mur que si sa lame est presque de profil', () => {
  for (const x of [0, 0.3, 0.7, 1]) for (const dir of [-1, 1]) {
    assert.equal(swapTime(dir < 0 ? 0 : 1, x, dir), 0);
    assert.equal(swapTime(dir < 0 ? 1 : 0, x, dir), 1);
    for (let s = 0; s <= 1; s += 0.01) { const z = swapPose(swapTime(s, x, dir), dir, 0.5).z; if (z < -0.7 && z > -2) assert.ok(Math.abs(Math.cos(slatFlip(s, x))) < 0.75, `x ${x} dir ${dir} s ${s.toFixed(2)} z ${z.toFixed(2)} cos ${Math.cos(slatFlip(s, x)).toFixed(2)}`); }
  }
});
