// Scènes spéciales du studio 3D : de vraies scènes de clip écrites plan par plan. Ici, tout ce qui se
// calcule sans 3D : les instants (chaque chaîne qui casse, l'explosion, la chute…), les plans caméra
// (images clés lissées, déjà en mouvement à la seconde 0, jamais figés), les trajets et les obstacles de
// la prison (la caméra passe entre sans rien traverser), la marche du squelette et la vie qui repousse.
// Tout est déterministe : même réglage = même film. Le rendu est dans artifact/special3d.js.
import { w3dRng } from './world3d.js';

const spClamp = (v, a, b) => Math.max(a, Math.min(b, v));
const spLerp = (a, b, t) => a + (b - a) * t;
const spLen = (x, y, z) => Math.sqrt(x * x + y * y + z * z);

// ---------- images clés : position, cible, roulis, focale ; courbe d'Hermite (vitesse continue).
// k : tension de la clé (1 = la caméra passe en pleine vitesse, petit = elle se pose puis repart)
function spKeys(list) {
  const K = list.slice().sort((a, b) => a.t - b.t).map((k) => ({ t: k.t, v: [...k.p, ...k.l, k.roll || 0, k.fov || 50], k: k.k ?? 1, m: null }));
  for (let i = 0; i < K.length; i++) {
    const a = K[Math.max(0, i - 1)], b = K[Math.min(K.length - 1, i + 1)];
    const dt = Math.max(1e-6, b.t - a.t);
    K[i].m = K[i].v.map((_, c) => ((b.v[c] - a.v[c]) / dt) * K[i].k);
  }
  return K;
}
function spHerm(K, t) {
  const n = K.length;
  if (t <= K[0].t) return K[0].v.map((v, c) => v + K[0].m[c] * (t - K[0].t));
  if (t >= K[n - 1].t) return K[n - 1].v.map((v, c) => v + K[n - 1].m[c] * (t - K[n - 1].t));
  let i = 0;
  while (i < n - 2 && t > K[i + 1].t) i++;
  const a = K[i], b = K[i + 1], h = b.t - a.t, s = (t - a.t) / h;
  const s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  return a.v.map((v, c) => h00 * v + h10 * h * a.m[c] + h01 * b.v[c] + h11 * h * b.m[c]);
}
// caméra à l'épaule : un léger flottement vivant (jamais une image figée)
function spHand(t, amp, sd) {
  const f = (k) => Math.sin(t * (0.9 + k * 0.37) + sd * 1.7 + k * 2.1) * 0.6 + Math.sin(t * (2.3 + k * 0.53) + sd + k) * 0.4;
  return [f(1) * amp, f(2) * amp * 0.7, f(3) * amp];
}

// chute : accélère puis atteint sa vitesse limite (le corps qui tombe dans le vide)
export const W3D_FALL_V = 24;
export function w3dFall(s) { if (s <= 0) return 0; const tau = 1.6; return W3D_FALL_V * (s - tau * (1 - Math.exp(-s / tau))); }

