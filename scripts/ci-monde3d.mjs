// CI : le studio 3D de Promo dans un vrai navigateur (Three.js chargé comme sur le site) :
// monde créé, réglages changés, monde choisi, puis la vidéo filmée sur place. On vérifie la
// vidéo (durée, 1080x1920), que l'image bouge (la caméra avance) et qu'elle n'est pas noire.
//   node scripts/ci-monde3d.mjs <dossier de travail>   (site servi sur http://127.0.0.1:8080)
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const D = process.argv[2] || 'monde3d';
mkdirSync(D, { recursive: true });
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=55:d=12', '-f', 'lavfi', '-i', 'anoisesrc=d=12:a=0.2',
  '-filter_complex', '[0][1]amix=2,volume=2', '-ar', '44100', join(D, 'son.wav')]);
const res = {};
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined,
  args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 412, height: 900 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/fonts|favicon/.test(m.text())) errs.push(m.text().slice(0, 200)); });
// images de la vidéo en petit (gris) : pour voir si ça bouge et si ce n'est pas noir
const gray = (file, t) => execFileSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-ss', String(t), '-frames:v', '1', '-vf', 'scale=18:32,format=gray', '-f', 'rawvideo', '-']);
try {
  await page.goto('http://127.0.0.1:8080/index.html#promo');
  await page.waitForSelector('#prTab-son');
  await page.click('#prTab-son');  // studio en onglets : une étape à la fois
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#prSound .pr-row button')]);
  await fc.setFiles(join(D, 'son.wav'));
  await page.waitForFunction(() => /au total/.test(document.querySelector('#prSound')?.textContent || ''), null, { timeout: 30000 });
  await page.click('#prSound .pr-dur-btn:has-text("10 s")');
  await page.click('#prTab-paroles');
  await page.click('text=+ Ajouter une ligne');
  await page.locator('#prLyrics .pr-txt').last().fill('Monde 3D');
  let t0 = Date.now();
  await page.click('#prTab-visuel');
  await page.click('text=Ouvrir le studio 3D');
  await page.waitForSelector('#w3Load[hidden]', { state: 'attached', timeout: 120000 });
  res.chargement_s = Math.round((Date.now() - t0) / 1000);
  // un lieu tout fait, puis une autre version de ce lieu
  await page.click('#w3Panel .w3-theme[data-theme="lac"]');
  await page.click('text=Nouveau monde');
  // réglages avancés : paysage, décor, caméra, étalonnage
  await page.click('#w3Tabs .seg-btn:has-text("Avancé")');
  await page.click('#w3Panel .seg-btn:has-text("Montagnes")');
  await page.click('#w3Sub .seg-btn:has-text("Décor")');
  await page.click('#w3Panel .w3-gh:has-text("Chaînes") input');
  await page.click('#w3Panel .w3-gh:has-text("Cristaux") input');
  await page.locator('#w3Panel .w3-group:has-text("Cristaux") .seg-btn:has-text("Glitch")').click();
  await page.click('#w3Tabs .seg-btn:has-text("Caméra")');
  await page.click('#w3Panel .seg-btn:has-text("Rase-mottes")');
  await page.click('.w3-bottom button:has-text("Autre itinéraire")');
  await page.click('#w3Tabs .seg-btn:has-text("Avancé")');
  await page.click('#w3Sub .seg-btn:has-text("Étalonnage")');
  await page.click('#w3Panel .seg-btn:has-text("Ciné")');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(D, 'studio.png') });
  await page.click('text=Utiliser ce monde');
  res.choisi = await page.textContent('.pr-w3 .chip');
  t0 = Date.now();
  await page.click('#prTab-video');
  await page.click('#prExport button.primary');
  await page.waitForSelector('#prExport .pr-result video', { timeout: 1500000 });  // rendu logiciel (sans GPU) sur les machines GitHub : lent (sol calculé au pixel : ~8–11 min)
  res.video_s = Math.round((Date.now() - t0) / 1000);
  const data = await page.$eval('#prExport .pr-result video', async (v) => {
    const b = await (await fetch(v.src)).blob();
    return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); });
  });
  const file = join(D, 'monde3d.mp4');
  writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
  const pr = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', file]).toString());
  res.duree = Number(pr.format?.duration);
  res.taille = pr.streams.filter((s) => s.codec_type === 'video').map((s) => `${s.width}x${s.height}`)[0];
  res.son = pr.streams.some((s) => s.codec_type === 'audio');
  res.images = Number(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', file]).toString().trim());
  const a = gray(file, 1.5), b = gray(file, Math.max(2, res.duree - 1.5));
  res.lumiere = Math.round(a.reduce((s, v) => s + v, 0) / a.length);
  res.mouvement = b.length === a.length ? Math.round(a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length) : -1;
} catch (e) {
  res.err = String(e.stack || e).slice(0, 1500);
  await page.screenshot({ path: join(D, 'echec.png'), fullPage: true }).catch(() => {});
}
res.erreurs_page = errs.slice(0, 10);
await browser.close();
res.ok = Boolean(!res.err && res.duree >= 9.5 && res.duree <= 10.6 && res.taille === '1080x1920' && res.lumiere > 25 && res.mouvement > 4 && res.images >= 280 && res.son && !res.erreurs_page.length);
console.log(JSON.stringify(res, null, 1));
process.exit(res.ok ? 0 : 1);
