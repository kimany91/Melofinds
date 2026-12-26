// Mode 3D : la machine géante du studio. Ici, seulement les données : où est chaque poste, et les
// formes « sculptées » (src/core/sculpt.js) de sa carrosserie, fondue d'un seul tenant.
// Le rendu (Three.js, lumières, pièces qui bougent) est dans artifact/machine3d.js.
// Repère d'un poste : le sol en y = 0, sa face avant vers +z. Unité : le mètre.
import { spCone, spEll, spBox, spTorus, spCustom, spBasis, spField, spBounds, spMesh, spShade, spFbm } from './sculpt.js';

// matières : a = émail du poste, b = deuxième émail (couleurs du poste), l = laiton, s = acier, k = caoutchouc
// [couleur, métal, rugosité, vernis]
export const MACHINE_MAT = { a: [null, 0.05, 0.42, 1], b: [null, 0.05, 0.42, 1], l: [0xd9a95a, 1, 0.27, 0], s: [0xb9a27c, 1, 0.34, 0], k: [0x121a24, 0, 0.7, 0] };

// Une seule palette pour tout : émail ivoire, laque bleu nuit, laiton, et une seule lumière, ambre.
export const MACHINE_PAL = { ivory: 0xeadfc8, night: 0x1c2b3e, amber: 0xffa53a };
// icon, hint : ce qu'on lit ; tall, wide, dy : taille de l'objet (pour le mettre à l'échelle de sa niche) et son pied
// need : bouton de l'app qui doit être visible pour que le poste existe. L'ordre est celui des niches.
export const MACHINE_STATIONS = [
  { id: 'search', label: 'Rechercher', icon: 'search', hint: 'Trouver des prods', tall: 8.3, wide: 6.8 },
  { id: 'promo', label: 'Promo', icon: 'spark', hint: 'Faire une vidéo pour ton son', need: '#navPromo', tall: 5.55, wide: 3.3 },
  { id: 'sounds', label: 'Mes sons', icon: 'music', hint: 'Tous tes sons : projets, prises, prods gardées', need: '#navPc', tall: 3.98, wide: 7.15 },
  { id: 'saved', label: 'Favoris', icon: 'heart', hint: 'Les prods que tu as gardées', tall: 5.0, wide: 2.8 },
  { id: 'recs', label: 'Recs', icon: 'mic', hint: 'Tes prises de voix', need: '#navRecs', tall: 4.95, wide: 2.6 },
  { id: 'train', label: 'Train', icon: 'train', hint: 'T’entraîner à rapper', tall: 5.5, wide: 2.8 },
  { id: 'verify', label: 'Vérifier', icon: 'shield', hint: 'Savoir si une prod est libre', need: '#openVerify', tall: 4.95, wide: 2 },
  { id: 'history', label: 'Historique', icon: 'clock', hint: 'Tes anciennes recherches', tall: 4.0, wide: 3.9, dy: -1.24 },
  { id: 'pc', label: 'File d’attente', icon: 'down', hint: 'Les prods envoyées sur ton PC', need: '#navPc', tall: 5.5, wide: 3.2 },
  { id: 'phone', label: 'Téléphone', icon: 'phone', hint: 'Les prods sur ton téléphone', need: '#navPhone', tall: 3.6, wide: 2.1 },
  // seulement dans Melofinds PC : le reste du logiciel, au rez-de-chaussée de la machine
  { id: 'flmake', label: 'FLmake', icon: 'order', hint: 'Un projet FL tout prêt pour chaque prod', need: '#view-flmake', tall: 3.7, wide: 6.9 },
  { id: 'settings', label: 'Réglages', icon: 'gear', hint: 'Dossier, démarrage, mises à jour', need: '#view-settings', tall: 3.75, wide: 6.6 },
  { id: 'devices', label: 'Appareils', icon: 'phone', hint: 'Les téléphones reliés à ce PC', need: '#view-devices', tall: 3.75, wide: 6.9 },
];
const APP_ROW = ['flmake', 'settings', 'devices'];

