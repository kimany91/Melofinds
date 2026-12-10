import { test } from 'node:test';
import assert from 'node:assert/strict';
import { w3dClean, w3dGrade, w3dGradePreset, W3D_SPECIALS, W3D_GRADES } from '../src/core/world3d.js';
import { w3dSpecialPlan, w3dSpecialCam, w3dChainDrop, w3dSkelAt, w3dSkelLife, w3dPrisonAt, W3D_PRISON } from '../src/core/special3d.js';

const NAMES = Object.keys(W3D_SPECIALS);
const pos = (c) => [c.x, c.y, c.z];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('scènes spéciales : réglage nettoyé (scène, couleur du squelette)', () => {
  const c = w3dClean({ special: 'squelette', skel: { color: '#FF0000', glow: 3 } });
  assert.equal(c.special, 'squelette');
  assert.deepEqual(c.skel, { color: '#ff0000', glow: 1 });
  assert.equal(w3dClean({ special: 'nimporte' }).special, '');
  assert.equal(w3dClean({ skel: { color: 'red' } }).skel.color, '#ece4cf');
  assert.equal(w3dClean({}).special, '');
});

for (const name of NAMES) {
  for (const dur of [6, 20, 60]) {
    test(`scène ${name} (${dur} s) : la caméra bouge dès 0 s, sans saut ni trou`, () => {
      const pl = w3dSpecialPlan(name, dur, 3, 1);
      const sp = dist(pos(w3dSpecialCam(pl, 0)), pos(w3dSpecialCam(pl, 1 / 30))) * 30;
      assert.ok(sp > 0.4, `vitesse à 0 s : ${sp}`);
      let prev = w3dSpecialCam(pl, 0);
      let still = 0;
      for (let t = 1 / 30; t <= dur; t += 1 / 30) {
        const c = w3dSpecialCam(pl, t);
        for (const v of Object.values(c)) assert.ok(Number.isFinite(v));
        const d = dist(pos(c), pos(prev));
        assert.ok(d < 2.2, `saut de ${d.toFixed(2)} m à ${t.toFixed(2)} s`);
        if (d < 0.002 && Math.hypot(c.lx - prev.lx, c.ly - prev.ly, c.lz - prev.lz) < 0.002) still++;
        assert.ok(Math.hypot(c.lx - c.x, c.ly - c.y, c.lz - c.z) > 0.3, 'la caméra regarde quelque chose');
        prev = c;
      }
      assert.equal(still, 0, 'jamais figée');
    });
  }
}

test('l’enchaîné : la caméra est sur chaque chaîne quand elle casse, puis il se lève, le sol explose, il tombe', () => {
  const dur = 24;
  const pl = w3dSpecialPlan('chaines', dur, 5, 1);
  assert.equal(pl.chains.length, 6);
  let last = 0;
  for (const c of pl.chains) {
    assert.ok(c.tb > last && c.tb < pl.tl.rise);
    last = c.tb;
    const cam = w3dSpecialCam(pl, c.tb);
    assert.ok(dist(pos(cam), c.P) < 2.6, `caméra à ${dist(pos(cam), c.P).toFixed(2)} m de la chaîne ${c.at}`);
    // elle la regarde
    const v = [cam.lx - cam.x, cam.ly - cam.y, cam.lz - cam.z], w = [c.P[0] - cam.x, c.P[1] - cam.y, c.P[2] - cam.z];
    const cos = (v[0] * w[0] + v[1] * w[1] + v[2] * w[2]) / (Math.hypot(...v) * Math.hypot(...w));
    assert.ok(cos > 0.9, `chaîne ${c.at} dans le cadre (${cos.toFixed(2)})`);
  }
  // elle ne traverse jamais une chaîne encore entière
  for (const cs of [1, 2, 3, 4]) {
    const p2 = w3dSpecialPlan('chaines', 20, 3, cs);
    for (let t = -0.5; t < p2.tl.rise; t += 0.02) {
      const c = w3dSpecialCam(p2, t);
      for (const ch of p2.chains) if (t < ch.tb) for (let s = 0; s <= 1; s += 0.02) {
        const q = [ch.A[0] + (ch.B[0] - ch.A[0]) * s, ch.A[1] + (ch.B[1] - ch.A[1]) * s - Math.sin(Math.PI * s) * ch.sag, ch.A[2] + (ch.B[2] - ch.A[2]) * s];
        assert.ok(dist(pos(c), q) > 0.6, `caméra dans la chaîne ${ch.at} à ${t.toFixed(2)} s`);
      }
    }
  }
  assert.ok(pl.tl.rise < pl.tl.half && pl.tl.half < pl.tl.stand && pl.tl.stand < pl.tl.blast && pl.tl.blast < dur);
  assert.equal(w3dChainDrop(pl, pl.tl.blast - 0.5), 0);
  assert.ok(w3dChainDrop(pl, dur) > 60, 'il tombe loin dans le vide');
  assert.notDeepEqual(pos(w3dSpecialCam(pl, 3)), pos(w3dSpecialCam(w3dSpecialPlan('chaines', dur, 5, 2), 3)), 'autre itinéraire');
});

