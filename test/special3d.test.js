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

// ---------- garde-fous : la caméra ne passe jamais sous le sol, ni dans le bateau ou les rochers du naufrage
import { w3dSpecialFloor, w3dSpecialKeep, w3dSeaH, w3dShipAt, w3dSkelGround, W3D_SEA_BED } from '../src/core/special3d.js';
import { w3dWorld, w3dRoute, w3dCam, w3dCamFloor, w3dTheme, W3D_CAMS } from '../src/core/world3d.js';

for (const name of NAMES) {
  test(`scène ${name} : la caméra ne passe jamais sous le sol`, () => {
    for (const cs of [1, 2]) for (const dur of [6, 20, 45]) {
      const pl = w3dSpecialPlan(name, dur, 7, cs);
      for (let t = 0; t <= dur; t += 1 / 30) {
        const c = w3dSpecialCam(pl, t);
        const f = w3dSpecialFloor(pl, c.x, c.z, t);
        assert.ok(c.y >= f - 1e-6, `${name} ${dur} s cam ${cs} : ${c.y.toFixed(2)} sous le plancher ${f.toFixed(2)} à ${t.toFixed(2)} s`);
        if (name === 'squelette') assert.ok(c.y > w3dSkelGround(pl, c.x, c.z) + 0.2);
      }
    }
  });
}

test('naufrage : la vague géante, la tempête, le choc, les sirènes et le tourbillon arrivent dans l’ordre', () => {
  const dur = 30, pl = w3dSpecialPlan('naufrage', dur, 2, 1);
  assert.ok(pl.tW < pl.tL && pl.tL < pl.tC && pl.tC < pl.tB && pl.tT[0] > pl.tC && pl.tV < pl.tX && pl.tX < dur);
  // la vague géante soulève le bateau
  const y0 = w3dShipAt(pl, pl.tW - 3).y, yW = Math.max(...[-0.4, -0.2, 0, 0.2, 0.4].map((d) => w3dShipAt(pl, pl.tW + d).y));
  assert.ok(yW > y0 + 3.5, `soulevé de ${(yW - y0).toFixed(1)} m`);
  // plus de vagues pendant la tempête
  const amp = (t) => { let m = 0; for (let x = -40; x <= 40; x += 2) m = Math.max(m, Math.abs(w3dSeaH(pl, x, 300, t))); return m; };
  assert.ok(amp(0.5 * dur) > amp(0.02 * dur) * 2.5);
  // il avance puis s'arrête sur le gros rocher, et se casse
  const a = w3dShipAt(pl, 0), b = w3dShipAt(pl, pl.tC), c = w3dShipAt(pl, dur);
  assert.ok(b.z < a.z - 50 && Math.abs(c.z - b.z) < 1.6 && c.broken && !b.broken);
  const main = pl.rocks.find((r) => r.main);
  assert.ok(Math.hypot(main.x - b.x, main.z - (b.z - 8)) < main.r + 0.5, 'la proue touche le rocher');
  assert.ok(pl.tails.length >= 6 && pl.mermaids.length >= 6 && pl.bolts.some((o) => o.mast));
  // le tourbillon se creuse
  assert.ok(w3dSeaH(pl, pl.vortex.x, pl.vortex.z, dur) < -4);
});

