// ===== Monde 3D (Promo) : rendu Three.js du monde calculé par src/core/world3d.js, et l'étalonnage.
// Inséré dans app.js à la construction (scripts/build-artifact.mjs). Three.js est chargé à la demande.
const W3_LIB = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';
let W3T = null;
async function w3Three() { if (!W3T) W3T = await import(W3_LIB); return W3T; }

// Ciels : haut, horizon, soleil (couleur, hauteur 0..1), lumière, brouillard (portée × taille du monde)
const W3_SKY = {
  jour: { top: 0x3f86d8, hor: 0xcfe5f4, sun: 0xfff3d6, el: 0.75, sunI: 2.6, hemi: 1.15, gnd: 0x5d6b48, fog: 0.9, stars: 0, cl: 0.42, clc: 0xffffff, cls: 0x9fabbb },
  aube: { top: 0x4a5b8e, hor: 0xf4b483, sun: 0xffc08a, el: 0.18, sunI: 2.0, hemi: 0.85, gnd: 0x4b4a52, fog: 0.75, stars: 0.2, cl: 0.5, clc: 0xffd6bd, cls: 0x6d6a8c },
  coucher: { top: 0x2a2b5c, hor: 0xff7a48, sun: 0xff9a5a, el: 0.07, sunI: 1.9, hemi: 0.95, gnd: 0x3d3340, fog: 0.75, stars: 0.3, cl: 0.52, clc: 0xffa26e, cls: 0x4b3a5c },
  nuit: { top: 0x050a1c, hor: 0x1d2b4d, sun: 0xa8bcff, el: 0.6, sunI: 0.7, hemi: 0.7, gnd: 0x0b0d14, fog: 0.7, stars: 1, cl: 0.32, clc: 0x27324d, cls: 0x0b1020 },
  brume: { top: 0x98a3ab, hor: 0xc9ced1, sun: 0xffffff, el: 0.6, sunI: 1.1, hemi: 1.2, gnd: 0x6f7468, fog: 0.45, stars: 0, cl: 0.75, clc: 0xe2e5e7, cls: 0xa3a9ad },
  orage: { top: 0x1d2027, hor: 0x454a54, sun: 0xb8c4d8, el: 0.6, sunI: 0.8, hemi: 0.7, gnd: 0x24262b, fog: 0.55, stars: 0, cl: 0.95, clc: 0x6b7282, cls: 0x1c1f26 },
};