// ---------- 1. L'enchaîné
// points d'attache sur le corps à genoux (bras écartés, tirés par les chaînes), poteau (angle autour de lui,
// 0 = devant), hauteur de l'anneau. L'ordre est celui du tour de la caméra.
export const W3D_CHAINS = [
  { at: 'mainD', b: [-0.78, 1.2, 0.05], a: -66, h: 2.5 },
  { at: 'piedD', b: [-0.12, 0.1, -0.55], a: -118, h: 0.5 },
  { at: 'taille', b: [0, 0.9, -0.16], a: -156, h: 1.6 },
  { at: 'cou', b: [0, 1.36, -0.04], a: 174, h: 3.3 },
  { at: 'piedG', b: [0.12, 0.1, -0.55], a: 122, h: 0.5 },
  { at: 'mainG', b: [0.78, 1.2, 0.05], a: 66, h: 2.5 },
];
export const W3D_PILLAR_R = 5.4;
function spChaines(dur, seed, camSeed, opt) {
  const rnd = w3dRng(seed * 13 + 5), rc = w3dRng(camSeed * 7 + 3);
  const mir = camSeed % 2 === 0 ? -1 : 1;  // « autre itinéraire » : le tour dans l'autre sens
  const list = (mir < 0 ? W3D_CHAINS.slice().reverse() : W3D_CHAINS).map((c, i) => {
    const b = (opt.b && opt.b[c.at]) || c.b;
    const a = ((c.a + (rnd() - 0.5) * 8) * Math.PI) / 180;
    const A = [Math.sin(a) * W3D_PILLAR_R, c.h + (rnd() - 0.5) * 0.3, Math.cos(a) * W3D_PILLAR_R];
    const L = spLen(A[0] - b[0], A[1] - b[1], A[2] - b[2]);
    const sag = L * (0.05 + rnd() * 0.03);
    const f = 0.42 + rnd() * 0.16;  // où elle casse (depuis le poteau)
    const P = [spLerp(A[0], b[0], f), spLerp(A[1], b[1], f) - Math.sin(Math.PI * f) * sag, spLerp(A[2], b[2], f)];
    return { i, at: c.at, a, A, B: b.slice(), L, sag, f, P };
  });
  const n = list.length, S = (0.5 * dur) / n;
  const M = [0, 1.15, 0];  // l'homme
  const keys = [];
  // juste avant 0 : la caméra arrive déjà en tournant (pas d'attente au début)
  const orbit = (ang, r, y, t, roll, fov = 58) => keys.push({ t, p: [Math.sin(ang) * r, y, Math.cos(ang) * r], l: [M[0], M[1] + 0.15, M[2]], roll, fov, k: 1 });
  orbit(list[0].a + mir * 0.9, 3.6, 1.9, -0.45 * S, 0.06 * mir, 62);
  list.forEach((c, i) => {
    c.tb = S * (i + 0.72);
    const d = [c.A[0] - c.B[0], c.A[1] - c.B[1], c.A[2] - c.B[2]];
    const dl = spLen(...d);
    d[0] /= dl; d[1] /= dl; d[2] /= dl;
    let nx = -d[2], nz = d[0];
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl; nz /= nl;
    // le côté d'où arrive la caméra : elle ne traverse jamais une chaîne encore entière
    const prev = keys[keys.length - 1].p;
    const sg = (prev[0] - c.P[0]) * nx + (prev[2] - c.P[2]) * nz >= 0 ? 1 : -1;
    const at = (o, al, dy) => [c.P[0] + nx * sg * o + d[0] * al, c.P[1] + dy, c.P[2] + nz * sg * o + d[2] * al];
    const look = [spLerp(c.P[0], M[0], 0.12), spLerp(c.P[1], M[1], 0.12), spLerp(c.P[2], M[2], 0.12)];
    const low = c.P[1] < 0.6 ? 0.35 : 0;  // chaînes des pieds : la caméra descend au ras du sol
    keys.push({ t: S * (i + 0.4), p: at(1.75, 0.45, -0.25 + low), l: look, roll: -0.05 * mir, fov: 40, k: 0.35 });
    keys.push({ t: S * (i + 0.9), p: at(1.2, -0.2, 0.05 + low * 0.6), l: look, roll: 0.03 * mir, fov: 35, k: 0.35 });
    if (i < n - 1) {  // le tour jusqu'à la chaîne suivante : rapide, autour de lui
      const a2 = list[i + 1].a;
      let da = a2 - c.a;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      orbit(c.a + da * 0.5, 2.9 + rc() * 0.6, i % 2 ? 2.4 : 0.9, S * (i + 1.15), (i % 2 ? 0.1 : -0.1) * mir, 60);
    }
  });
  const T0 = 0.5 * dur;
  const tl = { rise: T0 + 0.02 * dur, half: 0.565 * dur, stand: 0.625 * dur, crack: 0.6 * dur, blast: 0.68 * dur, end: dur };
  // il se relève : contre-plongée de face qui avance, puis recul pour l'explosion
  keys.push({ t: 0.53 * dur, p: [0.35 * mir, 0.35, 2.7], l: [0, 1.0, 0], roll: 0, fov: 48 });
  keys.push({ t: 0.6 * dur, p: [0.9 * mir, 0.28, 1.9], l: [0, 1.55, 0], roll: -0.04 * mir, fov: 44 });
  keys.push({ t: 0.655 * dur, p: [2.2 * mir, 1.6, 4.6], l: [0, 1.25, 0], roll: 0.02 * mir, fov: 52 });
  keys.push({ t: 0.69 * dur, p: [3.4 * mir, 2.8, 6.8], l: [0, 0.6, 0], roll: 0, fov: 58 });
  // la chute (la caméra tombe avec lui : les clés sont relatives à sa chute)
  keys.push({ t: 0.75 * dur, p: [0.8 * mir, 6.5, 1.6], l: [0, 0.4, 0], roll: 0.1 * mir, fov: 60 });
  keys.push({ t: 0.82 * dur, p: [4.2 * mir, 1.4, 0.4], l: [0, 0.9, 0], roll: 0.22 * mir, fov: 56 });
  keys.push({ t: 0.89 * dur, p: [1.4 * mir, -5.2, 2.2], l: [0, 1.1, 0], roll: -0.1 * mir, fov: 60 });
  keys.push({ t: 0.95 * dur, p: [-3.6 * mir, 0.4, -2.2], l: [0, 1.0, 0], roll: -0.18 * mir, fov: 54 });
  keys.push({ t: 1.02 * dur, p: [-4.8 * mir, 1.8, 1.4], l: [0, 1.0, 0], roll: -0.05 * mir, fov: 56 });
  const birds = [0.8, 0.93].map((u, k) => ({ t: u * dur, side: (k ? -1 : 1) * mir, y: 0.6 + rnd() * 1.4, n: 9 + Math.floor(rnd() * 6) }));
  return { name: 'chaines', dur, seed, mir, chains: list, tl, birds, keys: spKeys(keys), hand: 0.025 };
}
// déplacement de la chute (0 avant l'explosion)
export function w3dChainDrop(plan, t) { return w3dFall(t - plan.tl.blast - 0.08); }

