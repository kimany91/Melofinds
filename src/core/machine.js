// Mode 3D : la machine géante du studio. Ici, seulement les données : où est chaque poste, et les
// formes « sculptées » (src/core/sculpt.js) de sa carrosserie, fondue d'un seul tenant.
// Le rendu (Three.js, lumières, pièces qui bougent) est dans artifact/machine3d.js.
// Repère d'un poste : le sol en y = 0, sa face avant vers +z. Unité : le mètre.
import { spCone, spEll, spBox, spTorus, spCustom, spBasis, spField, spBounds, spMesh, spShade, spFbm } from './sculpt.js';

// matières : a = émail du poste, b = deuxième émail (couleurs du poste), l = laiton, s = acier, k = caoutchouc
// [couleur, métal, rugosité, vernis]
export const MACHINE_MAT = { a: [null, 0.05, 0.42, 1], b: [null, 0.05, 0.42, 1], l: [0xd6a04a, 1, 0.27, 0], s: [0xa4abb3, 1, 0.34, 0], k: [0x1a1b1e, 0, 0.75, 0] };

// pos : place au sol ; view : à quelle hauteur la caméra le regarde, et de quelle distance
// icon, hint : ce qu'on lit sur son panneau ; sign : [x, y, z, hauteur, sur des pieds ou non]
// need : bouton de l'app qui doit être visible pour que le poste existe
export const MACHINE_STATIONS = [
  { id: 'search', label: 'Rechercher', icon: 'search', hint: 'Trouver des prods', pos: [0, 0, 0], a: 0xeadfc6, b: 0xb8371f, glow: 0xffa53a, view: [4.4, 11], sign: [0, 0.6, 4.1, 0.95, 0] },
  { id: 'promo', label: 'Promo', icon: 'spark', hint: 'Faire une vidéo pour ton son', pos: [-5.9, 0.28, -6.2], a: 0xb93a22, b: 0x2a2523, glow: 0xff6a2a, need: '#navPromo', view: [3.1, 8.6], sign: [-0.1, 4.05, 1.0, 0.86, 1] },
  { id: 'train', label: 'Train', icon: 'train', hint: 'T’entraîner à rapper', pos: [-9.4, 0.28, -2.4], a: 0xd9902a, b: 0x3a2a1c, glow: 0xffc252, view: [2.6, 7.4], sign: [0, 6.25, 0, 0.86, 1] },
  { id: 'recs', label: 'Recs', icon: 'mic', hint: 'Tes prises de voix', pos: [-10.3, 0.28, 3.0], a: 0xeadfc6, b: 0x23262b, glow: 0xff3b30, need: '#navRecs', view: [2.5, 7.2], sign: [0, 0.78, 1.0, 0.74, 0] },
  { id: 'sounds', label: 'Mes sons', icon: 'music', hint: 'Tous tes sons : projets, prises, prods gardées', pos: [6.3, 0.28, -5.7], a: 0x2f4a9c, b: 0xeadfc6, glow: 0x7fb0ff, need: '#navPc', view: [2.9, 8.4], sign: [0, 6.15, 0.1, 0.92, 1] },
  { id: 'pc', label: 'File d’attente', icon: 'down', hint: 'Les prods envoyées sur ton PC', pos: [9.7, 0.28, 2.7], a: 0x2c7a72, b: 0xeadfc6, glow: 0x5fe0c0, need: '#navPc', view: [2.8, 8.4], sign: [0, 0.74, 1.36, 0.6, 0] },
  { id: 'saved', label: 'Favoris', icon: 'heart', hint: 'Les prods que tu as gardées', pos: [9.15, 0.28, -2.5], a: 0x8c2036, b: 0xeadfc6, glow: 0xff4a62, view: [2.6, 7.4], sign: [0.4, 5.75, 0, 0.86, 1] },
  { id: 'history', label: 'Historique', icon: 'clock', hint: 'Tes anciennes recherches', pos: [10.0, 6.35, -5.6], a: 0x274d3d, b: 0xeadfc6, glow: 0xffe0a0, view: [3.05, 7.4], sign: [0, 1.35, 0.6, 0.8, 0] },
  { id: 'verify', label: 'Vérifier', icon: 'shield', hint: 'Savoir si une prod est libre', pos: [3.8, 0, 3.4], a: 0x2f8a5e, b: 0x23262b, glow: 0x55f0a0, need: '#openVerify', view: [2, 5.6], sign: [0, 0.6, 0.7, 0.74, 0] },
  { id: 'phone', label: 'Téléphone', icon: 'phone', hint: 'Les prods sur ton téléphone', pos: [-5.6, 0, 5.4], a: 0x3b5fa8, b: 0xeadfc6, glow: 0x8fb8ff, need: '#navPhone', view: [1.6, 5.2], sign: [0, 3.95, 0, 0.7, 1] },
];

