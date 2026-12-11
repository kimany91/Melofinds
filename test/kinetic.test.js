import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kinPlan, kinFxAt, kinWarpAt, kinGlue, kinWordTimes, kinLayout, kinHits, kinTokens, kinJoinElided, kinShots, KIN_SHOT_MIN } from '../src/core/kinetic.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/kinetic.json', import.meta.url), 'utf8'));
const meas = (w) => { let s = 0; for (const ch of w) s += ch.codePointAt(0); return Math.round((0.42 * [...w].length + 0.03 * (s % 7)) * 1e4) / 1e4; };

test('texte géant : même plan que Melofinds PC (mots, places, couleurs, réactions au son)', () => {
  for (const c of fx.cases) {
    const p = kinPlan(fx.lines, 'Anton', meas, { layout: c.layout, pos: c.pos, scale: 1.1, kase: 'upper', ink: c.ink, accent: c.accent, adapt: c.adapt, feats: fx.feats });
    assert.equal(p.length, c.plan.length, `${c.layout} ${c.pos} ${c.ink} ${c.accent}`);
    p.forEach((q, i) => {
      const r = c.plan[i];
      for (const k of ['t0', 't1', 'w', 'x', 'y', 'em', 'dx', 'split', 'sc', 'alpha', 'w0', 'w1']) assert.ok(k === 'w' ? q[k] === r[k] : Math.abs(q[k] - r[k]) < 0.011, `${k} ${q[k]} ≠ ${r[k]}`);
      assert.deepEqual(q.col, r.col);
      assert.deepEqual(q.alt, r.alt);
    });
  }
});

test('texte géant : petits mots plus petits, gros mots en pleine largeur, dans l\'écran', () => {
  assert.ok(kinGlue("j'me") && kinGlue('ME') && !kinGlue('POUR') && !kinGlue('consoler'));
  const words = ['POUR', 'ME', 'CONSOLER'];
  const l = kinLayout([1.9, 1.0, 3.9], words, 'Anton', 'empile', 'centre', 1);
  assert.ok(Math.abs(70 + 3.9 * l[2].em - 1010) < 1, 'CONSOLER remplit la largeur');
  assert.ok(l[1].em < l[0].em);
  assert.ok(l[0].y - l[0].em * 0.86 >= 0 && l[2].y <= 1920);
});

test('texte géant : moments des mots (Whisper sinon syllabes)', () => {
  assert.deepEqual(kinWordTimes({ t: 'a b c', s: 1, e: 3, wo: [0, 0.5, 0.9] }), [1, 1.5, 1.9]);
  const t = kinWordTimes({ t: 'je suis là', s: 2, e: 4 });
  assert.equal(t[0], 2);
  assert.ok(t[1] > 2 && t[2] > t[1] && t[2] < 4);
});

test('suit le son : seulement les vrais coups, même détection que le PC, rien au hasard', () => {
  assert.deepEqual(kinHits(fx.feats), fx.hits);
  const p1 = kinPlan(fx.lines, 'Anton', meas, { layout: 'empile', adapt: true, feats: fx.feats, accent: 'rouge' });
  const p2 = kinPlan(fx.lines, 'Anton', meas, { layout: 'empile', adapt: true, feats: fx.feats, accent: 'rouge' });
  assert.deepEqual(p1, p2);
  assert.ok(p1.every((p) => p.alpha === 1));  // pas de clignotement
  const moved = p1.filter((p) => p.split > 0).length;
  assert.ok(moved > 0 && moved < p1.length / 4, `décalages : ${moved}`);  // seulement sur les plus gros coups
  // sans coup : immobile
  const calm = kinPlan(fx.lines, 'Anton', meas, { layout: 'empile', adapt: true, feats: fx.feats.map((f) => ({ ...f, beat: 0 })) });
  assert.ok(calm.every((p) => p.sc === 1 && p.dx === 0 && p.split === 0));
});

test("élisions jamais coupées : « j' m'arrêterais » reste un seul mot", () => {
  assert.deepEqual(kinTokens("J' m'arrêterais pas qu' un soir").map((x) => x[0]), ["J'm'arrêterais", 'pas', "qu'un", 'soir']);
  assert.equal(kinJoinElided("j' marrêterais là, c'est ça"), "j'marrêterais là, c'est ça");
  const p = kinPlan([{ t: "J' m'arrêterais pas", s: 0, e: 2 }], 'Anton', meas, { layout: 'empile' });
  assert.deepEqual(p.map((x) => x.w), ["J'M'ARRÊTERAIS", 'PAS']);
});