// La machine est un grand meuble : la loupe au milieu, chaque autre poste dans sa niche éclairée, son nom
// écrit dessous. « Mes sons » est un grand écran : il prend deux places. Écran large : deux tours de deux étages autour de la loupe. Téléphone : la loupe en haut, les
// niches trois par trois dessous. Tout se voit d'un coup, rien ne se cache.
export const MEUBLE = { bay: 4.2, col: 4, low3: 3.6, row: 5.1, low: 4.6, shelf: 0.95, front: 4.2, back: 0.8 };
export function machineLayout(ids, portrait) {
  const { bay, col, low3 } = MEUBLE, row = portrait ? MEUBLE.low : MEUBLE.row, big = ids.includes('sounds'), app = portrait ? [] : APP_ROW.filter((x) => ids.includes(x)), o = ids.filter((x) => x !== 'search' && x !== 'sounds' && !app.includes(x)), cells = [];
  const line = (list, x0, x1, y) => list.forEach((id, i) => { const w = (x1 - x0) / list.length; cells.push({ id, x: x0 + w * (i + 0.5), y, w }); });
  if (portrait) {
    const half = low3 * 1.5, rest = o.slice(); let r = 1;
    if (big) { line(['sounds'], -half, half - low3, -row); if (rest.length) line([rest.shift()], half - low3, half, -row); r = 2; }
    for (let n = Math.ceil(rest.length / 3); n > 0; n--, r++) line(rest.splice(0, Math.ceil(rest.length / n)), -half, half, -r * row);
    return { portrait, row, cells, x0: -half, x1: half, y0: -(r - 1) * row, y1: 10.2 };
  }
  const end = bay + 2 * col, half = Math.ceil(o.length / 2), up = o.slice(0, 2), low = o.slice(2), m = Math.ceil(low.length / 2);
  const [L, R] = big ? [[['sounds'], low.slice(0, m)], [up, low.slice(m)]] : [[o.slice(0, Math.ceil(half / 2)), o.slice(Math.ceil(half / 2), half)], [o.slice(half, half + Math.ceil((o.length - half) / 2)), o.slice(half + Math.ceil((o.length - half) / 2))]];
  line(L[0], -end, -bay, row); line(L[1], -end, -bay, 0); line(R[0], bay, end, row); line(R[1], bay, end, 0);
  // Melofinds PC : un étage de plus, dessous, aligné sur les deux tours et la loupe
  if (app.length === 3) [[-end, -bay], [-bay, bay], [bay, end]].forEach(([a, b], i) => line([app[i]], a, b, -row)); else line(app, -end, end, -row);
  return { portrait, row, cells, x0: -end, x1: end, y0: app.length ? -row : 0, y1: 10.9 };
}

// la grosse loupe : centre du verre, rayon, inclinaison (elle se penche vers le tapis), manche
export const LOUPE = { c: [-0.55, 5.55, 0.1], R: 2.35, tilt: 0.16, dir: [0.62, -0.785, 0] };
const TILT = (a) => [[1, 0, 0], [0, Math.cos(a), Math.sin(a)], [0, -Math.sin(a), Math.cos(a)]];  // repère penché autour de x
// repère dont l'axe y est celui de la loupe (vers l'avant, un peu vers le bas)
export const LOUPE_B = (() => { const [x, y, z] = TILT(LOUPE.tilt); return [x, z.map((v, i) => (i === 1 ? -Math.abs(v) : v)), y.map((v, i) => (i === 2 ? Math.abs(v) : v))]; })();
const loupeAt = (s, off = 0) => { const L = LOUPE; return [0, 1, 2].map((i) => L.c[i] + (LOUPE_B[0][i] * L.dir[0] + LOUPE_B[2][i] * L.dir[1]) * s + LOUPE_B[1][i] * off); };

// ---------- formes en plus de celles de sculpt.js
// cylindre aux bords arrondis (axe y du repère B), rayon r, demi-hauteur hh
export function maCyl(c, r, hh, rr, o, B) {
  const [X, Y, Z] = B || [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const m = Math.hypot(r, hh);
  return spCustom((x, y, z) => {
    const px = x - c[0], py = y - c[1], pz = z - c[2];
    const u = px * X[0] + py * X[1] + pz * X[2], v = px * Y[0] + py * Y[1] + pz * Y[2], w = px * Z[0] + py * Z[1] + pz * Z[2];
    const a = Math.hypot(u, w) - r + rr, b = Math.abs(v) - hh + rr;
    return Math.min(Math.max(a, b), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0)) - rr;
  }, [c[0] - m, c[1] - m, c[2] - m, c[0] + m, c[1] + m, c[2] + m], o);
}
// tronc de pyramide arrondi : demi-largeurs [x, z] en bas et en haut
export function maTaper(y0, y1, b, t, rr, o) {
  const H = y1 - y0;
  return spCustom((x, y, z) => {
    const k = Math.max(0, Math.min(1, (y - y0) / H));
    const hx = b[0] + (t[0] - b[0]) * k - rr, hz = b[1] + (t[1] - b[1]) * k - rr;
    const qx = Math.abs(x) - hx, qz = Math.abs(z) - hz, qy = Math.abs(y - (y0 + y1) / 2) - H / 2 + rr;
    return (Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - rr) * 0.93;
  }, [-Math.max(b[0], t[0]), y0, -Math.max(b[1], t[1]), Math.max(b[0], t[0]), y1, Math.max(b[1], t[1])], o);
}
// un cœur bombé, centré, d'environ 2 × s de haut
export function maHeart(c, s, o) {
  const lobe = [-1, 1].map((k) => spCone([0.46 * k, 0.36, 0], [0, -0.78, 0], 0.56, 0.1));
  return spCustom((x, y, z) => {
    const X = (x - c[0]) / s, Y = (y - c[1]) / s, Z = (z - c[2]) / s / 0.78;
    const a = lobe[0].d(X, Y, Z), b = lobe[1].d(X, Y, Z), h = Math.max(0.16 - Math.abs(a - b), 0) / 0.16;
    return (Math.min(a, b) - h * h * 0.16 * 0.25) * s * 0.78;
  }, [c[0] - 1.05 * s, c[1] - 0.92 * s, c[2] - 0.5 * s, c[0] + 1.05 * s, c[1] + 0.95 * s, c[2] + 0.5 * s], o);
}
const FZ = [[1, 0, 0], [0, 0, 1], [0, -1, 0]];  // axe du cylindre vers l'avant
const FX = [[0, 0, 1], [1, 0, 0], [0, 1, 0]];   // axe vers la droite
const feet = (x, z, r = 0.2) => [[x, z], [-x, z], [x, -z], [-x, -z]].map(([a, b]) => maCyl([a, 0.12, b], r, 0.12, 0.04, { tag: 'k', k: 0.03 }));

