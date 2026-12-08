import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fxState, fxSeed, fxWarp, PROMO_FX, PROMO_WARPS } from '../src/core/textfx.js';

// Calculé par Melofinds PC (pc/mf_textfx.py) : l'aperçu du téléphone doit être image par image la vidéo du PC
const cases = JSON.parse(readFileSync(new URL('./fixtures/textfx.json', import.meta.url)));

test('animations des paroles : identiques à Melofinds PC, image par image', () => {
  assert.deepEqual(new Set(cases.map((c) => c.fx)), new Set(Object.keys(PROMO_FX)));
  for (const c of cases) {
    assert.equal(fxSeed(c.text, c.i), c.seed, c.text);
    c.states.forEach((want, k) => assert.deepEqual(fxState(c.fx, k, c.d, [...c.text].length, c.seed), want, `${c.fx} image ${k}`));
  }
});

test('animations : apparition puis texte lisible (sauf secousses voulues)', () => {
  const n = 14;
  const at = (fx, k) => fxState(fx, k, 3, n, 1234);
  assert.equal(at('arcade', 0).reveal, 1);  // lettre par lettre
  assert.equal(at('arcade', 60).reveal, -1);
  assert.ok(at('gothique', 1).dy < -20 && at('gothique', 1).blur > 0);  // descend en sortant du flou
  assert.equal(at('gothique', 20).blur, 0);
  assert.ok(at('glitch', 2).split > 0);  // séparation rouge / cyan au début
  assert.deepEqual(at('aucune', 5), at('aucune', 50));
  for (const fx of Object.keys(PROMO_FX)) assert.ok(at(fx, 75).alpha > 0.2 || fx === 'glitch' || fx === 'neon', fx);
});

test('animations sobres : l’effet ne joue qu’à l’apparition, puis le texte reste net et immobile', () => {
  const still = { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0, alpha: 1, blur: 0, reveal: -1, split: 0, gx: 0, gy: 0, ga: 0, glow: 0 };
  for (const fx of ['pop', 'zoom', 'rebond', 'glitch', 'lag', 'gothique']) {
    for (let k = 15; k < 90; k++) assert.deepEqual(fxState(fx, k, 3, 14, 99), still, `${fx} image ${k}`);
  }
  for (let k = 0; k < 90; k++) {
    const g = fxState('glitch', k, 3, 14, 99);
    assert.ok(g.split <= 6 && Math.abs(g.dx) <= 6 && g.alpha === 1);  // petit décalage, jamais de flash
    const tr = fxState('tremble', k, 3, 14, 99);
    assert.ok(Math.abs(tr.dx) <= 2.5 && Math.abs(tr.rot) <= 0.4);
  }
  assert.ok(fxState('neon', 30, 3, 14, 99).glow === 1 && fxState('neon', 30, 3, 14, 99).alpha === 1);
});

// Calculé par Melofinds PC (mf_textfx.warp) : les déformations du site = celles de la vidéo du PC
const warps = JSON.parse(readFileSync(new URL('./fixtures/warp.json', import.meta.url)));

test('déformations du texte : identiques à Melofinds PC, image par image', () => {
  assert.deepEqual(new Set(warps.map((c) => c.warp)), new Set(Object.keys(PROMO_WARPS)));
  for (const c of warps) for (const [k, want] of c.frames) assert.deepEqual(fxWarp(c.warp, k, c.seed), want, `${c.warp} image ${k}`);
});

test('déformations : le texte est vraiment découpé (tranches qui glissent, colonnes étirées en pics)', () => {
  assert.equal(fxWarp('aucune', 5, 1), null);
  const tr = fxWarp('tranches', 0, 42);  // salve à l'apparition
  assert.ok(tr.rows.length >= 2 && tr.rows[0][0] === 0 && tr.rows[tr.rows.length - 1][1] === 1);
  assert.ok(tr.rows.some((r) => Math.abs(r[2]) >= 18));
  const pics = fxWarp('pics', 10, 42).cols;
  assert.equal(pics.length, 48);
  assert.ok(Math.max(...pics.map((c) => c[2])) > 1.8 && Math.min(...pics.map((c) => c[2])) >= 1);  // de vrais pics, jamais écrasé
  const a = fxWarp('onde', 0, 42).rows.map((r) => r[2]);
  const b = fxWarp('onde', 6, 42).rows.map((r) => r[2]);
  assert.notDeepEqual(a, b);  // l'onde avance
});
