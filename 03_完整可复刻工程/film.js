import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const W = 1920, H = 1080;
const LON0 = -9.0, LON1 = 37.0, LAT0 = 29.0, LAT1 = 50.0;
const HW = 2304, HH = 1052, HS = 1.18;
const CLON = 14.0, CLAT = 39.5;
const wx = lon => lon - CLON, wz = lat => CLAT - lat;

// Active map windows in global seconds:
// M1: 15.0..78.4 | M2: 96.8..217.5 | M3: 239.6..261.8 | M4: 276.6..328.2 | M5: 390.0..437.0
const MAP_WINDOWS = [
  [15.0, 78.4],
  [96.8, 217.5],
  [239.6, 261.8],
  [276.6, 328.2],
  [390.0, 437.0]
];

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function keyedPt(keys, t) {
  if (t <= keys[0][0]) return [keys[0][1], keys[0][2], keys[0][3] || ''];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t <= b[0]) {
      const u = sst(a[0], b[0], t);
      return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, u < 0.55 ? (a[3] || '') : (b[3] || a[3] || '')];
    }
  }
  const last = keys[keys.length - 1];
  return [last[1], last[2], last[3] || ''];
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
    out.push((2 * u3 - 3 * u2 + 1) * k1[j] + (u3 - 2 * u2 + u) * m1 * 0.82 + (-2 * u3 + 3 * u2) * k2[j] + (u3 - u2) * m2 * 0.82);
  }
  return out;
}

const loadImg = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(i); i.src = src; });
const pinImgs = ['sulla_young', 'sulla_old', 'marius', 'jugurtha', 'young_marius', 'telesinus', 'pompey', 'caesar'].map(n => loadImg(`img/${n}_pin.jpg`));
const [imgC, imgH, imgL, r0, r1, r2, r3] = await Promise.all([
  loadImg('assets/color.jpg'),
  loadImg('assets/height.png'),
  loadImg('assets/land.png'),
  loadImg('assets/reg0.png'),
  loadImg('assets/reg1.png'),
  loadImg('assets/reg2.png'),
  loadImg('assets/reg3.png'),
  ...pinImgs
]);
const REG = await (await fetch('assets/regions.json')).json();

const cv = document.createElement('canvas'); cv.width = HW; cv.height = HH;
const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(imgH, 0, 0);
const hdat = cx.getImageData(0, 0, HW, HH).data;
function heightAt(lon, lat) {
  const x = clamp(Math.round((lon - LON0) / (LON1 - LON0) * (HW - 1)), 0, HW - 1);
  const y = clamp(Math.round((LAT1 - lat) / (LAT1 - LAT0) * (HH - 1)), 0, HH - 1);
  let m = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const k = (clamp(y + dy, 0, HH - 1) * HW + clamp(x + dx, 0, HW - 1)) * 4;
      m = Math.max(m, (hdat[k] * 256 + hdat[k + 1]) / 65535);
    }
  }
  return m * HS;
}
const P = (lon, lat, lift = 0.04) => new THREE.Vector3(wx(lon), heightAt(lon, lat) + lift, wz(lat));

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false); renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.96;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x04060a);
const camera = new THREE.PerspectiveCamera(30, W / H, 0.05, 420);

