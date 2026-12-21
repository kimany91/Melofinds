import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rimeFamily, rimeAnchor, rimeIconOf, trainClock, trainPace, trainTapBpm, trainIsBeat } from '../src/core/rimes.js';

test('rimes : familles à plusieurs syllabes, silhouettes, tempo', () => {
  const fam = rimeFamily('détresse', { n: 10, seed: 1 });
  assert.ok(fam.length >= 8);
  assert.ok(fam.filter((r) => r.multi >= 2).length >= 2);
  assert.ok(!fam.some((r) => ['réflexe', 'herpès', 'délai'].includes(r.w)));  // pas de fausses rimes
  assert.ok(rimeFamily('arbre', { n: 8 }).length >= 6);  // mot rare : des assonances
  assert.ok(!rimeFamily('faire', { n: 20 }).some((r) => r.w === 'refaire'));
  for (let i = 0; i < 20; i++) assert.ok(rimeAnchor({ seed: i + 1 }).family.length >= 6);
  assert.equal(rimeIconOf('les arbres'), 'tree-deciduous');
  assert.equal(rimeIconOf('oiseau'), 'bird');
  assert.equal(trainPace(140), 70);
  assert.equal(trainPace(90), 90);
  const c = trainClock(10, { bpm: 140, bars: 4 });
  assert.equal(Math.floor(c.beat), 11);
  assert.equal(c.fam, 0);
  assert.equal(trainTapBpm([0, 0.5, 1, 1.5]), 120);
  assert.equal(trainTapBpm([0, 0.3, 1.4]), null);
  assert.ok(trainIsBeat('Ninho Type Beat "Lune" | Instru Rap 2026'));
  assert.ok(!trainIsBeat('how to make a drill beat tutorial'));
});
