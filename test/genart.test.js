import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GEN_FPS, GEN_SR, GEN_STYLES, GEN_PALETTE_NAMES, genFeatures, genFrame } from '../src/core/genart.js';

// un coup de kick (60 Hz) toutes les 0,5 s + un peu d'aigus, 4 s
function kick() {
  const n = GEN_SR * 4;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / GEN_SR;
    x[i] = 0.6 * Math.sin(2 * Math.PI * 60 * t) * Math.exp(-12 * (t % 0.5)) + 0.02 * Math.sin(2 * Math.PI * 3000 * t);
  }
  return x;
}
const feats = genFeatures(kick());

test('fond généré : les coups du son sont retrouvés, réguliers', () => {
  assert.equal(feats.length, 4 * GEN_FPS);
  const hits = [];
  for (let i = 1; i < feats.length; i++) if (feats[i].beat > 0.5 && feats[i - 1].beat <= 0.5) hits.push(i);
  assert.ok(hits.length >= 6, String(hits));
  for (let i = 1; i < hits.length; i++) assert.ok(Math.abs((hits[i] - hits[i - 1]) / GEN_FPS - 0.5) < 0.07, String(hits));
  assert.ok(feats.every((f, i) => i === 0 || f.phase > feats[i - 1].phase), 'la phase avance toujours');
  assert.ok(feats.every((f) => ['b', 'm', 'h', 'beat'].every((k) => f[k] >= 0 && f[k] <= 1)));
});

test('fond généré : chaque style et chaque palette dessine une image, qui bouge', () => {
  const w = 36;
  const h = 64;
  for (const style of Object.keys(GEN_STYLES)) {
    for (const pal of Object.keys(GEN_PALETTE_NAMES)) {
      const out = genFrame(style, pal, feats[10], w, h, new Uint8ClampedArray(w * h * 4));
      assert.equal(out.length, w * h * 4);
      assert.equal(out[3], 255);
    }
    const a = genFrame(style, 'neon', feats[10], w, h, new Uint8ClampedArray(w * h * 4));
    const b = genFrame(style, 'neon', feats[70], w, h, new Uint8ClampedArray(w * h * 4));
    let d = 0;
    for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]);
    assert.ok(d / a.length > 1, style);
  }
  const lum = (f) => genFrame('aurore', 'feu', f, w, h, new Uint8ClampedArray(w * h * 4)).reduce((s, v) => s + v, 0);
  const coup = feats.reduce((m, f) => (f.beat > m.beat ? f : m));
  const calme = feats.reduce((m, f) => (f.b + f.beat < m.b + m.beat ? f : m));
  assert.ok(lum(coup) > lum(calme), 'plus lumineux sur un coup');
});
