// Scènes spéciales du studio 3D : de vraies scènes de clip écrites plan par plan. Ici, tout ce qui se
// calcule sans 3D : les instants (chaque chaîne qui casse, l'explosion, la chute…), les plans caméra
// (images clés lissées, déjà en mouvement à la seconde 0, jamais figés), les trajets et les obstacles de
// la prison (la caméra passe entre sans rien traverser), la marche du squelette et la vie qui repousse,
// la mer du naufrage (vagues, vague géante, tourbillon). La caméra ne passe jamais sous le sol ni dans un objet.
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
    const to = (f) => [spLerp(c.P[0], M[0], f), spLerp(c.P[1], M[1] + 0.1, f), spLerp(c.P[2], M[2], f)];
    keys.push({ t: S * (i + 0.76), p: at(1.3, 0.05, 0.05 + low * 0.7), l: to(0.14), roll: 0.03 * mir, fov: 38, k: 0.4 });
    // la chaîne vient de casser : le regard file jusqu'à lui, on voit ce que ça lui fait
    keys.push({ t: S * (i + 0.98), p: at(1.45, -0.3, 0.25 + low * 0.8), l: to(0.9), roll: 0.02 * mir, fov: 48, k: 0.6 });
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

// ---------- 5. Le naufrage : un voilier sur la mer, une vague géante, la tempête et les éclairs, il s'échoue sur
// des rochers et se casse, des queues de sirène autour, puis la caméra plonge dans un tourbillon sous l'eau.
// La mer est une fonction (même formule ici et dans le shader) : le bateau flotte dessus et la caméra ne la
// traverse qu'une fois, exprès, en plongeant dans le tourbillon.
export const W3D_SHIP = { L: 16, B: 4.6, deck: 2.1, mast: [[0, 14.5, 1.2], [0, 11.5, -4.6]], v: 5.6 };
export const W3D_SEA_BED = -34;
const spE = (x) => { x = spClamp(x, 0, 1); return x * x * (3 - 2 * x); };
function spStorm(pl, t) { const u = t / pl.dur; return spE((u - 0.1) / 0.2) * (1 - 0.8 * spE((u - 0.66) / 0.14)); }
export function w3dSeaAmp(pl, t) { return 0.22 + 0.95 * spStorm(pl, t); }
// la vague géante : sa crête (z), sa hauteur à l'instant t
export function w3dGiant(pl, t) { const g = pl.giant; return { z: g.z + g.c * (t - g.t), h: g.h * spE((t - g.t + 6) / 3) * (1 - spE((t - g.t - 4) / 3)), x: g.x }; }
export function w3dVortexD(pl, t) { const v = pl.vortex; return v.D * spE((t - v.t) / v.g); }
// hauteur de la mer en (x, z) à l'instant t
export function w3dSeaH(pl, x, z, t) {
  const A = w3dSeaAmp(pl, t);
  let h = 0;
  for (const w of pl.waves) h += w.a * Math.sin(w.k * (w.dx * x + w.dz * z) - w.w * t + w.ph);
  h *= A;
  const g = w3dGiant(pl, t);
  if (g.h > 1e-4) { const d = z - g.z; h += g.h * Math.exp(-((d / (d > 0 ? 5 : 13)) ** 2)) * Math.exp(-(((x - g.x) / 70) ** 2)); }
  const D = w3dVortexD(pl, t);
  if (D > 1e-4) { const v = pl.vortex; h -= D * Math.exp(-((x - v.x) ** 2 + (z - v.z) ** 2) / (v.r * v.r)); }
  return h;
}
// le même calcul en GLSL (les vagues sont écrites en dur dans le shader)
export function w3dSeaGLSL(pl) {
  const f = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(+v.toFixed(6)));
  const terms = pl.waves.map((w) => `${f(w.a)} * sin(${f(w.k)} * (${f(w.dx)} * p.x + ${f(w.dz)} * p.y) - ${f(w.w)} * t + ${f(w.ph)})`).join(' + ');
  return `uniform float uSeaA; uniform vec3 uGiant; uniform vec4 uVort;
float w3seaH(vec2 p, float t){
  float h = (${terms}) * uSeaA;
  float d = p.y - uGiant.x; float s = d > 0.0 ? 5.0 : 13.0;
  h += uGiant.y * exp(-(d / s) * (d / s)) * exp(-pow((p.x - uGiant.z) / 70.0, 2.0));
  vec2 q = p - uVort.xy; h -= uVort.z * exp(-dot(q, q) / (uVort.w * uVort.w));
  return h;
}`;
}
// le bateau : où il est (le centre), son cap et comment il tangue ; après le choc il est coincé sur le rocher
function spShipXZ(pl, t) {
  const tt = Math.min(t, pl.tC);
  const x = 1.2 * Math.sin(0.21 * tt + pl.ph) - 1.2 * Math.sin(pl.ph);
  const z = -W3D_SHIP.v * tt - (t > pl.tC ? 1.4 * (1 - Math.exp(-(t - pl.tC) * 3)) : 0);
  return [x, z];
}
// le point d'appui des plans caméra : le bateau jusqu'au choc, puis l'endroit du naufrage
export function w3dShipAnchor(pl, t) { const tt = Math.min(t, pl.tC); return [1.2 * Math.sin(0.21 * tt + pl.ph) - 1.2 * Math.sin(pl.ph), -W3D_SHIP.v * tt]; }
export function w3dShipAt(pl, t) {
  const S = W3D_SHIP, [x, z] = spShipXZ(pl, t);
  const tf = Math.min(t, pl.tC + 0.05);
  const hB = w3dSeaH(pl, x, z - S.L * 0.42, tf), hS = w3dSeaH(pl, x, z + S.L * 0.42, tf);
  const hP = w3dSeaH(pl, x - S.B * 0.5, z, tf), hR = w3dSeaH(pl, x + S.B * 0.5, z, tf), hC = w3dSeaH(pl, x, z, tf);
  const st = spStorm(pl, tf);
  let y = (hB + hS + hC * 2) / 4 - 0.25;
  let pitch = spClamp(Math.atan2(hB - hS, S.L * 0.84), -0.5, 0.5);  // > 0 : la proue se lève
  let roll = spClamp(Math.atan2(hP - hR, S.B) * 0.7 + st * 0.12 * Math.sin(t * 1.3 + pl.ph), -0.45, 0.45);
  const yaw = st * 0.08 * Math.sin(t * 0.37 + pl.ph * 2);
  // le choc : la proue monte sur le rocher, puis la coque se casse en deux (tB)
  let bow = null, stern = null;
  if (t > pl.tC) {
    const s = t - pl.tC, k = spE(s / 0.7);
    pitch = spLerp(pitch, 0.2, k); roll = spLerp(roll, 0.12, k); y = spLerp(y, y + 0.9, k);
    const b = spE((t - pl.tB) / 1.6), sink = spE((t - pl.tB) / 5);
    bow = { dy: 0.4 * b, pitch: 0.16 * b, roll: 0.1 * b, dz: -0.3 * b };
    stern = { dy: -2.4 * sink - 0.3 * b, pitch: -0.36 * b, roll: -0.3 * b, dz: 1.6 * b };
  }
  return { x, y, z, yaw, pitch, roll, bow, stern, broken: t > pl.tB };
}
// rochers : colonnes (x, z, rayon, hauteur au-dessus de l'eau)
function spNaufrage(dur, seed, camSeed) {
  const rnd = w3dRng(seed * 29 + 11), rc = w3dRng(camSeed * 13 + 5);
  const s = camSeed % 2 === 0 ? -1 : 1;
  const pl = { name: 'naufrage', dur, seed, s, ph: rnd() * 6.28, hand: 0.03 };
  pl.waves = [[0.55, 38, 0.15], [0.32, 21, -0.4], [0.2, 11, 0.7], [0.12, 6.5, -1.1]].map(([a, L, ang]) => {
    const k = (Math.PI * 2) / L, an = ang + (rnd() - 0.5) * 0.2;
    return { a, k, w: Math.sqrt(9.81 * k), dx: Math.sin(an), dz: Math.cos(an), ph: rnd() * 6.28 };
  });
  pl.tW = 0.2 * dur; pl.tL = 0.44 * dur; pl.tC = 0.56 * dur; pl.tB = pl.tC + 0.45; pl.tT = [0.62 * dur, 0.8 * dur]; pl.tV = 0.72 * dur; pl.tD = 0.82 * dur;
  const [gx, gz] = w3dShipAnchor(pl, pl.tW);
  pl.giant = { t: pl.tW, z: gz, x: gx, c: 9, h: 6.2 };
  const [ax, az] = w3dShipAnchor(pl, pl.tC);
  pl.wreck = [ax, az];
  pl.vortex = { x: ax + s * 17, z: az - 26, r: 7, D: 5, t: pl.tV, g: Math.min(2.5, 0.1 * dur) };
  const V = pl.vortex;
  // plans caméra, relatifs au point d'appui ; y absolu
  const keys = [];
  // les plans autour du bateau sont écrits à l'échelle 1 puis élargis (image verticale : on recule pour voir tout le voilier)
  const k = (u, p, l, roll, fov, kk = 1) => { const e = u < 0.78 ? pl.wide : 1, ey = u < 0.78 ? 1 + (pl.wide - 1) * 0.3 : 1;
    keys.push({ t: u * dur, p: [p[0] * s * e, p[1] * ey, p[2] * e], l: [l[0] * s, l[1], l[2]], roll: roll * s, fov, k: kk }); };
  const vx = (V.x - ax) * s, vz = V.z - az;
  const short = dur < 14;
  pl.wide = short ? 1.25 : 1.45;
  if (short) {  // extrait court : moins de plans, la caméra reste du même côté (jamais de traversée du bateau)
    k(-0.05, [10, 3.6, 4], [0, 3, -6], 0.02, 52);
    k(0, [9.5, 3.4, 1], [0, 3.5, -4], 0.03, 50);
    k(0.15, [9, 6, 10], [0, 5, -20], 0.04, 50);
    k(0.25, [6, 11, 15], [0, 7, -8], -0.05, 56);
    k(0.4, [12, 7, 2], [0, 6, 0], 0.05, 50);
    k(0.47, [11, 8, -4], [0, 11, 1], -0.06, 50);
    k(0.555, [13, 4.2, -8], [0, 2.5, -9], 0.05, 46);
    k(0.65, [17, 8, 4], [0, 2, -5], -0.03, 52);
    k(0.73, [20, 3.5, -2], [0, 1, -6], 0.04, 48);
  } else {
    k(-0.05, [19, 6.6, 9], [0, 5, -5], 0.02, 56);         // le voilier en entier au coucher du soleil
    k(0, [18, 6.2, 4], [0, 5, -4], 0.03, 55);
    k(0.07, [7, 2.9, -14], [0, 4.5, 0], -0.02, 46);       // la proue fend l'eau vers nous
    k(0.12, [8, 6, 5], [0, 5, -20], 0.04, 50);            // on file le long de la coque
    k(0.17, [3.5, 8.5, 17.5], [0, 6, -25], 0.02, 54);     // par-dessus la poupe : la vague se dresse devant
    k(0.21, [6, 11.5, 13], [0, 7, -8], -0.05, 56);        // le bateau grimpe la vague
    k(0.25, [-1, 10.5, 19], [0, 6, 0], 0.03, 54);
    k(0.3, [-12, 6.5, 4], [0, 4.5, 0], 0.06, 50);         // la tempête se lève
    k(0.35, [-9.5, 3.8, -9], [0, 8, 2], 0.08, 44);        // contre-plongée sur les voiles dans l'orage
    k(0.4, [-14, 9, -18], [0, 6, 0], 0.02, 52);           // trois-quarts face : il traverse les vagues
    k(0.44, [-10.5, 8, -6], [0, 11, 1], -0.06, 50);       // l'éclair frappe le grand mât
    k(0.48, [-3, 10, -18.5], [0, 5, 0], 0.03, 52);        // on passe devant la proue
    k(0.52, [9, 7, -6], [0, 3, -14], 0.04, 50);           // on découvre les rochers
    k(0.555, [13, 4.2, -8], [0, 2.5, -9], 0.05, 46);      // il fonce dessus
    k(0.6, [17, 9.5, 5], [0, 2, -5], -0.03, 52);          // le choc, la coque se casse
    k(0.66, [10, 4.5, 16], [0, 1.5, -3], 0.05, 50);       // l'épave, des queues de sirène autour
    k(0.72, [20, 3.5, 0], [0, 0.8, -6], -0.04, 48);
  }
  // le tourbillon se creuse : on s'en approche puis on plonge dedans
  k(0.795, [vx + 8, 8.5, vz + 13], [vx, -2, vz], 0.02, 54);
  k(0.84, short ? [vx + 3.6, 1.6, vz + 5.8] : [vx + 4, 3, vz + 6.5], [vx, -6, vz], 0.08, 58, short ? 0.6 : 1);
  const turns = short ? 1.2 : 2.3, a0 = Math.atan2(6.5, 4), deep = short ? -18 : -25;
  for (let i = 1; i <= 10; i++) {
    const q = i / 10, u = 0.84 + q * 0.22;
    const a = a0 + q * turns * Math.PI * 2, r = spLerp(4.4, 1.2, q), y = spLerp(1.0, deep, Math.pow(q, 0.85));
    const al = a + 0.9, rl = r * 1.1;
    k(u, [vx + Math.cos(a) * r, y, vz + Math.sin(a) * r], [vx + Math.cos(al) * rl, y - 3.5, vz + Math.sin(al) * rl], 0.3, 62 + q * 6, 1);
  }
  pl.keys = spKeys(keys);
  // le moment où la caméra passe sous l'eau
  pl.tX = Infinity;
  for (let t = pl.tD - 0.5; t < dur + 1; t += 0.01) { const c = spNfRaw(pl, t); if (c.y < w3dSeaH(pl, c.x, c.z, t) - 0.05) { pl.tX = t; break; } }
  // les rochers : le gros sous la proue, puis d'autres autour (jamais sur le passage du bateau ni de la caméra)
  const camPts = [];
  for (let t = -0.5; t <= dur + 0.5; t += 0.1) { const c = spNfRaw(pl, t); camPts.push(c); }
  pl.rocks = [{ x: ax + 0.3, z: az - 11.3, r: 3.6, h: 2.6, main: true }];
  const shipD = (x, z) => { let m = Infinity; for (let t = -1; t <= pl.tC + 2; t += 0.25) { const [sx, sz] = spShipXZ(pl, t); const dz = Math.max(0, Math.abs(z - sz) - W3D_SHIP.L / 2); m = Math.min(m, Math.hypot(x - sx, dz)); } return m; };
  const camOk = (o) => camPts.every((c) => c.y > o.h + 3 || Math.hypot(c.x - o.x, c.z - o.z) > o.r + 4.5);
  // et jamais un grand rocher entre la caméra et le bateau (on doit le voir s'écraser)
  const segD = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1, u = spClamp(((px - ax) * dx + (pz - az) * dz) / L, 0, 1); return Math.hypot(px - ax - dx * u, pz - az - dz * u); };
  const viewOk = (o) => camPts.every((c, i) => { const t = -0.5 + i * 0.1; if (t > pl.tD || o.h < 1.2) return true; const [sx, sz] = spShipXZ(pl, t); return segD(o.x, o.z, c.x, c.z, sx, sz) > o.r + 1.5 || Math.hypot(o.x - sx, o.z - sz) < o.r + 9; });
  for (let n = 0; n < 160 && pl.rocks.length < 16; n++) {
    const a = rnd() * 6.28, d = 8 + rnd() * 34;
    const o = { x: ax + Math.cos(a) * d, z: az - 11 + Math.sin(a) * d, r: 1.2 + rnd() * 3.3, h: rnd() < 0.3 ? 4 + rnd() * 5 : 0.4 + rnd() * 2.6 };
    if (shipD(o.x, o.z) < o.r + 4.5) continue;
    if (Math.hypot(o.x - V.x, o.z - V.z) < o.r * 1.3 + 18) continue;
    if (pl.rocks.some((p) => Math.hypot(p.x - o.x, p.z - o.z) < p.r + o.r + 1)) continue;
    if (!camOk(o) || !viewOk(o)) continue;
    pl.rocks.push(o);
  }
  // queues de sirène autour de l'épave
  pl.tails = [];
  for (let n = 0; n < 200 && pl.tails.length < 11; n++) {
    const t = spLerp(pl.tT[0], pl.tT[1], rnd()), a = rnd() * 6.28, d = 7 + rnd() * 17;
    const o = { t, x: ax + Math.cos(a) * d, z: az - 6 + Math.sin(a) * d, head: rnd() * 6.28, len: 1.7 + rnd() * 0.6, sc: 0.9 + rnd() * 0.3 };
    if (pl.rocks.some((p) => Math.hypot(p.x - o.x, p.z - o.z) < p.r + 2.6)) continue;
    if (shipD(o.x, o.z) < 5.5 || Math.hypot(o.x - V.x, o.z - V.z) < 10) continue;
    if (pl.tails.some((p) => Math.abs(p.t - t) < 0.5 && Math.hypot(p.x - o.x, p.z - o.z) < 6)) continue;
    let ok = true;
    for (let tt = t - 0.2; tt < t + o.len + 0.2; tt += 0.1) { const c = spNfRaw(pl, tt); if (Math.hypot(c.x - o.x, c.y - 1, c.z - o.z) < 5) { ok = false; break; } }
    if (ok) pl.tails.push(o);
  }
  pl.tails.sort((a, b) => a.t - b.t);
  // silhouettes de sirènes sous l'eau : elles tournent autour du tourbillon
  pl.mermaids = Array.from({ length: 11 }, (_, i) => ({ r: 6 + rnd() * 6, y: -4 - rnd() * 21, w: (0.45 + rnd() * 0.35) * (i % 3 === 2 ? -1 : 1), ph: rnd() * 6.28, bob: rnd() * 6.28, sc: 0.95 + rnd() * 0.4 }));
  // éclairs : beaucoup pendant la tempête, et celui qui casse le mât
  pl.bolts = [];
  for (let t = 0.26 * dur + rnd(); t < 0.68 * dur; t += 1.1 + rnd() * 1.5) {
    if (Math.abs(t - pl.tL) < 0.6) continue;
    const a = rnd() * 6.28, d = 45 + rnd() * 90, [sx, sz] = spShipXZ(pl, t);
    pl.bolts.push({ t, x: sx + Math.cos(a) * d, z: sz + Math.sin(a) * d - 30, sd: Math.floor(rnd() * 4) });
  }
  pl.bolts.push({ t: pl.tL, mast: true, sd: 0 });
  pl.bolts.sort((a, b) => a.t - b.t);
  return pl;
}
// la caméra brute (images clés + point d'appui), avant les garde-fous
function spNfRaw(pl, t) {
  const v = spHerm(pl.keys, t), [ax, az] = w3dShipAnchor(pl, t);
  return { x: v[0] + ax, y: v[1], z: v[2] + az, lx: v[3] + ax, ly: v[4], lz: v[5] + az, roll: v[6], fov: spClamp(v[7], 20, 90) };
}