test('prison : la caméra passe entre les barreaux, les poutres et les chaînes sans rien toucher', () => {
  for (const seed of [1, 2, 9]) {
    const dur = 40;
    const pl = w3dSpecialPlan('prison', dur, seed, seed + 1);
    assert.ok(pl.gates.length >= 8 && pl.chains.length > 100 && pl.beams.length > 10);
    const lim = W3D_PRISON.W - W3D_PRISON.walk - 1.2;
    for (let t = 0; t <= dur; t += 1 / 60) {
      const c = w3dSpecialCam(pl, t);
      assert.ok(Math.abs(c.x) < lim && c.y > 2.5 && c.y < W3D_PRISON.H - 4);
      for (const g of pl.gates) if (Math.abs(c.z - g.z) < 0.4) {
        assert.ok(Math.abs(c.x - g.gx) < g.gw - 0.5, 'dans la fente de la grille');
        for (const y of g.bands) assert.ok(Math.abs(c.y - y) > 1.6, 'pas dans une traverse');
      }
      for (const b of pl.beams) if (Math.abs(c.z - b.z) < 0.6) assert.ok(Math.abs(c.y - b.y) > 2.2, 'pas dans une poutre');
      for (const ch of pl.chains) if (Math.abs(c.z - ch.z) < 1.5 && c.y > ch.y0 - 0.6) assert.ok(Math.hypot(c.x - ch.x, c.z - ch.z) > 1.0, 'pas dans une chaîne');
    }
    assert.deepEqual(w3dPrisonAt(pl, -50), w3dPrisonAt(pl, -50));
  }
});

test('squelette : il marche, ralentit pour son geste, la vie repousse derrière lui et autour de lui', () => {
  const dur = 30;
  const pl = w3dSpecialPlan('squelette', dur, 4, 1);
  const a = w3dSkelAt(pl, 0), b = w3dSkelAt(pl, 2);
  assert.ok(a.z < -3, 'il marche déjà à 0 s');
  assert.ok(b.z < a.z - 1.8 && b.z > a.z - 2.8);
  const g0 = w3dSkelAt(pl, pl.tA + 0.6), g1 = w3dSkelAt(pl, pl.tA + 1.6);
  assert.ok(g0.z - g1.z < 0.7, 'il ralentit quand il lève la main');
  assert.ok(g0.act === 1 && w3dSkelAt(pl, 1).act === 0);
  // un point de son chemin : vivant juste après son passage, pas avant
  const p = w3dSkelAt(pl, 5);
  const tl = w3dSkelLife(pl, p.x, p.z);
  assert.ok(tl > 4.5 && tl < 5.5, `reprend vie à ${tl}`);
  // un point à 3 m du chemin : un peu plus tard
  const t3 = w3dSkelLife(pl, p.x + 3, p.z);
  assert.ok(t3 > tl + 1);
  // loin du chemin : seulement l'onde du geste, ou jamais
  assert.equal(w3dSkelLife(pl, p.x + 60, p.z), Infinity);
  const bz = pl.burst;
  assert.ok(Math.abs(w3dSkelLife(pl, bz.x + 14, bz.z) - (bz.t + 2)) < 1e-6);
});

test('étalonnage greenglitch : vert et noir, grain, lignes, petit glitch tout le temps', () => {
  const g = w3dGradePreset('greenglitch');
  assert.equal(g.green, 1);
  assert.ok(g.grain > 0.2 && g.glitch > 0.05 && g.glitch < 0.3 && g.scan > 0);
  assert.equal(g.glitchKick, false);
  assert.equal(w3dGrade({ preset: 'greenglitch', glitchKick: true }).glitchKick, true);
  assert.equal(w3dGradePreset('naturel').green, 0);
  assert.ok(W3D_GRADES.greenglitch.label);
});
