import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MACHINE_STATIONS } from '../src/core/machine.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url));
const cues = JSON.parse(read('artifact/sfx.json'));
const js = ['sfx', 'app', 'machine3d', 'pcapp'].map((f) => read(`artifact/${f}.js`).toString()).join('\n');

test('bruitages : chaque poste de la machine a son survol et son entrée', () => {
  for (const s of MACHINE_STATIONS) for (const k of ['h_', 'c_']) assert.ok(cues[k + s.id]?.length, k + s.id);
});

test('bruitages : tout son demandé par la page existe', () => {
  const asked = [...js.matchAll(/sfxPlay\('(\w+)'/g)].map((m) => m[1]);
  const kinds = [...js.match(/function sfxKind[\s\S]*?\n}/)[0].matchAll(/(?:return|\?|:) '(\w+)'/g)].map((m) => m[1]);
  assert.ok(asked.length > 8 && kinds.length > 8);
  for (const k of [...asked, ...kinds, 'hov', 'hov_card', 'h_door', 'err', 'send']) assert.ok(cues[k], k);
});

test('bruitages : les découpes tiennent dans le fichier, sans se chevaucher', () => {
  const f = read('artifact/sfx.flac');
  assert.equal(f.subarray(0, 4).toString(), 'fLaC');
  const rate = (f[18] << 12) | (f[19] << 4) | (f[20] >> 4), total = (f[21] & 15) * 2 ** 32 + f.readUInt32BE(22), end = total / rate;
  let last = 0;
  for (const [at, len] of Object.values(cues).flat().sort((a, b) => a[0] - b[0])) { assert.ok(at >= last && len > 0.05 && len < 2 && at + len <= end); last = at + len; }
  assert.ok(f.length < 900 * 1024);
});
