// Monde 3D généré (Promo) : terrain au bruit de Perlin (plaine, collines, montagnes, île, canyon, désert,
// neige), eau et rivière creusée, végétation et décor placés par des règles (pente, hauteur, eau, distances),
// puis un itinéraire de caméra calculé sur le terrain : un vrai plan-séquence (A*, lissage, hauteur qui suit
// le relief sans le traverser, vitesse qui ralentit dans les virages et devant ce qu'il y a à voir, regard
// attiré par les lieux). Tout est déterministe : même réglage = même monde, même film. Aucune IA.

// ---------- hasard reproductible
export function w3dRng(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- bruit de Perlin (amélioré) 2D, permutation tirée du seed
export function w3dPerlin(seed) {
  const r = w3dRng(seed);
  const p = new Uint8Array(512);
  const base = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [base[i], base[j]] = [base[j], base[i]]; }
  for (let i = 0; i < 512; i++) p[i] = base[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const grad = (h, x, y) => { switch (h & 7) { case 0: return x + y; case 1: return -x + y; case 2: return x - y; case 3: return -x - y; case 4: return x; case 5: return -x; case 6: return y; default: return -y; } };
  return (x, y) => {
    const X = Math.floor(x), Y = Math.floor(y);
    const xf = x - X, yf = y - Y;
    const xi = X & 255, yi = Y & 255;
    const u = fade(xf), v = fade(yf);
    const aa = p[p[xi] + yi], ab = p[p[xi] + yi + 1], ba = p[p[xi + 1] + yi], bb = p[p[xi + 1] + yi + 1];
    return lerp(lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u), lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u), v) * 0.94;
  };
}
function fbm(n, x, y, oct, gain) {
  let s = 0, a = 1, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) { s += a * n(x * f, y * f); norm += a; a *= gain; f *= 2.03; }
  return s / norm;
}
function ridged(n, x, y, oct, gain) {
  let s = 0, a = 0.5, f = 1, w = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    let v = 1 - Math.abs(n(x * f, y * f));
    v *= v;
    v *= w;
    w = clamp(v * 2, 0, 1);
    s += v * a; norm += a; a *= gain; f *= 2.1;
  }
  return s / norm;
}

// ---------- réglages
export const W3D_BIOMES = {
  plaine: { label: 'Plaine', mountains: 0, hills: 0.18, rough: 0.35, scale: 1, water: 0.08, river: true },
  collines: { label: 'Collines', mountains: 0.12, hills: 0.65, rough: 0.45, scale: 1, water: 0.1, river: true },
  montagnes: { label: 'Montagnes', mountains: 0.9, hills: 0.4, rough: 0.6, scale: 1, water: 0.12, river: true },
  ile: { label: 'Île', mountains: 0.35, hills: 0.45, rough: 0.5, scale: 1, water: 0.42, river: false },
  canyon: { label: 'Canyon', mountains: 0.55, hills: 0.3, rough: 0.5, scale: 1, water: 0.06, river: true },
  desert: { label: 'Désert', mountains: 0.15, hills: 0.5, rough: 0.3, scale: 1.2, water: 0, river: false },
  neige: { label: 'Neige', mountains: 0.75, hills: 0.45, rough: 0.55, scale: 1, water: 0.1, river: false },
  plage: { label: 'Plage', mountains: 0.1, hills: 0.4, rough: 0.35, scale: 1.1, water: 0.42, river: false },
  foret: { label: 'Forêt', mountains: 0.18, hills: 0.55, rough: 0.5, scale: 1, water: 0.08, river: true },
  feerique: { label: 'Féerique', mountains: 0.25, hills: 0.6, rough: 0.5, scale: 0.9, water: 0.12, river: true },
  ville: { label: 'Ville', mountains: 0.1, hills: 0.2, rough: 0.2, scale: 1.2, water: 0.06, river: false },
  ciel: { label: 'Nuages', mountains: 1, hills: 0.35, rough: 0.6, scale: 0.8, water: 0.58, river: false },
  volcan: { label: 'Volcan', mountains: 0.7, hills: 0.35, rough: 0.7, scale: 1, water: 0.1, river: true },
};
// couleurs du sol (RGB 0..1) : herbe, herbe sombre, sable, roche, neige, terre
const GROUND = {
  plaine: [[0.42, 0.62, 0.25], [0.3, 0.5, 0.2], [0.82, 0.76, 0.55], [0.5, 0.48, 0.45], [0.95, 0.96, 0.98], [0.45, 0.35, 0.24]],
  collines: [[0.4, 0.6, 0.26], [0.27, 0.46, 0.2], [0.8, 0.74, 0.54], [0.48, 0.46, 0.44], [0.95, 0.96, 0.98], [0.44, 0.34, 0.24]],
  montagnes: [[0.36, 0.52, 0.24], [0.24, 0.4, 0.2], [0.76, 0.71, 0.55], [0.45, 0.44, 0.44], [0.96, 0.97, 0.99], [0.4, 0.33, 0.26]],
  ile: [[0.38, 0.64, 0.28], [0.22, 0.5, 0.24], [0.93, 0.86, 0.62], [0.52, 0.5, 0.46], [0.34, 0.48, 0.3], [0.5, 0.4, 0.28]],
  canyon: [[0.62, 0.48, 0.28], [0.55, 0.38, 0.22], [0.86, 0.66, 0.44], [0.66, 0.34, 0.2], [0.92, 0.84, 0.74], [0.56, 0.32, 0.2]],
  desert: [[0.86, 0.72, 0.46], [0.8, 0.64, 0.4], [0.92, 0.8, 0.56], [0.72, 0.52, 0.34], [0.96, 0.9, 0.78], [0.7, 0.54, 0.36]],
  neige: [[0.86, 0.9, 0.95], [0.74, 0.8, 0.86], [0.8, 0.8, 0.78], [0.42, 0.44, 0.48], [0.97, 0.98, 1], [0.5, 0.48, 0.48]],
  plage: [[0.42, 0.62, 0.3], [0.3, 0.52, 0.26], [0.95, 0.88, 0.68], [0.56, 0.52, 0.47], [0.46, 0.54, 0.36], [0.62, 0.52, 0.36]],
  foret: [[0.3, 0.46, 0.2], [0.24, 0.34, 0.16], [0.72, 0.66, 0.5], [0.42, 0.42, 0.38], [0.94, 0.95, 0.97], [0.36, 0.28, 0.18]],
  feerique: [[0.2, 0.42, 0.36], [0.16, 0.3, 0.3], [0.58, 0.6, 0.7], [0.34, 0.34, 0.44], [0.86, 0.9, 1], [0.3, 0.22, 0.34]],
  ville: [[0.38, 0.54, 0.26], [0.3, 0.46, 0.22], [0.72, 0.68, 0.58], [0.46, 0.45, 0.44], [0.94, 0.95, 0.97], [0.4, 0.34, 0.28]],
  ciel: [[0.34, 0.5, 0.26], [0.24, 0.38, 0.2], [0.7, 0.66, 0.56], [0.48, 0.47, 0.48], [0.97, 0.98, 1], [0.4, 0.34, 0.28]],
  volcan: [[0.2, 0.18, 0.17], [0.13, 0.12, 0.12], [0.32, 0.2, 0.14], [0.24, 0.21, 0.2], [0.42, 0.4, 0.38], [0.36, 0.14, 0.07]],
};
export const W3D_TREES = { sapin: 'Sapin', chene: 'Chêne', bouleau: 'Bouleau', palmier: 'Palmier', cerisier: 'Cerisier', mort: 'Arbre mort', cactus: 'Cactus', feerique: 'Arbre féerique', coeur: 'Cœur taillé', buisson: 'Buisson', erable: 'Érable d’automne' };
export const W3D_FLOWERS = { coquelicot: 'Coquelicot', tulipe: 'Tulipe', marguerite: 'Marguerite', lavande: 'Lavande', tournesol: 'Tournesol', rose: 'Rose' };
export const W3D_PROPS = { chateau: 'Château', cachot: 'Cachot', chaines: 'Chaînes', ruines: 'Ruines', cristaux: 'Cristaux', lanternes: 'Lanternes', statues: 'Statues',
  immeubles: 'Ville (rues et immeubles)', champignons: 'Champignons', parasols: 'Parasols de plage', coeurs: 'Arches en cœur' };