const tex = (img, srgb, nearest) => {
  const t = new THREE.Texture(img);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (nearest) { t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  else { t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; }
  t.needsUpdate = true; return t;
};

// Key Ancient Cities
const CITY = {
  rome:       [12.49, 41.89],
  campania:   [14.05, 40.84],
  nola:       [14.53, 40.92],
  corfinium:  [13.88, 42.12],
  praeneste:  [12.89, 41.84],
  brundisium: [17.94, 40.63],
  rubicon:    [12.40, 44.09],
  vercellae:  [8.42,  45.32],
  aquae:      [5.45,  43.53],
  arausio:    [4.81,  44.14],
  utica:      [10.18, 37.06],
  carthage:   [10.32, 36.85],
  capsa:      [8.78,  34.42],
  cirta:      [6.61,  36.37],
  bocchus:    [1.80,  34.90],
  athens:     [23.73, 37.98],
  chaeronea:  [22.86, 38.50],
  ephesus:    [27.34, 37.94],
  pontus:     [35.15, 41.20],
  north_rhine:[7.50,  49.50]
};

// Faction Tints
const C = {
  roman:    [1.92, 0.16, 0.11], // Roman Republican Crimson
  gold:     [2.35, 1.38, 0.30], // Sulla's Golden Imperium
  ochre:    [1.72, 0.96, 0.28], // Numidia
  bronze:   [1.15, 0.85, 0.52], // Mauretania
  iron:     [0.52, 0.85, 1.38], // Germanic Cimbri/Teutones Frost-Iron
  amber:    [2.45, 0.85, 0.15], // Social War "Italia" Rebels
  purple:   [1.55, 0.32, 2.05], // Mithridates VI of Pontus
  dark_red: [1.52, 0.08, 0.09], // Marian-Cinnan Blood Regime
  imperial: [2.22, 1.05, 0.26], // Pax Sullana Restored Dominion
  neutral:  [-1, -1, -1]
};

// Territory Ink/Tide Events: [regionId, colorName, originLonLat, t0, t1]
const EV = [
  [0,  'roman',    CITY.rome,       -20,   -19],    // Roman Republic West at open
  [1,  'ochre',    CITY.cirta,       39.5,  43.5],  // Jugurtha's Numidia flares up
  [1,  'roman',    CITY.utica,       51.5,  64.5],  // Marius & Sulla conquer Numidia
  [2,  'bronze',   CITY.bocchus,     68.8,  73.2],  // Mauretania enters stage
  [2,  'neutral',  CITY.bocchus,     96.5,  98.2],  // Clear Mauretania focus
  [3,  'iron',     CITY.north_rhine, 98.4, 106.8],  // Germanic Cimbri & Teutones surge south
  [3,  'neutral',  CITY.aquae,      134.0, 146.8],  // Marius & Sulla destroy Germanic tide
  [4,  'gold',     CITY.vercellae,  142.2, 148.0],  // Vercellae victory across Po Valley
  [4,  'roman',    CITY.rome,       152.5, 156.5],  // Po Valley reintegrated into Republic
  [5,  'amber',    CITY.corfinium,  168.4, 174.2],  // Social War! Italia fractures the peninsula!
  [6,  'gold',     CITY.nola,       198.2, 208.5],  // Sulla's Southern campaign sweeps Campania/Samnium
  [5,  'roman',    CITY.rome,       205.5, 212.5],  // Italian Peninsula pacified
  [7,  'purple',   CITY.pontus,     209.5, 216.5],  // Mithridates VI engulfs Asia Minor & Greece
  [10, 'gold',     CITY.nola,       240.5, 249.8],  // First March on Rome: Sulla's legions take Italy!
  [7,  'neutral',  CITY.chaeronea,  277.5, 285.8],  // Sulla shatters Pontic army in Greece
  [9,  'gold',     CITY.athens,     278.5, 286.8],  // Sulla reconquers Greece & Western Asia Minor
  [10, 'neutral',  CITY.rome,       287.2, 289.2],
  [8,  'dark_red', CITY.rome,       287.8, 294.8],  // Marius & Cinna seize Italy & Western provinces
  [10, 'gold',     CITY.brundisium, 308.6, 323.8],  // Sulla lands at Brundisium & marches north to Praeneste!
  [8,  'neutral',  CITY.rome,       389.0, 390.2],
  [11, 'imperial', CITY.rome,       390.4, 401.5],  // Sulla's Dictatorship unifies entire Mediterranean
  [11, 'neutral',  CITY.rome,       427.5, 436.6],  // Twilight drain: Republic fades into history
];

const MAXE = EV.length;
EV.forEach(e => {
  let m = 0;
  for (const p of REG[e[0]]) m = Math.max(m, Math.hypot(p[0] - e[2][0], p[1] - e[2][1]));
  e.maxD = m + 2.6;
});

const NOISE = `
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vnoise(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return s;}
`;

const terrainMat = new THREE.ShaderMaterial({
  uniforms: {
    tColor: { value: tex(imgC, true, false) },
    tHeight: { value: tex(imgH, false, true) },
    tLand: { value: tex(imgL, false, false) },
    tR0: { value: tex(r0, false, false) },
    tR1: { value: tex(r1, false, false) },
    tR2: { value: tex(r2, false, false) },
    tR3: { value: tex(r3, false, false) },
    uTime: { value: 0 },
    eA: { value: Array.from({ length: MAXE }, () => new THREE.Vector4()) },
    eB: { value: Array.from({ length: MAXE }, () => new THREE.Vector4()) },
    uWarm: { value: 0 },
    uDesat: { value: 0 },
    uDark: { value: 0 }
  },
  vertexShader: `
    uniform sampler2D tHeight; varying vec2 vUv; varying vec3 vW;
    void main(){
      vUv = uv;
      ivec2 ip = ivec2(round(uv.x * ${HW - 1}.), round((1. - uv.y) * ${HH - 1}.));
      vec4 h = texelFetch(tHeight, ip, 0);
      float hh = (h.r * 255. * 256. + h.g * 255.) / 65535.;
      vec3 p = position; p.z = hh * ${HS.toFixed(3)};
      vec4 w = modelMatrix * vec4(p, 1.); vW = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: `
    uniform sampler2D tColor, tLand, tR0, tR1, tR2, tR3;
    uniform float uTime, uWarm, uDesat, uDark;
    uniform vec4 eA[${MAXE}]; uniform vec4 eB[${MAXE}];
    varying vec2 vUv; varying vec3 vW;
    ${NOISE}
    void main(){
      vec3 base = texture2D(tColor, vUv).rgb * 0.80;
      float land = smoothstep(0.35, 0.65, texture2D(tLand, vUv).r);
      vec2 p = vec2(${LON0.toFixed(1)} + vUv.x * ${(LON1 - LON0).toFixed(1)}, ${LAT0.toFixed(1)} + vUv.y * ${(LAT1 - LAT0).toFixed(1)});
      float t = uTime;
      vec2 wp = p * 0.55 + vec2(fbm(p * 0.7 + t * 0.045), fbm(p * 0.7 - t * 0.038 + 5.0)) * 1.55;
      float n1 = fbm(wp), n2 = fbm(p * 2.2 + vec2(t * 0.07, 0.0)), n3 = fbm(p * 6.0 + 3.0), n4 = fbm(p * 26.0 + 7.0);

      vec3 a = texture2D(tR0, vUv).rgb, b = texture2D(tR1, vUv).rgb, c3 = texture2D(tR2, vUv).rgb, d = texture2D(tR3, vUv).rgb;
      float reg[12];
      reg[0]=a.r; reg[1]=a.g; reg[2]=a.b;
      reg[3]=b.r; reg[4]=b.g; reg[5]=b.b;
      reg[6]=c3.r; reg[7]=c3.g; reg[8]=c3.b;
      reg[9]=d.r; reg[10]=d.g; reg[11]=d.b;

      vec3 terr = vec3(1.0); float own = 0.0; vec3 glow = vec3(0.0);
      for(int i = 0; i < ${MAXE}; i++){
        vec4 A = eA[i], B = eB[i];
        if(A.w <= 0.0) continue;
        float r = reg[int(B.w)];
        if(r < 0.01) continue;
        float dist = length(p - A.xy) + (n1 - 0.5) * 2.1 + (n2 - 0.5) * 0.65;
        float R = A.w * A.z;
        float cov = (A.w >= 1.0 ? 1.0 : smoothstep(-0.22, 0.22, R - dist)) * smoothstep(0.25, 0.62, r);
        bool neu = B.x < 0.0;
        terr = mix(terr, neu ? terr : B.rgb, cov);
        own  = mix(own,  neu ? 0.0  : 1.0,   cov);
        if(A.w < 1.0){
          vec3 gc = neu ? vec3(0.95, 0.88, 0.78) : B.rgb;
          glow += normalize(gc + 0.001) * 1.85 * exp(-pow((R - dist) / 0.20, 2.0)) * smoothstep(0.25, 0.62, r) * (0.5 + 0.6 * n2);
        }
      }

      float lum = dot(base, vec3(0.3, 0.59, 0.11));
      vec3 neutralC = mix(vec3(lum), base, 0.62) * 0.58;
      float tx = 0.83 + 0.34 * (n3 - 0.5) + 0.24 * (n2 - 0.5) + 0.28 * (n4 - 0.5);
      vec3 ownC = mix(base * 0.54, lum * terr * tx + 0.03 * terr * 0.5, 0.84);
      vec3 c = mix(base, mix(neutralC, ownC, own), land);
      c += glow * land;

      // Animated Mediterranean waves + Fresnel + specular sun glint
      if(land < 0.999){
        vec3 V = normalize(cameraPosition - vW);
        vec2 q = p * 1.25; float e = 0.08; vec2 tt = vec2(t * 0.22, t * 0.09);
        float h0 = fbm(q + tt), hx = fbm(q + vec2(e, 0.0) + tt), hy = fbm(q + vec2(0.0, e) + tt);
        vec3 N = normalize(vec3(-(hx - h0) / e * 0.18, 1.0, -(hy - h0) / e * 0.18));
        vec3 S = normalize(vec3(-0.48, 0.56, -0.74));
        float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
        float spec = pow(max(dot(reflect(-S, N), V), 0.0), 58.0);
        vec3 sea = base * 0.92 + vec3(0.10, 0.22, 0.38) * fres * 0.58 + vec3(1.2, 1.05, 0.85) * spec * 0.34 + vec3(0.02, 0.05, 0.09) * (h0 - 0.5);
        c = mix(sea, c, land);
      }

      c *= mix(vec3(1.0), vec3(1.22, 0.86, 0.58), uWarm);
      float l2 = dot(c, vec3(0.3, 0.59, 0.11));
      c = mix(c, vec3(l2) * vec3(0.86, 0.91, 1.05), uDesat);
      c *= 1.0 - uDark;
      float bx = min(vUv.x, 1.0 - vUv.x) * 46.0, by = min(vUv.y, 1.0 - vUv.y) * 21.0;
      c *= smoothstep(0.0, 2.0, min(bx, by));
      gl_FragColor = vec4(c, 1.0);
    }`
});

const terrain = new THREE.Mesh(new THREE.PlaneGeometry(LON1 - LON0, LAT1 - LAT0, HW / 2 - 1, HH / 2 - 1), terrainMat);
terrain.rotation.x = -Math.PI / 2;
terrain.position.x = (LON0 + LON1) / 2 - CLON;
terrain.position.z = CLAT - (LAT0 + LAT1) / 2;
scene.add(terrain);

function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.16, 'rgba(255,255,255,0.82)');
  r.addColorStop(0.42, 'rgba(255,255,255,0.22)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const GT = glowTex();
function sprite(color, scale) {
  const m = new THREE.SpriteMaterial({ map: GT, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, depthTest: false });
  const s = new THREE.Sprite(m); s.scale.set(scale, scale, 1); scene.add(s); return s;
}

// Campaign March Arrows (Catmull-Rom glowing ribbon + head + 150 deterministic trail particles)
const arrowMatProto = {
  vertexShader: `attribute float au; attribute float av; varying float vu; varying float vv; void main(){vu=au;vv=av;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform float prog,alpha,uTime; uniform vec3 col; varying float vu; varying float vv;
    void main(){ if(vu>prog) discard; float edge=1.-abs(vv); float core=smoothstep(0.,0.6,edge);
      float flow=0.55+0.45*smoothstep(.3,1.,fract(vu*18.-uTime*1.6));
      float head=smoothstep(prog-0.25,prog,vu); float tail=smoothstep(0.,0.08,vu);
      gl_FragColor=vec4(col*(0.9+2.2*head)*flow*(0.5+core), alpha*core*tail*(0.45+0.55*head)); }`
};
class Arrow {
  constructor(pts, color, t0, t1, width = 0.18, hold = 2.8) {
    this.t0 = t0; this.t1 = t1; this.hold = hold; this.color = new THREE.Color(color);
    this.curve = new THREE.CatmullRomCurve3(pts.map(p => P(p[0], p[1], 0.06)), false, 'centripetal');
    const N = 200, pos = [], au = [], av = [], idx = [];
    const sp = this.curve.getSpacedPoints(N);
    for (let i = 0; i <= N; i++) {
      const a = sp[i], tg = this.curve.getTangentAt(i / N);
      const nrm = new THREE.Vector3(-tg.z, 0, tg.x).normalize();
      const taper = width * (0.35 + 0.65 * Math.min(1, i / N * 3));
      for (const s of [-1, 1]) {
        const q = a.clone().addScaledVector(nrm, s * taper);
        q.y = Math.max(q.y, heightAt(q.x + CLON, CLAT - q.z) + 0.05);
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
    const hs = new THREE.Shape(); hs.moveTo(0, width * 2.1); hs.lineTo(-width * 1.35, -width * 0.45); hs.lineTo(0, 0); hs.lineTo(width * 1.35, -width * 0.45); hs.lineTo(0, width * 2.1);
    const hg = new THREE.ShapeGeometry(hs); hg.rotateX(-Math.PI / 2);
    this.head = new THREE.Mesh(hg, new THREE.MeshBasicMaterial({ color: this.color.clone().multiplyScalar(1.75), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    scene.add(this.head);
    this.headGlow = sprite(this.color.clone().multiplyScalar(1.35), width * 5.2);
    this.NP = 140;
    const pg = new THREE.BufferGeometry(); this.pp = new Float32Array(this.NP * 3); this.pa = new Float32Array(this.NP);
    pg.setAttribute('position', new THREE.BufferAttribute(this.pp, 3)); pg.setAttribute('pa', new THREE.BufferAttribute(this.pa, 1));
    this.pmat = new THREE.ShaderMaterial({
      uniforms: { col: { value: this.color }, sz: { value: width * 52 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float pa; varying float va; uniform float sz; void main(){ va=pa; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=sz*(0.4+pa)*(16./-mv.z); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform vec3 col; varying float va; void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(col*(1.5+2.*va), smoothstep(.5,0.,d)*va); }`
    });
    this.pts = new THREE.Points(pg, this.pmat); this.pts.frustumCulled = false; scene.add(this.pts);
    this.width = width;
  }
  update(t) {
    const prog = clamp((t - this.t0) / (this.t1 - this.t0), 0, 1);
    const pe = 1 - Math.pow(1 - prog, 2.2);
    const fade = sst(this.t0 - 0.25, this.t0 + 0.25, t) * (1 - sst(this.t1 + this.hold, this.t1 + this.hold + 1.6, t));
    this.mat.uniforms.prog.value = pe; this.mat.uniforms.alpha.value = fade; this.mat.uniforms.uTime.value = t;
    const vis = fade > 0.002;
    this.mesh.visible = this.head.visible = this.pts.visible = this.headGlow.visible = vis;
    if (!vis) return;
    const u = clamp(pe, 0.002, 0.998);
    const hp = this.curve.getPointAt(u), tg = this.curve.getTangentAt(u);
    this.head.position.copy(hp); this.head.position.y += 0.015;
    this.head.rotation.set(0, Math.atan2(-tg.x, -tg.z) + Math.PI, 0);
    this.head.material.opacity = fade;
    this.headGlow.position.copy(hp); this.headGlow.material.opacity = fade * (0.78 + 0.22 * Math.sin(t * 18));
    for (let i = 0; i < this.NP; i++) {
      const r1 = Math.sin(i * 12.9898) * 43758.5453 % 1, r2 = Math.sin(i * 78.233) * 12345.678 % 1, r3 = Math.sin(i * 39.42) * 9876.54 % 1;
      const age = ((i / this.NP) + t * 0.85 + Math.abs(r1)) % 1;
      const uu = clamp(u - age * 0.22, 0, 1);
      const q = this.curve.getPointAt(uu);
      const spread = this.width * (0.4 + age * 2.8);
      this.pp[i * 3] = q.x + r2 * spread; this.pp[i * 3 + 1] = q.y + 0.02 + age * 0.22 * Math.abs(r3); this.pp[i * 3 + 2] = q.z + r3 * spread;
      this.pa[i] = (1 - age) * fade * (prog < 1 ? 1 : 1 - sst(this.t1, this.t1 + this.hold, t));
    }
    this.pts.geometry.attributes.position.needsUpdate = true; this.pts.geometry.attributes.pa.needsUpdate = true;
  }
}