test('naufrage : la caméra ne traverse ni le bateau, ni les rochers, ni la mer (sauf la plongée)', () => {
  for (const dur of [6, 12, 20, 60]) for (const cs of [1, 2, 3]) {
    const pl = w3dSpecialPlan('naufrage', dur, cs * 5, cs);
    let under = false;
    for (let t = 0; t <= dur; t += 1 / 30) {
      const c = w3dSpecialCam(pl, t), sh = w3dShipAt(pl, t);
      const H = w3dSeaH(pl, c.x, c.z, t);
      if (t < pl.tX) assert.ok(c.y > H, `sous la mer avant la plongée à ${t.toFixed(2)} s (${dur} s)`);
      else { assert.ok(c.y < H, `ressort de l'eau à ${t.toFixed(2)} s`); under = true; assert.ok(c.y > W3D_SEA_BED); }
      // le bateau : coque + mâts dans une boîte de 2.3 × 8 m (+ cassure)
      const inShip = Math.abs(c.x - sh.x) < 2.6 && Math.abs(c.z - sh.z - (sh.broken ? 0.8 : 0)) < (sh.broken ? 10.5 : 8.6) && c.y < sh.y + 15.5 && c.y > sh.y - 5;
      assert.ok(!inShip, `dans le bateau à ${t.toFixed(2)} s (${dur} s)`);
      for (const r of pl.rocks) if (c.y < r.h + 1) assert.ok(Math.hypot(c.x - r.x, c.z - r.z) > r.r + 0.6, `dans un rocher à ${t.toFixed(2)} s`);
      // les sirènes sous l'eau : jamais dans la caméra
      if (t > pl.tX) for (const m of pl.mermaids) assert.ok(Math.abs(Math.hypot(c.x - pl.vortex.x, c.z - pl.vortex.z) - m.r) > 1.5 || Math.abs(c.y - m.y) > 2.5);
    }
    assert.ok(under, 'la caméra finit sous l’eau');
  }
});

test('naufrage : w3dSpecialKeep sort un point du bateau et des rochers', () => {
  const pl = w3dSpecialPlan('naufrage', 20, 1, 1);
  const sh = w3dShipAt(pl, 3);
  const p = w3dSpecialKeep(pl, 3, { x: sh.x + 0.5, y: sh.y + 3, z: sh.z });
  assert.ok(Math.abs(p.x - sh.x) > 3.4);
  const r = pl.rocks[0], q = w3dSpecialKeep(pl, pl.tX - 1, { x: r.x + 0.2, y: 1.5, z: r.z });
  assert.ok(Math.hypot(q.x - r.x, q.z - r.z) >= r.r + 1.09);
  const u = w3dSpecialKeep(pl, pl.tX + 1, { x: pl.vortex.x, y: 5, z: pl.vortex.z });
  assert.ok(u.y < w3dSeaH(pl, pl.vortex.x, pl.vortex.z, pl.tX + 1));
});

test('monde 3D : la caméra ne passe jamais dans le relief (pentes, falaises), quel que soit le style', () => {
  for (const th of ['canyon', 'montagnes', 'volcan', 'lac', 'ciel']) for (const st of Object.keys(W3D_CAMS)) for (const h of [0.3, 1]) {
    const cfg = w3dTheme(th, 7); cfg.camera = { ...cfg.camera, style: st, height: h };
    const w = w3dWorld(cfg), r = w3dRoute(w, 20);
    let prev = null;
    for (let t = 0; t <= 20; t += 1 / 30) {
      const c = w3dCam(r, t);
      assert.ok(c.y > w3dCamFloor(w, c.x, c.z, 1.5) + 0.9, `${th} ${st} : ${(c.y - w3dCamFloor(w, c.x, c.z, 1.5)).toFixed(2)} m à ${t.toFixed(2)} s`);
      if (prev) assert.ok(Math.abs(c.y - prev.y) < 1.2, `${th} ${st} : à-coup vertical à ${t.toFixed(2)} s`);
      prev = c;
    }
  }
});

test('scène reine : le bout de l\'index arrive sur la boule de la couronne au contact, puis ne bouge plus', async () => {
  const { w3dQueenHand } = await import('../src/core/special3d.js');
  for (const dur of [6, 20, 60]) for (const cs of [1, 2]) {
    const pl = w3dSpecialPlan('reine', dur, 5, cs);
    assert.ok(pl.tl.enter < pl.tl.touch && pl.tl.touch < pl.tl.crack && pl.tl.crack < pl.tl.boom && pl.tl.boom < dur);
    const h = w3dQueenHand(pl, pl.tl.touch);
    assert.ok(dist(h.f, pl.F) < 1e-9 && h.touch);
    // la boule (centre 0.955, rayon 0.055) est touchée, pas traversée
    assert.ok(Math.abs(dist(pl.F, [0, 0.955, 0]) - 0.055) < 0.003);
    assert.ok(dist(w3dQueenHand(pl, 0).f, pl.F) > 2);
  }
});

