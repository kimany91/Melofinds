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
    c.states.forEach((want, k) => assert.deepEqual(fxState(c.fx, k, c.d, [...c.text].length, c.seed, c.text), want, `${c.fx} image ${k}`));
  }
});

test('animations : apparition puis texte lisible (sauf secousses voulues)', () => {
  const n = 14;
  const at = (fx, k) => fxState(fx, k, 3, n, 1234);
  assert.equal(at('arcade', 0).reveal, 0);  // lettre par lettre, chaque lettre en fondu
  assert.equal(at('arcade', 0).rr, 1);
  assert.ok(at('arcade', 1).ra > 0 && at('arcade', 1).ra < 1);
  assert.equal(at('arcade', 60).reveal, -1);
  assert.ok(at('gothique', 1).dy < -10 && at('gothique', 1).blur > 0);  // descend en sortant du flou
  assert.equal(at('gothique', 20).blur, 0);
  assert.ok(at('glitch', 2).split > 0);  // léger dédoublement au début
  assert.deepEqual(at('aucune', 5), at('aucune', 50));
  for (const fx of Object.keys(PROMO_FX)) assert.ok(fxState(fx, 75, 3, n, 1234, 'VERT VERT VERT').alpha > 0.2, fx);
});

test('mot à mot : les mots arrivent l’un après l’autre en fondu, puis toute la ligne reste', () => {
  const text = 'ON FAIT DES SOUS';
  const at = (k) => fxState('cascade', k, 2, [...text].length, 7, text);
  assert.deepEqual([at(0).reveal, at(0).rr, at(0).ra], [0, 2, 0]);  // « ON » commence
  const starts = new Set();
  for (let k = 0; k < 60; k++) { const s = at(k); if (s.reveal >= 0) starts.add(s.reveal); }
  assert.deepEqual([...starts], [0, 3, 8, 12]);  // ON, FAIT, DES, SOUS : début de chaque mot
  assert.equal(at(59).reveal, -1);
  assert.equal(fxState('cascade', 3, 2, 4, 7, 'SEUL').reveal, -1);  // un seul mot : simple fondu
});

test('fondu / montée / glisse : entrée douce, sortie en fondu à la fin de la phrase', () => {
  for (const fx of ['fondu', 'montee', 'glisse']) {
    assert.equal(fxState(fx, 0, 2, 10, 1).alpha, 0, fx);
    assert.equal(fxState(fx, 30, 2, 10, 1).alpha, 1, fx);
    assert.ok(fxState(fx, 59, 2, 10, 1).alpha < 0.5, fx);  // s'efface juste avant la phrase suivante
    assert.equal(fxState(fx, 15, 0.6, 10, 1).alpha, 1, fx);  // phrase courte : pas de sortie (reste lisible)
  }
  assert.ok(fxState('montee', 1, 2, 10, 1).dy > 10 && fxState('montee', 20, 2, 10, 1).dy === 0);
  assert.ok(fxState('glisse', 1, 2, 10, 1).dx < -10 && fxState('glisse', 20, 2, 10, 1).dx === 0);
  assert.ok(fxState('choc', 0, 2, 10, 1).sx > 1.15 && fxState('choc', 5, 2, 10, 1).sx === 1);
});

test('animations sobres : l’effet ne joue qu’à l’apparition, puis le texte reste net et immobile', () => {
  const still = { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0, alpha: 1, blur: 0, reveal: -1, rr: 0, ra: 0, split: 0, gx: 0, gy: 0, ga: 0, glow: 0 };
  for (const fx of ['pop', 'zoom', 'choc', 'rebond', 'glitch', 'lag', 'gothique', 'fondu', 'montee', 'glisse', 'arcade', 'cascade']) {
    for (let k = 20; k < 80; k++) assert.deepEqual(fxState(fx, k, 3, 14, 99, 'VERT VERT VERT'), still, `${fx} image ${k}`);
  }
  for (let k = 0; k < 90; k++) {
    const g = fxState('glitch', k, 3, 14, 99);
    assert.ok(g.split <= 4 && Math.abs(g.dx) <= 5 && g.alpha === 1);  // petit dédoublement, jamais de flash
    const tr = fxState('tremble', k, 3, 14, 99);
    assert.ok(Math.abs(tr.dx) <= 1.5 && Math.abs(tr.rot) <= 0.2);
    const ne = fxState('neon', k, 3, 14, 99);
    assert.ok(k < 2 || ne.alpha >= fxState('neon', k - 1, 3, 14, 99).alpha);  // la lueur ne clignote plus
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

test('nouvelles déformations : marquées mais lisibles (rien ne disparaît, ça se remet en place)', () => {
  for (const seed of [42, 7, 99001]) {
    // coupure / biais / étiré : à l'apparition, puis le texte se remet net
    for (const w of ['coupure', 'biais', 'etire']) {
      assert.ok(fxWarp(w, 0, seed), w);
      assert.equal(fxWarp(w, 10, seed), null, w);
    }
    const cu = fxWarp('coupure', 0, seed).rows;
    assert.equal(cu.length, 2);
    assert.ok(cu[0][2] < 0 && cu[1][2] > 0);  // les deux moitiés glissent en sens contraire
    assert.equal(fxWarp('etire', 0, seed).cols[0][2], 1.46);
    for (let k = 0; k < 120; k++) {
      const s = fxWarp('signal', k, seed).rows;
      assert.equal(s.length, 24);
      assert.ok(s.every((r) => r[3] >= 0.15 && Math.abs(r[2]) <= 45));  // bandes jamais effacées en entier
      const e = fxWarp('encre', k, seed);
      assert.equal(e.pin, 'drip');  // l'encre coule vers le bas
      assert.ok(e.cols.every((c) => c[2] >= 1 && c[2] <= 2.4));
      const ep = fxWarp('epines', k, seed);
      assert.equal(ep.pin, 'spike');  // les épines montent
      assert.ok(ep.cols.every((c) => c[2] >= 1 && c[2] <= 2.6));
    }
    const grow = (k) => Math.max(...fxWarp('encre', k, seed).cols.map((c) => c[2]));
    assert.ok(grow(30) > grow(2) && grow(60) === grow(90));  // coule lentement, puis reste
  }
});