const GOLD = 0xffbc38, RED = 0xf22e1c, IRON = 0x74b0ff, AMBER = 0xff9224, PURPLE = 0xc84bff;
const arrows = [
  // Act I: Jugurthine War
  new Arrow([[6.61,36.37],[8.2,35.6],[9.2,35.9],[7.4,34.8]], AMBER, 41.5, 48.0, 0.14, 2.0),                     // Jugurtha guerrilla raids
  new Arrow([[12.49,41.89],[11.6,39.4],[10.18,37.06],[8.78,34.42],[6.61,36.37]], RED, 51.0, 60.5, 0.17, 6.0),     // Marius & Sulla invade Numidia
  new Arrow([[6.61,36.37],[4.5,35.8],[1.80,34.90]], AMBER, 68.8, 72.8, 0.12, 4.5),                                // Jugurtha flees to Mauretania
  new Arrow([[6.61,36.37],[4.2,35.5],[1.80,34.90]], GOLD, 71.8, 77.5, 0.16, 2.0),                                 // Sulla's daring desert ride to Bocchus!

  // Act II: Cimbri & Teutones War
  new Arrow([[8.2,49.8],[6.2,47.2],[4.81,44.14]], IRON, 99.0, 107.2, 0.24, 6.5),                                  // Germanic horde smashes Arausio
  new Arrow([[11.5,48.8],[11.2,46.8],[9.5,45.6]], IRON, 101.5, 109.5, 0.20, 6.5),                                 // Cimbri cross Alpine passes
  new Arrow([[12.49,41.89],[9.2,43.6],[5.45,43.53]], RED, 133.5, 139.2, 0.16, 4.0),                               // Marius destroys Teutones at Aquae Sextiae
  new Arrow([[11.0,44.4],[9.6,45.0],[8.42,45.32]], GOLD, 141.5, 147.8, 0.19, 5.5),                                // Sulla & Catulus crush Cimbri at Vercellae!

  // Act III: Social War (Roman North-South Civil War)
  new Arrow([[13.88,42.12],[13.5,42.8]], AMBER, 172.0, 178.0, 0.12, 8.0),                                         // Rebel northern thrust
  new Arrow([[14.47,41.48],[14.2,40.9]], AMBER, 173.0, 179.0, 0.12, 8.0),                                         // Rebel southern thrust
  new Arrow([[12.49,41.89],[13.6,41.3],[14.53,40.92],[14.47,41.48],[15.6,41.1]], GOLD, 198.0, 208.8, 0.16, 6.0),  // Sulla's blazing southern sweep!

  // Act IV: First March on Rome + Flight of Marius + Eastern Campaign
  new Arrow([[14.53,40.92],[13.6,41.38],[12.49,41.89]], GOLD, 240.0, 248.8, 0.18, 10.0),                          // SULLA'S SIX LEGIONS MARCH ON ROME!
  new Arrow([[12.28,41.75],[11.2,39.5],[10.32,36.85]], RED, 252.5, 260.8, 0.13, 3.0),                             // Old Marius flees by sea to Carthage ruins
  new Arrow([[17.94,40.63],[20.8,39.2],[23.73,37.98],[22.86,38.50],[26.8,38.4]], GOLD, 276.8, 286.2, 0.19, 4.0),  // Sulla conquers Athens & Chaeronea
  new Arrow([[10.32,36.85],[11.2,39.8],[12.49,41.89]], RED, 287.6, 293.8, 0.15, 5.0),                             // Marius returns to bloodbath Rome

  // Act V: Sulla's Return to Italy & March on Praeneste / Colline Gate
  new Arrow([[23.73,37.98],[20.2,39.6],[17.94,40.63],[15.6,40.9],[14.25,41.08],[12.89,41.84]], GOLD, 308.4, 321.5, 0.20, 6.0), // Sulla lands at Brundisium -> Praeneste
  new Arrow([[13.52,43.18],[14.4,42.1],[15.2,41.2]], GOLD, 311.5, 318.2, 0.13, 5.0),                              // Young Pompey brings 3 legions
  new Arrow([[14.55,41.45],[13.8,42.0],[12.9,42.1],[12.50,41.91]], RED, 324.2, 328.0, 0.15, 2.0),                 // Samnites bypass toward Porta Collina!
];