// ambiance : ce qui flotte dans l'air autour de la caméra
export const W3D_AMBIANCE = { aucune: 'Aucune', petales: 'Pétales', lucioles: 'Lucioles', neige: 'Neige qui tombe', pluie: 'Pluie', braises: 'Braises', feuilles: 'Feuilles' };
export const W3D_FX = { aucun: 'Aucun', glitch: 'Glitch', lueur: 'Lueur', pulse: 'Pulse au son' };
export const W3D_SKIES = { jour: 'Jour', aube: 'Aube', coucher: 'Coucher', nuit: 'Nuit', brume: 'Brume', orage: 'Orage' };
export const W3D_CAMS = { drone: 'Drone', rase: 'Rase-mottes', promenade: 'Promenade', orbite: 'Orbite' };
export const W3D_KEEP_REST = { gris: 'Le reste en gris', noir: 'Le reste en noir' };
// étalonnage : préréglages (toutes les valeurs restent modifiables)
export const W3D_GRADES = {
  naturel: { label: 'Naturel' },
  cine: { label: 'Ciné', contrast: 0.25, saturation: -0.15, temp: 0.12, shadowsHue: 190, shadows: 0.25, highlightsHue: 35, highlights: 0.2, vignette: 0.45, grain: 0.18 },
  greenglitch: { label: 'Greenglitch', green: 1, exposure: 0.08, contrast: 0.12, blacks: 0.08, sharpen: 0.25, bloom: 0.4, grain: 0.32, scan: 0.4, glitch: 0.16, vignette: 0.5 },
  matrix: { label: 'Une couleur & noir', keep: true, keepHue: 120, keepWidth: 70, keepRest: 'noir', contrast: 0.35, saturation: 0.3, blacks: 0.35, grain: 0.25, vignette: 0.5 },
  nb: { label: 'Noir & blanc', saturation: -1, contrast: 0.35, grain: 0.3, vignette: 0.35 },
  vintage: { label: 'Vintage', saturation: -0.3, temp: 0.3, tint: 0.08, contrast: -0.1, blacks: -0.25, grain: 0.45, vignette: 0.55, blur: 0.08 },
  neon: { label: 'Néon', saturation: 0.6, contrast: 0.3, tint: 0.3, shadowsHue: 280, shadows: 0.45, highlightsHue: 180, highlights: 0.35, glitch: 0.25 },
  reve: { label: 'Rêve', exposure: 0.2, contrast: -0.2, saturation: -0.1, blur: 0.25, highlightsHue: 320, highlights: 0.25, grain: 0.12 },
};
// thèmes tout faits : un lieu beau d'un clic. Chaque graine en donne une autre version (heure, relief,
// eau, végétation, plan caméra) tirée dans « vary » : des variantes choisies pour rester belles.
// sw : les deux couleurs de la carte dans la galerie.
const OFF = { on: false };
export const W3D_THEMES = {
  plage: { label: 'Plage', sw: ['#7fd3e6', '#f1dca4'], cfg: { biome: 'plage', sky: 'jour', trees: { types: ['palmier'], density: 0.45 }, flowers: OFF, rocks: { on: true, density: 0.25 },
    props: { chateau: OFF, lanternes: OFF, parasols: { on: true, density: 0.6 } }, camera: { style: 'rase', height: 0.7 }, grade: { preset: 'naturel', saturation: 0.12 } },
    vary: { sky: ['jour', 'jour', 'aube'], cams: ['rase', 'drone', 'promenade', 'orbite'] } },
  coucherplage: { label: 'Plage au coucher', sw: ['#f08a4b', '#3a4f86'], cfg: { biome: 'plage', sky: 'coucher', trees: { types: ['palmier'], density: 0.5 }, flowers: OFF, rocks: { on: true, density: 0.25 },
    props: { chateau: OFF, lanternes: { on: true, density: 0.3 }, parasols: { on: true, density: 0.35 } }, camera: { style: 'drone', height: 0.6 }, grade: { preset: 'cine' } },
    vary: { cams: ['drone', 'rase', 'orbite', 'promenade'] } },
  ile: { label: 'Île tropicale', sw: ['#2fb3c9', '#5fae4a'], cfg: { biome: 'ile', sky: 'jour', trees: { types: ['palmier', 'buisson'] }, props: { chateau: OFF, lanternes: OFF, parasols: { on: true, density: 0.4 } },
    camera: { style: 'drone' }, grade: { preset: 'naturel', saturation: 0.2 } },
    vary: { sky: ['jour', 'jour', 'coucher', 'aube'], cams: ['drone', 'rase', 'orbite'] } },
  amour: { label: 'L’amour', sw: ['#f26d8f', '#ffc2d1'], cfg: { biome: 'collines', sky: 'coucher', trees: { types: ['cerisier', 'coeur'], density: 0.55 }, flowers: { on: true, types: ['rose', 'tulipe'], density: 0.85 },
    props: { chateau: OFF, lanternes: { on: true, density: 0.6 }, coeurs: { on: true, density: 0.6 } }, ambiance: { type: 'petales', density: 0.6 }, camera: { style: 'rase', height: 0.6 }, grade: { preset: 'reve' } },
    vary: { sky: ['coucher', 'aube', 'jour'], cams: ['rase', 'promenade', 'drone', 'orbite'], trees: [['cerisier', 'coeur'], ['coeur', 'buisson', 'cerisier']] } },
  ciel: { label: 'Au-dessus des nuages', sw: ['#f7c88f', '#c9d6ee'], cfg: { biome: 'ciel', sky: 'aube', trees: { types: ['sapin'], density: 0.35 }, props: { chateau: { on: true }, lanternes: OFF },
    camera: { style: 'drone', height: 1.2 }, grade: { preset: 'cine', contrast: 0.1 } },
    vary: { sky: ['aube', 'jour', 'coucher'], cams: ['drone', 'orbite', 'rase'] } },
  enchantee: { label: 'Forêt enchantée', sw: ['#5e4ad0', '#1d3b40'], cfg: { biome: 'feerique', sky: 'nuit', trees: { types: ['feerique', 'sapin'], density: 0.85 }, flowers: { on: true, types: ['lavande', 'marguerite'], density: 0.4 },
    props: { chateau: OFF, lanternes: { on: true, density: 0.5 }, champignons: { on: true, density: 0.8 }, cristaux: { on: true, density: 0.4 } }, ambiance: { type: 'lucioles', density: 0.75 },
    camera: { style: 'promenade' }, grade: { preset: 'reve', bloom: 0.55, highlightsHue: 280 } },
    vary: { sky: ['nuit', 'nuit', 'brume'], cams: ['promenade', 'rase', 'drone'] } },
  foret: { label: 'Forêt', sw: ['#3f7a3a', '#a7c97a'], cfg: { biome: 'foret', sky: 'jour', trees: { density: 1 }, props: { chateau: OFF, lanternes: OFF, champignons: { on: true, density: 0.35 } },
    rocks: { on: true, density: 0.5 }, ambiance: { type: 'feuilles', density: 0.35 }, camera: { style: 'promenade' }, grade: { preset: 'cine', saturation: 0 } },
    vary: { sky: ['jour', 'brume', 'aube'], cams: ['promenade', 'rase', 'drone'], trees: [['chene', 'sapin', 'bouleau', 'buisson'], ['sapin', 'bouleau'], ['chene', 'buisson', 'bouleau']] } },
  automne: { label: 'Automne', sw: ['#d9732a', '#7a3b1e'], cfg: { biome: 'collines', sky: 'coucher', terrain: { river: true }, trees: { types: ['erable', 'chene'], density: 0.65 },
    flowers: { on: true, types: ['tournesol', 'coquelicot'], density: 0.25 }, props: { chateau: OFF, lanternes: { on: true, density: 0.4 }, champignons: { on: true, density: 0.3 } },
    ambiance: { type: 'feuilles', density: 0.6 }, camera: { style: 'rase', height: 0.8 }, grade: { preset: 'cine', temp: 0.2, saturation: 0.1 } },
    vary: { sky: ['coucher', 'aube', 'brume', 'jour'], cams: ['rase', 'promenade', 'drone'], trees: [['erable', 'chene'], ['erable', 'bouleau'], ['erable']] } },
  printemps: { label: 'Champs de tulipes', sw: ['#9bd36a', '#f6a3c0'], cfg: { biome: 'plaine', sky: 'jour', terrain: { river: false, water: 0.03 }, trees: { types: ['cerisier', 'chene'], density: 0.3 },
    flowers: { on: true, types: ['tulipe'], density: 1, field: true }, props: { chateau: OFF, lanternes: OFF }, ambiance: { type: 'petales', density: 0.3 },
    camera: { style: 'rase', height: 0.7 }, grade: { preset: 'naturel', saturation: 0.15 } },
    vary: { sky: ['jour', 'jour', 'aube'], cams: ['rase', 'promenade', 'drone'] } },
  lavande: { label: 'Champs de lavande', sw: ['#8e6fd8', '#f2b56b'], cfg: { biome: 'plaine', sky: 'coucher', terrain: { river: false, water: 0.03 }, trees: { types: ['chene'], density: 0.18 },
    flowers: { on: true, types: ['lavande'], density: 1, field: true }, props: { chateau: OFF, ruines: { on: true, density: 0.3 }, lanternes: OFF },
    camera: { style: 'rase', height: 0.6 }, grade: { preset: 'cine', temp: 0.15 } },
    vary: { sky: ['coucher', 'jour', 'aube'], cams: ['rase', 'drone', 'promenade'] } },
  sakura: { label: 'Cerisiers du Japon', sw: ['#f5b8cf', '#7d6aa8'], cfg: { biome: 'collines', sky: 'aube', terrain: { river: true }, trees: { types: ['cerisier'], density: 0.6 }, flowers: { on: true, types: ['tulipe', 'marguerite'], density: 0.4 },
    props: { chateau: OFF, lanternes: { on: true, density: 0.7 } }, ambiance: { type: 'petales', density: 0.45 }, camera: { style: 'promenade' }, grade: { preset: 'reve', saturation: 0.1 } },
    vary: { sky: ['aube', 'jour', 'coucher', 'nuit'], cams: ['promenade', 'rase', 'drone'] } },
  lucioles: { label: 'Nuit des lucioles', sw: ['#1b2a4a', '#e8d36a'], cfg: { biome: 'collines', sky: 'nuit', terrain: { river: true }, trees: { types: ['chene', 'bouleau'], density: 0.45 },
    flowers: { on: true, types: ['marguerite', 'lavande'], density: 0.5 }, props: { chateau: OFF, lanternes: { on: true, density: 0.6 } }, ambiance: { type: 'lucioles', density: 0.9 },
    camera: { style: 'promenade' }, grade: { preset: 'reve', bloom: 0.5 } },
    vary: { cams: ['promenade', 'rase'] } },
  lac: { label: 'Lac de montagne', sw: ['#4f8fb8', '#e9eef2'], cfg: { biome: 'montagnes', sky: 'brume', terrain: { water: 0.3, river: true }, trees: { types: ['sapin', 'bouleau'], density: 0.6 },
    props: { chateau: OFF, lanternes: OFF }, camera: { style: 'drone', height: 0.8 }, grade: { preset: 'cine', saturation: -0.05 } },
    vary: { sky: ['brume', 'aube', 'jour', 'coucher'], cams: ['drone', 'rase', 'orbite'] } },
  montagnes: { label: 'Montagnes', sw: ['#6f8fa6', '#f3f4f6'], cfg: { biome: 'montagnes', sky: 'jour', camera: { style: 'drone' }, grade: { preset: 'naturel' } },
    vary: { sky: ['jour', 'aube', 'coucher', 'brume'], cams: ['drone', 'rase', 'orbite'] } },
  hiver: { label: 'Hiver', sw: ['#dfe9f5', '#7d93b5'], cfg: { biome: 'neige', sky: 'brume', props: { chateau: { on: true }, lanternes: { on: true } }, ambiance: { type: 'neige', density: 0.7 },
    camera: { style: 'drone' }, grade: { preset: 'naturel', temp: -0.25 } },
    vary: { sky: ['brume', 'jour', 'aube', 'nuit'], cams: ['drone', 'rase', 'orbite', 'promenade'] } },
  canyon: { label: 'Canyon', sw: ['#c3622f', '#f0b072'], cfg: { biome: 'canyon', sky: 'coucher', trees: { types: ['cactus', 'mort'], density: 0.2 }, flowers: OFF,
    props: { chateau: OFF, lanternes: OFF, ruines: { on: true, density: 0.3 } }, camera: { style: 'rase', height: 0.9 }, grade: { preset: 'cine', temp: 0.15 } },
    vary: { sky: ['coucher', 'jour', 'aube'], cams: ['rase', 'drone', 'orbite'] } },
  desert: { label: 'Désert', sw: ['#e0b070', '#b4643c'], cfg: { biome: 'desert', sky: 'coucher', props: { chateau: OFF, ruines: { on: true, density: 0.5 }, statues: { on: true, density: 0.4 } },
    camera: { style: 'rase' }, grade: { preset: 'vintage' } },
    vary: { sky: ['coucher', 'jour', 'aube', 'nuit'], cams: ['rase', 'drone', 'orbite'] } },
  volcan: { label: 'Volcan', sw: ['#ff6a1a', '#2a1a18'], cfg: { biome: 'volcan', sky: 'orage', trees: { types: ['mort'], density: 0.2 }, props: { chateau: OFF, lanternes: OFF, cachot: { on: true }, chaines: { on: true, density: 0.3 } },
    ambiance: { type: 'braises', density: 0.8 }, camera: { style: 'drone', height: 0.8 }, grade: { preset: 'cine', bloom: 0.6 } },
    vary: { sky: ['orage', 'nuit', 'coucher'], cams: ['drone', 'rase', 'orbite'] } },
  ville: { label: 'City la nuit', sw: ['#1a2350', '#f2c46d'], cfg: { biome: 'ville', sky: 'nuit', props: { chateau: OFF, immeubles: { on: true, density: 0.75 }, lanternes: { on: true, density: 0.6 } },
    camera: { style: 'drone', height: 0.75 }, grade: { preset: 'cine', bloom: 0.5 } },
    vary: { sky: ['nuit', 'nuit', 'coucher'], cams: ['drone', 'rase', 'orbite'], flat: true } },
  villepluie: { label: 'City sous la pluie', sw: ['#3c4654', '#d9b36a'], cfg: { biome: 'ville', sky: 'orage', props: { chateau: OFF, immeubles: { on: true, density: 0.6 }, lanternes: { on: true } },
    ambiance: { type: 'pluie', density: 0.8 }, camera: { style: 'rase', height: 0.9 }, grade: { preset: 'cine', saturation: -0.3, bloom: 0.45 } },
    vary: { cams: ['rase', 'promenade', 'drone'], flat: true } },
  matrix: { label: 'Matrix', sw: ['#0a0f0a', '#3cff7a'], cfg: { biome: 'ville', sky: 'nuit', props: { chateau: OFF, immeubles: { on: true, density: 0.9 }, lanternes: OFF },
    ambiance: { type: 'pluie', density: 0.5 }, camera: { style: 'drone', height: 0.7 }, grade: { preset: 'matrix', keepHue: 32, keepWidth: 80, hueShift: 88, bloom: 0.5 } },
    vary: { cams: ['drone', 'rase'], flat: true } },
  sombre: { label: 'Nuit sombre', sw: ['#141820', '#5a6270'], cfg: { biome: 'foret', sky: 'nuit', trees: { types: ['mort', 'sapin'], density: 0.5 }, flowers: OFF,
    props: { chateau: OFF, ruines: { on: true }, statues: { on: true }, chaines: { on: true }, cachot: { on: true }, lanternes: { on: true, density: 0.3 } },
    camera: { style: 'rase' }, grade: { preset: 'cine', saturation: -0.5, contrast: 0.35 } },
    vary: { sky: ['nuit', 'brume', 'orage'], cams: ['rase', 'promenade', 'drone'] } },
};
// un thème + une graine = un monde. Graine 1 : la version de référence ; les autres : des variantes
export function w3dTheme(key, seed = 1) {
  const k = W3D_THEMES[key] ? key : 'montagnes';
  const t = W3D_THEMES[k];
  const cfg = JSON.parse(JSON.stringify(t.cfg));
  seed = (Number(seed) >>> 0) || 1;
  if (seed > 1) {
    const r = w3dRng(seed * 31 + 7), V = t.vary || {};
    const one = (a) => a[Math.floor(r() * a.length) % a.length];
    if (V.sky) cfg.sky = one(V.sky);
    cfg.camera = { ...cfg.camera };
    if (V.cams) cfg.camera.style = one(V.cams);
    cfg.camera.seed = 1 + Math.floor(r() * 99990);
    if (V.trees) cfg.trees = { ...cfg.trees, types: one(V.trees) };
    const B = W3D_BIOMES[cfg.biome] || W3D_BIOMES.collines;
    const T = (cfg.terrain = { ...(cfg.terrain || {}) });
    const amp = V.flat ? 0.3 : 1;  // la ville reste plate
    const j = (q, a) => { T[q] = clamp((T[q] ?? B[q]) + (r() * 2 - 1) * a * amp, 0, 1); };
    j('mountains', 0.2); j('hills', 0.15); j('rough', 0.12);
    T.scale = clamp((T.scale ?? B.scale) * (1 + (r() * 2 - 1) * 0.2 * amp), 0.4, 2.5);
    if (cfg.biome !== 'ciel') T.water = clamp((T.water ?? B.water) + (r() * 2 - 1) * 0.05 * amp, 0, 0.7);
    if (cfg.trees?.density != null) cfg.trees = { ...cfg.trees, density: clamp(cfg.trees.density * (0.8 + r() * 0.4), 0, 1) };
  }
  return w3dClean({ ...cfg, seed, theme: k });
}
// un lieu au hasard (pour « Surprends-moi » et le premier monde)
export function w3dSurprise(rand = Math.random) {
  const keys = Object.keys(W3D_THEMES);
  return w3dTheme(keys[Math.floor(rand() * keys.length) % keys.length], 2 + Math.floor(rand() * 999990));
}
const GRADE_KEYS = { exposure: [-1, 1, 0], contrast: [-1, 1, 0], saturation: [-1, 1, 0], temp: [-1, 1, 0], tint: [-1, 1, 0], blacks: [-1, 1, 0],
  shadows: [0, 1, 0], shadowsHue: [0, 360, 210], highlights: [0, 1, 0], highlightsHue: [0, 360, 40], keepHue: [0, 360, 120], keepWidth: [10, 180, 60],
  hueShift: [-180, 180, 0], vignette: [0, 1, 0.2], grain: [0, 1, 0], blur: [0, 1, 0], sharpen: [0, 1, 0], glitch: [0, 1, 0], bloom: [0, 1, 0.15],
  green: [0, 1, 0], scan: [0, 1, 0] };