// ambiances : nombre (à densité 50 %), couleurs, taille (m), vitesse (m/s), balancement, additif (qui brille)
const W3_AMB = {
  petales: { n: 900, col: [0xf7a8c4, 0xffc4d8, 0xf08aa8, 0xfff0f4], size: 0.28, vel: [0.6, -0.9, 0.3], sway: 1.2 },
  lucioles: { n: 420, col: [0xd8ff7a, 0xa8ffde, 0xfff2a0], size: 0.2, vel: [0, 0.06, 0], sway: 0.9, add: true, blink: true, glow: true, hgt: 16 },
  neige: { n: 2200, col: [0xffffff, 0xeef4ff], size: 0.14, vel: [0.25, -1.3, 0.1], sway: 0.6 },
  pluie: { n: 3200, col: [0xb4c2d2], size: 0.55, vel: [0.4, -17, 0.2], sway: 0, streak: true },
  braises: { n: 650, col: [0xff7a2a, 0xffb040, 0xff5a1a], size: 0.15, vel: [0.15, 1.7, 0.05], sway: 0.9, add: true, blink: true, glow: true },
  feuilles: { n: 420, col: [0xc8742a, 0xa8562a, 0x8a9a3a, 0xd09a3a], size: 0.3, vel: [0.9, -1.2, 0.3], sway: 1.6 },
};
// --- les modèles : géométries procédurales fusionnées, couleurs par sommet (ombrage d'occlusion,
// écorce, mousse, neige), normales lissées là où il faut. Rien n'est chargé : tout est calculé ici.
const w3Hex = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const w3C01 = (v) => Math.max(0, Math.min(1, v));
const w3Mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
// bruit de valeur 3D (0..1), pour déformer les rochers et le feuillage et salir les couleurs
function w3N3(x, y, z, sd = 0) {
  const h = (i, j, k) => { const n = Math.sin(i * 127.1 + j * 311.7 + k * 74.7 + sd * 19.19) * 43758.5453; return n - Math.floor(n); };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const f = (t) => t * t * (3 - 2 * t);
  const fx = f(x - xi), fy = f(y - yi), fz = f(z - zi);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h(xi, yi, zi), h(xi + 1, yi, zi), fx), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), fx), fy),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), fx), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), fx), fy), fz);
}
// bosselle une forme centrée sur l'origine (même position = même déplacement : pas de fissure entre faces)
function w3Bump(g, amp, freq, sd) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = w3N3(x * freq, y * freq, z * freq, sd) * 0.65 + w3N3(x * freq * 2.7, y * freq * 2.7, z * freq * 2.7, sd + 5) * 0.35;
    const d = 1 + (n - 0.5) * 2 * amp;
    p.setXYZ(i, x * d, y * d, z * d);
  }
  return g;
}
// normales lissées sur une géométrie sans index (les sommets au même endroit partagent leur normale)
function w3Smooth(g) {
  const p = g.attributes.position, n = p.count;
  const acc = new Map(), keys = new Array(n);
  const key = (i) => `${Math.round(p.getX(i) * 1e3)}|${Math.round(p.getY(i) * 1e3)}|${Math.round(p.getZ(i) * 1e3)}`;
  for (let i = 0; i + 2 < n; i += 3) {
    const ax = p.getX(i), ay = p.getY(i), az = p.getZ(i);
    const ux = p.getX(i + 1) - ax, uy = p.getY(i + 1) - ay, uz = p.getZ(i + 1) - az;
    const vx = p.getX(i + 2) - ax, vy = p.getY(i + 2) - ay, vz = p.getZ(i + 2) - az;
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    for (let k = 0; k < 3; k++) {
      const kk = key(i + k);
      keys[i + k] = kk;
      let v = acc.get(kk);
      if (!v) { v = [0, 0, 0]; acc.set(kk, v); }
      v[0] += fx; v[1] += fy; v[2] += fz;
    }
  }
  const nor = g.attributes.normal;
  for (let i = 0; i < n; i++) { const v = acc.get(keys[i]); const l = Math.hypot(v[0], v[1], v[2]) || 1; nor.setXYZ(i, v[0] / l, v[1] / l, v[2] / l); }
  return g;
}
// parts : [géométrie, couleur (hex) ou fonction (x, y, z, nx, ny, nz) → [r, g, b] sRGB, { smooth }]
function w3Merge(T, parts) {
  let n = 0;
  const geos = parts.map(([g, color, o = {}]) => {
    const ng = g.index ? g.toNonIndexed() : g;
    if (ng !== g) g.dispose();
    ng.computeVertexNormals();
    if (o.smooth) w3Smooth(ng);
    n += ng.attributes.position.count;
    return [ng, color, o.mason === true ? 1 : Number(o.mason) || 0];
  });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), mas = new Float32Array(n);
  let anyMas = false;
  const c = new T.Color();
  let o = 0;
  for (const [g, color, ms] of geos) {
    const p = g.attributes.position, q = g.attributes.normal;
    if (ms) { mas.fill(ms, o, o + p.count); anyMas = true; }
    if (typeof color !== 'function') c.set(color);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = q.getX(i), ny = q.getY(i), nz = q.getZ(i);
      pos.set([x, y, z], (o + i) * 3);
      nor.set([nx, ny, nz], (o + i) * 3);
      if (typeof color === 'function') { const rgb = color(x, y, z, nx, ny, nz); c.setRGB(w3C01(rgb[0]), w3C01(rgb[1]), w3C01(rgb[2]), T.SRGBColorSpace); }
      col.set([c.r, c.g, c.b], (o + i) * 3);
    }
    o += p.count;
    g.dispose();
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(pos, 3));
  out.setAttribute('normal', new T.BufferAttribute(nor, 3));
  out.setAttribute('color', new T.BufferAttribute(col, 3));
  if (anyMas) out.setAttribute('aMason', new T.BufferAttribute(mas, 1));
  out.computeBoundingSphere();
  return out;
}
const w3At = (g, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => { g.scale(sx, sy, sz); g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); return g; };
// un cylindre (branche, poteau) tendu entre deux points
function w3Limb(T, a, b, r0, r1, seg = 6) {
  const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const L = d.length();
  const g = new T.CylinderGeometry(r1, r0, L, seg, 1);
  g.translate(0, L / 2, 0);
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()));
  g.translate(a[0], a[1], a[2]);
  return g;
}
// écorce : sombre en bas (occlusion), veinée
const w3Bark = (base, sd = 1) => (x, y, z) => { const n = w3N3(x * 4, y * 1.3, z * 4, sd); const m = (0.62 + 0.42 * n) * (0.72 + 0.28 * w3C01((y + 0.5) / 3)); return base.map((v) => v * m); };
// feuillage : plus sombre dessous et à l'intérieur de la couronne, éclairci au soleil, taché de nuances
const w3Leaf = (cols, y0, y1, sd = 2, snow = 0, ctr = null, rad = 1) => (x, y, z, nx, ny) => {
  const t = w3C01((y - y0) / (y1 - y0));
  const pick = w3N3(x * 0.6, y * 0.6, z * 0.6, sd);
  const base = pick < 0.4 ? cols[0] : pick < 0.72 ? cols[1] : cols[2];
  const depth = ctr ? w3C01(Math.hypot(x - ctr[0], (y - ctr[1]) * 1.2, z - ctr[2]) / rad) : 1;
  const m = (0.55 + 0.45 * t) * (0.5 + 0.55 * depth) * (0.85 + 0.25 * Math.max(ny, 0)) * (0.85 + 0.3 * w3N3(x * 2.4, y * 2.4, z * 2.4, sd + 3));
  const c = base.map((v) => v * m * 1.15);
  return snow && ny > 0.35 ? w3Mix(c, [0.93, 0.95, 0.98], w3C01((ny - 0.35) * 2.2) * snow) : c;
};
function w3TreeGeo(T, type, v = 0, biome = '') {
  const rnd = w3dRng(4001 + v * 7919 + type.length * 131);
  const I = T.IcosahedronGeometry, C = T.CylinderGeometry, K = T.ConeGeometry;
  const snow = biome === 'neige' ? 1 : 0;
  const parts = [];
  const bark = (c) => w3Bark(w3Hex(c), v + 1);
  const trunk = (r0, r1, h, col, lean = 0.25) => {
    const g = new C(r1, r0, h + 1.5, 9, 5);
    g.translate(0, (h + 1.5) / 2 - 1.5, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {  // tronc légèrement tordu, pied évasé (racines)
      const y = p.getY(i), t = w3C01(y / h);
      const flare = 1 + 0.55 * Math.max(0, 1 - (y + 0.2) / 1.1) ** 2;
      p.setXYZ(i, p.getX(i) * flare + Math.sin(t * 2.2 + v * 2) * lean * t, y, p.getZ(i) * flare + Math.cos(t * 1.7 + v) * lean * 0.6 * t);
    }
    parts.push([g, bark(col), { smooth: true }]);
  };
  const crown = (blobs, cols, sq = 0.85, amp = 0.2) => {
    let y0 = Infinity, y1 = -Infinity, cx = 0, cy = 0, cz = 0, R = 0;
    for (const [x, y, z, r] of blobs) { y0 = Math.min(y0, y - r * sq); y1 = Math.max(y1, y + r * sq); cx += x / blobs.length; cy += y / blobs.length; cz += z / blobs.length; }
    for (const [x, y, z, r] of blobs) R = Math.max(R, Math.hypot(x - cx, y - cy, z - cz) + r);
    for (const [x, y, z, r] of blobs) {
      const g = w3Bump(new I(r, 1), amp, 1.3 / r, v * 3 + r);
      g.scale(1, sq, 1);
      g.translate(x, y, z);
      parts.push([g, w3Leaf(cols.map(w3Hex), y0, y1, v + 2, snow, [cx, cy, cz], R * 0.85), { smooth: true }]);
    }
  };
  const ring = (n, dist, y, rad, jit = 0.35) => {
    const a0 = rnd() * Math.PI * 2;
    return Array.from({ length: n }, (_, k) => {
      const a = a0 + (k / n) * Math.PI * 2 + (rnd() - 0.5) * jit, d = dist * (0.85 + rnd() * 0.3);
      return [Math.cos(a) * d, y + (rnd() - 0.5) * 1.2, Math.sin(a) * d, rad * (0.85 + rnd() * 0.3)];
    });
  };
  const limbsTo = (blobs, y0, col, r = 0.22) => { for (const [x, y, z] of blobs) parts.push([w3Limb(T, [x * 0.15, y0, z * 0.15], [x * 0.7, y - 0.6, z * 0.7], r, r * 0.45, 5), bark(col)]); };
  switch (type) {
    case 'sapin': {
      trunk(0.42, 0.18, 3.2, 0x5a3f2c, 0.08);
      const tiers = 6;
      for (let k = 0; k < tiers; k++) {
        const t = k / (tiers - 1);
        const rad = 3.3 * (1 - t) + 0.75, h = 2.9 - t * 1.0, y = 1.4 + k * 1.38;
        const g = new K(rad, h, 12, 2);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {  // bord en dents de scie, branches qui retombent
          const x = p.getX(i), yy = p.getY(i), z = p.getZ(i), rr = Math.hypot(x, z);
          if (rr < 1e-3) continue;
          const seg = Math.round((Math.atan2(z, x) / (Math.PI * 2)) * 12 + 12);
          const lo = yy < -h / 2 + 1e-3;
          const f = lo ? (seg % 2 ? 1.16 : 0.9) : 1;
          p.setXYZ(i, x * f, yy - (lo ? 0.32 * rad / 3 * (seg % 2 ? 1.3 : 0.7) : 0), z * f);
        }
        g.translate(0, y + h / 2, 0);
        const y0 = y - 0.5, y1 = y + h;
        const cols = [w3Hex(0x2c5f37), w3Hex(0x336a3c), w3Hex(0x3f7a46)];
        parts.push([g, (x, yy, z, nx, ny) => {
          const tip = w3C01(Math.hypot(x, z) / (rad * 0.95));
          const base = w3N3(x * 0.9, yy * 0.9, z * 0.9, v) < 0.5 ? cols[0] : cols[2];
          const m = (0.5 + 0.45 * tip + 0.2 * w3C01((yy - y0) / (y1 - y0))) * (0.88 + 0.22 * Math.max(ny, 0)) * (0.92 + 0.15 * (k / tiers)) * (0.88 + 0.24 * w3N3(x * 1.7, yy * 1.7, z * 1.7, v + 5));
          const c = base.map((q) => q * m);
          return snow && ny > 0.2 ? w3Mix(c, [0.94, 0.96, 0.99], w3C01((ny - 0.2) * 2) * 0.9) : c;
        }, { smooth: true }]);
      }
      parts.push([w3At(new K(0.35, 1.4, 6), 0, 1.4 + tiers * 1.38 + 0.4, 0), 0x2c5d36]);
      break;
    }
    case 'bouleau': {
      const h = 7 + rnd() * 1.2;
      const g = new C(0.18, 0.3, h + 1.5, 9, 6);
      g.translate(0, (h + 1.5) / 2 - 1.5, 0);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) + Math.sin(y * 0.35 + v) * 0.25); }
      parts.push([g, (x, y, z) => (w3N3(x * 5, y * 3.2, z * 5, v) > 0.7 || y < 0.25 ? [0.16, 0.15, 0.14] : [0.92, 0.9, 0.85].map((c) => c * (0.85 + 0.15 * w3N3(x * 9, y * 9, z * 9)))), { smooth: true }]);
      const blobs = [[0.2, h - 0.2, 0, 1.3], ...ring(5, 1.3, h - 1.7, 1.05, 0.5), ...ring(3, 0.9, h - 3.2, 0.9, 0.6)];
      limbsTo(blobs.slice(1), h - 3, 0xd8d4c8, 0.12);
      crown(blobs, [0x7fb04a, 0x8fbf55, 0x9ccc60], 1.25, 0.24);
      break;
    }
    case 'palmier': {
      const segs = 9, H = 9.5;
      let prev = [0, -1.2, 0];
      for (let k = 0; k <= segs; k++) {
        const t = k / segs, cur = [t * t * 2.6, t * H, 0];
        if (k) parts.push([w3Limb(T, prev, cur, 0.42 - t * 0.12, 0.38 - t * 0.12, 8), k % 2 ? 0x8a6a45 : 0x75583a]);
        prev = cur;
      }
      const top = prev;
      for (let k = 0; k < 9; k++) {  // palmes : bandes courbées, pliées en V
        const a = (k / 9) * Math.PI * 2 + rnd() * 0.3, len = 5 + rnd() * 1.2, n = 7;
        const ps = [];
        for (let i = 0; i <= n; i++) {
          const u = i / n, wdt = 0.75 * Math.sin(Math.PI * Math.min(1, u * 1.15)) + 0.05;
          const x = u * len, y = 0.9 * u - 2.4 * u * u;
          ps.push([x, y - 0.18 * wdt, -wdt], [x, y + 0.05, 0], [x, y - 0.18 * wdt, wdt]);
        }
        const pos = [];
        for (let i = 0; i < n; i++) for (const [q, r] of [[0, 1], [1, 2]]) {
          const A = ps[i * 3 + q], B = ps[i * 3 + r], C2 = ps[(i + 1) * 3 + q], D = ps[(i + 1) * 3 + r];
          pos.push(...A, ...C2, ...B, ...B, ...C2, ...D);
        }
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
        g.rotateY(a);
        g.translate(top[0], top[1], top[2]);
        parts.push([g, (x, y) => w3Mix([0.16, 0.36, 0.14], [0.32, 0.56, 0.22], w3C01((y - top[1] + 2.5) / 3))]);
      }
      for (let k = 0; k < 3; k++) parts.push([w3At(new T.SphereGeometry(0.32, 7, 5), top[0] + Math.cos(k * 2.1) * 0.4, top[1] - 0.35, Math.sin(k * 2.1) * 0.4), 0x5a3d1e]);
      break;
    }
    case 'cerisier': {
      trunk(0.58, 0.3, 3.2, 0x4a2f24, 0.35);
      const blobs = [[0, 5.4, 0, 2.2], ...ring(6, 2.7, 4.9, 1.5, 0.5), ...ring(4, 1.3, 6.4, 1.35, 0.6)];
      limbsTo(blobs.slice(1, 7), 2.6, 0x4a2f24, 0.2);
      crown(blobs, [0xe98fb4, 0xf2a7c3, 0xf8c3d8], 0.74, 0.32);
      break;
    }
    case 'mort': {
      trunk(0.55, 0.28, 5.2, 0x5f554c, 0.4);
      const col = 0x5f554c;
      for (let k = 0; k < 4; k++) {
        const a = rnd() * Math.PI * 2 + k * 1.6, y = 2.8 + k * 0.7, L = 2.4 + rnd() * 1.2;
        const end = [Math.cos(a) * L, y + 1.2 + rnd() * 1.4, Math.sin(a) * L];
        parts.push([w3Limb(T, [0, y, 0], end, 0.2, 0.09, 5), bark(col)]);
        for (let q = 0; q < 2; q++) {
          const b = a + (q ? 0.7 : -0.6), l2 = 1.1 + rnd() * 0.8;
          parts.push([w3Limb(T, end, [end[0] + Math.cos(b) * l2, end[1] + 0.5 + rnd() * 0.8, end[2] + Math.sin(b) * l2], 0.09, 0.03, 4), bark(col)]);
        }
      }
      break;
    }
    case 'cactus': {
      const green = [0.3, 0.5, 0.27];
      const ribbed = (g) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), f = 1 + 0.08 * Math.cos(a * 12); p.setX(i, x * f); p.setZ(i, z * f); } return g; };
      const col = (x, y, z) => { const a = Math.atan2(z, x); return green.map((c) => c * (0.72 + 0.28 * (0.5 + 0.5 * Math.cos(a * 12))) * (0.8 + 0.2 * w3N3(x * 3, y * 3, z * 3))); };
      const H = 5.6 + rnd();
      parts.push([ribbed(w3At(new C(0.55, 0.62, H + 1.5, 24, 6), 0, (H + 1.5) / 2 - 1.5, 0)), col, { smooth: true }]);
      parts.push([ribbed(w3At(new T.SphereGeometry(0.55, 24, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, H, 0)), col, { smooth: true }]);
      for (const [sx, y, hh] of [[1, 2.2 + rnd(), 1.6 + rnd()], [-1, 3 + rnd(), 1.2 + rnd()]]) {
        const x = sx * 1.25;
        parts.push([w3Limb(T, [0, y, 0], [x, y + 0.2, 0], 0.34, 0.34, 12), col, { smooth: true }]);
        parts.push([ribbed(w3At(new C(0.34, 0.36, hh, 16, 3), x, y + hh / 2, 0)), col, { smooth: true }]);
        parts.push([ribbed(w3At(new T.SphereGeometry(0.34, 16, 4, 0, Math.PI * 2, 0, Math.PI / 2), x, y + hh, 0)), col, { smooth: true }]);
        parts.push([w3At(new T.SphereGeometry(0.36, 12, 6), x * 0.95, y + 0.1, 0), col, { smooth: true }]);
      }
      break;
    }
    case 'feerique': {  // tronc tordu, couronne violette et bleue qui luit, petits fruits de lumière
      trunk(0.62, 0.26, 4.4, 0x3b2c3c, 0.7);
      const blobs = [[0, 6.4, 0, 2.2], ...ring(6, 2.6, 5.6, 1.5, 0.6), ...ring(3, 1.4, 7.6, 1.3, 0.7)];
      limbsTo(blobs.slice(1, 7), 3.2, 0x3b2c3c, 0.2);
      crown(blobs, [0x5e4ad0, 0x8a55e0, 0x3f7fd8], 0.8, 0.3);
      for (let k = 0; k < 10; k++) { const [x, y, z, r] = blobs[1 + (k % 6)]; const a = rnd() * Math.PI * 2; parts.push([w3At(new T.SphereGeometry(0.16, 6, 4), x + Math.cos(a) * r * 0.85, y - r * 0.55, z + Math.sin(a) * r * 0.85), 0x9ff6ff]); }
      break;
    }
    case 'coeur': {  // taillé en cœur, sur un tronc fin, dans un bac
      parts.push([w3At(new T.BoxGeometry(1.4, 0.9, 1.4), 0, 0.3, 0), w3Stone(0x8a7b6c, v, 1)]);
      trunk(0.16, 0.12, 2.4, 0x5b4130, 0.05);
      const leaf = [0xc8324e, 0xdc4a66, 0xe9748c].map(w3Hex);
      const lc = w3Leaf(leaf, 2.2, 5.6, v + 2, 0, [0, 4, 0], 2.2);
      for (const sx of [-1, 1]) { const g = w3Bump(new I(1.15, 2), 0.12, 2.2, sx + v); g.scale(1, 1, 0.62); g.translate(sx * 0.78, 4.35, 0); parts.push([g, lc, { smooth: true }]); }
      const cn = new K(1.62, 2.3, 18, 3);
      cn.rotateX(Math.PI); w3Bump(cn, 0.06, 2.4, 7); cn.scale(1, 1, 0.62); cn.translate(0, 3.0, 0);
      parts.push([cn, lc, { smooth: true }]);
      break;
    }
    case 'erable': {  // érable d'automne : la couronne vire à l'orange, au rouge ou au jaune selon l'arbre
      trunk(0.6, 0.3, 4, 0x4e3626, 0.3);
      const blobs = [[0, 6.2, 0, 2.2], ...ring(6, 2.5, 5.6, 1.5, 0.5), ...ring(4, 1.3, 7.3, 1.35, 0.6), [rnd() - 0.5, 8.3, rnd() - 0.5, 1.15]];
      limbsTo(blobs.slice(1, 7), 3.2, 0x4e3626, 0.2);
      crown(blobs, [[0xc4471c, 0xdb6a22, 0xeb9a34], [0xa8241c, 0xc93a26, 0xe0643a], [0xd99a1e, 0xe8b830, 0xf2d25a]][v % 3], 0.82, 0.32);
      break;
    }
    case 'buisson': {
      const blobs = [[0, 0.75, 0, 1.15], ...ring(4, 0.95, 0.55, 0.85, 0.6)];
      crown(blobs, [0x335f27, 0x3f6f2e, 0x4c7f38], 0.85, 0.3);
      break;
    }
    default: {  // chêne
      trunk(0.68, 0.36, 4.2, 0x5b4130, 0.3);
      const blobs = [[0, 6.5, 0, 2.3], ...ring(6, 2.6, 5.9, 1.55, 0.5), ...ring(4, 1.4, 7.6, 1.4, 0.6), [rnd() - 0.5, 8.6, rnd() - 0.5, 1.2]];
      limbsTo(blobs.slice(1, 7), 3.4, 0x5b4130, 0.22);
      crown(blobs, [0x3b6a2a, 0x4a7d31, 0x5b903b], 0.82, 0.32);
    }
  }
  return w3Merge(T, parts);
}
// fleurs : la tête (teintée par la couleur de chaque fleur ; le cœur reste sombre) et la tige avec ses feuilles
function w3FlowerHead(T, type) {
  const W = 0xffffff, parts = [];
  const petals = (n, len, wid, y, tilt, col = W, cup = 0) => {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const g = new T.SphereGeometry(1, 4, 2);
      g.scale(len, 0.05 + cup, wid);
      g.translate(len * 0.9, 0, 0);
      g.rotateZ(tilt);
      g.rotateY(a);
      g.translate(0, y, 0);
      parts.push([g, col, { smooth: true }]);
    }
  };
  switch (type) {
    case 'tulipe':
      for (let k = 0; k < 3; k++) parts.push([w3At(new T.SphereGeometry(0.2, 8, 6), Math.cos(k * 2.09) * 0.08, 1.12, Math.sin(k * 2.09) * 0.08, 0, k * 2.09, 0, 1, 1.9, 0.75), W, { smooth: true }]);
      break;
    case 'marguerite':
      petals(12, 0.2, 0.06, 1.02, 0.2);
      parts.push([w3At(new T.SphereGeometry(0.11, 8, 5), 0, 1.04, 0, 0, 0, 0, 1, 0.55, 1), 0xf2c014, { smooth: true }]);
      break;
    case 'lavande':
      for (let k = 0; k < 7; k++) parts.push([w3At(new T.SphereGeometry(0.075 - k * 0.006, 6, 4), Math.sin(k) * 0.03, 0.95 + k * 0.11, Math.cos(k) * 0.03, 0, 0, 0, 1, 1.4, 1), W, { smooth: true }]);
      break;
    case 'tournesol':
      petals(16, 0.28, 0.09, 1.92, 0.05);
      parts.push([w3At(new T.CylinderGeometry(0.34, 0.3, 0.14, 14), 0, 1.93, 0), 0x3b2410]);
      break;
    case 'rose': {
      const g = w3Bump(new T.IcosahedronGeometry(0.2, 1), 0.25, 6, 3);
      g.scale(1, 0.85, 1);
      g.translate(0, 1.04, 0);
      parts.push([g, (x, y, z) => [1, 1, 1].map((c) => c * (0.6 + 0.4 * w3N3(x * 30, y * 30, z * 30))), { smooth: true }]);
      break;
    }
    default:  // coquelicot : 4 pétales en coupe, cœur noir
      petals(4, 0.17, 0.16, 0.98, -0.45, W, 0.02);
      parts.push([w3At(new T.SphereGeometry(0.06, 6, 4), 0, 1.0, 0), 0x1c1712]);
  }
  return w3Merge(T, parts);
}
function w3Stem(T) {
  const leaf = (a, y, l) => { const g = new T.SphereGeometry(1, 6, 3); g.scale(l, 0.02, l * 0.3); g.translate(l * 0.95, 0, 0); g.rotateZ(0.5); g.rotateY(a); g.translate(0, y, 0); return g; };
  return w3Merge(T, [[w3At(new T.CylinderGeometry(0.025, 0.035, 1.2, 5), 0, 0.4, 0), 0x3f7a2c], [leaf(0.4, 0.15, 0.22), 0x447f2f, { smooth: true }], [leaf(3.3, 0.32, 0.18), 0x3d7529, { smooth: true }]]);
}
// une touffe d'herbe : une vingtaine de brins fins et courbés, de hauteurs et de verts différents,
// plus foncés au pied (sans tomber dans le noir), plus clairs et un peu blonds à la pointe
function w3Grass(T, v) {
  const rnd = w3dRng(77 + v);
  const pos = [], col = [];
  const n = 20;
  for (let b = 0; b < n; b++) {
    const a = rnd() * Math.PI * 2, r0 = Math.sqrt(rnd()) * 0.32, h = 0.4 + rnd() * 0.85, lean = 0.1 + rnd() * 0.45, w = 0.022 + rnd() * 0.02;
    const dx = Math.cos(a), dz = Math.sin(a), tw = a + (rnd() - 0.5) * 1.2, px = -Math.sin(tw), pz = Math.cos(tw);
    const base = w3Mix([0.2, 0.34, 0.1], [0.26, 0.36, 0.12], rnd()), tip = w3Mix([0.56, 0.74, 0.3], [0.74, 0.76, 0.42], rnd() * rnd());
    const segs = 4;
    const pt = (t, side) => { const off = lean * t * t * h; const ww = w * (1 - t * 0.92); return [dx * r0 + dx * off + px * ww * side, t * h - 0.08, dz * r0 + dz * off + pz * ww * side]; };
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs, t1 = (s + 1) / segs;
      const A = pt(t0, -1), B = pt(t0, 1), C = pt(t1, -1), D = pt(t1, 1);
      pos.push(...A, ...B, ...C, ...B, ...D, ...C);
      for (const t of [t0, t0, t1, t0, t1, t1]) col.push(...w3Mix(base, tip, t ** 0.7));
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  const nor = new Float32Array(pos.length);
  for (let i = 1; i < nor.length; i += 3) nor[i] = 1;  // normales vers le ciel : l'herbe prend la lumière comme le sol
  g.setAttribute('normal', new T.BufferAttribute(nor, 3));
  const c = new T.Color(), lin = [];
  for (let i = 0; i < col.length; i += 3) { c.setRGB(col[i], col[i + 1], col[i + 2], T.SRGBColorSpace); lin.push(c.r, c.g, c.b); }
  g.setAttribute('color', new T.Float32BufferAttribute(lin, 3));
  return g;
}
// rochers : une masse bosselée puis taillée par quelques plans (faces cassées, arêtes nettes), fissures sombres,
// lichen et mousse sur le dessus (neige en montagne enneigée, strates dans le désert), posés à plat
function w3Rock(T, v, biome) {
  const rnd = w3dRng(311 + Math.round(v * 97));
  const g = w3Bump(new T.IcosahedronGeometry(1.4, 3), 0.22, 0.8, 11 + v * 7);
  const p = g.attributes.position;
  const cuts = Array.from({ length: 5 }, () => {  // quelques faces cassées, sur les côtés et le haut (pas une galette)
    const a = rnd() * Math.PI * 2, el = (rnd() - 0.1) * 1.0;
    return [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el), 1.0 + rnd() * 0.3];
  });
  const sx = 1 + v * 0.15, sz = 1.1 - v * 0.12;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    for (const [nx, ny, nz, d] of cuts) { const k = x * nx + y * ny + z * nz - d; if (k > 0) { x -= nx * k; y -= ny * k; z -= nz * k; } }
    p.setXYZ(i, x * sx, Math.max(y * 0.82, -0.5), z * sz);
  }
  const sand = biome === 'desert' || biome === 'canyon', snow = biome === 'neige';
  const base = sand ? [0.68, 0.48, 0.33] : biome === 'volcan' ? [0.24, 0.22, 0.21] : [0.52, 0.5, 0.47];
  return w3Merge(T, [[g, (x, y, z, nx, ny) => {
    let c = base.map((q) => q * (0.72 + 0.4 * w3N3(x * 1.6, y * 1.6, z * 1.6, v)));
    const crack = w3C01((Math.abs(w3N3(x * 3.2, y * 3.2, z * 3.2, v + 3) - 0.5) - 0.03) * 12);  // fissures : lignes sombres
    c = c.map((q) => q * (0.55 + 0.45 * crack) * (0.9 + 0.2 * w3N3(x * 9, y * 9, z * 9, v + 1)));
    if (sand) c = c.map((q) => q * (0.85 + 0.2 * Math.sin(y * 7 + w3N3(x, y, z) * 2)));
    c = c.map((q) => q * (0.6 + 0.4 * w3C01((y + 0.6) / 1.4)));
    if (snow) return w3Mix(c, [0.93, 0.95, 0.98], w3C01((ny - 0.3) * 2.5));
    if (sand || biome === 'volcan') return c;
    const lichen = w3C01((w3N3(x * 4.5, y * 4.5, z * 4.5, v + 13) - 0.68) * 6);
    c = w3Mix(c, [0.72, 0.7, 0.5], lichen * 0.6);
    const top = w3C01((ny - 0.45) * 2.5) * w3C01((w3N3(x * 1.3, y * 1.3, z * 1.3, v + 9) - 0.35) * 3);
    return w3Mix(c, [0.3, 0.42, 0.16], top * 0.85);
  }, { smooth: false }]]);
}
function w3Crystal(T) {
  const C = T.CylinderGeometry, K = T.ConeGeometry;
  const shard = (x, z, r, h, tx, tz) => { const a = new C(r, r * 1.05, h, 6); a.translate(0, h / 2 - 0.4, 0); const b = new K(r, r * 1.8, 6); b.translate(0, h - 0.4 + r * 0.9, 0); for (const g of [a, b]) { g.rotateX(tx); g.rotateZ(tz); g.translate(x, 0, z); } return [a, b]; };
  const parts = [];
  for (const [x, z, r, h, tx, tz] of [[0, 0, 0.5, 3, 0, 0], [0.55, 0.2, 0.3, 1.7, 0.2, -0.45], [-0.45, 0.3, 0.32, 2.0, 0.35, 0.4], [0.05, -0.55, 0.26, 1.4, -0.5, 0.1]]) {
    for (const g of shard(x, z, r, h, tx, tz)) parts.push([g, (xx, y) => [1, 1, 1].map((c) => c * (0.55 + 0.45 * w3C01(y / 3)))]);
  }
  return w3Merge(T, parts);
}
// pierre de taille : teinte qui varie de bloc en bloc, pied plus sombre (occlusion au sol)
const w3Stone = (hex, sd = 0, ao = 3) => (x, y, z) => { const b = w3Hex(hex); const m = (0.84 + 0.3 * w3N3(x * 0.45, y * 0.45, z * 0.45, sd)) * (0.62 + 0.38 * w3C01((y + 0.3) / ao)); return b.map((c) => c * m); };
const w3Moss = (hex, sd = 0) => (x, y, z, nx, ny) => { const c = w3Stone(hex, sd)(x, y, z); const m = w3C01((ny - 0.5) * 3) * w3C01((w3N3(x * 0.8, y * 0.8, z * 0.8, sd + 4) - 0.3) * 2.5); return w3Mix(c, [0.28, 0.4, 0.17], m * 0.8); };
function w3Castle(T) {
  const st = 0x9d978c, st2 = 0x8b857b, roof = 0x6e2f2a, wood = 0x5a3c26, dark = 0x141110, flagc = 0xa8231c;
  const parts = [];
  const B = (w, h, d, x, y, z, c = st, ry = 0) => { const stone = c === st || c === st2; parts.push([w3At(new T.BoxGeometry(w, h, d), x, y, z, 0, ry), stone || c === 0x7d7465 || c === 0xd9cdb4 ? w3Stone(c, x + z) : c, { mason: stone && h > 1.5 }]); };
  const S = 17;
  // fondations en talus, enterrées : le château ne flotte jamais au-dessus d'un creux
  B(2 * S + 6, 7, 2 * S + 6, 0, -3.2, 0, st2);
  B(2 * S - 2, 0.4, 2 * S - 2, 0, 0.2, 0, 0x7d7465);  // cour pavée
  for (const [x, z, w, d] of [[0, -S, 2 * S, 2.2], [0, S, 2 * S, 2.2], [-S, 0, 2.2, 2 * S], [S, 0, 2.2, 2 * S]]) {
    B(w + (w > d ? 0 : 1.2), 1.6, d + (d > w ? 0 : 1.2), x, 0.6, z, st2);  // plinthe
    B(w, 9, d, x, 4.5, z);
    const along = w > d, len = Math.max(w, d);
    const n = Math.round(len / 2.2);
    for (let k = 0; k < n; k++) {  // créneaux, côté extérieur et intérieur
      const f = (k + 0.5) / n - 0.5;
      for (const side of [-1, 1]) B(1.1, 1.3, 0.6, along ? x + f * len : x + side * 0.8, 9.65, along ? z + side * 0.8 : z + f * len, st2, along ? 0 : Math.PI / 2);
      if (k % 3 === 1) B(along ? 0.35 : 0.3, 1.6, along ? 0.3 : 0.35, along ? x + f * len : x + Math.sign(x) * 1.12, 5.5, along ? z + Math.sign(z) * 1.12 : z + f * len, dark);  // meurtrières
    }
  }
  for (const [x, z] of [[-S, -S], [S, -S], [-S, S], [S, S]]) {
    parts.push([w3At(new T.CylinderGeometry(3.4, 4.3, 7, 14), x, -1.5, z), w3Stone(st2, x)]);
    parts.push([w3At(new T.CylinderGeometry(3.4, 3.6, 15, 14), x, 7.5, z), w3Stone(st2, x * 2), { smooth: true, mason: true }]);
    parts.push([w3At(new T.CylinderGeometry(4.0, 3.5, 1.3, 14), x, 15.4, z), w3Stone(st, z)]);
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; B(1.0, 1.1, 0.7, x + Math.cos(a) * 3.65, 16.6, z + Math.sin(a) * 3.65, st, -a); }
    parts.push([w3At(new T.ConeGeometry(4.2, 7.5, 14), x, 19.6, z), (xx, y, zz) => w3Hex(roof).map((c) => c * (0.75 + 0.3 * (Math.sin(y * 6) * 0.5 + 0.5)))]);
    for (let f = 0; f < 3; f++) { const a = f * 2.1 + x; B(0.4, 1.4, 0.3, x + Math.cos(a) * 3.55, 10 - f * 3.5, z + Math.sin(a) * 3.55, dark, -a); }
    parts.push([w3Limb(T, [x, 23, z], [x, 26.5, z], 0.07, 0.06, 4), 0x2b2522]);
    B(0.05, 1.1, 1.8, x, 25.8, z + 0.95, flagc);
  }
  // donjon : fenêtres, tourelles d'angle, toit en pavillon
  B(14, 1.6, 14, 0, 0.8, 4, st2);
  B(13, 21, 13, 0, 10.5, 4, st2);
  for (let k = 0; k < 4; k++) for (const fy of [8, 13.5, 18]) { const a = (k * Math.PI) / 2; B(1.1, 2, 0.3, Math.sin(a) * 6.55, fy, 4 + Math.cos(a) * 6.55, dark, a); }
  for (const [x, z] of [[-6.5, -2.5], [6.5, -2.5], [-6.5, 10.5], [6.5, 10.5]]) {
    parts.push([w3At(new T.CylinderGeometry(1.4, 0.9, 4, 10), x, 22, z), w3Stone(st, z), { smooth: true }]);
    parts.push([w3At(new T.ConeGeometry(1.7, 3.6, 10), x, 25.8, z), roof]);
  }
  for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2; for (let q = 0; q < 5; q++) { const f = (q + 0.5) / 5 - 0.5; B(1.1, 1.2, 0.6, Math.sin(a) * 6.2 + Math.cos(a) * f * 10, 21.6, 4 + Math.cos(a) * 6.2 - Math.sin(a) * f * 10, st, a); } }
  parts.push([w3At(new T.ConeGeometry(9.4, 8, 4), 0, 25.2, 4, 0, Math.PI / 4), roof]);
  parts.push([w3At(new T.CylinderGeometry(2.4, 2.4, 9, 12), 5.6, 25.5, 9.6), w3Stone(st, 3), { smooth: true }]);
  parts.push([w3At(new T.ConeGeometry(3.0, 5.8, 12), 5.6, 32.9, 9.6), roof]);
  // châtelet : deux tours carrées et la porte voûtée avec sa herse
  for (const sx of [-1, 1]) {
    B(5.4, 13, 5.4, sx * 4.6, 6.5, -S, st2);
    for (let q = 0; q < 3; q++) for (const [dx, dz] of [[-1.9 + q * 1.9, -2.4], [-1.9 + q * 1.9, 2.4], [-2.4, -1.9 + q * 1.9], [2.4, -1.9 + q * 1.9]]) B(0.9, 1.1, 0.9, sx * 4.6 + dx, 13.55, -S + dz, st);
    B(0.4, 1.8, 0.3, sx * 4.6, 9, -S - 2.75, dark);
  }
  B(4.2, 5.2, 0.6, 0, 2.6, -S - 1.0, dark);
  parts.push([w3At(new T.CylinderGeometry(2.1, 2.1, 0.6, 12, 1, false, 0, Math.PI), 0, 5.2, -S - 1.0, Math.PI / 2, 0, Math.PI / 2), dark]);
  for (let k = 0; k < 5; k++) B(0.12, 6.2, 0.12, -1.6 + k * 0.8, 3.4, -S - 1.4, 0x34322f);
  for (let k = 0; k < 3; k++) B(4.0, 0.12, 0.12, 0, 1.6 + k * 1.8, -S - 1.4, 0x34322f);
  // dans la cour : deux maisons à colombages
  for (const [x, z, ry] of [[-10, -9, 0], [10, -8, Math.PI / 2]]) {
    B(6, 4, 4.5, x, 2, z, 0xd9cdb4, ry);
    const r2 = new T.CylinderGeometry(0.01, 3.5, 2.6, 4, 1);
    r2.rotateY(Math.PI / 4); r2.scale(1.25, 1, 0.95); parts.push([w3At(r2, x, 5.3, z, 0, ry), roof]);
    B(1.2, 2.2, 0.2, x, 1.1, z - 2.3, wood, ry);
  }
  return w3Merge(T, parts);
}
function w3Dungeon(T) {
  const st = 0x77726a, dk = 0x080706, iron = 0x34363a;
  const parts = [];
  // la colline rocheuse dans laquelle il est creusé (le portail s'y adosse, les côtés et l'arrière sont enterrés)
  const hill = w3Bump(new T.IcosahedronGeometry(1, 3), 0.25, 1.6, 5);
  hill.scale(13, 9.5, 11.5);
  hill.translate(0, 0.5, 12.5);
  parts.push([hill, w3Moss(0x6d675e, 2), { smooth: true }]);
  for (const [x, z, r] of [[-7.5, 1.5, 2.4], [7.2, 1, 2], [-5.4, -2.2, 1.1], [6.2, -2.6, 0.9]]) { const g = w3Bump(new T.IcosahedronGeometry(r, 1), 0.3, 1, x); g.scale(1, 0.75, 1); g.translate(x, r * 0.2, z); parts.push([g, w3Moss(0x6d675e, x), { smooth: true }]); }
  // portail : piliers, voûte en claveaux, clé de voûte plus claire
  for (const sx of [-1, 1]) {
    parts.push([w3At(new T.BoxGeometry(1.8, 8, 2.4), sx * 4.1, 2, 0), w3Stone(st, sx), { mason: true }]);
    parts.push([w3At(new T.BoxGeometry(2.4, 0.7, 2.8), sx * 4.1, 5.8, 0), w3Stone(st, sx + 3)]);
  }
  const n = 9;
  for (let k = 0; k < n; k++) {
    const a = Math.PI * (k + 0.5) / n;
    parts.push([w3At(new T.BoxGeometry(1.15, 1.5, 2.4), Math.cos(a) * 3.9, 6.15 + Math.sin(a) * 3.9, 0, 0, 0, a - Math.PI / 2), w3Stone(k === 4 ? 0x8f897f : st, k)]);
  }
  // l'ouverture noire, profonde, et les marches qui y descendent
  parts.push([w3At(new T.BoxGeometry(6.4, 8, 3), 0, 2, 1.6), dk]);
  parts.push([w3At(new T.CylinderGeometry(3.2, 3.2, 3, 16, 1, false, 0, Math.PI), 0, 6, 1.6, Math.PI / 2, 0, Math.PI / 2), dk]);
  for (let k = 0; k < 6; k++) parts.push([w3At(new T.BoxGeometry(6.2, 0.5, 1.0), 0, -0.25 - k * 0.45, -1.4 + k * 0.9), w3Stone(0x6a655e, k, 6)]);
  // herse
  for (let k = 0; k < 7; k++) parts.push([w3At(new T.CylinderGeometry(0.09, 0.09, 6.6, 5), -2.7 + k * 0.9, 3.7, -0.1), iron]);
  for (let k = 0; k < 3; k++) parts.push([w3At(new T.BoxGeometry(6.2, 0.16, 0.16), 0, 1.4 + k * 2.2, -0.1), iron]);
  // supports de torches, sur la face avant des piliers
  for (const x of [-4.1, 4.1]) parts.push([w3At(new T.CylinderGeometry(0.1, 0.07, 1.3, 5), x, 4.4, -1.5, -0.5), 0x3d2c1f]);
  return w3Merge(T, parts);
}
function w3Ruins(T, v) {
  const st = 0xbab3a5, st2 = 0xa69e8f;
  const rnd = w3dRng(91 + Math.floor(v * 1000));
  const parts = [];
  const moss = (c, sd) => w3Moss(c, sd);
  // dallage cassé, enfoncé dans le sol (aucune dalle en l'air)
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
    if (Math.hypot(i, j) > 3.3 || rnd() < 0.22) continue;
    const g = new T.BoxGeometry(2.1, 0.9, 2.1);
    g.rotateY((rnd() - 0.5) * 0.12);
    g.translate(i * 2.25 + (rnd() - 0.5) * 0.2, -0.27 + (rnd() - 0.5) * 0.12, j * 2.25 + (rnd() - 0.5) * 0.2);
    parts.push([g, moss(rnd() < 0.5 ? st : st2, i * 7 + j)]);
  }
  // colonnes cannelées sur leur base ; certaines cassées, une tombée
  const n = 6 + Math.floor(v * 3);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2, r = 5.8, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if ((k + Math.floor(v * 10)) % 4 === 0) {
      for (let d = 0; d < 3; d++) parts.push([w3At(new T.CylinderGeometry(0.72, 0.72, 1.5, 14), x + Math.cos(a + 1.2) * d * 1.55, 0.72, z + Math.sin(a + 1.2) * d * 1.55, 0, -(a + 1.2), Math.PI / 2 + (rnd() - 0.5) * 0.15), moss(st2, k + d), { smooth: true }]);
      parts.push([w3At(new T.BoxGeometry(1.9, 0.6, 1.9), x, 0.3, z), moss(st2, k)]);
      continue;
    }
    const h = 2.2 + ((k * 37 + v * 100) % 6.5);
    parts.push([w3At(new T.BoxGeometry(1.9, 0.6, 1.9), x, 0.3, z), moss(st2, k)]);
    const col = new T.CylinderGeometry(0.66, 0.76, h, 16, Math.max(2, Math.round(h)));
    const p = col.attributes.position;
    for (let i = 0; i < p.count; i++) { const xx = p.getX(i), zz = p.getZ(i), f = 1 - 0.05 * Math.max(0, Math.cos(Math.atan2(zz, xx) * 16)); p.setX(i, xx * f); p.setZ(i, zz * f); }
    parts.push([w3At(col, x, 0.6 + h / 2, z, 0, a), moss(st, k + 3), { smooth: true }]);
    if (h > 6) parts.push([w3At(new T.BoxGeometry(1.8, 0.55, 1.8), x, 0.6 + h + 0.27, z), moss(st2, k + 5)]);
    else parts.push([w3At(new T.CylinderGeometry(0.45, 0.66, 0.5, 9), x, 0.6 + h + 0.2, z, 0.25, a, 0.15), moss(st, k + 6)]);
  }
  // pan de mur en blocs, au profil cassé en escalier
  const wallH = [5, 5, 4, 4, 3, 3, 2, 1].map((q) => Math.max(1, q - Math.floor(rnd() * 2)));
  wallH.forEach((hh, c) => {
    for (let r = 0; r < hh; r++) {
      const x = -4.2 + c * 1.25 + (r % 2 ? 0.62 : 0);
      parts.push([w3At(new T.BoxGeometry(1.2, 0.72, 1.1), x, 0.16 + r * 0.74, -8.2, 0, 0.2 + (rnd() - 0.5) * 0.04), moss(r % 2 ? st : st2, c * 3 + r)]);
    }
  });
  // porche : deux piliers en blocs et le linteau
  for (const z of [3, 7.5]) for (let r = 0; r < 6; r++) parts.push([w3At(new T.BoxGeometry(1.5, 1.08, 1.5), 7 + (rnd() - 0.5) * 0.08, 0.54 + r * 1.1, z, 0, (rnd() - 0.5) * 0.08), moss(st, r + z)]);
  parts.push([w3At(new T.BoxGeometry(1.7, 1.3, 6.2), 7, 7.25, 5.25), moss(st2, 12)]);
  // gravats
  for (let k = 0; k < 7; k++) { const a = rnd() * Math.PI * 2, d = 3 + rnd() * 6; const g = w3Bump(new T.IcosahedronGeometry(0.35 + rnd() * 0.35, 0), 0.25, 2, k); g.translate(Math.cos(a) * d, 0.1, Math.sin(a) * d); parts.push([g, moss(st2, k)]); }
  return w3Merge(T, parts);
}
function w3Statue(T, v) {
  const st = 0xd8d4cb, base = 0x8f897f;
  const parts = [];
  parts.push([w3At(new T.BoxGeometry(5.2, 3, 5.2), 0, -0.9, 0), w3Stone(base, 1)]);
  parts.push([w3At(new T.BoxGeometry(4.2, 0.7, 4.2), 0, 0.95, 0), w3Stone(base, 2)]);
  if (v < 0.5) {  // grande tête de pierre sculptée : crâne long, front, arcades, nez busqué, lèvres, oreilles, coiffe
    const stone = w3Moss(0x857f77, 4);
    const head = new T.SphereGeometry(1, 28, 24);
    const hp = head.attributes.position;
    for (let i = 0; i < hp.count; i++) {
      let x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i);
      x *= 1.35 - 0.25 * Math.max(0, -y);                 // mâchoire carrée, un peu plus étroite en bas
      if (z < -0.55) z = -0.55 - (z + 0.55) * 0.25;       // le visage : presque plat
      if (z > 0.7) z = 0.7 + (z - 0.7) * 0.4;             // l'arrière du crâne
      hp.setXYZ(i, x, y * 3.1, z * 1.25);
    }
    w3Bump(head, 0.025, 1.2, 3);
    head.translate(0, 4.6, 0);
    parts.push([head, stone, { smooth: true }]);
    // arcades et front : une barre arrondie ; le nez : un coin allongé ; les lèvres pincées ; le menton
    parts.push([w3At(new T.CapsuleGeometry(0.3, 2.1, 4, 10), 0, 6.15, -0.72, 0, 0, Math.PI / 2, 1, 1, 0.8), stone, { smooth: true }]);
    const nose = new T.ConeGeometry(0.5, 2.3, 4, 3);
    nose.rotateY(Math.PI / 4); nose.scale(0.75, 1, 0.9);
    nose.translate(0, 4.75, -0.75);
    parts.push([nose, stone, { smooth: true }]);
    for (const [y, w] of [[3.35, 1.5], [3.0, 1.3]]) parts.push([w3At(new T.CapsuleGeometry(0.13, w, 3, 8), 0, y, -0.72, 0, 0, Math.PI / 2), w3Stone(0x6f6962, 7), { smooth: true }]);
    parts.push([w3At(new T.SphereGeometry(0.75, 14, 10), 0, 2.25, -0.35, 0, 0, 0, 1.3, 0.6, 0.9), stone, { smooth: true }]);
    for (const sx of [-1, 1]) parts.push([w3At(new T.CapsuleGeometry(0.25, 2.0, 4, 8), sx * 1.38, 4.9, 0.05, 0, 0, sx * 0.05, 0.7, 1, 1), stone, { smooth: true }]);
    parts.push([w3At(new T.CylinderGeometry(1.25, 1.35, 1.1, 20), 0, 8.15, 0.15), w3Stone(0x8a4a2e, 8), { smooth: true }]);  // coiffe de pierre rouge
    } else {  // une reine de pierre : robe, buste, bras, couronne dorée, épée
    parts.push([w3At(new T.CylinderGeometry(0.9, 1.55, 3.8, 14), 0, 3.2, 0), w3Moss(st, 3), { smooth: true }]);
    parts.push([w3At(new T.CylinderGeometry(0.72, 0.9, 1.7, 12), 0, 5.95, 0), w3Stone(st, 4), { smooth: true }]);
    parts.push([w3At(new T.SphereGeometry(0.95, 12, 8), 0, 6.9, 0, 0, 0, 0, 1.15, 0.5, 0.85), w3Stone(st, 5), { smooth: true }]);
    parts.push([w3At(new T.CylinderGeometry(0.22, 0.26, 0.5, 8), 0, 7.2, 0), w3Stone(st, 6), { smooth: true }]);
    parts.push([w3At(new T.SphereGeometry(0.58, 14, 10), 0, 7.85, 0, 0, 0, 0, 0.9, 1.1, 0.95), w3Stone(st, 7), { smooth: true }]);
    parts.push([w3Limb(T, [0.85, 6.4, 0], [1.25, 4.8, -0.6], 0.24, 0.2, 8), w3Stone(st, 8), { smooth: true }]);
    parts.push([w3Limb(T, [-0.85, 6.4, 0], [-0.4, 5.1, -0.95], 0.24, 0.2, 8), w3Stone(st, 9), { smooth: true }]);
    parts.push([w3At(new T.BoxGeometry(0.16, 3.6, 0.5), 1.3, 3.2, -0.7), w3Stone(0xbfbab0, 10)]);
    parts.push([w3At(new T.BoxGeometry(1.1, 0.18, 0.3), 1.3, 4.95, -0.7), w3Stone(0xbfbab0, 11)]);
    parts.push([w3At(new T.CylinderGeometry(0.52, 0.48, 0.35, 10, 1, true), 0, 8.45, 0), 0xc9a54a]);
    for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; parts.push([w3At(new T.ConeGeometry(0.1, 0.35, 4), Math.cos(a) * 0.5, 8.78, Math.sin(a) * 0.5), 0xd6b452]); }
  }
  return w3Merge(T, parts);
}
function w3Mushroom(T, v) {
  const caps = [[0xc8231f, 0xb81a17], [0x8a5a36, 0x74492a], [0x7b4ae0, 0x34c8e6]][v];
  const parts = [[w3At(new T.CylinderGeometry(0.11, 0.16, 1.1, 10), 0, 0.3, 0), (x, y) => [0.93, 0.9, 0.84].map((c) => c * (0.7 + 0.3 * w3C01(y)))]];
  const cap = new T.SphereGeometry(0.55, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  cap.scale(1, 0.62, 1); cap.translate(0, 0.82, 0);
  parts.push([cap, (x, y, z) => { const t = w3C01((Math.hypot(x, z)) / 0.55); return w3Mix(w3Hex(caps[0]), w3Hex(caps[1]), t).map((c) => c * (0.8 + 0.3 * w3N3(x * 9, y * 9, z * 9, v))); }, { smooth: true }]);
  parts.push([w3At(new T.CylinderGeometry(0.54, 0.54, 0.04, 16), 0, 0.81, 0), v === 2 ? 0x9ff0ff : 0xe8dcc8]);
  if (v !== 1) for (let k = 0; k < 7; k++) { const a = k * 2.4, r = 0.18 + (k % 3) * 0.1; const y = 0.82 + 0.34 * Math.sqrt(Math.max(0, 1 - (r / 0.55) ** 2)); parts.push([w3At(new T.SphereGeometry(0.06, 6, 3), Math.cos(a) * r, y, Math.sin(a) * r, 0, 0, 0, 1, 0.4, 1), v === 2 ? 0xd9fbff : 0xfaf6ee]); }
  return w3Merge(T, parts);
}
function w3Parasol(T, v) {
  const col = [0xd8342c, 0x2f6fd0, 0xf2b631, 0x22a39b][Math.min(3, Math.floor(v * 4))];
  const cn = new T.ConeGeometry(1.7, 0.6, 12, 1);
  cn.translate(0, 2.45, 0);
  const parts = [[w3At(new T.CylinderGeometry(0.04, 0.05, 2.9, 6), 0, 1.0, 0), 0xe8e4dc],
    [cn, (x, y, z) => ((Math.round((Math.atan2(z, x) / (Math.PI * 2)) * 12 + 12.5) % 2) ? w3Hex(col) : [0.96, 0.95, 0.92])],
    [w3At(new T.BoxGeometry(0.9, 0.03, 1.8), 1.4, 0.02, 0.4, 0, 0.2), w3Hex(col).map((c) => Math.min(1, c * 0.8 + 0.2))]];
  // transat : cadre en bois et toile rayée tendue en courbe (assise puis dossier)
  const chair = (x) => {
    const C = new T.CatmullRomCurve3([new T.Vector3(0, 0.3, 0.75), new T.Vector3(0, 0.33, 0.1), new T.Vector3(0, 0.42, -0.35), new T.Vector3(0, 0.95, -0.85)]);
    const cloth = new T.PlaneGeometry(0.56, 1, 10, 16);
    const cp = cloth.attributes.position;
    for (let i = 0; i < cp.count; i++) { const u = cp.getY(i) + 0.5; const q = C.getPoint(1 - u); cp.setXYZ(i, x + cp.getX(i), q.y, q.z); }
    const stripes = (px) => (Math.floor((px - x + 0.28) * 14) % 2 ? w3Hex(col) : [0.96, 0.95, 0.92]);
    const back = cloth.clone();  // la toile se voit des deux côtés
    const bi = back.index.array;
    for (let i = 0; i < bi.length; i += 3) { const t = bi[i]; bi[i] = bi[i + 2]; bi[i + 2] = t; }
    parts.push([cloth, stripes], [back, (px) => stripes(px).map((c) => c * 0.85)]);
    for (const sd of [-0.3, 0.3]) {
      parts.push([new T.TubeGeometry(C, 16, 0.025, 5), 0x9a6b42]);  // longerons
      parts[parts.length - 1][0].translate(x + sd, -0.01, 0);
      parts.push([w3Limb(T, [x + sd, 0, 0.72], [x + sd, 0.3, 0.75], 0.025, 0.025, 5), 0x9a6b42]);
      parts.push([w3Limb(T, [x + sd, 0, -0.1], [x + sd, 0.33, 0.1], 0.025, 0.025, 5), 0x9a6b42]);
      parts.push([w3Limb(T, [x + sd, 0, -0.75], [x + sd, 0.62, -0.62], 0.025, 0.025, 5), 0x9a6b42]);
    }
  };
  chair(-1.2);
  return w3Merge(T, parts);
}
function w3HeartArch(T, v) {
  const pts = [];
  for (let k = 0; k < 64; k++) {
    const t = (k / 64) * Math.PI * 2;
    pts.push(new T.Vector3(16 * Math.sin(t) ** 3 * 0.2, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * 0.2 + 3.75, 0));
  }
  const curve = new T.CatmullRomCurve3(pts, true);
  const parts = [[new T.TubeGeometry(curve, 96, 0.26, 7, true), 0x3d6e2c, { smooth: true }]];
  const rnd = w3dRng(31 + Math.floor(v * 100));
  for (let k = 0; k < 46; k++) {  // roses le long de l'arche
    const p = curve.getPoint(k / 46);
    const g = w3Bump(new T.IcosahedronGeometry(0.24 + rnd() * 0.1, 1), 0.25, 8, k);
    g.translate(p.x + (rnd() - 0.5) * 0.2, p.y + (rnd() - 0.5) * 0.2, (rnd() - 0.5) * 0.35);
    parts.push([g, [0xd6204a, 0xf05a7e, 0xffb3c6, 0xc0123a][k % 4], { smooth: true }]);
  }
  parts.push([w3At(new T.BoxGeometry(2.2, 1.2, 1.3), 0, 0.1, 0), w3Stone(0xbdb3a6, 3, 1)]);
  return w3Merge(T, parts);
}
// la ville : tous les immeubles en une géométrie (fenêtres dessinées au pixel), plus les trottoirs
function w3City(T, w, list) {
  const C = w.city, parts = [];
  const pal = { tour: [0x3e5868, 0x4b6676, 0x31495a, 0x5d7482], immeuble: [0xa39787, 0x8f5d4a, 0xbbb1a2, 0x737980, 0x9a7b62], maison: [0xd9ccb6, 0xcaa58c, 0xe4d8c4] };
  const B = (wd, h, d, x, y, z, c, mode = 0) => parts.push([w3At(new T.BoxGeometry(wd, h, d), x, y, z), typeof c === 'number' ? c : c, { mason: mode }]);
  for (const o of list) {
    const cs = pal[o.t], c = cs[Math.floor(o.v * cs.length) % cs.length];
    const y0 = o.y - 2;
    if (o.t === 'tour') {
      B(o.w, o.h + 2, o.d, o.x, y0 + (o.h + 2) / 2, o.z, c, 3);
      B(o.w + 0.5, 4.6, o.d + 0.5, o.x, o.y + 2.3, o.z, 0x2a2d31, 4);
      const k = 0.72, ch = Math.max(3, o.h * 0.08);
      B(o.w * k, ch, o.d * k, o.x, o.y + o.h + ch / 2, o.z, 0x9aa3a8, 2);
      parts.push([w3At(new T.CylinderGeometry(0.15, 0.25, o.h * 0.12, 5), o.x, o.y + o.h + ch + o.h * 0.06, o.z), 0x8c8f93]);
    } else if (o.t === 'immeuble') {
      B(o.w, o.h + 2, o.d, o.x, y0 + (o.h + 2) / 2, o.z, c, 2);
      B(o.w + 0.4, 4.6, o.d + 0.4, o.x, o.y + 2.3, o.z, 0x3a3631, 4);
      for (const [dx, dz, ww, dd] of [[0, o.d / 2 - 0.2, o.w, 0.4], [0, -o.d / 2 + 0.2, o.w, 0.4], [o.w / 2 - 0.2, 0, 0.4, o.d], [-o.w / 2 + 0.2, 0, 0.4, o.d]]) B(ww, 1.1, dd, o.x + dx, o.y + o.h + 0.55, o.z + dz, 0x8a8580);
      B(o.w * 0.3, 2.2, o.d * 0.25, o.x - o.w * 0.18, o.y + o.h + 1.1, o.z + o.d * 0.15, 0x9c9893);
      parts.push([w3At(new T.CylinderGeometry(1.1, 1.1, 2.4, 10), o.x + o.w * 0.25, o.y + o.h + 1.6, o.z - o.d * 0.2), 0x6f5a48]);
    } else {
      B(o.w, o.h + 2, o.d, o.x, y0 + (o.h + 2) / 2, o.z, c, 2);
      const r2 = new T.CylinderGeometry(0.01, 1, 1, 4, 1);
      r2.rotateY(Math.PI / 4); r2.scale(o.w * 0.74, Math.min(o.w, o.d) * 0.45, o.d * 0.74); r2.translate(o.x, o.y + o.h + Math.min(o.w, o.d) * 0.225, o.z);
      parts.push([r2, o.v < 0.5 ? 0x7a3a2e : 0x4c4f55]);
    }
  }
  // trottoirs : un bloc de pavés par îlot (un anneau autour des parcs)
  const top = 0.2, inner = C.B - C.road;
  for (let i = 0; i < C.n; i++) for (let j = 0; j < C.n; j++) {
    const bx = C.x0 + (i + 0.5) * C.B, bz = C.z0 + (j + 0.5) * C.B;
    if (C.parks.has(`${i},${j}`)) {
      for (const [dx, dz, ww, dd] of [[0, inner / 2 - C.walk / 2, inner, C.walk], [0, -inner / 2 + C.walk / 2, inner, C.walk], [inner / 2 - C.walk / 2, 0, C.walk, inner], [-inner / 2 + C.walk / 2, 0, C.walk, inner]]) B(ww, 0.6, dd, bx + dx, C.y + top - 0.3, bz + dz, 0xa9a59e);
    } else B(inner, 0.6, inner, bx, C.y + top - 0.3, bz, 0xa9a59e);
  }
  return w3Merge(T, parts);
}
function w3Lantern(T) {
  const iron = 0x26231f, glass = 0xffd27a;
  const parts = [];
  // socle mouluré, fût cannelé, bagues
  parts.push([w3At(new T.CylinderGeometry(0.34, 0.4, 0.3, 12), 0, 0.0, 0), w3Stone(0x6a645c, 1, 1)]);
  parts.push([w3At(new T.CylinderGeometry(0.2, 0.26, 0.35, 12), 0, 0.3, 0), iron, { smooth: true }]);
  const shaft = new T.CylinderGeometry(0.075, 0.1, 2.7, 16, 1);
  const sp = shaft.attributes.position;
  for (let i = 0; i < sp.count; i++) { const x = sp.getX(i), z = sp.getZ(i), a = Math.atan2(z, x), f = 1 + 0.12 * Math.cos(a * 8); sp.setX(i, x * f); sp.setZ(i, z * f); }
  shaft.translate(0, 1.8, 0);
  parts.push([shaft, iron]);
  for (const y of [0.5, 3.1]) parts.push([w3At(new T.TorusGeometry(0.1, 0.03, 6, 14), 0, y, 0, Math.PI / 2), iron, { smooth: true }]);
  // bras en col de cygne avec une volute
  const arm = new T.CatmullRomCurve3([new T.Vector3(0, 2.95, 0), new T.Vector3(0.15, 3.3, 0), new T.Vector3(0.5, 3.42, 0), new T.Vector3(0.78, 3.3, 0), new T.Vector3(0.82, 3.12, 0)]);
  parts.push([new T.TubeGeometry(arm, 20, 0.035, 6), iron, { smooth: true }]);
  const curl = new T.CatmullRomCurve3(Array.from({ length: 10 }, (_, k) => { const a = k * 0.7, r = 0.16 - k * 0.013; return new T.Vector3(0.2 + Math.cos(a) * r, 3.05 + Math.sin(a) * r, 0); }));
  parts.push([new T.TubeGeometry(curl, 18, 0.018, 5), iron, { smooth: true }]);
  // lanterne : vitres qui brillent, montants, chapeau et fleuron
  const lx = 0.82, ly = 2.68;
  parts.push([w3At(new T.CylinderGeometry(0.2, 0.15, 0.46, 6), lx, ly, 0), glass]);
  for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; parts.push([w3Limb(T, [lx + Math.cos(a) * 0.15, ly - 0.24, Math.sin(a) * 0.15], [lx + Math.cos(a) * 0.205, ly + 0.24, Math.sin(a) * 0.205], 0.014, 0.014, 4), iron]); }
  parts.push([w3At(new T.CylinderGeometry(0.17, 0.12, 0.07, 6), lx, ly - 0.27, 0), iron]);
  parts.push([w3At(new T.ConeGeometry(0.29, 0.26, 6), lx, ly + 0.36, 0), iron, { smooth: false }]);
  parts.push([w3At(new T.SphereGeometry(0.045, 8, 6), lx, ly + 0.52, 0), iron, { smooth: true }]);
  parts.push([w3At(new T.CylinderGeometry(0.012, 0.012, 0.16, 4), lx, ly + 0.43 + 0.08, 0), iron]);
  return w3Merge(T, parts);
}