test('scène regard : des yeux ouverts dès le début, tous fermés à la fin', async () => {
  const { w3dEyeOpen } = await import('../src/core/special3d.js');
  const pl = w3dSpecialPlan('regard', 20, 4, 2);
  assert.ok(pl.eyes.length > 20);
  const open = (t) => pl.eyes.filter((e) => w3dEyeOpen(pl, e, t) > 0.5).length;
  assert.ok(open(1) >= 4, `ouverts à 1 s : ${open(1)}`);
  assert.ok(open(14) > open(1));
  assert.equal(open(19.99), 0);
});

test('scène regard : il avance malgré les chaînes, elles s’allument et l’arrachent en arrière, la caméra le cadre', async () => {
  const { w3dRegardAt, w3dRegardPull, w3dRegardTaut, w3dEyePos, W3D_REG_ATT } = await import('../src/core/special3d.js');
  for (const dur of [6, 20, 60]) {
    const pl = w3dSpecialPlan('regard', dur, 7, 3);
    assert.ok(pl.pulls.length >= Math.floor(dur / 4), `à-coups : ${pl.pulls.length}`);
    assert.ok(w3dRegardAt(pl, dur).z > 0.25 * dur, 'il avance');
    for (let i = 1; i < pl.pulls.length; i++) assert.notEqual(pl.pulls[i].chain, pl.pulls[i - 1].chain, 'jamais deux fois la même chaîne');
    for (const p of pl.pulls) {
      // il est arraché en arrière, puis il repart
      assert.ok(w3dRegardAt(pl, p.t + 0.2).z < w3dRegardAt(pl, p.t).z, 'tiré en arrière');
      assert.ok(w3dRegardAt(pl, p.t + 2.5).z > w3dRegardAt(pl, p.t).z, 'il repart');
      // la chaîne s'allume avant de tirer, elle est tendue au moment de l'à-coup
      assert.ok(w3dRegardPull(pl, p, p.t - 0.1).glow > 0.3);
      assert.ok(w3dRegardTaut(pl, p.chain, p.t + 0.15) > 0.6);
      assert.ok(w3dRegardPull(pl, p, p.t + 1.0).haul > 0.4, 'il la reprend de son côté');
    }
    // les yeux le suivent : la voûte avance avec lui
    const e = pl.eyes[0];
    assert.ok(w3dEyePos(pl, e, dur)[2] > w3dEyePos(pl, e, 0)[2]);
  }
  // les gros plans : la partie tirée est dans le cadre (vertical, étroit)
  const pl = w3dSpecialPlan('regard', 20, 297087, 4111);
  let seen = 0;
  for (const p of pl.pulls.slice(0, 4)) {
    const c = w3dSpecialCam(pl, p.t - 0.2), w = w3dRegardAt(pl, p.t - 0.2), a = W3D_REG_ATT[p.at];
    const v = [c.lx - c.x, c.ly - c.y, c.lz - c.z], u = [a[0] - c.x, a[1] - c.y, a[2] + w.z - c.z];
    const cos = (v[0] * u[0] + v[1] * u[1] + v[2] * u[2]) / (Math.hypot(...v) * Math.hypot(...u));
    if (dist(pos(c), [a[0], a[1], a[2] + w.z]) < 2.2 && cos > Math.cos(0.15)) seen++;
  }
  assert.ok(seen >= 2, `gros plans cadrés : ${seen}`);
});