// Shockwave rings + Rome burning fire particles (for Act IV March on Rome & Arausio & Social War fracture)
const ringMat = new THREE.ShaderMaterial({
  uniforms: { a: { value: 0 }, col: { value: new THREE.Color(3.0, 1.9, 0.65) } },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: `varying vec2 vU; void main(){vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform float a; uniform vec3 col; varying vec2 vU; void main(){float r=length(vU-.5)*2.; float ring=exp(-pow((r-0.9)/0.055,2.))+0.25*exp(-pow((r-0.74)/0.12,2.)); gl_FragColor=vec4(col*ring, ring*a);}`
});
const shock1 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ringMat); shock1.rotation.x = -Math.PI / 2; scene.add(shock1);

const SHOCK_EVENTS = [
  [106.8, CITY.arausio,   6.5, new THREE.Color(1.4, 2.0, 3.0)], // Arausio disaster
  [145.0, CITY.vercellae, 6.0, new THREE.Color(3.0, 2.0, 0.6)], // Vercellae triumph
  [168.6, CITY.corfinium, 5.5, new THREE.Color(3.0, 1.2, 0.3)], // Social War fracture
  [248.5, CITY.rome,      5.0, new THREE.Color(3.2, 1.4, 0.3)], // First March on Rome!
  [283.5, CITY.chaeronea, 6.0, new THREE.Color(3.0, 2.1, 0.6)], // Chaeronea victory
  [412.5, CITY.rome,      5.5, new THREE.Color(2.8, 1.7, 0.5)], // Sulla's State Funeral pyre
];

// Ambient golden dust motes over Mediterranean
const ND = 420;
const dg = new THREE.BufferGeometry(); const dpos = new Float32Array(ND * 3);
let dSeed = 9001;
for (let i = 0; i < ND; i++) {
  const rnd = () => { dSeed = (dSeed * 16807) % 2147483647; return dSeed / 2147483647; };
  dpos[i * 3] = (rnd() - 0.5) * 48; dpos[i * 3 + 1] = rnd() * 6 + 0.4; dpos[i * 3 + 2] = (rnd() - 0.5) * 24;
}
dg.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
const dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: new THREE.Color(1.0, 0.86, 0.62), size: 0.045, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }));
scene.add(dust);

// Postprocessing stack
const composer = new EffectComposer(renderer); composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
const bokeh = new BokehPass(scene, camera, { focus: 18, aperture: 0.0022, maxblur: 0.0062 }); composer.addPass(bokeh);
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.52, 0.5, 0.90); composer.addPass(bloom);
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVig: { value: 1 } },
  vertexShader: `varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uVig; varying vec2 vUv;
    float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
    void main(){
      vec2 c = vUv - 0.5; float r = length(c * vec2(1.0, 0.62));
      vec2 off = c * 0.0022 * r * 2.0;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= mix(1.0, smoothstep(0.96, 0.18, r), 0.82 * uVig);
      col = mix(col, col * vec3(1.05, 1.0, 0.93), 0.45);
      float g = h(vUv * vec2(1920., 1080.) + fract(uTime * 7.31) * 100.) - 0.5;
      col += g * 0.048 * (0.4 + 0.6 * (1.0 - dot(col, vec3(0.33))));
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`
});
composer.addPass(grade);
composer.addPass(new OutputPass());

