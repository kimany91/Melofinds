// Sculpture par champs de distance (SDF) → maillage lisse d'un seul tenant (surface nets), sans
// modèle 3D extérieur : les personnages des scènes spéciales sont « modelés » ici, comme de l'argile
// (formes fondues les unes dans les autres), puis articulés (poids de peau calculés ici aussi).

// ---------- bruit
function spHash3(x, y, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// bruit de valeur 3D lisse, dans [0, 1]
export function spNoise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  const h = (i, j, k) => spHash3(xi + i, yi + j, zi + k);
  return l(l(l(h(0, 0, 0), h(1, 0, 0), u), l(h(0, 1, 0), h(1, 1, 0), u), v), l(l(h(0, 0, 1), h(1, 0, 1), u), l(h(0, 1, 1), h(1, 1, 1), u), v), w);
}
export const spFbm = (x, y, z, oct = 3) => { let s = 0, a = 0.5, f = 1, n = 0; for (let i = 0; i < oct; i++) { s += a * spNoise3(x * f, y * f, z * f); n += a; a *= 0.5; f *= 2.03; } return s / n; };

// ---------- opérations
export const spSmin = (a, b, k) => { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const spSmax = (a, b, k) => -spSmin(-a, -b, k);

// repère orthonormé dont l'axe y suit dir (et z au plus près de zHint)
export function spBasis(dir, zHint = [0, 0, 1]) {
  const n = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const y = n(dir);
  let x = cr(y, zHint);
  if (Math.hypot(...x) < 1e-6) x = cr(y, [1, 0, 0]);
  x = n(x);
  return [x, y, n(cr(x, y))];
}

// ---------- formes (chacune : d(x, y, z), boîte englobante, réglages de fusion)
// o : { k: fusion avec ce qui précède, tag, bone, sub: creuse au lieu d'ajouter, disp: (x,y,z) → relief, amp: relief max }
function spPrim(d, box, o = {}) {
  return { d, box, k: o.k ?? 0.02, tag: o.tag ?? 0, bone: o.bone ?? null, sub: Boolean(o.sub), disp: o.disp || null, amp: o.amp ?? 0, cut: o.cut || null };
}
// cône arrondi (rayon ra en a → rb en b)
export function spCone(a, b, ra, rb, o) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const L2 = bx * bx + by * by + bz * bz || 1e-9;
  const r = Math.max(ra, rb);
  return spPrim((x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / L2));
    return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
  }, [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r, Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r], o);
}
// chaîne de cônes passant par des points (rayons au choix à chaque point)
export function spChain(pts, rad, o) { return pts.slice(1).map((p, i) => spCone(pts[i], p, rad[i], rad[i + 1], { ...o, k: i ? (o?.kc ?? 0.004) : o?.k })); }
// ellipsoïde (rayons r, repère B = [ax, ay, az] ou axes du monde)
export function spEll(c, r, o, B) {
  const [X, Y, Z] = B || [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const m = Math.max(r[0], r[1], r[2]);
  return spPrim((x, y, z) => {
    const px = x - c[0], py = y - c[1], pz = z - c[2];
    const u = (px * X[0] + py * X[1] + pz * X[2]) / r[0], v = (px * Y[0] + py * Y[1] + pz * Y[2]) / r[1], w = (px * Z[0] + py * Z[1] + pz * Z[2]) / r[2];
    const k0 = Math.hypot(u, v, w);
    const k1 = Math.hypot(u / r[0], v / r[1], w / r[2]);
    return k1 < 1e-9 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
  }, [c[0] - m, c[1] - m, c[2] - m, c[0] + m, c[1] + m, c[2] + m], o);
}
// boîte arrondie (demi-tailles h, arrondi rr, repère B)
export function spBox(c, h, rr, o, B) {
  const [X, Y, Z] = B || [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const m = Math.hypot(h[0], h[1], h[2]) + rr;
  return spPrim((x, y, z) => {
    const px = x - c[0], py = y - c[1], pz = z - c[2];
    const qx = Math.abs(px * X[0] + py * X[1] + pz * X[2]) - h[0], qy = Math.abs(px * Y[0] + py * Y[1] + pz * Y[2]) - h[1], qz = Math.abs(px * Z[0] + py * Z[1] + pz * Z[2]) - h[2];
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - rr;
  }, [c[0] - m, c[1] - m, c[2] - m, c[0] + m, c[1] + m, c[2] + m], o);
}
// tore (centre c, axe y du repère B), rayon R, épaisseur r
export function spTorus(c, R, r, o, B) {
  const [X, Y, Z] = B || [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const m = R + r;
  return spPrim((x, y, z) => {
    const px = x - c[0], py = y - c[1], pz = z - c[2];
    const u = px * X[0] + py * X[1] + pz * X[2], v = px * Y[0] + py * Y[1] + pz * Y[2], w = px * Z[0] + py * Z[1] + pz * Z[2];
    return Math.hypot(Math.hypot(u, w) - R, v) - r;
  }, [c[0] - m, c[1] - m, c[2] - m, c[0] + m, c[1] + m, c[2] + m], o);
}
// une forme quelconque (d et sa boîte)
export const spCustom = (d, box, o) => spPrim(d, box, o);

// ---------- le champ : formes ajoutées (fusion douce) puis creusées
const spBoxDist = (b, x, y, z) => Math.hypot(Math.max(b[0] - x, 0, x - b[3]), Math.max(b[1] - y, 0, y - b[4]), Math.max(b[2] - z, 0, z - b[5]));
const spPd = (p, x, y, z) => { let d = p.d(x, y, z); if (p.disp) d += p.disp(x, y, z); if (p.cut) d = spSmax(d, p.cut(x, y, z), p.cut.k ?? 0.004); return d; };
export function spField(prims) {
  const add = prims.filter((p) => !p.sub), sub = prims.filter((p) => p.sub);
  const f = (x, y, z) => {
    let d = 1e9;
    for (const p of add) {
      if (d < 1e8 && spBoxDist(p.box, x, y, z) - p.amp >= d + p.k) continue;  // trop loin pour compter
      const e = spPd(p, x, y, z);
      d = d >= 1e8 ? e : spSmin(d, e, p.k);
    }
    for (const p of sub) {
      if (spBoxDist(p.box, x, y, z) - p.amp >= p.k - d) continue;
      d = spSmax(d, -spPd(p, x, y, z), p.k);
    }
    return d;
  };
  // la forme ajoutée la plus proche (sa couleur, son os)
  f.nearest = (x, y, z) => {
    let best = null, bd = 1e9;
    for (const p of add) {
      if (spBoxDist(p.box, x, y, z) - p.amp > bd) continue;
      const e = spPd(p, x, y, z);
      if (e < bd) { bd = e; best = p; }
    }
    return best;
  };
  // le même champ, exact à moins de `margin` de la surface, mais bien plus rapide : l'espace est rangé en
  // cases, chaque case ne connaît que les formes proches d'elle
  f.fast = (lo, hi, margin, S) => {
    const nx = Math.max(1, Math.ceil((hi[0] - lo[0]) / S)), ny = Math.max(1, Math.ceil((hi[1] - lo[1]) / S)), nz = Math.max(1, Math.ceil((hi[2] - lo[2]) / S));
    const cells = new Array(nx * ny * nz);
    const near = (list, a) => list.filter((p) => { let s = 0; for (let i = 0; i < 3; i++) s += Math.max(p.box[i] - a[i] - S, 0, a[i] - p.box[i + 3]) ** 2; return Math.sqrt(s) - p.amp - p.k <= margin; });
    const cl = (v, n) => (v < 0 ? 0 : v >= n ? n - 1 : v);
    const at = (x, y, z) => {
      if (x < lo[0] || y < lo[1] || z < lo[2] || x > lo[0] + nx * S || y > lo[1] + ny * S || z > lo[2] + nz * S) return null;
      const i = cl(Math.floor((x - lo[0]) / S), nx), j = cl(Math.floor((y - lo[1]) / S), ny), k = cl(Math.floor((z - lo[2]) / S), nz), q = i + nx * (j + ny * k);
      return (cells[q] ||= (() => { const a = [lo[0] + i * S, lo[1] + j * S, lo[2] + k * S]; return spField([...near(add, a), ...near(sub, a)]); })());
    };
    const g = (x, y, z) => { const c = at(x, y, z); return c ? Math.min(c(x, y, z), 1e8) : f(x, y, z); };
    g.nearest = (x, y, z) => at(x, y, z)?.nearest(x, y, z) || f.nearest(x, y, z);
    return g;
  };
  return f;
}
// boîte englobant toutes les formes ajoutées (+ marge)
export function spBounds(prims, m = 0.02) {
  const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  for (const p of prims) if (!p.sub) for (let i = 0; i < 3; i++) { b[i] = Math.min(b[i], p.box[i] - p.amp); b[i + 3] = Math.max(b[i + 3], p.box[i + 3] + p.amp); }
  return [[b[0] - m, b[1] - m, b[2] - m], [b[3] + m, b[4] + m, b[5] + m]];
}

// ---------- maillage : « surface nets » (un sommet par cellule traversée, des quadrilatères)
// Les valeurs loin de la surface sont reprises d'une grille 4 fois plus grossière (bien plus rapide).
export function spMesh(f, lo, hi, h) {
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1;
  const C = 4;
  const cx = Math.ceil((nx - 1) / C) + 1, cy = Math.ceil((ny - 1) / C) + 1, cz = Math.ceil((nz - 1) / C) + 1;
  const G = new Float32Array(cx * cy * cz);
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) G[i + cx * (j + cy * k)] = f(lo[0] + i * C * h, lo[1] + j * C * h, lo[2] + k * C * h);
  const band = (C * 0.87 + 2.5) * h;
  const F = new Float32Array(nx * ny * nz);
  const ff = f.fast ? f.fast(lo, hi, band + 2 * h, 10 * h) : f;
  let evals = 0;
  for (let k = 0; k < nz; k++) {
    const kk = Math.min(cz - 1, Math.round(k / C));
    for (let j = 0; j < ny; j++) {
      const jj = Math.min(cy - 1, Math.round(j / C));
      for (let i = 0; i < nx; i++) {
        const q = G[Math.min(cx - 1, Math.round(i / C)) + cx * (jj + cy * kk)];
        if (Math.abs(q) > band) { F[i + nx * (j + ny * k)] = q; continue; }
        F[i + nx * (j + ny * k)] = ff(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
        evals++;
      }
    }
  }
  // bords de la grille : toujours dehors (maillage fermé)
  const at = (i, j, k) => i + nx * (j + ny * k);
  const cell = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const ci = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k);
  const pos = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      const v = F[at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))];
      cv[c] = v;
      if (v < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of E) {
      if ((cv[a] < 0) === (cv[b] < 0)) continue;
      const t = cv[a] / (cv[a] - cv[b]);
      sx += (a & 1) + ((b & 1) - (a & 1)) * t;
      sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
      sz += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t;
      n++;
    }
    cell[ci(i, j, k)] = pos.length / 3;
    pos.push(lo[0] + (i + sx / n) * h, lo[1] + (j + sy / n) * h, lo[2] + (k + sz / n) * h);
  }
  const idx = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) [b, d] = [d, b];
    // la diagonale la plus courte
    const l = (p, q) => (pos[p * 3] - pos[q * 3]) ** 2 + (pos[p * 3 + 1] - pos[q * 3 + 1]) ** 2 + (pos[p * 3 + 2] - pos[q * 3 + 2]) ** 2;
    if (l(a, c) <= l(b, d)) idx.push(a, b, c, a, c, d);
    else idx.push(a, b, d, b, c, d);
  };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v0 = F[at(i, j, k)] < 0;
    // arête x : cellules autour dans le plan (y, z)
    if (i < nx - 1 && j > 0 && k > 0 && j < ny - 1 && k < nz - 1 && v0 !== (F[at(i + 1, j, k)] < 0))
      quad(cell[ci(i, j - 1, k - 1)], cell[ci(i, j, k - 1)], cell[ci(i, j, k)], cell[ci(i, j - 1, k)], !v0);
    // arête y : plan (z, x)
    if (j < ny - 1 && i > 0 && k > 0 && i < nx - 1 && k < nz - 1 && v0 !== (F[at(i, j + 1, k)] < 0))
      quad(cell[ci(i - 1, j, k - 1)], cell[ci(i - 1, j, k)], cell[ci(i, j, k)], cell[ci(i, j, k - 1)], !v0);
    // arête z : plan (x, y)
    if (k < nz - 1 && i > 0 && j > 0 && i < nx - 1 && j < ny - 1 && v0 !== (F[at(i, j, k + 1)] < 0))
      quad(cell[ci(i - 1, j - 1, k)], cell[ci(i, j - 1, k)], cell[ci(i, j, k)], cell[ci(i - 1, j, k)], !v0);
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx), evals, grid: nx * ny * nz };
}