// ---------- les carrosseries
const SHAPES = {
  search() {
    const { c, R } = LOUPE, B = LOUPE_B;
    return [
      // la monture : un gros anneau, une lèvre en laiton devant et derrière
      spTorus(c, R + 0.1, 0.27, { tag: 'a' }, B),
      spTorus([0, 1, 2].map((i) => c[i] + B[1][i] * 0.2), R - 0.02, 0.13, { tag: 'l', k: 0.03 }, B),
      spTorus([0, 1, 2].map((i) => c[i] - B[1][i] * 0.2), R - 0.02, 0.13, { tag: 'l', k: 0.03 }, B),
      // le col fondu dans l'anneau, la virole, le manche
      spCone(loupeAt(R + 0.12), loupeAt(R + 0.85), 0.5, 0.27, { tag: 'a', k: 0.55 }),
      spCone(loupeAt(R + 0.8), loupeAt(R + 1.05), 0.34, 0.34, { tag: 'l', k: 0.05 }),
      spCone(loupeAt(R + 1.1), loupeAt(R + 2.6), 0.33, 0.45, { tag: 'b', k: 0.05 }),
      spCone(loupeAt(R + 2.62), loupeAt(R + 2.78), 0.5, 0.5, { tag: 'l', k: 0.05 }),
      // la chaise qui tient le manche, posée sur l'estrade
      spCone(loupeAt(R + 3.05), [2.55, 1.0, 0.1], 0.46, 0.8, { tag: 'a', k: 0.45 }),
      maCyl([2.5, 0.92, 0.1], 1.15, 0.2, 0.1, { tag: 'a', k: 0.4 }),
      // le vérin qui la pousse par derrière
      spCone([-1.9, 0.9, -1.1], [-1.55, 2.6, -0.65], 0.27, 0.22, { tag: 's', k: 0.02 }),
      maCyl([-1.95, 0.9, -1.15], 0.6, 0.2, 0.08, { tag: 'a', k: 0.25 }),
      // l'estrade
      maCyl([0, 0.36, 0], 3.1, 0.36, 0.12, { tag: 'b', k: 0.02 }),
      maCyl([0, 0.71, 0], 2.96, 0.06, 0.04, { tag: 'l', k: 0.02 }),
      // le pupitre devant, avec l'enseigne
      spBox([0, 1.05, 1.45], [1.42, 0.52, 0.32], 0.12, { tag: 'a', k: 0.18 }),
    ];
  },
  promo() {
    return [
      ...feet(1.25, 0.9, 0.24),
      spBox([0, 1.35, 0], [1.42, 0.98, 0.98], 0.18, { tag: 'a', k: 0.06 }),
      // la chaudière couchée sur le dessus
      maCyl([-0.1, 2.55, 0], 0.86, 1.38, 0.3, { tag: 'a', k: 0.35 }, FX),
      spTorus([-0.95, 2.55, 0], 0.87, 0.07, { tag: 'l', k: 0.03 }, FX),
      spTorus([0.55, 2.55, 0], 0.87, 0.07, { tag: 'l', k: 0.03 }, FX),
      // la grande cheminée : pied évasé, fût, bagues, chapeau
      spCone([0.95, 2.6, -0.35], [0.95, 3.6, -0.35], 0.78, 0.5, { tag: 'a', k: 0.4 }),
      spCone([0.95, 3.4, -0.35], [0.95, 6.2, -0.35], 0.52, 0.42, { tag: 'b', k: 0.12 }),
      spTorus([0.95, 4.6, -0.35], 0.5, 0.08, { tag: 'l', k: 0.03 }),
      spTorus([0.95, 5.5, -0.35], 0.47, 0.08, { tag: 'l', k: 0.03 }),
      spCone([0.95, 6.1, -0.35], [0.95, 6.65, -0.35], 0.42, 0.66, { tag: 'a', k: 0.18 }),
      maCyl([0.95, 6.9, -0.35], 0.42, 0.75, 0.03, { tag: 'k', k: 0.06, sub: true }),
      // petite soupape à gauche
      spCone([-1.05, 3.2, 0], [-1.05, 3.95, 0], 0.17, 0.13, { tag: 'l', k: 0.1 }),
      spEll([-1.05, 4.02, 0], [0.26, 0.2, 0.26], { tag: 'l', k: 0.06 }),
      // la gueule du four, et le creux de l'écran vertical
      spTorus([-0.78, 1.0, 1.14], 0.42, 0.1, { tag: 'l', k: 0.05 }, FZ),
      maCyl([-0.78, 1.0, 1.2], 0.36, 0.3, 0.05, { k: 0.05, sub: true }, FZ),
      spBox([0.62, 1.36, 1.2], [0.52, 0.86, 0.08], 0.05, { k: 0.05, sub: true }),
    ];
  },
  train() {
    return [
      ...feet(0.95, 0.75, 0.2),
      maTaper(0.2, 1.05, [1.3, 1.06], [1.24, 1.0], 0.12, { tag: 'b', k: 0.04 }),
      maTaper(0.95, 5.0, [1.14, 0.9], [0.46, 0.42], 0.13, { tag: 'a', k: 0.06 }),
      spCone([0, 4.98, 0], [0, 5.2, 0], 0.3, 0.1, { tag: 'l', k: 0.12 }),
      spEll([0, 5.36, 0], [0.17, 0.17, 0.17], { tag: 'l', k: 0.04 }),
      // la fenêtre du balancier
      spCustom((x, y, z) => { const k = Math.max(0, Math.min(1, (y - 1.35) / 3.2)); const q = [Math.abs(x) - (0.8 - 0.52 * k), Math.abs(y - 2.95) - 1.6, 0.5 - 0.4 * k - z]; return Math.max(...q) * 0.93; }, [-0.9, 1.2, -0.2, 0.9, 4.7, 1.4], { k: 0.09, sub: true }),
      // la clé du mécanisme, sur le côté
      spCone([1.0, 1.75, 0], [1.42, 1.75, 0], 0.09, 0.09, { tag: 'l', k: 0.05 }),
      spEll([1.5, 2.0, 0], [0.09, 0.25, 0.19], { tag: 'l', k: 0.08 }),
      spEll([1.5, 1.5, 0], [0.09, 0.25, 0.19], { tag: 'l', k: 0.08 }),
    ];
  },
  recs() {
    return [
      ...feet(0.95, 0.7, 0.2),
      spBox([0, 0.72, 0], [1.02, 0.36, 0.8], 0.17, { tag: 'a', k: 0.05 }),
      spCone([0, 1.1, -0.1], [0, 1.5, -0.1], 0.5, 0.2, { tag: 'a', k: 0.35 }),
      spCone([0, 1.4, -0.1], [0, 1.9, -0.1], 0.15, 0.15, { tag: 'l', k: 0.08 }),
      // la fourche en U
      spCustom((x, y, z) => { const Y = Math.min(y - 3.0, 0); const d = Math.hypot(x, Y) - 1.12; return Math.hypot(d, z + 0.1) - 0.12; }, [-1.3, 1.7, -0.3, 1.3, 3.55, 0.1], { tag: 'l', k: 0.12, cut: (x, y) => y - 3.5 }),
      // le corps du micro et sa ceinture
      maCyl([0, 2.75, -0.1], 0.74, 0.56, 0.2, { tag: 'b', k: 0.02 }),
      spTorus([0, 3.22, -0.1], 0.75, 0.1, { tag: 'l', k: 0.04 }),
      maCyl([0, 3.05, -0.1], 0.2, 1.24, 0.06, { tag: 'l', k: 0.04 }, FX),
      spCone([0, 2.2, -0.1], [0, 1.9, -0.1], 0.42, 0.24, { tag: 'b', k: 0.2 }),
      // petit pied-de-biche de l'anti-pop
      ...[[0.8, 0.95, 0.4], [1.15, 1.9, 0.75], [1.12, 2.9, 1.2], [0.72, 3.45, 1.32]].slice(1).map((p, i, l) => spCone(i ? l[i - 1] : [0.8, 0.95, 0.4], p, 0.05, 0.05, { tag: 's', k: 0.03 })),
      spTorus([0, 3.72, 1.32], 0.66, 0.055, { tag: 'k', k: 0.03 }, FZ),
    ];
  },
  pc() {
    return [
      ...feet(1.3, 0.95, 0.22),
      spBox([0, 0.84, 0], [1.42, 0.46, 1.06], 0.17, { tag: 'a', k: 0.05 }),
      // le cou et l'écran bombé
      spCone([0, 1.3, -0.1], [0, 1.75, -0.1], 0.72, 0.5, { tag: 'a', k: 0.3 }),
      spBox([0, 2.95, 0.05], [1.36, 1.0, 0.62], 0.24, { tag: 'a', k: 0.25 }),
      spBox([0, 2.95, -0.8], [0.86, 0.66, 0.42], 0.24, { tag: 'a', k: 0.4 }),
      spBox([0, 3.0, 0.95], [1.14, 0.8, 0.12], 0.12, { k: 0.1, sub: true }),
      // l'entonnoir où tombent les prods
      spCone([0, 4.1, -0.15], [0, 4.5, -0.15], 0.34, 0.36, { tag: 'l', k: 0.12 }),
      spCone([0, 4.5, -0.15], [0, 5.3, -0.15], 0.38, 0.98, { tag: 'b', k: 0.1 }),
      spCone([0, 4.62, -0.15], [0, 5.5, -0.15], 0.28, 0.98, { k: 0.04, sub: true }),
      spCustom((x, y) => 5.42 - y, [-2, 5.4, -2.2, 2, 7, 2], { k: 0.04, sub: true }),
      spTorus([0, 5.42, -0.15], 1.12, 0.07, { tag: 'l', k: 0.02 }),
      // boutons du socle
      ...[-1, -0.62].map((x) => maCyl([x * 1.05, 1.1, 1.24], 0.13, 0.1, 0.03, { tag: 'l', k: 0.02 }, FZ)),
    ];
  },
  saved() {
    return [
      ...feet(0.95, 0.95, 0.22),
      maCyl([0, 0.62, 0], 1.32, 0.46, 0.16, { tag: 'a', k: 0.05 }),
      spTorus([0, 1.1, 0], 1.2, 0.11, { tag: 'l', k: 0.04 }),
      maCyl([0, 1.2, 0], 1.12, 0.12, 0.05, { tag: 'b', k: 0.05 }),
      // les trois montants et le couvercle
      ...[0.5, 2.6, 4.7].map((a) => spCone([1.24 * Math.sin(a), 1.1, 1.24 * Math.cos(a)], [1.24 * Math.sin(a), 4.05, 1.24 * Math.cos(a)], 0.075, 0.075, { tag: 'l', k: 0.08 })),
      spTorus([0, 4.05, 0], 1.2, 0.11, { tag: 'l', k: 0.06 }),
      spCone([0, 3.6, 0], [0, 4.55, 0], 1.3, 0.42, { tag: 'a', k: 0.08, cut: (x, y) => 4.06 - y }),
      spCone([0, 4.6, 0], [0, 4.95, 0], 0.3, 0.2, { tag: 'l', k: 0.12 }),
    ];
  },
  heart() { return [maHeart([0, 0, 0], 1, { tag: 'a' }), spCone([0.05, 0.62, -0.05], [0.12, 1.12, -0.05], 0.17, 0.13, { tag: 'a', k: 0.2 }), spCone([-0.2, 0.62, -0.05], [-0.42, 1.0, -0.05], 0.12, 0.09, { tag: 'a', k: 0.16 })]; },
  history() {
    return [
      // deux pieds, comme un gros réveil
      ...[-1, 1].flatMap((s) => [spCone([0.85 * s, 1.75, 0], [1.12 * s, 1.4, 0], 0.17, 0.12, { tag: 'l', k: 0.08 }), spEll([1.14 * s, 1.36, 0], [0.2, 0.13, 0.24], { tag: 'l', k: 0.05 })]),
      // le boîtier rond
      maCyl([0, 3.05, 0], 1.62, 0.46, 0.16, { tag: 'a', k: 0.3 }, FZ),
      spTorus([0, 3.05, 0.45], 1.44, 0.12, { tag: 'l', k: 0.04 }, FZ),
      maCyl([0, 3.05, 0.62], 1.34, 0.3, 0.04, { k: 0.04, sub: true }, FZ),
      // deux cloches et le marteau
      ...[-1, 1].flatMap((s) => [spEll([0.82 * s, 4.72, 0], [0.5, 0.36, 0.5], { tag: 'l', k: 0.04 }, spBasis([0.5 * s, 0.86, 0])), spCone([0.6 * s, 4.3, 0], [0.8 * s, 4.65, 0], 0.09, 0.09, { tag: 's', k: 0.06 })]),
      spCone([0, 4.5, 0], [0, 4.95, 0], 0.08, 0.08, { tag: 's', k: 0.08 }),
      spEll([0, 5.05, 0], [0.19, 0.13, 0.13], { tag: 'b', k: 0.05 }),
    ];
  },
  verify() {
    return [
      // une presse en C : la colonne derrière le tapis, la tête au-dessus
      spBox([0, 0.22, -1.15], [0.82, 0.12, 0.5], 0.1, { tag: 'b', k: 0.05 }),
      spBox([0, 1.75, -1.15], [0.5, 1.5, 0.28], 0.14, { tag: 'a', k: 0.3 }),
      spBox([0, 3.0, -0.45], [0.66, 0.34, 0.86], 0.18, { tag: 'a', k: 0.4 }),
      maCyl([0, 2.62, 0], 0.3, 0.2, 0.06, { tag: 'l', k: 0.08 }),
      ...[-1, 1].map((s) => spCone([0.52 * s, 1.3, -0.8], [0.52 * s, 2.7, -0.35], 0.09, 0.09, { tag: 's', k: 0.06 })),
      maCyl([0, 3.5, -0.75], 0.3, 0.2, 0.08, { tag: 'l', k: 0.1 }),
    ];
  },
  // le grand écran de « Mes sons » : une coque arrondie, une lèvre de laiton, l'écran en creux
  sounds() {
    return [
      ...feet(2.7, 0.4, 0.22),
      spBox([0, 2.12, 0], [3.55, 1.84, 0.46], 0.3, { tag: 'a', k: 0.05 }),
      spBox([0, 2.12, 0.42], [3.32, 1.61, 0.1], 0.14, { tag: 'l', k: 0.03 }),
      spBox([0, 2.12, 0.62], [3.2, 1.5, 0.24], 0.12, { k: 0.03, sub: true }),
    ];
  },
  // FLmake : une console de mixage, son grand écran derrière
  flmake() {
    return [
      ...feet(2.7, 0.7, 0.2),
      spBox([0, 0.75, 0.25], [3.3, 0.42, 1.05], 0.2, { tag: 'a', k: 0.05 }),
      spBox([0, 1.2, 0.3], [3.12, 0.1, 0.9], 0.06, { tag: 'b', k: 0.04 }, TILT(0.2)),
      spBox([0, 2.45, -0.75], [3.2, 1.2, 0.2], 0.2, { tag: 'a', k: 0.12 }),
      spBox([0, 2.5, -0.54], [2.95, 0.98, 0.08], 0.08, { tag: 'l', k: 0.03 }),
      spBox([0, 2.5, -0.42], [2.84, 0.88, 0.16], 0.06, { k: 0.02, sub: true }),
    ];
  },
  // Réglages : un tableau de commande ; ses engrenages tournent devant (artifact/machine3d.js)
  settings() {
    return [
      ...feet(2.5, 0.5, 0.2),
      spBox([0, 0.55, 0.05], [3.1, 0.3, 0.85], 0.16, { tag: 'a', k: 0.06 }),
      spBox([0, 2.15, -0.4], [3.1, 1.5, 0.26], 0.26, { tag: 'b', k: 0.1 }),
      ...[-1, 1].map((x) => maCyl([3.02 * x, 1.7, -0.2], 0.2, 1.5, 0.1, { tag: 'l', k: 0.04 })),
      spTorus([0, 2.2, 0.0], 1.42, 0.12, { tag: 'l', k: 0.03 }, [[1, 0, 0], [0, 0, 1], [0, 1, 0]]),
    ];
  },
  // Appareils : le PC au milieu, un téléphone de chaque côté, tous sur le même socle
  devices() {
    return [
      ...feet(2.7, 0.5, 0.2),
      spBox([0, 0.5, 0.1], [3.3, 0.24, 0.85], 0.16, { tag: 'a', k: 0.05 }),
      spBox([0, 2.35, -0.2], [1.62, 1.08, 0.13], 0.14, { tag: 'a', k: 0.05 }),
      spBox([0, 2.35, -0.04], [1.5, 0.96, 0.06], 0.08, { tag: 'l', k: 0.02 }),
      spCone([0, 0.7, -0.25], [0, 1.5, -0.25], 0.3, 0.2, { tag: 's', k: 0.1 }),
      maCyl([0, 0.8, 0], 0.7, 0.08, 0.05, { tag: 'l', k: 0.04 }),
      ...[-1, 1].map((x) => spBox([2.55 * x, 1.85, 0.05], [0.58, 1.1, 0.07], 0.14, { tag: 'b', k: 0.06 }, TILT(-0.12))),
    ];
  },
  // le tampon de la presse : un bouclier (il descend sur les prods)
  stamp() {
    const shield = (x, y, z) => { const w = z > 0 ? 0.46 : 0.46 * Math.sqrt(Math.max(0.02, 1 - (z / 0.62) ** 2)); return Math.max(Math.abs(x) - w, z - 0.42, -z - 0.6) * 0.75; };
    return [
      spCustom((x, y, z) => Math.max(shield(x, y, z), Math.abs(y) - 0.1), [-0.5, -0.12, -0.66, 0.5, 0.12, 0.46], { tag: 'l', k: 0.03 }),
      spCone([0, 0.1, -0.05], [0, 1.35, -0.05], 0.14, 0.14, { tag: 's', k: 0.08 }),
    ];
  },
  phone() {
    return [
      ...feet(0.7, 0.42, 0.16),
      spBox([0, 0.4, 0], [0.86, 0.18, 0.5], 0.12, { tag: 'a', k: 0.04 }),
      spBox([0, 1.95, -0.08], [0.66, 1.26, 0.06], 0.1, { tag: 'b', k: 0.1 }, TILT(-0.14)),
    ];
  },
};
export const machineShape = (id) => SHAPES[id]();