// ---------- DOM Overlays: Cities, Faction Regions, Hero Pins, Tactical Badges, Chapter Headers ----------
const labDiv = document.getElementById('labels');
const pinsDiv = document.getElementById('pins');
const badgesDiv = document.getElementById('badges');
const capsDiv = document.getElementById('caps');

const CITIES = [
  { n: '罗马', lon: 12.49, lat: 41.89, wins: [[15, 437]] },
  { n: '迦太基 / 乌蒂卡', lon: 10.22, lat: 36.92, wins: [[38, 78.4], [248, 261.8], [287, 296]] },
  { n: '基尔塔', lon: 6.61, lat: 36.37, wins: [[40, 78.4]] },
  { n: '喀普萨', lon: 8.78, lat: 34.42, wins: [[44, 68]] },
  { n: '阿劳西奥', lon: 4.81, lat: 44.14, wins: [[98, 128]] },
  { n: '艾克斯（水城）', lon: 5.45, lat: 43.53, wins: [[128, 146]] },
  { n: '韦尔切利', lon: 8.42, lat: 45.32, wins: [[138, 157]] },
  { n: '科尔菲尼乌姆（意大利都城）', lon: 13.88, lat: 42.12, wins: [[166, 206]] },
  { n: '诺拉', lon: 14.53, lat: 40.92, wins: [[194, 217.5], [239.6, 252]] },
  { n: '雅典', lon: 23.73, lat: 37.98, wins: [[276.6, 289]] },
  { n: '喀罗尼亚', lon: 22.86, lat: 38.50, wins: [[277.5, 288]] },
  { n: '布林迪西', lon: 17.94, lat: 40.63, wins: [[305, 324]] },
  { n: '普莱奈斯泰', lon: 12.89, lat: 41.84, wins: [[316, 328.2]] },
  { n: '坎帕尼亚庄园', lon: 14.05, lat: 40.84, wins: [[400, 424]] },
  { n: '卢比孔河', lon: 12.40, lat: 44.09, wins: [[428, 437]] },
];
for (const c of CITIES) {
  c.p = P(c.lon, c.lat, 0.05);
  c.el = document.createElement('div'); c.el.className = 'lab'; c.el.textContent = c.n;
  labDiv.appendChild(c.el);
  c.dot = sprite(new THREE.Color(1.7, 1.5, 1.2), 0.30); c.dot.position.copy(c.p);
}

const REG_TITLES = [
  { n: '罗 马 共 和 国', cls: 'red',    lon: 11.5, lat: 42.8, wins: [[16, 39], [116, 133]] },
  { n: '努 米 底 亚',   cls: '',       lon: 5.8,  lat: 34.8, wins: [[40, 66]] },
  { n: '毛 里 塔 尼 亚', cls: '',       lon: -1.5, lat: 33.8, wins: [[68.5, 78.4]] },
  { n: '日耳曼南下狂潮', cls: 'iron',   lon: 7.2,  lat: 47.4, wins: [[99, 138]] },
  { n: '同盟国 · 意大利', cls: '',      lon: 15.0, lat: 41.2, wins: [[169, 204]] },
  { n: '本 都 王 国',   cls: 'purple', lon: 29.5, lat: 39.5, wins: [[210, 217.5], [276.6, 283]] },
  { n: '马略派控制区',  cls: 'red',    lon: 10.8, lat: 43.2, wins: [[290, 316]] },
  { n: '苏拉独裁霸权',  cls: '',       lon: 15.5, lat: 38.2, wins: [[392, 428]] },
];
for (const r of REG_TITLES) {
  r.p = P(r.lon, r.lat, 0.12);
  r.el = document.createElement('div'); r.el.className = `lab region ${r.cls}`; r.el.textContent = r.n;
  labDiv.appendChild(r.el);
}

// Dynamic Metallic Hero Portrait Pins (11月18日.mov style!)
const HEROES = [
  // Act I
  { name: '朱古达', img: 'jugurtha', enemy: true, t0: 40.5, t1: 78.4, path: [[40.5, 6.61, 36.37, '基尔塔'], [46.0, 8.78, 34.42, '沙漠游击'], [58.0, 6.61, 36.37, '败退'], [72.5, 1.80, 34.90, '毛里塔尼亚']] },
  { name: '马 略', img: 'marius', enemy: false, t0: 50.6, t1: 78.4, path: [[50.6, 10.18, 37.06, '乌蒂卡'], [56.5, 8.78, 34.42, '破喀普萨'], [64.0, 6.61, 36.37, '平定东境']] },
  { name: '苏 拉', img: 'sulla_young', enemy: false, t0: 55.5, t1: 78.4, path: [[55.5, 10.18, 37.06, '财务官'], [63.5, 6.90, 36.20, '赢尽军心'], [71.5, 6.61, 36.37, '孤身西进'], [77.5, 1.80, 34.90, '博库斯王帐']] },

  // Act II
  { name: '马 略', img: 'marius', enemy: false, t0: 115.0, t1: 156.8, path: [[115.0, 12.49, 41.89, '募兵军改'], [133.5, 8.5, 43.8, '北上迎敌'], [138.8, 5.45, 43.53, '灭条顿'], [145.5, 7.6, 45.2, '扑空迷途']] },
  { name: '苏 拉', img: 'sulla_young', enemy: false, t0: 134.5, t1: 156.8, path: [[134.5, 6.4, 44.1, '遭排挤'], [139.5, 9.8, 44.8, '转投卡图卢斯'], [146.5, 8.42, 45.32, '韦尔切利死战']] },

  // Act III
  { name: '老马略', img: 'marius', enemy: false, t0: 195.5, t1: 206.0, path: [[195.5, 13.1, 42.6, '北线迟缓'], [205.0, 12.6, 42.3, '称病退隐']] },
  { name: '苏 拉', img: 'sulla_old', enemy: false, t0: 196.5, t1: 217.5, path: [[196.5, 13.8, 41.2, '南线统帅'], [203.5, 14.53, 40.92, '大破诺拉'], [208.5, 14.47, 41.48, '围城草冠'], [214.0, 12.49, 41.89, '当选执政官']] },

  // Act IV (M3 & M4)
  { name: '苏 拉', img: 'sulla_old', enemy: false, t0: 239.6, t1: 261.8, path: [[239.6, 14.53, 40.92, '诺拉六军团'], [248.5, 12.49, 41.89, '火烧罗马']] },
  { name: '老马略', img: 'marius', enemy: true, t0: 249.5, t1: 261.8, path: [[249.5, 12.28, 41.75, '仓皇出逃'], [260.5, 10.32, 36.85, '流亡迦太基']] },

  { name: '苏 拉', img: 'sulla_old', enemy: false, t0: 276.6, t1: 292.0, path: [[276.6, 18.5, 40.2, '渡海东征'], [281.5, 23.73, 37.98, '攻破雅典'], [286.0, 22.86, 38.50, '喀罗尼亚大捷']] },
  { name: '老马略', img: 'marius', enemy: true, t0: 287.5, t1: 299.5, path: [[287.5, 10.8, 38.5, '趁虚返国'], [293.0, 12.49, 41.89, '血洗罗马'], [298.5, 12.49, 41.89, '高烧暴毙']] },

  // Act V (M4 return to Italy)
  { name: '小马略', img: 'young_marius', enemy: true, t0: 301.2, t1: 328.2, path: [[301.2, 12.49, 41.89, '二十万大军'], [318.0, 12.89, 41.84, '被困普莱奈斯泰']] },
  { name: '苏 拉', img: 'sulla_old', enemy: false, t0: 308.0, t1: 328.2, path: [[308.0, 17.94, 40.63, '登陆布林迪西'], [316.0, 14.25, 41.08, '横扫坎帕尼亚'], [322.0, 12.72, 41.78, '围城北上']] },
  { name: '庞 培', img: 'pompey', enemy: false, t0: 311.0, t1: 326.0, path: [[311.0, 13.52, 43.18, '自募三军团'], [318.5, 15.1, 41.3, '会师苏拉']] },
  { name: '泰莱西努斯', img: 'telesinus', enemy: true, t0: 323.8, t1: 328.2, path: [[323.8, 14.55, 41.45, '七万萨莫奈'], [327.9, 12.60, 41.95, '奇袭柯林门']] },

  // Act VI Epilogue
  { name: '苏 拉', img: 'sulla_old', enemy: false, t0: 390.2, t1: 416.5, path: [[390.2, 12.49, 41.89, '终身独裁官'], [401.5, 12.49, 41.89, '当众卸任'], [408.5, 14.05, 40.84, '归隐海边']] },
  { name: '庞 培', img: 'pompey', enemy: false, t0: 427.5, t1: 437.0, path: [[427.5, 12.49, 41.89, '门徒争霸']] },
  { name: '凯 撒', img: 'caesar', enemy: true, t0: 429.0, t1: 437.0, path: [[429.0, 11.2, 45.2, '高卢军团'], [436.2, 12.40, 44.09, '兵临卢比孔']] },
];
for (const h of HEROES) {
  const d = document.createElement('div');
  d.className = 'pin' + (h.enemy ? ' enemy' : '');
  d.innerHTML = `<div class="pname">${h.name}</div><div class="ring"><img src="img/${h.img}_pin.jpg"><div class="ploc"></div></div><div class="tip"></div>`;
  pinsDiv.appendChild(d);
  h.el = d;
  h.locEl = d.querySelector('.ploc');
}

