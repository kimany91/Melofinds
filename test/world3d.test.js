import { test } from 'node:test';
import assert from 'node:assert/strict';
import { w3dWorld, w3dRoute, w3dCam, w3dHeight, w3dSlope, w3dRiverDist, w3dClean, w3dGrade, w3dPerlin,
  W3D_BIOMES, W3D_CAMS, W3D_GRADES } from '../src/core/world3d.js';

const ALL = { chateau: { on: true }, cachot: { on: true }, chaines: { on: true }, ruines: { on: true }, cristaux: { on: true }, lanternes: { on: true }, statues: { on: true } };

test('monde 3D : même réglage = même monde, autre graine = autre monde', () => {
  const a = w3dWorld({ seed: 7, biome: 'collines' });
  const b = w3dWorld({ seed: 7, biome: 'collines' });
  const c = w3dWorld({ seed: 8, biome: 'collines' });
  assert.deepEqual(Array.from(a.H.slice(0, 500)), Array.from(b.H.slice(0, 500)));
  assert.equal(a.objects.length, b.objects.length);
  assert.notDeepEqual(Array.from(a.H.slice(0, 500)), Array.from(c.H.slice(0, 500)));
  const n = w3dPerlin(3);
  for (let k = 0; k < 200; k++) { const v = n(k * 0.37, k * 0.11); assert.ok(v >= -1 && v <= 1); }
});

test('monde 3D : les montagnes montent plus haut que la plaine', () => {
  const span = (w) => Math.max(...w.H) - Math.min(...w.H);
  assert.ok(span(w3dWorld({ seed: 3, biome: 'montagnes' })) > span(w3dWorld({ seed: 3, biome: 'plaine' })) * 2);
  // un réglage précis l'emporte sur le biome
  const flat = w3dWorld({ seed: 3, biome: 'montagnes', terrain: { mountains: 0, hills: 0 } });
  assert.ok(span(flat) < span(w3dWorld({ seed: 3, biome: 'montagnes' })) / 3);
});

test('monde 3D : chaque chose à sa place (pas d’arbre dans l’eau ni dans la rivière, château au sec en hauteur)', () => {
  for (const biome of Object.keys(W3D_BIOMES)) {
    const w = w3dWorld({ seed: 11, biome, props: ALL, trees: { density: 0.8 }, flowers: { on: true, density: 0.8 } });
    for (const o of w.objects) {
      if (o.k === 'arbre' || o.k === 'fleur') {
        assert.ok(w3dHeight(w, o.x, o.z) > w.water + 0.5, `${biome} ${o.k} dans l'eau`);
        if (w.river.length) assert.ok(w3dRiverDist(w, o.x, o.z) > w.riverWidth, `${biome} ${o.k} dans la rivière`);
      }
      if (o.k === 'arbre') assert.ok(w3dSlope(w, o.x, o.z) <= 0.95);
      assert.ok(Math.abs(o.x) <= w.L / 2 && Math.abs(o.z) <= w.L / 2);
    }
    const ch = w.objects.find((o) => o.k === 'chateau');
    assert.ok(ch, `${biome} : pas de château`);
    assert.ok(ch.y > w.water + 2);
    const trees = w.objects.filter((o) => o.k === 'arbre');
    for (const t of trees) assert.ok(Math.hypot(t.x - ch.x, t.z - ch.z) > 20 * ch.s, `${biome} arbre dans le château`);
  }
});

test('monde 3D : la rivière coule de haut en bas', () => {
  const w = w3dWorld({ seed: 5, biome: 'collines', terrain: { river: true } });
  assert.ok(w.river.length > 20);
  for (let k = 1; k < w.river.length; k++) assert.ok(w.river[k].y <= w.river[k - 1].y + 0.6);
});