// scènes spéciales : de vraies scènes de clip écrites plan par plan (src/core/special3d.js), la caméra déjà en
// mouvement à la seconde 0. sw : couleurs de la carte, grade : étalonnage proposé quand on la choisit.
export const W3D_SPECIALS = {
  chaines: { label: 'L’enchaîné', sw: ['#1b2029', '#d08a3c'], grade: 'cine',
    hint: 'Un homme à genoux retenu par des chaînes. La caméra tourne autour de lui et s’arrête sur chaque chaîne au moment où elle casse ; il se relève, le sol explose et il chute dans le ciel au milieu des oiseaux.' },
  fleurs: { label: 'Explosion de fleurs', sw: ['#f2789a', '#ffd36a'], grade: 'naturel',
    hint: 'Un champ immense au coucher du soleil. La caméra fonce sur les fleurs qui éclatent en pétales, une onde fait exploser tout le champ et des papillons partent dans tous les sens.' },
  prison: { label: 'Prison géante', sw: ['#0d1214', '#47ff8a'], grade: 'greenglitch',
    hint: 'Une prison immense sur des dizaines d’étages : la caméra file entre les barreaux, les grilles, les poutres et les chaînes qui pendent du plafond.' },
  squelette: { label: 'Le squelette', sw: ['#26221f', '#7fd36a'], grade: 'cine',
    hint: 'Un squelette (couleur au choix) marche sur des tas d’os dans une terre morte ; derrière lui l’herbe, les fleurs et les arbres repoussent. Plans de cinéma : travelling, plongée, contre-plongée, il lève la main et la vie jaillit autour de lui.' },
  regard: { label: 'Les yeux', sw: ['#08080b', '#ff2b3c'], grade: 'cine', color: 'Couleur des yeux',
    hint: 'Quelqu’un qu’on ne peut pas reconnaître avance dans le noir malgré les chaînes qui le retiennent. Parfois une chaîne s’illumine de la couleur des yeux et l’arrache en arrière (un bras, une jambe, le cou…) : il la reprend de son côté et repart. Des dizaines d’yeux qui brillent le suivent du regard ; caméra de cinéma (contre-plongées, travellings, gros plans sur les chaînes).' },
  reine: { label: 'La reine', sw: ['#0a0812', '#a35cff'], grade: 'cine', color: 'Couleur de la lumière',
    hint: 'Une reine d’échecs dans le noir. Une main vient la toucher du bout du doigt : au contact, les deux brillent de plus en plus fort (couleur au choix), se fissurent et explosent en supernova. Gros plans, macro sur le doigt, recul sur l’explosion.' },
  naufrage: { label: 'Le naufrage', sw: ['#0b1f2c', '#5fd0e0'], grade: 'cine',
    hint: 'Un voilier sur la mer. Une vague géante arrive, la tempête éclate, un éclair casse le mât ; il s’échoue sur des rochers et se brise. Des queues de sirène sortent de l’eau autour de l’épave, puis la caméra plonge dans un tourbillon où passent des silhouettes de sirènes. Jamais elle ne traverse un objet.' },
};
// couleur au choix des scènes « Les yeux » (les yeux) et « La reine » (la lumière et la supernova)
export const W3D_SP_COLORS = { '#ff2b3c': 'Rouge', '#ff7a1a': 'Orange', '#ffc531': 'Or', '#3dff7e': 'Vert', '#22e0ff': 'Cyan', '#3a6bff': 'Bleu', '#a35cff': 'Violet', '#ff4fd2': 'Rose', '#ffffff': 'Blanc' };
export const W3D_SP_COLOR_DEF = { regard: '#ff2b3c', reine: '#a35cff' };
export function w3dSpColors(k) {
  k = k && typeof k === 'object' ? k : {};
  const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : d);
  return Object.fromEntries(Object.entries(W3D_SP_COLOR_DEF).map(([n, d]) => [n, hex(k[n], d)]));
}
export const W3D_SKEL_COLORS = { '#ece4cf': 'Os', '#1c1c21': 'Noir', '#d8a93b': 'Or', '#3dff7e': 'Vert', '#ff3347': 'Rouge', '#3aa9ff': 'Bleu', '#b06bff': 'Violet', '#ffffff': 'Blanc' };
export function w3dSkel(k) {
  k = k && typeof k === 'object' ? k : {};
  const c = /^#[0-9a-f]{6}$/i.test(String(k.color || '')) ? String(k.color).toLowerCase() : '#ece4cf';
  return { color: c, glow: num(k.glow, 0, 1, 0.35) };
}

const num = (v, a, b, d) => { const x = Number(v); return Number.isFinite(x) ? clamp(x, a, b) : d; };
const pick = (v, opts, d) => (Object.prototype.hasOwnProperty.call(opts, v) ? v : d);
const many = (v, opts, d) => { const out = (Array.isArray(v) ? v : d).filter((x) => Object.prototype.hasOwnProperty.call(opts, x)); return out.length ? [...new Set(out)] : d; };
export function w3dGrade(g, preset) {
  g = g && typeof g === 'object' ? g : {};
  const p = pick(g.preset ?? preset, W3D_GRADES, 'naturel');
  if (p === 'greenglitch' && g.glitchKick == null) g = { ...g, glitchKick: false };  // la DA : un petit glitch tout le temps, plus fort sur les kicks
  const out = { preset: p, keep: Boolean(g.keep ?? W3D_GRADES[p].keep), keepRest: pick(g.keepRest ?? W3D_GRADES[p].keepRest, W3D_KEEP_REST, 'gris'), glitchKick: g.glitchKick !== false };
  for (const [k, [a, b, d]] of Object.entries(GRADE_KEYS)) out[k] = num(g[k] ?? W3D_GRADES[p][k], a, b, d);
  return out;
}
export function w3dGradePreset(p) { return w3dGrade({ preset: p }); }
const groupClean = (g, d) => ({ on: g?.on ?? d.on, density: num(g?.density, 0, 1, d.density), size: num(g?.size, 0.3, 3, d.size), fx: pick(g?.fx, W3D_FX, 'aucun') });
export function w3dClean(c) {
  c = c && typeof c === 'object' ? c : {};
  const biome = pick(c.biome, W3D_BIOMES, 'collines');
  const B = W3D_BIOMES[biome];
  const t = c.terrain || {};
  const props = {};
  for (const k of Object.keys(W3D_PROPS)) {
    const d = { on: k === 'immeubles' ? biome === 'ville' : (k === 'chateau' && biome !== 'ville') || k === 'lanternes', density: k === 'chaines' ? 0.4 : 0.5, size: 1 };
    props[k] = groupClean(c.props?.[k], d);
    props[k].on = Boolean(props[k].on);
  }
  const bare = biome === 'desert' || biome === 'neige' || biome === 'volcan';
  const trees = groupClean(c.trees, { on: true, density: biome === 'desert' || biome === 'volcan' ? 0.15 : biome === 'foret' || biome === 'feerique' ? 0.95 : biome === 'ville' ? 0.35 : 0.5, size: 1 });
  trees.types = many(c.trees?.types, W3D_TREES, { desert: ['cactus', 'palmier'], neige: ['sapin'], montagnes: ['sapin'], ciel: ['sapin'], ile: ['palmier', 'chene'], plage: ['palmier'],
    volcan: ['mort'], feerique: ['feerique', 'sapin'], foret: ['chene', 'sapin', 'bouleau', 'buisson'], ville: ['chene', 'bouleau'] }[biome] || ['chene', 'sapin', 'bouleau']);
  const flowers = groupClean(c.flowers, { on: !bare && biome !== 'ciel', density: 0.45, size: 1 });
  flowers.types = many(c.flowers?.types, W3D_FLOWERS, ['coquelicot', 'marguerite', 'lavande']);
  const cam = c.camera || {};
  return {
    seed: (Number(c.seed) >>> 0) || 1,
    biome,
    terrain: {
      mountains: num(t.mountains, 0, 1, B.mountains), hills: num(t.hills, 0, 1, B.hills), rough: num(t.rough, 0, 1, B.rough),
      scale: num(t.scale, 0.4, 2.5, B.scale), water: num(t.water, 0, 0.7, B.water), river: t.river == null ? B.river : Boolean(t.river),
      riverWidth: num(t.riverWidth, 0.4, 3, 1), size: num(t.size, 0.5, 2, 1),
    },
    trees: { ...trees, on: Boolean(trees.on) },
    flowers: { ...flowers, on: Boolean(flowers.on), field: Boolean(c.flowers?.field) },
    rocks: (() => { const r = groupClean(c.rocks, { on: true, density: 0.35, size: 1 }); r.on = Boolean(r.on); return r; })(),
    grass: { on: c.grass?.on == null ? !bare : Boolean(c.grass.on), density: num(c.grass?.density, 0, 1, 0.5) },
    ambiance: { type: pick(c.ambiance?.type, W3D_AMBIANCE, 'aucune'), density: num(c.ambiance?.density, 0, 1, 0.5) },
    theme: pick(c.theme, W3D_THEMES, ''),
    special: pick(c.special, W3D_SPECIALS, ''),
    skel: w3dSkel(c.skel),
    spc: w3dSpColors(c.spc),
    props,
    sky: pick(c.sky, W3D_SKIES, 'jour'),
    camera: { style: pick(cam.style, W3D_CAMS, 'drone'), height: num(cam.height, 0.3, 3, 1), seed: (Number(cam.seed) >>> 0) || 1, shake: num(cam.shake, 0, 1, 0.35), fov: num(cam.fov, 30, 90, 55) },
    grade: w3dGrade(c.grade),
  };
}

// ---------- le terrain
export const W3D_N = 193;
export function w3dWorld(cfg) {
  cfg = w3dClean(cfg);
  const T = cfg.terrain;
  const N = W3D_N;
  const L = 480 * T.size;
  const cell = L / (N - 1);
  const n1 = w3dPerlin(cfg.seed), n2 = w3dPerlin(cfg.seed + 101), n3 = w3dPerlin(cfg.seed + 202);
  const f = 2.4 / T.scale;
  const H = new Float32Array(N * N);
  const oct = 3 + Math.round(T.rough * 4);
  const gain = 0.35 + T.rough * 0.25;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1) - 0.5, v = j / (N - 1) - 0.5;
      const base = fbm(n1, u * f + 3.1, v * f + 7.7, oct, gain);
      const hills = fbm(n2, u * f * 1.6 + 11.3, v * f * 1.6 - 4.2, oct, gain) * T.hills * 0.22;
      const range = smooth(-0.15, 0.35, fbm(n3, u * f * 0.45 + 2, v * f * 0.45 + 9, 3, 0.5));
      const mount = Math.pow(ridged(n1, u * f * 0.85 + 31, v * f * 0.85 - 17, oct, gain), 1.6) * T.mountains * 0.95 * (0.25 + 0.75 * range);
      let h = base * 0.04 + hills + mount;
      if (cfg.biome === 'ile') { const r = Math.hypot(u, v) * 2; h = h * 0.85 + 0.14 - smooth(0.35, 0.95, r) * 0.42; }
      if (cfg.biome === 'canyon') { const k = 7; const q = h * k; h = (Math.floor(q) + smooth(0.75, 1, q - Math.floor(q))) / k; const c2 = Math.abs(fbm(n2, u * f * 0.7 + 50, v * f * 0.7, 3, 0.5)); h -= smooth(0.12, 0, c2) * 0.22; }
      if (cfg.biome === 'plage') h = h * 0.55 + (u * 0.55 + fbm(n3, v * f * 0.6, 3, 2, 0.5) * 0.12);  // la terre descend vers la mer : une longue côte
      if (cfg.biome === 'volcan') { const r = Math.hypot(u - 0.08, v + 0.05); h += Math.pow(Math.max(0, 1 - r / 0.33), 1.7) * 0.55 * (0.5 + T.mountains) - smooth(0.06, 0.0, r) * 0.2; }
      if (cfg.biome === 'ville') h *= 0.5;
      if (cfg.biome === 'desert') { const w = fbm(n3, u * f + 40, v * f, 3, 0.5); h += Math.abs(Math.sin((u * f * 3.2 + v * f * 1.1 + w * 1.6) * Math.PI)) * 0.05 * (0.4 + T.hills); }
      H[j * N + i] = h * L * 0.28;
    }
  }
  // niveau de l'eau : la part du terrain sous l'eau (0 = pas d'eau)
  const sorted = Float32Array.from(H).sort();
  let water = T.water > 0 ? sorted[Math.floor(clamp(T.water, 0, 0.95) * (sorted.length - 1))] : sorted[0] - 50;
  const world = { cfg, N, L, cell, H, water, river: [], objects: [], pois: [], flat: [] };
  if (T.river) carveRiver(world, w3dRng(cfg.seed + 7));
  placeProps(world, w3dRng(cfg.seed + 13));
  placeNature(world, w3dRng(cfg.seed + 29));
  world.colors = groundColors(world);
  return world;
}
const idx = (w, i, j) => clamp(j, 0, w.N - 1) * w.N + clamp(i, 0, w.N - 1);
const toI = (w, x) => (x / w.L + 0.5) * (w.N - 1);
const toX = (w, i) => (i / (w.N - 1) - 0.5) * w.L;
// hauteur du sol, exactement comme le maillage affiché (deux triangles par case, diagonale (i+1,j)–(i,j+1)) :
// ce qui est posé dessus touche vraiment le sol, ni enfoncé ni en l'air
export function w3dHeight(w, x, z) {
  const fi = clamp(toI(w, x), 0, w.N - 1.001), fj = clamp(toI(w, z), 0, w.N - 1.001);
  const i = Math.floor(fi), j = Math.floor(fj), a = fi - i, b = fj - j;
  const H = w.H, N = w.N;
  const h00 = H[j * N + i], h10 = H[j * N + i + 1], h01 = H[(j + 1) * N + i], h11 = H[(j + 1) * N + i + 1];
  return a + b <= 1 ? h00 + a * (h10 - h00) + b * (h01 - h00) : h11 + (1 - a) * (h01 - h11) + (1 - b) * (h10 - h11);
}
// le point le plus bas sous une emprise de rayon r : la base d'un objet posé là ne flotte nulle part
export function w3dGround(w, x, z, r) {
  let g = w3dHeight(w, x, z);
  if (r > 0) for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; g = Math.min(g, w3dHeight(w, x + Math.cos(a) * r, z + Math.sin(a) * r)); }
  return g;
}
// pente locale (dérivées), pour coucher un rocher ou une fleur sur le terrain
export function w3dGrad(w, x, z) {
  const d = w.cell * 0.75;
  return [(w3dHeight(w, x + d, z) - w3dHeight(w, x - d, z)) / (2 * d), (w3dHeight(w, x, z + d) - w3dHeight(w, x, z - d)) / (2 * d)];
}
// pente (0 = plat, 1 = 45°)
export function w3dSlope(w, x, z) {
  const d = w.cell;
  const gx = (w3dHeight(w, x + d, z) - w3dHeight(w, x - d, z)) / (2 * d);
  const gz = (w3dHeight(w, x, z + d) - w3dHeight(w, x, z - d)) / (2 * d);
  return Math.hypot(gx, gz);
}
export function w3dRiverDist(w, x, z) {
  if (!w.river.length) return Infinity;
  if (!w.rdist) {  // carte des distances à la rivière, calculée une fois
    const N = w.N, D = new Float32Array(N * N).fill(Infinity);
    const r = w.river, step = Math.max(1, Math.floor(r.length / 400));
    const near = Math.max(45, (w.riverWidth || 4) * 8);
    const rc = Math.ceil(near / w.cell);
    for (let k = 0; k < r.length; k += step) {
      const ci = Math.round(toI(w, r[k].x)), cj = Math.round(toI(w, r[k].z));
      for (let dj = -rc; dj <= rc; dj++) for (let di = -rc; di <= rc; di++) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= N || j >= N) continue;
        const d = Math.hypot(toX(w, i) - r[k].x, toX(w, j) - r[k].z);
        if (d < D[j * N + i]) D[j * N + i] = d;
      }
    }
    w.rdist = D;
  }
  const i = clamp(Math.round(toI(w, x)), 0, w.N - 1), j = clamp(Math.round(toI(w, z)), 0, w.N - 1);
  return w.rdist[j * w.N + i];
}