// vers où un poste regarde : un point devant la machine (tous se tournent un peu vers toi)
export const MACHINE_FRONT = [0, 0, 17];
export function machineYaw(st) {
  if (st.id === 'search' || st.id === 'verify') return 0;
  if (st.id === 'history') return -0.42;
  return Math.atan2(MACHINE_FRONT[0] - st.pos[0], MACHINE_FRONT[2] - st.pos[2]);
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
      spCone([0.95, 3.4, -0.35], [0.95, 8.1, -0.35], 0.52, 0.4, { tag: 'b', k: 0.12 }),
      spTorus([0.95, 4.6, -0.35], 0.5, 0.08, { tag: 'l', k: 0.03 }),
      spTorus([0.95, 6.2, -0.35], 0.46, 0.08, { tag: 'l', k: 0.03 }),
      spCone([0.95, 7.9, -0.35], [0.95, 8.45, -0.35], 0.42, 0.66, { tag: 'a', k: 0.18 }),
      maCyl([0.95, 8.7, -0.35], 0.42, 0.75, 0.03, { tag: 'k', k: 0.06, sub: true }),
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
      // les tuyaux qui l'alimentent
      spCone([-1.15, 0.9, -0.55], [-1.6, 1.1, -0.8], 0.16, 0.16, { tag: 'l', k: 0.1 }),
      spCone([-1.6, 1.1, -0.8], [-1.6, 3.6, -0.8], 0.13, 0.13, { tag: 'l', k: 0.08 }),
      spCone([-1.6, 3.6, -0.8], [-0.7, 4.3, -0.35], 0.13, 0.13, { tag: 'l', k: 0.08 }),
    ];
  },
  heart() { return [maHeart([0, 0, 0], 1, { tag: 'a' }), spCone([0.05, 0.62, -0.05], [0.12, 1.12, -0.05], 0.17, 0.13, { tag: 'a', k: 0.2 }), spCone([-0.2, 0.62, -0.05], [-0.42, 1.0, -0.05], 0.12, 0.09, { tag: 'a', k: 0.16 })]; },
  history() {
    return [
      // les deux bras qui la tiennent au mur
      ...[-0.8, 0.8].map((x) => spCone([x, 3.4, -0.3], [x * 1.3, 3.9, -2.2], 0.12, 0.12, { tag: 'l', k: 0.05 })),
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
  // le juke-box : arche, deux colonnes de lumière, la fenêtre où tourne le disque, les rayons de disques
  sounds() {
    const arch = (r, y1, hz, z, rr) => spCustom((x, y, zz) => { const dy = Math.max(y - y1, 0), q = Math.hypot(Math.max(Math.abs(x) - (y > y1 ? 0 : r - rr), 0), dy); const a = y > y1 ? Math.hypot(x, dy) - r + rr : Math.abs(x) - r + rr; void q; const b = Math.abs(zz - z) - hz + rr, c = 0.3 - y; const m = Math.max(a, c + rr); return Math.min(Math.max(m, b), 0) + Math.hypot(Math.max(m, 0), Math.max(b, 0)) - rr; }, [-r, 0.2, z - hz, r, y1 + r, z + hz]);
    const put = (p, o) => ({ ...p, k: o.k, tag: o.tag, sub: Boolean(o.sub) });
    return [
      ...feet(1.45, 0.75, 0.24),
      put(arch(1.85, 3.35, 0.85, 0, 0.2), { tag: 'a', k: 0.05 }),
      put(arch(1.7, 3.35, 0.12, 0.86, 0.06), { tag: 'b', k: 0.06 }),
      // le creux des colonnes lumineuses, de la fenêtre ronde et des deux rayons
      ...[-1, 1].map((s) => spCone([1.46 * s, 0.75, 1.0], [1.46 * s, 3.3, 1.0], 0.17, 0.17, { k: 0.04, sub: true })),
      maCyl([0, 3.62, 1.0], 1.17, 0.42, 0.06, { k: 0.05, sub: true }, FZ),
      ...[0.98, 1.86].map((y) => spBox([0, y, 0.95], [1.1, 0.3, 0.38], 0.04, { k: 0.04, sub: true })),
      spTorus([0, 3.62, 0.98], 1.22, 0.07, { tag: 'l', k: 0.03 }, FZ),
      spBox([0, 1.42, 0.96], [1.14, 0.03, 0.05], 0.03, { tag: 'l', k: 0.02 }),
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
export const TAPIS = { x0: -5.4, x1: 5.9, z: 3.4, y: 1.25, w: 1.1, v: 0.62 };
// pose d'une prod sur le tapis : elle arrive debout (on voit sa pochette), se couche sous la presse,
// puis tombe dans la file d'attente. a : inclinaison (0 debout, 1 à plat), drop : chute au bout
export function tapisPose(x) {
  const flat = Math.max(0, Math.min(1, (x - 2.2) / 0.9));
  const out = Math.max(0, x - TAPIS.x1 + 0.35);
  return { a: 0.3 + 0.7 * flat * flat * (3 - 2 * flat), drop: out * out * 2.6 };
}

// ---------- passage machine ↔ page (p : 0 la page, 1 la machine)
// 'door' : la page pivote sur son bord gauche, comme une porte ; 'dive' : elle recule et s'efface, la
// caméra ressort du poste. Renvoie la transformation et l'opacité de la page.
export function pageLeaf(p, how) {
  if (p <= 0) return { t: '', o: 1 };
  if (how === 'door') return { t: `perspective(1500px) rotateY(${(82 * p).toFixed(2)}deg)`, o: Math.max(0, Math.min(1, (1 - p) / 0.3)) };
  const k = Math.min(1, p / 0.45);
  return { t: `perspective(1200px) translateZ(${(-520 * k).toFixed(1)}px) rotateX(${(5 * k).toFixed(2)}deg)`, o: 1 - k };
}