// ---------- 2. Champ de fleurs
function spFleurs(dur, seed, camSeed) {
  const rc = w3dRng(camSeed * 11 + 1);
  const sp = 4.6, L = sp * dur;
  const sx = camSeed % 2 === 0 ? -1 : 1;
  const Z = (u) => -L * u;
  const key = (u, x, y, la, ly, roll, fov, k = 1) => ({ t: u * dur, p: [x * sx, y, Z(u)], l: [x * sx * 0.6, ly, Z(u) - la], roll: roll * sx, fov, k });
  const w = () => (rc() - 0.5) * 0.6;
  const keys = [
    key(-0.05, 0.6, 0.9, 7, 0.55, 0.04, 56),
    key(0.0, 0.8 + w(), 0.82, 7, 0.5, 0.06, 56),
    key(0.12, -1.3 + w(), 0.7, 7, 0.45, 0.12, 58),
    key(0.22, 1.1 + w(), 0.85, 6, 0.4, -0.1, 58),
    key(0.3, 0.2, 0.45, 3, 0.15, -0.02, 52),  // plonge sur les fleurs
    key(0.36, -0.2, 0.55, 5, 0.3, 0.05, 56),
    key(0.45, 0.4, 6.5, 10, 0.2, 0.03, 60),   // s'envole
    key(0.53, 2.2, 10.5, 9, 0, -0.06, 62),
    key(0.61, -1.8, 8.5, 9, 0.3, 0.08, 60),
    key(0.7, 0.3, 1.25, 7, 0.8, -0.1, 58),    // replonge au milieu des papillons
    key(0.8, 1.3 + w(), 0.8, 7, 0.5, 0.1, 58),
    key(0.9, -0.7 + w(), 0.95, 7, 0.6, -0.08, 58),
    key(1.0, 0.1, 3.2, 14, 2.6, 0, 60),
    key(1.06, 0, 4.4, 14, 3.4, 0, 60),
  ];
  const wave = { t: 0.47 * dur, x: 0, z: Z(0.58), v: 8.5 };
  return { name: 'fleurs', dur, seed, L, sx, wave, keys: spKeys(keys), hand: 0.03 };
}