// Rivière : de haut en bas par le chemin le moins coûteux (A* qui suit les vallées), puis creusée
function carveRiver(w, rnd) {
  const { N, H } = w;
  let best = -1, bv = -Infinity;
  for (let t = 0; t < 400; t++) {  // une source haute, pas trop au bord
    const i = Math.floor(N * (0.2 + rnd() * 0.6)), j = Math.floor(N * (0.2 + rnd() * 0.6));
    const v = H[j * N + i] - rnd() * w.L * 0.02;
    if (v > bv) { bv = v; best = j * N + i; }
  }
  // embouchure : le point le plus bas du bord (ou l'eau la plus proche)
  let end = -1, ev = Infinity;
  for (let k = 0; k < N; k++) for (const c of [k, (N - 1) * N + k, k * N, k * N + N - 1]) { const v = H[c] + rnd() * 0.5; if (v < ev) { ev = v; end = c; } }
  const path = astar(N, best, end, (a, b) => {
    const dh = H[b] - H[a];
    return 1 + (dh > 0 ? dh * 6 : -dh * 0.2) + (H[b] - ev) * 0.05;
  });
  if (path.length < 8) return;
  const width = 4.5 * w.cfg.terrain.riverWidth * (w.L / 480);
  const depth = 2.2 * w.cfg.terrain.riverWidth;
  let level = H[path[0]];
  const pts = [];
  for (const c of path) {
    level = Math.min(level, H[c]);
    const i = c % N, j = Math.floor(c / N);
    pts.push({ x: toX(w, i), z: toX(w, j), y: level - depth * 0.55, lv: level });
  }
  // lissage du tracé (méandres doux)
  let p = pts;
  for (let it = 0; it < 3; it++) p = chaikin(p);
  // creuse le lit : profil en U autour de la ligne
  const R = width * 1.8;
  const rc = Math.ceil(R / w.cell) + 1;
  const low = new Float32Array(H.length).fill(Infinity);
  for (const q of p) {
    const ci = Math.round(toI(w, q.x)), cj = Math.round(toI(w, q.z));
    for (let dj = -rc; dj <= rc; dj++) for (let di = -rc; di <= rc; di++) {
      const i = ci + di, j = cj + dj;
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const d = Math.hypot(toX(w, i) - q.x, toX(w, j) - q.z);
      if (d > R) continue;
      const bed = q.lv - depth * (1 - smooth(width * 0.4, width, d)) - 0.3;
      const bank = lerp(bed, H[j * N + i], smooth(width * 0.7, R, d));
      if (bank < low[j * N + i]) low[j * N + i] = bank;
    }
  }
  for (let k = 0; k < H.length; k++) if (low[k] < H[k]) H[k] = low[k];
  w.river = p.map((q) => ({ x: q.x, z: q.z, y: q.lv - depth * 0.45 }));
  w.riverWidth = width;
}
function chaikin(p) {
  const out = [p[0]];
  for (let k = 0; k < p.length - 1; k++) {
    const a = p[k], b = p[k + 1];
    const m = (t) => { const o = {}; for (const key of Object.keys(a)) o[key] = typeof a[key] === 'number' ? lerp(a[key], b[key], t) : a[key]; return o; };
    out.push(m(0.25), m(0.75));
  }
  out.push(p[p.length - 1]);
  return out;
}
// A* sur une grille N×N (8 voisins) ; cost(a, b) ≥ 1 par pas
function astar(N, start, goal, cost) {
  const g = new Float64Array(N * N).fill(Infinity);
  const from = new Int32Array(N * N).fill(-1);
  const closed = new Uint8Array(N * N);
  const gi = goal % N, gj = Math.floor(goal / N);
  const hfn = (c) => Math.hypot((c % N) - gi, Math.floor(c / N) - gj);
  const heap = [];
  const push = (c, f) => { heap.push([f, c]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top[1]; };
  g[start] = 0;
  push(start, hfn(start));
  while (heap.length) {
    const c = pop();
    if (c === goal) break;
    if (closed[c]) continue;
    closed[c] = 1;
    const ci = c % N, cj = Math.floor(c / N);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const i = ci + di, j = cj + dj;
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const n = j * N + i;
      if (closed[n]) continue;
      const step = (di && dj ? Math.SQRT2 : 1) * cost(c, n);
      if (!Number.isFinite(step)) continue;
      const ng = g[c] + step;
      if (ng < g[n]) { g[n] = ng; from[n] = c; push(n, ng + hfn(n)); }
    }
  }
  if (from[goal] < 0 && goal !== start) return [];
  const out = [goal];
  while (out[out.length - 1] !== start) out.push(from[out[out.length - 1]]);
  return out.reverse();
}