// ---------- le sol : chaque pixel calcule sa matière (herbe, sable, roche, neige, berge, dalles, champ en rangs)
// avec des bords nets mais irréguliers, du détail fin près de la caméra (qui s'efface au loin : pas de scintillement)
// et un petit relief qui accroche la lumière (normale perturbée). Le maillage ne garde que les zones (aOv, aOk).
const W3_GROUND_GLSL = `
float w3gh(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float w3gn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(w3gh(i), w3gh(i + vec2(1.0, 0.0)), u.x), mix(w3gh(i + vec2(0.0, 1.0)), w3gh(i + vec2(1.0, 1.0)), u.x), u.y); }
float w3gf(vec2 p){ return w3gn(p) * 0.5 + w3gn(p * 2.03 + 17.1) * 0.3 + w3gn(p * 4.01 + 41.7) * 0.2; }
// cellules (pierres, mottes) : distance au point le plus proche
float w3cell(vec2 p){ vec2 i = floor(p), f = fract(p); float d = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(float(x), float(y)); vec2 r = o + vec2(w3gh(i + o), w3gh(i + o + 7.7)) - f; d = min(d, dot(r, r)); }
  return sqrt(d); }
vec3 w3bump(vec3 pos, vec3 n, float h){
  vec3 sx = dFdx(pos), sy = dFdy(pos); vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1); vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - grad); }
`;
function w3GroundMat(T, w) {
  const P = w.palette || [[0.4, 0.6, 0.25], [0.3, 0.5, 0.2], [0.8, 0.75, 0.55], [0.5, 0.48, 0.45], [0.95, 0.96, 0.98], [0.45, 0.35, 0.24]];
  const lin = (c) => new T.Color().setRGB(c[0], c[1], c[2], T.SRGBColorSpace);
  const F = w.fieldInfo || { ca: 1, sa: 0, row: 3, fw: 40, fd: 26, gap: 2.4 };
  const mat = new T.MeshLambertMaterial({ color: 0xffffff });
  const sc = w.L / 480;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uG0: { value: lin(P[0]) }, uG1: { value: lin(P[1]) }, uSand: { value: lin(P[2]) }, uRock: { value: lin(P[3]) }, uSnow: { value: lin(P[4]) }, uDirt: { value: lin(P[5]) },
      uWater: { value: w.water }, uBeach: { value: w.beach ?? 1.5 }, uSnowY: { value: w.snowY ?? 1e6 }, uSc: { value: sc },
      uFA: { value: new T.Vector2(F.ca, F.sa) }, uFRow: { value: F.row }, uFSize: { value: new T.Vector3(F.fw, F.fd, F.gap) },
      uBare: { value: ['desert', 'canyon', 'volcan', 'neige'].includes(w.cfg.biome) ? 1 : 0 },
    });
    sh.vertexShader = `attribute vec4 aOv; attribute float aOk; varying vec4 vOv; varying float vOk; varying vec3 vW3P; varying vec3 vW3N;\n${sh.vertexShader}`
      .replace('#include <project_vertex>', 'vOv = aOv; vOk = aOk; vW3P = (modelMatrix * vec4(transformed, 1.0)).xyz; vW3N = normalize(mat3(modelMatrix) * objectNormal);\n#include <project_vertex>');
    sh.fragmentShader = `uniform vec3 uG0, uG1, uSand, uRock, uSnow, uDirt; uniform float uWater, uBeach, uSnowY, uSc, uFRow, uBare; uniform vec2 uFA; uniform vec3 uFSize;
varying vec4 vOv; varying float vOk; varying vec3 vW3P; varying vec3 vW3N;
${W3_GROUND_GLSL}
vec3 w3ground(out float hbOut){
  float hb = 0.0;
  vec2 p = vW3P.xz / uSc;
  float fw = max(length(fwidth(p)), 1e-4);             // mètres par pixel
  #define DF(f) (1.0 - smoothstep(0.22, 0.7, fw * (f)))  // détail visible à cette fréquence ?
  float macro = w3gf(p * 0.013), meso = w3gf(p * 0.11), micro = w3gn(p * 1.9) * 0.6 + w3gn(p * 4.7 + 3.1) * 0.4, fine = w3gn(p * 14.0 + 9.3);
  vec3 nn = normalize(vW3N);
  float tanv = sqrt(max(1.0 - nn.y * nn.y, 0.0)) / max(nn.y, 0.05);
  float y = vW3P.y;
  // herbe : deux verts du lieu, taches sèches et sombres, mottes, brins au pixel près de la caméra
  vec3 grass = mix(uG0, uG1, smoothstep(0.32, 0.72, macro));
  float dryP = smoothstep(0.55, 0.75, w3gf(p * 0.035 + 7.0) * 0.75 + meso * 0.25);
  grass = mix(grass, grass * vec3(1.35, 1.12, 0.62), dryP * 0.55);
  grass = mix(vec3(dot(grass, vec3(0.2126, 0.7152, 0.0722))), grass, 0.8);  // un vert naturel, pas fluo
  grass *= 0.84 + 0.28 * meso;
  float clump = DF(1.9) > 0.0 ? 1.0 - w3cell(p * 0.9 + (micro - 0.5) * 0.6) : 0.5;  // calculé seulement s'il se voit
  grass *= mix(1.0, 0.9 + 0.14 * clump + 0.16 * (micro - 0.5), DF(1.9));
  float blades = w3gn(p * vec2(26.0, 7.0) + fine) * 0.5 + w3gn(p.yx * vec2(29.0, 8.0)) * 0.5;
  grass *= mix(1.0, 0.78 + 0.42 * blades, DF(26.0));
  hb += (clump * 0.02 + micro * 0.015 + blades * 0.012 * DF(26.0)) * (1.0 - uBare);
  // sable (plage) : bord net et irrégulier, sable mouillé près de l'eau, rides
  float edge = (w3gf(p * 0.09) - 0.5) * 1.2 + (micro - 0.5) * 0.25;
  float sandM = 1.0 - smoothstep(-0.08, 0.08, y - (uWater + uBeach) - edge);
  float rip = sin(dot(p, vec2(0.83, 0.55)) * 3.1 + w3gn(p * 0.6) * 6.0) * 0.5 + 0.5;
  vec3 sand = uSand * (0.9 + 0.14 * meso + 0.08 * (micro - 0.5)) * mix(1.0, 0.9 + 0.12 * rip, DF(1.0));
  sand *= mix(1.0, 0.88 + 0.24 * fine, DF(14.0));
  float wet = 1.0 - smoothstep(uWater + 0.05, uWater + 0.55 + 0.3 * micro, y);
  sand = mix(sand, sand * vec3(0.62, 0.6, 0.6), wet);
  // roche sur les pentes : strates, fissures, éclats
  float rk = smoothstep(0.66, 0.78, tanv + (macro - 0.5) * 0.45 + (micro - 0.5) * 0.18);
  float strata = w3gn(vec2(y * 1.6 / uSc, dot(p, vec2(0.04, 0.03))));
  float crack = rk > 0.0 ? smoothstep(0.0, 0.08, w3cell(vec2(p.x + p.y, y / uSc) * 0.7) - 0.02) : 1.0;
  vec3 rock = uRock * (0.62 + 0.48 * strata) * (0.82 + 0.3 * micro) * mix(0.55, 1.0, crack);
  rock *= mix(1.0, 0.85 + 0.3 * fine, DF(14.0));
  // neige : au-dessus de la limite (irrégulière), pas sur les parois raides
  float snowM = smoothstep(-0.6, 0.6, y - uSnowY + (macro - 0.5) * 14.0 * uSc) * (1.0 - smoothstep(0.75, 1.15, tanv));
  vec3 snow = uSnow * (0.93 + 0.07 * meso + 0.05 * micro);
  vec3 col = grass;
  col = mix(col, sand, sandM);
  col = mix(col, snow, snowM);
  hb = mix(hb, rip * 0.03 * DF(1.0) + fine * 0.01, sandM);
  // zones gardées par le maillage : berges (boue, galets), dalles de la ville, champs plantés en rangs
  float ovM = smoothstep(0.42, 0.58, vOv.a + (micro - 0.5) * 0.3 + (meso - 0.5) * 0.2);
  if (ovM > 0.0) {
    vec3 oc = pow(vOv.rgb, vec3(2.2));  // couleurs du maillage en sRGB
    vec3 ovc;
    if (vOk > 1.5) {  // dalles
      vec2 t = p / 2.2; vec2 ft = abs(fract(t) - 0.5);
      float joint = smoothstep(0.47, 0.5, max(ft.x, ft.y));
      ovc = oc * (0.9 + 0.12 * w3gh(floor(t)) + 0.08 * micro) * mix(1.0, 0.7, joint * DF(0.45));
      hb = mix(hb, -joint * 0.02 * DF(0.45), ovM);
    } else if (vOk > 0.5) {  // champ : rangs de fleurs sur une terre brune, chemins entre les parcelles
      vec2 q = vec2(dot(vW3P.xz, uFA), dot(vW3P.xz, vec2(-uFA.y, uFA.x)));
      float d = abs(fract(q.y / uFRow + 0.5) - 0.5);
      float rowM = 1.0 - smoothstep(0.17, 0.3, d);
      vec3 soil = uDirt * (0.7 + 0.2 * micro);
      vec3 flo = mix(uG1 * 0.7, oc * 0.62, 0.62) * (0.8 + 0.3 * meso) * (0.85 + 0.3 * fine);  // feuilles et fleurs
      ovc = mix(mix(soil, flo, 0.5), mix(soil, flo, rowM), DF(1.0 / uFRow * uSc));
      vec2 fq = mod(q, uFSize.xy);
      float inF = step(uFSize.z, fq.x) * step(fq.x, uFSize.x - uFSize.z) * step(uFSize.z, fq.y) * step(fq.y, uFSize.y - uFSize.z);
      ovc = mix(grass * 0.95, ovc, inF);
      hb = mix(hb, rowM * 0.12 * inF, ovM);
    } else {  // berge : boue humide et galets
      float pebble = 1.0 - w3cell(p * 2.4);
      ovc = oc * (0.62 + 0.2 * meso) * mix(1.0, 0.75 + 0.5 * smoothstep(0.55, 0.8, pebble), DF(2.4));
      hb = mix(hb, smoothstep(0.55, 0.8, pebble) * 0.04, ovM);
    }
    col = mix(col, ovc, ovM);
  }
  col = mix(col, rock, rk * (1.0 - ovM * 0.7));
  hb = mix(hb, (strata * 0.3 + (1.0 - crack) * -0.25 + micro * 0.1) * DF(0.7), rk);
  col *= mix(0.68, 1.0, smoothstep(uWater + 0.05, uWater + 0.9, y));
  hbOut = hb;
  return col;
}
${sh.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
  float w3hb = 0.0;
  diffuseColor.rgb = w3ground(w3hb);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  normal = w3bump(-vViewPosition, normal, w3hb * 1.4);`);
  };
  return mat;
}
// effets par élément : glitch (morceaux décalés), lueur (brille, plus fort sur les kicks), pulse (gonfle sur les kicks)
const W3_NOISE_GLSL = `float w3hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float w3vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(w3hh(i), w3hh(i + vec2(1.0, 0.0)), f.x), mix(w3hh(i + vec2(0.0, 1.0)), w3hh(i + vec2(1.0, 1.0)), f.x), f.y); }
`;
// effets par élément : glitch (morceaux décalés), lueur (brille, plus fort sur les kicks), pulse (gonfle sur les kicks)
// + le vent dans les arbres et l'herbe, et les joints de maçonnerie des murs (userData.wind / userData.mason)
function w3Fx(mat, fx, U, glow) {
  if (glow) { mat.emissive = new W3T.Color(glow); mat.emissiveIntensity = 0.9; }
  const ud = mat.userData, inst = ud.inst;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uT = U.uT; sh.uniforms.uKick = U.uKick;
    sh.vertexShader = `uniform float uT; uniform float uKick;\nfloat w3h(float n){return fract(sin(n)*43758.5453);}\n${ud.mason ? 'attribute float aMason; varying vec3 vW3P; varying vec3 vW3N; varying float vW3M;\n' : ''}${sh.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      ${ud.wind ? `{ ${inst ? 'float ph = instanceMatrix[3].x * 0.071 + instanceMatrix[3].z * 0.053;' : 'float ph = 0.0;'}
        float k = max(position.y - ${(ud.windBase ?? 0.8).toFixed(2)}, 0.0); k *= k * ${ud.wind.toFixed(4)};
        transformed.x += (sin(uT * 1.35 + ph) + 0.35 * sin(uT * 3.1 + ph * 2.0)) * k;
        transformed.z += cos(uT * 1.1 + ph * 1.3) * k * 0.6; }` : ''}
      ${fx === 'pulse' ? 'transformed *= 1.0 + uKick * 0.22;' : ''}
      ${fx === 'glitch' ? `{ float row = floor(transformed.y * 1.7); float k = floor(uT * 14.0);
        float r = w3h(row * 7.13 + k * 1.31 ${inst ? '+ float(gl_InstanceID) * 3.7' : ''});
        if (r > 0.82 - uKick * 0.25) transformed.x += (w3h(row + k) - 0.5) * (1.2 + uKick * 2.5);
        if (w3h(k * 0.77 ${inst ? '+ float(gl_InstanceID)' : ''}) > 0.985) transformed *= 0.0; }` : ''}`);
    if (ud.mason) {
      sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', 'vW3P = (modelMatrix * vec4(transformed, 1.0)).xyz; vW3N = normalize(mat3(modelMatrix) * objectNormal); vW3M = aMason;\n#include <project_vertex>');
      // joints entre les pierres (projection selon la face), chaque pierre d'une teinte un peu différente
      sh.uniforms.uNight = U.uNight; sh.uniforms.uWinDay = U.uWinDay; sh.uniforms.uCityY = U.uCityY;
      sh.fragmentShader = `uniform float uNight, uCityY; uniform vec3 uWinDay; varying vec3 vW3P; varying vec3 vW3N; varying float vW3M;\n${sh.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
        float w3lit = 0.0;
        if (vW3M > 1.5) {  // façades : fenêtres (2), verre (3), vitrines du rez-de-chaussée (4) ; allumées au hasard la nuit
          vec3 an = abs(normalize(vW3N));
          if (an.y < 0.5) {
            float u = an.x > an.z ? vW3P.z : vW3P.x;
            float y = vW3P.y - uCityY;
            vec2 cell = vec2(floor(u / 2.8), floor(y / 3.3));
            vec2 f = vec2(fract(u / 2.8), fract(y / 3.3));
            float win = vW3M > 3.5 ? step(0.05, f.x) * step(f.x, 0.95) * step(0.6, y) * step(y, 3.7)
              : vW3M > 2.5 ? step(0.04, f.x) * step(f.x, 0.96) * step(0.12, f.y) * step(f.y, 0.9)
              : step(0.24, f.x) * step(f.x, 0.76) * step(0.28, f.y) * step(f.y, 0.84);
            win *= step(4.8, y) + step(3.5, vW3M);
            float id = fract(sin(dot(cell + floor(vW3P.xz / 40.0) * 13.0 + (an.x > an.z ? 7.0 : 0.0), vec2(12.9898, 78.233))) * 43758.5453);
            diffuseColor.rgb = mix(diffuseColor.rgb, uWinDay * (0.7 + 0.6 * id), win * 0.92);
            w3lit = win * (vW3M > 3.5 ? uNight : step(1.0 - uNight * 0.55, id) * (0.55 + 0.45 * fract(id * 7.31)));
          }
        } else if (vW3M > 0.5) {
          vec3 an = abs(normalize(vW3N));
          vec2 q = an.y > max(an.x, an.z) ? vW3P.xz * vec2(1.0, 2.0) : (an.x > an.z ? vW3P.zy : vW3P.xy);
          float row = floor(q.y / 0.78);
          float bx = (q.x + mod(row, 2.0) * 0.85) / 1.7;
          vec2 f = vec2(fract(bx), fract(q.y / 0.78));
          float m = smoothstep(0.0, 0.04, f.x) * smoothstep(1.0, 0.96, f.x) * smoothstep(0.0, 0.08, f.y) * smoothstep(1.0, 0.92, f.y);
          float id = fract(sin(dot(vec2(floor(bx), row), vec2(12.9898, 78.233))) * 43758.5453);
          diffuseColor.rgb *= mix(0.52, 0.86 + 0.26 * id, m);
        }`);
    }
    if (ud.mason) sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += vec3(1.0, 0.62, 0.3) * w3lit * 0.85;`);
    // lueur : l'élément brille de sa propre couleur, plus fort sur les kicks
    if (fx === 'lueur' || glow) sh.fragmentShader = `uniform float uKick;\n${sh.fragmentShader}`.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${ud.glowMask ? 'totalEmissiveRadiance *= smoothstep(0.18, 0.45, max(vColor.r, max(vColor.g, vColor.b)));' : ''}
      totalEmissiveRadiance *= 1.0 + uKick * 1.6;
      ${fx === 'lueur' ? 'totalEmissiveRadiance += diffuseColor.rgb * (0.3 + uKick * 0.8);' : ''}`);
  };
  mat.customProgramCacheKey = () => `w3-${fx}-${glow ? 1 : 0}-${inst ? 1 : 0}-${ud.wind || 0}-${ud.windBase ?? 0.8}-${ud.mason ? 1 : 0}-${ud.glowMask ? 1 : 0}`;
  return mat;
}