test('texte géant : plans selon le temps des mots (seul en pleine largeur, phrase sur une ligne, jamais pareil)', () => {
  const lines = [
    { t: 'rallume un pet', s: 0, e: 1, wo: [0, 0.2, 0.4] },  // « rallume » trop court seul → phrase sur une ligne
    { t: 'vacances', s: 1, e: 2.2 },  // un mot qui dure : seul, en pleine largeur
    { t: 'pour me consoler', s: 2.2, e: 3.6, wo: [0, 0.4, 0.55] },
    { t: 'et j\'ai tout donné pour la street', s: 3.6, e: 5.6, wo: [0, 0.15, 0.35, 0.55, 0.9, 1.05, 1.2] },
  ];
  const p = kinPlan(lines, 'Anton', meas, { layout: 'empile' });
  const at = (w) => p.find((q) => q.w === w);
  const one = ['RALLUME', 'UN', 'PET'].map(at);
  assert.ok(one.every((q) => q.y === one[0].y && q.em === one[0].em), 'même ligne');
  assert.ok(one[0].x < one[1].x && one[1].x < one[2].x);
  const v = at('VACANCES');
  assert.ok(Math.abs(v.x + meas('VACANCES') * v.em - (1080 - 70)) < 1 && v.em > 250, 'pleine largeur');
  const me = at('ME');
  const cons = at('CONSOLER');
  assert.ok(me.em < cons.em * 0.4 && me.y < cons.y, 'petit mot au-dessus du mot fort');
  assert.ok(Math.abs(cons.x + meas('CONSOLER') * cons.em - 1010) < 1);
  const ys = new Set(p.map((q) => Math.round(q.y)));
  assert.ok(ys.size >= 5, 'des places différentes');
  for (const q of p) {
    assert.ok(q.x >= 69 && q.x + meas(q.w) * q.em <= 1011, `${q.w} dans l'écran`);
    assert.ok(q.y - q.em * 0.86 >= 0 && q.y <= 1920);
  }
  assert.deepEqual(kinShots(['ÇA', 'VA'], [0, 0.1], 0.3).map((s) => s.ix), [[0, 1]]);
});

test('texte géant : aucun plan qui flashe quand ça rappe vite', () => {
  const words = 'J\'ENCHAÎNE LES PHRASES VITE VITE PERSONNE ME RATTRAPE'.split(' ');
  const times = words.map((_, i) => Math.round(i * 0.16 * 100) / 100);
  const sh = kinShots(words, times, 1.6, () => true);
  assert.ok(sh.every((q) => q.t1 - q.t0 >= KIN_SHOT_MIN - 1e-6), JSON.stringify(sh));
  assert.deepEqual(sh.flatMap((q) => q.ix), words.map((_, i) => i));  // tous les mots, dans l'ordre
});

test('texte géant déformé (glitch, pics…) : même calcul que Melofinds PC', () => {
  const kw = JSON.parse(readFileSync(new URL('./fixtures/kinwarp.json', import.meta.url), 'utf8'));
  const m = (w) => [...w].length * 0.52;
  const plans = {};
  let on = 0;
  for (const c of kw.cases) {
    plans[c.layout] ??= kinPlan(kw.lines, 'Anton', m, { layout: c.layout, accent: 'rouge' });
    const r = kinWarpAt(plans[c.layout], kw.lines, c.warp, c.t, 'Anton');
    assert.deepEqual(r, c.r, `${c.layout} ${c.warp} ${c.t}`);
    if (r) on++;
  }
  assert.ok(on > 100);
});

test('texte géant : les animations des paroles jouent sur chaque mot quand il arrive', () => {
  const plan = kinPlan([{ t: 'Je roule la nuit', s: 0, e: 3 }], 'Anton', meas, { layout: 'mot' });
  const p = plan.find((x) => x.w === 'ROULE');
  assert.ok(p.w0 > 0 && p.w1 > p.w0);
  assert.equal(kinFxAt('aucune', p, p.w0), null);
  assert.equal(kinFxAt('fondu', p, p.w0).alpha, 0);  // le mot arrive en fondu…
  assert.equal(kinFxAt('fondu', p, p.w0 + 0.2).alpha, 1);  // …puis reste net
  const m = kinFxAt('arcade', p, p.w0 + 0.02);  // machine : lettre par lettre dans le mot
  assert.ok(m.reveal >= 0 && m.reveal < 5 && m.rr === 1);
  assert.ok(kinFxAt('choc', p, p.w0).sx > 1.15);
  assert.equal(kinFxAt('choc', p, p.w0 + 0.15).sx, 1);
});

