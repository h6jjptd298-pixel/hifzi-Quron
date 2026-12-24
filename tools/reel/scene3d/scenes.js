// Procedural 3D scenes for the reels. Each scene: make(ctx) -> update(t).
// No people, no text: landscapes, light, rain, plants, sky. Every frame depends only on t.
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
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, s, oct = 5) { let f = 0, amp = 0.5, fr = 1; for (let i = 0; i < oct; i++) { f += amp * vnoise(x * fr, y * fr, s + i); fr *= 2; amp *= 0.5; } return f; }
function ridged(x, y, s, oct = 6) { let f = 0, amp = 0.5, fr = 1, w = 1; for (let i = 0; i < oct; i++) { let n = 1 - Math.abs(2 * vnoise(x * fr, y * fr, s + i) - 1); n *= n * w; w = Math.min(1, n * 1.6); f += amp * n; fr *= 2.03; amp *= 0.5; } return f; }
const ease = u => u * u * (3 - 2 * u);
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

function softTexture(THREE, inner = 'rgba(255,255,255,1)', size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), r = size / 2;
  const gr = g.createRadialGradient(r, r, 0, r, r, r);
  gr.addColorStop(0, inner); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function cloudTexture(THREE, seed, size = 256) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x / size - 0.5) * 2, dy = (y / size - 0.5) * 2, d = Math.sqrt(dx * dx + dy * dy * 1.6);
    const n = fbm(x / 40, y / 40, seed, 5);
    const a = clamp((1 - d) * 1.4 * (n * 1.6 - 0.25));
    const i = (y * size + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = a * 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// gradient sky dome with a sun glow; returns uniforms to animate
function sky(THREE, scene, { top, horizon, sunColor, sunDir }) {
  const u = { top: { value: new THREE.Color(top) }, horizon: { value: new THREE.Color(horizon) }, sunColor: { value: new THREE.Color(sunColor) },
    sunDir: { value: sunDir.clone().normalize() }, sunSize: { value: 1.0 } };
  const m = new THREE.ShaderMaterial({ uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: `uniform vec3 top,horizon,sunColor,sunDir; uniform float sunSize; varying vec3 vP;
      void main(){ float h = clamp(vP.y,0.0,1.0); vec3 c = mix(horizon, top, pow(h,0.55));
        float s = max(dot(vP, sunDir),0.0);
        c += sunColor * (pow(s, 600.0/sunSize)*3.0 + pow(s, 40.0)*0.45 + pow(s,6.0)*0.25);
        gl_FragColor = vec4(c,1.0);}` });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), m);
  scene.add(mesh); return u;
}
function terrain(THREE, size, seg, heightFn, colorFn) {
  const g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), h = heightFn(x, z); p.setY(i, h); }
  g.computeVertexNormals();
  const nrm = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { colorFn(c, p.getX(i), p.getY(i), p.getZ(i), nrm.getY(i)); col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }));
}