// Tactical Callout Badges
const BADGES = [
  { txt: '六年沙漠游击 · 罗马贵族军团屡败', cls: 'red',  lon: 6.8,  lat: 33.4, t0: 42.0, t1: 49.8 },
  { txt: '几百轻骑穿越荒漠 · 孤身入虎穴',   cls: 'gold', lon: 3.8,  lat: 36.2, t0: 70.2, t1: 78.0 },
  { txt: '阿劳西奥惨败 · 八万罗马军团覆灭', cls: 'red',  lon: 4.81, lat: 45.4, t0: 106.8, t1: 114.8 },
  { txt: '马略之骡 · 士兵从此只认将军不认元老院', cls: 'gold', lon: 12.5, lat: 40.4, t0: 120.0, t1: 132.8 },
  { txt: '韦尔切利黄沙决战 · 苏拉居中破敌', cls: 'gold', lon: 8.8,  lat: 46.3, t0: 142.2, t1: 151.0 },
  { txt: '建国号「意大利」· 铸公牛踏罗马母狼银币', cls: 'red', lon: 15.8, lat: 42.3, t0: 173.5, t1: 185.8 },
  { txt: '同文同种互相屠城 · 三十万青年化作白骨', cls: 'red', lon: 15.2, lat: 40.2, t0: 186.5, t1: 195.8 },
  { txt: '获颁至高军功「围城草冠」· 当选执政官', cls: 'gold', lon: 15.5, lat: 40.5, t0: 206.8, t1: 216.8 },
  { txt: '火把焚烧罗马街巷 · 五百年神圣城界破碎', cls: 'red', lon: 12.5, lat: 40.8, t0: 250.2, t1: 261.2 },
  { txt: '砍柏拉图学园古木攻雅典 · 喀罗尼亚四万破十二万', cls: 'gold', lon: 23.5, lat: 36.8, t0: 278.0, t1: 287.0 },
  { txt: '老马略血洗罗马五昼夜 · 第十七日高烧暴毙', cls: 'red', lon: 12.5, lat: 40.7, t0: 290.5, t1: 300.5 },
  { txt: '四万百战老兵登陆 · 二十三岁庞培带兵来投', cls: 'gold', lon: 17.2, lat: 39.7, t0: 309.0, t1: 318.2 },
  { txt: '当众卸下二十四根束棒 · 遣散卫队独自归乡', cls: 'gold', lon: 13.8, lat: 39.8, t0: 400.2, t1: 411.5 },
];
for (const b of BADGES) {
  b.p = P(b.lon, b.lat, 0.10);
  b.el = document.createElement('div'); b.el.className = `badge ${b.cls}`; b.el.textContent = b.txt;
  badgesDiv.appendChild(b.el);
}

// Chapter Headers (Top safe zone y = 52px)
const CAPS = [
  { t0: 16.0,  t1: 24.2,  yr: '罗 马 共 和 国 晚 期', big: '用屠刀拯救共和国的人', cls: 'gold' },
  { t0: 40.8,  t1: 48.8,  yr: '前 112 年 · 北 非', big: '朱古达战争', cls: '' },
  { t0: 69.5,  t1: 77.8,  yr: '前 105 年 · 荒 漠 豪 赌', big: '孤身闯入毛里塔尼亚', cls: 'gold' },
  { t0: 98.2,  t1: 106.5, yr: '前 105 年 · 灭 国 狂 潮', big: '条顿与辛布里南下', cls: 'red' },
  { t0: 141.6, t1: 150.2, yr: '前 101 年 · 波 河 平 原', big: '韦尔切利大决战', cls: 'gold' },
  { t0: 168.4, t1: 184.5, yr: '前 91 年 · 古罗马版南北战争', big: '同盟者战争 · 半岛撕裂', cls: 'red' },
  { t0: 240.0, t1: 250.0, yr: '前 88 年 · 六百年禁忌破碎', big: '罗马执政官，兵发罗马城', cls: 'gold' },
  { t0: 277.0, t1: 286.5, yr: '前 86 年 · 东 征 希 腊', big: '雅典破城 · 喀罗尼亚大捷', cls: 'gold' },
  { t0: 308.4, t1: 317.8, yr: '前 83 年 · 四 万 逆 伐 二 十 万', big: '登陆布林迪西 · 杀回本土', cls: 'gold' },
  { t0: 399.8, t1: 411.5, yr: '前 79 年 · 权 力 巅 峰', big: '辞去终身独裁 · 卸甲归田', cls: 'gold' },
  { t0: 412.5, t1: 426.5, yr: '前 78 年 · 战 神 广 场 国 葬', big: '恩怨分明 · 狂傲谢幕', cls: '' },
];
for (const c of CAPS) {
  const d = document.createElement('div'); d.className = 'cap';
  d.innerHTML = `<div class="yr">${c.yr}</div><br><div class="big ${c.cls}">${c.big}</div>`;
  capsDiv.appendChild(d); c.el = d;
}