test('monde 3D : la caméra ne traverse jamais le sol, l’itinéraire remplit la durée', () => {
  for (const biome of ['plaine', 'montagnes', 'canyon', 'ile']) for (const style of Object.keys(W3D_CAMS)) {
    const w = w3dWorld({ seed: 21, biome, props: ALL, camera: { style } });
    const r = w3dRoute(w, 12);
    assert.equal(r.frames, 360);
    let moved = 0;
    let prev = w3dCam(r, 0);
    for (let t = 0; t <= 12; t += 0.05) {
      const c = w3dCam(r, t);
      const g = Math.max(w.water, w3dHeight(w, c.x, c.z));
      assert.ok(c.y > g + 0.5, `${biome}/${style} sous le sol à ${t.toFixed(2)} s`);
      assert.ok(Number.isFinite(c.lx + c.ly + c.lz + c.roll));
      const step = Math.hypot(c.x - prev.x, c.z - prev.z);
      assert.ok(step < 6, `${biome}/${style} saut de caméra ${step.toFixed(1)}`);
      moved += step;
      prev = c;
    }
    assert.ok(moved > (style === 'promenade' ? 15 : 60), `${biome}/${style} caméra immobile (${moved.toFixed(0)})`);
  }
});

test('monde 3D : à pied, le chemin est dégagé et éclairé par les lanternes', () => {
  const w = w3dWorld({ seed: 9, biome: 'collines', props: ALL, trees: { density: 1 }, camera: { style: 'promenade' } });
  const r = w3dRoute(w, 15);
  const trees = r.objects.filter((o) => o.k === 'arbre');
  for (const [x, z] of r.path) for (const t of trees) assert.ok(Math.hypot(t.x - x, t.z - z) > 2, 'arbre sur le chemin');
  assert.ok(r.objects.some((o) => o.k === 'lanterne'));
  // le monde lui-même n'est pas modifié : on peut recalculer l'itinéraire
  const n = w.objects.length;
  w3dRoute(w, 15);
  assert.equal(w.objects.length, n);
});

test('monde 3D : réglages nettoyés et étalonnage', () => {
  const c = w3dClean({ biome: 'xx', terrain: { mountains: 9, water: -1 }, trees: { types: ['sapin', 'faux'] }, camera: { style: 'nope' } });
  assert.equal(c.biome, 'collines');
  assert.equal(c.terrain.mountains, 1);
  assert.equal(c.terrain.water, 0);
  assert.deepEqual(c.trees.types, ['sapin']);
  assert.equal(c.camera.style, 'drone');
  const g = w3dGrade({ preset: 'matrix' });
  assert.equal(g.keep, true);
  assert.equal(g.keepHue, 120);
  assert.equal(g.keepRest, 'noir');
  const g2 = w3dGrade({ preset: 'matrix', keepHue: 200, grain: 5 });
  assert.equal(g2.keepHue, 200);
  assert.equal(g2.grain, 1);
  for (const p of Object.keys(W3D_GRADES)) assert.equal(w3dGrade({ preset: p }).preset, p);
});

test('monde 3D : le regard tourne comme un vrai panoramique (jamais de coup de fouet) et l’horizon reste dans l’image', () => {
  for (const biome of ['collines', 'montagnes', 'ile']) for (const style of ['drone', 'rase', 'promenade', 'orbite']) {
    const w = w3dWorld({ seed: 11, biome, props: { chateau: { on: true }, ruines: { on: true }, statues: { on: true }, chaines: { on: true } }, camera: { style } });
    const r = w3dRoute(w, 20);
    let prev = null;
    for (let f = 0; f < r.frames; f++) {
      const c = w3dCam(r, f / 30);
      const d = [c.lx - c.x, c.ly - c.y, c.lz - c.z];
      const l = Math.hypot(...d);
      const n = d.map((v) => v / l);
      const u = f / (r.frames - 1);
      if (u > 0.15 && u < 0.88) assert.ok(Math.asin(n[1]) > -0.6, `${biome}/${style} : caméra trop penchée vers le sol (${(Math.asin(n[1]) * 57).toFixed(0)}°)`);
      if (prev) {
        const deg = Math.acos(Math.min(1, n[0] * prev[0] + n[1] * prev[1] + n[2] * prev[2])) * 57.3 * 30;
        assert.ok(deg < 55, `${biome}/${style} : le regard tourne à ${deg.toFixed(0)}°/s`);
      }
      prev = n;
    }
  }
});