// ---------- scenes ----------
export const SCENES = {
  // Gentle kindness / mercy: golden dawn over soft hills, beams of light and slowly falling glowing motes.
  lutf({ THREE, scene, camera, seed, dur }) {
    const R = rng(seed);
    const sunDir = new THREE.Vector3(0.15, 0.12, -1);
    const su = sky(THREE, scene, { top: '#2a3f6e', horizon: '#f3b780', sunColor: '#ffd9a0', sunDir });
    scene.fog = new THREE.FogExp2('#e9b98f', 0.0017);
    scene.add(new THREE.HemisphereLight('#ffe2bd', '#3a3524', 0.9));
    const sun = new THREE.DirectionalLight('#ffd19a', 2.4); sun.position.copy(sunDir).multiplyScalar(500); scene.add(sun);
    const hills = terrain(THREE, 2400, 220, (x, z) => (fbm(x / 260, z / 260, seed, 5) - 0.45) * 70 + Math.max(0, -z - 500) * 0.12 * fbm(x / 120, z / 120, seed + 9, 3),
      (c, x, y, z, ny) => { c.setHSL(0.25 - y * 0.0008 + fbm(x / 90, z / 90, seed + 4, 2) * 0.04, 0.5, 0.16 + y * 0.0015 + fbm(x / 30, z / 30, seed + 3, 2) * 0.07); });
    scene.add(hills);
    // light beams
    const beamMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { a: { value: 0.0 }, col: { value: new THREE.Color('#ffe3b0') } },
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: 'uniform float a; uniform vec3 col; varying vec2 vU; void main(){ float e = sin(vU.x*3.14159); float f = pow(vU.y,1.3); gl_FragColor = vec4(col, a*e*e*f*0.32);}' });
    const beams = [];
    for (let i = 0; i < 7; i++) {
      const w = 30 + R() * 60, b = new THREE.Mesh(new THREE.PlaneGeometry(w, 900), beamMat.clone());
      b.position.set(-260 + i * 85 + R() * 30, 300, -420 - R() * 300); b.rotation.z = 0.32 + R() * 0.1; b.rotation.y = (R() - 0.5) * 0.4;
      b.userData.ph = R() * 6.28; scene.add(b); beams.push(b);
    }
    // falling motes
    const N = 2600, pos = new Float32Array(N * 3), base = [];
    for (let i = 0; i < N; i++) base.push([(R() - 0.5) * 700, R() * 260, -R() * 900 + 120, 0.6 + R() * 1.4, R() * 6.28]);
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const motes = new THREE.Points(pg, new THREE.PointsMaterial({ size: 3.2, map: softTexture(THREE), color: '#ffe6b8', transparent: true, opacity: 0.85,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    scene.add(motes);
    return t => {
      const u = t / dur;
      camera.position.set(Math.sin(u * 1.2) * 8, 40 - u * 14, 160 - u * 150);
      camera.lookAt(0, 52 + u * 12, -500);
      su.sunSize.value = 1 + u * 0.6;
      beams.forEach(b => { b.material.uniforms.a.value = (0.65 + 0.35 * Math.sin(t * 0.6 + b.userData.ph)) * clamp(t / 1.2); });
      for (let i = 0; i < N; i++) {
        const [x, y, z, sp, ph] = base[i];
        let yy = (y - t * 9 * sp) % 260; if (yy < 0) yy += 260;
        pos[i * 3] = x + Math.sin(t * 0.7 + ph) * 6; pos[i * 3 + 1] = yy + 5; pos[i * 3 + 2] = z + Math.cos(t * 0.5 + ph) * 4;
      }
      pg.attributes.position.needsUpdate = true;
    };
  },

  // Provision / rain that gives life: rain over a field while wheat rises and ripens, sky clears to warm light.
  rizq({ THREE, scene, camera, seed, dur }) {
    const R = rng(seed);
    const sunDir = new THREE.Vector3(-0.4, 0.18, -1);
    const su = sky(THREE, scene, { top: '#3c4b5e', horizon: '#8d98a3', sunColor: '#000000', sunDir });
    scene.fog = new THREE.FogExp2('#8a95a0', 0.012);
    const hemi = new THREE.HemisphereLight('#c9d6e3', '#3b3226', 1.0); scene.add(hemi);
    const sun = new THREE.DirectionalLight('#ffd7a0', 0.2); sun.position.copy(sunDir).multiplyScalar(300); scene.add(sun);
    const H = (x, z) => (fbm(x / 60, z / 60, seed, 4) - 0.5) * 5;
    scene.add(terrain(THREE, 700, 140, H, (c, x, y, z) => c.setHSL(0.11 + fbm(x / 20, z / 20, seed + 5, 2) * 0.1, 0.4, 0.12 + fbm(x / 6, z / 6, seed + 2, 2) * 0.06)));
    // wheat: stalk + ear, instanced
    const N = 9000;
    const stalkG = new THREE.CylinderGeometry(0.02, 0.045, 1, 4, 1); stalkG.translate(0, 0.5, 0);
    const earG = new THREE.CapsuleGeometry(0.06, 0.38, 2, 5); earG.translate(0, 0.22, 0);
    const stalkM = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 });
    const earM = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 });
    const stalks = new THREE.InstancedMesh(stalkG, stalkM, N), ears = new THREE.InstancedMesh(earG, earM, N);
    const P = [];
    for (let i = 0; i < N; i++) {
      const z = 10 - Math.pow(R(), 1.4) * 120, x = (R() - 0.5) * (24 + (10 - z) * 0.9);
      P.push({ x, z, y: H(x, z), h: 2.2 + R() * 1.2, d: R() * 0.25 + (z < -60 ? 0.1 : 0), lean: (R() - 0.5) * 0.25, ph: R() * 6.28, rot: R() * 6.28 });
    }
    scene.add(stalks, ears);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), v = new THREE.Vector3(), col = new THREE.Color(), col2 = new THREE.Color();
    // rain
    const RN = 3500, rp = new Float32Array(RN * 6), rb = [];
    for (let i = 0; i < RN; i++) rb.push([(R() - 0.5) * 60, R() * 40, 12 - R() * 70, 0.8 + R() * 0.4]);
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    const rainM = new THREE.LineBasicMaterial({ color: '#cfe0f0', transparent: true, opacity: 0.55, depthWrite: false });
    scene.add(new THREE.LineSegments(rg, rainM));
    // clouds
    const ct = cloudTexture(THREE, seed + 5), clouds = [];
    for (let i = 0; i < 14; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: ct, color: '#6d7887', transparent: true, depthWrite: false, opacity: 0.9, fog: false }));
      sp.scale.set(260 + R() * 160, 120 + R() * 60, 1); sp.position.set((R() - 0.5) * 900, 110 + R() * 70, -300 - R() * 300); sp.userData.v = 1 + R() * 2; sp.userData.x0 = sp.position.x;
      scene.add(sp); clouds.push(sp);
    }
    const skyTop0 = new THREE.Color('#3c4b5e'), skyTop1 = new THREE.Color('#4f79b0'), hor0 = new THREE.Color('#8d98a3'), hor1 = new THREE.Color('#f2c48e');
    return t => {
      const u = t / dur, clear = ease(clamp((u - 0.45) / 0.45));
      camera.position.set(Math.sin(u * 2) * 1.5, 3.2 + u * 2.2, 14 - t * 1.6);
      camera.lookAt(0, 2.2 + u * 1.2, -40);
      su.top.value.copy(skyTop0).lerp(skyTop1, clear); su.horizon.value.copy(hor0).lerp(hor1, clear);
      su.sunColor.value.set('#ffcf8a').multiplyScalar(clear);
      scene.fog.color.copy(su.horizon.value); scene.fog.density = 0.012 - clear * 0.006;
      sun.intensity = 0.2 + clear * 2.6; hemi.intensity = 1.0 + clear * 0.4;
      clouds.forEach(c => { c.material.opacity = 0.9 * (1 - clear * 0.75); c.material.color.set('#6d7887').lerp(col2.set('#ffe1c0'), clear); });
      clouds.forEach(c => { c.position.x = c.userData.x0 + t * c.userData.v; });
      const rainA = 1 - clear; rainM.opacity = 0.55 * rainA;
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
        const top = new THREE.Vector3(0, h, 0).applyQuaternion(q);
        m4.compose(v.set(p.x + top.x, p.y + top.y, p.z + top.z), q, s.set(eg, eg, eg)); ears.setMatrixAt(i, m4);
        const ripe = clamp((u - 0.5) / 0.5);
        stalks.setColorAt(i, col.setHSL(0.27 - ripe * 0.14, 0.55, 0.28 + ripe * 0.12));
        ears.setColorAt(i, col.setHSL(0.24 - ripe * 0.12, 0.6, 0.35 + ripe * 0.15));
      }
      stalks.instanceMatrix.needsUpdate = ears.instanceMatrix.needsUpdate = true;
      stalks.instanceColor.needsUpdate = ears.instanceColor.needsUpdate = true;
    };
  },

  // Power and might: snow-capped mountain range above a sea of clouds, sun rising, camera ascending.
  qudrat({ THREE, scene, camera, seed, dur }) {
    const R = rng(seed);
    const sunDir = new THREE.Vector3(0.05, 0.02, -1);
    const su = sky(THREE, scene, { top: '#0e1a38', horizon: '#e9a070', sunColor: '#ffcf90', sunDir });
    scene.fog = new THREE.Fog('#c99278', 500, 2600);
    scene.add(new THREE.HemisphereLight('#c3cde6', '#3a3230', 1.1));
    const sun = new THREE.DirectionalLight('#ffc98f', 3.0); sun.position.set(200, 160, -800); scene.add(sun);
    const Hm = (x, z) => {
      const d = Math.max(0, 1 - Math.hypot(x * 0.8, z + 900) / 1300);
      return ridged(x / 700, z / 700, seed, 7) * 430 * (0.35 + d) - 40;
    };
    scene.add(terrain(THREE, 3600, 260, Hm, (c, x, y, z, ny) => {
      const snow = clamp((y - 170 + fbm(x / 40, z / 40, seed + 1, 3) * 80) / 60) * clamp((ny - 0.55) / 0.2);
      c.setHSL(0.07, 0.1, 0.22 + y * 0.0002).lerp(new THREE.Color('#f4f1ee'), snow);
    }));
    const ct = cloudTexture(THREE, seed + 7), clouds = [];
    for (let i = 0; i < 70; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: ct, color: '#ffe4cf', transparent: true, depthWrite: false, opacity: 0.85 }));
      const s = 300 + R() * 340; sp.scale.set(s, s * 0.42, 1);
      sp.position.set((R() - 0.5) * 2600, 70 + R() * 50, 200 - R() * 2000); sp.userData.v = 2 + R() * 4; sp.userData.x0 = sp.position.x; scene.add(sp); clouds.push(sp);
    }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTexture(THREE), color: '#ffd49a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    glow.scale.set(900, 900, 1); scene.add(glow);
    const hor0 = new THREE.Color('#c97a5a'), hor1 = new THREE.Color('#f6c38c');
    return t => {
      const u = t / dur, k = ease(u);
      camera.position.set(-40 + k * 60, 300 + k * 140, 700 - k * 300);
      camera.lookAt(0, 200 + k * 60, -1200);
      const sy = -0.02 + k * 0.16; su.sunDir.value.set(0.05, sy, -1).normalize();
      su.horizon.value.copy(hor0).lerp(hor1, k);
      glow.position.copy(su.sunDir.value).multiplyScalar(2400); glow.material.opacity = 0.5 + k * 0.5;
      sun.position.copy(su.sunDir.value).multiplyScalar(900); sun.intensity = 2.0 + k * 2.0;
      clouds.forEach(c => { c.position.x = c.userData.x0 + t * c.userData.v; });
    };
  },
};

export const SCENE_TAGS = {
  lutf: ['light', 'mercy', 'hope', 'nur', 'peace', 'calm', 'dawn'],
  rizq: ['rain', 'water', 'life', 'mercy', 'flowers', 'creation'],
  qudrat: ['majesty', 'mountains', 'sky', 'sunrise', 'creation', 'signs'],
};
