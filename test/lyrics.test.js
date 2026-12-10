import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignText, linesFromWords, LYRIC_FLASH_MIN, textWords, lyricGlue, placeText, desilence, voicedFromWords, paceWords } from '../src/core/lyrics.js';

const heard = "elle veut que j'la capte sous la lune on fais des billets".split(' ').map((w, i) => ({ w, s: i * 0.4, e: i * 0.4 + 0.3 }));
const text = "[Couplet]\nOuais ouais\nElle veut que j'la capte, sous la lune\nOn fait des billets, on compte jamais\nLe reste c'est pour plus tard";

test('paroles collées : la partie chantée est retrouvée et datée', () => {
  const { words, q } = alignText(heard, text);
  assert.deepEqual(words.map((w) => w.w), "Elle veut que j'la capte, sous la lune On fait des billets,".split(' '));
  assert.ok(q > 0.9);
  assert.equal(words[8].s, 3.2);
  assert.ok(!linesFromWords(words).some((l) => l.t.includes('lune On')));
});

test('mot raté par Whisper : placé entre ses voisins', () => {
  const { words } = alignText(heard.filter((w) => w.w !== 'sous'), text);
  const sous = words.find((w) => w.w === 'sous');
  assert.ok(sous.s >= 1.9 && sous.s <= 2.4);
});

test('texte sans rapport : refusé (peu de mots retrouvés)', () => {
  assert.ok(alignText(heard, 'rien à voir du tout avec ce morceau').q < 0.3);
});

test('lignes [Refrain] ignorées, ponctuation isolée collée au mot', () => {
  assert.deepEqual(textWords('[Refrain]\nça va ?\n(x2)').map((w) => w.w), ['ça', 'va?']);
});

test('jamais un petit mot seul en fin de ligne', () => {
  const ws = 'je suis dans la ville avec mes gars de la zone ce soir'.split(' ').map((w, i) => ({ w, s: i * 0.3, e: i * 0.3 + 0.25, g: 0 }));
  const lines = linesFromWords(ws, 'court');
  for (const l of lines.slice(0, -1)) assert.ok(!lyricGlue(l.t.split(' ').pop()), l.t);
  assert.ok(lines.every((l, i) => i === 0 || l.s >= lines[i - 1].s));
});

test('rap très rapide : aucune ligne qui flashe, coupure sur la virgule et après un mot appuyé', () => {
  const txt = "j'enchaîne les phrases vite vite personne me rattrape, j'ai la dalle depuis petit (ouais) on lâche rien on est là";
  let t = 0.5;
  const ws = txt.split(' ').map((w) => { const o = { w, s: Math.round(t * 100) / 100, e: Math.round((t + 0.1) * 100) / 100, g: 0, b: w === '(ouais)' }; t += 0.07 + 0.012 * w.length; return o; });
  for (const mode of ['deux', 'court', 'phrase']) {
    const lines = linesFromWords(ws, mode);
    assert.ok(lines.every((l) => l.e - l.s >= LYRIC_FLASH_MIN - 0.01), mode);
    for (const l of lines.slice(0, -1)) assert.ok(!lyricGlue(l.t.split(' ').pop()), l.t);
  }
  assert.ok(linesFromWords(ws, 'court').some((l) => l.t.endsWith('rattrape')));
  const ws2 = [["j'suis", 0, 0.15], ['dans', 0.18, 0.3], ['le', 0.32, 0.4], ['bloc', 0.42, 1.2], ['avec', 1.25, 1.4], ['les', 1.42, 1.5],
    ['gars', 1.52, 1.7], ['du', 1.72, 1.8], ['quartier', 1.82, 2.2]].map(([w, s, e]) => ({ w, s, e, g: 0 }));
  assert.equal(linesFromWords(ws2, 'court')[0].t, "j'suis dans le bloc");
});