// le sol du squelette (même formule que le terrain dessiné) : la caméra reste toujours au-dessus
const spVN3 = (x, y, z, sd = 0) => {
  const hh = (i, j, k) => { const n = Math.sin(i * 127.1 + j * 311.7 + k * 74.7 + sd * 19.19) * 43758.5453; return n - Math.floor(n); };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), f = (q) => q * q * (3 - 2 * q);
  const fx = f(x - xi), fy = f(y - yi), fz = f(z - zi);
  return spLerp(spLerp(spLerp(hh(xi, yi, zi), hh(xi + 1, yi, zi), fx), spLerp(hh(xi, yi + 1, zi), hh(xi + 1, yi + 1, zi), fx), fy),
    spLerp(spLerp(hh(xi, yi, zi + 1), hh(xi + 1, yi, zi + 1), fx), spLerp(hh(xi, yi + 1, zi + 1), hh(xi + 1, yi + 1, zi + 1), fx), fy), fz);
};
export function w3dSkelGround(pl, x, z) {
  const d = Math.abs(x - w3dSkelPathX(pl, z)), far = spE((d - 2) / 8);
  return (spVN3(x * 0.08, 0, z * 0.08, 4) - 0.5) * 3.2 * far + far * Math.max(0, d - 25) * 0.08;
}

