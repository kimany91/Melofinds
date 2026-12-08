// ===== Monde 3D (Promo) : rendu Three.js du monde calculé par src/core/world3d.js, et l'étalonnage.
// Inséré dans app.js à la construction (scripts/build-artifact.mjs). Three.js est chargé à la demande.
const W3_LIB = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';
let W3T = null;
async function w3Three() { if (!W3T) W3T = await import(W3_LIB); return W3T; }

// Ciels : haut, horizon, soleil (couleur, hauteur 0..1), lumière, brouillard (portée × taille du monde)
const W3_SKY = {
  jour: { top: 0x3f86d8, hor: 0xcfe5f4, sun: 0xfff3d6, el: 0.75, sunI: 2.6, hemi: 1.15, gnd: 0x5d6b48, fog: 0.9, stars: 0 },
  aube: { top: 0x4a5b8e, hor: 0xf4b483, sun: 0xffc08a, el: 0.18, sunI: 2.0, hemi: 0.85, gnd: 0x4b4a52, fog: 0.75, stars: 0.2 },
  coucher: { top: 0x2a2b5c, hor: 0xff7a48, sun: 0xff9a5a, el: 0.07, sunI: 1.9, hemi: 0.95, gnd: 0x3d3340, fog: 0.75, stars: 0.3 },
  nuit: { top: 0x050a1c, hor: 0x1d2b4d, sun: 0xa8bcff, el: 0.6, sunI: 0.7, hemi: 0.7, gnd: 0x0b0d14, fog: 0.7, stars: 1 },
  brume: { top: 0x98a3ab, hor: 0xc9ced1, sun: 0xffffff, el: 0.6, sunI: 1.1, hemi: 1.2, gnd: 0x6f7468, fog: 0.45, stars: 0 },
  orage: { top: 0x1d2027, hor: 0x454a54, sun: 0xb8c4d8, el: 0.6, sunI: 0.8, hemi: 0.7, gnd: 0x24262b, fog: 0.55, stars: 0 },
};