// L'étalonnage, en un passage : glitch d'image, flou / netteté / lueur, exposition, température, teinte,
// noirs, contraste, couleur des ombres et des hautes lumières, saturation, garder une couleur (le reste
// en gris ou en noir) et la décaler, vignette, grain.
const W3_POST_FS = `
precision highp float;
uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uTime, uKick, uFlash;
uniform float uExposure, uContrast, uSat, uTemp, uTint, uBlacks, uSh, uShHue, uHi, uHiHue;
uniform float uKeep, uKeepHue, uKeepW, uKeepBlack, uHueShift, uVig, uGrain, uBlur, uSharp, uGlitch, uGlitchKick, uBloom, uGreen, uScan;
varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
vec3 hue2rgb(float h){ h = fract(h/360.0); return clamp(abs(mod(h*6.0+vec3(0,4,2),6.0)-3.0)-1.0, 0.0, 1.0); }
vec3 rgb2hsv(vec3 c){ vec4 K=vec4(0.,-1./3.,2./3.,-1.); vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g)); vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r)); float d=q.x-min(q.w,q.y); float e=1.0e-10; return vec3(abs(q.z+(q.w-q.y)/(6.0*d+e)), d/(q.x+e), q.x); }
vec3 hsv2rgb(vec3 c){ vec3 p=abs(fract(c.xxx+vec3(1.,2./3.,1./3.))*6.0-3.0); return c.z*mix(vec3(1.0),clamp(p-1.0,0.0,1.0),c.y); }
vec3 tap(vec2 uv){ return texture2D(tDiffuse, uv).rgb; }
void main(){
  vec2 uv = vUv;
  float g = uGlitch * (uGlitchKick > 0.5 ? (0.12 + uKick * 1.1) : 1.0);
  float k = floor(uTime * 18.0);
  if (g > 0.001) {
    float row = floor(uv.y * 28.0);
    if (hash(vec2(row, k)) < g * 0.45) uv.x += (hash(vec2(row * 3.1, k)) - 0.5) * 0.16 * g;
    if (hash(vec2(k, 9.0)) < g * 0.12) uv.y += (hash(vec2(k, 2.0)) - 0.5) * 0.05;
    if (uGreen > 0.5) {  // DA greenglitch : des blocs qui sautent (compression qui casse)
      vec2 bl = floor(uv * vec2(7.0, 26.0));
      if (hash(bl + k * 1.7) < g * 0.3) uv.x += (hash(bl * 1.3 + k) - 0.5) * 0.09;
    }
  }
  float ca = g * 0.014;
  vec3 col = vec3(tap(uv + vec2(ca, 0.0)).r, tap(uv).g, tap(uv - vec2(ca, 0.0)).b);
  vec2 px = 1.0 / uRes;
  float r = 1.0 + uBlur * 9.0;
  vec3 bl = vec3(0.0);
  for (int i = 0; i < 8; i++) { float a = float(i) * 0.785398; bl += tap(uv + vec2(cos(a), sin(a)) * px * r); }
  bl /= 8.0;
  vec3 near = (tap(uv + vec2(px.x, 0.0)) + tap(uv - vec2(px.x, 0.0)) + tap(uv + vec2(0.0, px.y)) + tap(uv - vec2(0.0, px.y))) * 0.25;
  col = mix(col, bl, clamp(uBlur * 1.4, 0.0, 1.0));
  col += (col - near) * uSharp * 2.2;
  col += max(bl - 0.75, 0.0) * uBloom * 2.5;
  col = max(col, 0.0) * pow(2.0, uExposure * 1.5) * (1.0 + uFlash * 1.8);
  col = aces(col);
  col = pow(col, vec3(1.0 / 2.2));
  col *= vec3(1.0 + uTemp * 0.12, 1.0 - uTint * 0.08, 1.0 - uTemp * 0.12);
  col.rb *= 1.0 + uTint * 0.04;
  if (uBlacks > 0.0) col = max(col - uBlacks * 0.14, 0.0) / (1.0 - uBlacks * 0.14); else col = col * (1.0 + uBlacks * 0.14) - uBlacks * 0.14;
  col = (col - 0.5) * (1.0 + uContrast) + 0.5;
  float l = dot(clamp(col, 0.0, 1.0), vec3(0.2126, 0.7152, 0.0722));
  col += (hue2rgb(uShHue) - 0.5) * uSh * 0.35 * (1.0 - l) * (1.0 - l);
  col += (hue2rgb(uHiHue) - 0.5) * uHi * 0.3 * l * l;
  col = mix(vec3(l), col, 1.0 + uSat);
  col = clamp(col, 0.0, 1.0);
  vec3 hsv = rgb2hsv(col);
  if (uKeep > 0.5) {
    float d = abs(mod(hsv.x * 360.0 - uKeepHue + 540.0, 360.0) - 180.0);
    float m = smoothstep(uKeepW * 0.5, uKeepW * 0.3, d) * smoothstep(0.06, 0.18, hsv.y);
    vec3 kept = hsv2rgb(vec3(fract(hsv.x + uHueShift / 360.0), hsv.y, hsv.z));
    vec3 rest = uKeepBlack > 0.5 ? vec3(l * 0.06) : vec3(l);
    col = mix(rest, kept, m);
  } else if (abs(uHueShift) > 0.5) col = hsv2rgb(vec3(fract(hsv.x + uHueShift / 360.0), hsv.y, hsv.z));
  if (uGreen > 0.001) {  // vert et noir : noirs francs, verts profonds, hautes lumières vert pâle
    float L = pow(smoothstep(0.02, 0.9, dot(col, vec3(0.2126, 0.7152, 0.0722))), 0.85);
    vec3 gr = L < 0.2 ? mix(vec3(0.0, 0.008, 0.003), vec3(0.02, 0.2, 0.075), L / 0.2)
      : L < 0.58 ? mix(vec3(0.02, 0.2, 0.075), vec3(0.15, 0.76, 0.31), (L - 0.2) / 0.38)
      : mix(vec3(0.15, 0.76, 0.31), vec3(0.86, 1.0, 0.87), (L - 0.58) / 0.42);
    col = mix(col, gr, uGreen);
    if (g > 0.001) {  // fines lignes vert néon qui claquent
      float ln = step(1.0 - g * 0.012, hash(vec2(floor(vUv.y * uRes.y / 2.0), k)));
      col += vec3(0.25, 1.0, 0.45) * ln * 0.55 * uGreen;
      col.g += clamp(tap(uv + vec2(ca * 2.5, 0.0)).g - tap(uv).g, -0.12, 0.12) * 0.35 * uGreen;
      col = clamp(col, 0.0, 1.0);
    }
  }
  if (uScan > 0.001) {  // lignes d'écran et une barre qui défile doucement
    col *= 1.0 - uScan * 0.2 * (0.5 + 0.5 * sin(vUv.y * uRes.y * 2.0944));
    col *= 1.0 + uScan * 0.08 * exp(-pow((fract(vUv.y + uTime * 0.11) - 0.5) * 9.0, 2.0));
  }
  vec2 c = vUv - 0.5;
  col *= 1.0 - uVig * smoothstep(0.3, 0.95, length(c * vec2(1.0, 0.75)) * 1.35);
  col += (hash(vUv * uRes + fract(uTime) * 91.7) - 0.5) * uGrain * 0.22 * mix(vec3(1.0), vec3(0.55, 1.0, 0.65), uGreen);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

class W3Scene {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.opts = opts;
    this.U = { uT: { value: 0 }, uKick: { value: 0 }, uNight: { value: 0 }, uWinDay: { value: null }, uCityY: { value: 0 } };
    this.flash = 0;
  }
  async init() {
    const T = await w3Three();
    this.T = T;
    this.U.uWinDay.value = new T.Color(0x24323d);
    const r = new T.WebGLRenderer({ canvas: this.canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    r.setPixelRatio(1);
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFSoftShadowMap;
    this.r = r;
    this.cam = new T.PerspectiveCamera(55, 9 / 16, 0.5, 4000);
    this.post = new T.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: W3_POST_FS, depthTest: false, depthWrite: false,
      uniforms: Object.fromEntries(['tDiffuse', 'uRes', 'uTime', 'uKick', 'uFlash', 'uExposure', 'uContrast', 'uSat', 'uTemp', 'uTint', 'uBlacks', 'uSh', 'uShHue', 'uHi', 'uHiHue',
        'uKeep', 'uKeepHue', 'uKeepW', 'uKeepBlack', 'uHueShift', 'uVig', 'uGrain', 'uBlur', 'uSharp', 'uGlitch', 'uGlitchKick', 'uBloom', 'uGreen', 'uScan'].map((k) => [k, { value: k === 'uRes' ? new T.Vector2(1, 1) : 0 }])) });
    this.postScene = new T.Scene();
    this.postScene.add(new T.Mesh(new T.PlaneGeometry(2, 2), this.post));
    this.postCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.size(this.canvas.width, this.canvas.height);
    return this;
  }
  size(w, h) {
    const T = this.T;
    this.w = w; this.h = h;
    this.r.setSize(w, h, false);
    this.rt?.dispose();
    this.rt = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples: this.opts.samples ?? 4 });
    this.post.uniforms.tDiffuse.value = this.rt.texture;
    this.post.uniforms.uRes.value.set(w, h);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
  }
  // construit tout le monde (terrain, eau, ciel, objets) et l'itinéraire
  build(cfg, dur) {
    const T = this.T;
    cfg = w3dClean(cfg);
    if (cfg.special) {  // scène spéciale : son propre décor et son propre scénario (artifact/special3d.js)
      const skey = JSON.stringify([cfg.special, cfg.seed, cfg.camera.seed, dur, cfg.special === 'squelette' ? cfg.skel.glow > 0.02 : 0]);
      if (this.spKey !== skey || !this.sp) {
        this.disposeScene();
        this.sp = w3SpBuild(this, cfg, dur);
        this.scene = this.sp.scene;
        this.spKey = skey;
        this.wkey = null; this.sceneKey = null; this.rkey = null; this.world = null; this.route = null;
      }
      this.sp.setSkel?.(cfg.skel);
      this.sp.setColor?.(cfg.spc?.[cfg.special]);
      this.cfg = cfg;
      this.setGrade(cfg.grade);
      return this;
    }
    if (this.sp) { this.disposeScene(); this.wkey = null; this.sceneKey = null; }
    const wkey = JSON.stringify({ ...cfg, camera: null, grade: null, sky: null });
    if (this.wkey !== wkey) { this.world = w3dWorld(cfg); this.wkey = wkey; this.route = null; }
    const rkey = `${wkey}|${JSON.stringify(cfg.camera)}|${dur}`;
    if (this.rkey !== rkey || !this.route) { this.route = w3dRoute(this.world, dur); this.rkey = rkey; this.rebuildObjects = true; }
    this.cfg = cfg;
    const w = this.world;
    if (this.sceneKey !== wkey || this.rebuildObjects) {
      this.disposeScene();
      const sc = new T.Scene();
      this.scene = sc;
      this.sceneKey = wkey;
      this.rebuildObjects = false;
      // terrain : maillage lissé (mêmes triangles que w3dHeight), détails au pixel (roche sur les pentes fortes,
      // strates, taches d'herbe, sable mouillé au bord de l'eau)
      const N = w.N, g = new T.BufferGeometry();
      const pos = new Float32Array(N * N * 3);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) pos.set([(i / (N - 1) - 0.5) * w.L, w.H[j * N + i], (j / (N - 1) - 0.5) * w.L], (j * N + i) * 3);
      const ix = new Uint32Array((N - 1) * (N - 1) * 6);
      let q6 = 0;
      for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i; ix.set([a, a + N, a + 1, a + 1, a + N, a + N + 1], q6); q6 += 6; }
      g.setIndex(new T.BufferAttribute(ix, 1));
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('aOv', new T.BufferAttribute(w.overlay, 4));
      g.setAttribute('aOk', new T.BufferAttribute(w.overlayKind, 1));
      g.computeVertexNormals();
      this.ground = { mat: w3GroundMat(T, w), geo: g };
      const gmat = this.ground.mat;
      const ground = new T.Mesh(g, gmat);
      ground.receiveShadow = true;
      sc.add(ground);
      // un sol lointain sous le monde (pas de bord dans le vide)
      const skirt = new T.Mesh(new T.PlaneGeometry(w.L * 12, w.L * 12), new T.MeshLambertMaterial({ color: new T.Color().setRGB(...w.colors.slice(0, 3), T.SRGBColorSpace).multiplyScalar(0.85) }));
      skirt.rotation.x = -Math.PI / 2;
      skirt.position.y = Math.min(...w.H) - 0.5;
      sc.add(skirt);
      // eau (lac / mer) et rivière : vagues, reflet du ciel selon l'angle (Fresnel), éclat du soleil
      this.waterMat = new T.ShaderMaterial({ transparent: true, fog: true, side: T.DoubleSide,
        uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { uT: { value: 0 }, uDeep: { value: new T.Color(0x1d4f66) }, uTop: { value: new T.Color() }, uHor: { value: new T.Color() }, uSunC: { value: new T.Color() }, uSunD: { value: new T.Vector3(0, 1, 0) }, uSpec: { value: 1 },
          uMode: { value: cfg.biome === 'ciel' ? 1 : cfg.biome === 'volcan' ? 2 : 0 }, uCloudC: { value: new T.Color() }, uCloudS: { value: new T.Color() } }]),
        // uMode : 0 eau, 1 mer de nuages (vue d'en haut), 2 lave
        vertexShader: `uniform float uT, uMode; varying vec3 vW3P;
