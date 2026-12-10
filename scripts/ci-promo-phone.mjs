// CI : l'onglet Promo SANS PC, dans un vrai navigateur (Chromium) : Whisper dans la page
// (transformers.js, modèle téléchargé), paroles écrites puis paroles collées, vidéo créée sur
// place. Une voix de synthèse dit des mots à des moments connus, posée sur un beat : on mesure
// les mots retrouvés et l'écart des débuts de lignes.
//   node scripts/ci-promo-phone.mjs <dossier de travail>   (site servi sur http://127.0.0.1:8080)
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const D = process.argv[2] || 'promo-phone';
mkdirSync(D, { recursive: true });
// en français, comme les paroles de Melofinds (Whisper du téléphone écoute en français)
const PHRASE = 'elle veut que je reste avec elle tous les soirs mais moi je suis dans le studio avec mes gars on fait des sons jusqu au matin';
const words = PHRASE.split(' ');

// ---- voix : chaque mot dit à part (espeak-ng), assemblés à des moments connus
const SR = 22050;
const pcm = [];
const truth = [];
let t = 1.0;
const push = (n) => { for (let i = 0; i < n; i++) pcm.push(0); };
push(Math.round(SR * t));
words.forEach((w, i) => {
  const f = join(D, `w${i}.wav`);
  // voix française la plus naturelle disponible (pico), sinon espeak-ng
  try { execFileSync('pico2wave', ['-l', 'fr-FR', '-w', f, w]); } catch { execFileSync('espeak-ng', ['-v', 'fr', '-s', '170', '-w', f, w]); }
  const buf = readFileSync(f);
  let k = 12;  // trouve le bloc « data » du WAV
  while (k < buf.length - 8 && buf.toString('ascii', k, k + 4) !== 'data') k += 8 + buf.readUInt32LE(k + 4);
  const data = buf.subarray(k + 8, k + 8 + buf.readUInt32LE(k + 4));
  const s = [];
  for (let j = 0; j + 1 < data.length; j += 2) s.push(data.readInt16LE(j));
  let a = 0; while (a < s.length && Math.abs(s[a]) < 300) a++;
  let b = s.length - 1; while (b > a && Math.abs(s[b]) < 300) b--;
  truth.push({ w: w.toLowerCase(), s: pcm.length / SR });
  for (let j = a; j <= b; j++) pcm.push(s[j]);
  push(Math.round(SR * 0.06));
});
push(SR);
const wav = Buffer.alloc(44 + pcm.length * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + pcm.length * 2, 4); wav.write('WAVE', 8); wav.write('fmt ', 12);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(SR, 24); wav.writeUInt32LE(SR * 2, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(pcm.length * 2, 40);
pcm.forEach((v, i) => wav.writeInt16LE(Math.max(-32768, Math.min(32767, v)), 44 + i * 2));
writeFileSync(join(D, 'voix.wav'), wav);
const span = pcm.length / SR;
// sur un beat (basse + kick), comme un vrai morceau
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', join(D, 'voix.wav'), '-f', 'lavfi', '-i', `sine=frequency=55:duration=${span.toFixed(2)}`,
  '-f', 'lavfi', '-i', `aevalsrc=0.6*sin(2*PI*60*t)*exp(-12*mod(t\\,0.43)):d=${span.toFixed(2)}`,
  '-filter_complex', '[0:a]volume=1.6[v];[1:a]volume=0.25[b];[2:a]volume=0.5[k];[v][b][k]amix=3:duration=longest[o]', '-map', '[o]', '-ar', '44100', join(D, 'son.wav')]);
// cas difficile, comme un vrai son : 5 s d'intro sans voix, beat fort (basse, kick, charleston), la voix
// trois fois, extrait de 45 s (Whisper l'écoute en plusieurs fenêtres)
const span2 = 5 + span + 2 + span + 2 + span;
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=22050:cl=mono:d=5', '-i', join(D, 'voix.wav'),
  '-f', 'lavfi', '-i', 'anullsrc=r=22050:cl=mono:d=2', '-i', join(D, 'voix.wav'),
  '-f', 'lavfi', '-i', 'anullsrc=r=22050:cl=mono:d=2', '-i', join(D, 'voix.wav'),
  '-f', 'lavfi', '-i', `sine=frequency=55:duration=${span2.toFixed(2)}`,
  '-f', 'lavfi', '-i', `aevalsrc=0.9*sin(2*PI*55*t)*exp(-9*mod(t\\,0.43)):d=${span2.toFixed(2)}`,
  '-f', 'lavfi', '-i', `anoisesrc=d=${span2.toFixed(2)}:c=white:a=0.5`,
  '-filter_complex', '[0:a][1:a][2:a][3:a][4:a][5:a]concat=n=6:v=0:a=1,volume=1.2[v];[6:a]volume=0.5[b];[7:a]volume=1.0[k];[8:a]highpass=f=7000,volume=0.6[h];[v][b][k][h]amix=4:duration=longest[o]',
  '-map', '[o]', '-ar', '44100', join(D, 'son-difficile.wav')]);
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=540x960:rate=30', '-t', '4', '-pix_fmt', 'yuv420p', join(D, 'visuel.mp4')]);