// --- géométries basses en polygones, fusionnées avec leurs couleurs
function w3Merge(T, parts) {
  let n = 0;
  const geos = parts.map(([g, color]) => { const ng = g.index ? g.toNonIndexed() : g; ng.computeVertexNormals(); n += ng.attributes.position.count; return [ng, new T.Color(color)]; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const [g, c] of geos) {
    const p = g.attributes.position, q = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos.set([p.getX(i), p.getY(i), p.getZ(i)], (o + i) * 3);
      nor.set([q.getX(i), q.getY(i), q.getZ(i)], (o + i) * 3);
      col.set([c.r, c.g, c.b], (o + i) * 3);
    }
    o += p.count;
    g.dispose();
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(pos, 3));
  out.setAttribute('normal', new T.BufferAttribute(nor, 3));
  out.setAttribute('color', new T.BufferAttribute(col, 3));
  return out;
}
const w3At = (g, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => { g.scale(sx, sy, sz); g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); return g; };
function w3TreeGeo(T, type) {
  const C = T.CylinderGeometry, K = T.ConeGeometry, I = T.IcosahedronGeometry;
  const trunk = 0x6b4a33;
  switch (type) {
    case 'sapin': return w3Merge(T, [[w3At(new C(0.35, 0.5, 2.6, 6), 0, 1.3, 0), trunk], [w3At(new K(3.1, 4.6, 7), 0, 4.2, 0), 0x2c5a35], [w3At(new K(2.4, 3.9, 7), 0, 6.3, 0), 0x2f6239], [w3At(new K(1.5, 3.1, 7), 0, 8.3, 0), 0x356b3e]]);
    case 'bouleau': return w3Merge(T, [[w3At(new C(0.24, 0.32, 7.5, 6), 0, 3.75, 0), 0xe9e5da], [w3At(new I(1.9, 0), 0, 7.7, 0, 0, 0, 0, 0.9, 1.5, 0.9), 0x92c158], [w3At(new I(1.2, 0), 0.9, 6.4, 0.3), 0x86b84f]]);
    case 'palmier': {
      const parts = [];
      for (let k = 0; k < 6; k++) parts.push([w3At(new C(0.32 - k * 0.025, 0.36 - k * 0.025, 1.7, 6), k * k * 0.08, 0.85 + k * 1.6, 0, 0, 0, -k * 0.06), 0x8a6a45]);
      for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2; parts.push([w3At(new T.BoxGeometry(0.9, 0.08, 4.4), 2.0 + Math.sin(a) * 1.8, 9.3, Math.cos(a) * 1.8, 0.45, a, 0), 0x3d8c3a]); }
      return w3Merge(T, parts);
    }
    case 'cerisier': return w3Merge(T, [[w3At(new C(0.4, 0.6, 3.6, 6), 0, 1.8, 0), 0x5a3a2a], [w3At(new I(2.9, 0), 0, 5.6, 0, 0, 0, 0, 1, 0.8, 1), 0xf3a9c6], [w3At(new I(1.8, 0), 1.6, 5, 0.8), 0xf7c1d6], [w3At(new I(1.7, 0), -1.3, 5.3, -1), 0xeb97b9]]);
    case 'mort': return w3Merge(T, [[w3At(new C(0.32, 0.55, 6, 5), 0, 3, 0), 0x6b5b4e], [w3At(new C(0.1, 0.2, 3, 4), 1, 5.5, 0, 0, 0, -0.8), 0x6b5b4e], [w3At(new C(0.1, 0.2, 2.6, 4), -0.9, 4.8, 0.3, 0.3, 0, 0.9), 0x6b5b4e], [w3At(new C(0.08, 0.15, 2, 4), 0.2, 6.6, -0.8, -0.7, 0, 0.1), 0x6b5b4e]]);
    case 'cactus': return w3Merge(T, [[w3At(new C(0.55, 0.6, 5.5, 7), 0, 2.75, 0), 0x4f8a45], [w3At(new T.SphereGeometry(0.55, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0, 5.5, 0), 0x4f8a45], [w3At(new C(0.35, 0.35, 1.6, 6), 1.1, 2.6, 0, 0, 0, Math.PI / 2), 0x4f8a45], [w3At(new C(0.35, 0.35, 1.8, 6), 1.8, 3.3, 0), 0x55914a], [w3At(new C(0.3, 0.3, 1.4, 6), -1, 3.2, 0, 0, 0, Math.PI / 2), 0x4f8a45], [w3At(new C(0.3, 0.3, 1.4, 6), -1.6, 3.8, 0), 0x55914a]]);
    default: return w3Merge(T, [[w3At(new C(0.5, 0.72, 4.2, 7), 0, 2.1, 0), trunk], [w3At(new I(3.5, 0), 0, 6.4, 0, 0, 0, 0, 1, 0.82, 1), 0x4c8a3a], [w3At(new I(2.4, 0), 1.9, 5.8, 0.6), 0x568f3f], [w3At(new I(2.2, 0), -1.6, 6, -1), 0x467f36]]);
  }
}
function w3FlowerHead(T, type) {
  switch (type) {
    case 'tulipe': return w3At(new T.ConeGeometry(0.28, 0.55, 6, 1, true), 0, 1.0, 0, Math.PI);
    case 'marguerite': return w3Merge(T, [[w3At(new T.CylinderGeometry(0.42, 0.42, 0.05, 10), 0, 1.0, 0, 0.3), 0xffffff], [w3At(new T.CylinderGeometry(0.14, 0.14, 0.08, 6), 0, 1.03, 0.01, 0.3), 0xf2c014]]);
    case 'lavande': return w3At(new T.ConeGeometry(0.12, 0.9, 5), 0, 1.15, 0);
    case 'tournesol': return w3Merge(T, [[w3At(new T.CylinderGeometry(0.7, 0.7, 0.06, 12), 0, 1.9, 0, 1.0), 0xf7c21f], [w3At(new T.CylinderGeometry(0.32, 0.32, 0.1, 8), 0, 1.92, 0.04, 1.0), 0x4a2c14]]);
    case 'rose': return w3At(new T.IcosahedronGeometry(0.26, 0), 0, 1.0, 0);
    default: return w3At(new T.CylinderGeometry(0.34, 0.2, 0.18, 7), 0, 0.95, 0);
  }
}
function w3Castle(T) {
  const st = 0x9c968c, st2 = 0x8a847a, roof = 0x6a2f2c, wood = 0x5a3c26;
  const B = (w, h, d, x, y, z, c = st) => [w3At(new T.BoxGeometry(w, h, d), x, y, z), c];
  const parts = [];
  const S = 17;
  for (const [x, z, w, d] of [[0, -S, 2 * S, 2], [0, S, 2 * S, 2], [-S, 0, 2, 2 * S], [S, 0, 2, 2 * S]]) {
    parts.push(B(w, 9, d, x, 4.5, z));
    const n = Math.round(Math.max(w, d) / 2.4);
    for (let k = 0; k < n; k++) { const f = (k + 0.5) / n - 0.5; parts.push(B(1.1, 1.3, 1.1 + (d > w ? 0 : 0.4), x + (w > d ? f * w : 0), 9.6, z + (d > w ? f * d : 0), st2)); }
  }
  for (const [x, z] of [[-S, -S], [S, -S], [-S, S], [S, S]]) {
    parts.push([w3At(new T.CylinderGeometry(3.4, 3.8, 15, 9), x, 7.5, z), st2]);
    parts.push([w3At(new T.ConeGeometry(4.3, 6.5, 9), x, 18.2, z), roof]);
  }
  parts.push(B(13, 21, 13, 0, 10.5, 0, st2));
  parts.push([w3At(new T.ConeGeometry(9.8, 9, 4), 0, 25.5, 0, 0, Math.PI / 4), roof]);
  parts.push([w3At(new T.CylinderGeometry(2.4, 2.4, 9, 8), 5.5, 25.5, 5.5), st]);
  parts.push([w3At(new T.ConeGeometry(3.1, 5.5, 8), 5.5, 32.7, 5.5), roof]);
  parts.push(B(5, 6.5, 0.6, 0, 3.25, -S - 1.05, wood));
  return w3Merge(T, parts);
}
function w3Dungeon(T) {
  const st = 0x6f6a63, dk = 0x2b2826, iron = 0x3a3d42;
  const parts = [[w3At(new T.BoxGeometry(14, 9, 10), 0, 3.5, 4), st], [w3At(new T.BoxGeometry(2.4, 7.5, 2.4), -4.3, 3.75, -1.2), st], [w3At(new T.BoxGeometry(2.4, 7.5, 2.4), 4.3, 3.75, -1.2), st],
    [w3At(new T.BoxGeometry(11, 2.2, 2.6), 0, 8.2, -1.2), st], [w3At(new T.BoxGeometry(6.2, 6.4, 0.4), 0, 3.2, -0.2), dk]];
  for (let k = 0; k < 6; k++) parts.push([w3At(new T.CylinderGeometry(0.12, 0.12, 6.4, 5), -2.6 + k * 1.04, 3.2, -0.6), iron]);
  parts.push([w3At(new T.BoxGeometry(6.2, 0.25, 0.25), 0, 5.8, -0.6), iron], [w3At(new T.BoxGeometry(6.2, 0.25, 0.25), 0, 1.4, -0.6), iron]);
  for (let k = 0; k < 4; k++) parts.push([w3At(new T.BoxGeometry(7 - k * 0.6, 0.5, 1.4), 0, 0.25 - k * 0.5, -2.4 - k * 1.2), st]);
  for (const x of [-5.9, 5.9]) parts.push([w3At(new T.CylinderGeometry(0.12, 0.08, 1.6, 5), x, 5.4, -1.3, 0.35), 0x4a3423]);
  return w3Merge(T, parts);
}
function w3Ruins(T, v) {
  const st = 0xb9b2a4, st2 = 0xa59d8e;
  const parts = [];
  const n = 5 + Math.floor(v * 4);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2, r = 6;
    const h = 2 + ((k * 37 + v * 100) % 7);
    if ((k + Math.floor(v * 10)) % 4 === 0) parts.push([w3At(new T.CylinderGeometry(0.8, 0.8, 6, 8), Math.cos(a) * r + 1.5, 0.8, Math.sin(a) * r, 0, a, Math.PI / 2), st2]);
    else parts.push([w3At(new T.CylinderGeometry(0.75, 0.9, h, 8), Math.cos(a) * r, h / 2, Math.sin(a) * r), st]);
  }
  parts.push([w3At(new T.BoxGeometry(9, 3.4, 1.2), 0, 1.7, -7.5, 0, 0.2), st2], [w3At(new T.BoxGeometry(5, 1.4, 1.2), -1, 3.9, -7.6, 0, 0.2), st2]);
  parts.push([w3At(new T.BoxGeometry(1.4, 6.5, 1.4), 7, 3.25, 3), st], [w3At(new T.BoxGeometry(1.4, 6.5, 1.4), 7, 3.25, 7.5), st], [w3At(new T.BoxGeometry(1.6, 1.3, 6), 7, 7.1, 5.25), st]);
  return w3Merge(T, parts);
}
function w3Statue(T, v) {
  const st = 0xd8d4cb;
  if (v < 0.5) {  // grande tête de pierre
    return w3Merge(T, [[w3At(new T.BoxGeometry(4, 1.2, 4), 0, 0.6, 0), 0x8f897f], [w3At(new T.BoxGeometry(2.8, 6.5, 2.4), 0, 4.4, 0), 0x86807a], [w3At(new T.BoxGeometry(3.2, 1.2, 2.8), 0, 7.6, 0), 0x7a746e], [w3At(new T.BoxGeometry(0.8, 2.2, 0.9), 0, 4.4, -1.5), 0x7a746e]]);
  }
  return w3Merge(T, [[w3At(new T.BoxGeometry(3.4, 2.2, 3.4), 0, 1.1, 0), 0x8f897f], [w3At(new T.CylinderGeometry(0.75, 1.0, 3.6, 8), 0, 4, 0), st], [w3At(new T.SphereGeometry(0.75, 8, 6), 0, 6.4, 0), st],
    [w3At(new T.CylinderGeometry(0.25, 0.25, 2.6, 6), 1.15, 4.9, 0, 0, 0, -0.9), st], [w3At(new T.CylinderGeometry(0.25, 0.25, 2.6, 6), -1.15, 4.4, 0, 0, 0, 0.5), st], [w3At(new T.ConeGeometry(0.9, 1.4, 4), 0, 7.4, 0), 0xc9a54a]]);
}
function w3Lantern(T) {
  return w3Merge(T, [[w3At(new T.CylinderGeometry(0.09, 0.12, 2.6, 5), 0, 1.3, 0), 0x2f2a26], [w3At(new T.BoxGeometry(0.55, 0.65, 0.55), 0, 2.85, 0), 0xffc66b], [w3At(new T.ConeGeometry(0.5, 0.45, 4), 0, 3.4, 0, 0, Math.PI / 4), 0x2f2a26]]);
}