test('texte géant : la taille réduit tout (mots en pleine largeur compris) et la marge laisse de la place sur les côtés', () => {
  const words = ['POUR', 'ME', 'CONSOLER'];
  const big = kinLayout([1.9, 1.0, 3.9], words, 'Anton', 'empile', 'centre', 1);
  const small = kinLayout([1.9, 1.0, 3.9], words, 'Anton', 'empile', 'centre', 0.5);
  assert.ok(Math.abs(small[2].em - big[2].em * 0.5) < 1, 'à 0.5, CONSOLER fait moitié moins large');
  assert.ok(Math.abs(small[2].x + 3.9 * small[2].em / 2 - 540) < 1.5, 'et reste au milieu');
  const m = kinLayout([1.9, 1.0, 3.9], words, 'Anton', 'empile', 'centre', 1, 1);
  assert.ok(m.every((o, i) => o.x >= 319 && o.x + [1.9, 1.0, 3.9][i] * o.em <= 761), 'marge au maximum : 320 px de chaque côté');
  // réduction uniforme : chaque mot du plan rapetisse du même facteur (aucun ne reste grand pendant que d'autres fondent)
  for (const layout of ['empile', 'mot']) {
    const opt = { layout, pos: 'centre', kase: 'upper', ink: 'blanc', accent: 'aucune', adapt: false };
    const a = kinPlan(fx.lines, 'Anton', meas, { ...opt, scale: 1 });
    const b = kinPlan(fx.lines, 'Anton', meas, { ...opt, scale: 0.6, marge: 0.3 });
    assert.equal(a.length, b.length);
    const z = 0.6 * (1080 - 2 * (70 + 75)) / 940;
    a.forEach((q, i) => assert.ok(Math.abs(b[i].em - q.em * z) < 0.05, `${layout} ${q.w} : ${b[i].em} au lieu de ${q.em * z}`));
  }
  // même plan que le PC avec marge et petite taille
  const fm = JSON.parse(readFileSync(new URL('./fixtures/kinetic-marge.json', import.meta.url), 'utf8'));
  for (const c of fm.cases) {
    const p = kinPlan(fx.lines, 'Anton', meas, { layout: c.layout, pos: c.pos, scale: c.scale, marge: c.marge, kase: 'upper', ink: 'blanc', accent: 'aucune', adapt: false });
    for (const q of p) assert.ok(q.x >= 70 + 250 * c.marge - 0.5);
    assert.equal(p.length, c.plan.length);
  }
});

test('texte géant : il reste à la place choisie d\'un plan à l\'autre, 5 places (haut, milieu haut, milieu, milieu bas, bas)', async () => {
  const { kinShotLayout, KIN_POS } = await import('../src/core/kinetic.js');
  assert.deepEqual(Object.keys(KIN_POS), ['haut', 'milhaut', 'centre', 'milbas', 'bas']);
  const words = ['JE', 'ROULE', 'LA', 'NUIT'], widths = [0.9, 2.4, 0.9, 1.9];
  // le repère qui ne bouge pas : le haut du texte (haut), son bas (bas), son milieu (les autres places)
  const ref = (at, pos) => { const top = Math.min(...at.map((o) => o.y - o.em * 0.86)), bot = Math.max(...at.map((o) => o.y)); return pos === 'haut' ? top : pos === 'bas' ? bot : (top + bot) / 2; };
  const centres = Object.keys(KIN_POS).map((pos) => {
    const cs = [0, 1, 2, 3, 4].map((nth) => ref(kinShotLayout(widths, words, 'Anton', { ix: [0, 1], n: 2, t0: 0, t1: 1, line: false }, nth, pos).at, pos));
    assert.ok(Math.max(...cs) - Math.min(...cs) < 1, `${pos} : le bloc bouge (${cs.map(Math.round)})`);
    return cs[0];
  });
  for (let i = 1; i < centres.length; i++) assert.ok(centres[i] > centres[i - 1] + 50, `ordre des places ${centres.map(Math.round)}`);
});