// ---------- 3. Prison géante : un long hall de cellules sur des dizaines d'étages
export const W3D_PRISON = { W: 13, H: 46, tier: 4.2, walk: 2.4 };
function spPrisonPath(pl, z) {
  const { ph } = pl;
  const x = 4.6 * Math.sin(z * 0.043 + ph[0]) + 1.9 * Math.sin(z * 0.11 + ph[1]);
  const y = 15 + 8.5 * Math.sin(z * 0.029 + ph[2]) + 3 * Math.sin(z * 0.087 + ph[3]);
  return [x, spClamp(y, 3.2, 34)];
}
export function w3dPrisonAt(plan, z) { return spPrisonPath(plan, z); }
function spPrison(dur, seed, camSeed) {
  const rnd = w3dRng(seed * 17 + 9), rc = w3dRng(camSeed * 5 + 2);
  const P = W3D_PRISON;
  const sp = 8.5;
  const pl = { name: 'prison', dur, seed, sp, ph: [rc() * 6.28, rc() * 6.28, rc() * 6.28, rc() * 6.28], z0: -6 };
  const zEnd = pl.z0 - sp * (dur + 2) - 40;
  pl.len = -zEnd + 20;
  const lim = P.W - P.walk - 2.2;
  const path = (z) => spPrisonPath(pl, z);
  // grilles en travers du hall : une fente là où passe la caméra
  pl.gates = [];
  for (let z = pl.z0 - 26; z > zEnd; z -= 30 + rnd() * 14) { const [gx, gy] = path(z);
    const bands = [];
    for (let y = P.tier; y < P.H; y += P.tier) if (Math.abs(y - gy) > 2.4) bands.push(y);
    pl.gates.push({ z, gx, gy, gw: 1.75, bands });
  }
  // poutres : jamais à la hauteur de la caméra
  pl.beams = [];
  for (let z = pl.z0 - 12; z > zEnd; z -= 9 + rnd() * 8) {
    const [, py] = path(z);
    const ys = [];
    for (let y = 5; y < P.H - 2; y += 4.2 + rnd() * 3) if (Math.abs(y - py) > 3.4) ys.push(y);
    const pick = ys.filter(() => rnd() < 0.35);
    pl.beams.push(...pick.map((y) => ({ z, y })));
  }
  // chaînes qui pendent du plafond : beaucoup, certaines tout près du passage (sans le toucher)
  pl.chains = [];
  const near = (x, z, y0) => {
    for (let dz = -3; dz <= 3; dz += 0.5) {
      const [px, py] = path(z + dz);
      if (y0 > py + 1.6) continue;
      if (Math.hypot(px - x, dz) < 1.7) return true;
    }
    return false;
  };
  for (let z = pl.z0 + 10; z > zEnd; z -= 0.9 + rnd() * 1.6) {
    const [px] = path(z);
    const x = rnd() < 0.55 ? px + (rnd() < 0.5 ? -1 : 1) * (1.9 + rnd() * 3) : (rnd() * 2 - 1) * lim;
    if (Math.abs(x) > lim) continue;
    const y0 = rnd() < 0.3 ? 1 + rnd() * 6 : 6 + rnd() * 28;
    if (near(x, z, y0)) continue;
    pl.chains.push({ x, z, y0, ph: rnd() * 6.28, sw: 0.02 + rnd() * 0.04 });
  }
  pl.lights = [];
  for (let z = pl.z0 + 4; z > zEnd; z -= 18 + rnd() * 10) pl.lights.push({ z, x: (rnd() * 2 - 1) * 6, ph: rnd() * 6.28 });
  pl.hand = 0.02;
  return pl;
}
// la caméra de la prison : avance le long du trajet, regarde devant, s'incline dans les virages
function spPrisonCam(pl, t) {
  const z = pl.z0 - pl.sp * t;
  const [x, y] = spPrisonPath(pl, z);
  const [ax, ay] = spPrisonPath(pl, z - 7);
  const [bx] = spPrisonPath(pl, z - 2), [cx] = spPrisonPath(pl, z + 2);
  const curv = (bx - 2 * x + cx) / 4;
  return { x, y, z, lx: ax, ly: ay - 0.6, lz: z - 7, roll: spClamp(-curv * 2.2, -0.35, 0.35), fov: 64 };
}