// normales (gradient du champ) et occlusion ambiante (creux plus sombres), par sommet
export function spShade(f, pos, h, aoStep = 0.012) {
  const n = pos.length / 3, N = new Float32Array(n * 3), AO = new Float32Array(n);
  const e = h * 0.5;
  for (let v = 0; v < n; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    let gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    gx /= l; gy /= l; gz /= l;
    N[v * 3] = gx; N[v * 3 + 1] = gy; N[v * 3 + 2] = gz;
    let occ = 0;
    for (let s = 1; s <= 4; s++) { const dd = s * aoStep; occ += Math.max(0, dd - f(x + gx * dd, y + gy * dd, z + gz * dd)) / (1 << s); }
    AO[v] = Math.max(0.25, Math.min(1, 1 - (occ / aoStep) * 1.6));
  }
  return { N, AO };
}

// poids de peau : chaque sommet suit l'os de sa forme (poids 1), et se mêle à l'os parent ou enfant
// seulement autour de l'articulation qui les relie (boule de rayon R[os enfant]) : pas d'épaule qui
// suit tout le flanc quand le bras se lève.
// joint[os] : point de l'articulation (début de l'os) ; parent[os] ; R[os] : rayon du mélange à cette articulation
export function spSkin(pos, boneOf, joint, parent, R, names) {
  const n = pos.length / 3, SI = new Uint16Array(n * 4), SW = new Float32Array(n * 4);
  const id = new Map(names.map((b, i) => [b, i]));
  const kids = {};
  for (const b of names) if (parent[b]) (kids[parent[b]] ||= []).push(b);
  for (let v = 0; v < n; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const own = boneOf(v);
    const ws = [{ b: own, w: 1 }];
    const near = (j, r) => { const p = joint[j]; const d = Math.hypot(x - p[0], y - p[1], z - p[2]) / r; return Math.exp(-d * d); };
    if (parent[own]) ws.push({ b: parent[own], w: near(own, R[own]) });
    for (const c of kids[own] || []) ws.push({ b: c, w: near(c, R[c]) });
    ws.sort((p, q) => q.w - p.w);
    const top = ws.slice(0, 4), sum = top.reduce((s, c) => s + c.w, 0);
    top.forEach((c, i) => { SI[v * 4 + i] = id.get(c.b); SW[v * 4 + i] = c.w / sum; });
  }
  return { SI, SW };
}