test('bords mal compris (« Et » pour « elle ») : tes mots gardés', () => {
  const h = 'et veut que je reste avec elle tous les soirs qui vont me'.split(' ').map((w, i) => ({ w, s: 1 + i * 0.3, e: 1.25 + i * 0.3 }));
  const { words } = alignText(h, 'elle veut que je reste avec elle tous les soirs jusqu au matin\nle refrain après');
  assert.equal(words[0].w, 'elle');
  assert.equal(words[0].s, 1);
  assert.deepEqual(words.slice(-3).map((w) => w.w), ['jusqu', 'au', 'matin']);
  assert.ok(!words.some((w) => w.w === 'refrain'));
});

test('début de ligne pas entendu du tout : gardé, placé juste avant', () => {
  const h = 'veut que je reste avec'.split(' ').map((w, i) => ({ w, s: 1.3 + i * 0.3, e: 1.55 + i * 0.3 }));
  const { words } = alignText(h, 'elle veut que je reste avec\nautre chose');
  assert.equal(words[0].w, 'elle');
  assert.ok(words[0].s < 1.3 && words[0].s >= 0.9, String(words[0].s));
  assert.ok(!words.some((w) => w.w === 'autre'));
});

test('paroles toujours placées : Whisper entend mal → réparties sur ta voix (jamais refusées)', async () => {
  const { placeText, lyricSim } = await import('../src/core/lyrics.js');
  const text = "J'suis dans la zone avec mes gars on fait des sous\nJ'compte les billets j'oublie pas d'où j'viens";
  const heard = 'yeah oh han musique merci'.split(' ').map((w, i) => ({ w, s: 3 + i * 0.6, e: 3.4 + i * 0.6 }));
  const { words, info } = placeText(heard, text, 15);
  assert.equal(info.mode, 'reparti');
  assert.equal(words.length, 18);
  assert.ok(words[0].s >= 3 && words[words.length - 1].e <= 15);
  assert.ok(words.every((w, i) => i === 0 || w.s >= words[i - 1].s));
  const good = 'je suis dans la zone avec mes gars on fait des sous'.split(' ').map((w, i) => ({ w, s: 1 + i * 0.3, e: 1.25 + i * 0.3 }));
  assert.equal(placeText(good, text, 15).info.mode, 'aligne');
  assert.ok(lyricSim('sa', 'ca') >= 0.6 || lyricSim('sa', 'ça') >= 0.6);
});

// ---------- début jamais sauté, backs écrites ou non (même cas que les tests PC)
const said = (s, t0, step = 0.35) => s.split(' ').map((w, i) => ({ w, s: lyrR(t0 + i * step), e: lyrR(t0 + i * step + 0.28), g: 0 }));
const lyrR = (x) => Math.round(x * 100) / 100;

test('backs entre parenthèses gardées, titres ignorés', () => {
  const ws = textWords("[Couplet 1]\n(Ouais, j'arrive)\n(x2)\n(Refrain)\nJ'compte les billets (billets)");
  assert.deepEqual(ws.map((w) => w.w), ['(Ouais,', "j'arrive)", "J'compte", 'les', 'billets', '(billets)']);
  assert.deepEqual(ws.map((w) => w.b), [true, true, false, false, false, true]);
});

test("1re ligne pas entendue mais chantée : retrouvée", () => {
  const text = "Je sors du bloc avec mes gars\nOn fait des sous on compte jamais\nLe reste c'est pour plus tard";
  const h = said("on fait des sous on compte jamais le reste c'est pour plus tard", 3.0);
  const { words, info } = placeText(h, text, 10, [[1.1, 2.7], ...voicedFromWords(h)]);
  assert.equal(info.mode, 'aligne');
  assert.deepEqual(words.slice(0, 7).map((w) => w.w), 'Je sors du bloc avec mes gars'.split(' '));
  assert.ok(words[0].s >= 1.0 && words[0].s <= 1.6, JSON.stringify(words[0]));
  assert.ok(words[6].e <= 3.0);
  words.slice(1).forEach((w, i) => assert.ok(w.s >= words[i].s));
});