const res = { truth: truth.map((x) => [x.w, +x.s.toFixed(2)]) };
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--autoplay-policy=no-user-gesture-required', '--enable-unsafe-webgpu'] });  // WebGPU simulé (sans demi-précision) : mode « Puissant »
const ctx = await browser.newContext({ viewport: { width: 412, height: 900 }, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
const lines = () => page.$$eval('#prLyrics .pr-line', (rows) => rows.map((r) => ({ t: r.querySelector('.pr-txt').value, s: r.querySelector('.pr-t').value })));
// lance une étape et attend qu'elle finisse (barre d'avancement affichée puis cachée)
async function job(click, timeout) {
  await page.evaluate(() => { document.querySelector('#toastMsg').textContent = ''; });
  await click();
  await page.waitForSelector('#prJob:not([hidden])', { timeout: 15000 }).catch(() => {});
  await page.waitForSelector('#prJob', { state: 'hidden', timeout });
  return page.textContent('#toastMsg');
}
const sec = (x) => { const m = String(x).match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/); return m ? Number(m[1] || 0) * 60 + Number(m[2]) : NaN; };
// écart des débuts de lignes : le 1er mot de chaque ligne, retrouvé dans l'ordre
function lineErr(ls) {
  const out = [];
  let k = 0;
  for (const l of ls) {
    const w = l.t.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, '').split(' ')[0];
    for (let j = k; j < Math.min(k + 6, truth.length); j++) if (truth[j].w === w) { out.push(+(sec(l.s) - truth[j].s).toFixed(2)); k = j + 1; break; }
  }
  const ab = out.map(Math.abs);
  return { n: out.length, sur: ls.length, moy: ab.length ? +(ab.reduce((a, b) => a + b, 0) / ab.length).toFixed(3) : null, pire: ab.length ? Math.max(...ab) : null, ecarts: out };
}
async function run(model) {
  const r = {};
  await page.goto(`http://127.0.0.1:8080/index.html?run=${model}#promo`);  // vraie nouvelle page à chaque essai
  await page.waitForSelector('#prTab-son');
  await page.click('#prTab-son');  // studio en onglets : une étape à la fois
  await page.click(`#prEngine .seg-btn:has-text("${{ precis: 'Précis', leger: 'Léger', puissant: 'Puissant' }[model]}")`, { timeout: 10000 }).catch(() => { r.bouton_absent = true; });
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#prSound .pr-row button')]);
  await fc.setFiles(join(D, 'son.wav'));
  await page.waitForFunction(() => /au total/.test(document.querySelector('#prSound')?.textContent || ''), null, { timeout: 30000 });
  await page.click('#prSound .seg-btn:has-text("30 s")');  // tout le passage (la voix dure moins)
  // 1) paroles écrites automatiquement
  await page.click('#prTab-paroles');
  let t0 = Date.now();
  r.toast = await job(() => page.click('#prGo'), 900000);
  r.auto_s = Math.round((Date.now() - t0) / 1000);
  r.auto = await lines();
  const got = r.auto.map((l) => l.t.toLowerCase()).join(' ').replace(/[^\p{L}\p{N}' ]/gu, '').split(/\s+/).filter(Boolean);
  r.mots_justes = got.filter((w) => words.map((x) => x.toLowerCase()).includes(w)).length;
  r.precision_auto = lineErr(r.auto);
  r.moteurs = await page.evaluate(() => [...new Set((window.__mfAsrLog || []).map((x) => x.moteur).filter(Boolean))]);
  // 2) paroles collées (avec une ligne en trop au début et des retours à la ligne)
  await page.fill('#prText', `Intro (x2)\n${[0, 6, 12, 18, 24].map((i) => words.slice(i, i + 6).join(' ')).filter(Boolean).join('\n')}`);
  t0 = Date.now();
  r.toast_colle = await job(() => page.click('#prGo'), 600000);
  r.colle_s = Math.round((Date.now() - t0) / 1000);
  r.colle = await lines();
  r.colle_texte = r.colle.map((l) => l.t).join(' ').toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, '').split(/\s+/).join(' ');
  r.colle_mots_ok = r.colle_texte === PHRASE.toLowerCase();
  r.precision_colle = lineErr(r.colle);
  return r;
}
// paroles écrites toutes seules sur le cas difficile
async function hard() {
  const r = {};
  await page.goto('http://127.0.0.1:8080/index.html?run=difficile#promo');
  await page.waitForSelector('#prTab-son');
  await page.click('#prTab-son');  // studio en onglets : une étape à la fois
  await page.click('#prEngine .seg-btn:has-text("Précis")').catch(() => {});
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#prSound .pr-row button')]);
  await fc.setFiles(join(D, 'son-difficile.wav'));
  await page.waitForFunction(() => /au total/.test(document.querySelector('#prSound')?.textContent || ''), null, { timeout: 30000 });
  await page.click('#prSound .seg-btn:has-text("45 s")');
  await page.click('#prTab-paroles');
  await page.fill('#prText', '');
  r.toast = await job(() => page.click('#prGo'), 900000);
  r.lignes = await lines();
  r.ecoutes = await page.evaluate(() => window.__mfAsrLog || null);
  const got = r.lignes.map((l) => l.t.toLowerCase()).join(' ').replace(/[^\p{L}\p{N}' ]/gu, '').split(/\s+/).filter(Boolean);
  r.mots_justes = got.filter((w) => words.includes(w)).length;
  return r;
}
try {
  res.difficile = await hard();
  res.precis = await run('precis');  // le réglage par défaut
  // vidéo créée sur le téléphone (visuel de ce téléphone)
  await page.click('#prTab-visuel');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#prVisual .pr-row button.ghost')]);
  await fc.setFiles(join(D, 'visuel.mp4'));
  await page.waitForSelector('#prVisual .pr-vcard.on', { timeout: 30000 });
  await page.click('#prTab-video');
  res.toast_video = await job(() => page.click('#prExport button.primary'), 180000);
  await page.waitForSelector('#prExport .pr-result video', { timeout: 30000 });
  const data = await page.$eval('#prExport .pr-result video', async (v) => {
    const b = await (await fetch(v.src)).blob();
    return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); });
  });
  writeFileSync(join(D, 'promo-telephone.mp4'), Buffer.from(data.split(',')[1], 'base64'));
  res.video = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height:format=duration', '-of', 'json', join(D, 'promo-telephone.mp4')]).toString();
  try { res.leger = await run('leger'); } catch (e) { res.leger = { err: String(e.message).slice(0, 300) }; }
  // carte graphique (WebGPU simulé sur le processeur : très lent ici) : mesuré, pas bloquant ;
  // l'étape affichée est relevée toutes les 20 s pour voir où ça en est
  const trace = setInterval(() => { page.evaluate(() => `${Math.round(performance.now() / 1000)}s ${document.querySelector('#prJob')?.textContent || ''}`.slice(0, 160)).then((t) => (res.puissant_etapes ||= []).push(t)).catch(() => {}); }, 20000);
  try { res.puissant = await run('puissant'); } catch (e) { res.puissant = { err: String(e.message).slice(0, 300) }; }
  clearInterval(trace);
  res.puissant_log = await page.evaluate(() => window.__mfAsrLog || null).catch(() => null);
} catch (e) {
  res.err = String(e.stack || e).slice(0, 1500);
  await page.screenshot({ path: join(D, 'echec.png'), fullPage: true }).catch(() => {});
}
res.erreurs_page = errs.slice(0, 10);
await browser.close();
const L = res.precis || {};
const vdur = Number((String(res.video || '').match(/"duration": "([\d.]+)"/) || [])[1]);
res.ok = Boolean((res.difficile?.mots_justes || 0) >= words.length * 0.5 && L.auto?.length && L.colle_mots_ok && L.precision_colle?.moy != null && L.precision_colle.moy <= 0.12 && L.mots_justes >= words.length * 0.7 && vdur >= span - 0.3 && vdur <= span + 0.5);  // l'extrait s'arrête à la fin du son
console.log(JSON.stringify(res, null, 1));
process.exit(res.ok ? 0 : 1);
