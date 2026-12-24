// Procedural 3D scenes for the reels. Each scene: make(ctx) -> update(t).
// No people, no text: landscapes, light, water, weather, plants, sky. Every frame depends only on t.
// Scenes render linear HDR; stage.html adds bloom, filmic tone mapping, grading and grain (tunable via ctx.post).
// Scene names are listed in SCENE_TAGS (bottom) with the moods they fit.

// ---------- helpers ----------
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash(x, y, s) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, y, s, P = 0) {
  let xi = Math.floor(x), yi = Math.floor(y); const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const w = P ? (n => ((n % P) + P) % P) : (n => n);
  const x0 = w(xi), x1 = w(xi + 1), y0 = w(yi), y1 = w(yi + 1);
  const a = hash(x0, y0, s), b = hash(x1, y0, s), c = hash(x0, y1, s), d = hash(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, s, oct = 5, P = 0) { let f = 0, amp = 0.5, fr = 1; for (let i = 0; i < oct; i++) { f += amp * vnoise(x * fr, y * fr, s + i, P ? P * fr : 0); fr *= 2; amp *= 0.5; } return f; }
function ridged(x, y, s, oct = 6) { let f = 0, amp = 0.5, fr = 1, w = 1; for (let i = 0; i < oct; i++) { let n = 1 - Math.abs(2 * vnoise(x * fr, y * fr, s + i) - 1); n *= n * w; w = Math.min(1, n * 1.6); f += amp * n; fr *= 2.03; amp *= 0.5; } return f; }
const ease = u => u * u * (3 - 2 * u);
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

const GLSL_NOISE = `
float hash3(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash3(i), hash3(i+vec3(1,0,0)), f.x), mix(hash3(i+vec3(0,1,0)), hash3(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i+vec3(0,0,1)), hash3(i+vec3(1,0,1)), f.x), mix(hash3(i+vec3(0,1,1)), hash3(i+vec3(1,1,1)), f.x), f.y), f.z); }
float fbm3(vec3 p){ float f = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ f += a*noise3(p); p *= 2.03; a *= 0.5; } return f; }
`;
// HDR sky: gradient, horizon haze, sun (or moon) disc with glow, optional stars and Milky Way.
const SKY_GLSL = GLSL_NOISE + `
uniform vec3 skyTop, skyHorizon, sunColor, sunDir; uniform float sunSize, haze, stars, skyTime, disc;
vec3 skyCol(vec3 d){
  float h = d.y; float hh = clamp(h, 0.0, 1.0);
  vec3 c = mix(skyHorizon, skyTop, pow(hh, 0.36));
  c = mix(c, skyHorizon*0.6, clamp(-h*3.0, 0.0, 1.0));
  float s = max(dot(d, sunDir), 0.0);
  c += sunColor * haze * 0.7 * exp(-abs(h - sunDir.y*0.3)*11.0) * (0.1 + 0.9*pow(s, 6.0));
  c += sunColor * (pow(s, 24.0)*0.22 + pow(s, 220.0)*0.8);
  float dd = smoothstep(cos(0.013*sunSize), cos(0.010*sunSize), dot(d, sunDir));
  c += sunColor * dd * disc * smoothstep(-0.01, 0.012, h);
  if (stars > 0.0) {
    vec3 bandN = normalize(vec3(0.42, 0.3, 0.86));
    float bd = dot(d, bandN); float band = exp(-bd*bd*12.0);
    float neb = fbm3(d*5.0 + 3.0);
    c += stars * band * (vec3(0.5,0.58,0.85)*0.11*smoothstep(0.35,0.85,neb) + vec3(0.95,0.78,0.6)*0.05*fbm3(d*14.0));
    c *= 1.0 - stars*band*0.55*smoothstep(0.5, 0.72, fbm3(d*9.0 + 7.0));
    vec3 p = d*300.0; vec3 ci = floor(p); vec3 f = fract(p) - 0.5;
    float r = hash3(ci); float th = mix(0.993, 0.968, band);
    vec3 o = vec3(hash3(ci+11.0), hash3(ci+23.0), hash3(ci+37.0)) - 0.5;
    float st = step(th, r) * smoothstep(0.34, 0.0, length(f - o*0.45));
    float tw = 0.78 + 0.22*sin(skyTime*2.7 + r*91.0);
    vec3 sc = mix(vec3(0.72,0.84,1.0), vec3(1.0,0.86,0.7), hash3(ci+5.0));
    c += stars * st * tw * sc * (0.8 + 7.0*pow((r-th)/(1.0-th), 2.0)) * smoothstep(0.0, 0.12, h);
  }
  return c;
}`;
function sky(THREE, scene, { top, horizon, sunColor, sunDir, sunSize = 1, haze = 0.5, stars = 0, disc = 14 }) {
  const u = { skyTop: { value: new THREE.Color(top) }, skyHorizon: { value: new THREE.Color(horizon) }, sunColor: { value: new THREE.Color(sunColor) },
    sunDir: { value: sunDir.clone().normalize() }, sunSize: { value: sunSize }, haze: { value: haze }, stars: { value: stars }, skyTime: { value: 0 }, disc: { value: disc } };
  const m = new THREE.ShaderMaterial({ uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: SKY_GLSL + 'varying vec3 vP; void main(){ gl_FragColor = vec4(skyCol(normalize(vP)), 1.0); }' });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(5000, 64, 32), m);
  mesh.renderOrder = -1; mesh.frustumCulled = false;
  mesh.onBeforeRender = (r, s, cam) => mesh.position.copy(cam.position);
  scene.add(mesh); return u;
}
function softTexture(THREE, size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), r = size / 2;
  const gr = g.createRadialGradient(r, r, 0, r, r, r);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// cumulus-like puff with a lit top and shaded underside