// effets par élément : glitch (morceaux décalés), lueur (brille, plus fort sur les kicks), pulse (gonfle sur les kicks)
function w3Fx(mat, fx, U, glow) {
  if (glow) { mat.emissive = new W3T.Color(glow); mat.emissiveIntensity = 0.9; }
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uT = U.uT; sh.uniforms.uKick = U.uKick;
    sh.vertexShader = `uniform float uT; uniform float uKick;\nfloat w3h(float n){return fract(sin(n)*43758.5453);}\n${sh.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      ${fx === 'pulse' ? 'transformed *= 1.0 + uKick * 0.22;' : ''}
      ${fx === 'glitch' ? `{ float row = floor(transformed.y * 1.7); float k = floor(uT * 14.0);
        float r = w3h(row * 7.13 + k * 1.31 ${mat.userData.inst ? '+ float(gl_InstanceID) * 3.7' : ''});
        if (r > 0.82 - uKick * 0.25) transformed.x += (w3h(row + k) - 0.5) * (1.2 + uKick * 2.5);
        if (w3h(k * 0.77 ${mat.userData.inst ? '+ float(gl_InstanceID)' : ''}) > 0.985) transformed *= 0.0; }` : ''}`);
    // lueur : l'élément brille de sa propre couleur, plus fort sur les kicks
    if (fx === 'lueur' || glow) sh.fragmentShader = `uniform float uKick;\n${sh.fragmentShader}`.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance *= 1.0 + uKick * 1.6;
      ${fx === 'lueur' ? 'totalEmissiveRadiance += diffuseColor.rgb * (0.3 + uKick * 0.8);' : ''}`);
  };
  mat.customProgramCacheKey = () => `w3-${fx}-${glow ? 1 : 0}-${mat.userData.inst ? 1 : 0}`;
  return mat;
}

// L'étalonnage, en un passage : glitch d'image, flou / netteté / lueur, exposition, température, teinte,
// noirs, contraste, couleur des ombres et des hautes lumières, saturation, garder une couleur (le reste
// en gris ou en noir) et la décaler, vignette, grain.
const W3_POST_FS = `
precision highp float;
uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uTime, uKick, uFlash;
uniform float uExposure, uContrast, uSat, uTemp, uTint, uBlacks, uSh, uShHue, uHi, uHiHue;
uniform float uKeep, uKeepHue, uKeepW, uKeepBlack, uHueShift, uVig, uGrain, uBlur, uSharp, uGlitch, uGlitchKick, uBloom;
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
  vec2 c = vUv - 0.5;
  col *= 1.0 - uVig * smoothstep(0.3, 0.95, length(c * vec2(1.0, 0.75)) * 1.35);
  col += (hash(vUv * uRes + fract(uTime) * 91.7) - 0.5) * uGrain * 0.22;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