const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const rgb = (hex) => [lin(((hex >> 16) & 255) / 255), lin(((hex >> 8) & 255) / 255), lin((hex & 255) / 255)];
// Sculpte une pièce : maillage, normales, couleurs (creux assombris, un peu de patine) et matière par
// sommet. Aux frontières (émail / laiton), les deux matières se fondent sur un pas : un bord net, sans dents.
// Fonction pure : elle tourne dans un worker (artifact/machine3d.js) comme dans les tests.
export function machineSculpt(id, h, colA, colB) {
  const prims = machineShape(id), adds = prims.filter((p) => !p.sub);
  const f = spField(prims), [lo, hi] = spBounds(prims, 2.5 * h);
  const m = spMesh(f, lo, hi, h), { N, AO } = spShade(f, m.pos, h, 0.07);
  const n = m.pos.length / 3, col = new Float32Array(n * 3), mat = new Uint8Array(n * 4), nor = new Int16Array(n * 3);
  const M = Object.fromEntries(Object.entries(MACHINE_MAT).map(([k, v]) => [k, [...rgb(k === 'a' ? colA : k === 'b' ? colB : v[0]), v[1], v[2], v[3]]]));
  for (let i = 0; i < n; i++) {
    const x = m.pos[i * 3], y = m.pos[i * 3 + 1], z = m.pos[i * 3 + 2];
    let a = 'a', da = 1e9, b = null, db = 1e9;  // la matière la plus proche, et la suivante
    for (const p of adds) {
      const B = p.box;
      if (Math.max(B[0] - x, x - B[3], B[1] - y, y - B[4], B[2] - z, z - B[5]) > 2 * h) continue;
      let d = p.d(x, y, z); if (p.cut) d = Math.max(d, p.cut(x, y, z));
      if (d < da) { if (p.tag !== a || da > 1e8) { b = a; db = da; } a = p.tag; da = d; } else if (p.tag !== a && d < db) { b = p.tag; db = d; }
    }
    const w = b && db < 1e8 ? 0.5 * Math.max(0, 1 - (db - da) / (1.6 * h)) : 0, A = M[a], C = M[b] || A;
    const k = AO[i] * (0.8 + 0.2 * spFbm(x * 1.6, y * 1.6, z * 1.6, 3) + 0.08 * Math.min(1, Math.max(0, y) / 1.2));
    for (let c = 0; c < 3; c++) { col[i * 3 + c] = (A[c] + (C[c] - A[c]) * w) * k; mat[i * 4 + c] = Math.round((A[3 + c] + (C[3 + c] - A[3 + c]) * w) * 255); nor[i * 3 + c] = Math.round(N[i * 3 + c] * 32767); }
  }
  return { pos: m.pos, nor, col, mat, idx: m.idx };
}
export const MACHINE_SHAPES = Object.keys(SHAPES);