// ---------- 6. Les yeux : quelqu'un d'impossible à reconnaître avance dans le noir malgré les chaînes qui le
// retiennent (scellées loin derrière lui, au sol et dans le noir au-dessus). Parfois une chaîne s'illumine de la
// couleur des yeux et tire d'un coup sur une partie de son corps : il est arraché en arrière, il reprend la chaîne,
// tire de son côté et repart. Des dizaines d'yeux qui brillent dans le noir s'ouvrent et le suivent.
export const W3D_EYES = { r0: 5.6, r1: 14, drift: 0.4 };
const spCapsD = (p, a, b) => {  // distance d'un point à un segment
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], L2 = bx * bx + by * by + bz * bz || 1e-9;
  const t = spClamp(((p[0] - a[0]) * bx + (p[1] - a[1]) * by + (p[2] - a[2]) * bz) / L2, 0, 1);
  return [spLen(p[0] - a[0] - bx * t, p[1] - a[1] - by * t, p[2] - a[2] - bz * t), t];
};
// les points d'attache sur lui quand il marche (repère du marcheur : +z devant, +x sa gauche)
export const W3D_REG_ATT = {
  piedG: [0.1, 0.14, 0], piedD: [-0.1, 0.14, 0], taille: [0, 1.02, -0.13], mainG: [0.25, 0.98, 0.06], mainD: [-0.25, 0.98, 0.06],
  cou: [0, 1.57, 0.09], epauleG: [0.19, 1.5, 0.08], epauleD: [-0.19, 1.5, 0.08], dos: [0, 1.44, -0.02],
};
// les chaînes : où elles sont scellées (derrière lui, au sol ou très haut dans le noir)
const W3D_REG_CH = [
  { at: 'piedG', x: [0.5, 1.8], y: [0.05, 0.05], z: [15, 21] },
  { at: 'piedD', x: [-1.8, -0.5], y: [0.05, 0.05], z: [15, 21] },
  { at: 'taille', x: [-0.6, 0.6], y: [0.05, 0.05], z: [19, 24] },
  { at: 'mainG', x: [3.2, 4.4], y: [0.05, 0.05], z: [13, 18] },
  { at: 'mainD', x: [-4.4, -3.2], y: [0.05, 0.05], z: [13, 18] },
  { at: 'cou', x: [-0.8, 0.8], y: [10, 13], z: [17, 22] },
  { at: 'epauleG', x: [3.5, 4.8], y: [8, 11], z: [12, 16] },
  { at: 'epauleD', x: [-4.8, -3.5], y: [8, 11], z: [12, 16] },
  { at: 'dos', x: [-0.5, 0.5], y: [12, 15], z: [24, 28] },
];
export const W3D_REG_PULL = { pre: 0.35, yank: 0.2, hold: 0.55, haul: 0.75, fade: 1.7 };
function spRegard(dur, seed, camSeed) {
  const rnd = w3dRng(seed * 17 + 3), rc = w3dRng(camSeed * 11 + 5);
  const mir = camSeed % 2 === 0 ? -1 : 1;
  // les chaînes (z vers l'arrière : la scène commence à z = 0, il marche vers +z)
  const chains = W3D_REG_CH.map((c, i) => {
    const r = (a) => a[0] + (a[1] - a[0]) * rnd();
    return { i, at: c.at, A: [r(c.x), r(c.y), -r(c.z)], up: c.y[0] > 1, sag: 0.6 + rnd() * 0.5 };
  });
  // les à-coups : une chaîne s'allume et tire ; jamais deux fois de suite la même
  const pulls = [];
  const order = [3, 0, 5, 4, 2, 6, 1, 7, 8];
  const rot = Math.floor(rnd() * order.length);
  let tp = Math.min(1.7, 0.2 * dur) + rnd() * 0.3, k = 0;
  while (tp < dur - 1.4) {
    const ci = order[(k + rot) % order.length];
    pulls.push({ t: tp, chain: ci, at: chains[ci].at, k: 0.75 + rnd() * 0.25 });
    tp += 2.4 + rnd() * 1.1; k++;
  }
  // la marche : lente, il recule d'un coup à chaque à-coup puis repart
  const P = W3D_REG_PULL, v0 = 0.8, pre = 2.5, dt = 1 / 60, n = Math.ceil((dur + pre + 3) / dt) + 1;
  const Zs = new Float64Array(n), Ph = new Float64Array(n), Zc = new Float64Array(n);
  let z = 0, ph = 0;
  for (let i = 0; i < n; i++) {
    Zs[i] = z; Ph[i] = ph;
    const t = i * dt - pre;
    let m = 1, back = 0;
    for (const p of pulls) {
      const u = t - p.t;
      if (u < -0.1 || u > P.fade + 0.5) continue;
      const big = /pied|taille|cou|dos/.test(p.at) ? 1 : 0.6;
      if (u >= 0 && u < P.yank) back += ((0.55 * big * p.k) / P.yank) * 1.5 * Math.sin((u / P.yank) * Math.PI) ** 2 * 1.33;
      m = Math.min(m, 1 - 0.95 * Math.exp(-(((u - 0.55) / 0.55) ** 2)));
    }
    const v = v0 * m;
    z += (v - back) * dt;
    ph += v * dt;
  }
  // la caméra suit une marche lissée (pas les à-coups)
  const w = Math.round(0.12 / dt);  // presque collée : au moment de l’à-coup, la caméra encaisse avec lui
  for (let i = 0; i < n; i++) {
    let s = 0, c = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) { s += Zs[j]; c++; }
    Zc[i] = s / c;
  }
  const pl = { name: 'regard', dur, seed, mir, chains, pulls, Zs, Ph, Zc, dt, pre, hand: 0.022 };
  // ---- la caméra (repère du marcheur lissé : +z devant lui)
  const shots = {
    face: [[0.45, 0.42, 3.1], [0, 1.4, 0], 34, 0.02],       // contre-plongée de face, il vient vers nous
    serre: [[0.25, 1.35, 1.55], [0, 1.5, 0], 28, -0.01],     // la capuche, au plus près
    cote: [[2.5, 1.05, 0.7], [0, 1.0, 0.3], 40, 0.03],       // travelling latéral
    pieds: [[1.5, 0.34, 1.0], [0, 0.3, 0], 38, -0.04],   // au ras du sol, les pas lourds
    revers: [[0.45, 1.2, 2.7], [0, 0.95, -3.5], 42, 0.02],      // devant lui, on regarde en arrière : les chaînes qui partent dans le noir
    grue: [[1.0, 6.5, 2.6], [0, 0.5, -1.2], 50, 0],          // très haut : les chaînes en éventail derrière lui, les yeux tout autour
    large: [[4.6, 2.4, 4.2], [0, 1.1, -0.5], 50, -0.03],
    bas: [[1.8, 0.5, 2.0], [0, 1.3, 0], 30, 0.04],           // contre-plongée de trois quarts
  };
  const keys = [];
  const put = (t, p, l, fov, roll = 0, kk = 1, sx = mir) => keys.push({ t, p: [p[0] * sx, p[1], p[2]], l: [l[0] * sx, l[1], l[2]], fov, roll: roll * sx, k: kk });
  const shot = (t, name, kk = 1) => { const s = shots[name]; put(t, s[0], s[1], s[2], s[3], kk); };
  const close = (t, at, ph) => {  // gros plan sur la partie tirée (du côté de la chaîne) : avant, pendant l'à-coup, quand il la reprend
    const a = W3D_REG_ATT[at], sd = a[0] > 0.05 ? 1 : a[0] < -0.05 ? -1 : mir, lo = a[1] < 0.5;
    const up = /cou|dos|epaule/.test(at), back = [0, up ? 0.18 : 0, up ? 0.06 : 0][ph];  // la caméra encaisse le recul avec lui ; le haut du corps part en plus en arrière
    const p = [a[0] + sd * (lo ? 1.35 : 1.25) * [1, 1.15, 1.1][ph], Math.max(0.36, a[1] + (lo ? 0.22 : 0.15)), a[2] + [1.05, 0.55, 0.35][ph]];
    const l = [a[0] * 0.6, a[1] + (lo ? 0.12 : -0.08), a[2] - 0.04 - back];  // le cadre est étroit (vertical) : on vise la partie tirée
    put(t, p, l, [42, 48, 48][ph], sd * mir * [0.03, -0.05, -0.03][ph], 0.6, 1);
  };
  const flow = ['cote', 'revers', 'face', 'grue', 'pieds', 'bas', 'serre', 'large'];
  let fi = Math.floor(rc() * 3);
  put(-Math.min(0.06, 1.2 / dur) * dur, [1.3, 0.4, 3.4], [0, 1.4, 0], 36, 0.03);  // il vient vers nous : on glisse devant lui
  put(Math.min(0.12 * dur, 1.1), [0.15, 0.6, 2.5], [0, 1.45, 0], 32, 0.01, 0.8);
  let last = Math.min(0.12 * dur, 1.1);
  const endT = 0.84 * dur;
  const free = (t0, t1) => {  // plans « de respiration » entre deux à-coups
    const gap = t1 - t0, m = gap > 3.6 ? 2 : gap > 1.5 ? 1 : 0;
    for (let j = 1; j <= m; j++) shot(t0 + (gap * j) / (m + 1), flow[fi++ % flow.length]);
  };
  pulls.forEach((p, i) => {
    if (p.t > endT - 0.6) return;
    const cl = i % 3 !== 2;  // deux à-coups sur trois en gros plan, le troisième en plan large
    const t0 = p.t - 0.25, t1 = p.t + 1.0;
    if (t0 - last < 0.6) return;
    free(last, t0);
    if (cl) { close(t0, p.at, 0); close(p.t + 0.3, p.at, 1); close(t1, p.at, 2); } else { shot(t0, 'large', 0.8); shot(t1, 'cote', 0.8); }
    last = t1;
  });
  free(last, endT);
  // la fin : les yeux se tournent vers nous, on recule devant lui et on s'élève
  put(endT, [0.8, 1.5, 3.6], [0, 1.45, 0], 40, 0.0, 0.8);
  put(0.93 * dur, [1.2, 2.4, 6.0], [0, 1.4, 0], 46, -0.02);
  put(1.05 * dur, [1.8, 4.2, 10.5], [0, 1.2, 0], 52, 0);
  keys.sort((a, b) => a.t - b.t);
  for (let i = 1; i < keys.length; i++) if (keys[i].t - keys[i - 1].t < 0.4) keys.splice(i--, 1);
  pl.keys = spKeys(keys);
  // ---- les yeux : une voûte de part et d'autre de son chemin, qui glisse avec lui
  const zEnd = w3dRegardAt(pl, dur).z, zf = (1 - W3D_EYES.drift) * zEnd;
  const zMin = -10, zMax = zf + 16, nE = Math.round(spClamp((zMax - zMin) * 2.6, 70, 150));
  const eyes = [];
  const chainSegs = (t) => chains.map((c) => { const wz = w3dRegardAt(pl, t).z, a = W3D_REG_ATT[c.at]; return [c.A, [a[0], a[1], a[2] + wz]]; });
  const segs = [0, 0.5 * dur, dur].map((t) => [t, chainSegs(t)]);
  for (let tries = 0; eyes.length < nE && tries < 6000; tries++) {
    const sd = rnd() < 0.5 ? -1 : 1, r = W3D_EYES.r0 + (W3D_EYES.r1 - W3D_EYES.r0) * Math.sqrt(rnd());
    const up = rnd() ** 1.7, ang = up * 1.0;  // de côté, jusqu'au-dessus de lui
    const x = sd * Math.cos(ang) * r, y = 0.45 + Math.sin(ang) * r * 0.72, s = 0.24 + (r - W3D_EYES.r0) * 0.045 + rnd() * 0.28;
    const p = [x, y, zMin + (zMax - zMin) * rnd()];
    if (eyes.some((e) => spLen(e.p[0] - p[0], e.p[1] - p[1], e.p[2] - p[2]) < (e.s + s) * 2.2)) continue;  // chaque œil a sa peau autour
    const at = (t) => [p[0], p[1], p[2] + W3D_EYES.drift * w3dRegardAt(pl, t).zc];
    if (segs.some(([t, ss]) => ss.some(([a, b]) => spCapsD(at(t), a, b)[0] < s * 1.6 + 0.5))) continue;
    eyes.push({ p, s, ph: rnd() * 100, every: 2.2 + rnd() * 4.5, look: rnd(), stg: (0.03 + 0.2 * rnd() ** 1.3) * dur, reach: 9 + rnd() * 6, close: (0.92 + 0.06 * rnd()) * dur });
  }
  // chacun s'ouvre quand il arrive près de lui (les plus proches du départ d'abord)
  eyes.sort((a, b) => Math.abs(a.p[2] - 1.5) - Math.abs(b.p[2] - 1.5));
  eyes.forEach((e, i) => {
    let tA = null;
    for (let t = -1; t <= dur; t += 0.1) if (e.p[2] - (1 - W3D_EYES.drift) * w3dRegardAt(pl, t).zc < e.reach) { tA = t; break; }
    if (i < 8) e.open = i * 0.12 - 0.3;
    else if (tA === null) e.open = 0.55 * dur + e.stg;  // loin devant : ils s'ouvrent tard, dans le noir
    else if (tA <= -1) e.open = e.stg;
    else e.open = tA + (e.ph % 1) * 0.8;
  });
  eyes.sort((x, y) => x.open - y.open);
  pl.eyes = eyes;
  pl.tl = { blink: 0.5 * dur, near: 0.56 * dur, look: 0.74 * dur, end: dur };
  return pl;
}
// où il est à l'instant t : z (avec les à-coups), zc (lissé, pour la caméra), ph (distance des pas), v (vitesse)
export function w3dRegardAt(pl, t) {
  const f = spClamp((t + pl.pre) / pl.dt, 0, pl.Zs.length - 1);
  const i = Math.floor(f), u = f - i, b = Math.min(pl.Zs.length - 1, i + 1);
  return { z: spLerp(pl.Zs[i], pl.Zs[b], u), zc: spLerp(pl.Zc[i], pl.Zc[b], u), ph: spLerp(pl.Ph[i], pl.Ph[b], u), v: (pl.Zs[b] - pl.Zs[i]) / pl.dt };
}
// un à-coup à l'instant t : lueur (0..1, l'onde part du bout de la chaîne et arrive sur lui), arraché (0..1), il reprend (0..1)
export function w3dRegardPull(pl, p, t) {
  const P = W3D_REG_PULL, u = t - p.t;
  const sm = (x) => { x = spClamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const wave = spClamp((u + P.pre) / P.pre, 0, 1);
  const glow = u < -P.pre ? 0 : u < 0.25 ? wave : Math.max(0, 1 - (u - 0.25) / (P.fade - 0.25)) ** 1.4;
  const yank = u < 0 ? 0 : u < P.yank ? 1 - (1 - u / P.yank) ** 3 : 1 - sm((u - P.hold) / P.haul);
  const haul = u < P.hold - 0.1 ? 0 : Math.sin(Math.PI * spClamp((u - P.hold + 0.1) / (P.haul + 0.5), 0, 1));
  return { glow, wave, yank: yank * p.k, haul: haul * p.k, u };
}
// la tension d'une chaîne (0 : elle pend un peu, 1 : tendue d'un coup)
export function w3dRegardTaut(pl, ci, t) {
  let k = 0.25;
  for (const p of pl.pulls) if (p.chain === ci) { const r = w3dRegardPull(pl, p, t); k = Math.max(k, r.glow * 0.8, r.yank, r.haul); }
  return k;
}
// position d'un œil (la voûte glisse avec lui, et se resserre à la fin)
export function w3dEyePos(pl, e, t) {
  const n = w3dEyeNear(pl, t);
  return [e.p[0] * n, e.p[1] * (0.85 + 0.15 * n), e.p[2] + W3D_EYES.drift * w3dRegardAt(pl, t).zc];
}
// les yeux à l'instant t : ouverture (0..1)
export function w3dEyeOpen(pl, e, t) {
  const op = spClamp((t - e.open) / 0.35, 0, 1) * (1 - spClamp((t - e.close) / 0.3, 0, 1));
  if (op <= 0) return 0;
  const bl = (u) => { const d = Math.abs(u); return d < 0.13 ? 1 - Math.cos((d / 0.13) * Math.PI * 0.5) : 1; };
  const own = bl(((t + e.ph) % e.every) - e.every / 2);
  const all = Math.abs(t - pl.tl.blink) < 0.3 ? 1 - Math.sin(spClamp((t - pl.tl.blink + 0.3) / 0.6, 0, 1) * Math.PI) : 1;
  return op * Math.min(own, all);
}
export function w3dEyeNear(pl, t) { return 1 - 0.16 * spClamp((t - pl.tl.near) / (0.34 * pl.dur), 0, 1) ** 1.5; }
// ce que la caméra ne doit pas traverser : lui et ses chaînes
function spRegardCaps(pl, t) {
  const w = w3dRegardAt(pl, t);
  const caps = [{ a: [0, 0.25, w.z], b: [0, 1.6, w.z], r: 0.55 }];
  for (const c of pl.chains) { const a = W3D_REG_ATT[c.at]; caps.push({ a: [a[0], a[1], a[2] + w.z - 0.25], b: c.A, r: 0.32 }); }
  return caps;
}

// ---------- 7. La reine : une reine d'échecs dans le noir ; une main vient la toucher du bout de l'index.
// Au contact, les deux brillent de plus en plus fort, se fissurent et explosent en supernova (couleur au choix).
export const W3D_QUEEN_H = 1.0;
function spReine(dur, seed, camSeed) {
  const rc = w3dRng(camSeed * 5 + 9);
  const mir = camSeed % 2 === 0 ? -1 : 1;
  const ah = (0.35 + rc() * 0.3) * mir;  // d'où vient la main (angle autour de la reine)
  const F = [Math.sin(ah) * 0.052, 0.973, Math.cos(ah) * 0.052];  // le bout de l'index touche la boule de la couronne
  // l'histoire (approche, contact, fissures, explosion) dure au plus 24 s ; sur un long extrait, c'est l'espace après la supernova qui dure
  const D = Math.min(dur, 24);
  const tl = { enter: 0.08 * D, touch: 0.42 * D, crack: 0.55 * D, boom: 0.7 * D, end: dur };
  const keys = [];
  const kt = (u) => (u <= 0.7 ? u * D : tl.boom + ((u - 0.7) / 0.3) * (dur - tl.boom));
  const at = (u, da, r, y, l, fov, k = 1, roll = 0) => { const a = ah + mir * da; keys.push({ t: kt(u), p: [Math.sin(a) * r, y, Math.cos(a) * r], l, fov, k, roll: roll * mir }); };
  const Q = [0, 0.55, 0], top = [0, 0.95, 0];
  at(-0.05, 2.6, 2.8, 0.35, [0, 0.55, 0], 36);
  at(0.12, 1.75, 2.0, 0.55, Q, 34, 0.8, 0.03);
  at(0.25, 0.75, 2.6, 1.7, [F[0] * 4, 0.85, F[2] * 4], 40, 0.8);
  at(0.35, 1.5, 1.1, 1.05, [F[0] * 2, 0.98, F[2] * 2], 30, 0.6);
  at(0.43, 1.62, 0.82, 1.0, [F[0], 0.99, F[2]], 26, 0.4, 0.02);
  at(0.5, 2.2, 1.25, 1.2, top, 32, 0.6);
  at(0.6, 3.0, 1.55, 0.45, [0, 0.7, 0], 36, 0.8, -0.04);
  at(0.68, 3.5, 1.05, 0.85, Q, 32, 0.7);
  at(0.73, 3.75, 3.4, 1.4, Q, 50, 1);
  at(0.84, 4.25, 6.0, 2.2, [0, 1.0, 0], 56);
  at(1.04, 4.9, 8.0, 3.0, [0, 1.2, 0], 58);
  return { name: 'reine', dur, seed, mir, ah, F, tl, keys: spKeys(keys), hand: 0.012 };
}
// la main : bout de l'index f, direction du doigt d (vers la reine), approche 0..1 ; après le contact elle ne bouge presque plus
export function w3dQueenHand(pl, t) {
  const u = spClamp((t - pl.tl.enter) / (pl.tl.touch - pl.tl.enter), 0, 1);
  const k = 1 - (1 - u) ** 3;
  const back = (1 - k) * 2.8;
  const dx = Math.sin(pl.ah), dz = Math.cos(pl.ah);
  const d = [-dx * 0.94, -0.33, -dz * 0.94];
  return { f: [pl.F[0] - d[0] * back, pl.F[1] - d[1] * back, pl.F[2] - d[2] * back], d, k, touch: t >= pl.tl.touch };
}
// le bras (pour que la caméra ne passe pas dedans) : du poignet au coude
function spQueenArm(pl, t) {
  const h = w3dQueenHand(pl, t);
  const w = [h.f[0] - h.d[0] * 0.95, h.f[1] - h.d[1] * 0.95, h.f[2] - h.d[2] * 0.95];
  return [h.f, [w[0] - h.d[0] * 3.2, w[1] - h.d[1] * 2.4 + 0.4, w[2] - h.d[2] * 3.2]];
}

// ---------- garde-fous de la caméra : jamais sous le sol (ou sous la mer avant la plongée), jamais dans un objet
// le plus bas où elle peut être en (x, z) à l'instant t
export function w3dSpecialFloor(pl, x, z, t) {
  if (pl.name === 'fleurs') return 0.32;
  if (pl.name === 'prison') return 1.2;
  if (pl.name === 'chaines') return w3dChainDrop(pl, t) === 0 && Math.hypot(x, z) < 7.9 ? 0.2 : -Infinity;
  if (pl.name === 'squelette') {
    let g = w3dSkelGround(pl, x, z);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; g = Math.max(g, w3dSkelGround(pl, x + Math.cos(a) * 0.9, z + Math.sin(a) * 0.9)); }
    return g + 0.24;
  }
  if (pl.name === 'regard') return 0.3;
  if (pl.name === 'reine') return 0.1;
  if (pl.name === 'naufrage') {
    if (t >= pl.tX) return W3D_SEA_BED + 2;
    const m = spClamp((pl.tX - t) / 0.5, 0, 1);  // juste avant la plongée, la marge s'efface (on entre dans l'eau sans à-coup)
    let g = -Infinity;
    for (const dt of [-0.2, 0, 0.2]) for (const [dx, dz] of [[0, 0], [0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]]) g = Math.max(g, w3dSeaH(pl, x + dx * m, z + dz * m, t + dt * m));
    return g + 0.9 * m;
  }
  return -Infinity;
}
// pousse le point p {x, y, z} hors du sol et des objets (renvoie p)
export function w3dSpecialKeep(pl, t, p) {
  p.y = Math.max(p.y, w3dSpecialFloor(pl, p.x, p.z, t));
  if (pl.name === 'regard' || pl.name === 'reine') {
    const caps = pl.name === 'regard' ? spRegardCaps(pl, t) : t < pl.tl.boom ? [{ a: spQueenArm(pl, t)[0], b: spQueenArm(pl, t)[1], r: 0.4 }, { a: [0, 0, 0], b: [0, 1.0, 0], r: 0.42 }] : [];
    for (let it = 0; it < 2; it++) for (const c of caps) {
      const q = [p.x, p.y, p.z], [d, s] = spCapsD(q, c.a, c.b);
      if (d >= c.r) continue;
      const cx = c.a[0] + (c.b[0] - c.a[0]) * s, cy = c.a[1] + (c.b[1] - c.a[1]) * s, cz = c.a[2] + (c.b[2] - c.a[2]) * s;
      let nx = p.x - cx, ny = p.y - cy, nz = p.z - cz;
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-6) { nx = 0; ny = 1; nz = 0; } else { nx /= l; ny /= l; nz /= l; }
      p.x = cx + nx * c.r; p.y = Math.max(cy + ny * c.r, w3dSpecialFloor(pl, p.x, p.z, t)); p.z = cz + nz * c.r;
    }
    for (const bl of pl.balls || []) {
      const dx = p.x - bl.c[0], dy = p.y - bl.c[1], dz = p.z - bl.c[2], d = Math.hypot(dx, dy, dz);
      if (d < bl.r) { const k = bl.r / Math.max(d, 1e-6); p.x = bl.c[0] + dx * k; p.y = bl.c[1] + dy * k; p.z = bl.c[2] + dz * k; }
    }
    return p;
  }
  if (pl.name !== 'naufrage') return p;
  if (t >= pl.tX) p.y = Math.min(p.y, w3dSeaH(pl, p.x, p.z, t) - 0.7 * spClamp((t - pl.tX) / 0.5, 0.08, 1));  // une fois sous l'eau, on y reste
  // le bateau (coque, mâts, voiles) : une boîte autour de lui
  const sh = w3dShipAt(pl, t), bx = 3.6, bz = sh.broken ? 12 : 9.8, top = sh.y + 16.5;
  const cy = Math.cos(sh.yaw), sy = Math.sin(sh.yaw);
  const dx = p.x - sh.x, dz = p.z - sh.z - (sh.broken ? 1 : 0);
  const lx = dx * cy - dz * sy, lz = dx * sy + dz * cy;
  if (Math.abs(lx) < bx && Math.abs(lz) < bz && p.y < top && p.y > sh.y - 6) {
    const nx = (lx >= 0 ? 1 : -1) * bx, gx = nx - lx;
    p.x += gx * cy; p.z -= gx * sy;
  }
  for (const r of pl.rocks) {
    if (p.y > r.h + 1.6) continue;
    const ddx = p.x - r.x, ddz = p.z - r.z, d = Math.hypot(ddx, ddz), m = r.r + 1.1;
    if (d < m) { const k = m / Math.max(d, 1e-3); p.x = r.x + (d > 1e-3 ? ddx * k : m); p.z = r.z + (d > 1e-3 ? ddz * k : 0); }
  }
  return p;
}
const spSoftMax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + (h * h * k) / 4; };