test("back pas écrite au début : la ligne d'avant n'entre pas", () => {
  const text = "Ligne d'avant pas dans l'extrait\nOn fait des sous on compte jamais\nLe reste c'est pour plus tard";
  const h = [...said('yeah yeah gang', 0.5), ...said("on fait des sous on compte jamais le reste c'est pour plus tard", 2.5)];
  const { words } = placeText(h, text, 10, voicedFromWords(h));
  assert.equal(words[0].w, 'On');
  assert.ok(Math.abs(words[0].s - 2.5) <= 0.05);
});

test('back écrite mais pas entendue : affichée entre ses voisins', () => {
  const text = "On fait des sous (ouais ouais) on compte jamais\nLe reste c'est pour plus tard";
  const h = [...said('on fait des sous', 1.0), ...said("on compte jamais le reste c'est pour plus tard", 3.0)];
  const { words } = placeText(h, text, 10, [...voicedFromWords(h), [2.4, 2.9]]);
  const b = words.find((w) => w.w === '(ouais');
  assert.ok(b && b.s >= 2.2 && b.s <= 3.0 && b.b, JSON.stringify(b));
});

test('back pas écrite au milieu : la suite ne bouge pas', () => {
  const text = "On fait des sous on compte jamais\nLe reste c'est pour plus tard";
  const h = [...said('on fait des sous', 1.0), ...said('skrr skrr yeah', 2.4), ...said("on compte jamais le reste c'est pour plus tard", 3.6)];
  const { words } = placeText(h, text, 12, voicedFromWords(h));
  assert.deepEqual(words.map((w) => w.w), text.split(/\s+/));
  assert.ok(Math.abs(words[4].s - 3.6) <= 0.05);
});

test("1er mot daté pendant l'intro : recalé sur la voix", () => {
  const out = desilence([{ w: 'elle', s: 0, e: 0.3 }, { w: 'veut', s: 0.2, e: 0.5 }, { w: 'que', s: 2.3, e: 2.5 }], [[1.8, 3.0]], 10);
  assert.ok(Math.abs(out[0].s - 1.8) <= 0.01);
  assert.ok(out[1].s > 1.8 && out[1].s < 2.3);
  assert.equal(out[2].s, 2.3);
});

test('réparti seulement quand tu chantes', () => {
  const { words, info } = placeText([], 'un deux trois quatre\ncinq six sept huit', 8, [[1, 2], [4, 5]]);
  assert.equal(info.mode, 'reparti');
  for (const w of words) assert.ok((w.s >= 1 && w.s < 2) || (w.s >= 4 && w.s < 5), JSON.stringify(w));
  assert.ok(words[4].s >= 4);
});

test('Whisper téléphone : mots datés en paquet remis à un rythme qu\'on peut dire, les autres ne bougent pas', () => {
  const w = [['j\'suis', 1, 1.2], ['dans', 1.2, 1.4], ['le', 1.4, 1.5], ['bloc', 1.5, 1.52], ['avec', 1.52, 1.53], ['mes', 1.53, 1.54],
    ['potes', 1.54, 3.4], ['et', 3.5, 3.6], ['on', 3.6, 3.8], ['fume', 3.8, 4.1]].map(([x, s, e]) => ({ w: x, s, e, g: 0 }));
  const p = paceWords(w, 6);
  assert.deepEqual(p.slice(0, 3).map((x) => x.s), [1, 1.2, 1.4]);
  assert.deepEqual(p.slice(7).map((x) => [x.s, x.e]), [[3.5, 3.6], [3.6, 3.8], [3.8, 4.1]]);
  for (let i = 3; i < 6; i++) assert.ok(p[i + 1].s - p[i].s >= 0.12, `${p[i].w} a le temps d'être dit`);
  assert.ok(p.every((x, i) => x.e > x.s && (i === 0 || x.s >= p[i - 1].s)));
  assert.equal(p[6].e, 3.4);  // « potes » finit toujours au même moment
  const l = linesFromWords(p);
  assert.ok(l.every((x) => x.e - x.s >= 0.6), 'plus de ligne qui passe trop vite');
  // fin de l'extrait : des mots collés tout au bout s'étalent jusqu'à la fin, pas au-delà
  const q = paceWords([{ w: 'un', s: 5, e: 5.3 }, { w: 'deux', s: 5.9, e: 5.91 }, { w: 'trois', s: 5.91, e: 5.92 }], 6.1);
  assert.ok(q[2].s - q[1].s >= 0.08 && q[2].e <= 6.1);
  assert.deepEqual(paceWords([]), []);
});

