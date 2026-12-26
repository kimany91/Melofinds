import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/core/machine.js';

const { MACHINE_STATIONS, MACHINE_SHAPES, machineSculpt, machineYaw, tapisPose, TAPIS, pageLeaf } = M;

test('chaque poste a un nom, une icône, une forme et une couleur', () => {
  const ids = new Set();
  for (const s of MACHINE_STATIONS) {
    assert.ok(s.label && s.icon && s.hint, s.id);
    assert.equal(s.pos.length, 3, s.id);
    assert.equal(s.sign.length, 5, s.id);
    assert.ok(Number.isFinite(machineYaw(s)), s.id);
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

test('le tapis avance de gauche à droite', () => {
  const poses = Array.from({ length: 21 }, (_, i) => tapisPose(i / 20));
  for (const p of poses) assert.ok(Object.values(p).every((v) => typeof v !== 'number' || Number.isFinite(v)));
  assert.ok(TAPIS.x1 > TAPIS.x0);
});

test('passage machine ↔ page : la page est intacte à 0, invisible à 1', () => {
  for (const how of ['door', 'dive']) {
    assert.deepEqual(pageLeaf(0, how), { t: '', o: 1 });
    assert.equal(pageLeaf(1, how).o, 0);
    let last = 1;
    for (let p = 0.05; p <= 1; p += 0.05) { const { o } = pageLeaf(p, how); assert.ok(o <= last + 1e-9 && o >= 0); last = o; }
  }
});