class W3Scene {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.opts = opts;
    this.U = { uT: { value: 0 }, uKick: { value: 0 } };
    this.flash = 0;
  }
  async init() {
    const T = await w3Three();
    this.T = T;
    const r = new T.WebGLRenderer({ canvas: this.canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    r.setPixelRatio(1);
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.PCFSoftShadowMap;
    this.r = r;
    this.cam = new T.PerspectiveCamera(55, 9 / 16, 0.5, 4000);
    this.post = new T.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: W3_POST_FS, depthTest: false, depthWrite: false,
      uniforms: Object.fromEntries(['tDiffuse', 'uRes', 'uTime', 'uKick', 'uFlash', 'uExposure', 'uContrast', 'uSat', 'uTemp', 'uTint', 'uBlacks', 'uSh', 'uShHue', 'uHi', 'uHiHue',
        'uKeep', 'uKeepHue', 'uKeepW', 'uKeepBlack', 'uHueShift', 'uVig', 'uGrain', 'uBlur', 'uSharp', 'uGlitch', 'uGlitchKick', 'uBloom'].map((k) => [k, { value: k === 'uRes' ? new T.Vector2(1, 1) : 0 }])) });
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
      // terrain
      const N = w.N, g = new T.BufferGeometry();
      const pos = new Float32Array(N * N * 3);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) pos.set([(i / (N - 1) - 0.5) * w.L, w.H[j * N + i], (j / (N - 1) - 0.5) * w.L], (j * N + i) * 3);
      const ix = [];
      for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i; ix.push(a, a + N, a + 1, a + 1, a + N, a + N + 1); }
      g.setIndex(ix);
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('color', new T.BufferAttribute(w.colors.map((v) => v ** 2.2), 3));
      const tg = g.toNonIndexed();
      g.dispose();
      tg.computeVertexNormals();
      const ground = new T.Mesh(tg, new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
      ground.receiveShadow = true;
      sc.add(ground);
      // un sol lointain sous le monde (pas de bord dans le vide)
      const skirt = new T.Mesh(new T.PlaneGeometry(w.L * 12, w.L * 12), new T.MeshLambertMaterial({ color: new T.Color().setRGB(...w.colors.slice(0, 3), T.SRGBColorSpace).multiplyScalar(0.85) }));
      skirt.rotation.x = -Math.PI / 2;
      skirt.position.y = Math.min(...w.H) - 0.5;
      sc.add(skirt);
      // eau (lac / mer) et rivière
      this.waterMat = new T.MeshPhongMaterial({ color: 0x2f6f9e, transparent: true, opacity: 0.84, shininess: 90, specular: 0x88aacc });
      this.waterMat.onBeforeCompile = (sh) => {
        sh.uniforms.uT = this.U.uT;
        sh.vertexShader = `uniform float uT;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.z += sin(position.x * 0.12 + uT * 1.3) * 0.18 + cos(position.y * 0.09 + uT) * 0.18;');
      };
      if (w.water > Math.min(...w.H)) {
        const sea = new T.Mesh(new T.PlaneGeometry(w.L * 12, w.L * 12, 120, 120), this.waterMat);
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
        rg.computeVertexNormals();
        const rm = new T.Mesh(rg, new T.MeshPhongMaterial({ color: 0x3a82b2, transparent: true, opacity: 0.88, shininess: 90, specular: 0x9ac0e0, side: T.DoubleSide }));
        sc.add(rm);
      }
      this.addObjects(sc, this.route.objects);
      // lumières, ciel
      this.hemi = new T.HemisphereLight(0xffffff, 0x444444, 1);
      this.sun = new T.DirectionalLight(0xffffff, 2);
      this.sun.castShadow = this.opts.shadows !== false;
      this.sun.shadow.mapSize.set(this.opts.shadowSize || 2048, this.opts.shadowSize || 2048);
      const sc2 = this.sun.shadow.camera;
      sc2.left = -120; sc2.right = 120; sc2.top = 120; sc2.bottom = -120; sc2.near = 1; sc2.far = 1400;
      this.sun.shadow.bias = -0.0006;
      sc.add(this.hemi, this.sun, this.sun.target);
      this.sky = new T.Mesh(new T.SphereGeometry(3000, 32, 16), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false,
        uniforms: { top: { value: new T.Color() }, hor: { value: new T.Color() }, sun: { value: new T.Color() }, sunDir: { value: new T.Vector3() } },
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform vec3 top, hor, sun, sunDir; varying vec3 vP; void main(){ float h = max(vP.y, 0.0); vec3 c = mix(hor, top, pow(h, 0.55)); float s = max(dot(vP, normalize(sunDir)), 0.0); c += sun * (pow(s, 600.0) * 3.0 + pow(s, 12.0) * 0.35); c = mix(c, hor * 0.85, smoothstep(0.0, -0.25, vP.y)); gl_FragColor = vec4(c, 1.0); }' }));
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
    const T = this.T, U = this.U;
    const night = this.cfg.sky === 'nuit' || this.cfg.sky === 'orage';
    const m4 = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), v = new T.Vector3(), s = new T.Vector3();
    const groups = new Map();
    const add = (key, o) => { if (!groups.has(key)) groups.set(key, []); groups.get(key).push(o); };
    for (const o of objs) {
      if (o.k === 'arbre') add(`arbre:${o.t}:${o.fx}`, o);
      else if (o.k === 'fleur') { add(`tige:${o.fx}`, o); add(`fleur:${o.t}:${o.fx}`, o); } else if (o.k === 'herbe') add('herbe', o);
      else if (o.k === 'rocher' || o.k === 'cristal' || o.k === 'lanterne') add(`${o.k}:${o.fx}`, o);
      else if (o.k === 'chaine' || o.k === 'chaineciel') add(`maillon:${o.fx}`, o);
      else add(`solo:${o.k}`, o);
    }
    const mat = (fx, opts = {}, glow) => { const m = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, ...opts }); m.userData.inst = true; return w3Fx(m, fx, U, glow); };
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
    const col = new T.Color();
    for (const [key, list] of groups) {
      const [kind, a, b] = key.split(':');
      if (kind === 'arbre') inst(w3TreeGeo(T, a), list, mat(b), (o, m) => std(o, m), true, (o) => col.setHSL(0, 0, 0.82 + o.v * 0.3).convertSRGBToLinear().clone());
      else if (kind === 'tige') inst(w3At(new T.CylinderGeometry(0.04, 0.05, 1, 4), 0, 0.5, 0), list, new T.MeshLambertMaterial({ color: 0x3f7a2c }), (o, m) => std(o, m, o.s, o.s * (o.t === 'tournesol' ? 1.9 : 1)), false);
      else if (kind === 'fleur') {
        const geo = w3FlowerHead(T, a);
        const hasCol = Boolean(geo.attributes.color);
        const mm = hasCol ? mat(b) : w3Fx(Object.assign(new T.MeshLambertMaterial({ flatShading: true }), { userData: { inst: true } }), b, U);
        inst(geo, list, mm, (o, m) => std(o, m), false, hasCol ? null : (o) => col.setRGB(...o.c).convertSRGBToLinear().clone());
      } else if (kind === 'herbe') {
        const blade = w3Merge(T, [[w3At(new T.ConeGeometry(0.12, 1.1, 3), 0, 0.55, 0, 0.15), 0x4e8c34], [w3At(new T.ConeGeometry(0.1, 0.9, 3), 0.18, 0.45, 0.1, -0.2, 0, 0.25), 0x5a9a3a], [w3At(new T.ConeGeometry(0.1, 0.8, 3), -0.16, 0.4, -0.1, 0.1, 0, -0.3), 0x447d2f]]);
        const gm = new T.MeshLambertMaterial({ vertexColors: true });
        gm.onBeforeCompile = (sh) => { sh.uniforms.uT = U.uT; sh.vertexShader = `uniform float uT;\n${sh.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.x += sin(uT * 2.0 + float(gl_InstanceID)) * 0.12 * position.y;'); };
        inst(blade, list, gm, (o, m) => std(o, m), false, (o) => col.setHSL(0.27 + (o.v - 0.5) * 0.05, 0.4, 0.42 + o.v * 0.2).convertSRGBToLinear().clone());
      } else if (kind === 'rocher') {
        const rg = new T.DodecahedronGeometry(1.4, 0);
        const p = rg.attributes.position;
        for (let k = 0; k < p.count; k++) { const f = 0.8 + ((Math.sin(k * 12.9898) * 43758.5453) % 1 + 1) % 1 * 0.4; p.setXYZ(k, p.getX(k) * f, p.getY(k) * f * 0.75, p.getZ(k) * f); }
        inst(w3Merge(T, [[rg, 0x8c8a86]]), list, mat(a), (o, m) => std(o, m), true, (o) => col.setHSL(0.08, 0.05, 0.45 + o.v * 0.25).convertSRGBToLinear().clone());
      } else if (kind === 'cristal') {
        const cg = w3Merge(T, [[w3At(new T.OctahedronGeometry(1, 0), 0, 2.2, 0, 0, 0, 0, 0.7, 2.6, 0.7), 0xffffff]]);
        const cm = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, transparent: true, opacity: 0.9 });
        cm.userData.inst = true;
        w3Fx(cm, a, U, 0x6fe8ff);
        inst(cg, list, cm, (o, m) => { e.set(o.t || 0, o.r, 0); q.setFromEuler(e); m.compose(v.set(o.x, o.y, o.z), q, s.set(o.s, o.s, o.s)); }, true, (o) => col.setHSL(o.v < 0.5 ? 0.52 : o.v < 0.8 ? 0.78 : 0.9, 0.8, 0.62).convertSRGBToLinear().clone());
      } else if (kind === 'lanterne') {
        const lm = mat(a, {}, night ? 0xffb35a : null);
        inst(w3Lantern(T), list, lm, (o, m) => std(o, m), true);
      } else if (kind === 'maillon') {
        // chaînes : maillons alignés sur la courbe (chaînette entre deux poteaux) ou tombant du ciel
        const links = [];
        const posts = [];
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
            const n = Math.min(160, Math.round((o.top - o.y) / sl));
            for (let k = 0; k < n; k++) links.push({ p: new T.Vector3(o.x, o.y + (k + 0.5) * sl, o.z), d: new T.Vector3(0, 1, 0), k, s: o.s, r: o.r });
          }
        }
        const link = w3Merge(T, [[w3At(new T.TorusGeometry(0.42, 0.11, 5, 10), 0, 0, 0, 0, 0, 0, 1.25, 0.8, 1), 0x55585e]]);
        const lm = mat(a, { flatShading: true });
        const up = new T.Vector3(1, 0, 0);
        inst(link, links, lm, (o, m) => {
          q.setFromUnitVectors(up, o.d);
          const tw = new T.Quaternion().setFromAxisAngle(o.d, (o.k % 2 ? Math.PI / 2 : 0) + (o.r || 0));
          m.compose(o.p, tw.multiply(q), s.set(o.s, o.s, o.s));
        }, true);
        if (posts.length) inst(w3Merge(T, [[w3At(new T.CylinderGeometry(0.35, 0.45, 1, 6), 0, 0.5, 0), 0x3b3330], [w3At(new T.SphereGeometry(0.5, 6, 4), 0, 1.02, 0), 0x55585e]]), posts, mat('aucun'), (o, m) => m.compose(v.set(o.x, o.y, o.z), q.identity(), s.set(o.s, o.h + 0.4, o.s)), true);
      } else {
        for (const o of list) {
          const geo = o.k === 'chateau' ? w3Castle(T) : o.k === 'cachot' ? w3Dungeon(T) : o.k === 'ruines' ? w3Ruins(T, o.v) : w3Statue(T, o.v);
          const m = w3Fx(new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }), o.fx, U);
          const me = new T.Mesh(geo, m);
          me.position.set(o.x, o.y - 0.3, o.z);
          me.rotation.y = o.r;
          me.scale.setScalar(o.s);
          me.castShadow = true; me.receiveShadow = true;
          sc.add(me);
          if (o.k === 'cachot') {  // torches qui brillent
            const fl = w3Fx(new T.MeshLambertMaterial({ color: 0xff8a2a }), o.fx === 'aucun' ? 'lueur' : o.fx, U, 0xff7a1a);
            for (const x of [-5.9, 5.9]) { const f = new T.Mesh(new T.ConeGeometry(0.28, 0.8, 5), fl); f.position.set(x, 6.4, -1.6); me.add(f); }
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
    this.waterMat.color.set(new T.Color(S.top).lerp(new T.Color(0x2a6f7a), 0.55));
  }
  setGrade(g) {
    const u = this.post.uniforms;
    const set = { uExposure: g.exposure, uContrast: g.contrast, uSat: g.saturation, uTemp: g.temp, uTint: g.tint, uBlacks: g.blacks, uSh: g.shadows, uShHue: g.shadowsHue, uHi: g.highlights,
      uHiHue: g.highlightsHue, uKeep: g.keep ? 1 : 0, uKeepHue: g.keepHue, uKeepW: g.keepWidth, uKeepBlack: g.keepRest === 'noir' ? 1 : 0, uHueShift: g.hueShift, uVig: g.vignette,
      uGrain: g.grain, uBlur: g.blur, uSharp: g.sharpen, uGlitch: g.glitch, uGlitchKick: g.glitchKick ? 1 : 0, uBloom: g.bloom };
    for (const [k, val] of Object.entries(set)) u[k].value = val;
    this.grade = g;
  }
  // une image au temps t (secondes de l'extrait) ; feat = mesures du son à cet instant (kick…)
  render(t, feat) {
    const T = this.T, c = w3dCam(this.route, t), cam = this.cam, cfg = this.cfg;
    const kick = feat ? Math.min(1, feat.beat || 0) : 0;
    this.U.uT.value = t;
    this.U.uKick.value = kick;
    const sh = cfg.camera.shake * kick;
    const n = (k) => Math.sin(t * 61.7 + k) * 0.5 + Math.sin(t * 37.3 + k * 2.1) * 0.5;
    cam.position.set(c.x + n(1) * sh * 0.6, c.y + n(2) * sh * 0.5, c.z + n(3) * sh * 0.6);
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
    this.post.uniforms.uTime.value = t;
    this.post.uniforms.uKick.value = kick;
    this.post.uniforms.uFlash.value = this.skyName === 'orage' ? this.flash * 0.6 : 0;
    this.r.setRenderTarget(this.rt);
    this.r.render(this.scene, cam);
    this.r.setRenderTarget(null);
    this.r.render(this.postScene, this.postCam);
  }
  disposeScene() {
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
const w3 = { scene: null, wait: null, cfg: w3dClean(local.get('promoW3dCfg', null)), tab: 'monde', open: false, t: 0, playing: false, raf: 0, timer: 0, err: null, mapKey: '', map: null };
async function w3Scene() {
  if (w3.scene) return w3.scene;
  if (!w3.wait) {
    w3.wait = (async () => {
      const cv = document.createElement('canvas');
      cv.width = W3_PW; cv.height = W3_PH;
      const s = await new W3Scene(cv, { samples: 4, shadowSize: 1024 }).init();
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
    h('p', { class: 'hint' }, 'Plaine, collines, montagnes, rivière, arbres, fleurs, château, chaînes… La caméra calcule son itinéraire et filme un plan-séquence qui suit ton son. Étalonnage complet.'),
    h('div', { class: 'pr-row' },
      h('button', { type: 'button', class: on ? 'ghost' : 'primary', onclick: () => w3Open() }, icon('spark'), on ? 'Modifier le monde 3D' : 'Ouvrir le studio 3D'),
      on ? h('span', { class: 'chip on' }, `${W3D_BIOMES[promo.w3d.biome].label} · ${W3D_CAMS[promo.w3d.camera.style]} · ${W3D_GRADES[promo.w3d.grade.preset].label}`) : null,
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
  w3Draw(cv, w3.cfg, t).then((s) => { w3Map(s, t); const r = $('#w3Time'); if (r && document.activeElement !== r) r.value = t; const tl = $('#w3TimeL'); if (tl) tl.textContent = `${t.toFixed(1)} s / ${w3Dur().toFixed(1)} s`; })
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
function w3Tab() {
  const c = w3.cfg;
  const T = c.terrain;
  const tch = (k, v) => { T[k] = v; w3Refresh(); };
  const gr = c.grade;
  const gch = (k, v) => { gr[k] = v; gr.preset = gr.preset || 'naturel'; local.set('promoW3dCfg', c); w3.scene?.setGrade(w3dGrade(gr)); w3.dirtyFrame = true; };
  if (w3.tab === 'monde') {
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
  if (w3.tab === 'nature') {
    return [
      w3Group('Arbres', c.trees, w3Chips(W3D_TREES, c.trees.types, (v) => { c.trees.types = v; w3Refresh(); })),
      w3Group('Fleurs', c.flowers, w3Chips(W3D_FLOWERS, c.flowers.types, (v) => { c.flowers.types = v; w3Refresh(); })),
      w3Group('Rochers', c.rocks),
      w3Group('Herbe', c.grass),
    ];
  }
  if (w3.tab === 'decor') {
    return [h('p', { class: 'hint' }, 'Un vrai placement : le château en hauteur au sec, le cachot creusé dans une pente, les chaînes tendues entre deux poteaux ou tombant du ciel, rien dans l’eau.'),
      ...Object.entries(W3D_PROPS).map(([k, lab]) => w3Group(lab, c.props[k]))];
  }
  if (w3.tab === 'camera') {
    const cam = c.camera;
    const cch = (k, v) => { cam[k] = v; w3Refresh(); };
    return [
      h('p', { class: 'w3-k' }, 'Plan-séquence'),
      w3Seg(W3D_CAMS, cam.style, (k) => { cam.style = k; w3Refresh(true); }),
      h('p', { class: 'hint' }, {
        drone: 'Vol haut et ample, passe à côté des lieux importants, monte au début et à la fin (grue).',
        rase: 'Vol au ras du relief, plus rapide, qui épouse les vallées.',
        promenade: 'À pied, à hauteur d’yeux : le chemin évite l’eau, les pentes et les bâtiments, il est dégagé et éclairé.',
        orbite: 'Tourne autour du lieu principal (château, cachot…).' }[cam.style]),
      h('button', { type: 'button', class: 'ghost', onclick: () => { cam.seed = (cam.seed % 99999) + 1; w3Refresh(true); w3.t = 0; } }, icon('shuffle'), 'Calculer un autre itinéraire'),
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
  ];
}
const W3_TABS = { monde: 'Monde', nature: 'Nature', decor: 'Décor', camera: 'Caméra', etalo: 'Étalonnage' };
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
      h('span', { class: 'hint' }, promo.audio ? `Sur ton son (${prDurTxt(dur)})` : `Sans son : ${prDurTxt(dur)} (choisis ton son à l’étape 1)`),
      h('button', { type: 'button', class: 'pr-x w3-close', title: 'Fermer', 'aria-label': 'Fermer', onclick: w3Close }, icon('x'))),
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
      h('button', { type: 'button', class: 'ghost', onclick: () => { w3.cfg.seed = 1 + Math.floor(Math.random() * 999999); w3Refresh(true); toast('Nouveau monde'); } }, icon('shuffle'), 'Nouveau monde'),
      h('button', { type: 'button', class: 'ghost', onclick: () => { w3.cfg.camera.seed = (w3.cfg.camera.seed % 99999) + 1; w3.t = 0; w3Refresh(true); toast('Nouvel itinéraire calculé'); } }, icon('loop'), 'Autre itinéraire'),
      h('button', { type: 'button', class: 'primary', onclick: () => { promoW3dUse(w3.cfg); w3Close(); toast('Monde 3D choisi : il sera filmé dans ta vidéo'); } }, icon('check'), 'Utiliser ce monde')));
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
