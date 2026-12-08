import { test } from 'node:test';
import assert from 'node:assert/strict';
import { w3dWorld, w3dRoute, w3dCam, w3dHeight, w3dGround, w3dSlope, w3dRiverDist, w3dClean, w3dGrade, w3dPerlin, w3dTheme, w3dOnRoad, w3dInCity, W3D_THEMES,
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
    if (w.city && !ch) continue;  // en ville, le château n'a pas toujours la place (il n'y est pas par défaut)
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

test('monde 3D : la caméra démarre déjà lancée (pas de temps mort au début)', () => {
  for (const style of Object.keys(W3D_CAMS)) {
    if (style === 'orbite') continue;
    const w = w3dWorld({ seed: 21, biome: 'plaine', props: ALL, camera: { style } });
    const r = w3dRoute(w, 12);
    const d = (a, b) => { const p = w3dCam(r, a), q = w3dCam(r, b); return Math.hypot(p.x - q.x, p.z - q.z); };
    const first = d(0, 0.25);
    const mid = d(5.75, 6);
    assert.ok(first > mid * 0.5, `${style} : ${first.toFixed(2)} au départ contre ${mid.toFixed(2)} au milieu`);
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

test('monde 3D : rien ne flotte ni ne s’enfonce (hauteur = le maillage affiché, base posée au point le plus bas)', () => {
  for (const biome of ['montagnes', 'collines', 'canyon', 'ile']) {
    const w = w3dWorld({ seed: 13, biome, props: ALL, terrain: { river: true }, trees: { density: 0.9 }, rocks: { on: true, density: 0.8 } });
    const N = w.N;
    // au milieu d'une case, sur la diagonale du maillage : la moyenne des deux sommets de la diagonale
    for (let k = 0; k < 50; k++) {
      const i = 3 + ((k * 37) % (N - 6)), j = 3 + ((k * 53) % (N - 6));
      const x = ((i + 0.5) / (N - 1) - 0.5) * w.L, z = ((j + 0.5) / (N - 1) - 0.5) * w.L;
      const want = (w.H[j * N + i + 1] + w.H[(j + 1) * N + i]) / 2;
      assert.ok(Math.abs(w3dHeight(w, x, z) - want) < 1e-3, `${biome} hauteur ≠ maillage`);
    }
    for (const o of w.objects) {
      if (o.k === 'arbre') assert.ok(o.y <= w3dGround(w, o.x, o.z, 0.7 * o.s) + 1e-6, `${biome} arbre en l'air`);
      if (o.k === 'arbre') assert.ok(o.y > w3dGround(w, o.x, o.z, 0.7 * o.s) - 0.5 * o.s, `${biome} arbre enterré`);
      if (o.k === 'rocher') { const g = w3dHeight(w, o.x, o.z); assert.ok(o.y < g && o.y > g - o.s, `${biome} rocher mal posé`); }
      if (o.k === 'cristal' || o.k === 'fleur' || o.k === 'herbe') assert.ok(o.y <= w3dHeight(w, o.x, o.z), `${biome} ${o.k} en l'air`);
      if (o.k === 'chaineciel') assert.ok(Math.abs(o.y - w3dGround(w, o.x, o.z, 1.2 * (w.L / 480))) < 1e-6 && o.top > o.y + 50, `${biome} chaîne qui pend dans le vide`);
      if (o.k === 'chateau' || o.k === 'ruines' || o.k === 'cachot' || o.k === 'statue') {
        // le sol est plat sous toute l'emprise (tours d'angle du château comprises)
        const R = { chateau: 28, ruines: 10, cachot: 10, statue: 4 }[o.k] * o.s;
        for (let a = 0; a < 16; a++) for (const f of [0.5, 1]) {
          const g = w3dHeight(w, o.x + Math.cos(a) * R * f, o.z + Math.sin(a) * R * f);
          assert.ok(Math.abs(g - o.y) < 0.6, `${biome} ${o.k} : sol pas plat sous l'emprise (${(g - o.y).toFixed(2)})`);
        }
        if (w.river.length && o.k !== 'statue') assert.ok(w3dRiverDist(w, o.x, o.z) > R, `${biome} ${o.k} sur la rivière`);
      }
    }
  }
});

test('monde 3D : les thèmes tout faits se construisent, tout est posé au sol, la ville garde ses rues libres', () => {
  const keys = Object.keys(W3D_THEMES);
  assert.ok(keys.length >= 12, 'au moins une douzaine de thèmes');
  for (const k of keys) {
    const cfg = w3dTheme(k, 3);
    assert.equal(cfg.theme, k);
    assert.ok(W3D_BIOMES[cfg.biome], `${k} : biome inconnu`);
    const w = w3dWorld(cfg);
    assert.ok(w.objects.length > 20, `${k} : monde vide`);
    for (const o of w.objects) {
      assert.ok(Number.isFinite(o.x) && Number.isFinite(o.y) && Number.isFinite(o.z), `${k} : ${o.k} mal placé`);
      if (o.k === 'arbre') {
        const g = w3dHeight(w, o.x, o.z);
        assert.ok(o.y <= g + 0.05 && o.y > g - 3 * o.s, `${k} : arbre ${o.t} pas posé (${o.y.toFixed(2)} / sol ${g.toFixed(2)})`);
      }
    }
    const cam = w3dCam(w3dRoute(w, 20), 10);
    assert.ok(cam && Object.values(cam).flat().every((v) => typeof v !== 'number' || Number.isFinite(v)), `${k} : caméra`);
  }
  // la ville : immeubles hors chaussée, sur un sol plat ; balade à pied sur les rues ou dans les parcs
  const w = w3dWorld(w3dTheme('ville', 5));
  assert.ok(w.city, 'ville : pas de quadrillage');
  const blds = w.objects.filter((o) => o.k === 'immeuble');
  assert.ok(blds.length >= 8, 'ville : trop peu d’immeubles');
  for (const b of blds) {
    for (const [dx, dz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [0, 0]]) {
      const x = b.x + dx * b.w, z = b.z + dz * b.d;
      assert.ok(!w3dOnRoad(w, x, z), 'ville : immeuble sur la rue');
      assert.ok(Math.abs(w3dHeight(w, x, z) - b.y) < 0.3, 'ville : immeuble pas à plat');
    }
  }
  for (const seed of [1, 3, 21]) {  // à pied en ville : jamais à travers un immeuble
    const cfg = w3dTheme('ville', seed); cfg.camera.style = 'promenade';
    const wv = w3dWorld(cfg), r = w3dRoute(wv, 30);
    for (let t = 0; t < 30; t += 0.1) {
      const c = w3dCam(r, t);
      assert.ok(!wv.objects.some((o) => o.k === 'immeuble' && Math.abs(c.x - o.x) < o.w / 2 && Math.abs(c.z - o.z) < o.d / 2), `ville ${seed} : la balade traverse un immeuble à ${t.toFixed(1)} s`);
    }
  }
  for (const o of w.objects) if (o.k === 'arbre' && w3dInCity(w, o.x, o.z, -1)) assert.ok(!(w3dOnRoad(w, o.x, o.z, -w.city.walk) ), 'ville : arbre sur la chaussée');
});

test('monde 3D : chaque « Nouveau monde » varie le lieu, chaque « Autre itinéraire » change de mouvement, la caméra reste au-dessus du sol', () => {
  const v = new Set();
  for (let s = 2; s < 14; s++) { const c = w3dTheme('montagnes', s); v.add(`${c.sky}|${c.camera.style}|${c.terrain.mountains.toFixed(2)}`); }
  assert.ok(v.size >= 8, 'les variantes se ressemblent trop');
  assert.deepEqual(w3dTheme('plage', 1), w3dTheme('plage', 1), 'même graine = même monde');
  const shapes = new Set();
  const w = w3dWorld(w3dTheme('montagnes', 1));
  for (const style of ['drone', 'rase', 'promenade', 'orbite']) for (let cs = 2; cs < 12; cs++) {
    w.cfg.camera.style = style; w.cfg.camera.seed = cs;
    const r = w3dRoute(w, 15);
    shapes.add(r.shape);
    for (let t = 0; t < 15; t += 0.25) {
      const c = w3dCam(r, t);
      assert.ok(c.y > Math.max(w.water, w3dHeight(w, c.x, c.z)) + 0.3, `${style}/${r.shape} : sous le sol à ${t} s`);
    }
  }
  for (const s of ['tour', 'boucle', 'ligne', 'envol', 'spirale']) assert.ok(shapes.has(s), `mouvement jamais tiré : ${s}`);
});