function cloudTexture(THREE, seed, size = 256, shade = 0.45) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x / size - 0.5) * 2, dy = (y / size - 0.5) * 2, d = Math.sqrt(dx * dx + dy * dy * 1.6);
    const n = fbm(x / 36, y / 36, seed, 6);
    const a = clamp((1 - d) * 1.5 * (n * 1.7 - 0.3));
    const lit = clamp(1 - shade * (y / size) - 0.25 * clamp(n - 0.5) + 0.15 * fbm(x / 14, y / 14, seed + 3, 3));
    const i = (y * size + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 255 * lit; img.data[i + 3] = a * 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// tileable normal map for surface detail: rock | sand | snow | soil
function detailNormal(THREE, seed, kind = 'rock', size = 256, strength = 2.5) {
  const P = 8, h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * P, v = y / size * P;
    let z;
    if (kind === 'sand') z = 0.6 * Math.sin((x / size) * Math.PI * 2 * 22 + fbm(u, v, seed, 3, P) * 7) * 0.5 + fbm(u * 4, v * 4, seed + 2, 3, P * 4) * 0.25;
    else if (kind === 'snow') z = fbm(u * 2, v * 2, seed, 4, P * 2) * 0.5;
    else if (kind === 'soil') z = fbm(u * 3, v * 3, seed, 5, P * 3);
    else z = fbm(u, v, seed, 6, P) + 0.5 * Math.abs(fbm(u * 2, v * 2, seed + 5, 4, P * 2) - 0.5);
    h[y * size + x] = z;
  }
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), img = g.createImageData(size, size);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength * size / 32, dy = (at(x, y + 1) - at(x, y - 1)) * strength * size / 32;
    const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; return t;
}
function terrain(THREE, size, seg, heightFn, colorFn, { nmap = null, repeat = 60, nscale = 1, rough = 0.95 } = {}) {
  const g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), h = heightFn(x, z); p.setY(i, h); }
  g.computeVertexNormals();
  const nrm = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { colorFn(c, p.getX(i), p.getY(i), p.getZ(i), nrm.getY(i)); col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0 });
  if (nmap) { nmap.repeat.set(repeat, repeat); m.normalMap = nmap; m.normalScale.set(nscale, nscale); }
  const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.castShadow = true;
  return mesh;
}
function sunLight(THREE, scene, color, intensity, dir, center, half, size = 2048) {
  const l = new THREE.DirectionalLight(color, intensity);
  l.target.position.copy(center); scene.add(l.target);
  l.position.copy(center).addScaledVector(dir.clone().normalize(), half * 2);
  if (half) {
    l.castShadow = true; const c = l.shadow.camera;
    c.left = c.bottom = -half; c.right = c.top = half; c.near = 1; c.far = half * 5;
    l.shadow.mapSize.set(size, size); l.shadow.bias = -0.0004; l.shadow.normalBias = half / size * 2; l.shadow.radius = 3;
  }
  scene.add(l);
  l.aim = d => l.position.copy(l.target.position).addScaledVector(d.clone().normalize(), (half || 500) * 2);
  return l;
}
// standard material whose vertices sway in the wind (instanced plants; geometry base at y=0)
function windMaterial(THREE, params, timeU, amount = 0.12) {
  const m = new THREE.MeshStandardMaterial(params);
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = timeU;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float k = position.y * position.y;
        float gust = 0.6 + 0.4*sin(uTime*0.7 + ip.x*0.05 + ip.z*0.03);
        transformed.x += sin(uTime*1.6 + ip.x*0.45 + ip.z*0.25) * ${amount.toFixed(3)} * k * gust;
        transformed.z += cos(uTime*1.3 + ip.x*0.21 + ip.z*0.4) * ${(amount * 0.5).toFixed(3)} * k * gust;
      #endif`);
  };
  return m;
}
function bladeGeometry(THREE, w = 0.07, bend = 0.18) {
  const g = new THREE.PlaneGeometry(w, 1, 1, 3); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) + 0.5; p.setX(i, p.getX(i) * (1 - y * 0.92)); p.setY(i, y); p.setZ(i, y * y * bend); }
  g.computeVertexNormals(); return g;
}
// several blades around one root, so each instance reads as a tuft
function clumpGeometry(THREE, R, n = 7, w = 0.07, spread = 0.12) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const g = bladeGeometry(THREE, w * (0.7 + R() * 0.6), 0.1 + R() * 0.25);
    const sy = 0.6 + R() * 0.5; g.scale(1, sy, 1); g.rotateY(R() * 6.28);
    g.rotateX((R() - 0.5) * 0.5); g.rotateZ((R() - 0.5) * 0.5);
    g.translate((R() - 0.5) * spread * 2, 0, (R() - 0.5) * spread * 2); parts.push(g);
  }
  return mergeGeos(THREE, parts);
}
function placeInstances(THREE, mesh, count, fn) {
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const r = fn(i, c);
    e.set(r.lx || 0, r.ry || 0, r.lz || 0); q.setFromEuler(e);
    m.compose(v.set(r.x, r.y, r.z), q, s.set(r.sx ?? r.s, r.sy ?? r.s, r.sz ?? r.s));
    mesh.setMatrixAt(i, m); if (r.color !== false) mesh.setColorAt(i, c);
  }
  mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}
// merge non-indexed copies of geometries with position/normal/color
function mergeGeos(THREE, geos) {
  const parts = geos.map(g => g.index ? g.toNonIndexed() : g);
  const n = parts.reduce((a, g) => a + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3).fill(1);
  let o = 0;
  for (const g of parts) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); if (g.attributes.color) col.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
