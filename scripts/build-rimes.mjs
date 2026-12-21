// Génère src/core/rimedata.js (lexique du mode Train) à partir des données @langle/fr
// (Wiktionnaire + listes de fréquence, licence CC BY-SA 4.0 — voir l'en-tête du fichier généré).
//
//   npm pack @langle/fr && tar xzf langle-fr-*.tgz
//   node scripts/build-rimes.mjs chemin/vers/package
//
// Chaque mot garde sa prononciation, réduite à un alphabet d'une lettre par son :
//   voyelles  a e(é) E(è) i o O(ɔ) u y 2(eu fermé) 9(eu ouvert) @(e muet) A(an) I(in) N(on)
//   consonnes p b t d k g f v s z S(ch) Z(j) m n J(gn) G(ng) l R j w H(ui)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.argv[2];
if (!dir) { console.error('usage : node scripts/build-rimes.mjs <dossier @langle/fr>'); process.exit(1); }
const load = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const freq = load('freq.json');
const ipa = load('ipa.json');
const pos = load('pos.json');
const gender = load('gender.json');
const phrases = load('phrases.json');

const NASAL = { 'ɑ': 'A', 'a': 'A', 'ɛ': 'I', 'œ': 'I', 'ɔ': 'N', 'o': 'N', 'e': 'I' };
const MAP = {
  a: 'a', 'ɑ': 'a', e: 'e', 'ɛ': 'E', i: 'i', o: 'o', 'ɔ': 'O', u: 'u', y: 'y', 'ø': '2', 'œ': '9', 'ə': '@', 'ɚ': '9',
  p: 'p', b: 'b', t: 't', d: 'd', k: 'k', c: 'k', g: 'g', 'ɡ': 'g', f: 'f', v: 'v', s: 's', z: 'z', 'ʃ': 'S', 'ʒ': 'Z',
  m: 'm', n: 'n', 'ɲ': 'J', 'ŋ': 'G', l: 'l', 'ʁ': 'R', 'ʀ': 'R', r: 'R', x: 'R', j: 'j', w: 'w', 'ɥ': 'H',
};
function phonOf(raw) {
  let s = String(raw || '').split(/[,;~]/)[0].replace(/\/|\[|\]/g, '');
  s = s.replace(/\([^)]*\)/g, '').replace(/[ˈˌ.‿|ːʔ̚h\s]/g, '').normalize('NFD');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (s[i + 1] === '\u0303') { out += NASAL[c] || ''; i++; continue; }
    if (c === '\u0303' || c === '\u0361' || c === '\u0301' || c === '\u0300') continue;
    const m = MAP[c] ?? MAP[c.normalize('NFC')];
    if (m) out += m;
  }
  return out;
}
const VOW = /[aeEioOuy29@AIN]/;
const nVowels = (p) => (p.match(/[aeEioOuy29@AIN]/g) || []).length;

// Insultes visant des groupes de gens : jamais proposées
const BAN = new Set(['nègre', 'négro', 'bougnoule', 'youpin', 'pédé', 'tapette', 'gouine', 'bicot', 'raton', 'chinetoque', 'bamboula', 'troon', 'enculé', 'tarlouze', 'tafiole', 'travelo', 'mongol', 'trisomique', 'attardé', 'gogol', 'nazi', 'hitler', 'pédophile', 'pédophilie', 'zoophile', 'inceste', 'viol', 'violeur', 'violer', 'romano', 'manouche', 'bridé', 'niakoué', 'macaque', 'sidaïque', 'isabelle', 'satan', 'hitlérien', 'macron', 'napoléon', 'mr', 'sms']);
const SKIP_POS = new Set(['pronoun', 'determiner', 'article', 'preposition', 'conjunction', 'particle', 'contraction', 'character', 'prefix', 'suffix', 'abbrev', 'symbol', 'name', 'punct']);
const KEEP_POS = { noun: 'n', adjective: 'a', verb: 'v', adverb: 'd' };
const WORD_RE = /^[a-zàâäçéèêëîïôöùûüÿœæ]{2,16}$/;
const fem = new Set(gender.f || []);