// ---------- le décor : chaque objet à un endroit qui lui va
function dry(w, x, z, margin = 1) { return w3dHeight(w, x, z) > w.water + margin && (!w.river.length || w3dRiverDist(w, x, z) > (w.riverWidth || 4) * 1.3); }
function inside(w, x, z, m = 0.06) { const e = w.L * (0.5 - m); return Math.abs(x) < e && Math.abs(z) < e; }
function clearOfRiver(w, x, z, r) { return !w.river.length || w3dRiverDist(w, x, z) > r + (w.riverWidth || 4) * 1.5; }
// ro : rayon extérieur d'un terrassement (fondu compris) ; deux terrassements ne se recouvrent jamais
function freeFrom(w, x, z, r, ro = 0, park = false) {
  for (const f of w.flat) {
    if (f.city && park) { if (w3dInCity(w, x, z, r) && !(inPark(w, x, z) && !w3dOnRoad(w, x, z, r))) return false; continue; }
    if (Math.hypot(f.x - x, f.z - z) < (ro ? (f.ro || f.r) + ro : f.r + r)) return false;
  }
  return true;
}
const outer = (w, r) => r * 1.6 + w.cell * 1.5;
// aplanit le sol sous un bâtiment (fondu sur les bords)
function flatten(w, x, z, r, ymin = -Infinity) {
  const ci = Math.round(toI(w, x)), cj = Math.round(toI(w, z));
  const r0 = r + w.cell * 1.5;  // tout à fait plat jusqu'au bord de l'emprise, même entre deux sommets du maillage
  const rc = Math.ceil((r0 + r * 0.6) / w.cell);
  let s = 0, n = 0;
  for (let dj = -rc; dj <= rc; dj++) for (let di = -rc; di <= rc; di++) { const d = Math.hypot(di, dj) * w.cell; if (d <= r) { s += w.H[idx(w, ci + di, cj + dj)]; n++; } }
  const y = Math.max(ymin, n ? s / n : w3dHeight(w, x, z));
  for (let dj = -rc; dj <= rc; dj++) for (let di = -rc; di <= rc; di++) {
    const i = ci + di, j = cj + dj;
    if (i < 0 || j < 0 || i >= w.N || j >= w.N) continue;
    const d = Math.hypot(di, dj) * w.cell;
    const k = 1 - smooth(r0, r0 + r * 0.6, d);
    w.H[j * w.N + i] = lerp(w.H[j * w.N + i], y, k);
  }
  return y;
}
function bestSite(w, rnd, tries, score) {
  let best = null, bs = -Infinity;
  for (let t = 0; t < tries; t++) {
    const x = (rnd() - 0.5) * w.L * 0.8, z = (rnd() - 0.5) * w.L * 0.8;
    const s = score(x, z);
    if (s > bs) { bs = s; best = { x, z }; }
  }
  return bs > -Infinity ? best : null;
}
// ---------- la ville : un quadrillage de rues (avec trottoirs), des immeubles plus hauts au centre, des parcs,
// des arbres d'alignement et des lampadaires. Le sol de la ville est aplani d'un bloc.
export function w3dInCity(w, x, z, m = 0) { const C = w.city; return Boolean(C) && x > C.x0 - m && x < C.x0 + C.n * C.B + m && z > C.z0 - m && z < C.z0 + C.n * C.B + m; }
// sur la chaussée ou le trottoir (m : marge en plus)
export function w3dOnRoad(w, x, z, m = 0) {
  const C = w.city;
  if (!C || !w3dInCity(w, x, z, C.road / 2 + C.walk + m)) return false;
  const e = C.road / 2 + C.walk + m;
  const du = (((x - C.x0) % C.B) + C.B) % C.B, dv = (((z - C.z0) % C.B) + C.B) % C.B;
  return Math.min(du, C.B - du) < e || Math.min(dv, C.B - dv) < e;
}
function inPark(w, x, z) { const C = w.city; return C.parks.has(`${Math.floor((x - C.x0) / C.B)},${Math.floor((z - C.z0) / C.B)}`); }
// ramène un point sur la rue la plus proche (pour marcher dans la ville)
function snapRoad(w, p) {
  const C = w.city;
  if (!C || !w3dInCity(w, p.x, p.z, 0) || w3dOnRoad(w, p.x, p.z, -C.walk)) return p;  // déjà sur la chaussée
  const gx = C.x0 + Math.round((p.x - C.x0) / C.B) * C.B, gz = C.z0 + Math.round((p.z - C.z0) / C.B) * C.B;
  return Math.abs(gx - p.x) < Math.abs(gz - p.z) ? { x: gx, z: p.z } : { x: p.x, z: gz };
}
function placeCity(w, rnd) {
  const c = w.cfg, P = c.props.immeubles, sc = w.L / 480;
  const B = 36 * sc;
  let n = 3 + Math.round(P.density * 4);
  while (n > 3 && (n * B) / 2 > w.L * 0.34) n--;
  const half = (n * B) / 2;
  const lim = w.L * 0.46 - half;
  if (lim <= 0) return;
  const site = bestSite(w, rnd, 300, (x, z) => {
    if (Math.abs(x) > lim || Math.abs(z) > lim || !clearOfRiver(w, x, z, half * 1.2)) return -Infinity;
    let wet = 0, sl = 0;
    for (let k = 0; k < 9; k++) { const px = x + ((k % 3) - 1) * half, pz = z + (Math.floor(k / 3) - 1) * half; if (w3dHeight(w, px, pz) < w.water + 1) wet++; sl += w3dSlope(w, px, pz); }
    return -wet * 2 - sl - (Math.hypot(x, z) / w.L) * 2;
  });
  if (!site) return;
  const y = flatten(w, site.x, site.z, half * 1.42, w.water + 1.5);
  const C = { x0: site.x - half, z0: site.z - half, n, B, road: 9 * sc, walk: 2.6 * sc, y, parks: new Set() };
  w.city = C;
  w.flat.push({ x: site.x, z: site.z, r: half * 1.42, ro: half * 1.42 + 20 * sc, city: true });
  const inner = B - C.road - 2 * C.walk;
  let top = null;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const bx = C.x0 + (i + 0.5) * B, bz = C.z0 + (j + 0.5) * B;
    const dist = Math.hypot(bx - site.x, bz - site.z) / half;
    if (dist > 0.45 && rnd() < 0.16) { C.parks.add(`${i},${j}`); if (C.parks.size === 1) w.pois.push({ x: bx, y: y + 2, z: bz, w: 0.8, name: 'parc' }); continue; }
    const split = rnd() < 0.3 ? 1 : rnd() < 0.5 ? 2 : 4;
    const lots = split === 1 ? [[0, 0, 1, 1]] : split === 2 ? (rnd() < 0.5 ? [[-0.25, 0, 0.5, 1], [0.25, 0, 0.5, 1]] : [[0, -0.25, 1, 0.5], [0, 0.25, 1, 0.5]])
      : [[-0.25, -0.25, 0.5, 0.5], [0.25, -0.25, 0.5, 0.5], [-0.25, 0.25, 0.5, 0.5], [0.25, 0.25, 0.5, 0.5]];
    for (const [ox, oz, fw, fd] of lots) {
      const bw = inner * fw - 1.6 * sc, bd = inner * fd - 1.6 * sc;
      const tall = lerp(72, 12, clamp(dist, 0, 1)) * sc * P.size;
      const h = Math.max(7 * sc, tall * (0.45 + 0.9 * rnd()));
      const t = h > 40 * sc ? 'tour' : h > 15 * sc ? 'immeuble' : 'maison';
      const o = { k: 'immeuble', t, x: bx + ox * inner, y, z: bz + oz * inner, w: bw, d: bd, h, v: rnd(), s: sc, r: 0, fx: P.fx };
      w.objects.push(o);
      if (!top || o.h > top.h) top = o;
    }
  }
  if (top) w.pois.push({ x: top.x, y: y + top.h * 0.85, z: top.z, w: 2.5, name: 'ville' });
  // arbres d'alignement et lampadaires, le long des trottoirs, pas aux carrefours
  const types = c.trees.types.filter((t) => t !== 'cactus' && t !== 'palmier');
  const off = C.road / 2 + C.walk * 0.55;
  for (let k = 0; k <= n; k++) for (const axis of [0, 1]) for (const side of [-1, 1]) {
    const line = (axis ? C.z0 : C.x0) + k * B;
    for (let q = 0; q < n * B; q += 9 * sc) {
      const along = (axis ? C.x0 : C.z0) + q;
      const m = (((along - (axis ? C.x0 : C.z0)) % B) + B) % B;
      if (Math.min(m, B - m) < C.road / 2 + C.walk + 2 * sc) continue;
      const x = axis ? along : line + side * off, z = axis ? line + side * off : along;
      if (!w3dInCity(w, x, z, -0.5)) continue;
      const slot = Math.round(q / (9 * sc)) % 4;
      if (slot === 1 && c.trees.on && types.length) w.objects.push({ k: 'arbre', t: types[Math.floor(rnd() * types.length)], x, y: y - 0.1, z, s: c.trees.size * sc * (0.6 + rnd() * 0.2), r: rnd() * Math.PI * 2, v: rnd(), fx: c.trees.fx });
      if (slot === 3 && c.props.lanternes.on) w.objects.push({ k: 'lanterne', x, y: y + 0.1, z, s: 1.7 * sc * c.props.lanternes.size, r: axis ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : (side > 0 ? Math.PI : 0), fx: c.props.lanternes.fx });
    }
  }
}
const beachOf = (w, hmax) => (w.cfg.biome === 'plage' ? clamp((hmax - w.water) * 0.08, 2.5, 7) : clamp((hmax - w.water) * 0.025, 0.6, 2.2));
function placeProps(w, rnd) {
  const P = w.cfg.props;
  const sc = w.L / 480;
  let hmax = Math.max(...w.H);
  const hmin = w.water;
  const hn = (x, z) => (w3dHeight(w, x, z) - hmin) / Math.max(1, hmax - hmin);
  if (P.immeubles.on) { placeCity(w, rnd); hmax = Math.max(...w.H); }
  if (P.chateau.on) {  // sur une hauteur assez plate, loin du bord, au sec
    const r = 30 * P.chateau.size * sc;  // tours d'angle comprises (17·√2 + 4)
    const site = bestSite(w, rnd, 500, (x, z) => (inside(w, x, z, 0.12) && dry(w, x, z, 3) && clearOfRiver(w, x, z, r) && freeFrom(w, x, z, r, outer(w, r)) ? hn(x, z) * 2 - w3dSlope(w, x, z) * 3 - (Math.hypot(x, z) / w.L) * 0.6 : -Infinity));
    if (site) {
      const y = flatten(w, site.x, site.z, r);
      w.objects.push({ k: 'chateau', x: site.x, y, z: site.z, s: P.chateau.size * sc, r: rnd() * Math.PI * 2, fx: P.chateau.fx });
      w.flat.push({ x: site.x, z: site.z, r: r * 1.05, ro: outer(w, r) });
      w.pois.push({ x: site.x, y: y + 18 * P.chateau.size * sc, z: site.z, w: 3, name: 'chateau' });
    }
  }
  if (P.cachot.on) {  // creusé dans un flanc de colline, l'entrée vers la pente
    const r = 11 * P.cachot.size * sc;
    const site = bestSite(w, rnd, 500, (x, z) => {
      if (!inside(w, x, z, 0.1) || !dry(w, x, z, 2) || !freeFrom(w, x, z, r, outer(w, r)) || !clearOfRiver(w, x, z, r)) return -Infinity;
      const s = w3dSlope(w, x, z);
      return -Math.abs(s - 0.45) * 3 + hn(x, z) * 0.5 + (w.objects[0] ? -Math.abs(Math.hypot(x - w.objects[0].x, z - w.objects[0].z) - w.L * 0.18) / w.L : 0);
    });
    if (site) {
      const d = w.cell;
      const gx = w3dHeight(w, site.x + d, site.z) - w3dHeight(w, site.x - d, site.z);
      const gz = w3dHeight(w, site.x, site.z + d) - w3dHeight(w, site.x, site.z - d);
      const y = flatten(w, site.x, site.z, r);
      w.objects.push({ k: 'cachot', x: site.x, y, z: site.z, s: P.cachot.size * sc, r: Math.atan2(-gx, -gz), fx: P.cachot.fx });
      w.flat.push({ x: site.x, z: site.z, r, ro: outer(w, r) });
      w.pois.push({ x: site.x, y: y + 4 * sc, z: site.z, w: 2, name: 'cachot' });
    }
  }
  if (P.ruines.on) {
    const n = 1 + Math.round(P.ruines.density * 6);
    for (let k = 0; k < n; k++) {
      const r = 11 * P.ruines.size * sc;
      const site = bestSite(w, rnd, 120, (x, z) => (inside(w, x, z) && dry(w, x, z, 1.5) && freeFrom(w, x, z, r, outer(w, r)) && clearOfRiver(w, x, z, r) ? -w3dSlope(w, x, z) * 4 + rnd() : -Infinity));
      if (!site) continue;
      const y = flatten(w, site.x, site.z, r);
      w.objects.push({ k: 'ruines', x: site.x, y, z: site.z, s: P.ruines.size * sc, r: rnd() * Math.PI * 2, v: rnd(), fx: P.ruines.fx });
      w.flat.push({ x: site.x, z: site.z, r, ro: outer(w, r) });
      if (k < 2) w.pois.push({ x: site.x, y: y + 4 * sc, z: site.z, w: 1, name: 'ruines' });
    }
  }
  if (P.statues.on) {
    const n = 1 + Math.round(P.statues.density * 5);
    for (let k = 0; k < n; k++) {
      const site = bestSite(w, rnd, 80, (x, z) => (inside(w, x, z) && dry(w, x, z, 1.5) && freeFrom(w, x, z, 4.5 * P.statues.size * sc, outer(w, 4.5 * P.statues.size * sc)) && clearOfRiver(w, x, z, 5 * sc) ? -w3dSlope(w, x, z) * 3 + hn(x, z) + rnd() : -Infinity));
      if (!site) continue;
      const y = flatten(w, site.x, site.z, 4.5 * P.statues.size * sc);
      w.objects.push({ k: 'statue', x: site.x, y, z: site.z, s: P.statues.size * sc, r: rnd() * Math.PI * 2, v: rnd(), fx: P.statues.fx });
      w.flat.push({ x: site.x, z: site.z, r: 4.5 * P.statues.size * sc, ro: outer(w, 4.5 * P.statues.size * sc) });
      if (k === 0) w.pois.push({ x: site.x, y: y + 6 * sc, z: site.z, w: 1, name: 'statue' });
    }
  }
  if (P.cristaux.on) {  // en grappes, plutôt sur la roche et en hauteur
    const n = 2 + Math.round(P.cristaux.density * 14);
    for (let k = 0; k < n; k++) {
      const site = bestSite(w, rnd, 60, (x, z) => (inside(w, x, z) && dry(w, x, z, 1) && freeFrom(w, x, z, 3) ? w3dSlope(w, x, z) + hn(x, z) + rnd() * 0.5 : -Infinity));
      if (!site) continue;
      const m = 3 + Math.floor(rnd() * 5);
      for (let q = 0; q < m; q++) {
        const a = rnd() * Math.PI * 2, d = rnd() * 3 * sc * P.cristaux.size;
        const x = site.x + Math.cos(a) * d, z = site.z + Math.sin(a) * d;
        const cs = P.cristaux.size * sc * (0.5 + rnd());
        w.objects.push({ k: 'cristal', x, y: w3dGround(w, x, z, 0.8 * cs) - 0.5 * cs, z, s: cs, r: rnd() * Math.PI * 2, t: (rnd() - 0.5) * 0.7, v: rnd(), fx: P.cristaux.fx });
      }
      if (k < 2) w.pois.push({ x: site.x, y: w3dHeight(w, site.x, site.z) + 3, z: site.z, w: 0.8, name: 'cristaux' });
    }
  }
  if (P.coeurs.on) {  // arches en cœur couvertes de roses, posées sur un sol aplani
    const n = 1 + Math.round(P.coeurs.density * 5);
    for (let k = 0; k < n; k++) {
      const r = 3.5 * P.coeurs.size * sc;
      const site = bestSite(w, rnd, 80, (x, z) => (inside(w, x, z, 0.1) && dry(w, x, z, 1.5) && freeFrom(w, x, z, r, outer(w, r)) && clearOfRiver(w, x, z, r) ? -w3dSlope(w, x, z) * 3 + rnd() : -Infinity));
      if (!site) continue;
      const y = flatten(w, site.x, site.z, r);
      w.objects.push({ k: 'coeur', x: site.x, y, z: site.z, s: P.coeurs.size * sc, r: rnd() * Math.PI * 2, v: rnd(), fx: P.coeurs.fx });
      w.flat.push({ x: site.x, z: site.z, r, ro: outer(w, r) });
      if (k < 2) w.pois.push({ x: site.x, y: y + 4 * sc, z: site.z, w: 1.4, name: 'coeur' });
    }
  }
  if (P.parasols.on && w.water > Math.min(...w.H)) {  // sur le sable, entre l'eau et l'herbe
    const beach = beachOf(w, hmax);
    const n = 3 + Math.round(P.parasols.density * 25);
    for (let k = 0; k < n; k++) {
      const site = bestSite(w, rnd, 70, (x, z) => {
        const y = w3dHeight(w, x, z);
        return inside(w, x, z) && y > w.water + 0.35 && y < w.water + beach && w3dSlope(w, x, z) < 0.25 && freeFrom(w, x, z, 3 * sc) ? rnd() : -Infinity;
      });
      if (!site) continue;
      w.objects.push({ k: 'parasol', x: site.x, y: w3dGround(w, site.x, site.z, 1.3 * sc) - 0.05, z: site.z, s: P.parasols.size * sc, r: rnd() * Math.PI * 2, v: rnd(), fx: P.parasols.fx });
      w.flat.push({ x: site.x, z: site.z, r: 2.4 * sc });
      if (k === 0) w.pois.push({ x: site.x, y: w3dHeight(w, site.x, site.z) + 2, z: site.z, w: 1.2, name: 'plage' });
    }
  }
  if (P.champignons.on) {  // en ronds, sur le sol plat des sous-bois
    const n = 4 + Math.round(P.champignons.density * 30);
    for (let k = 0; k < n; k++) {
      const site = bestSite(w, rnd, 40, (x, z) => (inside(w, x, z) && dry(w, x, z, 1) && w3dSlope(w, x, z) < 0.45 && freeFrom(w, x, z, 2, 0, true) ? rnd() : -Infinity));
      if (!site) continue;
      const m = 3 + Math.floor(rnd() * 6);
      for (let q = 0; q < m; q++) {
        const a = rnd() * Math.PI * 2, d = (0.5 + rnd() * 2.5) * sc;
        const x = site.x + Math.cos(a) * d, z = site.z + Math.sin(a) * d;
        const ms = P.champignons.size * sc * (0.45 + rnd() * 0.9);
        w.objects.push({ k: 'champignon', x, y: w3dGround(w, x, z, 0.3 * ms) - 0.05, z, s: ms, r: rnd() * Math.PI * 2, v: rnd(), t: (rnd() - 0.5) * 0.3, fx: P.champignons.fx });
      }
      if (k === 0) w.pois.push({ x: site.x, y: w3dHeight(w, site.x, site.z) + 1, z: site.z, w: 0.7, name: 'champignons' });
    }
  }
  if (P.chaines.on) {  // des chaînes de partout : entre des poteaux, et qui tombent du ciel
    const n = 2 + Math.round(P.chaines.density * 18);
    for (let k = 0; k < n; k++) {
      const site = bestSite(w, rnd, 40, (x, z) => (inside(w, x, z) && dry(w, x, z, 0.5) && freeFrom(w, x, z, 2) ? -w3dSlope(w, x, z) + rnd() : -Infinity));
      if (!site) continue;
      const a = rnd() * Math.PI, len = (12 + rnd() * 18) * P.chaines.size * sc;
      const x2 = site.x + Math.cos(a) * len, z2 = site.z + Math.sin(a) * len;
      if (!dry(w, x2, z2, 0.5) || !inside(w, x2, z2)) continue;
      const hp = (7 + rnd() * 5) * P.chaines.size * sc;
      w.objects.push({ k: 'chaine', x: site.x, y: w3dGround(w, site.x, site.z, 0.5 * sc), z: site.z, x2, y2: w3dGround(w, x2, z2, 0.5 * sc), z2, h: hp, sag: 0.25 + rnd() * 0.3, s: P.chaines.size * sc, fx: P.chaines.fx });
    }
    const sky = Math.round(P.chaines.density * 14);
    for (let k = 0; k < sky; k++) {  // elles descendent jusqu'au sol, scellées dans un bloc de pierre (rien ne pend dans le vide)
      const x = (rnd() - 0.5) * w.L * 0.85, z = (rnd() - 0.5) * w.L * 0.85;
      if (!dry(w, x, z, 0.5) || !freeFrom(w, x, z, 3 * sc)) continue;
      const g = w3dGround(w, x, z, 1.2 * sc);
      w.flat.push({ x, z, r: 2 * sc });
      w.objects.push({ k: 'chaineciel', x, z, y: g, top: g + (90 + rnd() * 60) * sc, s: P.chaines.size * sc * (0.8 + rnd() * 0.8), r: rnd() * Math.PI, fx: P.chaines.fx });
    }
  }
}
// arbres, fleurs, herbe, rochers : échantillonnage en grille jittérée + règles (pente, eau, rivière, forêts en taches)
const TREE_LIKES = {
  sapin: (h, s, wd) => 0.4 + h * 1.2 - wd * 0.2, chene: (h, s) => 1 - Math.abs(h - 0.3) * 1.5 - s, bouleau: (h, s) => 0.9 - Math.abs(h - 0.25) - s,
  palmier: (h, s, wd) => 1.2 - h * 2 + wd * 0.6, cerisier: (h, s) => 0.9 - Math.abs(h - 0.2) * 2 - s, mort: () => 0.5, cactus: (h, s) => 0.8 - s,
  feerique: (h, s) => 0.9 - s * 0.5, coeur: (h, s) => 0.7 - s, buisson: (h, s) => 0.75 - Math.abs(h - 0.3) - s * 0.3, erable: (h, s) => 1 - Math.abs(h - 0.3) * 1.4 - s,
};
const FLOWER_COLORS = {
  coquelicot: [[0.86, 0.12, 0.1]], tulipe: [[0.95, 0.3, 0.45], [0.98, 0.8, 0.2], [0.9, 0.2, 0.25]], marguerite: [[0.97, 0.97, 0.95]],
  lavande: [[0.6, 0.45, 0.85]], tournesol: [[0.98, 0.78, 0.12]], rose: [[0.85, 0.1, 0.3], [0.98, 0.6, 0.7]],
};
// champs (lavande, tulipes) : des parcelles rectangulaires, toutes dans le même sens, séparées par des
// chemins, sur le plat et au sec. Chaque parcelle a sa fleur et sa couleur ; les fleurs y sont plantées en rangs.
const ihash = (a, b, c) => { let h = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c | 0, 83492791)) >>> 0; h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
function fieldMap(w) {
  const c = w.cfg, sc = w.L / 480;
  if (!c.flowers.on || !c.flowers.field) return null;
  const a = ((c.seed * 37) % 180) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  const FW = 40 * sc, FD = 26 * sc, gap = 2.4 * sc, row = 3 * sc;
  const hmax = Math.max(...w.H);
  const types = c.flowers.types;
  const at = (x, z) => {
    const u = x * ca + z * sa, v = -x * sa + z * ca;
    const iu = Math.floor(u / FW), iv = Math.floor(v / FD);
    const du = u - iu * FW, dv = v - iv * FD;
    if (du < gap || du > FW - gap || dv < gap || dv > FD - gap) return null;
    const hs = ihash(iu, iv, c.seed);
    if (hs > 0.7) return null;  // quelques parcelles en herbe entre les champs
    const y = w3dHeight(w, x, z);
    if (y < w.water + 1.2 || w3dSlope(w, x, z) > 0.4 || (y - w.water) / Math.max(1, hmax - w.water) > 0.6) return null;
    if (w.river.length && w3dRiverDist(w, x, z) < (w.riverWidth || 4) * 2) return null;
    if (w.city && w3dInCity(w, x, z, 4)) return null;
    const t = types[Math.floor((hs / 0.7) * types.length) % types.length];
    const cols = FLOWER_COLORS[t];
    return { t, col: cols[Math.floor(ihash(iv, iu, 7) * cols.length) % cols.length], u, v, ca, sa, row };
  };
  return at;
}
function placeNature(w, rnd) {
  const c = w.cfg;
  const sc = w.L / 480;
  const nf = w3dPerlin(c.seed + 55), nm = w3dPerlin(c.seed + 66);
  const hmax = Math.max(...w.H);
  const hn = (y) => clamp((y - w.water) / Math.max(1, hmax - w.water), 0, 1);
  const wd = (x, z) => (w.water > -1e9 ? clamp(1 - (w3dHeight(w, x, z) - w.water) / 12, 0, 1) : 0);
  const scatter = (spacing, max, test) => {
    const out = [];
    const n = Math.floor(w.L / spacing);
    // cases visitées dans le désordre : si le plafond est atteint, ce qui manque est réparti partout (pas un bord vide)
    const order = Uint32Array.from({ length: n * n }, (_, k) => k);
    for (let k = order.length - 1; k > 0; k--) { const r = Math.floor(rnd() * (k + 1)); const t = order[k]; order[k] = order[r]; order[r] = t; }
    for (let q = 0; q < order.length && out.length < max; q++) {
      const i = order[q] % n, j = Math.floor(order[q] / n);
      const x = (i + rnd()) * spacing - w.L / 2, z = (j + rnd()) * spacing - w.L / 2;
      if (!inside(w, x, z, 0.01)) continue;
      if (w.city && w3dInCity(w, x, z, 1) && (!inPark(w, x, z) || w3dOnRoad(w, x, z, 1))) continue;  // en ville : seulement dans les parcs
      const o = test(x, z);
      if (o) out.push(o);
    }
    return out;
  };
  if (c.trees.on && c.trees.density > 0) {
    const sp = lerp(26, 7, c.trees.density) * sc;
    const types = c.trees.types;
    w.objects.push(...scatter(sp, 1800, (x, z) => {
      const y = w3dHeight(w, x, z);
      const s = w3dSlope(w, x, z);
      if (!dry(w, x, z, 1.2) || s > 0.75 || !freeFrom(w, x, z, 2, 0, true)) return null;
      const forest = fbm(nf, x / (90 * sc), z / (90 * sc), 3, 0.5);
      if (forest < 0.05 - c.trees.density * 0.35) return null;
      let best = types[0], bv = -Infinity;
      for (const t of types) { const v = TREE_LIKES[t](hn(y), s, wd(x, z)) + rnd() * 0.6; if (v > bv) { bv = v; best = t; } }
      if (c.biome === 'neige' && best !== 'sapin' && best !== 'mort' && rnd() < 0.6) return null;
      const ts = c.trees.size * sc * (0.7 + rnd() * 0.6);
      return { k: 'arbre', t: best, x, y: w3dGround(w, x, z, 0.7 * ts) - 0.15 * ts, z, s: ts, r: rnd() * Math.PI * 2, v: rnd(), fx: c.trees.fx };
    }));
  }
  const field = fieldMap(w);
  if (field && c.flowers.density > 0) {  // champs : en rangs, dans les parcelles
    w.objects.push(...scatter(lerp(3, 1.3, c.flowers.density) * sc, 16000, (x, z) => {
      const f = field(x, z);
      if (!f || !freeFrom(w, x, z, 0.5, 0, true)) return null;
      const v = Math.round(f.v / f.row) * f.row + (rnd() - 0.5) * 0.35 * sc;  // sur le rang
      const px = f.u * f.ca - v * f.sa, pz = f.u * f.sa + v * f.ca;
      if (!field(px, pz)) return null;
      return { k: 'fleur', t: f.t, x: px, y: w3dGround(w, px, pz, 0.15 * sc) - 0.05, z: pz, s: c.flowers.size * sc * (1.3 + rnd() * 0.4), r: rnd() * Math.PI * 2, c: f.col, fx: c.flowers.fx };
    }));
  } else if (c.flowers.on && c.flowers.density > 0) {
    const sp = lerp(9, 2.2, c.flowers.density) * sc;
    const types = c.flowers.types;
    w.objects.push(...scatter(sp, 7000, (x, z) => {
      if (!dry(w, x, z, 0.8) || w3dSlope(w, x, z) > 0.55 || !freeFrom(w, x, z, 0.5, 0, true)) return null;
      const meadow = fbm(nm, x / (60 * sc), z / (60 * sc), 3, 0.5);
      if (meadow < 0.08 - c.flowers.density * 0.3) return null;
      const t = types[((Math.floor((meadow * 7 + rnd() * 0.8) * types.length) % types.length) + types.length) % types.length];  // par massifs
      const cols = FLOWER_COLORS[t];
      return { k: 'fleur', t, x, y: w3dGround(w, x, z, 0.15 * sc) - 0.05, z, s: c.flowers.size * sc * (0.75 + rnd() * 0.5), r: rnd() * Math.PI * 2, c: cols[Math.floor(rnd() * cols.length)], fx: c.flowers.fx };
    }));
  }
  if (c.grass.on && c.grass.density > 0) {
    const sp = lerp(7, 2.2, c.grass.density) * sc;
    w.objects.push(...scatter(sp, 9000, (x, z) => {
      if (!dry(w, x, z, 0.6) || w3dSlope(w, x, z) > 0.7 || hn(w3dHeight(w, x, z)) > 0.8) return null;
      const [gx, gz] = w3dGrad(w, x, z);
      return { k: 'herbe', x, y: w3dGround(w, x, z, 0.35 * sc) - 0.08, z, s: sc * (0.6 + rnd() * 0.8), r: rnd() * Math.PI * 2, v: rnd(), gx, gz };
    }));
  }
  if (c.rocks.on && c.rocks.density > 0) {
    const sp = lerp(40, 10, c.rocks.density) * sc;
    w.objects.push(...scatter(sp, 900, (x, z) => {
      const s = w3dSlope(w, x, z);
      if (w3dHeight(w, x, z) < w.water - 1 || !freeFrom(w, x, z, 1, 0, true)) return null;
      if (rnd() > 0.25 + s + (w.river.length && w3dRiverDist(w, x, z) < 14 ? 0.5 : 0)) return null;
      const rs = c.rocks.size * sc * (0.5 + rnd() * 1.4);
      const [gx, gz] = w3dGrad(w, x, z);  // couché sur la pente, un tiers dans le sol
      return { k: 'rocher', x, y: w3dHeight(w, x, z) - 0.35 * rs, z, s: rs, r: rnd() * Math.PI * 2, v: rnd(), gx, gz, fx: c.rocks.fx };
    }));
  }
  // lieux à regarder : le plus haut sommet, la rivière, un champ de fleurs
  let top = 0;
  for (let k = 1; k < w.H.length; k++) if (w.H[k] > w.H[top]) top = k;
  w.pois.push({ x: toX(w, top % w.N), y: w.H[top], z: toX(w, Math.floor(top / w.N)), w: 0.8, name: 'sommet' });
  if (w.river.length) { const m = w.river[Math.floor(w.river.length / 2)]; w.pois.push({ x: m.x, y: m.y, z: m.z, w: 1.2, name: 'riviere' }); }
  const fl = w.objects.filter((o) => o.k === 'fleur');
  if (fl.length > 30) { const f = fl[Math.floor(fl.length / 2)]; w.pois.push({ x: f.x, y: f.y, z: f.z, w: 0.7, name: 'fleurs' }); }
}
function groundColors(w) {
  const { N, H } = w;
  const P = GROUND[w.cfg.biome];
  w.palette = P;
  const col = new Float32Array(N * N * 3);
  // ce que le maillage garde pour le rendu : les zones (berges, ville, champs) ; le sol lui-même (herbe, sable,
  // roche, neige) est calculé au pixel par le rendu, avec des bords nets
  const ov = new Float32Array(N * N * 4), ovk = new Float32Array(N * N);
  const hmax = Math.max(...H);
  const nz = w3dPerlin(w.cfg.seed + 77);
  const beach = beachOf(w, hmax);  // la plage suit le relief : pas un désert de sable en plaine (sauf sur le thème Plage)
  const field = fieldMap(w);
  w.beach = beach;
  // neige (ou cendre, ou roche claire selon le lieu) : seulement sur de vrais sommets, jamais sur une plaine ou une ville
  const peaks = ['montagnes', 'neige', 'ciel', 'feerique', 'foret', 'volcan', 'canyon'].includes(w.cfg.biome) && hmax - w.water > 40 * (w.L / 480);
  w.snowY = peaks ? w.water + 0.78 * (hmax - w.water) : 1e6;
  if (field) { const a = ((w.cfg.seed * 37) % 180) * Math.PI / 180, sc = w.L / 480; w.fieldInfo = { ca: Math.cos(a), sa: Math.sin(a), row: 3 * sc, fw: 40 * sc, fd: 26 * sc, gap: 2.4 * sc }; }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = toX(w, i), z = toX(w, j), y = H[j * N + i];
    const s = w3dSlope(w, x, z);
    const hn = clamp((y - w.water) / Math.max(1, hmax - w.water), 0, 1);
    const n = nz(x / 40, z / 40) * 0.5 + 0.5;
    let c = P[0].map((v, k) => lerp(v, P[1][k], n));
    if (y < w.water + beach) c = P[2];
    else if (y > w.snowY) c = c.map((v, k) => lerp(v, P[4][k], smooth(0.78, 0.86, hn)));
    if (s > 0.55) c = c.map((v, k) => lerp(v, P[3][k], smooth(0.55, 0.95, s)));
    const o4 = (j * N + i) * 4;
    if (w.river.length) {
      const rd = w3dRiverDist(w, x, z), rw = w.riverWidth || 4;
      if (rd < rw * 2.2) { c = c.map((v, k) => lerp(v, P[5][k], 0.6)); ov.set([...P[5], 1 - smooth(rw * 1.15, rw * 2.1, rd)], o4); }
    }
    if (w.city && w3dInCity(w, x, z, w.cell) && !(inPark(w, x, z) && !w3dOnRoad(w, x, z))) { c = [0.44, 0.43, 0.42]; ov.set([0.44, 0.43, 0.42, 1], o4); ovk[j * N + i] = 2; }  // dalles de la ville
    const f = field && field(x, z);
    if (f) { c = c.map((v, k) => lerp(v, f.col[k] * 0.62 + 0.04, 0.72)); ov.set([...f.col, 1], o4); ovk[j * N + i] = 1; }  // de loin, le champ a la couleur de ses fleurs
    const sh = 0.92 + n * 0.16;
    col.set(c.map((v) => clamp(v * sh, 0, 1)), (j * N + i) * 3);
  }
  w.overlay = ov;
  w.overlayKind = ovk;
  return col;
}