// ---------- 4. Le squelette : il marche vers -z, la vie repousse derrière lui
export const W3D_SKEL_STRIDE = 1.56;  // mètres par cycle de marche (deux pas)
function spSquelette(dur, seed, camSeed) {
  const rc = w3dRng(camSeed * 3 + 7), rnd = w3dRng(seed * 23 + 1);
  const sx = camSeed % 2 === 0 ? -1 : 1;
  const v = 1.15, pre = 4;
  const tA = 0.5 * dur;  // il lève la main : la vie jaillit autour de lui
  const pl = { name: 'squelette', dur, seed, sx, v, pre, tA, A: 1.6 + rnd() * 0.8, k: 0.085 + rnd() * 0.02, ph: rnd() * 6.28, hand: 0.02 };
  // vitesse : ralentit pendant le geste
  const dt = 1 / 60, n = Math.ceil((dur + pre + 2) / dt) + 1;
  const Zs = new Float64Array(n);
  let z = 0;
  for (let i = 0; i < n; i++) {
    Zs[i] = z;
    const t = i * dt - pre;
    const slow = Math.exp(-(((t - tA - 1) / 1.1) ** 2));
    z -= v * (1 - 0.72 * slow) * dt;
  }
  pl.Zs = Zs; pl.dt = dt;
  pl.burst = { t: tA + 0.7, v: 7, max: 24 };
  const at = (t) => w3dSkelAt(pl, t);
  pl.burst.x = 0; pl.burst.z = 0;
  const pA = at(pl.burst.t);
  pl.burst.x = pA.x; pl.burst.z = pA.z;
  const key = (u, p, l, roll, fov, k = 1) => ({ t: u * dur, p: [p[0] * sx, p[1], p[2]], l: [l[0] * sx, l[1], l[2]], roll: roll * sx, fov, k });
  const j = () => (rc() - 0.5) * 0.4;
  const keys = [
    key(-0.06, [0.9, 0.55, -3.6], [0, 1.15, 0], 0, 40),
    key(0, [0.6 + j(), 0.5, -3.1], [0, 1.15, 0], 0.02, 40),
    key(0.13, [-0.9, 0.22, -1.7], [0, 0.35, 0.2], -0.04, 46),   // au ras des pieds sur les crânes
    key(0.24, [2.5, 0.45, 0.4 + j()], [0, 0.6, 0.8], 0.03, 44), // travelling latéral : l'herbe pousse derrière
    key(0.36, [7.5, 8.5, 5.5], [0, 0, 2.5], 0, 52),             // plongée : la trace verte dans la terre morte
    key(0.47, [-1.9, 0.3, -2.7], [0, 1.5, 0], -0.05, 38),       // contre-plongée de héros
    key(0.55, [-2.6, 0.9, -1.2], [0, 1.7, 0], -0.08, 42),       // il lève la main
    key(0.64, [-6.5, 3.6, -0.5], [0, 0.5, 0], 0.04, 54),        // l'onde de vie
    key(0.76, [0.75, 1.9, 1.7], [0, 1.0, -6], 0.02, 48),        // par-dessus l'épaule
    key(0.88, [2.1, 0.2, -4.2], [0, 1.0, 0], 0.05, 44),
    key(1.0, [6.5, 7.5, -10], [0, 1, 0], 0, 50),
    key(1.06, [7.5, 9, -12], [0, 1, 0], 0, 50),
  ];
  pl.keys = spKeys(keys);
  return pl;
}
// où est le squelette à l'instant t : position, cap, distance marchée (phase des pas), geste (0..1)
export function w3dSkelAt(pl, t) {
  const f = spClamp((t + pl.pre) / pl.dt, 0, pl.Zs.length - 1);
  const i = Math.floor(f), u = f - i, b = Math.min(pl.Zs.length - 1, i + 1);
  const z = spLerp(pl.Zs[i], pl.Zs[b], u);
  const x = pl.A * Math.sin(pl.k * z + pl.ph);
  const dxdz = pl.A * pl.k * Math.cos(pl.k * z + pl.ph);
  const act = Math.max(0, Math.min(1, (t - pl.tA) / 0.5)) * Math.max(0, Math.min(1, (pl.tA + 2.6 - t) / 0.6));
  return { x, z, dist: -z, head: Math.atan2(-dxdz, 1), act };  // head : rotation autour de y (0 = vers -z)
}
export function w3dSkelPathX(pl, z) { return pl.A * Math.sin(pl.k * z + pl.ph); }
// trace de vie : largeur derrière lui (m) selon la distance déjà parcourue depuis ce point
export const W3D_LIFE = { w0: 0.55, grow: 0.8, max: 5.5 };
export function w3dLifeR(pl, t) { const b = pl.burst; return t < b.t ? 0 : Math.min(b.max, (t - b.t) * b.v); }
// l'instant où le point (x, z) reprend vie (Infinity : jamais pendant le clip)
export function w3dSkelLife(pl, x, z) {
  let best = Infinity;
  const need = (Math.abs(x - w3dSkelPathX(pl, z)) - W3D_LIFE.w0) / W3D_LIFE.grow;  // distance qu'il doit avoir faite au-delà
  if (Math.abs(x - w3dSkelPathX(pl, z)) < W3D_LIFE.max) {
    const zt = z - Math.max(0, need);  // il doit être passé à zt (plus loin vers -z)
    const Z = pl.Zs;
    if (zt >= Z[Z.length - 1]) {
      let lo = 0, hi = Z.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (Z[m] > zt) lo = m; else hi = m; }
      const u = (Z[lo] - zt) / Math.max(1e-9, Z[lo] - Z[hi]);
      best = (lo + u) * pl.dt - pl.pre;
    }
  }
  const b = pl.burst, d = Math.hypot(x - b.x, z - b.z);
  if (d < b.max) best = Math.min(best, b.t + d / b.v);
  return best;
}