function paint(THREE, g, fn) {
  const p = g.attributes.position, n = g.attributes.normal, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { fn(c, p.getY(i), n.getY(i)); col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); return g;
}
// open water that reflects the same analytic sky; follows the camera so it reaches the horizon
function water(THREE, scene, su, { deep = '#05161f', scatter = '#1d5a5c', amp = 1, fogD = 0.00045, size = 9000 } = {}) {
  const u = Object.assign({ uTime: { value: 0 }, amp: { value: amp }, deep: { value: new THREE.Color(deep) }, scatter: { value: new THREE.Color(scatter) },
    fogD: { value: fogD }, flash: { value: 0 } }, su);
  const m = new THREE.ShaderMaterial({ uniforms: u,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
    fragmentShader: SKY_GLSL + `
      uniform float uTime, amp, fogD, flash; uniform vec3 deep, scatter; varying vec3 vW;
      void main(){
        vec2 p = vW.xz; float dist = length(vW - cameraPosition);
        vec2 g = vec2(0.0);
        for (int i = 0; i < 14; i++) { float fi = float(i);
          float a = 1.3 + fi*2.39996; vec2 D = vec2(cos(a), sin(a)*0.55 + 0.45);
          D = normalize(D);
          float L = 46.0 * pow(0.78, fi); float k = 6.28318/L; float A = 0.075 * L * pow(0.92, fi) * 0.3;
          float w = sqrt(9.8*k);
          float fade = exp(-dist / (L*55.0));
          g += D * k * A * cos(dot(D, p)*k - uTime*w + fi*1.7) * fade;
        }
        g *= amp;
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 V = normalize(vW - cameraPosition);
        vec3 R = reflect(V, N); R.y = abs(R.y);
        float fres = 0.02 + 0.98*pow(1.0 - max(dot(N, -V), 0.0), 5.0);
        vec3 refl = skyCol(normalize(R));
        float up = clamp(sunDir.y*3.0 + 0.35, 0.0, 1.0);
        float face = smoothstep(0.2, 0.9, dot(N, normalize(vec3(-V.x, 0.6, -V.z))));
        vec3 body = mix(deep, scatter, 0.35*face*(1.0 - fres)) * (0.25 + 0.75*up) + deep*flash*2.0;
        vec3 c = mix(body, refl, fres);
        c += sunColor * pow(max(dot(R, sunDir), 0.0), 900.0) * 70.0 * smoothstep(-0.01, 0.03, sunDir.y);
        c += sunColor * pow(max(dot(R, sunDir), 0.0), 90.0) * 1.2 * smoothstep(-0.01, 0.03, sunDir.y);
        vec3 fc = skyCol(normalize(vec3(V.x, 0.002, V.z)));
        c = mix(c, fc, 1.0 - exp(-dist*fogD));
        gl_FragColor = vec4(c, 1.0);
      }` });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size, 1, 1), m);
  mesh.rotation.x = -Math.PI / 2; mesh.frustumCulled = false;
  mesh.onBeforeRender = (r, s, cam) => { mesh.position.x = cam.position.x; mesh.position.z = cam.position.z; mesh.updateMatrixWorld(); };
  scene.add(mesh); return u;
}
function cloudLayer(THREE, scene, R, tex, n, { color = '#ffffff', y = [100, 160], x = 900, z = [-300, -900], s = [260, 420], flat = 0.45, opacity = 0.9, fog = true, v = [1, 3] }) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, opacity, fog }));
    const sc = s[0] + R() * (s[1] - s[0]); sp.scale.set(sc, sc * flat, 1);
    sp.position.set((R() - 0.5) * 2 * x, y[0] + R() * (y[1] - y[0]), z[0] + R() * (z[1] - z[0]));
    sp.material.rotation = (R() - 0.5) * 0.3;
    sp.userData.v = v[0] + R() * (v[1] - v[0]); sp.userData.x0 = sp.position.x; scene.add(sp); out.push(sp);
  }
  out.drift = t => out.forEach(c => { c.position.x = c.userData.x0 + t * c.userData.v; });
  return out;
}
// falling / rising particles around a box
function particles(THREE, scene, R, N, { box, color, size, opacity = 0.9, additive = true, speed = 1, dir = -1, sway = 1 }) {
  const [x0, x1, y0, y1, z0, z1] = box, H = y1 - y0;
  const pos = new Float32Array(N * 3), base = [];
  for (let i = 0; i < N; i++) base.push([x0 + R() * (x1 - x0), R() * H, z0 + R() * (z1 - z0), 0.6 + R() * 0.8, R() * 6.28]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ size, map: softTexture(THREE), color, transparent: true, opacity, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, sizeAttenuation: true });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts);
  pts.step = t => {
    for (let i = 0; i < N; i++) {
      const [x, y, z, sp, ph] = base[i];
      let yy = (y + dir * t * speed * sp) % H; if (yy < 0) yy += H;
      pos[i * 3] = x + Math.sin(t * 0.8 + ph) * sway; pos[i * 3 + 1] = y0 + yy; pos[i * 3 + 2] = z + Math.cos(t * 0.6 + ph) * sway * 0.7;
    }
    g.attributes.position.needsUpdate = true;
  };
  return pts;
}
function grassField(THREE, scene, R, N, H, area, timeU, colorFn, { h = [0.35, 0.75], w = 0.07, amount = 0.12, blades = 7, spread = 0.12 } = {}) {
  const mat = windMaterial(THREE, { color: '#ffffff', roughness: 0.75, side: THREE.DoubleSide, emissive: '#1a1e08' }, timeU, amount);
  const mesh = new THREE.InstancedMesh(clumpGeometry(THREE, R, blades, w, spread), mat, N);
  const [x0, x1, z0, z1] = area;
  placeInstances(THREE, mesh, N, (i, c) => {
    const x = x0 + R() * (x1 - x0), z = z0 + R() * (z1 - z0);
    colorFn(c, x, z, R());
    return { x, y: H(x, z) - 0.03, z, ry: R() * 6.28, lx: (R() - 0.5) * 0.35, lz: (R() - 0.5) * 0.35, s: 1, sy: h[0] + R() * (h[1] - h[0]) };
  });
  mesh.frustumCulled = false; scene.add(mesh); return mesh;
}
// dune height field: sharp-crested ridges warped by noise
function duneH(seed, scale = 1) {
  return (x, z) => {
    const w = fbm(x / 520, z / 520, seed, 3) * 4.0;
    const ph = (x * 0.0042 + z * 0.0016 + w) % 1;
    const f = ph < 0 ? ph + 1 : ph;
    const ridge = f < 0.72 ? Math.pow(f / 0.72, 1.6) : Math.pow((1 - f) / 0.28, 1.1);
    return (ridge * 46 * (0.6 + 0.6 * fbm(x / 700, z / 700, seed + 3, 2)) + fbm(x / 180, z / 180, seed + 7, 3) * 22) * scale;
  };
}