// Camera Keyframes across the full 460.5s timeline: [t, lon, lat, logDist, elevDeg, azDeg]
const CK = [
  // M1 (15.0 .. 78.4): Full Mediterranean -> Rome -> Numidia -> Mauretania
  [15.0,  14.0, 39.2, Math.log(36.0), 56, -4],
  [26.0,  13.0, 40.8, Math.log(23.0), 52,  2],
  [33.5,  12.5, 41.8, Math.log(12.5), 50,  5],
  [41.5,   7.5, 35.8, Math.log(16.5), 48, -4],
  [54.0,   8.2, 35.8, Math.log(13.5), 50,  3],
  [66.0,   6.2, 35.6, Math.log(13.0), 49,  0],
  [73.5,   3.2, 35.2, Math.log(11.5), 47, -6],
  [78.4,   2.2, 35.0, Math.log(9.8),  48, -8],

  // M2 (96.8 .. 217.5): North Africa -> Alps/Arausio -> Vercellae -> Italian Peninsula Social War -> East
  [96.8,   7.5, 40.5, Math.log(22.0), 52,  0],
  [102.5,  6.8, 45.2, Math.log(16.5), 48, -5],
  [112.0,  7.5, 44.2, Math.log(15.5), 50,  2],
  [124.0, 11.2, 42.5, Math.log(15.0), 50,  4],
  [136.5,  6.8, 44.2, Math.log(13.5), 49, -3],
  [145.5,  8.8, 45.0, Math.log(11.5), 51,  5],
  [156.5, 11.5, 43.2, Math.log(14.5), 50,  2],
  [167.0, 13.8, 41.6, Math.log(10.8), 52, -6], // Tight oblique view of Italian Peninsula for Social War!
  [182.0, 14.0, 41.5, Math.log(10.2), 50,  6],
  [200.0, 14.4, 41.1, Math.log(9.5),  49,  4],
  [210.5, 21.5, 39.8, Math.log(22.0), 52, -4],
  [217.5, 24.0, 39.5, Math.log(23.0), 53, -3],

  // M3 (239.6 .. 261.8): Nola -> First March on Rome -> Marius flees to Carthage
  [239.6, 13.8, 41.2, Math.log(8.2),  48, -6],
  [248.5, 12.55,41.85,Math.log(5.8),  52,  4],
  [254.0, 11.8, 39.6, Math.log(13.5), 50,  0],
  [261.8, 10.6, 37.4, Math.log(11.0), 48, -4],

  // M4 (276.6 .. 328.2): Greece/Athens/Chaeronea -> Rome -> Brundisium landing -> Praeneste/Rome
  [276.6, 22.8, 38.4, Math.log(14.5), 50, -5],
  [285.5, 23.4, 38.3, Math.log(11.8), 52,  4],
  [291.5, 13.2, 41.4, Math.log(14.0), 50,  2],
  [302.0, 13.8, 41.6, Math.log(13.5), 51, -3],
  [310.5, 16.2, 41.0, Math.log(11.5), 49, -6],
  [321.5, 13.4, 41.6, Math.log(8.5),  51,  3],
  [328.2, 12.7, 41.88,Math.log(5.5),  52, -4],

  // M5 (390.0 .. 437.0): Rome -> Grand Mediterranean Dominion -> Campania -> Twilight Drain & Rubicon
  [390.0, 13.5, 40.5, Math.log(20.0), 53,  0],
  [401.0, 13.5, 40.8, Math.log(14.0), 50,  4],
  [412.0, 13.6, 40.9, Math.log(12.5), 51, -3],
  [424.0, 14.0, 39.2, Math.log(34.0), 57,  0],
  [437.0, 13.2, 42.2, Math.log(16.0), 52, -2],
];

function camShake(t) {
  let s = 0;
  for (const [t0, a] of [[106.8, 0.55], [145.0, 0.45], [168.6, 0.55], [248.5, 0.65], [283.5, 0.40]]) {
    if (t > t0) s += a * Math.exp(-(t - t0) * 4.5);
  }
  return s;
}

