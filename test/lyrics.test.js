import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignText, linesFromWords, textWords, lyricGlue } from '../src/core/lyrics.js';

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
