import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Global time window: t in [335.0, 370.4) -> local u = t - 335.0 in [0, 35.4)
const T0 = 335.0, T1 = 370.4;
const W = 1920, H = 1080;
const L0 = 11.80, L1 = 13.50, B0 = 41.35, B1 = 42.40;
const CW = 1536, CH = 1108, HS = 0.22;
const CLON = 12.65, CLAT = 41.875;
const wx = lon => lon - CLON, wz = lat => CLAT - lat;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function keyed(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
    if (t <= t1) { const u = sst(t0, t1, t); return v0 + (v1 - v0) * u; }
  }
  return keys[keys.length - 1][1];
}
function hermiteKeys(keys, t) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0].slice(1);
  if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
  let i = 0; while (keys[i + 1][0] < t) i++;
  const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(n - 1, i + 2)];
  const dt = k2[0] - k1[0], u = (t - k1[0]) / dt, u2 = u * u, u3 = u2 * u;
  const out = [];
  for (let j = 1; j < k1.length; j++) {
    const m1 = (k2[j] - k0[j]) / Math.max(1e-6, k2[0] - k0[0]) * dt * (i === 0 ? 0 : 1);
    const m2 = (k3[j] - k1[j]) / Math.max(1e-6, k3[0] - k1[0]) * dt * (i + 2 >= n ? 0 : 1);
    out.push((2 * u3 - 3 * u2 + 1) * k1[j] + (u3 - 2 * u2 + u) * m1 * 0.85 + (-2 * u3 + 3 * u2) * k2[j] + (u3 - u2) * m2 * 0.85);
  }
  return out;
}

const loadImg = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(i); i.src = src; });
const [imgD, imgH, pSulla, pTele] = await Promise.all([
  loadImg('assets/detail_rome.jpg'),
  loadImg('assets/height_rome.png'),
  loadImg('img/sulla_old_pin.jpg'),
  loadImg('img/telesinus_pin.jpg')
]);

const cv = document.createElement('canvas'); cv.width = CW; cv.height = CH;
const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(imgH, 0, 0);
const hdat = cx.getImageData(0, 0, CW, CH).data;
function heightAt(lon, lat) {
  const x = clamp(Math.round((lon - L0) / (L1 - L0) * (CW - 1)), 0, CW - 1);
  const y = clamp(Math.round((B1 - lat) / (B1 - B0) * (CH - 1)), 0, CH - 1);
  const k = (y * CW + x) * 4;
  return ((hdat[k] * 256 + hdat[k + 1]) / 65535) * HS;
}
const P = (lon, lat, lift = 0.008) => new THREE.Vector3(wx(lon), heightAt(lon, lat) + lift, wz(lat));

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false); renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.96;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x04060a);
const camera = new THREE.PerspectiveCamera(30, W / H, 0.01, 50);