window.renderFrame = function (t) {
  const inWin = MAP_WINDOWS.find(w => t >= w[0] && t < w[1]);
  if (!inWin) return false;

  // Update shader territory events
  for (let i = 0; i < MAXE; i++) {
    const e = EV[i];
    const p = clamp((t - e[3]) / (e[4] - e[3]), 0, 1);
    const ease = 1 - Math.pow(1 - p, 1.65);
    terrainMat.uniforms.eA.value[i].set(e[2][0], e[2][1], e.maxD, ease);
    const col = C[e[1]];
    terrainMat.uniforms.eB.value[i].set(col[0], col[1], col[2], e[0]);
  }
  terrainMat.uniforms.uTime.value = t;
  terrainMat.uniforms.uWarm.value = sst(392, 404, t) * (1 - sst(424, 432, t)) * 0.25;
  terrainMat.uniforms.uDesat.value = sst(250, 255, t) * (1 - sst(260, 262, t)) * 0.35 + sst(426, 436.5, t) * 0.68;
  terrainMat.uniforms.uDark.value = sst(432, 437, t) * 0.35;

  // Camera
  const [lon, lat, ld, el, az] = hermiteKeys(CK, t);
  const dist = Math.exp(ld);
  const tgt = new THREE.Vector3(wx(lon), heightAt(lon, lat) * 0.6, wz(lat));
  const e = el * Math.PI / 180, a = az * Math.PI / 180;
  camera.position.set(tgt.x + dist * Math.cos(e) * Math.sin(a), tgt.y + dist * Math.sin(e), tgt.z + dist * Math.cos(e) * Math.cos(a));
  const sk = camShake(t) * dist * 0.011;
  camera.position.x += Math.sin(t * 67) * sk;
  camera.position.y += Math.cos(t * 53 + 1) * sk;
  camera.lookAt(tgt); camera.updateMatrixWorld();
  camera.near = dist * 0.05; camera.far = dist * 8 + 70; camera.updateProjectionMatrix();

  bokeh.uniforms.focus.value = dist;
  bokeh.uniforms.aperture.value = 0.0022;
  arrows.forEach(ar => ar.update(t));

  // Shockwave rings
  shock1.visible = false;
  for (const [ts, city, maxS, col] of SHOCK_EVENTS) {
    const u = (t - ts) / 1.9;
    if (u > 0 && u < 1) {
      shock1.visible = true;
      const cp = P(city[0], city[1], 0.08);
      shock1.position.copy(cp);
      const s = 0.2 + maxS * (1 - Math.pow(1 - u, 3));
      shock1.scale.set(s, s, 1);
      shock1.material.uniforms.col.value.copy(col);
      shock1.material.uniforms.a.value = 1 - u;
    }
  }

  // Screen-space projection & Anti-Overlap Solver
  const proj = v => { const q = v.clone().project(camera); return [(q.x * 0.5 + 0.5) * W, (-q.y * 0.5 + 0.5) * H, q.z]; };
  const occupied = [];
  const addBox = (x0, y0, x1, y1) => occupied.push([x0, y0, x1, y1]);
  const overlaps = (x0, y0, x1, y1) => occupied.some(b => !(x1 < b[0] || x0 > b[2] || y1 < b[1] || y0 > b[3]));

  // Reserve bottom subtitle safe zone
  addBox(0, 930, 1920, 1080);

  // 1. Chapter headers
  for (const c of CAPS) {
    const op = sst(c.t0, c.t0 + 0.55, t) * (1 - sst(c.t1 - 0.6, c.t1, t));
    c.el.style.opacity = op;
    if (op > 0.05) {
      c.el.style.transform = `translateY(${(1 - sst(c.t0, c.t0 + 0.65, t)) * 15}px)`;
      addBox(380, 40, 1540, 235);
    }
  }

  // 2. Hero Portrait Pins (highest map priority; repel horizontally if close!)
  const activePins = [];
  for (const h of HEROES) {
    const op = sst(h.t0, h.t0 + 0.5, t) * (1 - sst(h.t1 - 0.5, h.t1, t));
    if (op <= 0.01) {
      h.el.style.opacity = '0';
      continue;
    }
    const [hlon, hlat, locTxt] = keyedPt(h.path, t);
    const [px, py, pz] = proj(P(hlon, hlat, 0.08));
    if (pz >= 1) { h.el.style.opacity = '0'; continue; }
    h.locEl.textContent = locTxt;
    activePins.push({ h, x: clamp(px, 85, 1835), y: clamp(py, 265, 915), op });
  }
  // Pairwise horizontal separation if two heroes stand near the same city
  for (let iter = 0; iter < 3; iter++) {
    for (let i = 0; i < activePins.length; i++) {
      for (let j = i + 1; j < activePins.length; j++) {
        const A = activePins[i], B = activePins[j];
        const dx = B.x - A.x, dy = B.y - A.y;
        if (Math.abs(dx) < 96 && Math.abs(dy) < 118) {
          const push = (96 - Math.abs(dx)) * 0.52;
          const sgn = dx >= 0 ? 1 : -1;
          A.x = clamp(A.x - sgn * push, 85, 1835);
          B.x = clamp(B.x + sgn * push, 85, 1835);
        }
      }
    }
  }
  for (const ap of activePins) {
    ap.h.el.style.left = ap.x + 'px';
    ap.h.el.style.top = ap.y + 'px';
    ap.h.el.style.opacity = String(ap.op);
    addBox(ap.x - 52, ap.y - 126, ap.x + 52, ap.y + 8);
  }

  // 3. Tactical Callout Badges (nudge vertically if colliding with a pin or title)
  for (const b of BADGES) {
    const op = sst(b.t0, b.t0 + 0.45, t) * (1 - sst(b.t1 - 0.5, b.t1, t));
    if (op <= 0.01) { b.el.style.opacity = '0'; continue; }
    let [bx, by, bz] = proj(b.p);
    if (bz >= 1) { b.el.style.opacity = '0'; continue; }
    const hw = Math.max(175, b.txt.length * 13.5);
    bx = clamp(bx, hw + 30, 1920 - hw - 30);
    by = clamp(by, 265, 885);
    for (const dy of [0, -72, 72, -135, 135]) {
      const cy = clamp(by + dy, 260, 890);
      if (!overlaps(bx - hw, cy - 26, bx + hw, cy + 26)) {
        by = cy;
        break;
      }
    }
    b.el.style.left = bx + 'px';
    b.el.style.top = by + 'px';
    b.el.style.opacity = String(op);
    addBox(bx - hw, by - 26, bx + hw, by + 26);
  }

  // 4. Faction Region Titles
  for (const r of REG_TITLES) {
    let op = 0;
    for (const [w0, w1] of r.wins) op = Math.max(op, sst(w0, w0 + 0.8, t) * (1 - sst(w1 - 0.8, w1, t)));
    if (op <= 0.01) { r.el.style.opacity = '0'; continue; }
    const [rx, ry, rz] = proj(r.p);
    if (rz >= 1 || ry < 220 || ry > 900) { r.el.style.opacity = '0'; continue; }
    if (overlaps(rx - 150, ry - 26, rx + 150, ry + 26)) op *= 0.22;
    r.el.style.left = rx + 'px'; r.el.style.top = ry + 'px';
    r.el.style.opacity = String(op * 0.88);
    if (op > 0.3) addBox(rx - 140, ry - 24, rx + 140, ry + 24);
  }

  // 5. City Labels & Glowing Dots
  for (const c of CITIES) {
    let op = 0;
    for (const [w0, w1] of c.wins) op = Math.max(op, sst(w0, w0 + 0.6, t) * (1 - sst(w1 - 0.6, w1, t)));
    const [cx_, cy_, cz_] = proj(c.p);
    const onScreen = cz_ < 1 && cx_ > 40 && cx_ < 1880 && cy_ > 50 && cy_ < 940;
    c.dot.material.opacity = onScreen ? op * 0.88 : 0;
    c.dot.scale.setScalar(0.019 * dist);
    if (!onScreen || op <= 0.01) { c.el.style.opacity = '0'; continue; }
    const hw = c.n.length * 13 + 16;
    const labelOp = overlaps(cx_ - hw, cy_ - 38, cx_ + hw, cy_ - 4) ? op * 0.0 : op;
    c.el.style.left = cx_ + 'px';
    c.el.style.top = cy_ + 'px';
    c.el.style.opacity = String(labelOp);
    if (labelOp > 0.2) addBox(cx_ - hw, cy_ - 36, cx_ + hw, cy_ - 4);
  }

  // Smooth segment boundary fades & dramatic flashes
  const segFadeIn = sst(inWin[0], inWin[0] + 0.55, t);
  const segFadeOut = sst(inWin[1] - 0.50, inWin[1], t);
  document.getElementById('black').style.opacity = clamp((1 - segFadeIn) * 0.85 + segFadeOut * 0.85, 0, 1);

  let fl = 0;
  for (const [ts, amp] of [[106.8, 0.35], [145.0, 0.38], [168.5, 0.45], [248.5, 0.55], [283.5, 0.35]]) {
    if (t > ts) fl += amp * Math.exp(-(t - ts) * 5.5);
  }
  document.getElementById('flash').style.opacity = clamp(fl, 0, 1);

  grade.uniforms.uTime.value = t;
  dust.position.x = Math.sin(t * 0.09) * 0.6;
  composer.render();
  return true;
};

window.READY = true;