// ---------- entrée commune
export function w3dSpecialPlan(name, dur, seed = 1, camSeed = 1, opt = {}) {
  dur = Math.max(1, Number(dur) || 20);
  seed = (Number(seed) >>> 0) || 1; camSeed = (Number(camSeed) >>> 0) || 1;
  if (name === 'chaines') return spChaines(dur, seed, camSeed, opt);
  if (name === 'fleurs') return spFleurs(dur, seed, camSeed);
  if (name === 'prison') return spPrison(dur, seed, camSeed);
  if (name === 'naufrage') return spNaufrage(dur, seed, camSeed);
  if (name === 'regard') return spRegard(dur, seed, camSeed);
  if (name === 'reine') return spReine(dur, seed, camSeed);
  return spSquelette(dur, seed, camSeed);
}
// la caméra à l'instant t : {x,y,z, lx,ly,lz, roll, fov}
// tourne le regard juste ce qu'il faut pour garder le sujet dans l'image (format vertical) : [x, z] et la hauteur
// de son corps entre y0 et y1 ; w : force (0 à 1). La caméra elle-même ne bouge pas.
function spAim(c, x, y0, y1, z, w) {
  if (w <= 0) return;
  const lx = c.lx - c.x, ly = c.ly - c.y, lz = c.lz - c.z, h = Math.hypot(lx, lz), L = Math.hypot(h, ly) || 1;
  const sx = x - c.x, sz = z - c.z, sh = Math.max(0.3, Math.hypot(sx, sz));
  let yaw = Math.atan2(lx, lz), pit = Math.atan2(ly, h);
  let d = Math.atan2(sx, sz) - yaw;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  const hv = (c.fov * Math.PI) / 360, ay = Math.atan(Math.tan(hv) * 0.5625) * 0.55, ap = hv * 0.55;
  w *= 1 - spSmooth(2.3, 3, Math.abs(d));  // passe derrière la caméra : on ne fait pas demi-tour d'un coup
  yaw += (d - spClamp(d, -ay, ay)) * w;
  const a = Math.atan2(spClamp(c.y + Math.tan(pit) * sh, y0, y1) - c.y, sh) - pit;
  pit += (a - spClamp(a, -ap, ap)) * w;
  c.lx = c.x + Math.sin(yaw) * Math.cos(pit) * L; c.ly = c.y + Math.sin(pit) * L; c.lz = c.z + Math.cos(yaw) * Math.cos(pit) * L;
}
const spSmooth = (a, b, x) => spE((x - a) / (b - a));
// la chaîne vient de casser : le regard file jusqu'à lui, puis part vers la suivante
function spChainAim(plan, t) {
  let w = 0;
  plan.chains.forEach((c, i) => { const n = plan.chains[i + 1]; w = Math.max(w, spSmooth(c.tb + 0.1, c.tb + 0.45, t) * (n ? 1 - spSmooth(n.tb - 0.62, n.tb - 0.15, t) : 1)); });
  return w * (1 - spSmooth(plan.tl.blast - 0.4, plan.tl.blast, t));
}
export function w3dSpecialCam(plan, t) {
  let c;
  if (plan.name === 'prison') c = spPrisonCam(plan, t);
  else if (plan.name === 'naufrage') c = spNfRaw(plan, t);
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
    if (plan.name === 'regard') { const z = w3dRegardAt(plan, t).zc; c.z += z; c.lz += z; }
  }
  const h = spHand(t, plan.hand || 0, plan.seed || 1);
  c.x += h[0]; c.y += h[1]; c.z += h[2];
  // garde-fous : le plancher en douceur (pas de cassure), puis les objets ; le regard suit le même décalage
  const x0 = c.x, y0 = c.y, z0 = c.z;
  const f = w3dSpecialFloor(plan, c.x, c.z, t);
  if (f > -Infinity) c.y = spSoftMax(c.y, f, 0.6);
  w3dSpecialKeep(plan, t, c);
  c.lx += c.x - x0; c.ly += c.y - y0; c.lz += c.z - z0;
  if (plan.name === 'squelette') { const s = w3dSkelAt(plan, t), g = w3dSkelGround(plan, s.x, s.z); spAim(c, s.x, g + 0.35, g + 1.6, s.z, 1); }
  if (plan.name === 'chaines') spAim(c, 0, 0.5, 1.5, 0, spChainAim(plan, t));
  return c;
}
