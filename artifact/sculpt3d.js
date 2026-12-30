// ===== Sculptures des scènes spéciales : personnages, os, pierres, fleurs, bois, métal. Tout est modelé
// avec src/core/sculpt.js (champs de distance fondus) ou tourné à la main, rien n'est chargé. Le petit relief
// (maille du sweat, fil du jean, pores de l'os, veines du marbre, rouille…) est calculé au pixel.
const W3SC_GLSL = `
float sdH(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float sdN(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sdH(i), sdH(i + vec3(1,0,0)), f.x), mix(sdH(i + vec3(0,1,0)), sdH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(sdH(i + vec3(0,0,1)), sdH(i + vec3(1,0,1)), f.x), mix(sdH(i + vec3(0,1,1)), sdH(i + vec3(1,1,1)), f.x), f.y), f.z); }
float sdF(vec3 p){ return sdN(p) * 0.55 + sdN(p * 2.1 + 3.7) * 0.3 + sdN(p * 4.3 + 9.1) * 0.15; }
float sdCrack(vec3 p){ return 1.0 - smoothstep(0.0, 0.055, abs(sdF(p) - 0.5)); }
`;
// chaque matière : relief h (en mètres), couleur c et rugosité r modifiées ; px = taille d'un pixel sur l'objet
const W3SC_KIND = {
  pique: `float f = 1.0 - smoothstep(0.0004, 0.0016, px); vec2 q = vec2(p.x + p.z * 0.8, p.y) * 330.0; q.x += 0.5 * mod(floor(q.y), 2.0); vec2 g = fract(q) - 0.5; float n = sdF(p * 9.0);
    h = f * 0.0006 * smoothstep(0.2, 0.48, length(g)) + 0.0007 * sdN(p * 55.0); c *= 0.9 + 0.16 * n; c *= 1.0 - 0.14 * f * smoothstep(0.36, 0.1, length(g)); r = 0.0;`,
  jean: `float f = 1.0 - smoothstep(0.0003, 0.001, px); float n = sdF(p * vec3(14.0, 5.0, 14.0));
    h = f * 0.0005 * sdN(vec3(p.x + p.y, p.y - p.x, p.z) * vec3(300.0, 1100.0, 700.0)) + 0.0008 * sdN(p * 80.0);
    c *= 0.72 + 0.55 * n; c = mix(c, vec3(0.42, 0.47, 0.55), smoothstep(0.62, 0.8, n) * 0.25); r = 0.0;`,
  cuir: `h = 0.0004 * sdN(p * 260.0) + 0.0005 * sdN(p * 90.0); c *= 0.9 + 0.16 * sdF(p * 40.0); r = 0.12 * (sdN(p * 50.0) - 0.5);`,
  peau: `h = 0.0001 * sdN(p * 520.0) + 0.00005 * sdN(p * 160.0); float n = sdF(p * 60.0); c *= mix(vec3(0.95, 0.88, 0.86), vec3(1.04), n); r = 0.14 * (sdN(p * 90.0) - 0.5);`,
  os: `float n = sdF(p * 16.0), cr = sdCrack(p * vec3(24.0, 9.0, 24.0));
    h = 0.0007 * sdN(p * 130.0) + 0.0003 * sdN(p * 420.0) - 0.0005 * cr;
    c *= mix(vec3(0.66, 0.52, 0.36), vec3(1.04, 1.02, 0.98), smoothstep(0.28, 0.6, n)); c *= 1.0 - 0.3 * cr; r = 0.2 * (n - 0.5);`,
  fer: `float n = sdF(p * 22.0), ru = smoothstep(0.5, 0.68, sdF(p * 13.0 + 4.0));
    h = 0.0011 * sdN(p * 75.0) + ru * 0.0009 * sdN(p * 260.0) - 0.0003 * smoothstep(0.8, 1.0, sdN(p * vec3(40.0, 400.0, 40.0)));
    c *= 0.75 + 0.5 * n; c = mix(c, vec3(0.2, 0.075, 0.028), ru * 0.75); r = ru * 0.45 + (n - 0.5) * 0.25;`,
  pierre: `float n = sdF(p * 1.3), cr = sdCrack(p * 0.9), st = sdN(vec3(p.x * 0.6, p.y * 9.0, p.z * 0.6));
    h = 0.03 * sdF(p * 5.0) + 0.012 * sdN(p * 26.0) + 0.012 * st - 0.02 * cr;
    c *= (0.62 + 0.7 * n) * (0.88 + 0.24 * sdN(p * 34.0)); c *= 1.0 - 0.45 * cr; r = -0.2 * smoothstep(0.55, 0.8, n);`,
  dalle: `float n = sdF(p * 1.1), cr = sdCrack(p * 1.4 + 2.0), t = smoothstep(-0.03, -0.012, p.y), R = length(p.xz), an = atan(p.z, p.x);
    float g = 0.0; g = max(g, smoothstep(0.035, 0.02, abs(R - 2.05))); g = max(g, smoothstep(0.03, 0.015, abs(R - 5.05))); g = max(g, smoothstep(0.035, 0.02, abs(R - 6.9)));
    float ce = floor(an * 6.3662), fx = (fract(an * 6.3662) - 0.5) * R / 6.3662, fy = R - 5.95; vec2 q = vec2(abs(fx), fy); float id = sdH(vec3(ce, 3.0, 7.0)), ru = 1.0;
    ru = min(ru, abs(q.x - 0.13 - 0.1 * id * sin(fy * 5.0))); ru = min(ru, abs(length(vec2(fx, fy - 0.3 * id)) - 0.13)); ru = min(ru, max(abs(fy + 0.35 - 0.4 * id), q.x - 0.24)); ru = max(ru, abs(fy) - 0.52);
    g = max(g, smoothstep(0.022, 0.01, ru)) * t; g *= 1.0 - 0.55 * smoothstep(0.5, 0.7, sdF(p * 3.0));
    h = 0.016 * sdF(p * 6.0) + 0.006 * sdN(p * 40.0) - 0.022 * g - 0.012 * cr; c *= (0.68 + 0.6 * n) * (0.88 + 0.24 * sdN(p * 34.0)); c *= 1.0 - 0.55 * g; c *= 1.0 - 0.4 * cr; r = -0.16 * smoothstep(0.55, 0.8, n); float f2 = abs(sdF(p * 2.3 + 2.0) - 0.5); scG = max(g, t * (1.0 - smoothstep(0.0, 0.016, f2)));`,
  ecorce: `float g = sdN(vec3(p.x * 14.0, p.y * 2.2, p.z * 14.0)), k = sdN(vec3(p.x * 38.0, p.y * 6.0, p.z * 38.0));
    h = 0.03 * g + 0.012 * k; c *= 0.45 + 0.8 * g * (0.6 + 0.6 * k); r = 0.0;`,
  bois: `float g = sdN(vec3(p.x * 26.0, p.y * 26.0, p.z * 1.6)), k = sdF(vec3(p.x * 60.0, p.y * 60.0, p.z * 3.0));
    h = 0.006 * g + 0.004 * k; c *= 0.55 + 0.55 * g + 0.35 * k; r = 0.12 * (k - 0.5);`,
  coque: `float row = floor(p.y * 3.6 + 40.0), fy = fract(p.y * 3.6 + 40.0), len = p.z * 0.42 + sdH(vec3(row, 1.0, 2.0)) * 3.0, fz = fract(len), id = sdH(vec3(row, floor(len), 5.0));
    float jy = smoothstep(0.0, 0.07, fy) * smoothstep(1.0, 0.93, fy), jz = smoothstep(0.0, 0.012, fz) * smoothstep(1.0, 0.988, fz), g = sdN(vec3(p.x * 9.0, p.y * 34.0, p.z * 1.7) + id * 9.0), g2 = sdN(vec3(p.x * 20.0, p.y * 90.0, p.z * 4.0));
    float nz = min(fz, 1.0 - fz) / 0.42, cl = smoothstep(0.045, 0.03, length(vec2(nz - 0.1, (abs(fy - 0.5) - 0.24) / 3.6)));
    h = 0.03 * jy * jz + 0.008 * g + 0.003 * g2 + 0.01 * cl; c *= (0.62 + 0.55 * id) * (0.6 + 0.65 * g) * (0.85 + 0.3 * g2) * (0.3 + 0.7 * jy * jz); c = mix(c, vec3(0.03), cl * 0.6); r = -0.25 * sdN(p * 3.0);`,
  marbre: `float w = sdF(p * 5.0) * 2.4; float v1 = 1.0 - smoothstep(0.0, 0.09, abs(sin((p.x + p.y * 1.4 + p.z * 0.7) * 5.0 + w * 3.0))); float v2 = 1.0 - smoothstep(0.0, 0.05, abs(sdF(p * 9.0 + w) - 0.5));
    h = 0.0; c *= mix(vec3(1.0), vec3(0.62, 0.58, 0.6), v1 * 0.55 * sdN(p * 6.0) + v2 * 0.2); r = 0.08 * v1;`,
  voile: `float f = 1.0 - smoothstep(0.004, 0.02, px); float s = smoothstep(0.03, 0.0, abs(fract(p.x * 0.85) - 0.5) * 1.18); float n = sdF(p * vec3(0.9, 0.5, 1.0));
    h = f * 0.002 * sin(p.x * 260.0) * sin(p.y * 260.0) + 0.02 * s + 0.05 * sdF(p * vec3(2.2, 0.8, 1.0)); c *= (0.74 + 0.42 * n) * (1.0 - 0.25 * s); r = 0.0;`,
  ecaille: `vec2 q = vec2(atan(p.y, p.x) * 5.4, p.z * 15.0); q.x += 0.5 * mod(floor(q.y), 2.0); vec2 g = vec2(fract(q.x) - 0.5, fract(q.y)); float e = length(vec2(g.x, g.y * 0.8 - 0.1));
    h = 0.016 * smoothstep(0.62, 0.2, e); c *= 0.55 + 0.7 * smoothstep(0.62, 0.15, e); r = 0.0;`,
};
// ajoute la matière à un matériau (garde un onBeforeCompile déjà posé). k : échelle de l'objet, inst : place de chaque copie dans le hasard
function w3ScMat(mat, kind, k = 1, o = {}) {
  const prev = Object.hasOwn(mat, 'onBeforeCompile') ? mat.onBeforeCompile : null;
  const flap = o.flap;  // tissu qui claque au vent : { value } de 0 à 1, uT le temps
  if (o.glow) mat.emissive = new W3T.Color(1, 1, 1);
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    if (flap) { sh.uniforms.uFlap = flap; sh.uniforms.uFlapT = o.uT; }
    if (o.glow) sh.uniforms.uScG = o.glow;
    sh.vertexShader = `varying vec3 vScP;${flap ? ' uniform float uFlap, uFlapT;' : ''}\n${sh.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
vScP = ${o.src || 'position'} * ${k.toFixed(4)};
${flap ? 'transformed += objectNormal * uFlap * (0.006 * sin(position.y * 55.0 + uFlapT * 31.0 + position.x * 20.0) + 0.005 * sin(position.x * 70.0 - uFlapT * 43.0 + position.z * 30.0));' : ''}
#ifdef USE_INSTANCING
vScP += fract(instanceMatrix[3].xyz * 0.37) * 5.0;
#endif`);
    sh.fragmentShader = `varying vec3 vScP; float scH, scR, scG;${o.glow ? ' uniform float uScG;' : ''}\n${W3SC_GLSL}
vec3 scBump(vec3 vp, vec3 N, float h, float fd){ vec3 a = dFdx(vp), b = dFdy(vp); vec3 r1 = cross(b, N), r2 = cross(N, a); float det = dot(a, r1) * fd;
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2); return normalize(abs(det) * N - g); }
void scDetail(vec3 p, float px, inout vec3 c, inout float h, inout float r){ ${W3SC_KIND[kind]} }
${sh.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
{ vec3 cc = diffuseColor.rgb; scH = 0.0; scR = 0.0; scG = 0.0; scDetail(vScP, length(fwidth(vScP)), cc, scH, scR); diffuseColor.rgb = cc; scH *= ${(1 / k).toFixed(4)}; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + scR, 0.05, 1.0);')
      .replace('#include <emissivemap_fragment>', o.glow ? 'totalEmissiveRadiance = vec3(1.0, 0.32, 0.07) * scG * uScG;' : '#include <emissivemap_fragment>')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = scBump(-vViewPosition, normal, scH, faceDirection);');
  };
  const pk = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `sc-${kind}-${k}-${o.src || ''}-${flap ? 1 : 0}${o.glow ? 1 : 0}-${prev ? String(prev).length : 0}-${pk ? pk() : ''}`;
  return mat;
}

// ---------- plis de tissu : des bourrelets ronds séparés par des creux, serrés aux articulations
// a → b : l'axe du membre ; list : [où (0-1), largeur (m), hauteur (m), écart entre plis (m), biais]
function w3ScFolds(a, b, list, sd = 0) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d);
  const [X, Y, Z] = spBasis(d);
  const fn = (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const s = px * Y[0] + py * Y[1] + pz * Y[2], u = px * X[0] + py * X[1] + pz * X[2], w = px * Z[0] + py * Z[1] + pz * Z[2];
    let o = 0;
    for (const [c, wd, amp, gap, tilt = 0.4] of list) {
      const q = (s - c * L) / wd;
      if (q * q > 5) continue;
      const n = spNoise3(x * 13 + sd, y * 13, z * 13);
      const ph = (s + tilt * (u * 0.8 + w * 0.6) + (n - 0.5) * 0.07) / gap * Math.PI;
      o += amp * Math.exp(-q * q) * (Math.abs(Math.sin(ph)) - 0.62) * (0.45 + 1.1 * spNoise3(x * 7 - sd, y * 7, z * 7));
    }
    return -o;
  };
  return { disp: fn, amp: Math.max(...list.map((l) => l[2])) * 1.2 };
}
// une main : poignet, paume, quatre doigts à trois phalanges, pouce. curl : repli de chaque doigt ; map : place dans le corps
function w3ScHand(map, dir, curl, o) {
  const P = [], M = (p) => map(p), E = (c, r, k) => P.push(spEll(M(c), r, { ...o, k }, [dir([1, 0, 0]), dir([0, 1, 0]), dir([0, 0, 1])]));
  P.push(spCone(M([0, 0, -0.06]), M([0, 0, 0]), 0.025, 0.024, { ...o, k: 0.01 }));
  E([0.001, 0, 0.045], [0.038, 0.016, 0.046], 0.02);
  E([-0.021, -0.008, 0.028], [0.018, 0.014, 0.03], 0.018);
  E([0.026, -0.007, 0.042], [0.014, 0.012, 0.034], 0.018);
  W3SP_HAND_F.forEach((f, i) => {
    const { W, N } = w3SpFinger({ ...f, sp: f.sp * 0.6, c: curl[i] });
    for (let j = 0; j < 3; j++) P.push(spCone(M(W[j]), M(W[j + 1]), f.r[j] * 0.98, f.r[j + 1], { ...o, k: j ? 0.003 : 0.011 }));
    P.push(spEll(M([W[0][0], W[0][1] + 0.004, W[0][2]]), [0.0108, 0.0108, 0.0108], { ...o, k: 0.008 }));
    for (let j = 1; j < 3; j++) P.push(spEll(M(W[j].map((v, q) => v + N[j - 1][q] * f.r[j] * 0.22)), Array(3).fill(f.r[j] * 1.04), { ...o, k: 0.003 }));
    P.push(spCone(M([f.x * 0.35, 0.012, 0.012]), M([f.x, 0.012, 0.084]), 0.0022, 0.0028, { ...o, k: 0.007 }));
  });
  const TH = [[-0.022, -0.008, 0.012], [-0.041, -0.018, 0.044], [-0.04, -0.031, 0.069], [-0.03, -0.041, 0.088]], TR = [0.0155, 0.0118, 0.0104, 0.0088];
  for (let j = 0; j < 3; j++) P.push(spCone(M(TH[j]), M(TH[j + 1]), TR[j], TR[j + 1], { ...o, k: j ? 0.004 : 0.014 }));
  return P;
}
const W3SC_GRIP = [[0.55, 0.85, 0.5], [0.7, 0.95, 0.55], [0.8, 1.0, 0.55], [0.85, 1.0, 0.6]];

// ---------- le jeune homme : polo (col rabattu, patte à boutons, manches courtes), jean qui casse sur les baskets,
// bras nus, mains à moitié fermées, cheveux courts. Pas de visage : une forme lisse, dans l'ombre.
function w3ScManGeo(T, rig) {
  const { L, B } = rig;
  const top = { tag: 'top' }, jean = { tag: 'jean' }, rib = { tag: 'rib' }, skin = { tag: 'skin' };
  const ribs = (c, b, n, amp = 0.0016) => ({ amp, disp: (x, y, z) => { const p = [x - c[0], y - c[1], z - c[2]]; return -amp * Math.cos(n * Math.atan2(p[0] * b[2][0] + p[1] * b[2][1] + p[2] * b[2][2], p[0] * b[0][0] + p[1] * b[0][1] + p[2] * b[0][2])); } });
  const W0 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const tF = w3ScFolds(L('hips', 0, 0.02, 0), L('neck'), [[0.1, 0.08, 0.01, 0.055, 0.55], [0.42, 0.1, 0.006, 0.08, -0.8], [0.8, 0.09, 0.0045, 0.075, 0.9]], 3);
  const T1 = { ...top, ...tF, k: 0.06 };
  const torso = [
    spEll(L('spine', 0, 0.03, 0), [0.17, 0.11, 0.12], { ...T1, bone: 'spine', k: 0.03 }),
    spEll(L('spine', 0, 0.16, 0.002), [0.166, 0.13, 0.12], { ...T1, bone: 'spine' }),
    spEll(L('chest', 0, 0.03, 0.004), [0.176, 0.13, 0.124], { ...T1, bone: 'chest' }),
    spEll(L('chest', 0, 0.12, 0.006), [0.182, 0.1, 0.12], { ...T1, bone: 'chest' }),
    ...[-1, 1].map((s) => spEll(L('chest', 0.075 * s, 0.1, 0.078), [0.078, 0.06, 0.04], { ...top, bone: 'chest', k: 0.05 })),
    ...[-1, 1].map((s) => spEll(L('chest', 0.085 * s, 0.13, -0.07), [0.07, 0.08, 0.045], { ...top, bone: 'chest', k: 0.05 })),
    ...[-1, 1].map((s) => spCone(L('chest', 0.03 * s, 0.222, -0.016), L('chest', 0.166 * s, 0.176, -0.004), 0.05, 0.05, { ...top, bone: 'chest', k: 0.05 })),
    spCone(L('hips', 0, 0.12, 0), L('hips', 0, 0.1, 0), 0.125, 0.125, { ...T1, bone: 'hips', k: 0.05 }),
    spEll(L('hips', 0, 0.04, 0), [0.178, 0.058, 0.13], { ...T1, bone: 'hips', k: 0.04 }),
  ];
  const nk = L('neck'), hip = L('hips');
  const stand = spCone(L('chest', 0, 0.2, -0.012), [nk[0], nk[1] + 0.03, nk[2] - 0.006], 0.07, 0.062, { ...top, bone: 'neck', k: 0.02 });
  const cloth = spField([...torso, stand]), CB = [-0.16, nk[1] - 0.2, -0.17, 0.16, nk[1] + 0.06, 0.2];
  // le col : une épaisseur posée sur les épaules, deux pointes devant ; la patte et ses boutons ; l'ourlet du bas
  const V = (y) => 0.004 + Math.max(0, y - (nk[1] - 0.075)) * 0.42;  // l'ouverture du col (demi-largeur)
  const shell = (d, a, b) => Math.hypot(Math.max(Math.abs(d - a) - b + 0.0015, 0), 0) + Math.min(Math.abs(d - a) - b + 0.0015, 0) - 0.0015;
  const vneck = spCustom((x, y, z) => -Math.min(V(y) - Math.abs(x), z - nk[2] - 0.01, y - nk[1] + 0.075), [-0.05, nk[1] - 0.08, nk[2], 0.05, nk[1] + 0.08, 0.2], { sub: true, k: 0.002 });
  const hem = hip[1] - 0.022;
  const jeans = [
    spEll(L('hips', 0, -0.03, 0), [0.158, 0.12, 0.114], { ...jean, bone: 'hips', cut: (x, y) => y - hem - 0.014 }),
    ...[-1, 1].map((s) => spEll(L('hips', 0.066 * s, -0.085, -0.042), [0.088, 0.092, 0.08], { ...jean, bone: 'hips', k: 0.04 })),
  ];
  const body = [
    ...torso, stand,
    spCustom((x, y, z) => { const dx = x - hip[0], dz = (z - hip[2]) * 1.36, r = Math.hypot(dx, dz) - 0.19 - 0.004 * Math.sin(Math.atan2(dz, dx) * 7 + 1), b = Math.abs(y - hem - 0.022) - 0.018; return Math.hypot(Math.max(r, 0), Math.max(b, 0)) + Math.min(Math.max(r, b), 0) - 0.004; },
      [-0.24, hem - 0.01, -0.2, 0.24, hem + 0.06, 0.2], { ...rib, bone: 'hips', k: 0.024, amp: 0.004 }),
    vneck,
  ];
  const collar = [
    spCustom((x, y, z) => {
      const dx = x - nk[0], dz = z - nk[2] + 0.006, a = Math.abs(Math.atan2(dx, dz)), rho = Math.hypot(dx, dz * 0.92);
      const out = 0.096 + 0.036 * Math.exp(-(((a - 0.6) / 0.3) ** 2)) - 0.012 * Math.exp(-((a / 0.26) ** 2));
      const e = (rho - out) * 0.75, t = y - nk[1] - 0.034; if (e > 0.03 || t > 0.03) return Math.max(e, t);
      const open = z > nk[2] ? V(y) + 0.003 - Math.abs(dx) : -1;
      return spSmax(spSmax(shell(cloth(x, y, z), 0.0045, 0.0052), e, 0.006), Math.max(t, open), 0.004);
    }, CB, { ...rib, bone: 'chest', k: 0.0012, amp: 0.004 }),
    spCustom((x, y, z) => { const e = Math.max(Math.abs(x - 0.002) - 0.0155, y - nk[1] + 0.055, nk[1] - 0.185 - y, -z); return e > 0.02 ? e : spSmax(shell(cloth(x, y, z), 0.0008, 0.0042), e, 0.004); }, CB, { ...rib, bone: 'chest', k: 0.001, amp: 0.002 }),
    vneck,
  ];
  const button = (y) => { let z = 0.25; for (let i = 0; i < 40; i++) { const d = cloth(0.002, y, z); if (d < 0.001) break; z -= Math.max(0.0006, d * 0.7); } return spEll([0.002, y, z + 0.0048], [0.0052, 0.0052, 0.0022], { tag: 'cord', bone: 'chest', k: 0.0008 }); };
  const small = [-0.092, -0.128, -0.164].map((d) => button(nk[1] + d));
  for (const [s, k] of [[1, 'L'], [-1, 'R']]) {
    const a = L(`arm${k}`), f = L(`fore${k}`), h = L(`hand${k}`, 0, 0.045, 0), g = L(`leg${k}`), n = L(`shin${k}`), t = L(`foot${k}`, 0, 0.06, 0);
    const aF = w3ScFolds(a, f, [[0.1, 0.07, 0.007, 0.05, 0.9], [0.5, 0.06, 0.004, 0.05, 0.5]], s * 5);
    const lF = w3ScFolds(g, n, [[0.06, 0.09, 0.011, 0.06, 0.9], [0.9, 0.09, 0.011, 0.05, 0.4]], s * 11);
    const sF = w3ScFolds(n, t, [[0.06, 0.08, 0.012, 0.045, -0.4], [0.5, 0.12, 0.005, 0.08, 0.7], [0.84, 0.075, 0.017, 0.04, 0.3]], s * 13);
    body.push(
      spEll(L(`arm${k}`, 0, -0.035, 0), [0.053, 0.066, 0.058], { ...top, bone: `arm${k}`, k: 0.045 }, B(`arm${k}`)),
      spCone(L(`arm${k}`, 0, -0.04, 0), L(`arm${k}`, 0, -0.165, 0.002), 0.0555, 0.06, { ...top, ...aF, bone: `arm${k}`, k: 0.03 }),
      // le bord côtelé de la manche, un peu écarté du bras
      spCustom((() => { const O = L(`arm${k}`), R = B(`arm${k}`); return (x, y, z) => { const q = [x - O[0], y - O[1], z - O[2]], l = R.map((v) => v[0] * q[0] + v[1] * q[1] + v[2] * q[2]); const r = Math.hypot(l[0], l[2]) - 0.0605, e = Math.abs(l[1] + 0.182) - 0.011; return Math.hypot(Math.max(r, 0), Math.max(e, 0)) + Math.min(Math.max(r, e), 0) - 0.003; }; })(),
        (() => { const o = L(`arm${k}`, 0, -0.182, 0); return [o[0] - 0.09, o[1] - 0.07, o[2] - 0.09, o[0] + 0.09, o[1] + 0.07, o[2] + 0.09]; })(), { ...rib, bone: `arm${k}`, k: 0.003, amp: 0.002 }),
      (() => { const c = spCone(L(`arm${k}`, 0, -0.193, 0), L(`arm${k}`, 0, -0.26, 0), 0.05, 0.053, { sub: true, k: 0.002 }); return c; })(),
    );
    jeans.push(
      spCone(L(`leg${k}`, 0, 0.0, 0), n, 0.09, 0.074, { ...jean, ...lF, bone: `leg${k}`, k: 0.045, cut: (x, y) => y - hem - 0.014 }),
      spEll(L(`shin${k}`, 0, 0, 0.008), [0.07, 0.07, 0.07], { ...jean, bone: `shin${k}`, k: 0.02 }),
      spCone(n, t, 0.073, 0.064, { ...jean, ...sF, bone: `shin${k}`, k: 0.02 }),
      spCone(L(`foot${k}`, 0, 0.066, 0.004), L(`foot${k}`, 0, 0.045, 0.007), 0.067, 0.068, { ...jean, bone: `shin${k}`, k: 0.006 }),
      // couture sur le côté de la jambe
      spCone(L(`leg${k}`, 0.098 * s, -0.08, 0), L(`shin${k}`, 0.071 * s, -0.02, 0), 0.0035, 0.0035, { ...jean, bone: `leg${k}`, k: 0.005 }));
  }
  // --- la tête : crâne, mâchoire, oreilles, nuque ; à la place du visage, un volume lisse
  const H = (x, y, z) => L('head', x, y, z), hs = { ...skin, bone: 'head' };
  const head = [
    spEll(H(0, 0.125, -0.014), [0.074, 0.088, 0.09], { ...hs, k: 0.03 }), spEll(H(0, 0.07, 0.016), [0.058, 0.066, 0.064], { ...hs, k: 0.035 }),
    spEll(H(0, 0.1, 0.034), [0.056, 0.066, 0.05], { ...hs, k: 0.03 }), spEll(H(0, 0.022, 0.05), [0.026, 0.02, 0.024], { ...hs, k: 0.03 }),
    ...[-1, 1].map((s) => spCone(H(0.052 * s, 0.05, -0.006), H(0.018 * s, 0.02, 0.05), 0.018, 0.016, { ...hs, k: 0.025 })),
    spEll(H(0, 0.082, 0.078), [0.01, 0.022, 0.013], { ...hs, k: 0.022 }), spCone(H(-0.03, 0.115, 0.066), H(0.03, 0.115, 0.066), 0.01, 0.01, { ...hs, k: 0.02 }),
    ...[-1, 1].flatMap((s) => [spEll(H(0.077 * s, 0.088, -0.014), [0.0065, 0.029, 0.018], { ...hs, k: 0.006 }), spTorus(H(0.081 * s, 0.093, -0.016), 0.0165, 0.0036, { ...hs, k: 0.004 }, spBasis([1, 0, 0.35 * s], [0, 1, 0])),
      spEll(H(0.088 * s, 0.088, -0.01), [0.008, 0.014, 0.008], { sub: true, k: 0.004 })]),
    spCone(L('chest', 0, 0.19, -0.012), H(0, 0.05, -0.02), 0.057, 0.052, { ...skin, bone: 'neck', k: 0.025 }),
    ...[-1, 1].map((s) => spCone(L('chest', 0.012 * s, 0.232, 0.042), H(0.052 * s, 0.05, -0.024), 0.009, 0.013, { ...skin, bone: 'neck', k: 0.016 })),
    spEll([nk[0], nk[1] + 0.045, nk[2] + 0.046], [0.011, 0.014, 0.011], { ...skin, bone: 'neck', k: 0.014 }),
    spEll(L('chest', 0, 0.165, 0.022), [0.085, 0.075, 0.07], { ...skin, bone: 'chest', k: 0.03 }),
    // les cheveux : courts et bouclés dessus, plus ras sur les côtés
    { ...spEll(H(0, 0.137, -0.02), [0.0795, 0.09, 0.0945], { tag: 'hair', bone: 'head', k: 0.0015, amp: 0.012,
      disp: (x, y, z) => { const q = H(0, 0, 0), h = w3SpC01((y - q[1] - 0.13) / 0.07), n = spNoise3(x * 95, y * 95, z * 95), w = Math.abs(Math.sin(x * 150 + 5 * spNoise3(x * 40, y * 40, z * 40)) * Math.sin(z * 150 + y * 90)); return 0.003 - 0.0105 * h * (0.45 + 0.55 * w) - 0.003 * n; } }),
    cut: (x, y, z) => { const q = H(0, 0, 0), Y = y - q[1], Z = z - q[2]; const n = 0.004 * spNoise3(x * 300, y * 300, z * 300), X = Math.abs(x - q[0]); const f = 0.152 - 0.12 * Math.max(0, X - 0.04), t = w3SpC01((Z - 0.012) / 0.012), u = w3SpC01((Z + 0.03) / 0.014); return (0.045 + (0.098 - 0.045) * u) * (1 - t) + f * t - n - Y; } },
  ];
  // --- les baskets : semelle épaisse, bout, languette, lacets, talon
  const feet = [];
  for (const [s, k] of [[1, 'L'], [-1, 'R']]) {
    const fb = B(`foot${k}`), P = (x, y, z) => L(`foot${k}`, x, y, z), o = { bone: `foot${k}` };
    const O = P(0, 0, 0), loc = (x, y, z) => { const q = [x - O[0], y - O[1], z - O[2]]; return fb.map((a) => q[0] * a[0] + q[1] * a[1] + q[2] * a[2]); };
    const outline = (x, z, g) => { const t = Math.max(0, Math.min(1, (z + 0.045) / 0.165)); return Math.hypot(x - 0.006 * s * Math.sin(t * 3.1), z - (-0.045 + 0.165 * t)) - (0.037 + 0.012 * t * t + g); };
    const box = [Math.min(P(-0.07, 0, 0)[0], P(0.07, 0, 0)[0]) - 0.02, O[1] - 0.075, O[2] - 0.12, Math.max(P(-0.07, 0, 0)[0], P(0.07, 0, 0)[0]) + 0.02, O[1] + 0.05, O[2] + 0.2];
    const slab = (y0, y1, g, rr) => (x, y, z) => { const [a, b, c] = loc(x, y, z); const d2 = outline(a, c, g) + rr, dy = Math.abs(b - (y0 + y1) / 2) - (y1 - y0) / 2 + rr; return Math.hypot(Math.max(d2, 0), Math.max(dy, 0)) + Math.min(Math.max(d2, dy), 0) - rr; };
    feet.push(spCustom((x, y, z) => { const [, b, c] = loc(x, y, z); const d = slab(-0.062 + 0.012 * w3SpC01((c - 0.1) / 0.07) ** 2, -0.03, 0.005, 0.007)(x, y, z); return d + 0.0014 * Math.exp(-(((b + 0.044) / 0.002) ** 2)); }, box, { ...o, tag: 'sole', k: 0.003, amp: 0.004 }),
      spEll(P(0, -0.018, 0.088), [0.046, 0.034, 0.078], { ...o, tag: 'shoe', k: 0.006 }, fb),
      spEll(P(0, -0.006, 0.02), [0.042, 0.045, 0.08], { ...o, tag: 'shoe', k: 0.03 }, fb),
      spEll(P(0, 0.008, -0.036), [0.041, 0.048, 0.045], { ...o, tag: 'shoe', k: 0.02 }, fb),
      spEll(P(0, -0.024, 0.122), [0.0475, 0.0275, 0.053], { ...o, tag: 'cap', k: 0.001 }, fb),
      spCone(P(0, 0.012, 0.06), P(0, 0.04, 0.034), 0.015, 0.014, { ...o, tag: 'cap', k: 0.008 }),
      spBox(P(0, 0.022, -0.078), [0.012, 0.022, 0.002], 0.004, { ...o, tag: 'cap', k: 0.004 }, fb),
      spCone(P(0, 0.09, 0), P(0, 0.02, 0), 0.036, 0.036, { ...o, tag: 'sock', k: 0.004 }));
    for (let i = 0; i < 5; i++) { const z = 0.045 + i * 0.0165, y = 0.041 - i * 0.0095; feet.push(...spChain([P(-0.026, y - 0.012, z + 0.003), P(0, y + 0.002, z - 0.002), P(0.026, y - 0.012, z + 0.003)], [0.0036, 0.004, 0.0036], { ...o, tag: 'cap', k: 0.002 })); }
  }
  const hands = [], arms = [];
  for (const [s, k] of [[1, 'L'], [-1, 'R']]) {
    const hb = B(`hand${k}`), at = ([x, y, z]) => L(`hand${k}`, s * y, -z, -x);
    const dir = ([x, y, z]) => [0, 1, 2].map((i) => s * y * hb[0][i] - z * hb[1][i] - x * hb[2][i]);
    hands.push(...w3ScHand(at, dir, W3SC_GRIP, { tag: 'skin', bone: `hand${k}` }));
    const h = L(`hand${k}`, 0, 0.045, 0), A = (x, y, z) => L(`arm${k}`, x * s, y, z), F = (x, y, z) => L(`fore${k}`, x * s, y, z), oa = { ...skin, bone: `arm${k}` }, of = { ...skin, bone: `fore${k}` };
    arms.push(spCone(A(0, -0.17, 0), A(0, -0.29, 0), 0.04, 0.038, oa), spEll(A(-0.002, -0.2, 0.013), [0.028, 0.065, 0.026], { ...oa, k: 0.012 }, B(`arm${k}`)), spEll(A(0.003, -0.21, -0.012), [0.03, 0.06, 0.025], { ...oa, k: 0.012 }, B(`arm${k}`)),
      spEll(F(0, 0, -0.005), [0.037, 0.038, 0.036], { ...of, k: 0.01 }, B(`fore${k}`)), spEll(F(0, 0.004, -0.03), [0.015, 0.02, 0.013], { ...of, k: 0.015 }, B(`fore${k}`)),
      spCone(F(0, 0.0, 0), h, 0.037, 0.0255, { ...of, k: 0.02 }), spEll(F(0.012, -0.075, 0.004), [0.026, 0.075, 0.029], { ...of, k: 0.012 }, B(`fore${k}`)), spEll(F(-0.01, -0.08, 0.002), [0.025, 0.07, 0.028], { ...of, k: 0.012 }, B(`fore${k}`)),
      spCone(h, L(`hand${k}`, 0, 0.0, 0), 0.0255, 0.0235, { ...of, k: 0.012 }), spEll(L(`hand${k}`, 0.014 * s, 0.03, -0.016), [0.009, 0.011, 0.009], { ...of, k: 0.01 }));
  }
  const paint = (c, p, x, y, z) => {
    const t = p?.tag;
    if (t === 'hair') { const n = spNoise3(x * 120, y * 120, z * 120); c.setRGB(0.05 + 0.05 * n, 0.038 + 0.035 * n, 0.032 + 0.028 * n); }
    else if (t === 'rib') c.setScalar(0.9);
    else if (t === 'cord') c.setRGB(0.93, 0.91, 0.86);
    else if (t === 'sole') c.setRGB(0.92, 0.9, 0.85);
    else if (t === 'cap') c.setRGB(0.95, 0.94, 0.9);
    else if (t === 'shoe') c.setRGB(0.86, 0.85, 0.81);
    else if (t === 'sock') c.setRGB(0.8, 0.8, 0.79);
    else if (t === 'skin') { const n = spNoise3(x * 60, y * 60, z * 60); c.setRGB(0.66 + 0.06 * n, 0.42, 0.3);
      const q = H(0, 0.09, 0.09), d = Math.hypot((x - q[0]) / 0.062, (y - q[1]) / 0.085, (z - q[2]) / 0.07); if (p.bone === 'head') c.multiplyScalar(0.3 + 0.7 * w3SpC01((d - 0.35) / 0.85)); }
    else c.setScalar(1);
  };
  const cls = (p) => ({ top: 0, rib: 0, cord: 2, jean: 1, shoe: 2, cap: 2, sole: 2, sock: 2, skin: 3, hair: 4 }[p?.tag] ?? 0);
  const mk = (pr, h, ao) => w3SpSkinGeo(T, w3SpSculpt(T, pr, h, paint, cls, ao, true), rig.segs);
  return [mk(body, 0.0074, 0.022), mk(jeans, 0.0078, 0.022), mk(collar, 0.0036, 0.009), mk(small, 0.0016, 0.005), mk(head, 0.0042, 0.013), mk(arms, 0.0062, 0.016), mk(feet, 0.0044, 0.01), mk(hands, 0.0034, 0.008)];
}
function w3ScMan(T, o = {}) {
  const rig = w3SpBindRig(T);
  let geo = W3SP_CACHE.get('man');
  if (!geo) { geo = w3ScManGeo(T, rig); W3SP_CACHE.set('man', geo); }
  const P = T.MeshPhysicalMaterial, C = (h) => new T.Color(h), wind = { flap: { value: 0 }, uT: { value: 0 } };
  const mats = [w3ScMat(new P({ color: C(o.top ?? 0xe6e0d2), vertexColors: true, roughness: 0.95, sheen: 0.6, sheenRoughness: 0.75, sheenColor: C(o.sheen ?? 0x6a645a) }), 'pique', 1, wind),
    w3ScMat(new P({ color: C(o.jean ?? 0x2a3242), vertexColors: true, roughness: 0.9, sheen: 0.25, sheenRoughness: 0.8, sheenColor: C(0x5a6a88) }), 'jean', 1, wind),
    w3ScMat(new T.MeshStandardMaterial({ color: C(o.shoe ?? 0xffffff), vertexColors: true, roughness: 0.6 }), 'cuir'),
    w3ScMat(new P({ vertexColors: true, roughness: 0.55, sheen: 0.3, sheenRoughness: 0.5, sheenColor: C(0xffb090) }), 'peau'),
    new P({ vertexColors: true, roughness: 0.7, sheen: 0.6, sheenRoughness: 0.4, sheenColor: C(0x6a5a50) })];
  const skel = new T.Skeleton(W3SP_BONES.map((b) => rig.J[b]));
  for (const g of geo) {
    const sm = new T.SkinnedMesh(g, mats);
    sm.frustumCulled = false; sm.castShadow = true; sm.receiveShadow = true;
    rig.root.add(sm);
    sm.bind(skel, new T.Matrix4());
  }
  w3SpPose(rig, { y: 0 });
  rig.wind = wind;
  return rig;
}

// ---------- fers : une bande forgée, sa charnière, sa patte boulonnée et l'œillet où s'accroche la chaîne (derrière : -z)
function w3ScCuffGeo(T, R, sz = 1) {
  const key = `cuff${R}`;
  if (W3SP_CACHE.has(key)) return W3SP_CACHE.get(key);
  const hb = 0.0165, th = 0.0062;
  const band = spCustom((x, y, z) => {
    const q = Math.hypot(x, z) - R, e = Math.abs(y);
    const lip = 0.0022 * Math.exp(-(((e - hb + 0.003) / 0.0035) ** 2));
    const a = Math.abs(q) - th + 0.002 - lip, b = e - hb + 0.002;
    return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - 0.002;
  }, [-R - 0.02, -0.02, -R - 0.02, R + 0.02, 0.02, R + 0.02], { k: 0.003 });
  const P = [band, spCone([R + 0.004, -0.021, 0], [R + 0.004, 0.021, 0], 0.0068, 0.0068, { k: 0.002 }),
    spBox([-R - 0.008, 0, 0], [0.008, 0.011, 0.0035], 0.002, { k: 0.002 }), spCone([-R - 0.01, 0, -0.012], [-R - 0.01, 0, 0.012], 0.0046, 0.0046, { k: 0.001 }),
    spEll([-R - 0.01, 0, 0.013], [0.0075, 0.0075, 0.004], { k: 0.001 }), spEll([-R - 0.01, 0, -0.013], [0.0075, 0.0075, 0.004], { k: 0.001 }),
    spTorus([0, 0, -R - 0.016], 0.0145, 0.0052, { k: 0.004 }, [[1, 0, 0], [0, 1, 0], [0, 0, 1]])];
  for (let i = 0; i < 6; i++) { const a = 0.5 + i * 1.047; P.push(spEll([Math.cos(a) * (R + th), 0, Math.sin(a) * (R + th)], [0.0042, 0.0042, 0.0042], { k: 0.001 })); }
  const g = w3SpSculpt(T, P, Math.max(0.0026, R * 0.028), (c) => c.setScalar(1), null, 0.008);
  if (sz !== 1) g.scale(1, 1, sz);
  g.computeBoundingSphere();
  W3SP_CACHE.set(key, g);
  return g;
}
// un morceau de la plateforme : dessus plat aux bords cassés, flancs de roche qui se resserrent vers le bas
function w3ScShard(T, pts, depth, seed) {
  const out = [];  // contour redécoupé régulièrement
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2)); for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
  const N = out.length, cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const rows = [[0, 0.075, 0], [-0.008, 0.045, 0.01], [-0.045, 0.022, 0.02], [-0.12, 0.03, 0.05]], K = 8;
  for (let i = 1; i <= K; i++) rows.push([-0.12 - (depth - 0.12) * (i / K) ** 1.15, 0.03, 0.05 + 0.2 * Math.min(1, i / 3)]);
  const pos = [cx, 0, cz], idx = [];
  rows.forEach(([y, gap, am], r) => { const f = r < 4 ? 1 : 1 - 0.82 * ((r - 3) / K) ** 1.5;
    for (const [x, z] of out) { const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz) || 1; const n = spNoise3(x * 1.9 + seed, y * 1.5, z * 1.9) - 0.75 + 0.5 * spNoise3(x * 6, y * 5 + seed, z * 6); const q = Math.max(0.02, (d - gap) * f + n * am - 0.02 * am); pos.push(cx + (dx / d) * q, y + (r > 4 ? (spNoise3(x * 2.3, seed, z * 2.3) - 0.5) * 0.5 : 0), cz + (dz / d) * q); } });
  const last = pos.length / 3; pos.push(cx, -depth - 0.25, cz);
  const at = (r, i) => 1 + r * N + (i % N);
  let area = 0; for (let i = 0; i < N; i++) { const a = out[i], b = out[(i + 1) % N]; area += a[0] * b[1] - b[0] * a[1]; }
  const tri = (a, b, c) => (area > 0 ? idx.push(a, c, b) : idx.push(a, b, c));
  for (let i = 0; i < N; i++) { tri(0, at(0, i), at(0, i + 1)); for (let r = 0; r < rows.length - 1; r++) { tri(at(r, i), at(r + 1, i), at(r + 1, i + 1)); tri(at(r, i), at(r + 1, i + 1), at(r, i + 1)); } tri(last, at(rows.length - 1, i + 1), at(rows.length - 1, i)); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const nor = g.attributes.normal, col = new Float32Array(pos.length); nor.setXYZ(0, 0, 1, 0); for (let i = 0; i < N; i++) nor.setXYZ(1 + i, 0, 1, 0);
  for (let v = 0; v < pos.length / 3; v++) { const y = pos[v * 3 + 1], u = w3SpC01(-y / 0.3), m = 0.6 + 0.4 * w3SpC01(1 + y / 5); col.set([(0.3 - 0.17 * u) * m, (0.275 - 0.165 * u) * m, (0.25 - 0.16 * u) * m], v * 3); }
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  return { g, cx, cz };
}
// une colonne antique : socle carré, moulures, fût cannelé un peu renflé, chapiteau ; ébréchée, parfois cassée en haut
function w3ScColumn(T, h, seed, broken) {
  const rows = [], add = (y, r, sq = 0, fl = 0) => rows.push([y, r, sq, fl]);
  add(0, 0.47, 1); add(0.02, 0.475, 1); add(0.2, 0.475, 1); add(0.225, 0.46, 1); add(0.23, 0.42);
  for (let i = 0; i <= 6; i++) { const a = -1.4 + (i / 6) * 2.8; add(0.275 + Math.sin(a) * 0.045, 0.4 + Math.cos(a) * 0.035); }
  add(0.33, 0.375); add(0.35, 0.37); for (let i = 0; i <= 4; i++) { const a = -1.3 + (i / 4) * 2.6; add(0.378 + Math.sin(a) * 0.025, 0.365 + Math.cos(a) * 0.022); }
  add(0.41, 0.345); add(0.44, 0.335, 0, 0);
  const top = h - (broken ? 0.1 : 0.24), M = Math.round((top - 0.5) / 0.09);
  for (let i = 0; i <= M; i++) { const u = i / M; add(0.5 + (top - 0.5) * u, 0.325 - 0.05 * u + 0.012 * Math.sin(u * Math.PI), 0, Math.min(1, i / 1.5, broken ? 1 : (M - i) / 1.5)); }
  if (!broken) { add(top + 0.02, 0.285); add(top + 0.035, 0.31); add(top + 0.05, 0.285); for (let i = 0; i <= 5; i++) { const u = i / 5; add(top + 0.07 + 0.13 * u, 0.285 + 0.11 * Math.sin(u * 1.57)); } add(top + 0.205, 0.4, 1); add(top + 0.22, 0.42, 1); add(top + 0.33, 0.42, 1); add(top + 0.345, 0.4, 1); }
  const S = 80, pos = [], idx = [], col = [];
  const H = rows[rows.length - 1][0];
  for (const [y, r, sq, fl] of rows) for (let i = 0; i < S; i++) {
    const a = (i / S) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
    let q = sq ? r / Math.max(Math.abs(c), Math.abs(sn), Math.hypot(c, sn) * 0.74) : r - fl * 0.026 * Math.abs(Math.cos(a * 10)) ** 0.7;
    const x = c * q, z = sn * q, n = spFbm(x * 5 + seed, y * 4, z * 5, 3);
    const chip = Math.max(0, n - 0.62) * (sq ? 0.7 : 0.45); q -= chip + 0.012 * (spNoise3(x * 14, y * 14 + seed, z * 14) - 0.5);
    const yy = broken ? Math.min(y, H - 0.55 * spFbm(c * 1.3 + seed, 1, sn * 1.3, 2) - 0.12 * spNoise3(c * 5, seed, sn * 5)) : y;
    pos.push(c * q, yy, sn * q); const d = (0.24 + 0.1 * n) * (0.75 + 0.25 * w3SpC01(y / 0.8)) * (fl ? 0.86 + 0.14 * (1 - Math.abs(Math.cos(a * 10))) : 1) * (1 + chip * 2); col.push(d * 1.06, d * 0.98, d * 0.88);
  }
  const R = rows.length; for (let r = 0; r < R - 1; r++) for (let i = 0; i < S; i++) { const a = r * S + i, b = r * S + ((i + 1) % S), c = a + S, d = b + S; idx.push(a, c, b, b, c, d); }
  const ct = pos.length / 3; pos.push(0, broken ? H - 0.42 : H, 0); col.push(0.2, 0.18, 0.16); for (let i = 0; i < S; i++) idx.push(ct, (R - 1) * S + ((i + 1) % S), (R - 1) * S + i);
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  g.computeVertexNormals(); return g;
}
// un oiseau : corps fuselé, bec, queue en éventail ; l'aile a sa courbe et ses rémiges découpées
function w3ScBirdGeo(T) {
  if (W3SP_CACHE.has('bird')) return W3SP_CACHE.get('bird');
  const body = w3SpSculpt(T, [spEll([0, 0, 0.02], [0.05, 0.047, 0.15], { k: 0.02 }), spEll([0, 0.022, 0.17], [0.034, 0.034, 0.042], { k: 0.03 }), spCone([0, 0.018, 0.2], [0, 0.01, 0.245], 0.012, 0.003, { k: 0.006 }), spCone([0, 0, -0.08], [0, 0.006, -0.2], 0.03, 0.01, { k: 0.03 }),
    ...[-2, -1, 0, 1, 2].map((i) => spEll([i * 0.019, 0.006, -0.24 + Math.abs(i) * 0.012], [0.014, 0.0035, 0.075], { k: 0.004 }, spBasis([0, 1, 0], [Math.cos(i * 0.16), 0, Math.sin(i * 0.16)])))], 0.0075, (q, p, x, y) => q.setScalar(y < -0.012 ? 0.5 : 0.1), null, 0.02);
  const wing = (s) => {
    const pos = [], idx = [], col = [], N = 22, M = 7;
    for (let i = 0; i <= N; i++) { const u = i / N, x = 0.02 + 0.56 * u, lead = 0.075 + 0.05 * Math.sin(u * 2.4) - 0.11 * u * u, ch = (0.17 - 0.03 * u) * (1 - 0.62 * u ** 3), notch = i % 2 ? 0.016 + 0.055 * u * u : 0;
      for (let j = 0; j <= M; j++) { const v = j / M, z = lead - (ch - (j === M ? notch : 0)) * v; pos.push(x * s, 0.045 * Math.sin(u * 2.7) * (1 - v * 0.5) + 0.013 * Math.sin(v * 3.1) * (1 - u), z); const d = (0.06 + 0.12 * (1 - v)) * (0.8 + 0.4 * (i % 2)); col.push(d, d, d * 1.1); } }
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + M + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  const out = { body, L: wing(1), R: wing(-1) };
  W3SP_CACHE.set('bird', out);
  return out;
}
const w3ScIron = (T, o = {}) => w3ScMat(new T.MeshStandardMaterial({ color: 0x6a6b72, metalness: 0.92, roughness: 0.36, ...o }), 'fer');
function w3ScCuffs(T, rig) {
  const iron = w3ScIron(T, { vertexColors: true });
  const put = (R, j, y, z = 0, sz = 1) => w3SpMesh(T, w3ScCuffGeo(T, R, sz), iron, rig.J[j], 0, y, z);
  for (const k of ['L', 'R']) { put(0.041, `fore${k}`, -0.212); put(0.08, `shin${k}`, -0.36); }
  put(0.073, 'neck', 0.056, -0.008); put(0.2, 'hips', 0.055, 0, 0.8);
}
// maillon : un fil d'acier rond plié en ovale, la soudure sur un côté
function w3ScLink(T, s = 1, NS = 28, NR = 8) {
  const R = 0.052, H = 0.042, r = 0.0165, pos = [], idx = [], nor = [];
  const per = 2 * Math.PI * R + 4 * H;
  for (let i = 0; i < NS; i++) {
    let d = (i / NS) * per, c, t;
    const arc = Math.PI * R;
    if (d < 2 * H) { c = [R, d - H]; t = [0, 1]; } else if ((d -= 2 * H) < arc) { const a = d / R; c = [R * Math.cos(a), H + R * Math.sin(a)]; t = [-Math.sin(a), Math.cos(a)]; } else if ((d -= arc) < 2 * H) { c = [-R, H - d]; t = [0, -1]; } else { const a = Math.PI + (d - 2 * H) / R; c = [R * Math.cos(a), -H + R * Math.sin(a)]; t = [-Math.sin(a), Math.cos(a)]; }
    const w = NS > 20 ? 1 + 0.22 * Math.exp(-((c[1] / 0.011) ** 2)) * (c[0] > 0 ? 1 : 0) : 1;
    for (let j = 0; j < NR; j++) {
      const a = (j / NR) * Math.PI * 2, n = [Math.cos(a) * t[1], -Math.cos(a) * t[0], Math.sin(a)];
      pos.push((c[0] + n[0] * r * w) * s, (c[1] + n[1] * r * w) * s, n[2] * r * w * s); nor.push(...n);
      const p = i * NR + j, q = i * NR + ((j + 1) % NR), u = ((i + 1) % NS) * NR + j, v = ((i + 1) % NS) * NR + ((j + 1) % NR);
      idx.push(p, q, u, q, v, u);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

// ---------- le squelette : chaque os a sa vraie forme (crâne creusé avec ses dents, mâchoire qui s'ouvre, vertèbres
// à apophyses, douze côtes qui rejoignent le sternum, omoplates, bassin, os des membres, phalanges)
function w3ScSkull() {
  const S2 = [-1, 1];
  return [
    spEll([0, 0.135, -0.02], [0.07, 0.074, 0.088], { k: 0.03 }), spEll([0, 0.13, 0.026], [0.057, 0.058, 0.05], { k: 0.03 }), spEll([0, 0.09, -0.05], [0.055, 0.04, 0.05], { k: 0.03 }),
    spEll([0, 0.078, 0.036], [0.045, 0.036, 0.04], { k: 0.025 }), spEll([0, 0.054, 0.052], [0.03, 0.022, 0.033], { k: 0.015 }),
    ...S2.flatMap((s) => [spCone([0.01 * s, 0.112, 0.081], [0.047 * s, 0.112, 0.056], 0.008, 0.007, { k: 0.012 }),
      spEll([0.043 * s, 0.074, 0.055], [0.014, 0.011, 0.014], { k: 0.012 }),
      ...spChain([[0.05 * s, 0.077, 0.05], [0.066 * s, 0.081, 0.022], [0.067 * s, 0.086, -0.012]], [0.0075, 0.0055, 0.006], { k: 0.006 }),
      spCone([0.05 * s, 0.08, 0.052], [0.05 * s, 0.11, 0.052], 0.0065, 0.006, { k: 0.008 }),
      spEll([0.058 * s, 0.068, -0.024], [0.012, 0.02, 0.014], { k: 0.012 })]),
    spCone([0, 0.104, 0.08], [0, 0.085, 0.09], 0.0068, 0.0048, { k: 0.006 }),
    ...S2.flatMap((s) => [spEll([0.0285 * s, 0.093, 0.082], [0.0188, 0.0172, 0.036], { sub: true, k: 0.007 }),
      spEll([0.0062 * s, 0.069, 0.094], [0.0062, 0.0115, 0.024], { sub: true, k: 0.004 }),
      spEll([0.084 * s, 0.112, 0.03], [0.024, 0.028, 0.03], { sub: true, k: 0.018 })]),
    spEll([0, 0.077, 0.095], [0.0045, 0.009, 0.02], { sub: true, k: 0.004 }),
  ];
}
function w3ScSkelParts(T) {
  const paint = (c, p, x, y, z) => { if (p?.tag === 'dent') c.setRGB(0.98, 0.95, 0.86); else c.setRGB(0.93, 0.89, 0.81); };
  const part = (prims, h, ao) => w3SpSculpt(T, prims, h, paint, null, ao ?? h * 4);
  const S2 = [-1, 1], out = {};
  // les dents : une à une, avec leur racine dans l'os
  const teeth = (n, y, R, zc, hy) => {
    const gs = Array.from({ length: n }, (_, i) => {
      const a = ((i + 0.5) / n - 0.5) * 2.7, g = new T.SphereGeometry(1, 10, 8), p = g.attributes.position, sq = (v) => Math.sign(v) * Math.abs(v) ** 0.55;
      for (let q = 0; q < p.count; q++) p.setXYZ(q, sq(p.getX(q)) * (Math.abs(a) < 0.25 ? 0.0034 : 0.003), sq(p.getY(q)) * hy, sq(p.getZ(q)) * 0.0026);
      g.rotateY(a); g.translate(Math.sin(a) * R, y - 0.0012 * Math.cos(i * 2.1) * 0.5, zc + Math.cos(a) * R * 1.12); g.computeVertexNormals();
      return g;
    });
    const g = w3SpJoin(T, gs), c = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < c.length; i += 3) c.set([0.95, 0.9, 0.76], i);
    g.setAttribute('color', new T.BufferAttribute(c, 3));
    return g;
  };
  out.head = part(w3ScSkull(), 0.0025, 0.008);
  out['head+'] = teeth(12, 0.036, 0.0285, 0.05, 0.0068);
  // la mâchoire (repère : la charnière)
  const J = [0, 0.072, -0.008], jw = (p) => p.map((v, i) => v - J[i]);
  out.jaw = part([
    ...S2.flatMap((s) => spChain([[0, 0.006, 0.079], [0.021 * s, 0.007, 0.07], [0.041 * s, 0.013, 0.036], [0.053 * s, 0.026, 0.004], [0.057 * s, 0.05, -0.004], [0.057 * s, 0.07, -0.01]].map(jw), [0.0115, 0.0105, 0.009, 0.0088, 0.0068, 0.0062], { k: 0.01, kc: 0.008 })),
    ...S2.map((s) => spCone(jw([0.024 * s, 0.017, 0.063]), jw([0.0, 0.018, 0.074]), 0.0075, 0.0075, { k: 0.008 })), spEll(jw([0, 0.001, 0.083]), [0.015, 0.009, 0.008], { k: 0.008 }),
    ...S2.map((s) => spCone(jw([0.055 * s, 0.05, 0.004]), jw([0.055 * s, 0.076, 0.018]), 0.005, 0.0035, { k: 0.006 })),
  ], 0.0026, 0.008);
  out['jaw+'] = teeth(12, 0.0235 - J[1], 0.027, 0.049 - J[2], 0.0062);
  // vertèbres : le corps, l'apophyse derrière, les deux sur les côtés
  const vert = (y, z, r, h) => [spEll([0, y, z], [r, h * 0.42, r * 0.85], { k: 0.004 }), spTorus([0, y, z], r * 0.82, h * 0.13, { k: 0.004 }), spCone([0, y, z - r * 0.7], [0, y - h * 0.55, z - r * 2.1], r * 0.32, r * 0.2, { k: 0.006 }),
    ...S2.map((s) => spCone([0.4 * r * s, y, z - r * 0.7], [r * 1.75 * s, y + h * 0.1, z - r * 1.05], r * 0.28, r * 0.17, { k: 0.005 }))];
  const rib = [];
  for (let i = 0; i < 8; i++) rib.push(...vert(0.012 + i * 0.032, -0.052 - 0.012 * Math.sin((i / 7) * Math.PI), 0.0185, 0.032));
  for (let i = 0; i < 10; i++) {
    const y0 = 0.243 - i * 0.027, a = 0.062 + 0.066 * Math.sin((Math.PI * (i + 1.3)) / 13.5) ** 0.8, b = 0.078 + 0.012 * Math.sin((Math.PI * i) / 9), end = i < 7 ? 0.9 : 0.86 - (i - 6) * 0.13, dr = 0.055 + 0.028 * Math.min(6, i) / 6;
    const zc = 0.012;
    for (const s of S2) {
      const pts = [], rad = [];
      for (let q = 0; q <= 8; q++) { const u = (q / 8) * end; pts.push([s * a * Math.sin(Math.PI * u) ** 0.85, y0 - dr * Math.sin(u * Math.PI * 0.62) ** 1.4 + (i > 3 ? 0.035 * w3SpC01((u - 0.72) / 0.28) ** 2 * (i / 6) : 0), zc - b * Math.cos(Math.PI * u)]); rad.push(0.0062 + 0.0018 * Math.sin(Math.PI * u) - (i > 7 ? 0.0012 : 0)); }
      rib.push(...spChain(pts, rad, { k: 0.007, kc: 0.0045 }));
      if (i < 7) rib.push(spCone(pts[8], [s * 0.012, 0.205 - i * 0.0185, 0.1 - 0.002 * i], 0.0068, 0.006, { k: 0.005 }));
    }
  }
  rib.push(spBox([0, 0.21, 0.092], [0.015, 0.016, 0.002], 0.005, { k: 0.01 }), spBox([0, 0.14, 0.1], [0.008, 0.052, 0.0015], 0.0055, { k: 0.008 }), spEll([0, 0.075, 0.1], [0.007, 0.016, 0.005], { k: 0.008 }));
  for (const s of S2) {
    rib.push(...spChain([[0.018 * s, 0.226, 0.093], [0.065 * s, 0.238, 0.088], [0.12 * s, 0.24, 0.045], [0.178 * s, 0.226, 0.0]], [0.0095, 0.0075, 0.007, 0.0085], { k: 0.008, kc: 0.006 }));
    // l'omoplate : une lame fine, son épine, l'attache du bras
    rib.push(spEll([0.112 * s, 0.135, -0.082], [0.034, 0.066, 0.0055], { k: 0.012 }, spBasis([0.12 * s, 1, 0.05], [0.5 * s, 0, 1])), ...spChain([[0.088 * s, 0.17, -0.096], [0.13 * s, 0.196, -0.08], [0.182 * s, 0.222, -0.016]], [0.0055, 0.0068, 0.009], { k: 0.007 }),
      spEll([0.17 * s, 0.2, -0.022], [0.014, 0.018, 0.013], { k: 0.012 }));
  }
  out.chest = part(rib, 0.0037, 0.014);
  out.spine = part([0, 1, 2, 3, 4].flatMap((i) => vert(0.02 + i * 0.054, -0.04, 0.0235, 0.054)).concat(spCone([0, 0, -0.04], [0, 0.27, -0.045], 0.0165, 0.0165, { k: 0.006 })), 0.0036, 0.012);
  out.neck = part([0, 1, 2, 3, 4].flatMap((i) => vert(-0.006 + i * 0.024, -0.03 + i * 0.004, 0.0165, 0.027)).concat(spCone([0, -0.01, -0.03], [0, 0.11, -0.012], 0.0105, 0.0105, { k: 0.005 })), 0.0028, 0.008);
  // le bassin : ailes évasées, crête épaisse, sacrum percé, arcade du pubis
  const pel = [spCone([0, 0.055, -0.06], [0, -0.035, -0.062], 0.032, 0.012, { k: 0.02 }), ...vert(0.062, -0.045, 0.024, 0.05), spCone([0, -0.035, -0.062], [0, -0.065, -0.048], 0.01, 0.005, { k: 0.01 })];
  for (const s of S2) {
    pel.push(spEll([0.078 * s, 0.032, -0.022], [0.056, 0.058, 0.0075], { k: 0.018 }, spBasis([0.25 * s, 1, 0.15], [0.75 * s, 0.1, -0.8])),
      ...(() => { const [X, Y] = spBasis([0.25 * s, 1, 0.15], [0.75 * s, 0.1, -0.8]), C = [0.078 * s, 0.032, -0.022], q = [-0.35, 0.25, 0.85, 1.45, 2.05, 2.65, 3.2].map((a) => C.map((v, i) => v + X[i] * Math.cos(a) * 0.053 + Y[i] * Math.sin(a) * 0.055)); return spChain(q, [0.0075, 0.0088, 0.0098, 0.0102, 0.0098, 0.0095, 0.0085], { k: 0.01, kc: 0.008 }); })(),
      spEll([0.097 * s, -0.03, 0.002], [0.029, 0.029, 0.029], { k: 0.02 }), spEll([0.122 * s, -0.036, 0.004], [0.02, 0.021, 0.021], { sub: true, k: 0.005 }),
      ...spChain([[0.09 * s, -0.025, 0.022], [0.052 * s, -0.045, 0.052], [0.008 * s, -0.056, 0.06]], [0.011, 0.0085, 0.0115], { k: 0.012, kc: 0.008 }),
      ...spChain([[0.088 * s, -0.05, -0.01], [0.068 * s, -0.098, -0.012], [0.042 * s, -0.09, 0.022], [0.01 * s, -0.062, 0.056]], [0.013, 0.0135, 0.0085, 0.009], { k: 0.012, kc: 0.008 }),
      ...[0, 1, 2].map((i) => spEll([0.014 * s, 0.035 - i * 0.024, -0.03], [0.0045, 0.0055, 0.03], { sub: true, k: 0.004 })));
  }
  out.hips = part(pel, 0.0036, 0.014);
  const cond = (y, w, r, z = 0) => S2.map((q) => spEll([w * q, y, z], [r, r * 0.95, r * 1.25], { k: 0.01 }));
  for (const [s, k] of [[1, 'L'], [-1, 'R']]) {
    out[`arm${k}`] = part([spEll([-0.006 * s, -0.002, 0], [0.0235, 0.0235, 0.0235]), spEll([0.012 * s, -0.012, 0.006], [0.013, 0.018, 0.013], { k: 0.01 }),
      ...spChain([[0, -0.02, 0], [0.003 * s, -0.09, 0.002], [0, -0.19, 0.003], [0, -0.265, 0]], [0.0135, 0.0098, 0.0092, 0.0115], { k: 0.012, kc: 0.01 }), ...cond(-0.287, 0.0125, 0.0118), spEll([0, -0.272, -0.012], [0.01, 0.012, 0.007], { sub: true, k: 0.005 })], 0.003, 0.01);
    out[`fore${k}`] = part([...spChain([[0.012 * s, -0.006, 0.004], [0.017 * s, -0.09, 0.007], [0.0145 * s, -0.18, 0.004], [0.011 * s, -0.25, 0.0]], [0.0095, 0.0063, 0.0066, 0.0108], { k: 0.01, kc: 0.008 }),
      ...spChain([[-0.009 * s, 0.014, -0.012], [-0.011 * s, -0.03, -0.006], [-0.013 * s, -0.14, -0.002], [-0.0115 * s, -0.25, 0]], [0.011, 0.0092, 0.0062, 0.007], { k: 0.008, kc: 0.008 })], 0.0028, 0.009);
    const o = { k: 0.004 }, hd = [], at = ([x, y, z]) => [s * y, -z, -x];
    for (let i = 0; i < 4; i++) { const f = W3SP_HAND_F[i]; hd.push(spEll(at([f.x * 0.62, 0, 0.012]), [0.0075, 0.0085, 0.0075], { k: 0.003 }), spEll(at([f.x * 0.62, 0, 0.026]), [0.0072, 0.0075, 0.0072], { k: 0.003 }));
      const { W } = w3SpFinger({ ...f, c: [0.22, 0.3, 0.2] });
      hd.push(...spChain([at([f.x * 0.66, 0.002, 0.034]), at([f.x * 0.85, 0.005, 0.06]), at(W[0])], [0.0062, 0.0042, 0.0064], { ...o, kc: 0.004 }));
      for (let j = 0; j < 3; j++) { const m = W[j].map((v, q) => (v + W[j + 1][q]) / 2); hd.push(...spChain([at(W[j]), at(m), at(W[j + 1])], [0.0056 - j * 0.0006, 0.0034, 0.005 - j * 0.0008], { k: 0.0015, kc: 0.003 })); } }
    hd.push(...spChain([at([-0.018, -0.004, 0.02]), at([-0.034, -0.01, 0.045])], [0.0068, 0.0055], o), ...spChain([at([-0.036, -0.011, 0.049]), at([-0.043, -0.018, 0.074])], [0.0056, 0.0044], { k: 0.0015 }), ...spChain([at([-0.044, -0.019, 0.078]), at([-0.044, -0.026, 0.097])], [0.0046, 0.003], { k: 0.0015 }));
    out[`hand${k}`] = part(hd, 0.0024, 0.007);
    out[`leg${k}`] = part([spEll([0, 0, 0], [0.0235, 0.0235, 0.0235]), spCone([0.006 * s, -0.004, 0], [0.036 * s, -0.036, 0], 0.0155, 0.0145, { k: 0.006 }), spEll([0.044 * s, -0.026, -0.002], [0.0165, 0.024, 0.018], { k: 0.012 }), spEll([0.02 * s, -0.062, -0.01], [0.01, 0.012, 0.01], { k: 0.01 }),
      ...spChain([[0.036 * s, -0.045, 0], [0.028 * s, -0.15, 0.01], [0.014 * s, -0.29, 0.012], [0.002 * s, -0.4, 0.004]], [0.0165, 0.0125, 0.0122, 0.018], { k: 0.012, kc: 0.012 }), ...cond(-0.43, 0.0205, 0.0185, -0.002), spEll([0, -0.44, 0.026], [0.012, 0.016, 0.01], { sub: true, k: 0.006 }),
      spEll([0, -0.42, 0.034], [0.0185, 0.021, 0.0095], { k: 0.002 })], 0.0034, 0.012);
    out[`shin${k}`] = part([spEll([0, -0.012, -0.002], [0.039, 0.0125, 0.027]), spCone([0, -0.015, 0], [0, -0.06, 0.004], 0.028, 0.0145, { k: 0.012 }), spEll([0, -0.05, 0.02], [0.0095, 0.014, 0.008], { k: 0.008 }),
      ...spChain([[0, -0.05, 0.006], [0, -0.2, 0.006], [0, -0.35, 0.002], [0, -0.425, 0]], [0.0145, 0.0112, 0.0098, 0.0165], { k: 0.01, kc: 0.01 }), spEll([-0.017 * s, -0.442, 0.002], [0.008, 0.013, 0.01], { k: 0.007 }),
      ...spChain([[0.034 * s, -0.035, -0.014], [0.031 * s, -0.2, -0.012], [0.026 * s, -0.4, -0.006], [0.023 * s, -0.452, -0.004]], [0.0092, 0.0054, 0.0058, 0.0092], { k: 0.004, kc: 0.006 })], 0.0034, 0.012);
    const ft = [spEll([0, -0.014, -0.002], [0.0195, 0.016, 0.024]), spEll([0, -0.036, -0.032], [0.0165, 0.0205, 0.032], { k: 0.008 }), spEll([-0.01 * s, -0.026, 0.028], [0.0135, 0.0135, 0.0155], { k: 0.004 }), spEll([0.011 * s, -0.031, 0.026], [0.013, 0.012, 0.018], { k: 0.004 })];
    [-0.024, -0.011, 0.001, 0.012, 0.023].forEach((x, i) => { const X = x * s, big = i === 0 ? 1.45 : 1, L = [0.092, 0.099, 0.095, 0.088, 0.078][i], e = [0.134, 0.139, 0.131, 0.12, 0.106][i];
      ft.push(...spChain([[X * 0.62, -0.031, 0.043], [X * 0.9, -0.041, (0.043 + L) / 2], [X * 1.12, -0.054, L]], [0.0066 * big, 0.0043 * big, 0.0064 * big], { k: 0.004, kc: 0.004 }), ...spChain([[X * 1.14, -0.054, L + 0.005], [X * 1.2, -0.056, (L + e) / 2 + 0.003], [X * 1.24, -0.059, e]], [0.0054 * big, 0.0036 * big, 0.0046 * big], { k: 0.0015, kc: 0.003 })); });
    out[`foot${k}`] = part(ft, 0.0027, 0.009);
  }
  out.J = J;
  return out;
}
function w3ScSkeleton(T, color, glow) {
  let parts = W3SP_CACHE.get('skel');
  if (!parts) { parts = w3ScSkelParts(T); W3SP_CACHE.set('skel', parts); }
  const bone = w3ScMat(new T.MeshPhysicalMaterial({ color, roughness: 0.58, vertexColors: true, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new T.Color(0xffe8c0) }), 'os');
  const eye = new T.MeshBasicMaterial({ color });
  const jaw = new T.Group(); jaw.position.set(...parts.J);
  const rig = w3SpRig(T, (J) => {
    J.head.add(jaw);
    for (const [name, g] of Object.entries(parts)) if (name !== 'J') w3SpMesh(T, g, bone, name.startsWith('jaw') ? jaw : J[name.replace('+', '')], 0, 0, 0);
    if (glow > 0.02) for (const s of [-1, 1]) { const e = new T.Mesh(new T.SphereGeometry(0.0062, 12, 10), eye); e.position.set(0.0275 * s, 0.092, 0.058); e.userData.eye = true; J.head.add(e); }
  });
  rig.bone = bone; rig.eye = eye; rig.jaw = jaw;
  return rig;
}

// des os épars : crâne, fémur, bassin et cage brisée, en fin (près du chemin) et en grossier (au loin)
function w3ScPile(T) {
  if (W3SP_CACHE.has('pile2')) return W3SP_CACHE.get('pile2');
  const paint = (c, p, x, y, z) => { const n = spNoise3(x * 22, y * 22, z * 22); c.setRGB(0.92 - 0.12 * n, 0.87 - 0.16 * n, 0.76 - 0.2 * n); };
  const femur = [spEll([-0.215, 0, 0.018], [0.023, 0.023, 0.023]), spCone([-0.21, 0, 0.014], [-0.18, 0, -0.016], 0.015, 0.0145, { k: 0.008 }), spEll([-0.19, 0, -0.024], [0.024, 0.018, 0.0165], { k: 0.012 }), ...spChain([[-0.18, 0, -0.016], [-0.08, 0.006, -0.008], [0.06, 0.006, 0], [0.17, 0, 0]], [0.0165, 0.0125, 0.0122, 0.018], { k: 0.012, kc: 0.012 }), ...[-1, 1].map((q) => spEll([0.2, 0, 0.0205 * q], [0.0185, 0.022, 0.0185], { k: 0.01 }))];
  const cage = [];
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) { if ((i * 7 + s) % 5 === 0) continue; const x = -0.14 + i * 0.045, a = 0.1 + 0.03 * Math.sin(i), pts = []; for (let q = 0; q <= 6; q++) { const u = (q / 6) * (0.55 + 0.4 * ((i * 3) % 4) / 4); pts.push([x + 0.05 * u, -0.09 + a * 1.1 * (1 - Math.cos(Math.PI * u)) * 0.75, s * a * Math.sin(Math.PI * u) ** 0.8]); } cage.push(...spChain(pts, pts.map((_, q) => 0.0085 - q * 0.0006), { k: 0.007, kc: 0.004 })); }
  cage.push(...spChain([[-0.18, -0.095, 0], [0, -0.1, 0], [0.13, -0.09, 0]], [0.018, 0.019, 0.018], { k: 0.008 }));
  for (let i = 0; i < 9; i++) cage.push(spEll([-0.17 + i * 0.036, -0.112, 0], [0.007, 0.026, 0.02], { k: 0.006 }));
  const mk = (pr, h) => w3SpSculpt(T, pr, h, paint, null, 0.02);
  const pile = { near: [mk(w3ScSkull(), 0.0062), mk(femur, 0.0068), mk(cage, 0.0068)], far: [mk(w3ScSkull(), 0.019), mk(femur, 0.017), mk(cage, 0.0165)] };
  W3SP_CACHE.set('pile2', pile);
  return pile;
}
// un arbre mort : racines qui sortent de terre, tronc tordu, branches qui se divisent jusqu'aux brindilles
function w3ScDeadTree(T, seed) {
  const rnd = w3dRng(seed * 31 + 7), pos = [], idx = [], col = [], S0 = 11;
  const V3 = (x, y, z) => new T.Vector3(x, y, z);
  const limb = (p, d, len, r0, r1, lv, bend) => {
    const N = Math.max(3, Math.round(len / (lv ? 0.32 : 0.22))), S = lv === 0 ? S0 : lv === 1 ? 7 : lv === 2 ? 5 : 3, base = pos.length / 3, P = p.clone(), D = d.clone(), pts = [];
    const ref = V3(Math.abs(D.y) > 0.9 ? 1 : 0, Math.abs(D.y) > 0.9 ? 0 : 1, 0), X = ref.clone().cross(D).normalize();
    for (let i = 0; i <= N; i++) {
      const u = i / N, r = r0 + (r1 - r0) * u ** 0.8 + (lv === 0 ? 0.16 * Math.exp(-u * 9) : 0);
      X.addScaledVector(D, -X.dot(D)).normalize(); const Y = D.clone().cross(X);
      for (let k = 0; k < S; k++) { const a = (k / S) * Math.PI * 2, q = r * (1 + (lv < 2 ? 0.22 * Math.sin(a * 3 + u * 5 + seed) * (lv ? 0.6 : 1) : 0) + (lv < 2 ? 0.25 * (rnd() - 0.5) : 0)); pos.push(P.x + (X.x * Math.cos(a) + Y.x * Math.sin(a)) * q, P.y + (X.y * Math.cos(a) + Y.y * Math.sin(a)) * q, P.z + (X.z * Math.cos(a) + Y.z * Math.sin(a)) * q); const c = 0.75 + 0.5 * rnd(); col.push(0.115 * c, 0.09 * c, 0.075 * c); }
      pts.push([P.clone(), D.clone(), r]);
      P.addScaledVector(D, len / N); D.add(V3((rnd() - 0.5) * bend, (rnd() - 0.38) * bend, (rnd() - 0.5) * bend)).normalize();
    }
    for (let i = 0; i < N; i++) for (let k = 0; k < S; k++) { const a = base + i * S + k, b = base + i * S + ((k + 1) % S); idx.push(a, b, a + S, b, b + S, a + S); }
    return pts;
  };
  const grow = (p, d, len, r, lv) => {
    const pts = limb(p, d, len, r, r * (lv === 3 ? 0.15 : 0.5), lv, lv === 0 ? 0.3 : 0.55);
    if (lv >= 3) return;
    const n = lv === 0 ? 7 : 4;
    for (let k = 0; k < n; k++) { const u = lv === 0 ? 0.42 + 0.58 * (k / (n - 1)) : 0.3 + 0.7 * (k / (n - 1)), [q, dd, rr] = pts[Math.min(pts.length - 1, Math.round(u * (pts.length - 1)))]; const a = k * 2.4 + rnd(), w = k === n - 1 ? 0.35 : 0.75 + rnd() * 0.4; const nd = dd.clone().add(V3(Math.cos(a) * w, 0.25 * rnd(), Math.sin(a) * w)).normalize(); grow(q, nd, len * (0.42 + rnd() * 0.2), rr * (k === n - 1 ? 0.85 : 0.6), lv + 1); }
  };
  grow(V3(0, -0.15, 0), V3((rnd() - 0.5) * 0.3, 1, (rnd() - 0.5) * 0.3).normalize(), 3.4 + rnd(), 0.2, 0);
  for (let k = 0; k < 6; k++) { const a = k * 1.05 + rnd() * 0.5; limb(V3(Math.cos(a) * 0.1, 0.22, Math.sin(a) * 0.1), V3(Math.cos(a), -0.35, Math.sin(a)).normalize(), 0.75 + rnd() * 0.5, 0.1, 0.02, 1, 0.3); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ---------- fleurs : de vrais pétales (courbés, ondulés, nervurés), un cœur, une tige qui plie, ses feuilles
function w3ScFlowerHead(T, type) {
  const pos = [], idx = [], col = [];
  // un pétale posé autour de l'axe : R(u) rayon, Y(u) hauteur, A(u) demi-angle (ou W(u) demi-largeur), teinte
  const petal = (a, NU, NV, f, c) => { const b = pos.length / 3; for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) { const u = i / NU, v = -1 + (2 * j) / NV, p = f(u, v), ca = Math.cos(a), sa = Math.sin(a); pos.push(p[0] * ca + p[2] * sa, p[1], -p[0] * sa + p[2] * ca); col.push(...c(u, v)); } for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const q = b + i * (NV + 1) + j, r = q + NV + 1; idx.push(q, r, q + 1, r, r + 1, q + 1); } };
  const polar = (R, Y, A) => (u, v) => { const an = v * A(u), r = R(u, v); return [r * Math.cos(an), Y(u, v), r * Math.sin(an)]; };
  const flat = (R, Y, W) => (u, v) => [R(u), Y(u, v), v * W(u)];
  const dome = (y, r, h, c, n = 8, m = 5, bump = 0) => { const b = pos.length / 3; for (let i = 0; i <= m; i++) for (let j = 0; j < n; j++) { const t = (i / m) * Math.PI * 0.5, a = (j / n) * 6.2832 + i * 0.4, k = 1 + bump * (((i + j) % 2) - 0.5); pos.push(Math.sin(t) * r * k * Math.cos(a), y + Math.cos(t) * h * k, Math.sin(t) * r * k * Math.sin(a)); col.push(...c(i / m, (i + j) % 2)); } for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) { const q = b + i * n + j, r2 = b + i * n + ((j + 1) % n); idx.push(q, r2, q + n, r2, r2 + n, q + n); } };
  const W = (k) => [k, k, k], P = Math.PI;
  switch (type) {
    case 'tulipe':
      for (let k = 0; k < 6; k++) { const o = k < 3 ? 0 : 1, wv = k * 1.7; petal((k * 2 * P) / 3 + (o ? P / 3 : 0), 7, 5, polar((u, v) => (0.03 + 0.15 * Math.sin(Math.min(1.9, u * 2.5)) ** 0.8 - 0.045 * u * u) * (o ? 1.06 : 0.93) + 0.018 * v * v * u, (u, v) => 0.98 + 0.4 * u - 0.05 * v * v * u - 0.02 * Math.sin(u * 3), (u) => (0.85 * Math.sin(P * Math.min(1, 0.16 + u * 0.84)) ** 0.62) * (u > 0.97 ? 0.3 : 1)),
        (u, v) => { const n = 0.82 + 0.18 * Math.cos(v * 9 + wv) * u, g = Math.max(0, 1 - u * 4.5); return [n * (1 - 0.35 * g), n * (1 - 0.12 * g), n * (1 - 0.5 * g)]; }); }
      dome(1.0, 0.03, 0.12, () => [0.35, 0.32, 0.1], 5, 3);
      break;
    case 'marguerite':
      for (let k = 0; k < 19; k++) { const j = Math.sin(k * 7.3) * 0.5; petal(k * 0.3307 + j * 0.08, 4, 2, flat((u) => 0.06 + (0.2 + 0.02 * j) * u, (u, v) => 1.02 + 0.05 * Math.sin(u * 2.2) - (0.05 + 0.05 * j) * u * u - 0.012 * Math.abs(v) * (1 - u) + (k % 2) * 0.006, (u) => 0.031 * Math.sin(P * (0.2 + u * 0.68)) ** 0.7), (u, v) => W(0.78 + 0.22 * u - 0.1 * (1 - Math.abs(v)))); }
      dome(1.0, 0.075, 0.055, (t, q) => [0.9 - 0.25 * t - 0.12 * q, 0.6 - 0.25 * t - 0.1 * q, 0.04], 12, 5, 0.12);
      break;
    case 'lavande':
      for (let i = 0; i < 9; i++) for (let k = 0; k < 6; k++) { const y = 0.86 + i * 0.075, r = 0.06 - i * 0.0045, a = k * 1.047 + i * 0.52, s = 0.034 - i * 0.0018, b = pos.length / 3, cx = Math.cos(a) * r, cz = Math.sin(a) * r; for (const [x, yy, z, c] of [[0, -1.1, 0, 0.45], [1, 0.1, 0, 0.8], [0, 0.1, 1, 0.75], [-1, 0.1, 0, 0.6], [0, 0.1, -1, 0.7], [0.35 * Math.cos(a) * 3, 1.5, 0.35 * Math.sin(a) * 3, 1.15]]) { pos.push(cx + x * s * 0.75, y + yy * s, cz + z * s * 0.75); col.push(c, c, c); } for (const [p, q] of [[1, 2], [2, 3], [3, 4], [4, 1]]) idx.push(b, b + p, b + q, b + 5, b + q, b + p); }
      break;
    case 'tournesol':
      for (let k = 0; k < 34; k++) { const o = k % 2, j = Math.sin(k * 5.1); petal(k * 0.1848, 4, 2, flat((u) => 0.27 + (0.3 + 0.04 * j) * u, (u, v) => 1.93 + 0.1 * Math.sin(u * 2 + o * 0.5) - (0.08 + 0.06 * j) * u * u + 0.02 * v * v, (u) => 0.062 * Math.sin(P * (0.16 + u * 0.78)) ** 0.7), (u) => [0.95 + 0.05 * u, 0.85 + 0.15 * u, 0.7]); }
      dome(1.88, 0.3, 0.1, (t, q) => (t < 0.45 ? [0.2, 0.2, 0.12 + 0.1 * q] : [0.28 - 0.1 * q, 0.16 - 0.06 * q, 0.1]), 22, 8, 0.1);
      break;
    case 'rose': {
      for (let k = 0; k < 17; k++) { const t = k / 16, a = k * 2.4, R1 = 0.018 + 0.175 * t ** 1.1, h = 0.23 - 0.06 * t, open = t ** 2.2; petal(a, 5, 4, polar((u, v) => R1 * (0.35 + 0.75 * Math.sin(u * 1.5) + open * 0.35 * u ** 4) + 0.01 * v, (u, v) => 0.95 + h * Math.sin(u * (1.57 + open * 0.75)) - 0.035 * v * v * u - open * 0.05, (u) => (1.3 - 0.35 * t) * Math.sin(P * Math.min(1, 0.22 + u * 0.55)) ** 0.8), (u, v) => W((0.42 + 0.28 * t) + 0.32 * u - 0.05 * Math.abs(v))); }
      for (let k = 0; k < 5; k++) petal(k * 1.257, 3, 2, flat((u) => 0.03 + 0.15 * u, (u) => 0.94 - 0.05 * u - 0.05 * u * u, (u) => 0.035 * (1 - u) + 0.003), () => [0.2, 0.45, 0.14]);
      break;
    }
    default:  // coquelicot : quatre grands pétales froissés, tache noire, capsule et étamines
      for (let k = 0; k < 4; k++) { const o = k % 2; petal(k * 1.571, 6, 8, polar((u, v) => 0.02 + (o ? 0.215 : 0.235) * Math.sin(u * 1.45) + 0.012 * Math.sin(v * 11 + k) * u * u, (u, v) => 0.985 + (o ? 0.14 : 0.1) * u ** 1.5 + 0.022 * Math.sin(v * 9 + k * 2) * u * u + 0.012 * Math.sin(v * 17) * u ** 3 - 0.03 * v * v * u, (u) => 0.98 * Math.sin(P * Math.min(1, 0.2 + u * 0.55)) ** 0.7),
        (u, v) => { const n = 0.78 + 0.22 * u - 0.09 * Math.abs(Math.sin(v * 14 + k)) * (0.4 + u * 0.6), g = w3SpC01((0.34 - u) / 0.1) * (Math.abs(v) < 0.8 ? 1 : 0.4); return W(n * (1 - 0.93 * g)); }); }
      dome(1.0, 0.032, 0.055, (t, q) => [0.28 - 0.1 * q, 0.42 - 0.1 * q, 0.16], 8, 3);
      for (let k = 0; k < 16; k++) { const a = k * 0.3927, r = 0.05 + 0.014 * (k % 3), b = pos.length / 3; pos.push(Math.cos(a) * 0.02, 0.99, Math.sin(a) * 0.02, Math.cos(a - 0.07) * r, 1.045 + 0.01 * (k % 2), Math.sin(a - 0.07) * r, Math.cos(a + 0.07) * r, 1.05, Math.sin(a + 0.07) * r); col.push(0.03, 0.02, 0.03, 0.06, 0.04, 0.07, 0.06, 0.04, 0.07); idx.push(b, b + 1, b + 2); }
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function w3ScStem(T, tall = 1) {
  const pos = [], idx = [], col = [], N = 7, S = 5, bend = (y) => 0.045 * Math.sin(y * 3.1);
  for (let i = 0; i <= N; i++) for (let k = 0; k < S; k++) { const u = i / N, y = -0.15 + u * (1.15 * tall + 0.0), a = (k / S) * 6.2832, r = 0.019 - 0.007 * u; pos.push(Math.cos(a) * r + bend(u) * (1 - u), y, Math.sin(a) * r); const c = 0.7 + 0.5 * u; col.push(0.1 * c, 0.21 * c, 0.05 * c); }
  for (let i = 0; i < N; i++) for (let k = 0; k < S; k++) { const a = i * S + k, b = i * S + ((k + 1) % S); idx.push(a, a + S, b, b, a + S, b + S); }
  for (const [a, y, l, w] of [[0.4, 0.08, 0.42, 0.045], [2.6, 0.16, 0.36, 0.04], [4.5, 0.32, 0.28, 0.034], [1.5, 0.5, 0.18, 0.026]]) { const b = pos.length / 3, ca = Math.cos(a), sa = Math.sin(a); for (let i = 0; i <= 6; i++) for (let j = -1; j <= 1; j++) { const u = i / 6, r = l * u * (1 - 0.25 * u), W = w * Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.88)) ** 0.8 * j; pos.push(r * ca - W * sa, y * tall + l * (0.95 * u - 0.75 * u * u) - (j ? 0 : 0.012), r * sa + W * ca); const c = 0.75 + 0.5 * u + (j ? 0 : 0.25); col.push(0.095 * c, 0.2 * c, 0.045 * c); } for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) { const q = b + i * 3 + j; idx.push(q, q + 3, q + 1, q + 1, q + 3, q + 4); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// beaucoup de copies du même modèle, rangées par tranches le long de z : seules les tranches visibles sont dessinées.
// Chaque objet reçoit sa tranche (o.im) et sa place dedans (o.ii).
function w3ScChunks(T, geo, mat, list, size, grp, o = {}) {
  const by = new Map();
  for (const f of list) { const k = Math.floor(f.z / size); if (!by.has(k)) by.set(k, []); by.get(k).push(f); }
  const out = [];
  for (const L of by.values()) {
    const m = new T.InstancedMesh(geo, mat, L.length), b = new T.Box3(), v = new T.Vector3();
    L.forEach((f, i) => { f.im = m; f.ii = i; b.expandByPoint(v.set(f.x, f.y || 0, f.z)); });
    m.boundingSphere = b.getBoundingSphere(new T.Sphere()); m.boundingSphere.radius += o.pad ?? 1.6;
    m.castShadow = !!o.cast; m.receiveShadow = !!o.recv;
    m.userData.list = L;
    grp.add(m); out.push(m);
  }
  return out;
}
// une colline : dôme irrégulier avec ses replis
function w3ScHill(T, seed) {
  const g = new T.SphereGeometry(1, 48, 20, 0, Math.PI * 2, 0, Math.PI * 0.5), p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = spFbm(x * 2.2 + seed, y * 2, z * 2.2, 4) - 0.5; const k = 1 + n * 0.5; p.setXYZ(i, x * k, Math.max(0, y * y * (1 + n * 1.1)), z * k); const d = 0.75 + n * 1.3; col.set([0.055 * d, 0.1 * d, 0.03 * d], i * 3); }
  g.setAttribute('color', new T.BufferAttribute(col, 3)); g.computeVertexNormals();
  return g;
}
// un pétale détaché : bombé, pincé à la base, bord ondulé
function w3ScPetalGeo(T) {
  const pos = [], idx = [], NU = 6, NV = 4;
  for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) { const u = i / NU, v = -1 + (2 * j) / NV, w = 0.027 * Math.sin(Math.PI * Math.min(1, 0.07 + u * 0.78)) ** 0.75; pos.push(v * w, (u - 0.5) * 0.078, 0.017 * v * v * (0.4 + u) + 0.016 * Math.sin(u * 2.6) + 0.004 * Math.sin(v * 8 + u * 5) * u); }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * (NV + 1) + j, b = a + NV + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  return { pos: new T.Float32BufferAttribute(pos, 3), idx };
}
// un prisonnier derrière ses barreaux, vu en silhouette : debout les mains sur les barreaux, ou assis la tête basse
function w3ScInmate(T, kind) {
  const o = { k: 0.05 }, P = [];
  const lim = (pts, r) => P.push(...spChain(pts, r, { k: 0.03, kc: 0.02 }));
  if (kind === 0) {
    P.push(spEll([0, 1.66, 0.06], [0.085, 0.115, 0.1], { k: 0.03 }), spCone([0, 1.42, -0.01], [0, 1.58, 0.03], 0.055, 0.05, o), spEll([0, 1.24, 0], [0.2, 0.2, 0.13], o), spEll([0, 0.98, -0.01], [0.16, 0.15, 0.12], o));
    for (const s of [-1, 1]) { lim([[0.18 * s, 1.36, 0], [0.31 * s, 1.14, 0.16], [0.225 * s, 1.3, 0.4]], [0.06, 0.048, 0.034]); P.push(spEll([0.225 * s, 1.33, 0.44], [0.04, 0.055, 0.045], { k: 0.02 })); lim([[0.09 * s, 0.92, 0], [0.11 * s, 0.5, 0.03], [0.12 * s, 0.08, -0.02]], [0.092, 0.066, 0.05]); P.push(spEll([0.125 * s, 0.05, 0.06], [0.05, 0.05, 0.13], { k: 0.03 })); }
  } else {
    P.push(spEll([0, 0.92, 0.3], [0.09, 0.11, 0.105], { k: 0.03 }), spCone([0, 0.74, 0.12], [0, 0.86, 0.24], 0.06, 0.055, o), spEll([0, 0.56, 0.04], [0.19, 0.24, 0.15], o), spEll([0, 0.24, -0.05], [0.18, 0.16, 0.17], o));
    for (const s of [-1, 1]) { lim([[0.17 * s, 0.7, 0.05], [0.26 * s, 0.5, 0.3], [0.08 * s, 0.6, 0.5]], [0.06, 0.05, 0.036]); lim([[0.1 * s, 0.2, 0], [0.16 * s, 0.56, 0.42], [0.14 * s, 0.08, 0.58]], [0.092, 0.07, 0.05]); P.push(spEll([0.14 * s, 0.05, 0.66], [0.05, 0.05, 0.12], { k: 0.03 })); }
  }
  return w3SpSculpt(T, P, 0.03, (c) => c.setScalar(0.09), null, 0.06);
}
// nervure de pierre : un pilier moulu qui monte le long du mur puis se courbe en ogive jusqu'à la clé de voûte
function w3ScRib(T, half, H, sd) {
  const path = [], y1 = H * 0.76, N = 14;
  for (let i = 0; i <= 10; i++) path.push([-half, (y1 * i) / 10]);
  for (let i = 1; i <= N; i++) { const a = (i / N) * 1.12; path.push([-half + half * 2 * 0.89 * (1 - Math.cos(a)), y1 + (H - y1) * Math.sin(a) / Math.sin(1.12)]); }
  const e = path[path.length - 1][0]; for (let i = 11; i < path.length; i++) path[i][0] = -half + ((path[i][0] + half) * half) / (e + half);
  const sec = [[-0.42, 0.42], [-0.42, 0.12], [-0.3, 0.05], [-0.26, -0.12], [-0.12, -0.2], [0, -0.3], [0.12, -0.2], [0.26, -0.12], [0.3, 0.05], [0.42, 0.12], [0.42, 0.42]], K = sec.length, pos = [], idx = [], col = [];
  for (const m of [1, -1]) { const b0 = pos.length / 3;
    path.forEach(([x, y], i) => { const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty); const nx = -ty / l, ny = tx / l; sec.forEach(([z, d]) => { const n = 0.05 * (spNoise3(x * 2 + sd, y * 1.5, z * 5) - 0.5); pos.push(m * (x + nx * (d + n)), y + ny * (d + n), z + n); const c = 0.17 + 0.08 * spNoise3(x, y * 0.7, z * 3 + sd); col.push(c, c, c * 1.03); }); });
    for (let i = 0; i < path.length - 1; i++) for (let k = 0; k < K - 1; k++) { const a = b0 + i * K + k, c = a + K; if (m > 0) idx.push(a, c, a + 1, c, c + 1, a + 1); else idx.push(a, a + 1, c, c, a + 1, c + 1); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ---------- le bateau : lisses et préceintes le long de la coque, figure de proue, poupe sculptée, gréement
// un tube qui suit une ligne (courbe lissée), rayon variable
function w3ScTube(T, pts, r, seg = 6, n = 0, col = null) {
  const c = new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p))), N = n || pts.length * 3, g = new T.TubeGeometry(c, N, 1, seg, false), p = g.attributes.position, nn = g.attributes.normal;
  const R = typeof r === 'function' ? r : () => r;
  for (let i = 0; i <= N; i++) { const q = c.getPointAt(i / N), k = R(i / N); for (let j = 0; j <= seg; j++) { const v = i * (seg + 1) + j; p.setXYZ(v, q.x + nn.getX(v) * k, q.y + nn.getY(v) * k, q.z + nn.getZ(v) * k); } }
  if (col) { const c3 = new T.Color(col), C = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) C.set([c3.r, c3.g, c3.b], i * 3); g.setAttribute('color', new T.BufferAttribute(C, 3)); }
  g.deleteAttribute('uv');
  return g;
}
function w3ScJoinC(T, list) {  // assemble en gardant couleurs et normales
  const gs = list.map((g) => (g.index ? g.toNonIndexed() : g)), n = gs.reduce((s, g) => s + g.attributes.position.count, 0), out = new T.BufferGeometry();
  for (const k of ['position', 'normal', 'color']) { const a = new Float32Array(n * 3); let o = 0; for (const g of gs) { const q = g.attributes[k]; if (q) a.set(q.array, o * 3); else a.fill(1, o * 3, (o + g.attributes.position.count) * 3); o += g.attributes.position.count; } out.setAttribute(k, new T.BufferAttribute(a, 3)); }
  return out;
}
// la figure de proue : une femme aux ailes repliées, cheveux au vent, qui sort d'une volute (repère : elle regarde vers -z)
function w3ScFigurehead(T) {
  if (W3SP_CACHE.has('figure')) return W3SP_CACHE.get('figure');
  const P = [spEll([0, 1.1, -0.42], [0.105, 0.14, 0.125], { k: 0.04 }), spEll([0, 1.02, -0.5], [0.05, 0.06, 0.05], { k: 0.04 }), spCone([0, 0.84, -0.3], [0, 1.0, -0.38], 0.062, 0.055, { k: 0.04 }),
    spEll([0, 0.66, -0.24], [0.2, 0.19, 0.15], { k: 0.07 }), ...[-1, 1].map((s) => spEll([0.085 * s, 0.63, -0.36], [0.085, 0.085, 0.08], { k: 0.05 })), spEll([0, 0.38, -0.12], [0.135, 0.18, 0.12], { k: 0.08 }), spEll([0, 0.12, -0.02], [0.2, 0.22, 0.19], { k: 0.1 }),
    ...spChain([[0, 0.05, 0], [0, -0.3, 0.08], [0, -0.65, 0.3], [0, -0.85, 0.62]], [0.2, 0.17, 0.13, 0.09], { k: 0.08, kc: 0.06, amp: 0.03, disp: (x, y, z) => -0.022 * Math.abs(Math.sin(Math.atan2(x, z + 0.2) * 7 + y * 4)) }),
    ...[-1, 1].flatMap((s) => [...spChain([[0.2 * s, 0.74, -0.22], [0.27 * s, 0.5, -0.08], [0.2 * s, 0.32, 0.1]], [0.062, 0.05, 0.04], { k: 0.04 }),
      ...[0, 1, 2, 3, 4].map((i) => spEll([(0.24 + 0.055 * i) * s, 0.62 - i * 0.12, 0.2 + i * 0.075], [0.05, 0.22 - i * 0.02, 0.025], { k: 0.02 }, spBasis([0.35 * s, 0.75, -0.6], [1, 0.2, 0]))),
      ...spChain([[0.07 * s, 1.18, -0.36], [0.13 * s, 1.02, -0.2], [0.11 * s, 0.86, 0.02], [0.17 * s, 0.76, 0.26]], [0.07, 0.065, 0.05, 0.02], { k: 0.04, amp: 0.02, disp: (x, y, z) => -0.014 * Math.abs(Math.sin(z * 40 + x * 30)) })]),
    spEll([0, 1.2, -0.38], [0.11, 0.08, 0.13], { k: 0.04 })];
  const g = w3SpSculpt(T, P, 0.021, (c, p, x, y, z) => { const n = spNoise3(x * 9, y * 9, z * 9); c.setRGB(0.5 + 0.1 * n, 0.34 + 0.08 * n, 0.12); }, null, 0.05);
  W3SP_CACHE.set('figure', g);
  return g;
}
// tout ce qui s'ajoute à une moitié de coque (half -1 : l'avant, 1 : l'arrière)
function w3ScShipTrim(T, half) {
  const G = [], C = { rail: 0x5a3a22, gold: 0x9a7330, dark: 0x24150c, iron: 0x26262a };
  const z0 = half < 0 ? -7.9 : 0.35, z1 = half < 0 ? -0.35 : 7.95, N = 14, line = (f) => Array.from({ length: N + 1 }, (_, i) => f(z0 + ((z1 - z0) * i) / N));
  const side = (y) => (z) => { const yd = w3SpDeckY(z) + 0.55, yk = w3SpKeelY(z), yy = y(z), c = 1 - (yy - yd) / (yk - yd), th = Math.acos(Math.max(0, Math.min(1, c))); return w3SpHullW(z) * Math.cos(th) ** 0.45; };
  for (const s of [-1, 1]) {
    for (const [yf, r, col] of [[(z) => w3SpDeckY(z) + 0.55, 0.085, C.rail], [(z) => w3SpDeckY(z) - 0.12, 0.06, C.gold], [(z) => w3SpDeckY(z) - 0.62, 0.085, C.rail], [(z) => 0.55 + 0.1 * (z / 8) ** 2, 0.08, C.dark]]) { const w = side(yf); G.push(w3ScTube(T, line((z) => [s * (w(z) + 0.015), yf(z), z]), r, 6, N * 2, col)); }
    // la rambarde : balustres tournés
    for (let i = 0; i < 17; i++) { const z = z0 + 0.3 + ((z1 - z0 - 0.6) * i) / 16, y = w3SpDeckY(z) + 0.55, x = s * w3SpHullW(z) * 0.985; const b = w3SpLathe(T, [[0.045, 0], [0.05, 0.05], [0.028, 0.1], [0.05, 0.22], [0.028, 0.34], [0.045, 0.4], [0.045, 0.45]], 7); b.translate(x, y, z); b.deleteAttribute('uv'); G.push(w3ScTint(T, b, C.rail)); }
    { const f = (z) => [s * w3SpHullW(z) * 0.985, w3SpDeckY(z) + 1.02, z]; G.push(w3ScTube(T, line(f), 0.05, 6, N * 2, C.rail)); }
    // sabords : cadre et volet relevé
    for (let z = half < 0 ? -4.6 : 1.5; z < (half < 0 ? -0.8 : 6.8); z += 1.45) { const y = w3SpDeckY(z) - 0.37, x = side(() => y)(z); for (const [bx, by, bz, wx, wy, wz, c, rz] of [[x + 0.02, y, z, 0.05, 0.4, 0.44, 0x0a0705, 0], [x + 0.16, y + 0.28, z, 0.34, 0.045, 0.44, 0x6a1f16, 0.5]]) { const b = new T.BoxGeometry(wx, wy, wz); b.rotateZ(rz * 1); b.translate(bx, by, bz); if (s < 0) { b.scale(-1, 1, 1); const ix = b.index; for (let q = 0; q < ix.count; q += 3) { const t = ix.getX(q); ix.setX(q, ix.getX(q + 1)); ix.setX(q + 1, t); } b.computeVertexNormals(); } b.deleteAttribute('uv'); G.push(w3ScTint(T, b, c)); } }
  }
  if (half < 0) {  // l'étrave et la guibre
    G.push(w3ScTube(T, [[0, 2.9, -8.3], [0, 1.8, -8.15], [0, 0.4, -7.9], [0, -0.8, -7.2], [0, -1.6, -5.2], [0, -1.75, -0.3]], 0.13, 8, 30, C.dark));
    for (const s of [-1, 1]) G.push(w3ScTube(T, [[s * 0.5, 2.4, -7.0], [s * 0.3, 2.55, -7.9], [s * 0.12, 2.75, -8.7]], 0.05, 6, 12, C.gold));
  } else {  // la quille, le gouvernail, le tableau sculpté
    G.push(w3ScTube(T, [[0, -1.75, 0.3], [0, -1.6, 5.2], [0, -0.6, 7.7], [0, 1.2, 8.1]], 0.12, 8, 24, C.dark));
    const w = w3SpHullW(8), yt = w3SpDeckY(8);
    for (const [y, r] of [[yt + 0.62, 0.09], [yt - 0.15, 0.06], [yt - 1.35, 0.07]]) G.push(w3ScTube(T, [[-w * 0.98, y - 0.06, 8.03], [0, y + 0.12, 8.12], [w * 0.98, y - 0.06, 8.03]], r, 7, 16, C.gold));
    for (let i = -3; i <= 3; i++) { const p = w3SpLathe(T, [[0.06, 0], [0.07, 0.06], [0.045, 0.12], [0.055, 0.6], [0.045, 1.0], [0.07, 1.06], [0.06, 1.12]], 8); p.translate(i * 0.47, yt - 1.32, 8.06); p.deleteAttribute('uv'); G.push(w3ScTint(T, p, C.gold)); }
    for (const x of [-0.7, 0.7]) for (const [w2, h2, dx, dy, c] of [[0.07, 0.56, -0.24, 0, C.gold], [0.07, 0.56, 0.24, 0, C.gold], [0.62, 0.07, 0, 0.25, C.gold], [0.62, 0.07, 0, -0.25, C.gold], [0.035, 0.42, 0, 0, C.dark], [0.42, 0.035, 0, 0.07, C.dark], [0.42, 0.035, 0, -0.07, C.dark]]) { const b = new T.BoxGeometry(w2, h2, 0.08); b.translate(x + dx, 1.3 + dy, 8.07); b.deleteAttribute('uv'); G.push(w3ScTint(T, b, c)); }
    for (const s of [-1, 1]) { const v = w3ScTube(T, Array.from({ length: 16 }, (_, i) => { const a = i * 0.55, r = 0.3 * (1 - i / 17); return [s * (0.75 + Math.cos(a) * r), yt + 0.85 + Math.sin(a) * r, 8.05]; }), (u) => 0.055 * (1 - 0.6 * u), 6, 40, C.gold); G.push(v); }
  }
  return w3ScJoinC(T, G);
}
function w3ScTint(T, g, hex) { const c = new T.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new T.BufferAttribute(a, 3)); return g; }
// tonneaux, roue du gouvernail, cabestan, caillebotis, cordages lovés
function w3ScShipProps(T, half) {
  const G = [], at = (g, x, y, z, hex) => { g.translate(x, y, z); g.deleteAttribute('uv'); G.push(hex == null ? g : w3ScTint(T, g, hex)); };
  const barrel = (x, z, lie) => { const y = w3SpDeckY(z); for (const [prof, c] of [[[[0, 0], [0.2, 0], [0.25, 0.2], [0.265, 0.36], [0.25, 0.52], [0.2, 0.72], [0, 0.72]], 0x5e3c20], [[[0.235, 0.12], [0.252, 0.13], [0.258, 0.19], [0.24, 0.2]], 0x1c1c1f], [[[0.24, 0.52], [0.258, 0.53], [0.252, 0.59], [0.235, 0.6]], 0x1c1c1f]]) { const g = w3SpLathe(T, prof, 18); if (lie) { g.translate(0, -0.36, 0); g.rotateX(Math.PI / 2); g.translate(0, 0.27, 0); } at(g, x, y, z, c); } };
  const coil = (x, z) => at(w3ScTube(T, Array.from({ length: 60 }, (_, i) => { const a = i * 0.5, r = 0.24 - 0.0008 * i; return [Math.cos(a) * r, 0.04 + i * 0.004, Math.sin(a) * r]; }), 0.028, 5, 120), x, w3SpDeckY(z), z, 0x8a6f48);
  if (half < 0) {
    barrel(1.35, -3.2); barrel(1.0, -2.75); barrel(-1.3, -2.2, true); coil(-1.1, -3.6); coil(0.9, -5.6);
    const y = w3SpDeckY(-1.6); for (let i = -3; i <= 3; i++) { at(new T.BoxGeometry(1.3, 0.07, 0.07), 0, y + 0.1, -1.6 + i * 0.19, 0x3a2414); at(new T.BoxGeometry(0.07, 0.07, 1.3), i * 0.19, y + 0.12, -1.6, 0x3a2414); }
    at(w3SpLathe(T, [[0, 0], [0.3, 0], [0.3, 0.1], [0.17, 0.2], [0.15, 0.6], [0.28, 0.7], [0.28, 0.85], [0, 0.88]], 14), 0, w3SpDeckY(-6), -6, 0x4a2f1a);
  } else {
    barrel(-1.45, 2.4); barrel(1.4, 3.3, true); barrel(1.5, 2.6); coil(-1.2, 3.4);
    const y = w3SpDeckY(4.6) + 0.95, z = 4.6;  // la roue
    const wh = [new T.TorusGeometry(0.46, 0.035, 8, 32), new T.TorusGeometry(0.16, 0.035, 8, 20)]; for (const g of wh) at(g, 0, y, z, 0x6a4526);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; at(w3ScTube(T, [[0, 0, 0], [Math.cos(a) * 0.33, Math.sin(a) * 0.33, 0], [Math.cos(a) * 0.66, Math.sin(a) * 0.66, 0]], (u) => 0.018 + 0.014 * Math.sin(u * 14) ** 2, 6, 14), 0, y, z, 0x7a5230); }
    at(new T.BoxGeometry(0.16, 0.95, 0.3), 0, y - 0.45, z + 0.22, 0x3a2414);
  }
  return w3ScJoinC(T, G);
}
// la cabine de poupe : planches, toit débordant, cadres de fenêtres à croisillons, porte
function w3ScCabin(T) {
  const G = [], b = (w, h, d, x, y, z, c) => { const g = new T.BoxGeometry(w, h, d); g.translate(x, y, z); g.deleteAttribute('uv'); G.push(w3ScTint(T, g, c)); };
  b(3.2, 1.4, 2.2, 0, 0, 0, 0x4b3220); b(3.55, 0.12, 2.6, 0, 0.75, 0, 0x6a4526); b(3.4, 0.08, 2.4, 0, 0.66, 0, 0x8a6530); b(3.3, 0.1, 2.3, 0, -0.66, 0, 0x2c1b10);
  for (const x of [-1.6, 1.6]) for (const z of [-1.1, 1.1]) b(0.16, 1.4, 0.16, x, 0, z, 0x7a5a2c);
  for (const x of [-0.9, 0, 0.9]) { for (const s of [-1, 1]) { b(0.06, 0.46, 0.08, x + s * 0.24, 0.05, -1.13, 0x8a6530); b(0.54, 0.06, 0.08, x, 0.05 + s * 0.2, -1.13, 0x8a6530); } b(0.03, 0.36, 0.05, x, 0.05, -1.16, 0x2c1b10); b(0.44, 0.03, 0.05, x, 0.05, -1.16, 0x2c1b10); }
  return w3ScJoinC(T, G);
}
// voile gonflée : ventre plein, plis qui partent des coins, bas en arc, ourlet de corde
function w3ScSail(T, w, h, sd = 0) {
  const g = new T.PlaneGeometry(w, h, 34, 26), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / (w / 2), v = p.getY(i) / (h / 2), t = (v + 1) / 2;
    const belly = (1 - u * u) * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, 0.18 + (1 - t) * 0.72))), ang = Math.atan2(1.05 - Math.abs(u), t + 0.05), corner = Math.exp(-(((1 - Math.abs(u)) ** 2 + t ** 2) * 2.4));
    const fold = 0.09 * corner * Math.sin(ang * 13 + sd) + 0.045 * Math.sin(u * 17 + sd * 2) * Math.max(0, t - 0.72) * 3.2 + 0.03 * Math.sin(u * 6 + v * 5 + sd);
    p.setXYZ(i, p.getX(i) * (1 - 0.06 * (1 - t) * (1 - Math.abs(u))), p.getY(i) + 0.13 * h * (1 - u * u) * (1 - t) ** 2, -(1.15 * belly + 0.05) + fold);
  }
  g.computeVertexNormals();
  return g;
}
// rocher marin : strates, arêtes, creux usés, base qui descend au fond
function w3ScRock(T, r, h, sd) {
  const NA = 84, NR = 58, pos = [], idx = [], col = [], top = h + 0.2, bot = -3.5, c = new T.Color();
  for (let i = 0; i <= NR; i++) for (let j = 0; j < NA; j++) {
    const under = i > 46, ph = (Math.min(i, 46) / 46) * Math.PI * 0.86, a = (j / NA) * Math.PI * 2, x = Math.sin(ph) * Math.cos(a), y = Math.cos(ph), z = Math.sin(ph) * Math.sin(a);
    const n = spFbm(x * 1.4 + sd, y * 1.4, z * 1.4 - sd, 3), rd = 1 - Math.abs(2 * spNoise3(x * 2.6 + sd, y * 1.5, z * 2.6) - 1), st = Math.abs(((y * 7 + n * 3 + spNoise3(x * 2, 1, z * 2)) % 1) - 0.5);
    let k = 0.6 + 0.78 * n + 0.2 * rd * rd + 0.13 * st + 0.07 * (spNoise3(x * 9 + sd, y * 12, z * 9) - 0.5);
    if (under) k *= 1 + 0.06 * (i - 46) + 0.12 * spNoise3(x * 3 + sd, i * 0.4, z * 3);
    const Y = under ? ((y * k + 1) / 2) * (top - bot) + bot - ((i - 46) / (NR - 46)) * 30 : ((y * k + 1) / 2) * (top - bot) + bot;
    pos.push(x * k * r, Y, z * k * r);
    c.setRGB(0.12, 0.113, 0.108).multiplyScalar(0.55 + 0.5 * rd + 0.5 * st + 0.35 * n);
    if (Y < 0.8 && Y > -0.6) c.multiplyScalar(0.5); if (Y < -0.6) c.lerp(new T.Color(0x1d3a34), 0.5); if (Y > h - 0.6) c.lerp(new T.Color(0x6a6860), 0.28);
    if (Y > 0 && Y < 1.1) c.lerp(new T.Color(0x24351c), 0.35 * spNoise3(x * 6, y * 6, z * 6));
    col.push(c.r, c.g, c.b);
  }
  for (let i = 0; i < NR; i++) for (let j = 0; j < NA; j++) { const a = i * NA + j, b = i * NA + ((j + 1) % NA); idx.push(a, b, a + NA, b, b + NA, a + NA); }
  // le rayon à la ligne d'eau suit r (l'écume colle au rocher)
  { let m = 0, n = 0; for (let i = 0; i < pos.length; i += 3) if (Math.abs(pos[i + 1]) < 0.5) { m += Math.hypot(pos[i], pos[i + 2]); n++; }
    const f = n ? Math.max(0.8, Math.min(1.5, (r * 0.93 * n) / m)) : 1;
    for (let i = 0; i < pos.length; i += 3) { const y = pos[i + 1], e = y > 0 ? 1 + (f - 1) * Math.max(0, 1 - y / h) ** 0.7 : f; pos[i] *= e; pos[i + 2] *= e; } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