// le tapis roulant qui passe sous la loupe : bouts, place en z, hauteur du dessus
export const TAPIS = { x0: -4.15, x1: 4.15, z: 3.4, y: 1.25, w: 1.1, v: 0.62 };

// ---------- les pages en 3D : le mur de lames et le vol des objets
// Tout est donné en fonction pure du temps : on peut jouer un passage à l'endroit, à l'envers, ou l'arrêter.
const cl01 = (v) => Math.max(0, Math.min(1, v));
const smo = (v) => v * v * (3 - 2 * v);
// décale un mouvement : d (0..1) la place dans la vague, w la part de temps de chacun
export const wave = (t, d, w) => cl01((t - cl01(d) * (1 - w)) / w);
// d'une page à l'autre (s : 0 à 1, x : place de gauche à droite) : une vague fait faire un demi-tour à chaque lame
// (l'autre face a la couleur de la page qui arrive). L'ancien objet passe dans la fente quand la lame est de
// profil, le nouveau en sort juste après.
export const slatFlip = (s, x) => { const t = cl01((s - 0.1 - 0.36 * x) / 0.4); return t >= 1 ? Math.PI : Math.PI * (t + 0.11 * Math.sin(2 * Math.PI * t)); };  // elle s'attarde de profil
export const swapTime = (s, x, dir) => (dir < 0 ? cl01((s - 0.11 - 0.36 * x) / 0.34) : 1 - cl01((s - 0.21 - 0.36 * x) / 0.35));
// la page vue dans l'objet où l'on entre : ses blocs sortent du mur, un par un (k = 1 : encore dedans ; 0 : en place)
export function risePose(k, r) {
  const e = smo(cl01(k)), b = Math.sin(Math.PI * cl01(k / 0.55)) ** 2;  // le rebond n'arrive qu'une fois sorti
  return { x: 0, y: 0, z: -2.1 * e + 0.5 * b, rx: -0.1 * b, ry: (r - 0.5) * 0.24 * b, rz: 0, s: 1, o: cl01(1 - 2.2 * e) };
}
// la caméra entre dans l'objet : distance à la porte, de d0 (le menu) à d1 (la page remplit l'écran). Un zoom
// régulier à l'œil : à chaque instant on se rapproche de la même proportion.
export const plunge = (d0, d1, e) => d0 * (d1 / d0) ** cl01(e);
// dir -1 : l'ancien objet se met de profil puis passe derrière les lames ; +1, le nouveau en sort
export function swapPose(k, dir, r) {
  const e = smo(cl01(k)), a = smo(cl01(e / 0.5)), g = cl01((e - 0.4) / 0.6);
  return { x: dir * 0.9 * g, y: (r - 0.5) * 0.5 * g, z: 0.7 * Math.sin(Math.PI * cl01(e * 2)) - 13 * g ** 1.25, rx: 0, ry: dir * 1.5 * a, rz: (r - 0.5) * 0.12 * a, s: 1, o: cl01(3 - 7 * g) };
}

