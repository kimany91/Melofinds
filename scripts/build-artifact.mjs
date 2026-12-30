// Assemble la version « page Claude » de Melofinds en UN seul fichier HTML :
// le moteur (src/core) + les prods d'exemple + l'interface (artifact/).
//   node scripts/build-artifact.mjs   →   dist/melofinds.html (page Claude)
//                                     →   docs/index.html (version web, GitHub Pages)

import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

// Ordre = ordre des dépendances
const MODULES = [
  'src/core/text.js',
  'src/core/genres.js',
  'src/core/frartists.js',
  'src/core/artistmatch.js',
  'src/core/albums.js',
  'src/core/license.js',
  'src/core/bpm.js',
  'src/core/planner.js',
  'src/core/analyze.js',
  'src/core/filter.js',
  'src/core/ytparse.js',
  'src/core/tunebat.js',
  'src/core/usedby.js',
  'src/core/prodname.js',
  'src/core/prodtags.js',
  'src/core/lyrics.js',
  'src/core/genart.js',
  'src/core/textfx.js',
  'src/core/kinetic.js',
  'src/core/trim.js',
  'src/core/world3d.js',
  'src/core/special3d.js',
  'src/core/sculpt.js',
  'src/core/machine.js',
  'src/core/rimedata.js',
  'src/core/rimeicons.js',
  'src/core/rimes.js',
  'src/youtube/demo.js',
];

function stripModule(src, name) {
  const out = src
    .split('\n')
    .filter((line) => !/^import\s.+from\s+['"].+['"];?\s*$/.test(line))
    .map((line) => line.replace(/^export\s+(?=(?:async\s+)?function|const|let|class)/, ''))
    .join('\n');
  if (/^\s*(import|export)\s/m.test(out)) throw new Error(`${name} : import/export non géré`);
  return `// ===== ${name} =====\n${out}`;
}

const core = MODULES.map((m) => stripModule(read(m), m)).join('\n\n');
// identifiant de cette construction : l'app (APK, onglet resté ouvert) voit qu'une nouvelle version est en ligne
const BUILD_ID = new Date().toISOString();
const html = read('artifact/template.html')
  .replace('__BUILD__', () => new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(' ', ' à '))
  .replace('/*__STYLE__*/', () => `${read('artifact/style.css')}\n${read('artifact/mode3d.css')}`)
  .replace('/*__CORE__*/', () => core.replace(/<\/script/gi, '<\\/script'))
  .replace('/*__APP__*/', () => read('artifact/app.js').replace('/*__STUDIO3D__*/', () => `${read('artifact/studio3d.js')}\n${read('artifact/sculpt3d.js')}\n${read('artifact/special3d.js')}`).replace('/*__MACHINE3D__*/', () => `${read('artifact/machine3d.js')}\n${read('artifact/pages3d.js')}\n${read('artifact/pcapp.js')}\n${read('artifact/sfx.js').replace('/*__SFX__*/{}', () => read('artifact/sfx.json').trim())}`).replace(/<\/script/gi, '<\\/script'));

mkdirSync(join(ROOT, 'dist'), { recursive: true });
writeFileSync(join(ROOT, 'dist/melofinds.html'), html);
console.log(`dist/melofinds.html (${(html.length / 1024).toFixed(0)} Ko)`);

// Version web (GitHub Pages, dossier docs/) : même interface, page complète,
// recherche via l'API YouTube et lecteur intégré (interdit dans la page Claude).
const webHead = [
  '<!doctype html>',
  '<html lang="fr">',
  '<head>',
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">',
  '<meta name="description" content="Trouve des prods rap sur YouTube, vérifie la licence (free for profit, up to, payant) et écoute-les direct.">',
  '<meta name="theme-color" content="#0f1012">',
  '<link rel="icon" href="icon.svg" type="image/svg+xml">',
  '<link rel="icon" href="icon-192.png" type="image/png" sizes="192x192">',
  '<link rel="apple-touch-icon" href="apple-touch-icon.png">',
  '<link rel="manifest" href="manifest.webmanifest">',
  '<link rel="preconnect" href="https://www.googleapis.com">',
  '<link rel="preconnect" href="https://www.youtube-nocookie.com">',
  '<link rel="preconnect" href="https://www.youtube.com">',
  '<link rel="preconnect" href="https://i.ytimg.com">',
  '<link rel="preconnect" href="https://www.google.com">',
  '<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style>',
  `<script>window.MF_TARGET = "web"; window.MF_BUILD = "${BUILD_ID}";</script>`,
  '</head>',
  '<body>',
].join('\n');
const web = `${webHead}\n${html}\n</body>\n</html>\n`;
mkdirSync(join(ROOT, 'docs'), { recursive: true });
writeFileSync(join(ROOT, 'docs/index.html'), web);
writeFileSync(join(ROOT, 'docs/.nojekyll'), '');
writeFileSync(join(ROOT, 'docs/build.txt'), `${BUILD_ID}\n`);
copyFileSync(join(ROOT, 'artifact/sfx.flac'), join(ROOT, 'docs/sfx.flac'));  // bruitages : lus seulement en mode 3D
for (const f of ['icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'manifest.webmanifest']) {
  copyFileSync(join(ROOT, 'public', f), join(ROOT, 'docs', f));
}
console.log(`docs/index.html (${(web.length / 1024).toFixed(0)} Ko)`);