${W3_NOISE_GLSL}
#include <fog_pars_vertex>
void main(){ vec4 wp = modelMatrix * vec4(position, 1.0);
  if (uMode > 0.5 && uMode < 1.5) wp.y += (w3vn(wp.xz * 0.02 + uT * 0.01) * 0.65 + w3vn(wp.xz * 0.055) * 0.35) * 9.0 - 3.0;
  else wp.y += (sin(wp.x * 0.11 + uT * 1.2) + cos(wp.z * 0.09 + uT * 0.9)) * (uMode > 1.5 ? 0.04 : 0.1);
  vW3P = wp.xyz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`,
        fragmentShader: `uniform float uT, uSpec, uMode; uniform vec3 uDeep, uTop, uHor, uSunC, uSunD, uCloudC, uCloudS; varying vec3 vW3P;
#include <common>
#include <fog_pars_fragment>
${W3_NOISE_GLSL}
void main(){
  if (uMode > 1.5) {  // lave : croûte sombre qui craque sur un magma qui coule
    vec2 q = vW3P.xz * 0.05 + vec2(uT * 0.03, uT * 0.017);
    float n = w3vn(q * 3.0) * 0.5 + w3vn(q * 7.0 + uT * 0.05) * 0.3 + w3vn(q * 16.0) * 0.2;
    float crust = smoothstep(0.48, 0.64, n);
    vec3 hot = mix(vec3(1.0, 0.22, 0.02), vec3(1.0, 0.72, 0.18), w3vn(q * 5.0 - uT * 0.12));
    gl_FragColor = vec4(mix(hot * (2.0 + sin(uT * 2.0 + n * 9.0) * 0.4), vec3(0.05, 0.035, 0.03), crust), 1.0);
    #include <fog_fragment>
    return;
  }
  if (uMode > 0.5) {  // mer de nuages : moutonnements éclairés par le soleil, ombrés en creux
    vec2 q = vW3P.xz * 0.012 + vec2(uT * 0.004, uT * 0.002);
    float n = w3vn(q) * 0.5 + w3vn(q * 2.3 + 3.0) * 0.28 + w3vn(q * 5.1 + 7.0) * 0.14 + w3vn(q * 11.0) * 0.08;
    vec3 col = mix(uCloudS, uCloudC, smoothstep(0.25, 0.75, n));
    col += uSunC * 0.18 * smoothstep(0.55, 0.9, n);
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
    return;
  }
  vec2 p = vW3P.xz; vec2 g = vec2(0.0);
  vec2 d1 = vec2(0.8, 0.6), d2 = vec2(-0.5, 0.86), d3 = vec2(0.2, -0.98), d4 = vec2(-0.9, -0.3);
  g += d1 * cos(dot(d1, p) * 0.35 + uT * 1.4) * 0.35 * 0.09;
  g += d2 * cos(dot(d2, p) * 0.62 + uT * 1.9) * 0.62 * 0.05;
  g += d3 * cos(dot(d3, p) * 1.3 + uT * 2.7) * 1.3 * 0.022;
  g += d4 * cos(dot(d4, p) * 2.6 + uT * 3.4) * 2.6 * 0.01;
  vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 V = normalize(cameraPosition - vW3P);
  float fr = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(uHor, uTop, pow(max(R.y, 0.0), 0.6));
  vec3 col = mix(uDeep, sky, fr);
  col += uSunC * pow(max(dot(R, normalize(uSunD)), 0.0), 220.0) * 4.0 * uSpec;
  gl_FragColor = vec4(col, mix(0.8, 1.0, fr));
#include <fog_fragment>
}` });
      this.waterMat.uniforms.uT = this.U.uT;
      if (w.water > Math.min(...w.H)) {
        const sea = new T.Mesh(new T.PlaneGeometry(w.L * 12, w.L * 12, 160, 160), this.waterMat);
        sea.rotation.x = -Math.PI / 2;
        sea.position.y = w.water;
        sc.add(sea);
      }
      if (w.river.length > 1) {
        const rv = w.river, rw = w.riverWidth * 1.05;
        const p = new Float32Array(rv.length * 6);
        rv.forEach((q, k) => {
          const a = rv[Math.max(0, k - 1)], b = rv[Math.min(rv.length - 1, k + 1)];
          let nx = -(b.z - a.z), nz = b.x - a.x; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
          p.set([q.x + nx * rw, q.y + 0.15, q.z + nz * rw, q.x - nx * rw, q.y + 0.15, q.z - nz * rw], k * 6);
        });
        const ri = [];
        for (let k = 0; k < rv.length - 1; k++) { const a = k * 2; ri.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        const rg = new T.BufferGeometry();
        rg.setAttribute('position', new T.BufferAttribute(p, 3));
        rg.setIndex(ri);
        sc.add(new T.Mesh(rg, this.waterMat));
      }
      // montagnes à l'horizon (perspective aérienne) : le monde ne s'arrête pas sur un bord plat
      this.far = null;
      const farAmp = { montagnes: 0.27, neige: 0.27, canyon: 0.14, collines: 0.15, plaine: 0.1, desert: 0.06, plage: 0.07, foret: 0.17, feerique: 0.2, ville: 0.1, ciel: 0.42, volcan: 0.3 }[cfg.biome];
      if (farAmp) {
        const nzf = w3dPerlin(cfg.seed + 909), SA = 220, SR = 6, R0 = w.L * 0.95, R1 = w.L * 3, base = Math.min(...w.H) - 3;
        const fp = new Float32Array((SA + 1) * (SR + 1) * 3), fi = [];
        for (let a = 0; a <= SA; a++) for (let r = 0; r <= SR; r++) {
          const ang = (a / SA) * Math.PI * 2, t = r / SR, rr = R0 + (R1 - R0) * t;
          const cx = Math.cos(ang), sz = Math.sin(ang);
          const rid = (f, o) => 1 - Math.abs(nzf(cx * f + o, sz * f + t * 1.7 + o));
          const h = 0.55 * rid(2.2, 3) ** 2 + 0.3 * rid(5.5, 11) ** 2 + 0.15 * rid(13, 29);
          const prof = Math.sin(Math.PI * Math.min(1, t * 1.25)) ** 0.8;
          fp.set([cx * rr, base + farAmp * w.L * prof * h * (0.55 + 0.45 * t), sz * rr], (a * (SR + 1) + r) * 3);
        }
        for (let a = 0; a < SA; a++) for (let r = 0; r < SR; r++) { const i0 = a * (SR + 1) + r, i1 = i0 + SR + 1; fi.push(i0, i0 + 1, i1, i0 + 1, i1 + 1, i1); }
        const fg = new T.BufferGeometry();
        fg.setAttribute('position', new T.BufferAttribute(fp, 3));
        fg.setIndex(fi);
        fg.computeVertexNormals();
        this.far = new T.Mesh(fg, new T.MeshLambertMaterial({ fog: false, side: T.DoubleSide }));
        sc.add(this.far);
      }
      this.addObjects(sc, this.route.objects);
      // ambiance : particules autour de la caméra (pétales, lucioles, neige, pluie, braises, feuilles)
      this.amb = null;
      const A = W3_AMB[cfg.ambiance?.type];
      if (A) {
        const n = Math.round(A.n * (0.25 + cfg.ambiance.density * 1.5));
        const box = new T.Vector3(70, A.hgt || 40, 70);
        const ar = w3dRng(cfg.seed + 71), ap = new Float32Array(n * 3), ac = new Float32Array(n * 3), ah = new Float32Array(n);
        const cc = A.col.map((c) => new T.Color(c));
        for (let k = 0; k < n; k++) { ap.set([ar() * box.x, ar() * box.y, ar() * box.z], k * 3); const c = cc[Math.floor(ar() * cc.length)]; ac.set([c.r, c.g, c.b], k * 3); ah[k] = ar(); }
        const ag = new T.BufferGeometry();
        ag.setAttribute('position', new T.BufferAttribute(ap, 3));
        ag.setAttribute('aCol', new T.BufferAttribute(ac, 3));
        ag.setAttribute('aPh', new T.BufferAttribute(ah, 1));
        this.amb = new T.Points(ag, new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: A.add ? T.AdditiveBlending : T.NormalBlending,
          uniforms: { uT: this.U.uT, uScale: { value: 800 }, uSize: { value: A.size }, uBox: { value: box }, uVel: { value: new T.Vector3(...A.vel) }, uSway: { value: A.sway }, uBlink: { value: A.blink ? 1 : 0 }, uStreak: { value: A.streak ? 1 : 0 }, uGlow: { value: A.glow ? 1 : 0 } },
          vertexShader: `uniform float uT, uScale, uSize, uSway, uBlink; uniform vec3 uBox, uVel; attribute vec3 aCol; attribute float aPh; varying vec3 vCol; varying float vA;
void main(){
  vec3 p = position + uVel * uT * (0.75 + 0.5 * aPh);
  p.x += sin(uT * 0.9 + aPh * 6.28) * uSway; p.z += cos(uT * 0.7 + aPh * 4.0) * uSway * 0.7; p.y += sin(uT * 1.3 + aPh * 9.0) * uSway * 0.25;
  vec3 rel = mod(p - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5;
  vec4 mv = viewMatrix * vec4(cameraPosition + rel, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uSize * uScale / max(-mv.z, 0.5), 1.0, 64.0);
  vCol = aCol;
  vA = 1.0 - smoothstep(0.32, 0.5, max(abs(rel.x / uBox.x), max(abs(rel.y / uBox.y), abs(rel.z / uBox.z))));
  if (uBlink > 0.5) vA *= 0.25 + 0.75 * (0.5 + 0.5 * sin(uT * 2.6 + aPh * 40.0));
}`,
          fragmentShader: `uniform float uStreak, uGlow; varying vec3 vCol; varying float vA;
void main(){ vec2 c = gl_PointCoord - 0.5; float d = uStreak > 0.5 ? max(abs(c.x) * 9.0, abs(c.y) * 2.0) : length(c) * 2.0;
  float a = smoothstep(1.0, uGlow > 0.5 ? 0.0 : 0.55, d) * vA; if (a < 0.01) discard; gl_FragColor = vec4(vCol * (1.0 + uGlow * 2.5), a * (uStreak > 0.5 ? 0.55 : 1.0)); }` }));
        this.amb.frustumCulled = false;
        sc.add(this.amb);
      }
      // lumières, ciel
      this.hemi = new T.HemisphereLight(0xffffff, 0x444444, 1);
      this.sun = new T.DirectionalLight(0xffffff, 2);
      this.sun.castShadow = this.opts.shadows !== false;
      this.sun.shadow.mapSize.set(this.opts.shadowSize || 2048, this.opts.shadowSize || 2048);
      const sc2 = this.sun.shadow.camera;
      sc2.left = -130; sc2.right = 130; sc2.top = 130; sc2.bottom = -130; sc2.near = 1; sc2.far = 1400;
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.35;
      sc.add(this.hemi, this.sun, this.sun.target);
      this.sky = new T.Mesh(new T.SphereGeometry(3000, 48, 24), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false,
        uniforms: { top: { value: new T.Color() }, hor: { value: new T.Color() }, sun: { value: new T.Color() }, sunDir: { value: new T.Vector3() }, uT: this.U.uT,
          uCloud: { value: 0.4 }, uCloudC: { value: new T.Color() }, uCloudS: { value: new T.Color() }, uSeed: { value: (cfg.seed % 97) * 3.1 } },
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        // ciel en dégradé, soleil et halo, nuages (bruit fractal projeté sur un plafond, qui dérivent)
        fragmentShader: `uniform vec3 top, hor, sun, sunDir, uCloudC, uCloudS; uniform float uT, uCloud, uSeed; varying vec3 vP;
${W3_NOISE_GLSL}
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * w3vn(p); p = p * 2.07 + vec2(1.7, 9.2); a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vP); float h = max(d.y, 0.0);
  vec3 c = mix(hor, top, pow(h, 0.5));
  vec3 sd = normalize(sunDir); float s = max(dot(d, sd), 0.0);
  c += sun * (pow(s, 900.0) * 6.0 + pow(s, 14.0) * 0.32 + pow(s, 3.0) * 0.08);
  if (d.y > 0.0 && uCloud > 0.0) {
    vec2 uv = d.xz / (d.y + 0.08) * 0.9 + vec2(uT * 0.012 + uSeed, uT * 0.005);
    float n = fbm(uv);
    float cov = smoothstep(1.0 - uCloud, 1.0 - uCloud + 0.28, n);
    float thick = smoothstep(1.0 - uCloud, 1.0, n);
    float lit = pow(s, 4.0);
    vec3 cc = mix(uCloudC, uCloudS, thick * 0.85) + sun * lit * 0.35 * (1.0 - thick);
    c = mix(c, cc, cov * smoothstep(0.0, 0.14, d.y) * 0.96);
  }
  c = mix(c, hor * 0.85, smoothstep(0.0, -0.25, d.y));
  gl_FragColor = vec4(c, 1.0);
}` }));
      sc.add(this.sky);
      const sp = new Float32Array(1500 * 3);
      const rr = w3dRng(cfg.seed + 3);
      for (let k = 0; k < 1500; k++) { const a = rr() * Math.PI * 2, e = Math.asin(0.08 + rr() * 0.92); sp.set([Math.cos(a) * Math.cos(e) * 2800, Math.sin(e) * 2800, Math.sin(a) * Math.cos(e) * 2800], k * 3); }
      const sg = new T.BufferGeometry();
      sg.setAttribute('position', new T.BufferAttribute(sp, 3));
      this.stars = new T.Points(sg, new T.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, fog: false }));
      sc.add(this.stars);
      sc.fog = new T.Fog(0xffffff, 10, 1000);
    }
    this.setSky(cfg.sky);
    this.setGrade(cfg.grade);
    return this;
  }
  addObjects(sc, objs) {
    const T = this.T, U = this.U, biome = this.cfg.biome;
    const night = this.cfg.sky === 'nuit' || this.cfg.sky === 'orage';
    const m4 = new T.Matrix4(), q = new T.Quaternion(), q2 = new T.Quaternion(), e = new T.Euler(), v = new T.Vector3(), s = new T.Vector3(), up = new T.Vector3(0, 1, 0), nrm = new T.Vector3();
    const groups = new Map();
    const add = (key, o) => { if (!groups.has(key)) groups.set(key, []); groups.get(key).push(o); };
    const vr = (o, n = 3) => Math.min(n - 1, Math.floor((o.v || 0) * n));
    for (const o of objs) {
      if (o.k === 'arbre') add(`arbre:${o.t}:${o.fx}:${vr(o)}`, o);
      else if (o.k === 'fleur') { add(`tige:${o.fx}`, o); add(`fleur:${o.t}:${o.fx}`, o); } else if (o.k === 'herbe') add(`herbe:${vr(o)}`, o);
      else if (o.k === 'rocher') add(`rocher:${o.fx}:${vr(o)}`, o);
      else if (o.k === 'cristal' || o.k === 'lanterne') add(`${o.k}:${o.fx}`, o);
      else if (o.k === 'immeuble') add(`ville:${o.fx}`, o);
      else if (o.k === 'champignon') add(`champignon:${o.fx}:${biome === 'feerique' ? (o.v < 0.3 ? 0 : 2) : night && o.v > 0.7 ? 2 : o.v < 0.6 ? 0 : 1}`, o);
      else if (o.k === 'parasol') add(`parasol:${o.fx}:${Math.min(3, Math.floor(o.v * 4))}`, o);
      else if (o.k === 'coeur') add(`coeur:${o.fx}`, o);
      else if (o.k === 'chaine' || o.k === 'chaineciel') add(`maillon:${o.fx}`, o);
      else add(`solo:${o.k}`, o);
    }
    const mat = (fx, opts = {}, glow, ud = {}) => { const m = new T.MeshLambertMaterial({ vertexColors: true, ...opts }); Object.assign(m.userData, { inst: true }, ud); return w3Fx(m, fx, U, glow); };
    const inst = (geo, list, material, place, cast = true, colorOf = null) => {
      const im = new T.InstancedMesh(geo, material, list.length);
      list.forEach((o, k) => { place(o, m4); im.setMatrixAt(k, m4); if (colorOf) im.setColorAt(k, colorOf(o)); });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = cast; im.receiveShadow = true;
      im.computeBoundingSphere();
      sc.add(im);
      return im;
    };
    const std = (o, m, sx = o.s, sy = o.s, rx = 0) => { e.set(rx, o.r || 0, 0); q.setFromEuler(e); m.compose(v.set(o.x, o.y, o.z), q, s.set(sx, sy, sx)); };
    // posé selon la pente (k = 1 : tout à fait, 0.5 : à moitié), tourné sur lui-même
    const onSlope = (o, m, k = 1, sc2 = o.s) => {
      nrm.set(-(o.gx || 0) * k, 1, -(o.gz || 0) * k).normalize();
      q.setFromUnitVectors(up, nrm).multiply(q2.setFromAxisAngle(up, o.r || 0));
      m.compose(v.set(o.x, o.y, o.z), q, s.set(sc2, sc2, sc2));
    };
    const col = new T.Color();
    for (const [key, list] of groups) {
      const [kind, a, b, c] = key.split(':');
      if (kind === 'arbre') {
        const wind = a === 'cactus' || a === 'mort' ? 0 : a === 'palmier' ? 0.0022 : 0.0035;
        const fe = a === 'feerique';
        inst(w3TreeGeo(T, a, Number(c) || 0, biome), list, mat(b, a === 'palmier' ? { side: T.DoubleSide } : {}, fe ? 0x6a4cff : null, { wind, glowMask: fe }), (o, m) => std(o, m), true,
          (o) => col.setHSL(0.1 + (o.v - 0.5) * 0.05, 0.12, 0.78 + o.v * 0.3).convertSRGBToLinear().clone());
      } else if (kind === 'tige') inst(w3Stem(T), list, mat(a, { side: T.DoubleSide }, null, { wind: 0.05, windBase: 0 }), (o, m) => std(o, m, o.s, o.s * (o.t === 'tournesol' ? 1.9 : 1)), false);
      else if (kind === 'fleur') {
        inst(w3FlowerHead(T, a), list, mat(b, {}, null, { wind: 0.05, windBase: 0 }), (o, m) => std(o, m), false, (o) => col.setRGB(...o.c).convertSRGBToLinear().clone());
      } else if (kind === 'herbe') {
        const gm = mat('aucun', { side: T.DoubleSide }, null, { wind: 0.09, windBase: 0 });
        inst(w3Grass(T, Number(a) || 0), list, gm, (o, m) => onSlope(o, m, 0.5), false,
          (o) => col.setHSL(0.25 + (o.v - 0.5) * 0.06, 0.25 + o.v * 0.15, 0.62 + o.v * 0.18).convertSRGBToLinear().clone());
      } else if (kind === 'rocher') {
        inst(w3Rock(T, Number(b) || 0, biome), list, mat(a), (o, m) => onSlope(o, m, 1), true, (o) => col.setHSL(0.08, 0.04, 0.72 + o.v * 0.25).convertSRGBToLinear().clone());
      } else if (kind === 'ville') {  // tous les immeubles et les trottoirs : une seule géométrie ; la chaussée a ses marquages
        const geo = w3City(T, this.world, list);
        const mm = new T.MeshLambertMaterial({ vertexColors: true });
        mm.userData.mason = true;
        const me = new T.Mesh(geo, w3Fx(mm, a, U));
        me.castShadow = true; me.receiveShadow = true;
        sc.add(me);
        const C = this.world.city;
        this.U.uCityY.value = C.y;
        const span = C.n * C.B + C.road;
        const road = new T.Mesh(new T.PlaneGeometry(span, span), new T.MeshLambertMaterial({ color: 0x2c2d30 }));
        road.rotation.x = -Math.PI / 2;
        road.position.set(C.x0 + (C.n * C.B) / 2, C.y + 0.05, C.z0 + (C.n * C.B) / 2);
        road.receiveShadow = true;
        road.material.onBeforeCompile = (sh) => {
          sh.uniforms.uO = { value: new T.Vector2(C.x0, C.z0) }; sh.uniforms.uB = { value: C.B }; sh.uniforms.uR = { value: C.road };
          sh.vertexShader = `varying vec3 vW3P;\n${sh.vertexShader}`.replace('#include <project_vertex>', 'vW3P = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#include <project_vertex>');
          sh.fragmentShader = `uniform vec2 uO; uniform float uB, uR; varying vec3 vW3P;\n${W3_NOISE_GLSL}${sh.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
            vec2 m = mod(vW3P.xz - uO, uB); vec2 d = min(m, uB - m);
            float onX = step(d.x, uR * 0.5), onZ = step(d.y, uR * 0.5);
            float paint = (1.0 - onZ) * step(d.x, 0.13) * step(fract(vW3P.z / 6.0), 0.5) + (1.0 - onX) * step(d.y, 0.13) * step(fract(vW3P.x / 6.0), 0.5);
            paint += onX * (1.0 - onZ) * step(uR * 0.5 + 0.6, d.y) * step(d.y, uR * 0.5 + 3.4) * step(0.5, fract(vW3P.x / 0.9));
            paint += onZ * (1.0 - onX) * step(uR * 0.5 + 0.6, d.x) * step(d.x, uR * 0.5 + 3.4) * step(0.5, fract(vW3P.z / 0.9));
            paint += (1.0 - onZ) * step(abs(d.x - uR * 0.5 + 0.5), 0.08) + (1.0 - onX) * step(abs(d.y - uR * 0.5 + 0.5), 0.08);
            diffuseColor.rgb *= 0.8 + 0.4 * w3vn(vW3P.xz * 1.7) * w3vn(vW3P.xz * 0.2);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.79, 0.74), clamp(paint, 0.0, 1.0) * 0.85);`);
        };
        sc.add(road);
      } else if (kind === 'champignon') {
        const glow = b === '2' ? 0x8a6cff : null;
        inst(w3Mushroom(T, Number(b) || 0), list, mat(a, {}, glow, { glowMask: Boolean(glow) }), (o, m) => { e.set(o.t || 0, o.r, 0); q.setFromEuler(e); m.compose(v.set(o.x, o.y, o.z), q, s.set(o.s, o.s, o.s)); }, true);
      } else if (kind === 'parasol') {
        inst(w3Parasol(T, (Number(b) + 0.5) / 4), list, mat(a), (o, m) => std(o, m), true);
      } else if (kind === 'coeur') {
        inst(w3HeartArch(T, 0.3), list, mat(a), (o, m) => std(o, m), true);
      } else if (kind === 'cristal') {
        const cm = new T.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.92 });
        cm.userData.inst = true;
        w3Fx(cm, a, U, 0x6fe8ff);
        inst(w3Crystal(T), list, cm, (o, m) => { e.set(o.t || 0, o.r, 0); q.setFromEuler(e); m.compose(v.set(o.x, o.y, o.z), q, s.set(o.s, o.s, o.s)); }, true, (o) => col.setHSL(o.v < 0.5 ? 0.52 : o.v < 0.8 ? 0.78 : 0.9, 0.8, 0.62).convertSRGBToLinear().clone());
      } else if (kind === 'lanterne') {
        inst(w3Lantern(T), list, mat(a, {}, night ? 0xffb35a : null, { glowMask: true }), (o, m) => std(o, m), true);
      } else if (kind === 'maillon') {
        // chaînes : maillons alignés sur la courbe (chaînette entre deux poteaux plantés) ou tombant du ciel jusqu'à un bloc scellé au sol
        const links = [];
        const posts = [];
        const anchors = [];
        for (const o of list) {
          const sl = 0.9 * o.s;
          if (o.k === 'chaine') {
            const A = new T.Vector3(o.x, o.y + o.h, o.z), B = new T.Vector3(o.x2, o.y2 + o.h, o.z2);
            posts.push({ x: o.x, y: o.y, z: o.z, h: o.h, s: o.s }, { x: o.x2, y: o.y2, z: o.z2, h: o.h, s: o.s });
            const L = A.distanceTo(B), n = Math.max(4, Math.round(L / sl));
            let prev = A.clone();
            for (let k = 1; k <= n; k++) {
              const t = k / n;
              const P = A.clone().lerp(B, t);
              P.y -= Math.sin(Math.PI * t) * L * o.sag * 0.5;
              links.push({ p: prev.clone().add(P).multiplyScalar(0.5), d: P.clone().sub(prev).normalize(), k, s: o.s });
              prev = P;
            }
          } else {
            anchors.push(o);
            const y0 = o.y + 1.45 * o.s;
            const n = Math.min(170, Math.round((o.top - y0) / sl));
            for (let k = 0; k < n; k++) links.push({ p: new T.Vector3(o.x, y0 + (k + 0.5) * sl, o.z), d: new T.Vector3(0, 1, 0), k, s: o.s, r: o.r });
          }
        }
        const link = w3Merge(T, [[w3At(new T.TorusGeometry(0.42, 0.11, 6, 12), 0, 0, 0, 0, 0, 0, 1.25, 0.8, 1), 0x55585e, { smooth: true }]]);
        const lm = mat(a);
        const ax = new T.Vector3(1, 0, 0);
        if (links.length) inst(link, links, lm, (o, m) => {
          q.setFromUnitVectors(ax, o.d);
          const tw = new T.Quaternion().setFromAxisAngle(o.d, (o.k % 2 ? Math.PI / 2 : 0) + (o.r || 0));
          m.compose(o.p, tw.multiply(q), s.set(o.s, o.s, o.s));
        }, true);
        // poteaux de bois plantés (1 m sous terre), anneau de fer en haut
        if (posts.length) inst(w3Merge(T, [[w3At(new T.CylinderGeometry(0.32, 0.4, 1, 8), 0, 0.5, 0), w3Bark(w3Hex(0x4a3a2c), 3), { smooth: true }], [w3At(new T.CylinderGeometry(0.42, 0.42, 0.06, 8), 0, 0.97, 0), 0x55585e]]), posts, mat('aucun'),
          (o, m) => m.compose(v.set(o.x, o.y - 1, o.z), q.identity(), s.set(o.s, o.h + 1.4, o.s)), true);
        if (anchors.length) {
          const g = w3Bump(new T.BoxGeometry(2.2, 2, 2.2, 2, 2, 2), 0.08, 0.8, 7);
          g.translate(0, 0.25, 0);
          inst(w3Merge(T, [[g, w3Moss(0x7a746c, 3)], [w3At(new T.TorusGeometry(0.42, 0.12, 6, 12), 0, 1.32, 0, 0, 0, 0, 1, 1, 1), 0x4a4d52]]), anchors, mat('aucun'), (o, m) => std(o, m), true);
        }
      } else {
        for (const o of list) {
          const geo = o.k === 'chateau' ? w3Castle(T) : o.k === 'cachot' ? w3Dungeon(T) : o.k === 'ruines' ? w3Ruins(T, o.v) : w3Statue(T, o.v);
          const mm = new T.MeshLambertMaterial({ vertexColors: true });
          mm.userData.mason = Boolean(geo.attributes.aMason);
          const m = w3Fx(mm, o.fx, U);
          const me = new T.Mesh(geo, m);
          me.position.set(o.x, o.y - 0.05, o.z);
          me.rotation.y = o.r;
          me.scale.setScalar(o.s);
          me.castShadow = true; me.receiveShadow = true;
          sc.add(me);
          if (o.k === 'cachot') {  // torches qui brillent
            const fl = w3Fx(new T.MeshLambertMaterial({ color: 0xff8a2a }), o.fx === 'aucun' ? 'lueur' : o.fx, U, 0xff7a1a);
            for (const x of [-4.1, 4.1]) { const f = new T.Mesh(new T.ConeGeometry(0.26, 0.75, 6), fl); f.position.set(x, 5.4, -1.9); me.add(f); }
          }
        }
      }
    }
  }
  setSky(name) {
    const T = this.T, S = W3_SKY[name] || W3_SKY.jour, w = this.world;
    this.skyName = name;
    const el = S.el * Math.PI / 2, az = (this.cfg.seed % 360) * Math.PI / 180;
    const dir = new T.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
    this.sunDir = dir;
    this.sky.material.uniforms.top.value.set(S.top);
    this.sky.material.uniforms.hor.value.set(S.hor);
    this.sky.material.uniforms.sun.value.set(name === 'nuit' || name === 'brume' || name === 'orage' ? 0x000000 : S.sun);
    this.sky.material.uniforms.sunDir.value.copy(dir);
    this.sun.color.set(S.sun); this.sun.intensity = S.sunI; this.baseSun = S.sunI;
    this.hemi.color.set(S.top).lerp(new T.Color(0xffffff), 0.55); this.hemi.groundColor.set(S.gnd); this.hemi.intensity = S.hemi; this.baseHemi = S.hemi;
    this.scene.fog.color.set(S.hor);
    this.scene.fog.near = w.L * 0.08 * S.fog;
    this.scene.fog.far = w.L * 1.6 * S.fog;
    this.stars.material.opacity = S.stars;
    this.stars.visible = S.stars > 0;
    this.U.uNight.value = { nuit: 1, orage: 0.75, coucher: 0.45, brume: 0.3, aube: 0.3 }[name] || 0;
    this.U.uWinDay.value.set(S.top).lerp(new T.Color(0x10161c), name === 'nuit' ? 0.4 : 0.62);
    if (this.cfg.biome === 'volcan') this.hemi.groundColor.set(0x6a2408);
    const wu = this.waterMat.uniforms;
    wu.uCloudC.value.set(S.clc).lerp(new T.Color(0xffffff), name === 'nuit' || name === 'orage' ? 0 : 0.35); wu.uCloudS.value.set(S.cls);
    wu.uTop.value.set(S.top); wu.uHor.value.set(S.hor); wu.uSunC.value.set(S.sun); wu.uSunD.value.copy(dir);
    wu.uSpec.value = name === 'nuit' || name === 'brume' || name === 'orage' ? 0.25 : 1;
    wu.uDeep.value.set(new T.Color(S.top).lerp(new T.Color(0x174a5c), 0.7)).multiplyScalar(name === 'nuit' ? 0.4 : 0.85);
    const su = this.sky.material.uniforms;
    su.uCloud.value = S.cl; su.uCloudC.value.set(S.clc); su.uCloudS.value.set(S.cls);
    if (this.far) {  // plus c'est loin, plus ça prend la couleur de l'horizon
      const pal = w.palette || [[0.4, 0.5, 0.35]];
      const gc = new T.Color().setRGB(...pal[1] || pal[0], T.SRGBColorSpace).multiplyScalar(0.55);
      const k = Math.min(0.92, 0.55 + (1 - S.fog) * 0.6);
      this.far.material.color.copy(gc.lerp(new T.Color(S.hor), k)).multiplyScalar(0.45);
      this.far.material.emissive.set(S.hor).lerp(gc, 0.35).multiplyScalar(0.6 * k);
    }
  }
  setGrade(g) {
    const u = this.post.uniforms;
    const set = { uExposure: g.exposure, uContrast: g.contrast, uSat: g.saturation, uTemp: g.temp, uTint: g.tint, uBlacks: g.blacks, uSh: g.shadows, uShHue: g.shadowsHue, uHi: g.highlights,
      uHiHue: g.highlightsHue, uKeep: g.keep ? 1 : 0, uKeepHue: g.keepHue, uKeepW: g.keepWidth, uKeepBlack: g.keepRest === 'noir' ? 1 : 0, uHueShift: g.hueShift, uVig: g.vignette,
      uGrain: g.grain, uBlur: g.blur, uSharp: g.sharpen, uGlitch: g.glitch, uGlitchKick: g.glitchKick ? 1 : 0, uBloom: g.bloom, uGreen: g.green || 0, uScan: g.scan || 0 };
    for (const [k, val] of Object.entries(set)) u[k].value = val;
    this.grade = g;
  }
  // une image au temps t (secondes de l'extrait) ; feat = mesures du son à cet instant (kick…)
  render(t, feat) {
    if (this.sp) { this.renderSpecial(t, feat); return; }
    if (this.cam.near !== 0.5) { this.cam.near = 0.5; this.cam.far = 4000; }
    const T = this.T, c = w3dCam(this.route, t), cam = this.cam, cfg = this.cfg;
    const kick = feat ? Math.min(1, feat.beat || 0) : 0;
    this.U.uT.value = t;
    this.U.uKick.value = kick;
    const sh = cfg.camera.shake * kick;
    const n = (k) => Math.sin(t * 61.7 + k) * 0.5 + Math.sin(t * 37.3 + k * 2.1) * 0.5;
    cam.position.set(c.x + n(1) * sh * 0.6, c.y + n(2) * sh * 0.5, c.z + n(3) * sh * 0.6);
    cam.position.y = Math.max(cam.position.y, w3dCamFloor(this.world, cam.position.x, cam.position.z, 1) + 0.8);  // la secousse ne l'enfonce jamais dans le sol
    cam.up.set(Math.sin(c.roll), Math.cos(c.roll), 0);
    cam.lookAt(c.lx, c.ly, c.lz);
    cam.fov = cfg.camera.fov - kick * cfg.camera.shake * 4;
    cam.updateProjectionMatrix();
    // l'ombre suit la caméra
    const tx = c.lx * 0.5 + c.x * 0.5, tz = c.lz * 0.5 + c.z * 0.5;
    this.sun.target.position.set(tx, w3dHeight(this.world, tx, tz), tz);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 600);
    // orage : éclairs sur les gros coups
    if (this.skyName === 'orage' && kick > 0.75) this.flash = Math.max(this.flash, kick);
    this.flash *= 0.82;
    this.hemi.intensity = this.baseHemi * (1 + this.flash * 3);
    if (this.amb) this.amb.material.uniforms.uScale.value = this.h / (2 * Math.tan((cam.fov * Math.PI) / 360));
    this.post.uniforms.uTime.value = t;
    this.post.uniforms.uKick.value = kick;
    this.post.uniforms.uFlash.value = this.skyName === 'orage' ? this.flash * 0.6 : 0;
    this.r.setRenderTarget(this.rt);
    this.r.render(this.scene, cam);
    this.r.setRenderTarget(null);
    this.r.render(this.postScene, this.postCam);
  }
  // scène spéciale : la caméra suit le scénario, secousses sur les kicks et sur les moments forts
  renderSpecial(t, feat) {
    const sp = this.sp, cam = this.cam, cfg = this.cfg;
    const kick = feat ? Math.min(1, feat.beat || 0) : 0;
    this.U.uT.value = t;
    this.U.uKick.value = kick;
    const c = w3dSpecialCam(sp.plan, t);
    cam.near = 0.06; cam.far = 3000;
    cam.position.set(c.x, c.y, c.z);
    cam.up.set(0, 1, 0);
    cam.lookAt(c.lx, c.ly, c.lz);
    const fx = sp.update(t, kick, cam) || {};
    const sh = cfg.camera.shake * kick * 0.25 + (fx.shake || 0);
    const n = (k) => Math.sin(t * 61.7 + k) * 0.5 + Math.sin(t * 37.3 + k * 2.1) * 0.5;
    cam.position.set(c.x + n(1) * sh * 0.5, c.y + n(2) * sh * 0.4, c.z + n(3) * sh * 0.5);
    w3dSpecialKeep(sp.plan, t, cam.position);  // la secousse ne la fait passer ni sous le sol ni dans un objet
    cam.lookAt(c.lx + n(4) * sh * 0.3, c.ly + n(5) * sh * 0.3, c.lz);
    cam.rotateZ(c.roll);
    cam.fov = c.fov - kick * cfg.camera.shake * 3;
    cam.updateProjectionMatrix();
    for (const o of this.scene.children) if (o.isPoints && o.material.uniforms?.uScale) o.material.uniforms.uScale.value = this.h / (2 * Math.tan((cam.fov * Math.PI) / 360));
    this.post.uniforms.uTime.value = t;
    this.post.uniforms.uKick.value = kick;
    this.post.uniforms.uFlash.value = fx.flash || 0;
    this.r.setRenderTarget(this.rt);
    this.r.render(this.scene, cam);
    this.r.setRenderTarget(null);
    this.r.render(this.postScene, this.postCam);
  }
  disposeScene() {
    if (this.sp) { this.sp.dispose?.(); this.sp = null; this.spKey = null; }
    if (!this.scene) return;
    this.scene.traverse((o) => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
    this.scene = null;
  }
  dispose() {
    this.disposeScene();
    this.rt?.dispose();
    this.post?.dispose();
    try { this.r?.dispose(); this.r?.forceContextLoss(); } catch { /* rien */ }
  }
}

// ===== Studio 3D (étape 3 de Promo) : tu crées ton monde, la caméra calcule son plan-séquence,
// tu étalonnes ; l'aperçu suit ton son (kicks). Un seul rendu WebGL partagé (aperçu + studio).
const W3_PW = 360;
const W3_PH = 640;
const w3 = { scene: null, wait: null, cfg: (() => { const sv = local.get('promoW3dCfg', null); return sv ? w3dClean(sv) : w3dSurprise(); })(), tab: 'lieux', sub: 'monde', open: false, t: 0, playing: false, raf: 0, timer: 0, err: null, mapKey: '', map: null };
async function w3Scene() {
  if (w3.scene) return w3.scene;
  if (!w3.wait) {
    w3.wait = (async () => {
      const cv = document.createElement('canvas');
      cv.width = W3_PW; cv.height = W3_PH;
      const phone = matchMedia('(pointer: coarse)').matches || isNative();  // aperçu léger : la mémoire du téléphone reste pour Whisper et la vidéo
      const s = await new W3Scene(cv, { samples: phone ? 0 : 4, shadowSize: phone ? 512 : 1024 }).init();
      w3.scene = s;
      return s;
    })().catch((e) => { w3.wait = null; throw e; });
  }
  return w3.wait;
}
function w3Dur() { return Math.max(1, promo.dur || 20); }
// mesures du son (kick…) à l'instant t ; sans son : un battement à 120 BPM pour voir les effets
function w3Feat(t) {
  const f = promo.genFeats?.feats;
  if (f?.length) return f[Math.min(f.length - 1, Math.max(0, Math.floor(t * GEN_FPS)))];
  if (promo.audio) return { beat: 0 };
  const ph = (t * 2) % 1;
  return { beat: Math.max(0, 1 - ph * 5) };
}
// dessine le monde au temps t dans un canvas 2D (aperçu du téléphone ou du studio)
async function w3Draw(target, cfg, t) {
  const s = await w3Scene();
  s.build(cfg, w3Dur());
  s.render(Math.max(0, Math.min(w3Dur(), t)), w3Feat(t));
  if (!target) return s;
  const g = target.getContext('2d');
  g.drawImage(s.canvas, 0, 0, target.width, target.height);
  return s;
}
function w3Fail(e) {
  if (w3.err) return;
  w3.err = e;
  console.warn('Monde 3D', e);
  toast(/WebGL|context/i.test(String(e?.message || e)) ? 'Ce navigateur ne sait pas afficher la 3D (WebGL)' : 'Le monde 3D n’a pas pu se charger : vérifie ta connexion');
}
// aperçu de Promo (#prW3d) : l'image du moment écouté
let w3Busy = false;
function promoW3dDraw(force) {
  const cv = $('#prW3d');
  if (!cv) return;
  cv.hidden = !promo.w3d;
  if (!promo.w3d || w3.open) return;
  const t = promoNow();
  const sig = `${JSON.stringify(promo.w3d).length}|${t.toFixed(3)}|${promo.dur}`;
  if ((!force && cv.dataset.sig === sig) || w3Busy) return;
  cv.dataset.sig = sig;
  w3Busy = true;
  if (promo.audio && !promo.genFeats?.feats && !promo.genFeats?.pending) promoGenFeats().catch(() => {});
  w3Draw(cv, promo.w3d, t).catch(w3Fail).finally(() => { w3Busy = false; });
}
function promoW3dBox() {
  const on = Boolean(promo.w3d);
  return h('div', { class: `pr-gen pr-w3${on ? ' on' : ''}` },
    h('b', {}, 'Monde 3D : un vrai clip filmé dans un monde que tu crées'),
    h('p', { class: 'hint' }, 'Des thèmes tout faits (plage, l’amour, au-dessus des nuages, forêt enchantée, city la nuit, volcan, hiver…), des scènes spéciales de clip (l’enchaîné, explosion de fleurs, prison géante, le squelette, le naufrage) ou ton monde à toi. La caméra calcule son itinéraire et filme un plan-séquence qui suit ton son. Étalonnage complet.'),
    h('div', { class: 'pr-row' },
      h('button', { type: 'button', class: on ? 'ghost' : 'primary', onclick: () => w3Open() }, icon('spark'), on ? 'Modifier le monde 3D' : 'Ouvrir le studio 3D'),
      on ? h('span', { class: 'chip on' }, promo.w3d.special ? `${W3D_SPECIALS[promo.w3d.special].label} · ${W3D_GRADES[promo.w3d.grade.preset].label}`
        : `${W3D_THEMES[promo.w3d.theme]?.label || W3D_BIOMES[promo.w3d.biome].label} · ${W3D_CAMS[promo.w3d.camera.style]} · ${W3D_GRADES[promo.w3d.grade.preset].label}`) : null,
      on ? h('button', { type: 'button', class: 'link', onclick: () => { promo.w3d = null; promo.result = null; renderPromoAll(); } }, 'Retirer') : null));
}
function promoW3dUse(cfg) {
  promo.w3d = JSON.parse(JSON.stringify(w3dClean(cfg)));
  promo.bg = null; promo.gen = null; promo.result = null; promo.desc = null;
  local.set('promoW3dCfg', promo.w3d);
  renderPromoAll();
}

// ----- le studio
function w3Open() {
  if (promo.w3d) w3.cfg = w3dClean(promo.w3d);
  w3.open = true;
  w3.t = Math.min(w3.t, w3Dur());
  $('#w3Studio')?.remove();
  const a = $('#prAudio');
  if (a && !a.paused) a.pause();
  document.body.append(w3Build());
  document.body.classList.add('w3-lock');
  if (promo.audio && !promo.genFeats?.feats) promoGenFeats().catch(() => {});
  w3Refresh(true);
  w3Loop();
}
window.mfW3Open = () => { showView('promo'); w3Open(); };
// ----- Studio 3D pour la Promo du logiciel PC : il part de ton projet en cours (son, extrait) et,
// quand tu valides, le monde est filmé sur ton son puis rendu au logiciel comme visuel de ta vidéo.
window.mfW3OpenPc = async () => {
  if (w3.pc) { if (!w3.open) w3Open(); return; }
  let ctx = {};
  try { ctx = (await pcBridge()?.call('w3d.ctx')) || {}; } catch { /* sans projet : studio seul */ }
  w3.pc = { prev: { audio: promo.audio, start: promo.start, dur: promo.dur }, ctx };
  if (ctx.audio?.token) {
    promo.audio = { token: ctx.audio.token, title: ctx.audio.title || 'son', dur: ctx.audio.dur || null };
    promo.start = Math.max(0, Number(ctx.start) || 0);
    promo.dur = Math.max(1, Number(ctx.dur) || 20);
    promo.genFeats = null;
    const au = $('#prAudio');
    if (au) au.src = prUrl(ctx.audio.token);
  }
  showView('promo');
  w3Open();
};
function w3PcClose(back = true) {
  const pc = w3.pc;
  if (!pc) { w3Close(); return; }
  w3.pc = null;
  const a = $('#prAudio');
  if (a && !a.paused) a.pause();
  promo.audio = pc.prev.audio; promo.start = pc.prev.start; promo.dur = pc.prev.dur; promo.genFeats = null;
  if (a) { if (promo.audio?.token) a.src = prUrl(promo.audio.token); else if (promo.audio?.local) a.src = promo.audio.local; else a.removeAttribute('src'); }
  w3Close();
  if (back) pcBridge()?.call('w3d.back').catch(() => {});
}
function w3PcSay(text, pct) {
  const el = $('#w3PcJob');
  if (!el) return;
  el.hidden = !text;
  el.textContent = text ? `${text}${pct == null ? '' : ` ${Math.round(pct)} %`}` : '';
}
function w3PcButtons(off) { document.querySelectorAll('#w3Studio .w3-bottom button').forEach((b) => { b.disabled = off; }); }
async function w3PcUse() {
  if (w3.busy) return;
  const a = promo.audio;
  if (!a) { toast('Choisis d’abord ton son dans la Promo du logiciel'); return; }
  const cfg = JSON.parse(JSON.stringify(w3dClean(w3.cfg)));
  local.set('promoW3dCfg', cfg);
  w3.busy = true;
  w3.playing = false;
  const au = $('#prAudio');
  if (au && !au.paused) au.pause();
  w3PcButtons(true);
  try {
    w3PcSay('Le monde est filmé sur ton son…', 0);
    const audioBlob = await promoAudioFull(a);
    const media = await renderOnPhone({ audioBlob, start: promo.start, dur: promo.dur, lines: [], bgUrl: null, vis: { start: 0, len: null, speed: 1 },
      style: promo.style, pos: promo.pos, scale: promo.scale, title: a.title, gen: null, fx: promo.fx, kin: { ...promo.kin }, w3d: cfg },
    (t, p) => w3PcSay(t && /Création|vidéo/i.test(t) ? 'Le monde est filmé sur ton son…' : t, p));
    const uid = randHex(8);
    const size = 3e6;
    const of = Math.max(1, Math.ceil(media.blob.size / size));
    for (let i = 0; i < of; i++) {
      const buf = await media.blob.slice(i * size, Math.min(media.blob.size, (i + 1) * size)).arrayBuffer();
      await pcBridge().call('keep.part', { uid, i, of, b64: b64Of(buf) });
      w3PcSay('Envoi au logiciel…', ((i + 1) / of) * 100);
    }
    const name = `Monde 3D - ${W3D_SPECIALS[cfg.special]?.label || W3D_THEMES[cfg.theme]?.label || W3D_BIOMES[cfg.biome]?.label || 'monde'}`;
    await pcBridge().call('keep.done', { uid, of, title: name, as: 'visual', mime: media.mime });
    w3PcSay('');
    w3PcClose(false);  // le logiciel revient tout seul sur ta Promo, avec ce visuel
  } catch (e) {
    w3PcSay('');
    prErr(e);
  } finally {
    w3.busy = false;
    w3PcButtons(false);
  }
}
function w3Close() {
  w3.open = false;
  w3.playing = false;
  cancelAnimationFrame(w3.raf);
  const a = $('#prAudio');
  if (a && !a.paused) a.pause();
  $('#w3Studio')?.remove();
  document.body.classList.remove('w3-lock');
  promoW3dDraw(true);
}
function w3Now() {
  const a = $('#prAudio');
  if (promo.audio && a && !a.paused) return promoNow();
  return w3.t;
}
function w3Loop() {
  cancelAnimationFrame(w3.raf);
  let last = performance.now();
  const tick = (now) => {
    if (!w3.open) return;
    const a = $('#prAudio');
    const audioOn = promo.audio && a && !a.paused;
    if (w3.playing && !audioOn) {
      if (promo.audio) w3.playing = false;
      else { w3.t += (now - last) / 1000; if (w3.t >= w3Dur()) w3.t = 0; }
    }
    if (audioOn) w3.t = promoNow();
    last = now;
    const pl = $('#w3Play');
    if (pl) { const on = audioOn || w3.playing; if (pl.dataset.on !== String(on)) { pl.dataset.on = String(on); pl.replaceChildren(icon(on ? 'pause' : 'play'), on ? 'Pause' : 'Lecture'); } }
    if (audioOn || w3.playing || w3.dirtyFrame) { w3.dirtyFrame = false; w3Frame(); }
    w3.raf = requestAnimationFrame(tick);
  };
  w3.raf = requestAnimationFrame(tick);
}
let w3Drawing = false;
function w3Frame() {
  const cv = $('#w3Cv');
  if (!cv || w3Drawing) { w3.dirtyFrame = true; return; }
  w3Drawing = true;
  const t = w3Now();
  w3Draw(cv, w3.cfg, t).then((s) => { const mp = $('#w3Map'); if (mp) mp.hidden = !s.world; w3Map(s, t); const r = $('#w3Time'); if (r && document.activeElement !== r) r.value = t; const tl = $('#w3TimeL'); if (tl) tl.textContent = `${t.toFixed(1)} s / ${w3Dur().toFixed(1)} s`; })
    .catch(w3Fail).finally(() => { w3Drawing = false; $('#w3Load')?.setAttribute('hidden', ''); });
}
// réglage changé : le monde est recalculé un peu après (pas à chaque pixel du curseur)
function w3Refresh(now) {
  local.set('promoW3dCfg', w3.cfg);
  clearTimeout(w3.timer);
  const go = () => { w3.dirtyFrame = true; };  // w3.cfg reste le même objet (les curseurs le modifient)
  if (now) go(); else w3.timer = setTimeout(go, 260);
}
// carte : le relief vu du dessus, l'itinéraire de la caméra et où elle est
function w3Map(s, t) {
  const cv = $('#w3Map');
  if (!cv || !s.world) return;
  const g = cv.getContext('2d');
  const W = cv.width, w = s.world, N = w.N;
  const key = `${s.wkey}|${s.rkey}`;
  if (w3.mapKey !== key) {
    w3.mapKey = key;
    const lab = $('.w3-shape b');  // le nom du mouvement suit l'itinéraire calculé
    if (lab) lab.textContent = W3_SHAPES[s.route.shape] || '';
    const img = g.createImageData(W, W);
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const i = Math.floor((y / W) * N) * N + Math.floor((x / W) * N);
      const wet = w.H[i] < w.water + 0.2;
      const o = (y * W + x) * 4;
      img.data[o] = wet ? 50 : w.colors[i * 3] * 255; img.data[o + 1] = wet ? 110 : w.colors[i * 3 + 1] * 255; img.data[o + 2] = wet ? 170 : w.colors[i * 3 + 2] * 255; img.data[o + 3] = 255;
    }
    w3.map = img;
  }
  g.putImageData(w3.map, 0, 0);
  const P = (x, z) => [(x / w.L + 0.5) * W, (z / w.L + 0.5) * W];
  g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 1.5; g.beginPath();
  s.route.path.forEach(([x, z], k) => { const [px, py] = P(x, z); if (k) g.lineTo(px, py); else g.moveTo(px, py); });
  g.stroke();
  g.fillStyle = '#ffd060';
  for (const q of w.pois) { const [px, py] = P(q.x, q.z); g.fillRect(px - 1.5, py - 1.5, 3, 3); }
  const c = w3dCam(s.route, t);
  const [cx, cy] = P(c.x, c.z), [lx, ly] = P(c.lx, c.lz);
  g.strokeStyle = '#f2a33a'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + (lx - cx) * 1.5, cy + (ly - cy) * 1.5); g.stroke();
  g.fillStyle = '#f2a33a'; g.beginPath(); g.arc(cx, cy, 3.5, 0, Math.PI * 2); g.fill();
}

// --- petits contrôles
function w3Seg(opts, cur, set) {
  return h('div', { class: 'seg w3-seg' }, Object.entries(opts).map(([k, lab]) => h('button', { type: 'button', class: `seg-btn${cur === k ? ' active' : ''}`,
    onclick: (e) => { set(k); e.currentTarget.parentElement.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === e.currentTarget)); } }, typeof lab === 'object' ? lab.label : lab)));
}
// curseur : libellé, valeur affichée (en %, en degrés…), double-clic = valeur par défaut
function w3Range(label, get, set, min, max, step, fmt = (v) => `${Math.round(v * 100)} %`, dflt = null, cls = '') {
  const out = h('span', { class: 'w3-v' }, fmt(get()));
  const inp = h('input', { type: 'range', min, max, step, value: get(), class: cls,
    oninput: (e) => { const v = Number(e.target.value); set(v); out.textContent = fmt(v); },
    ondblclick: (e) => { if (dflt == null) return; e.target.value = dflt; set(dflt); out.textContent = fmt(dflt); } });
  return h('label', { class: 'w3-range' }, h('span', { class: 'w3-l' }, label), inp, out);
}
function w3Check(label, get, set) {
  return h('label', { class: 'w3-check' }, h('input', { type: 'checkbox', checked: get(), onchange: (e) => set(e.target.checked) }), h('span', {}, label));
}
function w3Chips(opts, cur, set) {
  return h('div', { class: 'w3-chips' }, Object.entries(opts).map(([k, lab]) => h('button', { type: 'button', class: `chip${cur.includes(k) ? ' on' : ''}`,
    onclick: (e) => {
      const on = !cur.includes(k);
      if (!on && cur.length === 1) { toast('Garde au moins un type'); return; }
      const next = on ? [...cur, k] : cur.filter((x) => x !== k);
      cur.splice(0, cur.length, ...next);
      e.currentTarget.classList.toggle('on', on);
      set(next);
    } }, lab)));
}
const w3Pct = (v) => `${Math.round(v * 100)} %`;
const w3X = (v) => `×${v.toFixed(2).replace('.', ',')}`;
const w3Deg = (v) => `${Math.round(v)}°`;
const w3Sgn = (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
const w3Hue = (cls) => `w3-hue${cls ? ` ${cls}` : ''}`;
// un groupe (arbres, fleurs, rochers, chaque élément du décor) : activé, densité, taille, effet
function w3Group(title, grp, extra) {
  const body = h('div', { class: 'w3-gbody', hidden: !grp.on || null });
  const ch = (k, v) => { grp[k] = v; w3Refresh(); };
  body.append(
    w3Range('Quantité', () => grp.density, (v) => ch('density', v), 0, 1, 0.01, w3Pct),
    grp.size != null ? w3Range('Taille', () => grp.size, (v) => ch('size', v), 0.3, 3, 0.05, w3X, 1) : null,
    grp.fx ? h('div', { class: 'w3-row' }, h('span', { class: 'w3-l' }, 'Effet'), w3Seg(W3D_FX, grp.fx, (k) => ch('fx', k))) : null,
    extra || null);
  return h('div', { class: 'w3-group' },
    h('label', { class: 'w3-gh' }, h('input', { type: 'checkbox', checked: grp.on, onchange: (e) => { grp.on = e.target.checked; body.hidden = !grp.on; w3Refresh(); } }), h('b', {}, title)),
    body);
}
function w3TabAdv(sub) {
  const c = w3.cfg;
  const T = c.terrain;
  const tch = (k, v) => { T[k] = v; w3Refresh(); };
  const gr = c.grade;
  const gch = (k, v) => { gr[k] = v; gr.preset = gr.preset || 'naturel'; local.set('promoW3dCfg', c); w3.scene?.setGrade(w3dGrade(gr)); w3.dirtyFrame = true; };
  if (sub === 'monde') {
    return [
      h('p', { class: 'w3-k' }, 'Paysage'),
      w3Seg(Object.fromEntries(Object.entries(W3D_BIOMES).map(([k, v]) => [k, v.label])), c.biome, (k) => {
        const B = W3D_BIOMES[k];
        c.biome = k;
        Object.assign(T, { mountains: B.mountains, hills: B.hills, rough: B.rough, scale: B.scale, water: B.water, river: B.river });
        delete c.trees.types; delete c.flowers.types;
        c.grass = {}; c.flowers.on = undefined;
        w3.cfg = w3dClean(c);
        w3Refresh(true);
        w3Panel();
      }),
      h('p', { class: 'w3-k' }, 'Relief (bruit de Perlin)'),
      w3Range('Montagnes', () => T.mountains, (v) => tch('mountains', v), 0, 1, 0.01, w3Pct),
      w3Range('Collines', () => T.hills, (v) => tch('hills', v), 0, 1, 0.01, w3Pct),
      w3Range('Détails du sol', () => T.rough, (v) => tch('rough', v), 0, 1, 0.01, w3Pct),
      w3Range('Largeur des reliefs', () => T.scale, (v) => tch('scale', v), 0.4, 2.5, 0.05, w3X, 1),
      w3Range('Taille du monde', () => T.size, (v) => tch('size', v), 0.5, 2, 0.05, w3X, 1),
      h('p', { class: 'w3-k' }, 'Eau'),
      w3Range('Niveau de l’eau (lacs, mer)', () => T.water, (v) => tch('water', v), 0, 0.7, 0.01, w3Pct),
      w3Check('Fleuve qui descend des hauteurs', () => T.river, (v) => tch('river', v)),
      w3Range('Largeur du fleuve', () => T.riverWidth, (v) => tch('riverWidth', v), 0.4, 3, 0.05, w3X, 1),
      h('p', { class: 'w3-k' }, 'Ciel'),
      w3Seg(W3D_SKIES, c.sky, (k) => { c.sky = k; w3Refresh(true); }),
    ];
  }
  if (sub === 'nature') {
    return [
      w3Group('Arbres', c.trees, w3Chips(W3D_TREES, c.trees.types, (v) => { c.trees.types = v; w3Refresh(); })),
      w3Group('Fleurs', c.flowers, w3Chips(W3D_FLOWERS, c.flowers.types, (v) => { c.flowers.types = v; w3Refresh(); })),
      w3Group('Rochers', c.rocks),
      w3Group('Herbe', c.grass),
      h('p', { class: 'w3-k' }, 'Ambiance dans l’air'),
      w3Seg(W3D_AMBIANCE, c.ambiance.type, (k) => { c.ambiance.type = k; w3Refresh(true); }),
      w3Range('Quantité', () => c.ambiance.density, (v) => { c.ambiance.density = v; w3Refresh(true); }, 0, 1, 0.01, w3Pct, 0.5),
    ];
  }
  if (sub === 'decor') {
    return [h('p', { class: 'hint' }, 'Un vrai placement : le château en hauteur au sec, le cachot creusé dans une pente, les chaînes tendues entre deux poteaux ou tombant du ciel, rien dans l’eau.'),
      ...Object.entries(W3D_PROPS).map(([k, lab]) => w3Group(lab, c.props[k]))];
  }
  if (sub === 'camera') {
    const cam = c.camera;
    const cch = (k, v) => { cam[k] = v; w3Refresh(); };
    return [
      w3Range('Hauteur', () => cam.height, (v) => cch('height', v), 0.3, 3, 0.05, w3X, 1),
      w3Range('Secousse sur les kicks', () => cam.shake, (v) => cch('shake', v), 0, 1, 0.01, w3Pct, 0.35),
      w3Range('Focale (angle de vue)', () => cam.fov, (v) => cch('fov', v), 30, 90, 1, w3Deg, 55),
    ];
  }
  // étalonnage
  const R = (label, k, min, max, step, fmt, d) => w3Range(label, () => gr[k], (v) => gch(k, v), min, max, step, fmt, d);
  return [
    h('p', { class: 'w3-k' }, 'Préréglages'),
    w3Seg(Object.fromEntries(Object.entries(W3D_GRADES).map(([k, v]) => [k, v.label])), gr.preset, (k) => { c.grade = w3dGradePreset(k); w3.scene?.setGrade(c.grade); local.set('promoW3dCfg', c); w3.dirtyFrame = true; w3Panel(); }),
    h('p', { class: 'w3-k' }, 'Lumière'),
    R('Exposition', 'exposure', -1, 1, 0.01, w3Sgn, 0), R('Contraste', 'contrast', -1, 1, 0.01, w3Sgn, 0), R('Noirs', 'blacks', -1, 1, 0.01, w3Sgn, 0),
    h('p', { class: 'w3-k' }, 'Couleur'),
    R('Saturation', 'saturation', -1, 1, 0.01, w3Sgn, 0), R('Température', 'temp', -1, 1, 0.01, w3Sgn, 0), R('Teinte (vert ↔ magenta)', 'tint', -1, 1, 0.01, w3Sgn, 0),
    w3Range('Décaler les couleurs', () => gr.hueShift, (v) => gch('hueShift', v), -180, 180, 1, w3Deg, 0, 'w3-hue shift'),
    h('p', { class: 'w3-k' }, 'Ombres et hautes lumières'),
    R('Couleur des ombres', 'shadows', 0, 1, 0.01, w3Pct, 0), w3Range('Teinte des ombres', () => gr.shadowsHue, (v) => gch('shadowsHue', v), 0, 360, 1, w3Deg, 210, w3Hue()),
    R('Couleur des hautes lumières', 'highlights', 0, 1, 0.01, w3Pct, 0), w3Range('Teinte des hautes lumières', () => gr.highlightsHue, (v) => gch('highlightsHue', v), 0, 360, 1, w3Deg, 40, w3Hue()),
    h('p', { class: 'w3-k' }, 'Garder une seule couleur'),
    w3Check('Ne garder qu’une couleur', () => gr.keep, (v) => gch('keep', v)),
    w3Range('Couleur gardée', () => gr.keepHue, (v) => gch('keepHue', v), 0, 360, 1, w3Deg, 120, w3Hue()),
    w3Range('Tolérance', () => gr.keepWidth, (v) => gch('keepWidth', v), 10, 180, 1, w3Deg, 60),
    w3Seg(W3D_KEEP_REST, gr.keepRest, (k) => gch('keepRest', k)),
    h('p', { class: 'w3-k' }, 'Image'),
    R('Grain', 'grain', 0, 1, 0.01, w3Pct, 0), R('Flou', 'blur', 0, 1, 0.01, w3Pct, 0), R('Netteté', 'sharpen', 0, 1, 0.01, w3Pct, 0),
    R('Halo des lumières', 'bloom', 0, 1, 0.01, w3Pct, 0.15), R('Vignette', 'vignette', 0, 1, 0.01, w3Pct, 0.2),
    R('Glitch', 'glitch', 0, 1, 0.01, w3Pct, 0), w3Check('Glitch surtout sur les kicks', () => gr.glitchKick, (v) => gch('glitchKick', v)),
    h('p', { class: 'w3-k' }, 'DA vert et noir'),
    R('Vert et noir', 'green', 0, 1, 0.01, w3Pct, 0), R('Lignes d’écran', 'scan', 0, 1, 0.01, w3Pct, 0),
  ];
}
const W3_SHAPES = { tour: 'Survol des lieux', boucle: 'Grande boucle', ligne: 'Long travelling', envol: 'Envol depuis le sol', spirale: 'Spirale vers le lieu' };
const w3NewWorld = () => {  // une autre version du même lieu (heure, relief, eau, végétation, plan)
  const seed = 2 + Math.floor(Math.random() * 999990);
  w3.cfg = w3.cfg.theme && !w3.cfg.special ? w3dTheme(w3.cfg.theme, seed) : { ...w3.cfg, seed };
  w3.t = 0; w3Refresh(true); w3Panel();
};
const w3NewRoute = () => { w3.cfg.camera.seed = (w3.cfg.camera.seed % 99999) + 1; w3.t = 0; w3Refresh(true); w3Panel(); };
function w3Tab() {
  const c = w3.cfg;
  if (w3.tab === 'lieux') {
    return [
      h('div', { class: 'w3-themes' }, Object.entries(W3D_THEMES).map(([k, t]) => h('button', { type: 'button', class: `w3-theme${c.theme === k ? ' active' : ''}`, 'data-theme': k,
        style: `--a:${t.sw[0]};--b:${t.sw[1]}`,
        onclick: () => { w3.cfg = c.theme === k ? w3dTheme(k, 2 + Math.floor(Math.random() * 999990)) : w3dTheme(k, 1); w3.t = 0; w3Refresh(true); w3Panel(); } }, h('span', {}, t.label)))),
      h('button', { type: 'button', class: 'ghost', onclick: () => { w3.cfg = w3dSurprise(); w3.t = 0; w3Refresh(true); w3Panel(); } }, icon('shuffle'), 'Surprends-moi'),
      h('p', { class: 'hint' }, 'Choisis un lieu : tout est déjà réglé (relief, nature, ciel, caméra, couleurs). « Nouveau monde » en donne une autre version (autre heure, autre relief, autre plan) ; recliquer sur le lieu aussi. Les réglages fins sont dans « Avancé ».'),
    ];
  }
  if (w3.tab === 'special') return w3TabSpecial();
  if (w3.tab === 'camera' && c.special) {
    return [
      h('p', { class: 'w3-k' }, 'Caméra de la scène'),
      h('p', { class: 'hint' }, 'La caméra suit le scénario de la scène : déjà en mouvement à la première seconde, elle s’arrête sur les moments forts et repart. « Autre itinéraire » (en bas) la fait tourner dans l’autre sens avec un autre rythme.'),
      w3Range('Secousse sur les kicks', () => c.camera.shake, (v) => { c.camera.shake = v; w3Refresh(); }, 0, 1, 0.01, w3Pct, 0.35),
    ];
  }
  if (w3.tab === 'camera') {
    const cam = c.camera;
    const shape = w3.scene?.route?.shape;
    return [
      h('p', { class: 'w3-k' }, 'Plan-séquence'),
      w3Seg(W3D_CAMS, cam.style, (k) => { cam.style = k; w3.t = 0; w3Refresh(true); w3Panel(); }),
      h('p', { class: 'hint' }, {
        drone: 'Vol haut et ample, passe à côté des lieux importants.',
        rase: 'Vol au ras du relief, plus rapide, qui épouse les vallées (en ville : entre les immeubles).',
        promenade: 'À pied, à hauteur d’yeux : le chemin évite l’eau, les pentes et les bâtiments.',
        orbite: 'Tourne autour du lieu principal.' }[cam.style]),
      h('p', { class: 'w3-shape' }, 'Mouvement : ', h('b', {}, W3_SHAPES[shape] || '…')),
      h('p', { class: 'hint' }, '« Autre itinéraire » (en bas) change vraiment de mouvement : survol des lieux, grande boucle, long travelling, envol depuis le sol, spirale…'),
    ];
  }
  return [
    c.special && w3.sub !== 'etalo' ? h('p', { class: 'hint w3-note' }, `Tu es sur la scène « ${W3D_SPECIALS[c.special].label} » : ces réglages sont pour les lieux. L’étalonnage, lui, s’applique à la scène.`) : null,
    h('div', { class: 'seg w3-tabs', id: 'w3Sub' }, Object.entries(W3_SUBS).map(([k, lab]) => h('button', { type: 'button', class: `seg-btn${w3.sub === k ? ' active' : ''}`,
      onclick: () => { w3.sub = k; w3Panel(); $('#w3Panel').scrollTop = 0; } }, lab))),
    ...w3TabAdv(w3.sub),
  ];
}
// l'onglet des scènes spéciales : 5 vraies scènes de clip, la couleur du squelette
function w3SpecialPick(k) {
  const c = w3.cfg, S = W3D_SPECIALS[k];
  w3.cfg = w3dClean({ ...c, special: k, grade: c.special === k ? c.grade : w3dGradePreset(S.grade) });
  w3.scene?.setGrade(w3.cfg.grade);
  w3.t = 0;
  w3Refresh(true);
  w3Panel();
}
function w3TabSpecial() {
  const c = w3.cfg, cur = c.special;
  const out = [
    h('p', { class: 'hint' }, 'De vraies scènes de clip écrites plan par plan. Pas d’attente : la caméra est déjà en action à la première seconde, et tout le scénario se cale sur la durée de ton extrait.'),
    h('div', { class: 'w3-themes w3-specials' }, Object.entries(W3D_SPECIALS).map(([k, s]) => h('button', { type: 'button', class: `w3-theme${cur === k ? ' active' : ''}`, 'data-special': k,
      style: `--a:${s.sw[0]};--b:${s.sw[1]}`, onclick: () => w3SpecialPick(k) }, h('span', {}, s.label)))),
  ];
  if (!cur) return out;
  out.push(h('p', { class: 'hint' }, W3D_SPECIALS[cur].hint));
  if (cur === 'squelette') {
    const sk = c.skel;
    const mark = (hex) => $$('#w3Panel .w3-sw').forEach((b) => b.classList.toggle('on', b.dataset.c === hex));
    out.push(h('p', { class: 'w3-k' }, 'Couleur du squelette'),
      h('div', { class: 'w3-swatches' },
        Object.entries(W3D_SKEL_COLORS).map(([hex, lab]) => h('button', { type: 'button', class: `w3-sw${sk.color === hex ? ' on' : ''}`, 'data-c': hex, title: lab, 'aria-label': lab, style: `--c:${hex}`,
          onclick: () => { sk.color = hex; mark(hex); const i = $('#w3SkC'); if (i) i.value = hex; w3Refresh(true); } })),
        h('input', { type: 'color', id: 'w3SkC', value: sk.color, title: 'Ta couleur', 'aria-label': 'Ta couleur', oninput: (e) => { sk.color = e.target.value.toLowerCase(); mark(sk.color); w3Refresh(true); } })),
      w3Range('Os qui brillent', () => sk.glow, (v) => { sk.glow = v; w3Refresh(true); }, 0, 1, 0.01, w3Pct, 0.35));
  }
  if (W3D_SPECIALS[cur].color) {  // « Les yeux », « La reine » : la couleur de la lumière
    const spc = c.spc || (c.spc = {}), now = spc[cur] || W3D_SP_COLOR_DEF[cur];
    const mark = (hex) => $$('#w3Panel .w3-sw').forEach((b) => b.classList.toggle('on', b.dataset.c === hex));
    const set = (hex) => { spc[cur] = hex; mark(hex); const i = $('#w3SpC'); if (i) i.value = hex; w3.scene?.sp?.setColor?.(hex); w3Refresh(true); };
    out.push(h('p', { class: 'w3-k' }, W3D_SPECIALS[cur].color),
      h('div', { class: 'w3-swatches' },
        Object.entries(W3D_SP_COLORS).map(([hex, lab]) => h('button', { type: 'button', class: `w3-sw${now === hex ? ' on' : ''}`, 'data-c': hex, title: lab, 'aria-label': lab, style: `--c:${hex}`, onclick: () => set(hex) })),
        h('input', { type: 'color', id: 'w3SpC', value: now, title: 'Ta couleur', 'aria-label': 'Ta couleur', oninput: (e) => set(e.target.value.toLowerCase()) })));
  }
  out.push(h('button', { type: 'button', class: 'ghost', onclick: () => { c.special = ''; w3.cfg = w3dClean(c); w3.t = 0; w3Refresh(true); w3Panel(); } }, icon('x'), 'Revenir aux lieux'));
  return out;
}
const W3_SUBS = { monde: 'Monde', nature: 'Nature', decor: 'Décor', camera: 'Caméra', etalo: 'Étalonnage' };
const W3_TABS = { lieux: 'Lieux', special: 'Scène spéciale', camera: 'Caméra', avance: 'Avancé' };
function w3Panel() {
  const p = $('#w3Panel');
  if (!p) return;
  const st = p.scrollTop;
  p.replaceChildren(...w3Tab().filter(Boolean));
  p.scrollTop = st;
  $$('#w3Tabs .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === w3.tab));
}
function w3Build() {
  const dur = w3Dur();
  const time = h('input', { type: 'range', id: 'w3Time', min: 0, max: dur, step: 0.01, value: w3.t, 'aria-label': 'Moment',
    oninput: (e) => {
      w3.t = Number(e.target.value);
      const a = $('#prAudio');
      if (promo.audio && a) { if (!a.paused) a.currentTime = promo.start + w3.t; promo.lastT = w3.t; }
      w3.dirtyFrame = true;
    } });
  const root = h('div', { class: 'w3-studio', id: 'w3Studio', role: 'dialog', 'aria-label': 'Studio 3D' },
    h('div', { class: 'w3-top' },
      h('b', {}, 'Studio 3D'),
      h('span', { class: 'hint' }, w3.pc ? (promo.audio ? `Pour ta Promo : ${promo.audio.title} (${prDurTxt(dur)})` : `Pour ta Promo (${prDurTxt(dur)}) : choisis ton son dans le logiciel pour le caler dessus`)
        : promo.audio ? `Sur ton son (${prDurTxt(dur)})` : `Sans son : ${prDurTxt(dur)} (choisis ton son à l’étape 1)`),
      h('span', { class: 'w3-pcjob', id: 'w3PcJob', hidden: true }),
      h('button', { type: 'button', class: 'pr-x w3-close', title: w3.pc ? 'Retour à la Promo' : 'Fermer', 'aria-label': 'Fermer', onclick: () => (w3.pc ? w3PcClose() : w3Close()) }, icon('x'))),
    h('div', { class: 'w3-main' },
      h('div', { class: 'w3-view' },
        h('div', { class: 'w3-screen' },
          h('canvas', { id: 'w3Cv', width: W3_PW, height: W3_PH }),
          h('div', { class: 'w3-load', id: 'w3Load' }, 'Chargement de la 3D…'),
          h('canvas', { id: 'w3Map', class: 'w3-map', width: 112, height: 112, title: 'Le monde vu du dessus et l’itinéraire de la caméra' })),
        h('div', { class: 'w3-ctl' },
          h('button', { type: 'button', class: 'primary', id: 'w3Play', onclick: () => {
            if (promo.audio) { const a = $('#prAudio'); if (a && !a.paused) a.pause(); else promoPlay(w3.t >= w3Dur() - 0.1 ? 0 : w3.t); return; }
            w3.playing = !w3.playing;
          } }, icon('play'), 'Lecture'),
          time, h('span', { class: 'hint', id: 'w3TimeL' }, ''))),
      h('div', { class: 'w3-side' },
        h('div', { class: 'seg w3-tabs', id: 'w3Tabs' }, Object.entries(W3_TABS).map(([k, lab]) => h('button', { type: 'button', class: `seg-btn${w3.tab === k ? ' active' : ''}`, 'data-tab': k,
          onclick: () => { w3.tab = k; w3Panel(); $('#w3Panel').scrollTop = 0; } }, lab))),
        h('div', { class: 'w3-panel', id: 'w3Panel' }))),
    h('div', { class: 'w3-bottom' },
      h('button', { type: 'button', class: 'ghost', onclick: () => { w3NewWorld(); toast('Nouveau monde'); } }, icon('shuffle'), 'Nouveau monde'),
      h('button', { type: 'button', class: 'ghost', onclick: () => { w3NewRoute(); toast('Nouvel itinéraire'); } }, icon('loop'), 'Autre itinéraire'),
      w3.pc ? h('button', { type: 'button', class: 'primary', onclick: () => w3PcUse() }, icon('check'), 'Utiliser ce monde pour ma Promo')
        : h('button', { type: 'button', class: 'primary', onclick: () => { promoW3dUse(w3.cfg); w3Close(); toast('Monde 3D choisi : il sera filmé dans ta vidéo'); } }, icon('check'), 'Utiliser ce monde')));
  queueMicrotask(w3Panel);
  return root;
}

// ----- la vidéo : le monde filmé image par image (pour le téléphone, et pour le PC qui la garde)
async function w3VideoScene(cfg, dur) {
  const big = !matchMedia('(pointer: coarse)').matches && !isNative() && dur <= 60;  // long extrait : images plus légères
  const cv = document.createElement('canvas');
  cv.width = big ? 1080 : 720; cv.height = big ? 1920 : 1280;
  const s = await new W3Scene(cv, { samples: big ? 4 : 2, shadowSize: big ? 2048 : 1024 }).init();
  s.build(cfg, dur);
  return s;
}