// ---------- contours d'une image (pour sculpter les titres) : suite de boucles fermées [[x, y], …]
// a : opacités, w × h ; iso : seuil. Plein à droite du trait : l'extérieur et les trous tournent en sens contraire.
const TRACE = [[], ['LB'], ['BR'], ['LR'], ['RT'], ['LB', 'RT'], ['BT'], ['LT'], ['TL'], ['TB'], ['TL', 'BR'], ['TR'], ['RL'], ['RB'], ['BL'], []];
export function traceLoops(a, w, h, iso = 127.5, eps = 0.35) {
  const next = new Map(), at = (x, y) => a[y * w + x];
  const id = { T: (x, y) => 2 * (y * w + x), B: (x, y) => 2 * ((y + 1) * w + x), L: (x, y) => 2 * (y * w + x) + 1, R: (x, y) => 2 * (y * w + x + 1) + 1 };
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const c = (at(x, y) > iso ? 8 : 0) | (at(x + 1, y) > iso ? 4 : 0) | (at(x + 1, y + 1) > iso ? 2 : 0) | (at(x, y + 1) > iso ? 1 : 0);
    for (const s of TRACE[c]) next.set(id[s[0]](x, y), id[s[1]](x, y));
  }
  const pt = (e) => { const i = e >> 1, x = i % w, y = (i - x) / w, u = at(x, y), v = e & 1 ? at(x, y + 1) : at(x + 1, y), t = (iso - u) / (v - u || 1); return e & 1 ? [x, y + t] : [x + t, y]; };
  const out = [];
  while (next.size) {
    const s = next.keys().next().value, L = []; let e = s;
    while (next.has(e)) { L.push(pt(e)); const n = next.get(e); next.delete(e); e = n; }
    if (L.length < 6) continue;
    const m = L.length >> 1, r = [...thin(L.slice(0, m + 1), eps).slice(0, -1), ...thin([...L.slice(m), L[0]], eps).slice(0, -1)];
    if (r.length > 2) out.push(r);
  }
  return out;
}
function thin(P, eps) {  // Douglas-Peucker
  const [a, b] = [P[0], P[P.length - 1]], dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1; let k = 0, m = eps;
  for (let i = 1; i < P.length - 1; i++) { const d = Math.abs((P[i][0] - a[0]) * dy - (P[i][1] - a[1]) * dx) / n; if (d > m) { m = d; k = i; } }
  return k ? [...thin(P.slice(0, k + 1), eps).slice(0, -1), ...thin(P.slice(k), eps)] : [a, b];
}
export const loopArea = (P) => P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