test('paroles collées : une back pas entendue arrive après la phrase, pas collée à son dernier mot (même calcul que le PC)', () => {
  const sung = [['je', 1.0], ['fais', 1.25], ['des', 1.5], ['sons', 1.75], ["jusqu'au", 2.1], ['matin', 2.6], ['elle', 5.0], ['veut', 5.3], ['que', 5.6], ['je', 5.8], ['reste', 6.0], ['tous', 7.5], ['les', 7.8], ['soirs', 8.0]];
  const heard = sung.map(([w, s]) => ({ w, s, e: s + 0.22, g: 0 }));
  const r = placeText(heard, "Je fais des sons jusqu'au matin (au matin)\nElle veut que je reste (ouais)\nTous les soirs", 10);
  const at = (w) => r.words.find((x) => x.w === w).s;
  assert.equal(at('(au'), 3.32);  // chantée vers 3,4 s (avant : 2,82 s, collée à « matin »)
  assert.equal(at('(ouais)'), 6.54);  // chantée vers 6,9 s (avant : 6,22 s)
  assert.ok(at('matin)') < 5 && at('Elle') === 5 && at('Tous') === 7.5);  // le reste ne bouge pas
});

test('fin de l\'extrait : pas de ligne qui flashe au cut, la ligne d\'avant reste jusqu\'au bout', () => {
  const W = (t, s) => t.split(' ').map((w, i) => ({ w, s: Math.round((s + i * 0.22) * 100) / 100, e: Math.round((s + i * 0.22 + 0.2) * 100) / 100, g: 0 }));
  const words = [...W('je roule la nuit dans la ville', 0.5), ...W('personne me connait', 2.3), ...W('mais demain ils sauront', 3.4)];
  const cut = linesFromWords(words, 'court', 1.2, 3.55);
  assert.deepEqual(cut.map((l) => l.t), ['je roule la nuit', 'dans la ville', 'personne me connait']);
  assert.equal(cut[cut.length - 1].e, 3.55);
  const loin = linesFromWords(words, 'court', 1.2, 4.2);
  assert.equal(loin[loin.length - 1].t, 'mais demain ils sauront');
  assert.equal(loin[loin.length - 1].e, 4.2);
});

test('Whisper : « ä » remis en « a » ou « à » (lettres qui n’existent pas en français)', async () => {
  const { lyricFrFix } = await import('../src/core/lyrics.js');
  const cases = {
    'çä': 'ça', 'ä': 'à', 'Ä': 'À', 'lä': 'là', 'déjä': 'déjà', 'voilä': 'voilà', "jusqu'ä": "jusqu'à", 'celle-lä': 'celle-là',
    'lä-bas': 'là-bas', 'mä': 'ma', 'pärle': 'parle', 'BÄTARD': 'BATARD', 'gäng': 'gang', 'pö': 'po', 'Je vais ä Paris, pärce que': 'Je vais à Paris, parce que',
    'il a déjà': 'il a déjà', 'Noël naïf été': 'Noël naïf été', 'corazón': 'corazón',
  };
  for (const [a, b] of Object.entries(cases)) assert.equal(lyricFrFix(a), b, a);
});
