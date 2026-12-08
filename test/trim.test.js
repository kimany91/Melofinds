import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trimFmt, trimParse, trimClamp, trimShiftLines, trimFitLines, trimPeaks, TRIM_MAX } from '../src/core/trim.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/trim.json', import.meta.url), 'utf8'));

test('extrait : temps écrits et relus à la milliseconde', () => {
  assert.equal(trimFmt(83.0456), '1:23.046');
  assert.equal(trimFmt(0), '0:00.000');
  assert.equal(trimFmt(59.9996), '1:00.000');
  assert.equal(trimParse('1:23.046'), 83.046);
  assert.equal(trimParse('1:23,5'), 83.5);
  assert.equal(trimParse('83.046'), 83.046);
  assert.equal(trimParse(' 0:07 '), 7);
  assert.equal(trimParse('1:75'), null);
  assert.equal(trimParse('abc'), null);
  assert.equal(trimParse(trimFmt(12.345)), 12.345);
});

test('extrait : début et fin jamais croisés, durée gardée entre 1 s et 3 min', () => {
  assert.deepEqual(trimClamp(10.0004, 30, 200, 'start'), { start: 10, end: 30, dur: 20 });
  assert.deepEqual(trimClamp(29.8, 30, 200, 'start'), { start: 29, end: 30, dur: 1 });
  assert.deepEqual(trimClamp(10, 10.2, 200, 'end'), { start: 10, end: 11, dur: 1 });
  assert.deepEqual(trimClamp(0, 0.4, 200, 'end'), { start: 0, end: 1, dur: 1 });
  assert.deepEqual(trimClamp(199.7, 210, 200, 'start'), { start: 199, end: 200, dur: 1 });
  assert.deepEqual(trimClamp(10, 250, 200, 'end'), { start: 20, end: 200, dur: 180 });
  assert.deepEqual(trimClamp(195, 215, 200, 'move'), { start: 180, end: 200, dur: 20 });
  assert.equal(trimClamp(0, 500, 0, 'end').dur, TRIM_MAX);
  assert.deepEqual(trimClamp(-3, 5, 200, 'start'), { start: 0, end: 5, dur: 5 });
});

test('extrait : les paroles suivent le début déplacé', () => {
  const ls = [{ t: 'a', s: 0.2, e: 1.5 }, { t: 'b', s: 1.5, e: 4 }, { t: 'c', s: 9.5, e: 10 }];
  assert.deepEqual(trimShiftLines(ls, 1, 8), [{ t: 'a', s: 0, e: 0.5 }, { t: 'b', s: 0.5, e: 3 }]);
  assert.deepEqual(trimShiftLines(ls, -0.5, 10), [{ t: 'a', s: 0.7, e: 2 }, { t: 'b', s: 2, e: 4.5 }]);
});

test('extrait : forme d’onde', () => {
  const sm = new Float32Array(800);
  sm[100] = -0.5; sm[700] = 0.25;
  assert.deepEqual(trimPeaks(sm, 100, 0, 8, 4), [1, 0, 0, 0.5]);
  assert.deepEqual(trimPeaks(sm, 100, 1, 2, 2), [1, 0]);
});

test('extrait : même calcul que Melofinds PC', () => {
  for (const c of fx.clamp) assert.deepEqual(trimClamp(...c.in), c.out, JSON.stringify(c.in));
  for (const c of fx.fmt) assert.equal(trimFmt(c[0]), c[1]);
});

test('extrait déplacé : une ligne coupée au début garde le vrai moment de ses mots (texte géant)', () => {
  const [l] = trimShiftLines([{ t: 'a b c', s: 1, e: 3, wo: [0, 0.5, 1.2] }], 1.4, 10);
  assert.deepEqual([l.s, l.wo], [0, [0, 0.1, 0.8]]);  // mots à 1,5 s et 2,2 s → 0,1 s et 0,8 s du nouvel extrait
});

test('extrait coupé : la ligne d\'après ne passe jamais en un éclair au cut', () => {
  const L = [{ t: 'a', s: 0.2, e: 2.3 }, { t: 'b', s: 2.3, e: 3.4 }, { t: 'c', s: 3.4, e: 4.5 }];
  // fin à 3,6 s : « c » n'aurait que 0,2 s → retirée, « b » reste jusqu'au cut
  assert.deepEqual(trimShiftLines(L, 0, 3.6, true), [{ t: 'a', s: 0.2, e: 2.3 }, { t: 'b', s: 2.3, e: 3.6 }]);
  // début avancé : « a » coupée au début, il ne resterait que 0,3 s → retirée aussi
  assert.deepEqual(trimShiftLines(L, 2.0, 2.4, true), [{ t: 'b', s: 0.3, e: 1.4 }, { t: 'c', s: 1.4, e: 2.4 }]);
  // assez de temps (0,6 s) : gardée
  assert.equal(trimFitLines(L, 4.0).length, 3);
  // extrait minuscule : on garde quand même quelque chose
  assert.equal(trimFitLines([{ t: 'x', s: 0, e: 3 }], 0.3).length, 1);
});