// ---------- le bloc et le creux : une seule maille, étirée à la taille de chaque élément sans déformer ses arêtes.
// Chaque point : coin (sx, sy), direction (dx, dy), retrait [biseau, bord, fond], hauteur [moitié, biseau, creux], normale [n, z]
export function solidMesh(tray, cor = 6, bev = 4) {
  const ring = [], v = { aC: [], aOff: [], aZk: [], aNr: [] }, idx = [], H = Math.PI / 2;
  for (let i = -bev; i <= 0; i++) { const t = (i / bev) * H; ring.push([1 - Math.cos(t), 0, 0, -1, 1 + Math.sin(t), 0, Math.cos(t), Math.sin(t)]); }
  for (let i = 0; i <= bev; i++) { const t = (i / bev) * H; ring.push([1 - Math.cos(t), 0, 0, 1, Math.sin(t) - 1, 0, Math.cos(t), Math.sin(t)]); }
  if (tray) ring.push([1, 1, 0, 1, 0, 0, 0, 1], [1, 1, 0, 1, 0, 0, -1, 0], [1, 1, 0, 1, 0, -1, -1, 0], [1, 1, 1, 1, 0, -1, 0, 1]);
  const put = (c, r) => { v.aC.push(...c); v.aOff.push(r[0], r[1], r[2]); v.aZk.push(r[3], r[4], r[5]); v.aNr.push(r[6], r[7]); };
  const N = 4 * (cor + 1), S = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (const r of ring) for (let q = 0; q < 4; q++) for (let j = 0; j <= cor; j++) { const t = (q + j / cor) * H; put([...S[q], Math.cos(t), Math.sin(t)], r); }
  for (let i = 0; i < ring.length - 1; i++) for (let j = 0; j < N; j++) { const k = (j + 1) % N, a = i * N; idx.push(a + j, a + k, a + N + k, a + j, a + N + k, a + N + j); }
  const last = (ring.length - 1) * N, c = ring.length * N;
  put([0, 0, 0, 0], ring[0]); put([0, 0, 0, 0], ring[ring.length - 1]);
  for (let j = 0; j < N; j++) { const k = (j + 1) % N; idx.push(c, k, j, c + 1, last + j, last + k); }
  return { ...v, idx, n: c + 2 };
}