// ---------- l'itinéraire de la caméra : un plan-séquence calculé sur le terrain
const CAM = {
  drone: { speed: 22, clear: 34, look: 60, slope: 0, water: 0, high: 0.25, win: 70, attract: 150, bank: 1, crane: 30, pitch: 22, turn: 28 },
  rase: { speed: 16, clear: 7, look: 30, slope: 5, water: 0, high: 1.2, win: 24, attract: 80, bank: 0.6, crane: 18, pitch: 11, turn: 36 },
  promenade: { speed: 4.2, clear: 1.75, look: 10, slope: 18, water: 4000, high: 0.4, win: 9, attract: 35, bank: 0, crane: 10, pitch: 9, turn: 38 },
  orbite: { speed: 10, clear: 26, look: 0, slope: 0, water: 0, high: 0, win: 50, attract: 0, bank: 0.3, crane: 20, pitch: 30, turn: 30 },
};
export const W3D_FPS = 30;
export function w3dRoute(w, dur) {
  const c = w.cfg;
  const st = c.camera.style;
  const S = CAM[st];
  const sc = w.L / 480;
  const rnd = w3dRng(c.camera.seed * 7919 + c.seed);
  dur = clamp(Number(dur) || 15, 1, 180);
  const frames = Math.max(2, Math.round(dur * W3D_FPS));
  const pois = [...w.pois].sort((a, b) => b.w - a.w);
  let pts;
  let orbit = null;
  let objs = w.objects;
  const streets = (st === 'promenade' || st === 'rase') && Boolean(w.city);  // en ville : on suit les rues
  // la forme du plan (tirée avec l'itinéraire) : « Autre itinéraire » change vraiment de mouvement
  const rs = w3dRng(c.camera.seed * 131 + c.seed * 7 + 5);
  const SHAPES = st === 'orbite' ? ['tour', 'spirale'] : st === 'promenade' ? ['tour', 'boucle', 'ligne'] : ['tour', 'boucle', 'ligne', 'envol'];
  const shape = c.camera.seed === 1 ? 'tour' : SHAPES[Math.floor(rs() * SHAPES.length) % SHAPES.length];
  if (st === 'orbite') {
    const ctr = pois[0] || { x: 0, z: 0, y: w3dHeight(w, 0, 0) };
    const R = (60 + rnd() * 40) * sc * c.camera.height;
    const a0 = rnd() * Math.PI * 2;
    const dir = rs() < 0.5 ? 1 : -1;
    const turn = dir * clamp((S.speed * dur) / (2 * Math.PI * R), 0.15, 1.2) * Math.PI * 2;
    pts = [];
    for (let k = 0; k <= 200; k++) {
      const a = a0 + (turn * k) / 200, rr = shape === 'spirale' ? R * (1.25 - 0.55 * (k / 200)) : R;  // spirale : on se rapproche en tournant
      pts.push({ x: ctr.x + Math.cos(a) * rr, z: ctr.z + Math.sin(a) * rr });
    }
    orbit = ctr;
  } else {
    // départ au bord d'un cercle, puis les lieux à voir dans l'ordre le plus court (assez pour remplir la durée)
    const a0 = rnd() * Math.PI * 2;
    const R0 = w.L * (st === 'promenade' ? 0.16 : 0.36);
    let cur = { x: Math.cos(a0) * R0, z: Math.sin(a0) * R0 };
    if (streets) cur = snapRoad(w, cur);
    if (st === 'promenade') {  // à pied : on part d'un endroit sec près du premier lieu
      const p0 = pois.find((p) => p.name !== 'sommet') || pois[0] || { x: 0, z: 0 };
      for (let t = 0; t < 60; t++) { const a = rnd() * Math.PI * 2, d = (20 + rnd() * 40) * sc; const x = p0.x + Math.cos(a) * d, z = p0.z + Math.sin(a) * d; if (dry(w, x, z, 0.5) && inside(w, x, z, 0.1) && w3dSlope(w, x, z) < 0.5) { cur = snapRoad(w, { x, z }); break; } }
    }
    const want = S.speed * dur * 1.15;
    const todo = pois.filter((p) => st !== 'promenade' || dry(w, p.x, p.z, 0));
    const way = [cur];
    let len = 0;
    if (shape === 'boucle' || shape === 'ligne') {
      // grande boucle autour du centre / long travelling presque droit qui traverse le monde
      const d = (st === 'promenade' ? 16 : 42) * sc, lim = w.L * 0.42;
      const dir = rs() < 0.5 ? 1 : -1;
      let hd, turn;
      if (shape === 'boucle') {
        const R = st === 'promenade' ? 45 * sc : w.L * (0.2 + rs() * 0.12);
        const ctr = st === 'promenade' ? cur : { x: (rs() - 0.5) * w.L * 0.15, z: (rs() - 0.5) * w.L * 0.15 };
        const a = rs() * Math.PI * 2;
        if (st !== 'promenade') cur = { x: ctr.x + Math.cos(a) * R, z: ctr.z + Math.sin(a) * R };
        hd = a + (dir * Math.PI) / 2;
        turn = (dir * d) / R;
      } else {
        const a = rs() * Math.PI * 2;
        if (st !== 'promenade') cur = { x: -Math.cos(a) * w.L * 0.36, z: -Math.sin(a) * w.L * 0.36 };
        hd = a + (rs() - 0.5) * 0.3;
        turn = dir * 0.035;
      }
      if (streets) cur = snapRoad(w, cur);
      way[0] = cur;
      for (let guard = 0; len < want && guard < 500; guard++) {
        const nx = cur.x + Math.cos(hd) * d, nz = cur.z + Math.sin(hd) * d;
        if (Math.abs(nx) > lim || Math.abs(nz) > lim || (st === 'promenade' && !dry(w, nx, nz, 0.5))) { hd += dir * 0.45; continue; }
        hd += turn + (rs() - 0.5) * 0.05;
        const p = streets ? snapRoad(w, { x: nx, z: nz }) : { x: nx, z: nz };
        len += Math.hypot(p.x - cur.x, p.z - cur.z);
        cur = p;
        way.push(cur);
      }
      todo.length = 0;
    }
    while (todo.length && len < want) {
      todo.sort((a, b) => (Math.hypot(a.x - cur.x, a.z - cur.z) / (a.w + 0.5)) - (Math.hypot(b.x - cur.x, b.z - cur.z) / (b.w + 0.5)));
      const p = todo.shift();
      const d = Math.hypot(p.x - cur.x, p.z - cur.z);
      if (d < 15 * sc) continue;
      // on passe à côté du lieu (pour le regarder), pas dessus
      const side = (st === 'promenade' ? 9 : st === 'rase' ? 22 : 40) * sc;
      const ang = Math.atan2(p.z - cur.z, p.x - cur.x) + (rnd() < 0.5 ? 1 : -1) * Math.PI * 0.35;
      cur = { x: clamp(p.x - Math.cos(ang) * side, -w.L * 0.45, w.L * 0.45), z: clamp(p.z - Math.sin(ang) * side, -w.L * 0.45, w.L * 0.45) };
      if (streets) cur = snapRoad(w, cur);
      way.push(cur);
      len += d;
    }
    while (len < want) {  // plus rien à voir : on continue vers un coin pas encore visité
      const a = rnd() * Math.PI * 2, d = (st === 'promenade' ? 30 : 110) * sc;
      const nx = clamp(cur.x + Math.cos(a) * d, -w.L * 0.42, w.L * 0.42), nz = clamp(cur.z + Math.sin(a) * d, -w.L * 0.42, w.L * 0.42);
      if (st === 'promenade' && !dry(w, nx, nz, 0.5)) { len += d * 0.2; continue; }
      cur = streets ? snapRoad(w, { x: nx, z: nz }) : { x: nx, z: nz }; way.push(cur); len += Math.max(1, Math.hypot(d, 0));
    }
    // A* entre chaque étape : le terrain décide (pentes, eau, bâtiments)
    const M = 97;
    const cell = w.L / (M - 1);
    const at = (c2) => ({ x: ((c2 % M) / (M - 1) - 0.5) * w.L, z: (Math.floor(c2 / M) / (M - 1) - 0.5) * w.L });
    const cellOf = (p) => clamp(Math.round((p.z / w.L + 0.5) * (M - 1)), 0, M - 1) * M + clamp(Math.round((p.x / w.L + 0.5) * (M - 1)), 0, M - 1);
    const hmax = Math.max(...w.H);
    const hcache = new Float32Array(M * M);
    const block = new Uint8Array(M * M);
    for (let k = 0; k < M * M; k++) {
      const p = at(k);
      hcache[k] = w3dHeight(w, p.x, p.z);
      // en ville, à pied : sur la chaussée (le trottoir est trop près des façades une fois le chemin lissé) ou dans un parc
      if (streets && w3dInCity(w, p.x, p.z, 1)) { if (!w3dOnRoad(w, p.x, p.z, -w.city.walk - w.city.road * 0.12) && !inPark(w, p.x, p.z)) block[k] = 1; }
      else if (st === 'promenade' && !freeFrom(w, p.x, p.z, 1.5)) block[k] = 1;
    }
    let goal = -1;  // l'arrivée elle-même peut tomber sur une case bloquée (arrondi de la grille)
    const cost = (a, b) => {
      if (block[b] && b !== goal) return Infinity;
      const dh = Math.abs(hcache[b] - hcache[a]) / cell;
      const wet = hcache[b] < w.water + 0.5 ? 1 : 0;
      return 1 + dh * S.slope + wet * S.water + ((hcache[b] - w.water) / Math.max(1, hmax - w.water)) * S.high;
    };
    pts = [];
    for (let k = 0; k < way.length - 1; k++) {
      goal = cellOf(way[k + 1]);
      const seg = astar(M, cellOf(way[k]), goal, cost).map(at);
      if (!seg.length) {
        // pas de passage : à pied, on saute cette étape (jamais en ligne droite à travers les murs)
        const walled = st === 'promenade' || streets;
        if (walled && k + 2 < way.length) { way.splice(k + 1, 1); k--; continue; }
        if (!walled || !pts.length) pts.push(way[k], way[k + 1]);
        continue;
      }
      pts.push(...(pts.length ? seg.slice(1) : [way[k], ...seg.slice(1)]));  // départ au point exact (pas au centre de la case)
    }
    if (pts.length < 2) pts = [way[0], way[1] || { x: way[0].x + 1, z: way[0].z }];
    // simplifie (retire les petits zigzags de la grille) puis lisse
    const simp = [pts[0]];
    // en ville on garde tous les points : couper les virages = traverser un immeuble
    for (let k = 1; k < pts.length - 1; k++) if (streets || k % 3 === 0) simp.push(pts[k]);
    simp.push(pts[pts.length - 1]);
    pts = simp;
    for (let it = 0; it < 4; it++) pts = chaikin(pts);
  }
  // rééchantillonne à pas régulier
  const step = Math.max(0.25, 1 * sc);
  const even = [pts[0]];
  let carry = 0;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    let pos = step - carry;
    while (pos <= d) { even.push({ x: lerp(a.x, b.x, pos / d), z: lerp(a.z, b.z, pos / d) }); pos += step; }
    carry = d - (pos - step);
  }
  if (even.length < 2) even.push({ x: even[0].x + 1, z: even[0].z });
  // le chemin à pied : rien ne doit gêner (arbres, rochers, herbes hautes écartés du passage)
  const corridor = (st === 'promenade' ? 2.6 : st === 'rase' ? 1.5 : 0) * sc;
  if (corridor > 0 || w.objects.some((o) => o.k === 'chaineciel')) {
    const g = new Map();
    const key = (x, z) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
    even.forEach((p) => { const k = key(p.x, p.z); if (!g.has(k)) g.set(k, []); g.get(k).push(p); });
    objs = w.objects.filter((o) => {
      if (o.k === 'chaineciel') { /* rien */ } else if (corridor <= 0 || !['arbre', 'rocher', 'herbe', 'fleur', 'chaine', 'cristal'].includes(o.k)) return true;
      const r = o.k === 'chaineciel' ? corridor + 10 * sc : corridor + (o.k === 'arbre' ? 2 * o.s : o.k === 'rocher' ? 1.6 * o.s : o.k === 'chaine' ? 1 : 0.3);
      const ox = Math.floor(o.x / 8), oz = Math.floor(o.z / 8);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const p of g.get(`${ox + dx},${oz + dz}`) || []) if (Math.hypot(p.x - o.x, p.z - o.z) < r) return false;
      return true;
    });
  }
  // lanternes le long du chemin
  if (c.props.lanternes.on) {
    const every = Math.max(4, Math.round((lerp(40, 10, c.props.lanternes.density) * sc) / step));
    for (let k = every; k < even.length - 1; k += every) {
      const a = even[k - 1], b = even[k + 1];
      const nx = -(b.z - a.z), nz = b.x - a.x, nl = Math.hypot(nx, nz) || 1;
      const sd = ((k / every) % 2 ? 1 : -1) * (corridor + (st === 'promenade' ? 1.4 : 5) * sc);
      const x = even[k].x + (nx / nl) * sd, z = even[k].z + (nz / nl) * sd;
      if (!dry(w, x, z, 0.2)) continue;
      objs = objs === w.objects ? [...objs] : objs;
      objs.push({ k: 'lanterne', x, y: w3dGround(w, x, z, 0.3 * sc) - 0.2, z, s: c.props.lanternes.size * sc, r: Math.atan2(nx, nz), fx: c.props.lanternes.fx });
    }
  }
  // hauteur : au-dessus du relief ET des objets (jamais à travers un arbre ou une tour), lissée
  const tops = new Map();
  const tkey = (x, z) => `${Math.floor(x / 6)},${Math.floor(z / 6)}`;
  for (const o of objs) {
    const ht = o.k === 'arbre' ? 12 * o.s : o.k === 'chateau' ? 37 * o.s : o.k === 'cachot' ? 11 * o.s : o.k === 'ruines' ? 9 * o.s : o.k === 'statue' ? 9 * o.s
      : o.k === 'chaine' ? o.h + 1 : o.k === 'lanterne' ? 3.4 * o.s : o.k === 'cristal' ? 5 * o.s : o.k === 'immeuble' ? o.h + 3 * o.s : o.k === 'coeur' ? 8 * o.s
      : o.k === 'parasol' ? 3 * o.s : 0;
    if (!ht) continue;
    const span = o.k === 'chateau' ? Math.ceil((29 * o.s) / 6) : o.k === 'immeuble' ? Math.ceil(Math.max(o.w, o.d) / 12) + 1 : o.k === 'chaine' ? 0 : 1;
    for (let dz = -span; dz <= span; dz++) for (let dx = -span; dx <= span; dx++) {
      const k = `${Math.floor(o.x / 6) + dx},${Math.floor(o.z / 6) + dz}`;
      tops.set(k, Math.max(tops.get(k) || -Infinity, o.y + ht));
    }
  }
  const clearOf = S.clear * c.camera.height * sc;
  const ground = even.map((p) => {
    let g = Math.max(w.water, w3dHeight(w, p.x, p.z));
    if (st !== 'promenade') {
      const r = st === 'rase' ? 6 * sc : 14 * sc;
      for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) g = Math.max(g, w.water, w3dHeight(w, p.x + dx, p.z + dz));
      const t = streets && w3dInCity(w, p.x, p.z, 2) ? null : tops.get(tkey(p.x, p.z));  // dans la rue : entre les immeubles, pas au-dessus
      if (t != null) g = Math.max(g, t + 2 * sc - (st === 'rase' ? clearOf * 0.9 : clearOf * 0.5));
      if (st === 'drone' && w.city) {  // le drone survole la ville d'assez haut : la ligne des toits, pas un toit plein cadre
        for (let q = 0; q < 17; q++) {  // le point + deux anneaux : jamais le long d'une façade
          const a = (q * Math.PI) / 4, d = q ? (q > 8 ? 2 * r : r) : 0;
          const tt = tops.get(tkey(p.x + Math.cos(a) * d, p.z + Math.sin(a) * d));
          if (tt != null) g = Math.max(g, tt + (q > 8 ? 8 : 22) * sc - clearOf * 0.55);
        }
      }
    }
    return g;
  });
  const clear = S.clear * (st === 'promenade' ? 1 : c.camera.height) * (st === 'promenade' ? 1 : sc);
  let ys = ground.map((g) => g + clear);
  const win = Math.max(1, Math.round(S.win / (step / sc)));
  for (let pass = 0; pass < 2; pass++) {  // moyenne glissante, puis on ne passe jamais sous le relief
    const sm = ys.map((_, k) => { let s = 0, n = 0; for (let q = Math.max(0, k - win); q <= Math.min(ys.length - 1, k + win); q++) { s += ys[q]; n++; } return s / n; });
    ys = sm.map((y, k) => Math.max(y, ground[k] + clear * (st === 'promenade' ? 1 : 0.55)));
  }
  if (st === 'promenade') ys = ys.map((y, k) => ground[k] + 1.7 * Math.min(1.2, c.camera.height));
  // courbure (virages) et lieux : on ralentit
  const n = even.length;
  const head = even.map((p, k) => { const a = even[Math.max(0, k - 2)], b = even[Math.min(n - 1, k + 2)]; return Math.atan2(b.z - a.z, b.x - a.x); });
  const curv = head.map((hh, k) => { if (!k) return 0; let d = hh - head[k - 1]; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d / step; });
  const cs = curv.map((_, k) => { let s = 0, m = 0; for (let q = Math.max(0, k - 8); q <= Math.min(n - 1, k + 8); q++) { s += curv[q]; m++; } return s / m; });
  const near = even.map((p) => { let v = 0; for (const q of pois) v = Math.max(v, q.w * (1 - smooth(0, S.attract * 0.5 * sc + 10, Math.hypot(q.x - p.x, q.z - p.z)))); return v; });
  const wgt = even.map((_, k) => 1 + Math.abs(cs[k]) * 40 * sc + near[k] * 0.5);
  // durée par pas, puis le temps qui avance (départ lancé, arrivée en douceur) ; distance max = vitesse × durée
  const cum = [0];
  for (let k = 1; k < n; k++) cum.push(cum[k - 1] + (wgt[k] + wgt[k - 1]) / 2);
  const maxLen = S.speed * dur * (st === 'promenade' ? 1 : c.camera.height ** 0.5);
  const lastK = Math.min(n - 1, Math.max(1, Math.round(maxLen / step)));
  const tot = cum[lastK];
  if (shape === 'envol') {  // on part au ras du sol (au-dessus des arbres) et on s'envole pour découvrir le paysage
    const kE = Math.max(4, lastK * 0.42);
    ys = ys.map((y, k) => {
      if (k > kE) return y;
      const p = even[k], tt = tops.get(tkey(p.x, p.z));
      const low = Math.max(Math.max(w.water + 0.6 * sc, w3dHeight(w, p.x, p.z)) + 2.4 * sc, tt != null ? tt + 1.5 * sc : -Infinity);
      return lerp(Math.min(low, y), y, smooth(0, kE, k));
    });
  }
  // pas de marche d'escalier : devant un toit, une tour ou une crête, on commence à monter avant (pente
  // limitée dans les deux sens), sinon la caméra sautait de plusieurs mètres en une image
  {
    const sl = 0.42 * step;
    for (let k = 1; k < ys.length; k++) ys[k] = Math.max(ys[k], ys[k - 1] - sl);
    for (let k = ys.length - 2; k >= 0; k--) ys[k] = Math.max(ys[k], ys[k + 1] - sl);
  }
  const kAt = (u) => {  // u ∈ [0,1] → indice fractionnaire du chemin
    const target = u * tot;
    let lo = 0, hi = lastK;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] < target) lo = m; else hi = m; }
    const f = (target - cum[lo]) / Math.max(1e-9, cum[hi] - cum[lo]);
    return lo + clamp(f, 0, 1);
  };
  // on démarre DANS le mouvement (pleine vitesse dès la 1re image, comme un extrait d'un plan plus long) ;
  // seule l'arrivée se pose en douceur
  const ease = (u) => { const e = 0.1, v = 1 / (1 - e / 2); return u <= 1 - e ? v * u : 1 - (v * (1 - u) * (1 - u)) / (2 * e); };
  const sample = (arr, f) => { const i = Math.floor(f), a = arr[Math.min(arr.length - 1, i)], b = arr[Math.min(arr.length - 1, i + 1)]; return lerp(a, b, f - i); };
  const xs = even.map((p) => p.x), zs = even.map((p) => p.z);
  const out = new Float32Array(frames * 7);
  let lx = 0, ly = 0, lz = 0, roll = 0, yaw = 0, pit = 0;
  for (let fI = 0; fI < frames; fI++) {
    const u = fI / (frames - 1);
    const k = kAt(ease(u));
    const x = sample(xs, k), z = sample(zs, k);
    let y = sample(ys, k);
    // grue cinéma : on arrive d'en haut, on repart vers le ciel
    const cf = (shape === 'envol' ? 0 : smooth(0.14, 0, u)) + smooth(0.9, 1, u) * 0.7;
    const crane = S.crane * sc * cf * (st === 'promenade' ? 1.2 : 1);
    y += crane;
    // le regard : devant soi, attiré par le lieu le plus proche
    let tx, ty, tz;
    if (st === 'orbite') { tx = orbit.x; ty = (orbit.y ?? w3dHeight(w, orbit.x, orbit.z)) + 4 * sc; tz = orbit.z; } else {
      const ka = Math.min(lastK, k + S.look / step);
      tx = sample(xs, ka); tz = sample(zs, ka);
      ty = Math.max(w.water, w3dHeight(w, tx, tz)) + (st === 'promenade' ? 1.4 : st === 'rase' ? 3 * sc : 0);
      let best = null, bw = 0;
      for (const q of pois) {
        if (streets && q.name === 'ville') continue;  // dans la rue, on ne lève pas les yeux vers le haut de la tour
        const d = Math.hypot(q.x - x, q.z - z);
        const a = q.w * (1 - smooth(S.attract * 0.3 * sc, S.attract * sc, d)) * smooth(3 * sc, 14 * sc, d);  // pas quand on est dessus
        if (a > bw) { bw = a; best = q; }
      }
      if (best) { const m = clamp(bw * 0.55, 0, streets ? 0.3 : 0.7); tx = lerp(tx, best.x, m); ty = lerp(ty, best.y, m); tz = lerp(tz, best.z, m); }
      if (streets && w3dInCity(w, x, z)) ty = Math.min(ty, y + 2 * sc);
    }
    ty -= crane * 0.6;  // pendant la grue on regarde vers le bas
    // jamais le nez au sol : l'horizon reste dans l'image (plus penché seulement pendant la grue)
    // la direction du regard (pas le point) glisse : jamais de bascule quand on passe à côté d'un lieu
    let dx = tx - x, dz = tz - z;
    let hd = Math.hypot(dx, dz);
    if (hd < 0.5) { const kb = Math.min(lastK, k + 2); dx = sample(xs, kb) - x; dz = sample(zs, kb) - z; hd = Math.max(1e-6, Math.hypot(dx, dz)); ty = y; }
    const pitch = Math.max(Math.atan2(ty - y, hd), -((S.pitch + 28 * cf) * Math.PI) / 180);
    const D = Math.max(12, S.look) * sc;
    // le regard glisse, il ne saute pas : cap et inclinaison lissés à part (un panoramique ne
    // plonge jamais vers le sol), et jamais plus vite qu'un vrai panoramique
    const yawT = Math.atan2(dz, dx);
    if (!fI) { yaw = yawT; pit = pitch; } else {
      let dy = yawT - yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      const maxStep = (S.turn * Math.PI) / 180 / W3D_FPS;
      yaw += clamp(dy * 0.06, -maxStep, maxStep);
      pit += clamp((pitch - pit) * 0.06, -maxStep * 0.6, maxStep * 0.6);
    }
    lx = Math.cos(yaw) * Math.cos(pit); ly = Math.sin(pit); lz = Math.sin(yaw) * Math.cos(pit);
    roll = lerp(roll, clamp(-sample(cs, k) * 30 * S.bank / sc, -0.2, 0.2), fI ? 0.06 : 1);
    out.set([x, y, z, x + lx * D, y + ly * D, z + lz * D, roll], fI * 7);
  }
  // jamais dans le sol : le plancher (relief et eau tout autour de l'objectif, falaises comprises) + une
  // marge ; on monte en douceur AVANT l'obstacle (enveloppe en cône : au plus W3D_RISE m par image)
  const minC = st === 'promenade' ? 1.1 : 1.6 * sc;
  const fl = new Float32Array(frames);
  for (let fI = 0; fI < frames; fI++) fl[fI] = w3dCamFloor(w, out[fI * 7], out[fI * 7 + 2]) + minC;
  const env = Float32Array.from(fl);
  for (let fI = 1; fI < frames; fI++) env[fI] = Math.max(env[fI], env[fI - 1] - W3D_RISE);
  for (let fI = frames - 2; fI >= 0; fI--) env[fI] = Math.max(env[fI], env[fI + 1] - W3D_RISE);
  const lift = new Float32Array(frames);
  for (let fI = 0; fI < frames; fI++) lift[fI] = Math.max(0, env[fI] - out[fI * 7 + 1]);
  for (let pass = 0; pass < 3; pass++) {  // pas d'à-coup : la montée elle-même est lissée (sans jamais redescendre sous le plancher)
    const sm = Float32Array.from(lift);
    for (let fI = 1; fI < frames - 1; fI++) sm[fI] = Math.max(lift[fI], (lift[fI - 1] + lift[fI] * 2 + lift[fI + 1]) / 4);
    lift.set(sm);
  }
  for (let fI = 0; fI < frames; fI++) { out[fI * 7 + 1] += lift[fI]; out[fI * 7 + 4] += lift[fI]; }
  return { frames, dur, data: out, path: even.slice(0, lastK + 1).map((p) => [p.x, p.z]), style: st, shape, objects: objs };
}
// le plancher de la caméra en (x, z) : le point le plus haut du relief (ou de l'eau) dans un rayon r autour
// d'elle, pour que l'image ne coupe jamais une pente ou une falaise toute proche
export const W3D_RISE = 0.2;
export function w3dCamFloor(w, x, z, r = 1.6) {
  let g = Math.max(w.water, w3dHeight(w, x, z));
  for (const rr of [r * 0.5, r]) for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; g = Math.max(g, w3dHeight(w, x + Math.cos(a) * rr, z + Math.sin(a) * rr)); }
  return g;
}
export function w3dCam(route, t) {
  const f = clamp(t * W3D_FPS, 0, route.frames - 1);
  const i = Math.floor(f), b = Math.min(route.frames - 1, i + 1), u = f - i;
  const d = route.data;
  const g = (k) => lerp(d[i * 7 + k], d[b * 7 + k], u);
  return { x: g(0), y: g(1), z: g(2), lx: g(3), ly: g(4), lz: g(5), roll: g(6) };
}