const out = [];
const seen = new Set();
const MAX_RANK = 13000;
freq.slice(0, MAX_RANK).forEach((w, rank) => {
  if (!WORD_RE.test(w) || !/[aeiouyàâäéèêëîïôöùûüÿœæ]/.test(w) || BAN.has(w) || seen.has(w)) return;
  const ps = pos[w] || [];
  if (!ps.length || ps.every((p) => SKIP_POS.has(p))) return;
  const keep = ps.map((p) => KEEP_POS[p]).filter(Boolean);
  if (!keep.length) return;
  if (ps.some((p) => SKIP_POS.has(p)) && rank < 400) return;   // mots-outils (« son », « car »…)
  const p = phonOf(ipa[w]);
  if (!p || !VOW.test(p)) return;
  if (w.length <= 2 && keep[0] !== 'n') return;
  seen.add(w);
  const kind = keep[0] + (keep[0] === 'n' && fem.has(w) ? 'f' : '');
  out.push([w, p, kind, Math.min(9, Math.floor(rank / 2400))]);
});

// Expressions (2 à 4 mots) : rimes à plusieurs syllabes toutes faites
const ELI = { l: 'l', d: 'd', j: 'Z', m: 'm', n: 'n', s: 's', t: 't', c: 's', qu: 'k', jusqu: 'Zysk', lorsqu: 'lORsk', puisqu: 'p8isk' };
function phraseFon(ph) {
  let acc = '';
  for (const tok of ph.toLowerCase().split(/\s+/)) {
    const parts = tok.split(/['’]/);
    for (let i = 0; i < parts.length; i++) {
      const t = parts[i];
      if (!t) return null;
      if (i < parts.length - 1 && ELI[t] != null) { acc += ELI[t]; continue; }
      const p = phonOf(ipa[t]);
      if (!p) return null;
      acc += p;
    }
  }
  return acc.replace(/8/g, 'H');
}
const PHRASE_BAD = /\b(qqn|qqch|quelqu|qn|etc)\b|[0-9]|\b(de|à|en|sur|par|pour|que|qui|dans|avec|le|la|les|un|une|du|des|au|aux|se|son|sa|ses|et|ou)$/i;
const rankOf = new Map(freq.map((w, i) => [w, i]));
const phr = new Set();
const idioms = new Set(phrases.detect || []);
for (const ph of [...(phrases.detect || []), ...(phrases.more || [])]) {
  const words = ph.trim().split(/\s+/);
  if (words.length < 2 || words.length > 4 || ph.length > 22 || PHRASE_BAD.test(ph) || phr.has(ph)) continue;
  if (words.some((x) => BAN.has(x.toLowerCase()))) continue;
  // mots courants seulement (pas de jargon : « aire de répartition »…)
  if (words.some((x) => x.length > 3 && !(rankOf.get(x.toLowerCase().replace(/^\w['’]/, '')) < (idioms.has(ph) ? 9000 : 3500)))) continue;
  if (/[^a-zàâäçéèêëîïôöùûüÿœæ' ’-]/i.test(ph) || /^[A-Z]/.test(ph)) continue;
  const p = phraseFon(ph);
  if (!p || nVowels(p) < 3) continue;
  phr.add(ph);
  out.push([ph.replace(/’/g, "'"), p, 'x', 5]);
}

const body = out.map(([w, p, k, r]) => `${w}|${p}|${k}${r}`).join(';');
const header = `// Lexique du mode Train — GÉNÉRÉ par scripts/build-rimes.mjs, ne pas modifier à la main.
// ${out.length - phr.size} mots et ${phr.size} expressions, avec leur prononciation simplifiée.
// Données : @langle/fr (Wiktionnaire anglais et français via kaikki.org, FrequencyWords, Leipzig
// Corpora Collection…), licence CC BY-SA 4.0 — https://creativecommons.org/licenses/by-sa/4.0/
// Ce fichier (données dérivées) est sous la même licence CC BY-SA 4.0. Changements : mots choisis
// et filtrés, prononciations réduites à une lettre par son.
`;
const ROOT = fileURLToPath(new URL('..', import.meta.url));
writeFileSync(join(ROOT, 'src/core/rimedata.js'), `${header}export const RIME_LEX = ${JSON.stringify(body)};\n`);
console.log(`${out.length - phr.size} mots, ${phr.size} expressions, ${(body.length / 1024).toFixed(0)} Ko`);