// ---------- entrée commune
export function w3dSpecialPlan(name, dur, seed = 1, camSeed = 1, opt = {}) {
  dur = Math.max(1, Number(dur) || 20);
  seed = (Number(seed) >>> 0) || 1; camSeed = (Number(camSeed) >>> 0) || 1;
  if (name === 'chaines') return spChaines(dur, seed, camSeed, opt);
  if (name === 'fleurs') return spFleurs(dur, seed, camSeed);
  if (name === 'prison') return spPrison(dur, seed, camSeed);
  return spSquelette(dur, seed, camSeed);
}
// la caméra à l'instant t : {x,y,z, lx,ly,lz, roll, fov}
export function w3dSpecialCam(plan, t) {
  let c;
  if (plan.name === 'prison') c = spPrisonCam(plan, t);
  else {
    const v = spHerm(plan.keys, t);
    c = { x: v[0], y: v[1], z: v[2], lx: v[3], ly: v[4], lz: v[5], roll: v[6], fov: spClamp(v[7], 20, 90) };
    if (plan.name === 'chaines') {
      const d = w3dChainDrop(plan, t);
      if (d === 0 && c.y < 2.3) {  // jamais dans son corps
        const r = Math.hypot(c.x, c.z), m = 1.35;
        if (r < m) { const k = m / Math.max(r, 1e-3); c.x = r > 1e-3 ? c.x * k : m; c.z *= r > 1e-3 ? k : 1; }
      }
      c.y -= d; c.ly -= d;
    }
    if (plan.name === 'squelette') { const s = w3dSkelAt(plan, t); c.x += s.x; c.z += s.z; c.lx += s.x; c.lz += s.z; }
  }
  const h = spHand(t, plan.hand || 0, plan.seed || 1);
  c.x += h[0]; c.y += h[1]; c.z += h[2];
  return c;
}