// ---------- scenes ----------
export const SCENES = {
  // Gentle kindness / mercy: golden dawn over a grassy meadow, beams of light and slowly drifting glowing motes.
  lutf({ THREE, scene, camera, seed, dur, post }) {
    const R = rng(seed);
    const sunDir = new THREE.Vector3(0.12, 0.09, -1).normalize();
    const su = sky(THREE, scene, { top: '#2a4a86', horizon: '#f0b07a', sunColor: '#ffd29a', sunDir, haze: 0.55, sunSize: 1.4 });
    scene.fog = new THREE.FogExp2('#e7b48a', 0.0024);
    const H = (x, z) => (fbm(x / 260, z / 260, seed, 5) - 0.45) * 60 + Math.max(0, -z - 500) * 0.12 * fbm(x / 120, z / 120, seed + 9, 3);
    scene.add(new THREE.HemisphereLight('#ffe6c8', '#4a4224', 1.5));
    const sun = sunLight(THREE, scene, '#ffcf96', 3.2, sunDir, new THREE.Vector3(0, H(0, -60), -60), 140);
    scene.add(terrain(THREE, 2400, 260, H, (c, x, y, z) => c.setHSL(0.22 - y * 0.0006 + fbm(x / 90, z / 90, seed + 4, 2) * 0.05, 0.45, 0.13 + y * 0.0012 + fbm(x / 25, z / 25, seed + 3, 2) * 0.05),
      { nmap: detailNormal(THREE, seed, 'soil'), repeat: 260, nscale: 0.3 }));
    const timeU = { value: 0 };
    grassField(THREE, scene, R, 20000, H, [-18, 18, -90, 20], timeU,
      (c, x, z, r) => c.setHSL(0.2 + r * 0.06 + fbm(x / 12, z / 12, seed + 8, 2) * 0.05, 0.5, 0.18 + r * 0.1), { h: [0.6, 1.2], blades: 7, spread: 0.2 });
    // light beams
    const beamMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { a: { value: 0.0 }, col: { value: new THREE.Color('#ffd9a0') } },
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: 'uniform float a; uniform vec3 col; varying vec2 vU; void main(){ float e = sin(vU.x*3.14159); float f = pow(vU.y,1.3); gl_FragColor = vec4(col*1.6, a*e*e*f*0.22);}' });
    const beams = [];
    for (let i = 0; i < 8; i++) {
      const w = 30 + R() * 60, b = new THREE.Mesh(new THREE.PlaneGeometry(w, 900), beamMat.clone());
      b.position.set(-280 + i * 80 + R() * 30, 320, -520 - R() * 300); b.rotation.z = 0.3 + R() * 0.1; b.rotation.y = (R() - 0.5) * 0.4;
      b.userData.ph = R() * 6.28; scene.add(b); beams.push(b);
    }
    const clouds = cloudLayer(THREE, scene, R, cloudTexture(THREE, seed + 5), 12, { color: '#ffd6b0', y: [160, 260], x: 900, z: [-700, -1500], s: [300, 520], opacity: 0.55, v: [1, 3] });
    const motes = particles(THREE, scene, R, 1500, { box: [-25, 25, 0, 20, -100, 20], color: '#ffe2ad', size: 0.22, speed: 0.5, dir: 1, sway: 0.8, opacity: 0.8 });
    Object.assign(post, { exposure: 0.9, bloom: 0.6, threshold: 1.2, highTint: [1.06, 1.0, 0.92] });
    return t => {
      const u = t / dur, cz = 18 - u * 45, cx = Math.sin(u * 1.3) * 3;
      timeU.value = t; su.skyTime.value = t;
      camera.position.set(cx, H(cx, cz) + 1.9 + u * 1.2, cz);
      camera.lookAt(cx * 0.5, H(cx, cz) + 5 + u * 8, cz - 160);
      su.sunSize.value = 1.4 + u * 0.4;
      beams.forEach(b => { b.material.uniforms.a.value = (0.65 + 0.35 * Math.sin(t * 0.6 + b.userData.ph)) * clamp(t / 1.2); });
      clouds.drift(t); motes.step(t);
      sun.target.position.set(cx, H(cx, cz - 60), cz - 60); sun.aim(sunDir);
    };
  },

  // Provision / rain that gives life: rain over a field while wheat rises and ripens, sky clears to warm light.
  rizq({ THREE, scene, camera, seed, dur, post }) {
    const R = rng(seed);
    const sunDir = new THREE.Vector3(-0.4, 0.14, -1).normalize();
    const su = sky(THREE, scene, { top: '#3c4b5e', horizon: '#8d98a3', sunColor: '#000000', sunDir, haze: 0.8, sunSize: 1.6 });
    scene.fog = new THREE.FogExp2('#8a95a0', 0.012);
    const hemi = new THREE.HemisphereLight('#c9d6e3', '#3b3226', 1.0); scene.add(hemi);
    const H = (x, z) => (fbm(x / 60, z / 60, seed, 4) - 0.5) * 5;
    const sun = sunLight(THREE, scene, '#ffd7a0', 0.2, sunDir, new THREE.Vector3(0, 0, -30), 45);
    scene.add(terrain(THREE, 700, 160, H, (c, x, y, z) => c.setHSL(0.09 + fbm(x / 20, z / 20, seed + 5, 2) * 0.05, 0.35, 0.09 + fbm(x / 6, z / 6, seed + 2, 2) * 0.05),
      { nmap: detailNormal(THREE, seed, 'soil'), repeat: 140, nscale: 1.2, rough: 0.7 }));
    const N = 7000;
    const stalkG = new THREE.CylinderGeometry(0.02, 0.045, 1, 4, 1); stalkG.translate(0, 0.5, 0);
    const earG = new THREE.CapsuleGeometry(0.06, 0.38, 2, 5); earG.translate(0, 0.22, 0);
    const stalks = new THREE.InstancedMesh(stalkG, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 }), N);
    const ears = new THREE.InstancedMesh(earG, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 }), N);
    stalks.castShadow = ears.castShadow = true; stalks.receiveShadow = ears.receiveShadow = true;
    const P = [];
    for (let i = 0; i < N; i++) {
      const z = 10 - Math.pow(R(), 1.4) * 120, x = (R() - 0.5) * (24 + (10 - z) * 0.9);
      P.push({ x, z, y: H(x, z), h: 2.2 + R() * 1.2, d: R() * 0.25 + (z < -60 ? 0.1 : 0), lean: (R() - 0.5) * 0.25, ph: R() * 6.28, rot: R() * 6.28 });
    }
    scene.add(stalks, ears);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), v = new THREE.Vector3(), col = new THREE.Color(), col2 = new THREE.Color(), top = new THREE.Vector3();
    const RN = 3500, rp = new Float32Array(RN * 6), rb = [];
    for (let i = 0; i < RN; i++) rb.push([(R() - 0.5) * 60, R() * 40, 12 - R() * 70, 0.8 + R() * 0.4]);
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    const rainM = new THREE.LineBasicMaterial({ color: '#dbe8f5', transparent: true, opacity: 0.5, depthWrite: false });
    const rain = new THREE.LineSegments(rg, rainM); rain.frustumCulled = false; scene.add(rain);
    const clouds = cloudLayer(THREE, scene, R, cloudTexture(THREE, seed + 5, 256, 0.6), 16, { color: '#6d7887', y: [100, 170], x: 500, z: [-250, -600], s: [260, 420], opacity: 0.92, fog: false, v: [1, 3] });
    const skyTop0 = new THREE.Color('#3c4b5e'), skyTop1 = new THREE.Color('#4f79b0'), hor0 = new THREE.Color('#8d98a3'), hor1 = new THREE.Color('#f2c48e');
    Object.assign(post, { exposure: 1.0, bloom: 0.5, threshold: 1.2 });
    return t => {
      const u = t / dur, clear = ease(clamp((u - 0.45) / 0.45));
      camera.position.set(Math.sin(u * 2) * 1.5, 3.2 + u * 2.2, 14 - t * 1.6);
      camera.lookAt(0, 2.2 + u * 1.2, -40);
      su.skyTop.value.copy(skyTop0).lerp(skyTop1, clear); su.skyHorizon.value.copy(hor0).lerp(hor1, clear);
      su.sunColor.value.set('#ffcf8a').multiplyScalar(clear);
      scene.fog.color.copy(su.skyHorizon.value); scene.fog.density = 0.012 - clear * 0.006;
      sun.intensity = 0.2 + clear * 3.0; hemi.intensity = 1.0 + clear * 0.3;
      clouds.forEach(c => { c.material.opacity = 0.92 * (1 - clear * 0.75); c.material.color.set('#6d7887').lerp(col2.set('#ffe1c0'), clear); });
      clouds.drift(t);
      rainM.opacity = 0.5 * (1 - clear);
      for (let i = 0; i < RN; i++) {
        const [x, y, z, sp] = rb[i]; let yy = (y - t * 26 * sp) % 40; if (yy < 0) yy += 40;
        const zz = z - t * 1.6;
        rp.set([x, yy, zz, x - 0.15, yy + 1.1, zz], i * 6);
      }
      rg.attributes.position.needsUpdate = true;
      for (let i = 0; i < N; i++) {
        const p = P[i], g = ease(clamp((u * 1.25 - p.d) / 0.75)), h = 0.05 + p.h * g;
        const sway = Math.sin(t * 1.4 + p.ph + p.x * 0.2) * 0.06 * g;
        e.set(p.lean * g + sway, p.rot, sway * 0.5); q.setFromEuler(e);
        m4.compose(v.set(p.x, p.y, p.z), q, s.set(1, h, 1)); stalks.setMatrixAt(i, m4);
        const eg = clamp((g - 0.55) / 0.45);
        top.set(0, h, 0).applyQuaternion(q);
        m4.compose(v.set(p.x + top.x, p.y + top.y, p.z + top.z), q, s.set(eg, eg, eg)); ears.setMatrixAt(i, m4);
        const ripe = clamp((u - 0.5) / 0.5);
        stalks.setColorAt(i, col.setHSL(0.27 - ripe * 0.14, 0.5, 0.2 + ripe * 0.14));
        ears.setColorAt(i, col.setHSL(0.24 - ripe * 0.12, 0.55, 0.26 + ripe * 0.2));
      }
      stalks.instanceMatrix.needsUpdate = ears.instanceMatrix.needsUpdate = true;
      stalks.instanceColor.needsUpdate = ears.instanceColor.needsUpdate = true;
    };
  },

  // Power and might: snow-capped mountain range above a sea of clouds, sun rising, camera ascending.
  qudrat({ THREE, scene, camera, seed, dur, post }) {
    const R = rng(seed);
    const sunDir = new THREE.Vector3(0.12, 0.0, -1).normalize();
    const su = sky(THREE, scene, { top: '#13254d', horizon: '#eea477', sunColor: '#ffcf90', sunDir, haze: 1.0, sunSize: 1.3 });
    scene.fog = new THREE.Fog('#d39a7c', 600, 3400);
    scene.add(new THREE.HemisphereLight('#b9c6e6', '#3a3230', 0.7));
    const Hm = (x, z) => {
      const d = Math.max(0, 1 - Math.hypot(x * 0.8, z + 900) / 1300);
      return ridged(x / 700, z / 700, seed, 8) * 430 * (0.35 + d) - 40;
    };
    const sun = sunLight(THREE, scene, '#ffc68a', 3.5, sunDir, new THREE.Vector3(0, 100, -900), 1500, 3072);
    scene.add(terrain(THREE, 3600, 380, Hm, (c, x, y, z, ny) => {
      const snow = clamp((y - 150 + fbm(x / 40, z / 40, seed + 1, 3) * 90) / 50) * clamp((ny - 0.5) / 0.2);
      c.setHSL(0.06, 0.12, 0.13 + y * 0.0002 + fbm(x / 30, z / 30, seed + 2, 2) * 0.05).lerp(new THREE.Color('#f2f0ee'), snow);
    }, { nmap: detailNormal(THREE, seed, 'rock'), repeat: 90, nscale: 1.6, rough: 0.9 }));
    const ct = cloudTexture(THREE, seed + 7, 256, 0.35);
    const clouds = cloudLayer(THREE, scene, R, ct, 80, { color: '#ffe2cc', y: [60, 115], x: 1400, z: [200, -1900], s: [300, 640], flat: 0.4, opacity: 0.88, v: [2, 6] });
    const hor0 = new THREE.Color('#c97a5a'), hor1 = new THREE.Color('#f6c38c'), cl0 = new THREE.Color('#d9a6a0'), cl1 = new THREE.Color('#fff0e0');
    Object.assign(post, { exposure: 0.85, bloom: 0.55, threshold: 1.3, contrast: 1.12 });
    return t => {
      const u = t / dur, k = ease(u);
      su.skyTime.value = t;
      camera.position.set(-40 + k * 60, 300 + k * 140, 700 - k * 300);
      camera.lookAt(0, 200 + k * 60, -1200);
      sunDir.set(0.12, -0.015 + k * 0.13, -1).normalize(); su.sunDir.value.copy(sunDir);
      su.skyHorizon.value.copy(hor0).lerp(hor1, k);
      sun.aim(sunDir); sun.intensity = 1.5 + k * 3.0;
      clouds.forEach(c => c.material.color.copy(cl0).lerp(cl1, k));
      clouds.drift(t);
    };
  },

  // Calm sea at dawn: low over gentle swells, the sun path glittering on the water.
  dengiz({ THREE, scene, camera, seed, dur, post }) {
    const R = rng(seed);
    const sunDir = new THREE.Vector3(0.05, 0.03, -1).normalize();
    const su = sky(THREE, scene, { top: '#35558a', horizon: '#f3c494', sunColor: '#ffcf98', sunDir, haze: 0.6, sunSize: 1.5 });
    const wu = water(THREE, scene, su, { deep: '#041722', scatter: '#1e6467', amp: 0.8, fogD: 0.00035 });
    const clouds = cloudLayer(THREE, scene, R, cloudTexture(THREE, seed + 2, 256, 0.3), 18, { color: '#ffd9bf', y: [220, 420], x: 2400, z: [-1800, -3600], s: [500, 1000], flat: 0.22, opacity: 0.5, fog: false, v: [3, 8] });
    Object.assign(post, { exposure: 0.8, bloom: 0.6, threshold: 1.5, contrast: 1.1, highTint: [1.05, 1.0, 0.94] });
    return t => {
      const u = t / dur, k = ease(u);
      wu.uTime.value = t; su.skyTime.value = t;
      sunDir.set(0.05, 0.02 + k * 0.06, -1).normalize(); su.sunDir.value.copy(sunDir);
      camera.position.set(Math.sin(u * 1.5) * 3, 5.5 + Math.sin(t * 0.8) * 0.25 + k * 3, -t * 4);
      camera.lookAt(0, 4 + k * 6, -t * 4 - 400);
      clouds.drift(t);
    };
  },

  // Night: dunes under the Milky Way, camera slowly lifting its gaze to the stars.
  tun({ THREE, scene, camera, seed, dur, post }) {
    const moonDir = new THREE.Vector3(-0.6, 0.35, -0.5).normalize();
    const su = sky(THREE, scene, { top: '#01040c', horizon: '#0b1729', sunColor: '#9db2d6', sunDir: moonDir, haze: 0.12, stars: 1.0, sunSize: 0.9, disc: 9 });
    scene.fog = new THREE.FogExp2('#0a1426', 0.0011);
    scene.add(new THREE.HemisphereLight('#2c4170', '#0a0d14', 0.8));
    const H = duneH(seed);
    sunLight(THREE, scene, '#a9bfe6', 2.4, moonDir, new THREE.Vector3(0, 30, -350), 520);
    scene.add(terrain(THREE, 4000, 360, H, (c, x, y) => c.setHSL(0.08, 0.35, 0.3 + y * 0.0012), { nmap: detailNormal(THREE, seed, 'sand'), repeat: 260, nscale: 0.6 }));
    Object.assign(post, { exposure: 1.6, bloom: 0.6, threshold: 0.6, sat: 1.0, grain: 0.04, shadowTint: [0.95, 1.0, 1.1], highTint: [1.0, 1.0, 1.03] });
    return t => {
      const u = t / dur, k = ease(u);
      su.skyTime.value = t;
      const cx = 0, cz = 60 - t * 2.5;
      camera.position.set(cx, H(cx, cz) + 14, cz);
      camera.lookAt(cx + 40 * k, H(cx, cz) + 14 + 40 + k * 340, cz - 400);
    };
  },

  // Storm and warning: heavy dark clouds over a restless sea, rain and lightning.
  boron({ THREE, scene, camera, seed, dur, post }) {
    const R = rng(seed);
    const su = sky(THREE, scene, { top: '#161c26', horizon: '#56616f', sunColor: '#000000', sunDir: new THREE.Vector3(0, 0.1, -1), haze: 0 });
    const wu = water(THREE, scene, su, { deep: '#060d11', scatter: '#20383c', amp: 2.4, fogD: 0.0012 });
    scene.fog = new THREE.FogExp2('#2d3540', 0.0009);
    const hemi = new THREE.HemisphereLight('#8d9aac', '#1a2024', 1.4); scene.add(hemi);
    const ct = cloudTexture(THREE, seed + 3, 256, 0.75);
    const clouds = cloudLayer(THREE, scene, R, ct, 70, { color: '#59626e', y: [70, 170], x: 1300, z: [-60, -1700], s: [300, 640], flat: 0.38, opacity: 0.97, fog: true, v: [4, 9] });
    const RN = 4500, rp = new Float32Array(RN * 6), rb = [];
    for (let i = 0; i < RN; i++) rb.push([(R() - 0.5) * 80, R() * 50, 10 - R() * 90, 0.8 + R() * 0.4]);
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    const rainM = new THREE.LineBasicMaterial({ color: '#aab8c8', transparent: true, opacity: 0.45, depthWrite: false });
    const rain = new THREE.LineSegments(rg, rainM); rain.frustumCulled = false; scene.add(rain);
    // lightning bolts: jagged lines from the cloud base to the sea
    function bolt(x, z) {
      const pts = []; let px = x, py = 150;
      while (py > 0) { pts.push(new THREE.Vector3(px, py, z)); py -= 6 + R() * 10; px += (R() - 0.5) * 16; }
      pts.push(new THREE.Vector3(px, 0, z));
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const l = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: new THREE.Color('#cfdcff').multiplyScalar(30), transparent: true, opacity: 0, fog: false }));
      scene.add(l); return l;
    }
    const strikes = [[0.27, bolt(-120, -700)], [0.62, bolt(160, -900)], [0.85, bolt(-40, -1100)]].map(([f, l]) => ({ at: f * dur, l }));
    const top0 = new THREE.Color('#161c26'), hor0 = new THREE.Color('#56616f'), cl0 = new THREE.Color('#59626e'), flashC = new THREE.Color('#c5d2f0');
    Object.assign(post, { exposure: 1.2, bloom: 0.8, threshold: 1.4, sat: 0.85, contrast: 1.12, grain: 0.045, shadowTint: [0.95, 1.0, 1.08], highTint: [1.0, 1.0, 1.04] });
    return t => {
      const u = t / dur;
      wu.uTime.value = t * 1.3;
      let f = 0;
      for (const s of strikes) {
        const d = t - s.at;
        const a = d < 0 || d > 0.55 ? 0 : (d < 0.08 ? 1 : d < 0.14 ? 0.25 : d < 0.22 ? 0.9 : Math.max(0, 1 - (d - 0.22) / 0.33) * 0.4);
        s.l.material.opacity = a; f = Math.max(f, a);
      }
      su.skyTop.value.copy(top0).lerp(flashC, f * 0.25); su.skyHorizon.value.copy(hor0).lerp(flashC, f * 0.45);
      hemi.intensity = 1.4 + f * 4.0; wu.flash.value = f;
      clouds.forEach(c => c.material.color.copy(cl0).lerp(flashC, f * 0.7));
      clouds.drift(t);
      for (let i = 0; i < RN; i++) {
        const [x, y, z, sp] = rb[i]; let yy = (y - t * 30 * sp) % 50; if (yy < 0) yy += 50;
        const zz = z - t * 3;
        rp.set([x, yy, zz, x - 0.5, yy + 1.4, zz], i * 6);
      }
      rg.attributes.position.needsUpdate = true;
      camera.position.set(Math.sin(t * 0.6) * 1.2, 9 + Math.sin(t * 0.9) * 0.8, -t * 3);
      camera.lookAt(0, 22 + Math.sin(t * 0.7) * 1.5, -t * 3 - 300);
      camera.rotateZ(Math.sin(t * 0.8) * 0.02 + u * 0);
    };
  },

  // Fire (warning, punishment): a field of black rock split by glowing lava, embers and smoke rising.
  olov({ THREE, scene, camera, seed, dur, post }) {
    const R = rng(seed);
    const su = sky(THREE, scene, { top: '#0c0303', horizon: '#4a1406', sunColor: '#ff5a1a', sunDir: new THREE.Vector3(0, 0.02, -1), haze: 0.9, disc: 0 });
    scene.fog = new THREE.FogExp2('#2b0d06', 0.0035);
    const hemi = new THREE.HemisphereLight('#5a2a1a', '#ff4a12', 1.6); scene.add(hemi);
    const S = 700, H = (x, z) => (fbm(x / 120, z / 120, seed, 5) - 0.5) * 34 + ridged(x / 300, z / 300, seed + 4, 4) * 30;
    // emissive crack map over the whole terrain
    const n = 2048, cv = document.createElement('canvas'); cv.width = cv.height = n;
    const g = cv.getContext('2d'), img = g.createImageData(n, n);
    // cooled crust plates (Voronoi cells) with molten seams between them, plus a few open pools
    const CS = 16, pt = (i, j) => [(i + 0.15 + 0.7 * hash(i, j, seed + 21)) * CS, (j + 0.15 + 0.7 * hash(i, j, seed + 22)) * CS];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const wx = (x / n - 0.5) * S, wz = (y / n - 0.5) * S;
      const qx = wx + (fbm(wx / 30, wz / 30, seed + 3, 4) - 0.5) * 26, qz = wz + (fbm(wx / 30, wz / 30, seed + 4, 4) - 0.5) * 26;
      const ci = Math.floor(qx / CS), cj = Math.floor(qz / CS);
      let f1 = 1e9, f2 = 1e9;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const [px, pz] = pt(ci + a, cj + b), d = Math.hypot(px - qx, pz - qz);
        if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
      }
      const wdt = 0.25 + 2.6 * Math.pow(fbm(wx / 45, wz / 45, seed + 5, 4), 2) * 2;
      let v = clamp(1 - (f2 - f1) / wdt) * clamp(fbm(wx / 35, wz / 35, seed + 6, 4) * 2.2 - 0.55);
      // fine secondary cracks across the plates
      { const c2 = 5.5, a2 = qx / c2 + fbm(wx / 9, wz / 9, seed + 9, 2) * 1.5, b2 = qz / c2 + fbm(wx / 9, wz / 9, seed + 10, 2) * 1.5;
        const ai = Math.floor(a2), bi = Math.floor(b2); let g1 = 9, g2 = 9;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const px = ai + a + 0.5 + 0.4 * (hash(ai + a, bi + b, seed + 31) - 0.5) * 2, pz = bi + b + 0.5 + 0.4 * (hash(ai + a, bi + b, seed + 32) - 0.5) * 2;
          const d = Math.hypot(px - a2, pz - b2); if (d < g1) { g2 = g1; g1 = d; } else if (d < g2) g2 = d; }
        v = Math.max(v, clamp(1 - (g2 - g1) / 0.07) * 0.35 * clamp(fbm(wx / 20, wz / 20, seed + 12, 3) * 2.5 - 1.0)); }
      v = Math.max(v, clamp((fbm(wx / 110, wz / 110, seed + 17, 4) - 0.6) / 0.04) * (0.75 + 0.25 * fbm(wx / 6, wz / 6, seed + 8, 2)));
      v += clamp(1 - (f2 - f1) / (wdt * 5 + 2)) * 0.1;
      const i = (y * n + x) * 4; img.data[i] = 255 * clamp(v); img.data[i + 1] = 255 * clamp(Math.pow(v, 1.8) * 0.45); img.data[i + 2] = 255 * clamp(Math.pow(v, 3) * 0.08); img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const em = new THREE.CanvasTexture(cv); em.colorSpace = THREE.NoColorSpace; em.anisotropy = 4;
    const ground = terrain(THREE, S, 300, H, (c, x, y, z) => c.setHSL(0.04, 0.1, 0.07 + fbm(x / 8, z / 8, seed + 1, 2) * 0.07), { nmap: detailNormal(THREE, seed, 'rock'), repeat: 120, nscale: 2.0, rough: 0.85 });
    ground.material.emissiveMap = em; ground.material.emissive = new THREE.Color(1, 0.55, 0.35); ground.material.emissiveIntensity = 6;
    scene.add(ground);
    const embers = particles(THREE, scene, R, 2500, { box: [-70, 70, 0, 60, -160, 10], color: '#ff8a3a', size: 0.35, speed: 3.2, dir: 1, sway: 1.6, opacity: 1 });
    embers.material.color.multiplyScalar(4);
    const smoke = cloudLayer(THREE, scene, R, cloudTexture(THREE, seed + 9, 256, 0.2), 30, { color: '#3a2018', y: [70, 170], x: 500, z: [-450, -900], s: [160, 340], flat: 0.6, opacity: 0.45, v: [1, 3] });
    smoke.forEach(s => { s.userData.y0 = s.position.y; s.userData.vy = 2 + R() * 4; });
    Object.assign(post, { exposure: 1.0, bloom: 0.75, threshold: 1.0, sat: 1.1, contrast: 1.12, highTint: [1.08, 0.98, 0.9] });
    return t => {
      const u = t / dur;
      ground.material.emissiveIntensity = 4.0 + Math.sin(t * 1.7) * 0.8 + Math.sin(t * 4.3) * 0.3;
      hemi.intensity = 1.6 + Math.sin(t * 1.7) * 0.25;
      embers.step(t);
      smoke.forEach(s => { s.position.x = s.userData.x0 + t * s.userData.v; s.position.y = s.userData.y0 + t * s.userData.vy; });
      const cz = 20 - t * 4;
      camera.position.set(Math.sin(u * 2) * 6, Math.max(H(0, cz), H(0, cz - 20)) + 22 - u * 4, cz);
      camera.lookAt(0, H(0, cz - 70), cz - 110);
    };
  },

  // Sunset over desert dunes (the end of the day, the hereafter): long shadows, the sun sinking.
  oqshom({ THREE, scene, camera, seed, dur, post }) {
    const sunDir = new THREE.Vector3(0.3, 0.07, -1).normalize();
    const su = sky(THREE, scene, { top: '#283066', horizon: '#ff8c4c', sunColor: '#ff9a52', sunDir, haze: 1.2, sunSize: 1.8 });
    scene.fog = new THREE.FogExp2('#d98060', 0.0008);
    const hemi = new THREE.HemisphereLight('#7f7fb8', '#3a2216', 0.5); scene.add(hemi);
    const H = duneH(seed + 2);
    const sun = sunLight(THREE, scene, '#ff9e5a', 4.0, sunDir, new THREE.Vector3(0, 30, -400), 700, 3072);
    scene.add(terrain(THREE, 4000, 400, H, (c, x, y) => c.setHSL(0.075, 0.62, 0.42 + y * 0.0012), { nmap: detailNormal(THREE, seed, 'sand'), repeat: 320, nscale: 0.7, rough: 0.9 }));
    const top0 = new THREE.Color('#283066'), top1 = new THREE.Color('#141a3e'), hor0 = new THREE.Color('#ff8c4c'), hor1 = new THREE.Color('#b8443a');
    Object.assign(post, { exposure: 1.0, bloom: 0.75, threshold: 1.2, highTint: [1.07, 0.99, 0.9] });
    return t => {
      const u = t / dur, k = ease(u);
      su.skyTime.value = t;
      sunDir.set(0.3, 0.07 - k * 0.06, -1).normalize(); su.sunDir.value.copy(sunDir);
      su.skyTop.value.copy(top0).lerp(top1, k); su.skyHorizon.value.copy(hor0).lerp(hor1, k);
      sun.aim(sunDir); sun.intensity = 4.0 * clamp(sunDir.y * 14 + 0.1); hemi.intensity = 0.5 - k * 0.2;
      const cx = -60 + t * 3.2, cz = 120;
      camera.position.set(cx, H(cx, cz) + 22, cz);
      camera.lookAt(cx + 80, H(cx, cz) + 10, cz - 500);
    };
  },

  // Snow and stillness: snowy hills with pines in soft blue light, snow falling.
  qor({ THREE, scene, camera, seed, dur, post }) {
    const R = rng(seed);
    const sunDir = new THREE.Vector3(-0.5, 0.18, -1).normalize();
    const su = sky(THREE, scene, { top: '#6c80a2', horizon: '#d3d8e0', sunColor: '#ffd9b8', sunDir, haze: 0.5, sunSize: 2.5, disc: 2 });
    scene.fog = new THREE.FogExp2('#c7ced9', 0.0045);
    scene.add(new THREE.HemisphereLight('#c8d4ea', '#7d8597', 1.3));
    const H = (x, z) => (fbm(x / 220, z / 220, seed, 5) - 0.45) * 50 + Math.max(0, -z - 300) * 0.25 * fbm(x / 200, z / 200, seed + 2, 3);
    const sun = sunLight(THREE, scene, '#ffe3c8', 1.2, sunDir, new THREE.Vector3(0, H(0, -80), -80), 160);
    scene.add(terrain(THREE, 2400, 260, H, (c, x, y, z, ny) => c.setRGB(0.82, 0.86, 0.94).multiplyScalar(0.85 + ny * 0.15), { nmap: detailNormal(THREE, seed, 'snow'), repeat: 200, nscale: 0.5, rough: 0.7 }));
    // pine: trunk + many jagged drooping tiers with snow on their upper faces
    const pineGeo = sd => {
      const r = rng(sd), parts = [paint(THREE, new THREE.CylinderGeometry(0.1, 0.22, 2.0, 6).translate(0, 1.0, 0), c => c.set('#3a2a20'))];
      const tiers = 9;
      for (let i = 0; i < tiers; i++) {
        const f = i / (tiers - 1), rad = 2.1 * (1 - f) + 0.25, h = 1.3 - f * 0.5, y = 0.9 + f * 5.6;
        const g = new THREE.ConeGeometry(rad, h, 11, 1, true); const p = g.attributes.position;
        for (let j = 0; j < p.count; j++) {
          const x = p.getX(j), z = p.getZ(j), py = p.getY(j);
          if (py < -h / 2 + 0.01) { const a = Math.atan2(z, x), k = 0.75 + 0.5 * Math.abs(Math.sin(a * 3.5 + i)) * r(); p.setXYZ(j, x * k, py - 0.25 * k + r() * 0.1, z * k); }
        }
        g.computeVertexNormals(); g.translate(0, y + h / 2, 0);
        parts.push(paint(THREE, g, (c, py, ny) => c.set('#0f2418').lerp(new THREE.Color('#e9eef6'), clamp((ny - 0.45) / 0.25) * 0.8)));
      }
      return mergeGeos(THREE, parts);
    };
    const pineG = pineGeo(seed + 3);
    const NP = 2200, pines = new THREE.InstancedMesh(pineG, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), NP);
    placeInstances(THREE, pines, NP, (i, c) => {
      let x, z; do { x = (R() - 0.5) * 900; z = 40 - R() * 900; } while (Math.abs(x - Math.sin((z - 40) / 60) * 3) < 7 && z > -170);
      c.setScalar(0.85 + R() * 0.3);
      const s = 1.1 + R() * 1.6; return { x, y: H(x, z) - 0.3, z, ry: R() * 6.28, lx: (R() - 0.5) * 0.06, s, sy: s * (0.9 + R() * 0.35) };
    });
    pines.castShadow = pines.receiveShadow = true; scene.add(pines);
    const snow = particles(THREE, scene, R, 5000, { box: [-40, 40, -2, 30, -170, 30], color: '#ffffff', size: 0.16, speed: 2.2, dir: -1, sway: 1.2, opacity: 0.9, additive: false });
    Object.assign(post, { exposure: 0.95, bloom: 0.45, threshold: 1.3, sat: 0.92, shadowTint: [0.95, 1.0, 1.07], highTint: [1.02, 1.0, 0.98] });
    return t => {
      const u = t / dur, cz = 30 - t * 4.5, cx = Math.sin((cz - 40) / 60) * 3;
      su.skyTime.value = t; snow.step(t);
      camera.position.set(cx, H(cx, cz) + 3.2, cz);
      camera.lookAt(cx * 0.3, H(cx, cz) + 5 + u * 6, cz - 140);
      sun.target.position.set(cx, H(cx, cz - 60), cz - 60); sun.aim(sunDir);
    };
  },

  // Flowers and new life: a morning meadow full of wildflowers, backlit by a low sun.
  gullar({ THREE, scene, camera, seed, dur, post }) {
    const R = rng(seed);
    const sunDir = new THREE.Vector3(0.12, 0.12, -1).normalize();
    const su = sky(THREE, scene, { top: '#2c6cc0', horizon: '#eadcc2', sunColor: '#ffe0b0', sunDir, haze: 0.45, sunSize: 1.3 });
    const clouds = cloudLayer(THREE, scene, R, cloudTexture(THREE, seed + 4), 10, { color: '#fff4e6', y: [120, 200], x: 700, z: [-500, -1000], s: [220, 380], opacity: 0.6, v: [1, 2] });
    scene.fog = new THREE.FogExp2('#e9d6bc', 0.006);
    scene.add(new THREE.HemisphereLight('#d7e6ff', '#3d4a22', 0.9));
    const H = (x, z) => (fbm(x / 140, z / 140, seed, 4) - 0.5) * 12 + Math.max(0, -z - 160) * 0.18 * fbm(x / 90, z / 90, seed + 3, 3);
    const sun = sunLight(THREE, scene, '#ffe2b8', 3.0, sunDir, new THREE.Vector3(0, H(0, -30), -30), 40);
    scene.add(terrain(THREE, 1600, 240, H, (c, x, y, z) => c.setHSL(0.22 + fbm(x / 40, z / 40, seed + 2, 2) * 0.05, 0.5, 0.12 + fbm(x / 10, z / 10, seed + 6, 2) * 0.05), { nmap: detailNormal(THREE, seed, 'soil'), repeat: 200 }));
    const timeU = { value: 0 }, area = [-9, 9, -30 - dur * 1.4, 8];
    grassField(THREE, scene, R, 24000, H, area, timeU, (c, x, z, r) => c.setHSL(0.21 + r * 0.06, 0.55, 0.2 + r * 0.12), { h: [0.3, 0.6], w: 0.045, amount: 0.1, blades: 7, spread: 0.12 });
    const NF = 4500, palette = ['#ffffff', '#ffffff', '#ffd23a', '#e8332a', '#e8332a', '#a77be0', '#ff9fc8'];
    const stemG = new THREE.CylinderGeometry(0.006, 0.01, 1, 3, 1).translate(0, 0.5, 0);
    const headG = new THREE.PlaneGeometry(0.13, 0.13).rotateX(-Math.PI / 2 + 0.6).translate(0, 1, 0);
    const pc = document.createElement('canvas'); pc.width = pc.height = 128; const pg = pc.getContext('2d');
    for (let k = 0; k < 8; k++) { pg.save(); pg.translate(64, 64); pg.rotate(k * Math.PI / 4); pg.fillStyle = '#ffffff'; pg.beginPath(); pg.ellipse(0, -32, 13, 30, 0, 0, 6.29); pg.fill(); pg.restore(); }
    const petals = new THREE.CanvasTexture(pc); petals.colorSpace = THREE.SRGBColorSpace;
    const centerG = new THREE.SphereGeometry(0.02, 6, 4).translate(0, 1.012, 0);
    const stems = new THREE.InstancedMesh(stemG, windMaterial(THREE, { color: '#4f7f32', roughness: 0.8, emissive: '#10200a' }, timeU, 0.1), NF);
    const heads = new THREE.InstancedMesh(headG, windMaterial(THREE, { color: '#ffffff', map: petals, alphaTest: 0.5, roughness: 0.55, side: THREE.DoubleSide, emissive: '#2a2418' }, timeU, 0.1), NF);
    const cents = new THREE.InstancedMesh(centerG, windMaterial(THREE, { color: '#e0a020', roughness: 0.6 }, timeU, 0.1), NF);
    const F = [];
    for (let i = 0; i < NF; i++) {
      const x = area[0] + R() * (area[1] - area[0]), z = area[2] + R() * (area[3] - area[2]);
      F.push({ x, y: H(x, z) - 0.02, z, h: 0.32 + R() * 0.3, ry: R() * 6.28, col: palette[Math.floor(R() * palette.length)], hs: 0.7 + R() * 0.5 });
    }
    placeInstances(THREE, stems, NF, (i, c) => { c.set('#ffffff'); const f = F[i]; return { x: f.x, y: f.y, z: f.z, ry: f.ry, s: 1, sy: f.h }; });
    placeInstances(THREE, heads, NF, (i, c) => { const f = F[i]; c.set(f.col); return { x: f.x, y: f.y, z: f.z, ry: f.ry, sx: f.hs, sz: f.hs, sy: f.h }; });
    placeInstances(THREE, cents, NF, (i, c) => { const f = F[i]; c.set(f.col === '#ffffff' ? '#f0b020' : '#2a1a10'); return { x: f.x, y: f.y, z: f.z, ry: f.ry, sx: f.hs, sz: f.hs, sy: f.h }; });
    [stems, heads, cents].forEach(m => { m.frustumCulled = false; scene.add(m); });
    const motes = particles(THREE, scene, R, 600, { box: [-14, 14, 0, 6, -70, 6], color: '#fff2cc', size: 0.05, speed: 0.15, dir: 1, sway: 0.6, opacity: 0.8 });
    Object.assign(post, { exposure: 1.05, bloom: 0.7, threshold: 1.1, sat: 1.12, highTint: [1.05, 1.0, 0.93] });
    return t => {
      const u = t / dur, cz = 6 - t * 1.4, cx = Math.sin(u * 2.2) * 1.2;
      timeU.value = t; su.skyTime.value = t; motes.step(t); clouds.drift(t);
      camera.position.set(cx, H(cx, cz) + 0.62 + u * 0.5, cz);
      camera.lookAt(cx * 0.4, H(cx, cz) + 0.5 + u * 1.0, cz - 20);
      sun.target.position.set(cx, H(cx, cz - 15), cz - 15); sun.aim(sunDir);
    };
  },
};

export const SCENE_TAGS = {
  lutf: ['light', 'mercy', 'hope', 'nur', 'peace', 'dawn'],
  rizq: ['rain', 'life', 'mercy', 'creation'],
  qudrat: ['majesty', 'mountains', 'sky', 'sunrise', 'clouds', 'signs', 'creation'],
  dengiz: ['sea', 'water', 'calm', 'peace', 'dawn'],
  tun: ['night', 'unseen', 'signs', 'calm'],
  boron: ['storm', 'warning', 'rain'],
  olov: ['fire', 'warning'],
  oqshom: ['sunset', 'end'],
  qor: ['snow', 'peace', 'calm', 'fog'],
  gullar: ['flowers', 'life', 'hope', 'creation'],
};