const tex = (img, srgb, nearest) => {
  const t = new THREE.Texture(img);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (nearest) { t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  else { t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; }
  t.needsUpdate = true; return t;
};

const COLLINA = [12.502, 41.909];
const ROME_C = [12.488, 41.894];
const LEFT_WING = [12.482, 41.912];
const RIGHT_WING = [12.518, 41.904];

const NOISE = `
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vnoise(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return s;}
`;

const terrainMat = new THREE.ShaderMaterial({
  uniforms: {
    tColor: { value: tex(imgD, true, false) },
    tHeight: { value: tex(imgH, false, true) },
    uTime: { value: 0 },
    uGoldR: { value: 0.14 },
    uRedR: { value: 0.35 },
    uNight: { value: 0 },
    uDawn: { value: 0 },
    uDawnX: { value: 13.6 },
    uDesat: { value: 0 }
  },
  vertexShader: `
    uniform sampler2D tHeight; varying vec2 vUv; varying vec3 vW;
    void main(){
      vUv = uv;
      ivec2 ip = ivec2(round(uv.x * ${CW - 1}.), round((1. - uv.y) * ${CH - 1}.));
      vec4 h = texelFetch(tHeight, ip, 0);
      float hh = (h.r * 255. * 256. + h.g * 255.) / 65535.;
      vec3 p = position; p.z = hh * ${HS.toFixed(3)};
      vec4 w = modelMatrix * vec4(p, 1.); vW = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: `
    uniform sampler2D tColor, tHeight;
    uniform float uTime, uGoldR, uRedR, uNight, uDawn, uDawnX, uDesat;
    varying vec2 vUv; varying vec3 vW;
    ${NOISE}
    void main(){
      vec3 base = texture2D(tColor, vUv).rgb * 0.84;
      float land = smoothstep(0.35, 0.65, texture2D(tHeight, vUv).b);
      vec2 p = vec2(${L0.toFixed(2)} + vUv.x * ${(L1 - L0).toFixed(2)}, ${B0.toFixed(2)} + vUv.y * ${(B1 - B0).toFixed(2)});
      float t = uTime;
      float n1 = fbm(p * 8.0 + vec2(t * 0.08, -t * 0.05));
      float n2 = fbm(p * 24.0 + 3.1);

      // Sulla golden perimeter centered on Rome / Porta Collina
      float dg = length((p - vec2(12.495, 41.898)) * vec2(0.85, 1.15)) + (n1 - 0.5) * 0.045;
      float gold = smoothstep(-0.012, 0.012, uGoldR - dg) * land;
      float eg = exp(-pow((uGoldR - dg) / 0.011, 2.0)) * land;

      // Samnite blood-crimson surge from NE Sabine hills (12.68, 42.06) toward Porta Collina
      float dr = length((p - vec2(12.66, 42.04)) * vec2(0.9, 1.1)) + (n1 - 0.5) * 0.065;
      float red = smoothstep(-0.018, 0.018, uRedR - dr) * land * (1.0 - gold);
      float er = exp(-pow((uRedR - dr) / 0.014, 2.0)) * land * (1.0 - gold);

      float lum = dot(base, vec3(0.3, 0.59, 0.11));
      float tx = 0.85 + 0.30 * (n2 - 0.5);
      vec3 goldC = mix(base * 0.7, lum * vec3(2.35, 1.42, 0.34) * tx + vec3(0.05, 0.025, 0.0), 0.82);
      vec3 redC  = mix(base * 0.55, lum * vec3(1.95, 0.16, 0.09) * tx + vec3(0.04, 0.0, 0.0), 0.84);

      vec3 c = base;
      c = mix(c, redC, red);
      c = mix(c, goldC, gold);
      c += vec3(1.8, 1.1, 0.3) * eg * 0.32 + vec3(1.8, 0.18, 0.08) * er * 0.36;

      // Dusk -> Night -> Dawn grading
      c *= mix(vec3(1.06, 0.96, 0.86), vec3(0.25, 0.33, 0.54), uNight);
      float dawnBand = smoothstep(uDawnX - 0.35, uDawnX + 0.25, p.x);
      c += base * vec3(1.05, 0.48, 0.22) * uDawn * (1.0 - dawnBand) * 0.75;
      float l2 = dot(c, vec3(0.3, 0.59, 0.11));
      c = mix(c, vec3(l2) * vec3(0.88, 0.91, 1.04), uDesat);

      float bx = min(vUv.x, 1.0 - vUv.x) * 32.0, by = min(vUv.y, 1.0 - vUv.y) * 24.0;
      c *= smoothstep(0.0, 1.6, min(bx, by));
      gl_FragColor = vec4(c, 1.0);
    }`
});

const terrain = new THREE.Mesh(new THREE.PlaneGeometry(L1 - L0, B1 - B0, 767, 553), terrainMat);
terrain.rotation.x = -Math.PI / 2;
scene.add(terrain);

// Servian Wall glowing outline around Rome
const romeRing = [
  [12.474, 41.902], [12.486, 41.911], [12.502, 41.909],
  [12.508, 41.896], [12.500, 41.881], [12.482, 41.878], [12.472, 41.888], [12.474, 41.902]
];
const wallGeo = new THREE.BufferGeometry().setFromPoints(romeRing.map(q => P(q[0], q[1], 0.004)));
const wallMat = new THREE.LineBasicMaterial({ color: new THREE.Color(2.2, 1.65, 0.85), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
scene.add(new THREE.Line(wallGeo, wallMat));

function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,255,255,0.82)');
  r.addColorStop(0.45, 'rgba(255,255,255,0.22)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const GT = glowTex();
function sprite(color, scale) {
  const m = new THREE.SpriteMaterial({ map: GT, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, depthTest: false });
  const s = new THREE.Sprite(m); s.scale.set(scale, scale, 1); scene.add(s); return s;
}

// Porta Collina beacon + Left Wing fire
const spCollina = sprite(new THREE.Color(1.6, 1.1, 0.35), 0.036);
spCollina.position.copy(P(COLLINA[0], COLLINA[1], 0.006));
const spLeft = sprite(new THREE.Color(1.8, 0.45, 0.12), 0.036);
spLeft.position.copy(P(LEFT_WING[0], LEFT_WING[1], 0.006));

// Fire particles on Left Wing & Gate clash
const NF = 180;
const fg = new THREE.BufferGeometry();
const fpos = new Float32Array(NF * 3), fpa = new Float32Array(NF);
fg.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
fg.setAttribute('pa', new THREE.BufferAttribute(fpa, 1));
const fireMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute float pa; varying float va; void main(){ va=pa; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=(5.+32.*pa)*(0.65/-mv.z); gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `varying float va; void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,0.,d); gl_FragColor=vec4(mix(vec3(2.6,0.4,0.06),vec3(3.2,1.9,0.55),va), a*va); }`
});
const firePts = new THREE.Points(fg, fireMat); firePts.frustumCulled = false; scene.add(firePts);

// Arrow class for tactical battle maneuvers
const arrowMatProto = {
  vertexShader: `attribute float au; attribute float av; varying float vu; varying float vv; void main(){vu=au;vv=av;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform float prog,alpha,uTime; uniform vec3 col; varying float vu; varying float vv;
    void main(){ if(vu>prog) discard; float edge=1.-abs(vv); float core=smoothstep(0.,0.6,edge);
      float flow=0.55+0.45*smoothstep(.3,1.,fract(vu*16.-uTime*1.8));
      float head=smoothstep(prog-0.25,prog,vu); float tail=smoothstep(0.,0.08,vu);
      gl_FragColor=vec4(col*(0.9+2.2*head)*flow*(0.5+core), alpha*core*tail*(0.45+0.55*head)); }`
};
class Arrow {
  constructor(pts, color, u0, u1, width = 0.012) {
    this.u0 = u0; this.u1 = u1; this.color = new THREE.Color(color);
    this.curve = new THREE.CatmullRomCurve3(pts.map(p => P(p[0], p[1], 0.008)), false, 'centripetal');
    const N = 160, pos = [], au = [], av = [], idx = [];
    const sp = this.curve.getSpacedPoints(N);
    for (let i = 0; i <= N; i++) {
      const a = sp[i], tg = this.curve.getTangentAt(i / N);
      const nrm = new THREE.Vector3(-tg.z, 0, tg.x).normalize();
      const taper = width * (0.35 + 0.65 * Math.min(1, i / N * 3));
      for (const s of [-1, 1]) {
        const q = a.clone().addScaledVector(nrm, s * taper);
        q.y = Math.max(q.y, heightAt(q.x + CLON, CLAT - q.z) + 0.007);
        pos.push(q.x, q.y, q.z); au.push(i / N); av.push(s);
      }
      if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('au', new THREE.Float32BufferAttribute(au, 1));
    g.setAttribute('av', new THREE.Float32BufferAttribute(av, 1));
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({ ...arrowMatProto, uniforms: { prog: { value: 0 }, alpha: { value: 0 }, uTime: { value: 0 }, col: { value: this.color } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, this.mat); scene.add(this.mesh);
    const hs = new THREE.Shape(); hs.moveTo(0, width * 3.0); hs.lineTo(-width * 2.1, -width * 0.6); hs.lineTo(0, 0); hs.lineTo(width * 2.1, -width * 0.6); hs.lineTo(0, width * 3.0);
    const hg = new THREE.ShapeGeometry(hs); hg.rotateX(-Math.PI / 2);
    this.head = new THREE.Mesh(hg, new THREE.MeshBasicMaterial({ color: this.color.clone().multiplyScalar(2.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    scene.add(this.head);
  }
  update(u) {
    const prog = clamp((u - this.u0) / (this.u1 - this.u0), 0, 1);
    const pe = 1 - Math.pow(1 - prog, 2.1);
    const fade = sst(this.u0 - 0.2, this.u0 + 0.25, u) * (1 - sst(this.u1 + 2.2, this.u1 + 3.8, u));
    this.mat.uniforms.prog.value = pe; this.mat.uniforms.alpha.value = fade; this.mat.uniforms.uTime.value = u;
    const vis = fade > 0.002;
    this.mesh.visible = this.head.visible = vis;
    if (!vis) return;
    const uu = clamp(pe, 0.002, 0.998);
    const hp = this.curve.getPointAt(uu), tg = this.curve.getTangentAt(uu);
    this.head.position.copy(hp); this.head.position.y += 0.002;
    this.head.rotation.set(0, Math.atan2(-tg.x, -tg.z) + Math.PI, 0);
    this.head.material.opacity = fade;
  }
}

const RED = 0xff3018, GOLD = 0xffbe3b;
const arrows = [
  // Samnite 70,000 assault smashing into Left Wing & Porta Collina (u = 0.2 .. 4.8)
  new Arrow([[12.66, 42.03], [12.58, 41.97], [12.525, 41.930], [12.488, 41.913]], RED, 0.2, 4.4, 0.011),
  new Arrow([[12.69, 41.98], [12.60, 41.94], [12.535, 41.918], [12.504, 41.910]], RED, 0.6, 5.0, 0.011),
  // Midnight Reversal: Crassus Right Wing sweep + Sulla breakout (u = 12.6 .. 18.5)
  new Arrow([[12.515, 41.902], [12.555, 41.932], [12.61, 41.985], [12.68, 42.04]], GOLD, 12.6, 17.5, 0.013),
  new Arrow([[12.502, 41.909], [12.525, 41.945], [12.57, 42.00], [12.63, 42.06]], GOLD, 13.1, 18.2, 0.012),
];

// Shockwave rings for Midnight Reversal (u = 12.55)
const ringMat = new THREE.ShaderMaterial({
  uniforms: { a: { value: 0 }, col: { value: new THREE.Color(3.0, 2.0, 0.7) } },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: `varying vec2 vU; void main(){vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform float a; uniform vec3 col; varying vec2 vU; void main(){float r=length(vU-.5)*2.; float ring=exp(-pow((r-0.9)/0.06,2.))+0.25*exp(-pow((r-0.74)/0.13,2.)); gl_FragColor=vec4(col*ring, ring*a);}`
});
const ring1 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ringMat); ring1.rotation.x = -Math.PI / 2; scene.add(ring1);
const ring2 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ringMat.clone()); ring2.rotation.x = -Math.PI / 2; scene.add(ring2);

// Postprocessing
const composer = new EffectComposer(renderer); composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
const bokeh = new BokehPass(scene, camera, { focus: 1.0, aperture: 0.0025, maxblur: 0.006 }); composer.addPass(bokeh);
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.58, 0.5, 0.88); composer.addPass(bloom);
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uBeat: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uBeat; varying vec2 vUv;
    float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
    void main(){
      vec2 c = vUv - 0.5; float r = length(c * vec2(1.0, 0.62));
      vec2 off = c * 0.0022 * r * 2.0;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= mix(1.0, smoothstep(0.96, 0.20, r), 0.82) * (1.0 - uBeat * 0.34 * smoothstep(0.18, 0.72, r));
      col += vec3(0.32, 0.03, 0.02) * uBeat * smoothstep(0.25, 0.85, r);
      float g = h(vUv * vec2(1920., 1080.) + fract(uTime * 7.31) * 100.) - 0.5;
      col += g * 0.05 * (0.4 + 0.6 * (1.0 - dot(col, vec3(0.33))));
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`
});
composer.addPass(grade);
composer.addPass(new OutputPass());

// DOM labels, pins & chapter headers
const labDiv = document.getElementById('labels');
const pinsDiv = document.getElementById('pins');
const capsDiv = document.getElementById('caps');

const places = [
  { n: '罗马城', lon: 12.488, lat: 41.889, u0: 0, u1: 35.4 },
  { n: '柯林门', lon: 12.502, lat: 41.911, u0: 0, u1: 35.4 },
  { n: '台伯河', lon: 12.466, lat: 41.868, u0: 0, u1: 35.4 },
  { n: '战神广场', lon: 12.476, lat: 41.899, u0: 23.0, u1: 35.4 },
  { n: '普莱奈斯泰（小马略被围）', lon: 12.892, lat: 41.840, u0: 0, u1: 12.0 }
];
for (const p of places) {
  p.v = P(p.lon, p.lat, 0.008);
  p.el = document.createElement('div'); p.el.className = 'lab'; p.el.textContent = p.n;
  labDiv.appendChild(p.el);
}

const badges = [
  { txt: '左翼被冲垮 · 守军落闸锁死城门', cls: 'red', lon: 12.468, lat: 41.918, u0: 2.2, u1: 9.8 },
  { txt: '苏拉死守柯林门 · 仅存一线微光', cls: 'gold', lon: 12.502, lat: 41.918, u0: 9.9, u1: 12.5 },
  { txt: '右翼克拉苏子夜大捷 · 全线反杀', cls: 'gold', lon: 12.575, lat: 41.955, u0: 13.4, u1: 22.8 },
  { txt: '六千战俘墙外处决 · 元老院震栗', cls: 'red', lon: 12.476, lat: 41.908, u0: 24.4, u1: 34.6 },
];
for (const b of badges) {
  b.v = P(b.lon, b.lat, 0.015);
  b.el = document.createElement('div'); b.el.className = `badge ${b.cls}`; b.el.textContent = b.txt;
  labDiv.appendChild(b.el);
}

function mkPin(name, img, loc, enemy) {
  const d = document.createElement('div');
  d.className = 'pin' + (enemy ? ' enemy' : '');
  d.innerHTML = `<div class="pname">${name}</div><div class="ring"><img src="img/${img}_pin.jpg"><div class="ploc">${loc}</div></div><div class="tip"></div>`;
  pinsDiv.appendChild(d);
  return d;
}
const pinSulla = mkPin('苏 拉', 'sulla_old', '柯林门', false);
const pinTele = mkPin('泰莱西努斯', 'telesinus', '萨莫奈军', true);

const CAPS = [
  { u0: 0.4, u1: 8.8, yr: '前 82 年 11 月 1 日 夜', big: '左翼溃败 · 命悬柯林门', cls: 'red' },
  { u0: 12.6, u1: 22.0, yr: '子 夜 绝 地 翻 盘', big: '跃马冲阵 · 克拉苏破敌', cls: 'gold' },
  { u0: 24.2, u1: 34.4, yr: '血 色 黎 明', big: '六千战俘倒在元老院墙外', cls: '' }
];
for (const c of CAPS) {
  const d = document.createElement('div'); d.className = 'cap';
  d.innerHTML = `<div class="yr">${c.yr}</div><br><div class="big ${c.cls}">${c.big}</div>`;
  capsDiv.appendChild(d); c.el = d;
}

// Camera keys in local u = [0..35.4]: [u, lon, lat, logDist, elev, az]
const CK = [
  [0.0,  12.56, 41.93, Math.log(0.95), 48, -10],
  [4.8,  12.50, 41.908, Math.log(0.46), 54, -4],
  [9.8,  12.501, 41.909, Math.log(0.34), 58, 4],
  [12.5, 12.501, 41.909, Math.log(0.32), 60, 6],
  [16.5, 12.54, 41.93, Math.log(0.58), 52, 10],
  [23.5, 12.49, 41.898, Math.log(0.48), 55, 2],
  [31.0, 12.49, 41.895, Math.log(0.68), 58, -4],
  [35.4, 12.50, 41.90, Math.log(0.82), 60, -6]
];

const GOLD_K = [[0, 0.11], [4.5, 0.055], [9.5, 0.024], [12.45, 0.021], [12.8, 0.06], [17.5, 0.34], [24.0, 0.48], [35.4, 0.52]];
const RED_K  = [[0, 0.18], [5.2, 0.32], [12.4, 0.34], [17.8, 0.06], [22.0, 0.0], [35.4, 0.0]];

window.renderFrame = function (t) {
  if (t < T0 || t >= T1) return false;
  const u = t - T0; // 0 .. 35.4

  const tm = terrainMat.uniforms;
  tm.uTime.value = u;
  tm.uGoldR.value = keyed(GOLD_K, u);
  tm.uRedR.value = keyed(RED_K, u);
  tm.uNight.value = sst(1.2, 6.5, u) * (1 - sst(22.5, 27.5, u)) * 0.82;
  tm.uDawn.value = sst(22.5, 26.5, u) * (1 - sst(32.5, 35.4, u));
  tm.uDawnX.value = 13.5 - Math.max(0, u - 22.0) * 0.16;
  tm.uDesat.value = sst(9.6, 10.4, u) * (1 - sst(12.5, 13.2, u)) * 0.72 + sst(25.0, 29.0, u) * 0.45;

  const [lon, lat, ld, el, az] = hermiteKeys(CK, u);
  const dist = Math.exp(ld);
  const tgt = new THREE.Vector3(wx(lon), heightAt(lon, lat) * 0.6, wz(lat));
  const e = el * Math.PI / 180, a = az * Math.PI / 180;
  camera.position.set(tgt.x + dist * Math.cos(e) * Math.sin(a), tgt.y + dist * Math.sin(e), tgt.z + dist * Math.cos(e) * Math.cos(a));

  let shk = 0;
  for (const [u0, amp] of [[4.2, 0.45], [12.55, 0.75], [24.3, 0.35]]) {
    if (u > u0) shk += amp * Math.exp(-(u - u0) * 4.5);
  }
  camera.position.x += Math.sin(u * 67) * shk * dist * 0.015;
  camera.position.y += Math.cos(u * 53) * shk * dist * 0.015;
  camera.lookAt(tgt); camera.updateMatrixWorld();
  camera.near = dist * 0.04; camera.far = dist * 12 + 10; camera.updateProjectionMatrix();

  bokeh.uniforms.focus.value = dist;
  bokeh.uniforms.aperture.value = 0.0022;
  arrows.forEach(ar => ar.update(u));

  // Beacons & fire
  const flick = 0.72 + 0.28 * Math.sin(u * 17);
  spCollina.scale.setScalar((u > 9.6 && u < 12.6 ? 0.032 : 0.052) * flick);
  spCollina.material.opacity = 0.92;
  const fireVis = sst(1.8, 3.2, u) * (1 - sst(15.0, 18.5, u));
  spLeft.material.opacity = fireVis * 0.85;
  for (let i = 0; i < NF; i++) {
    const r1 = Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1);
    const r2 = Math.sin(i * 78.233) * 1234.5 % 1;
    const r3 = Math.sin(i * 3.17) * 999.1 % 1;
    const age = (r1 + u * 0.85) % 1;
    const baseP = P(LEFT_WING[0], LEFT_WING[1], 0.004);
    fpos[i * 3] = baseP.x + r2 * 0.018 + Math.sin(u * 3 + i) * 0.004 * age;
    fpos[i * 3 + 1] = baseP.y + age * 0.045;
    fpos[i * 3 + 2] = baseP.z + r3 * 0.018;
    fpa[i] = (1 - age) * fireVis;
  }
  fg.attributes.position.needsUpdate = true; fg.attributes.pa.needsUpdate = true;
  firePts.visible = fireVis > 0.01;

  // Shockwaves at u = 12.55 (347.55s)
  const setRing = (uStart, dur, maxS, mesh) => {
    const p = clamp((u - uStart) / dur, 0, 1);
    mesh.visible = u > uStart && p < 1;
    const cp = P(COLLINA[0], COLLINA[1], 0.008);
    mesh.position.copy(cp);
    const s = 0.02 + maxS * (1 - Math.pow(1 - p, 3));
    mesh.scale.set(s, s, 1);
    mesh.material.uniforms.a.value = 1 - p;
  };
  setRing(12.52, 1.6, 0.45, ring1);
  setRing(12.68, 2.2, 0.72, ring2);

  // Project 3D -> 2D screen with strict anti-overlap boxes
  const proj = v => { const q = v.clone().project(camera); return [(q.x * 0.5 + 0.5) * W, (-q.y * 0.5 + 0.5) * H, q.z]; };
  const occupied = [[0, 930, 1920, 1080]];
  const addBox = (x0, y0, x1, y1) => occupied.push([x0, y0, x1, y1]);
  const overlaps = (x0, y0, x1, y1) => occupied.some(b => !(x1 < b[0] || x0 > b[2] || y1 < b[1] || y0 > b[3]));

  for (const c of CAPS) {
    const op = sst(c.u0, c.u0 + 0.5, u) * (1 - sst(c.u1 - 0.6, c.u1, u));
    c.el.style.opacity = op;
    c.el.style.transform = `translateY(${(1 - sst(c.u0, c.u0 + 0.6, u)) * 14}px)`;
    if (op > 0.05) addBox(380, 40, 1540, 235);
  }

  // Hero pins first (with clean horizontal separation)
  {
    const [sx0, sy0] = proj(P(COLLINA[0], COLLINA[1], 0.012));
    const tLon = keyed([[0, 12.62], [4.8, 12.522], [12.5, 12.520], [17.5, 12.65]], u);
    const tLat = keyed([[0, 41.99], [4.8, 41.924], [12.5, 41.922], [17.5, 42.02]], u);
    const [tx0, ty0] = proj(P(tLon, tLat, 0.012));

    let sx = clamp(sx0 - 52, 120, 1800), sy = clamp(sy0 - 6, 290, 895);
    let tx = clamp(tx0 + 62, 120, 1800), ty = clamp(ty0 - 6, 290, 895);
    const teleOp = sst(0.2, 0.9, u) * (1 - sst(16.8, 18.2, u));
    if (teleOp > 0.05 && Math.abs(tx - sx) < 118 && Math.abs(ty - sy) < 125) {
      const mid = (sx + tx) * 0.5;
      sx = mid - 64; tx = mid + 64;
    }
    const sullaOp = (1 - sst(34.4, 35.2, u)) * 0.96;
    pinSulla.style.left = sx + 'px'; pinSulla.style.top = sy + 'px'; pinSulla.style.opacity = String(sullaOp);
    if (sullaOp > 0.05) addBox(sx - 52, sy - 126, sx + 52, sy + 10);

    pinTele.style.left = tx + 'px'; pinTele.style.top = ty + 'px'; pinTele.style.opacity = String(teleOp);
    if (teleOp > 0.05) addBox(tx - 58, ty - 126, tx + 58, ty + 10);
  }

  for (const b of badges) {
    let [bx, by] = proj(b.v);
    const op = sst(b.u0, b.u0 + 0.45, u) * (1 - sst(b.u1 - 0.45, b.u1, u));
    if (op <= 0.01) { b.el.style.opacity = '0'; continue; }
    const hw = Math.max(185, b.txt.length * 14);
    bx = clamp(bx, hw + 30, 1920 - hw - 30);
    by = clamp(by - 155, 255, 875);
    for (const dy of [0, -68, 185, -125, 240]) {
      const cy = clamp(by + dy, 250, 880);
      if (!overlaps(bx - hw, cy - 26, bx + hw, cy + 26)) { by = cy; break; }
    }
    b.el.style.left = bx + 'px'; b.el.style.top = by + 'px'; b.el.style.opacity = String(op);
    addBox(bx - hw, by - 26, bx + hw, by + 26);
  }

  for (const p of places) {
    const [x, y, z] = proj(p.v);
    let op = sst(p.u0, p.u0 + 0.6, u) * (1 - sst(p.u1 - 0.6, p.u1, u)) * (z < 1 ? 1 : 0);
    const hw = p.n.length * 13 + 14;
    if (y > 925 || overlaps(x - hw, y - 42, x + hw, y - 4)) op = 0;
    p.el.style.left = x + 'px'; p.el.style.top = (y - 10) + 'px'; p.el.style.opacity = String(op);
    if (op > 0.2) addBox(x - hw, y - 40, x + hw, y - 4);
  }

  // Three heartbeats during 344.93s..347.48s -> u in [9.93..12.48] (beats at u = 10.15, 11.05, 11.92)
  let beat = 0;
  for (const hb of [10.15, 11.05, 11.92]) {
    beat += Math.exp(-Math.pow((u - hb) / 0.14, 2)) + 0.65 * Math.exp(-Math.pow((u - (hb + 0.24)) / 0.14, 2));
  }
  grade.uniforms.uBeat.value = clamp(beat, 0, 1.2);
  grade.uniforms.uTime.value = t;

  const fl = (u < 0.25 ? (1 - u / 0.25) * 0.45 : 0) + (u > 12.50 ? Math.exp(-(u - 12.50) * 5.5) * 0.68 : 0);
  document.getElementById('flash').style.opacity = clamp(fl, 0, 1);
  document.getElementById('black').style.opacity = sst(34.7, 35.4, u) * 0.85;

  composer.render();
  return true;
};

window.READY = true;
