import * as THREE from 'three';
import { canvasTexture, noise, noiseNormalMap } from './graphics.js';
import { pbrMaterial, assets } from './assets.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Street / mountain-road layouts: a corner polygon [x, z, height, filletRadius] becomes points every ~`step` m
 * along straights and true circular arcs (r = 0: pass straight through the point). Heights are linear in
 * distance between corners, then smoothed. Dense points keep the Catmull-Rom curve on the drawn lines.
 */
function filletPath(corners, step = 12, smooth = 6) {
  const n = corners.length;
  const P = corners.map(([x, z, y = 0, r = 0]) => ({ x, z, y, r }));
  // fillet tangent points per corner
  const F = P.map((c, i) => {
    const a = P[(i - 1 + n) % n], b = P[(i + 1) % n];
    let d1x = c.x - a.x, d1z = c.z - a.z; const l1 = Math.hypot(d1x, d1z); d1x /= l1; d1z /= l1;
    let d2x = b.x - c.x, d2z = b.z - c.z; const l2 = Math.hypot(d2x, d2z); d2x /= l2; d2z /= l2;
    const turn = Math.atan2(d1x * d2z - d1z * d2x, d1x * d2x + d1z * d2z);
    const t = c.r > 0 ? Math.min(c.r * Math.tan(Math.abs(turn) / 2), l1 * 0.49, l2 * 0.49) : 0;
    const r = Math.abs(turn) > 1e-4 ? t / Math.tan(Math.abs(turn) / 2) : 0;
    return { c, d1x, d1z, d2x, d2z, turn, t, r };
  });
  const out = [];
  const marks = [];
  const push = (x, z, y) => out.push([x, z, y]);
  for (let i = 0; i < n; i++) {
    const f = F[i], g = F[(i + 1) % n];
    // arc at corner i
    const sx = f.c.x - f.d1x * f.t, sz = f.c.z - f.d1z * f.t;
    if (f.t > 0) {
      const sgn = Math.sign(f.turn);
      // centre: left normal of d1 times sign
      const nx = -f.d1z * sgn, nz = f.d1x * sgn;
      const cx = sx + nx * f.r, cz = sz + nz * f.r;
      const a0 = Math.atan2(sz - cz, sx - cx);
      const arcLen = Math.abs(f.turn) * f.r;
      const k = Math.max(2, Math.ceil(arcLen / (step * 0.6)));
      marks.push(out.length + Math.floor(k / 2));
      for (let j = 0; j < k; j++) {
        const a = a0 + f.turn * (j / k);
        push(cx + Math.cos(a) * f.r, cz + Math.sin(a) * f.r, f.c.y);
      }
    } else { marks.push(out.length); push(f.c.x, f.c.z, f.c.y); }
    // straight to next corner's arc start
    const ex = f.c.x + f.d2x * f.t, ez = f.c.z + f.d2z * f.t;
    const nx2 = g.c.x - g.d1x * g.t, nz2 = g.c.z - g.d1z * g.t;
    const L = Math.hypot(nx2 - ex, nz2 - ez);
    const k = Math.max(1, Math.round(L / step));
    for (let j = 0; j < k; j++) push(ex + (nx2 - ex) * (j / k), ez + (nz2 - ez) * (j / k), f.c.y + (g.c.y - f.c.y) * (j / k));
  }
  // heights: linear in arc length between the corners' arc midpoints, then smoothed
  const M = out.length, cum = [0];
  for (let i = 1; i <= M; i++) cum.push(cum[i - 1] + Math.hypot(out[i % M][0] - out[i - 1][0], out[i % M][1] - out[i - 1][1]));
  for (let c = 0; c < n; c++) {
    const i0 = marks[c], i1 = c + 1 < n ? marks[c + 1] : marks[0] + M;
    const y0 = P[c].y, y1 = P[(c + 1) % n].y, d0 = cum[i0], d1 = i1 < M ? cum[i1] : cum[M] + cum[i1 - M];
    for (let i = i0; i < i1; i++) { const di = i < M ? cum[i] : cum[M] + cum[i - M]; out[i % M][2] = y0 + (y1 - y0) * (di - d0) / (d1 - d0); }
  }
  for (let s = 0; s < smooth; s++) {
    const ys = out.map((p) => p[2]);
    for (let i = 0; i < out.length; i++) out[i][2] = (ys[(i - 1 + out.length) % out.length] + ys[i] * 2 + ys[(i + 1) % out.length]) / 4;
  }
  return out.map(([x, z, y]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(y * 100) / 100]);
}

export const TRACKS = [
  {
    id: 'valley',
    night: false,
    weather: 'clear',
    pits: true,
    type: 'circuit',
    name: 'Green Valley Ring',
    desc: 'Fast, flowing daytime circuit. Good for beginners.',
    reward: 1.0,
    laps: 3,
    points: [
      [0, 0], [250, 0], [420, 60], [480, 220], [400, 360], [220, 380], [120, 300],
      [0, 330], [-180, 400], [-360, 330], [-420, 150], [-330, 20], [-180, -30],
    ],
    atmosphere: {
      elevation: 38, azimuth: 140, turbidity: 3, rayleigh: 1.0, sunIntensity: 3.2,
      fog: 0xc9dcec, fogNear: 300, fogFar: 2600, skyColor: 0xcfe4ff, groundColor: 0x506a30, hemiIntensity: 0.3,
      exposure: 0.78,
      hdri: 'valley4k', bgIntensity: 1.0, envIntensity: 0.9, fogNear: 500, fogFar: 2500,
    },
    ground: 'grass',
    terrain: true, // rolling hills beyond a flat apron around the (flat) circuit
    grade: { saturation: 1.15, contrast: 1.06, warmth: 0.1 },
    scenery: 'trees',
    mountain: 0x6f8b7a,
  },
  {
    id: 'canyon',
    night: false,
    weather: 'clear',
    pits: true,
    type: 'circuit',
    name: 'Sunset Canyon',
    desc: 'Technical twisty desert circuit at golden hour. Bigger prize.',
    reward: 1.5,
    laps: 3,
    points: [
      [0, 0], [200, 0], [300, -80], [420, -40], [450, 100], [350, 180], [380, 320],
      [250, 400], [100, 330], [0, 400], [-150, 370], [-230, 320], [-250, 250],
      [-190, 195], [-150, 140], [-170, 80], [-260, 30], [-230, -70], [-100, -40],
    ],
    atmosphere: {
      elevation: 5, azimuth: 250, turbidity: 8, rayleigh: 2.6, mie: 0.006, sunIntensity: 2.1,
      sunColor: 0xffb070, clouds: 0.2, fog: 0xd7a27a, fogNear: 250, fogFar: 2200, skyColor: 0xffc896,
      groundColor: 0x7a4a2a, hemiIntensity: 0.35, envIntensity: 1.0, exposure: 0.85,
      hdri: 'sunset4k', bgIntensity: 1.0, fogNear: 500, fogFar: 2500,
    },
    ground: 'sand',
    terrain: true,
    grade: { saturation: 1.18, contrast: 1.1, warmth: 0.6, vignette: 0.55 },
    scenery: 'rocks',
    mountain: 0xa0583a,
  },
  {
    id: 'forest',
    night: false,
    weather: 'clear',
    type: 'offroad',
    name: 'Forest Rally',
    desc: 'Loose gravel through the woods. Cars slide, bounce and kick up dust.',
    reward: 1.8,
    laps: 3,
    points: [
      // [x, z, height]: climbs, dips and a crest at (200,-5) that throws fast cars into the air
      [0, 0, 0], [160, 10, 4], [200, -5, 9], [235, -22, 2], [330, -150, -2], [450, -170, 6], [520, -80, 14],
      [480, 40, 18], [380, 90, 12], [350, 190, 6], [390, 240, 12], [430, 290, 4], [380, 390, 10], [250, 380, 16],
      [160, 300, 8], [60, 340, 2], [-60, 300, 10], [-120, 190, 4], [-230, 160, -2], [-280, 60, 6], [-200, -20, 2],
      [-100, -10, 0],
    ],
    atmosphere: {
      elevation: 30, azimuth: 120, sunIntensity: 2.6, skyColor: 0xcfe0ff, groundColor: 0x4a4030, hemiIntensity: 0.3,
      exposure: 0.85, hdri: 'forest4k', bgIntensity: 1.0, envIntensity: 0.9, fogNear: 400, fogFar: 1900,
    },
    grade: { saturation: 1.1, contrast: 1.08, warmth: 0.25 },
    ground: 'dirtgrass',
    surface: 'gravel',
    scenery: 'forest',
    kerbs: false,
    barrier: 'tape',
    grandstand: false,
    roadHalf: 7,
    wall: 12,
    grip: 0.72,
    bumpy: true,
    dust: true,
    mountain: 0x5f7a5a,
  },
  {
    id: 'neon',
    type: 'circuit',
    name: 'Neon City',
    desc: 'Night street race between glowing towers. Concrete walls, no run-off, no mercy.',
    reward: 1.6,
    laps: 3,
    night: true,
    weather: 'clear',
    points: filletPath([
      [40, 0, 0, 0], [300, 0, 0, 34], [300, 220, 0, 34], [150, 220, 0, 32], [150, 380, 0, 30], [-100, 380, 0, 40],
      [-200, 280, 0, 40], [-200, 120, 0, 32], [-320, 120, 0, 30], [-320, -80, 0, 32], [-60, -80, 0, 30], [-60, 0, 0, 30],
    ]),
    atmosphere: {
      elevation: 5, azimuth: 200, sunIntensity: 0.12, sunColor: 0x9db2ff, skyColor: 0x3a4a78, groundColor: 0x1a1418,
      hemiIntensity: 0.06, exposure: 1.0, hdri: 'city4k', bgIntensity: 0.8, envIntensity: 0.28, fogNear: 180, fogFar: 1500,
    },
    grade: { saturation: 1.22, contrast: 1.12, warmth: -0.1, vignette: 0.55 },
    ground: 'city',
    surface: 'wet',
    barrier: 'concrete',
    scenery: 'city',
    poles: false,
    roadHalf: 8,
    wall: 11.5,
    mountain: 0x202028,
  },
  {
    id: 'alpine',
    type: 'circuit',
    name: 'Alpine Pass',
    desc: 'Snow-lined mountain tarmac: climb the hairpins, then a flat-out plunge back down the valley.',
    reward: 1.7,
    laps: 3,
    night: false,
    weather: 'clear',
    points: filletPath([
      [0, 0, 0, 0], [320, 0, 2, 60], [320, 160, 10, 45], [100, 160, 16, 35], [100, 230, 18, 35], [340, 230, 27, 35],
      [340, 300, 29, 35], [-150, 300, 38, 55], [-270, 215, 33, 50], [-170, 110, 26, 55], [-300, 10, 15, 55],
      [-220, -100, 5, 60], [-90, 0, 1, 60],
    ]),
    atmosphere: {
      elevation: 35, azimuth: 160, sunIntensity: 2.8, skyColor: 0xd6e4ff, groundColor: 0x9a9ea8, hemiIntensity: 0.3,
      exposure: 0.72, hdri: 'alpine4k', bgIntensity: 1.0, envIntensity: 0.85, fogNear: 500, fogFar: 2600,
    },
    grade: { saturation: 1.08, contrast: 1.08, warmth: -0.05, vignette: 0.4 },
    ground: 'snow',
    scenery: 'alpine',
    kerbs: false,
    poles: false,
    mountainside: true,
    roadHalf: 7.5,
    wall: 12,
    grip: 0.96,
    mountain: 0x8a90a0,
  },
];

const ROAD_HALF = 9;
const KERB = 1.6;
const WALL = 15;
const SAMPLE_SPACING = 2;

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// deterministic 2D value noise / fbm for the terrain
const hash2 = (ix, iz) => { const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453; return s - Math.floor(s); };
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}
function fbm(x, z) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < 4; o++) {
    sum += vnoise(x, z) * amp;
    norm += amp;
    // rotate + scale each octave so the lattice never lines up
    const nx = x * 1.6 - z * 1.2 + 5.3, nz = x * 1.2 + z * 1.6 + 1.7;
    x = nx; z = nz; amp *= 0.5;
  }
  return sum / norm;
}

// ---------- shared helpers for trackside dressing ----------

const BASE_URL = `${import.meta.env?.BASE_URL ?? '/'}assets/`;
const texLoader = new THREE.TextureLoader();

/**
 * PBR set that assets.js doesn't preload (snow, concrete): public/assets/tex/<name>_{diff,nor,arm}.jpg.
 * Loaded per material (the browser caches the files) so `repeat` is safe to set before the image arrives.
 */
function extraPbr(name, repeat, extra = {}) {
  const load = (k, srgb) => {
    const t = texLoader.load(`${BASE_URL}tex/${name}_${k}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const arm = load('arm', false);
  return new THREE.MeshStandardMaterial({
    map: load('diff', true), normalMap: load('nor', false), aoMap: arm, roughnessMap: arm,
    roughness: 1, metalness: 0, ...extra,
  });
}

/**
 * Collects many small static parts (vertex-coloured) per material key and merges each key into ONE mesh,
 * so pit buildings, grandstand concrete, marshal posts, bridges... cost a handful of draw calls in total.
 */
class Kit {
  constructor() { this.parts = new Map(); }
  add(key, geo, color, matrix) {
    if (!geo.index) geo = mergeVertices(geo);
    const c = new THREE.Color(color);
    const n = geo.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) geo.deleteAttribute(k);
    if (matrix) geo.applyMatrix4(matrix);
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key).push(geo);
  }
  /** Box of size w,h,d centred at x,y,z (in the frame of `matrix`), optional rotation about local Z / Y. */
  box(key, w, h, d, x, y, z, color, matrix, rz = 0, ry = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rz) g.rotateZ(rz);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    this.add(key, g, color, matrix);
  }
  /** Beam between two points in the local XY plane at depth z. */
  beam(key, x1, y1, x2, y2, z, t, color, matrix) {
    const L = Math.hypot(x2 - x1, y2 - y1);
    this.box(key, L, t, t, (x1 + x2) / 2, (y1 + y2) / 2, z, color, matrix, Math.atan2(y2 - y1, x2 - x1));
  }
  cyl(key, r, h, x, y, z, color, matrix, seg = 8) {
    const g = new THREE.CylinderGeometry(r, r, h, seg);
    g.translate(x, y, z);
    this.add(key, g, color, matrix);
  }
  flush(group, materials) {
    for (const [key, list] of this.parts) {
      if (!list.length || !materials[key]) continue;
      const m = new THREE.Mesh(mergeGeometries(list), materials[key]);
      m.castShadow = materials[key].userData.noShadow !== true;
      m.receiveShadow = true;
      group.add(m);
    }
    this.parts.clear();
  }
}

/** Invented sponsor names only (no real brands). */
const BRANDS = [
  { name: 'VELOCITA', bg: '#c8102e', fg: '#ffffff', sub: 'MOTOR OIL' },
  { name: 'NORDBRAKE', bg: '#101820', fg: '#ffd100', sub: 'BRAKE SYSTEMS' },
  { name: 'QUANTA FUEL', bg: '#0050b5', fg: '#ffffff', sub: 'RACE FUELS' },
  { name: 'ZEPHYRA', bg: '#f4f4f4', fg: '#00843d', sub: 'AIR · WATER' },
  { name: 'HELIOGRIP', bg: '#ffb81c', fg: '#111111', sub: 'TYRES' },
  { name: 'VOLTWAVE', bg: '#5c068c', fg: '#4ef0ff', sub: 'ENERGY DRINK' },
  { name: 'KORVO', bg: '#e35205', fg: '#ffffff', sub: 'POWER TOOLS' },
  { name: 'ORBIX', bg: '#00205b', fg: '#ff4f9a', sub: 'TELECOM' },
];

/** 8 sponsor boards stacked vertically, each cell 1024x128 (8:1). Row r covers v in [1-(r+1)/8, 1-r/8]. */
function adAtlasTexture(aniso) {
  return canvasTexture(1024, 1024, (ctx, w) => {
    BRANDS.forEach((b, r) => {
      const y = r * 128;
      ctx.fillStyle = b.bg;
      ctx.fillRect(0, y, w, 128);
      // diagonal accent stripe
      ctx.fillStyle = b.fg;
      ctx.globalAlpha = 0.18;
      ctx.beginPath(); ctx.moveTo(760, y); ctx.lineTo(860, y); ctx.lineTo(800, y + 128); ctx.lineTo(700, y + 128); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = b.fg;
      ctx.textBaseline = 'middle';
      ctx.font = 'bold italic 84px sans-serif';
      ctx.fillText(b.name, 36, y + 58);
      ctx.font = 'bold 26px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(b.sub, w - 30, y + 98);
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, y + 124, w, 4);
    });
  }, { anisotropy: aniso });
}

/** Remap a PlaneGeometry's UVs to atlas row `row` of `rows` (repeat `rep` times along u). */
function atlasRow(geo, row, rows = 8, rep = 1) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rep, 1 - (row + 1 - uv.getY(i)) / rows);
  return geo;
}

/** One connected surface displaced by smooth 3D noise -> weathered boulder (not torn facets). */
function boulderGeometry() {
  let rockGeo = new THREE.IcosahedronGeometry(3, 3);
  rockGeo.deleteAttribute('normal');
  rockGeo = mergeVertices(rockGeo);
  const pos = rockGeo.attributes.position;
  const n3 = (x, y, z) => Math.sin(x * 0.9 + 1.3) * Math.sin(y * 1.1 + 0.4) * Math.sin(z * 0.8 + 2.1)
    + 0.5 * Math.sin(x * 2.3 + z * 1.7) * Math.sin(y * 2.1 + 1.0) + 0.25 * Math.sin(x * 4.1 - y * 3.7 + z * 4.4);
  for (let i = 0; i < pos.count; i++) {
    const v = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
    v.multiplyScalar(1 + 0.28 * n3(v.x, v.y, v.z));
    if (v.y < -0.4) v.y = -0.4 + (v.y + 0.4) * 0.25; // flat bottom that sits in the ground
    v.y *= 0.72;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  rockGeo.computeVertexNormals();
  return rockGeo;
}

export class Track {
  constructor(def, graphics) {
    this.def = def;
    this.roadHalf = def.roadHalf ?? ROAD_HALF;
    this.kerbWidth = def.kerbs === false ? 0 : KERB;
    this.wallOffset = def.wall ?? WALL;
    this.grip = def.grip ?? 1;
    this.bumpy = !!def.bumpy;
    this.aniso = graphics.maxAnisotropy;
    this.sceneryAmount = graphics.preset.scenery;

    const pts = def.points.map(([x, z, y = 0]) => new THREE.Vector3(x, y, z));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    this.length = this.curve.getLength();
    const N = (this.N = Math.round(this.length / SAMPLE_SPACING));
    this.spacing = this.length / N;

    this.points = [];
    this.tangents = [];
    this.normals = [];
    this.headings = [];
    for (let i = 0; i < N; i++) {
      const t = i / N;
      const p = this.curve.getPointAt(t);
      const tan = this.curve.getTangentAt(t);
      tan.y = 0;
      tan.normalize();
      this.points.push(p);
      this.tangents.push(tan);
      this.normals.push(new THREE.Vector3(-tan.z, 0, tan.x));
      this.headings.push(Math.atan2(tan.x, tan.z));
    }
    // elevation: slope (dy/ds) per sample, and a terrain that follows the road
    this.slopes = this.points.map((_, i) => (this.points[(i + 1) % N].y - this.points[(i - 1 + N) % N].y) / (2 * this.spacing));
    this.hilly = this.points.some((p) => Math.abs(p.y) > 0.01);
    this.terrain = this.hilly || !!def.terrain;
    this.coarse = this.points.filter((_, i) => i % 3 === 0);

    this.group = new THREE.Group();
    this.kit = new Kit();
    this.night = !!def.night;
    this.buildRoad();
    this.buildGround();
    this.buildStart();
    if (this.def.type !== 'offroad' && this.def.poles !== false) this.buildPoles();
    if (this.def.grandstand !== false) this.buildGrandstand();
    if (this.def.pits) this.buildPits();
    if (this.def.type !== 'offroad') this.buildTrackside();
    this.buildScenery();
    if (!def.atmosphere.hdri) this.buildMountains(); // landscape HDRIs already show real distant hills
    if (def.ground !== 'city' && def.ground !== 'snow') this.buildGrass();
    this.flushKit();
  }

  /** Merge every Kit part into one mesh per material (see Kit). */
  flushKit() {
    const night = this.night;
    const glass = new THREE.MeshStandardMaterial({
      vertexColors: true, metalness: 0.85, roughness: 0.08,
      emissive: night ? 0xffc98a : 0x000000, emissiveIntensity: night ? 0.6 : 0,
    });
    const glow = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(5, 5, 5), toneMapped: true });
    glow.userData.noShadow = true;
    this.kit.flush(this.group, {
      paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 }),
      metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.75 }),
      glass,
      glow,
    });
  }

  /** World matrix of a frame at sample i (local +Z along the track, local +X = -normal), `lateral` along +normal. */
  frameMatrix(i, lateral = 0, y = null, extraRotY = 0) {
    const p = this.points[i], n = this.normals[i];
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.headings[i] + extraRotY);
    return new THREE.Matrix4().compose(new THREE.Vector3(p.x + n.x * lateral, y ?? p.y, p.z + n.z * lateral), q, new THREE.Vector3(1, 1, 1));
  }

  /** Signed heading change across +-k samples around i (>0: track bends toward -normal, outside is +normal). */
  turnAt(i, k = 6) {
    const N = this.N;
    return wrapAngle(this.headings[(i + k) % N] - this.headings[(i - k + N) % N]);
  }

  // ---------- queries ----------

  /** Nearest centreline sample to `pos`. `hint` limits the search to a local window. */
  project(pos, hint = -1) {
    const { N, points } = this;
    let best = 0;
    let bd = Infinity;
    if (hint < 0) {
      for (let i = 0; i < N; i++) {
        const p = points[i];
        const d = (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
    } else {
      for (let k = -30; k <= 30; k++) {
        const i = (hint + k + N) % N;
        const p = points[i];
        const d = (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
    }
    const p = points[best];
    const n = this.normals[best];
    const t = this.tangents[best];
    const dx = pos.x - p.x;
    const dz = pos.z - p.z;
    return { index: best, lateral: dx * n.x + dz * n.z, along: dx * t.x + dz * t.z };
  }

  /** Road surface height at sample i, `along` metres forward of it. */
  heightAt(i, along = 0) {
    return this.points[i].y + this.slopes[i] * along;
  }

  /**
   * Ground height anywhere. Hilly (rally) tracks: hugs the road and rolls into hills.
   * Circuits with `terrain`: a flat apron 12 cm below the road out to ~wall+28 m (grandstand, poles and
   * gantry sit on it), then value-noise hills that grow with distance. Otherwise flat.
   */
  groundY(x, z) {
    if (!this.terrain) return 0;
    let bd = Infinity, ny = 0;
    for (const p of this.coarse) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) { bd = d; ny = p.y; }
    }
    const d = Math.sqrt(bd);
    if (this.hilly) {
      const t = Math.min(1, Math.max(0, (d - this.wallOffset - 1) / 60));
      const w = t * t * (3 - 2 * t);
      let hills = 10 * Math.sin(x * 0.004 + 1) * Math.cos(z * 0.005) + 5 * Math.sin(x * 0.011 + z * 0.007) + 2.5 * Math.sin(x * 0.023 - z * 0.019);
      let wt = w;
      if (this.def.mountainside) {
        // a mountain wall rising behind the top of the pass, the valley falling away below the start
        hills = hills * 1.4 + Math.min(260, Math.max(0, z - 330) * 0.55) + Math.max(-45, Math.min(0, z + 170) * 0.22);
      }
      if (this.def.grandstand !== false) {
        // keep the start area (grandstand) level
        const s0 = this.points[0];
        const ds = Math.hypot(x - s0.x, z - s0.z);
        const f = Math.min(1, Math.max(0, (ds - 90) / 60));
        wt = w * f;
      }
      return (ny - 0.12) * (1 - wt) + (ny * 0.6 + hills + 3) * wt;
    }
    const t = Math.min(1, Math.max(0, (d - this.wallOffset - 28) / 110));
    if (t <= 0) return -0.12;
    const w = t * t * (3 - 2 * t);
    const far = Math.min(1, Math.max(0, (d - 160) / 600));
    const n = fbm(x / 230, z / 230) - 0.5; // roughly -0.45..0.45
    let h = 4 + n * (34 + far * 70) + far * 22;
    if (h < 0) h *= 0.3; // shallow hollows rather than deep pits
    return -0.12 * (1 - w) + h * w;
  }

  /** Total absolute heading change (radians) over the next `span` samples. */
  curvatureAhead(i, span) {
    const { N, headings } = this;
    let sum = 0;
    for (let k = 0; k < span; k++) {
      sum += Math.abs(wrapAngle(headings[(i + k + 1) % N] - headings[(i + k) % N]));
    }
    return sum;
  }

  minRadius() {
    let min = Infinity;
    for (let i = 0; i < this.N; i++) {
      const d = Math.abs(wrapAngle(this.headings[(i + 1) % this.N] - this.headings[i]));
      if (d > 1e-5) min = Math.min(min, this.spacing / d);
    }
    return min;
  }

  // ---------- geometry ----------

  /**
   * Generic strip along the track. `edge(i)` returns [offA, yA, offB, yB] (lateral offset & height).
   * Winding is chosen so the face normal matches `faceNormal(i)`.
   */
  ribbon(edge, vLength, material, faceNormal) {
    const { N, points, normals } = this;
    const reps = Math.max(1, Math.round(this.length / vLength));
    const vScale = reps / this.length;
    const pos = [];
    const nor = [];
    const uv = [];
    const idx = [];
    for (let i = 0; i <= N; i++) {
      const j = i % N;
      const p = points[j];
      const n = normals[j];
      const [oa, ya, ob, yb] = edge(j);
      pos.push(p.x + n.x * oa, ya + p.y, p.z + n.z * oa, p.x + n.x * ob, yb + p.y, p.z + n.z * ob);
      const fn = faceNormal(j);
      nor.push(fn.x, fn.y, fn.z, fn.x, fn.y, fn.z);
      const v = i * this.spacing * vScale;
      uv.push(0, v, 1, v);
    }
    // decide winding from the first quad
    const a = new THREE.Vector3(pos[0], pos[1], pos[2]);
    const b = new THREE.Vector3(pos[3], pos[4], pos[5]);
    const c = new THREE.Vector3(pos[6], pos[7], pos[8]);
    const cross = new THREE.Vector3().subVectors(c, a).cross(new THREE.Vector3().subVectors(b, a));
    const fn0 = faceNormal(0);
    const flip = cross.dot(fn0) < 0;
    for (let i = 0; i < N; i++) {
      const A = i * 2, B = A + 1, C = A + 2, D = A + 3;
      if (!flip) idx.push(A, C, B, B, C, D);
      else idx.push(A, B, C, B, D, C);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, material);
    m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  buildRoad() {
    const aniso = this.aniso;
    const roadTex = canvasTexture(512, 1024, (ctx, w, h) => {
      noise(ctx, w, h, '#36373b', 0.22, 60000, 2);
      // tyre wear in racing line
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0.2, 'rgba(0,0,0,0)');
      g.addColorStop(0.35, 'rgba(0,0,0,0.18)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.05)');
      g.addColorStop(0.65, 'rgba(0,0,0,0.18)');
      g.addColorStop(0.8, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#e9e9e9';
      ctx.fillRect(12, 0, 14, h);
      ctx.fillRect(w - 26, 0, 14, h);
      ctx.fillRect(w / 2 - 6, 0, 12, h * 0.45);
    }, { anisotropy: aniso });
    roadTex.wrapT = THREE.RepeatWrapping;
    const roughTex = canvasTexture(256, 256, (ctx, w, h) => noise(ctx, w, h, '#b8b8b8', 0.5, 20000, 2), {
      srgb: false, anisotropy: aniso,
    });
    roughTex.wrapS = roughTex.wrapT = THREE.RepeatWrapping;
    const roadNormal = noiseNormalMap(256, 3, { anisotropy: aniso, scales: [32, 128], repeat: [3, 5] });
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex, roughnessMap: roughTex, roughness: 0.78, metalness: 0.0,
      normalMap: roadNormal, normalScale: new THREE.Vector2(0.22, 0.22),
    });
    const up = new THREE.Vector3(0, 1, 0);
    const gravelRoad = this.def.surface === 'gravel' ? pbrMaterial('gravel', [2, 4], { normalScale: new THREE.Vector2(1.4, 1.4) }) : null;
    const wet = this.def.surface === 'wet';
    const asphalt = gravelRoad ? null : pbrMaterial('asphalt', [3, 4], wet
      // rain-soaked city street: darker, glossy (reflects the neon), finer bump
      ? { normalScale: new THREE.Vector2(0.55, 0.55), color: 0x5a5c62, roughness: 0.38, envMapIntensity: 1.6 }
      : { normalScale: new THREE.Vector2(0.9, 0.9) });
    if (gravelRoad) {
      this.ribbon(() => [-this.roadHalf, 0.03, this.roadHalf, 0.03], 24, gravelRoad, () => up);
      // two packed-dirt wheel ruts along the racing line
      const ruts = canvasTexture(256, 512, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        for (const cx of [0.3, 0.42, 0.58, 0.7]) {
          const g = ctx.createLinearGradient((cx - 0.05) * w, 0, (cx + 0.05) * w, 0);
          g.addColorStop(0, 'rgba(60,45,30,0)');
          g.addColorStop(0.5, 'rgba(60,45,30,0.55)');
          g.addColorStop(1, 'rgba(60,45,30,0)');
          ctx.fillStyle = g;
          ctx.fillRect((cx - 0.05) * w, 0, 0.1 * w, h);
        }
      }, { anisotropy: aniso });
      ruts.wrapT = THREE.RepeatWrapping;
      const rutMat = new THREE.MeshStandardMaterial({ map: ruts, transparent: true, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      this.ribbon(() => [-this.roadHalf, 0.031, this.roadHalf, 0.031], 30, rutMat, () => up).renderOrder = 1;
    } else if (asphalt) {
      this.ribbon(() => [-this.roadHalf, 0.03, this.roadHalf, 0.03], 24, asphalt, () => up);
      // painted lines + rubbered racing line as a transparent decal over the real asphalt
      const marks = canvasTexture(512, 1024, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        const g = ctx.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0.2, 'rgba(0,0,0,0)');
        g.addColorStop(0.35, 'rgba(10,10,10,0.35)');
        g.addColorStop(0.5, 'rgba(10,10,10,0.1)');
        g.addColorStop(0.65, 'rgba(10,10,10,0.35)');
        g.addColorStop(0.8, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(240,240,240,0.95)';
        ctx.fillRect(12, 0, 14, h);
        ctx.fillRect(w - 26, 0, 14, h);
        ctx.fillRect(w / 2 - 6, 0, 12, h * 0.45);
      }, { anisotropy: aniso });
      marks.wrapT = THREE.RepeatWrapping;
      const markMat = new THREE.MeshStandardMaterial({
        map: marks, transparent: true, depthWrite: false, roughness: wet ? 0.3 : 0.55,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
      this.ribbon(() => [-this.roadHalf, 0.031, this.roadHalf, 0.031], 24, markMat, () => up).renderOrder = 1;
      if (this.def.ground === 'snow') {
        // grey slush and grit thrown onto the tarmac edges by the snow ploughs
        const slush = canvasTexture(256, 512, (ctx, w, h) => {
          ctx.clearRect(0, 0, w, h);
          for (const [x0, x1, dir] of [[0, 0.16, 1], [0.84, 1, -1]]) {
            const g = ctx.createLinearGradient(x0 * w, 0, x1 * w, 0);
            const a = 'rgba(215,220,228,0.95)', b = 'rgba(160,165,172,0)';
            g.addColorStop(0, dir > 0 ? a : b);
            g.addColorStop(1, dir > 0 ? b : a);
            ctx.fillStyle = g;
            ctx.fillRect(x0 * w, 0, (x1 - x0) * w, h);
          }
          for (let k = 0; k < 2200; k++) {
            const side = Math.random() < 0.5;
            const x = side ? Math.pow(Math.random(), 2) * 0.2 * w : w - Math.pow(Math.random(), 2) * 0.2 * w;
            ctx.fillStyle = `rgba(${200 + Math.random() * 40},${205 + Math.random() * 40},${215 + Math.random() * 35},${0.3 + Math.random() * 0.5})`;
            ctx.beginPath(); ctx.arc(x, Math.random() * h, 0.6 + Math.random() * 1.6, 0, Math.PI * 2); ctx.fill();
          }
        }, { anisotropy: aniso });
        slush.wrapT = THREE.RepeatWrapping;
        const slushMat = new THREE.MeshStandardMaterial({ map: slush, transparent: true, depthWrite: false, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
        this.ribbon(() => [-this.roadHalf - 0.2, 0.032, this.roadHalf + 0.2, 0.032], 14, slushMat, () => up).renderOrder = 2;
      }
    } else {
      this.ribbon(() => [-this.roadHalf, 0.03, this.roadHalf, 0.03], 24, roadMat, () => up);
    }

    const kerbTex = canvasTexture(32, 128, (ctx, w, h) => {
      ctx.fillStyle = '#d0202a';
      ctx.fillRect(0, 0, w, h / 2);
      ctx.fillStyle = '#f4f4f4';
      ctx.fillRect(0, h / 2, w, h / 2);
    }, { anisotropy: aniso });
    kerbTex.wrapT = THREE.RepeatWrapping;
    const kerbMat = new THREE.MeshStandardMaterial({ map: kerbTex, roughness: 0.6 });
    if (this.kerbWidth > 0) {
      this.ribbon(() => [this.roadHalf, 0.05, this.roadHalf + this.kerbWidth, 0.05], 4, kerbMat, () => up);
      this.ribbon(() => [-this.roadHalf - this.kerbWidth, 0.05, -this.roadHalf, 0.05], 4, kerbMat, () => up);
    }

    // run-off strip (gravel / dark sand) between kerb and wall
    const runTex = canvasTexture(128, 128, (ctx, w, h) => noise(ctx, w, h, this.def.ground === 'sand' ? '#9b7653' : '#6f6a5e', 0.35, 9000, 2), { anisotropy: aniso });
    runTex.wrapT = THREE.RepeatWrapping;
    let runMat = pbrMaterial(this.def.ground === 'sand' ? 'sand' : this.def.surface === 'gravel' ? 'dirt' : 'rock', [2, 1.5])
      ?? new THREE.MeshStandardMaterial({ map: runTex, roughness: 1 });
    if (this.def.ground === 'city') {
      // street circuit: the tarmac runs right up to the walls
      runMat = pbrMaterial('asphalt', [0.3, 1.33], { normalScale: new THREE.Vector2(0.55, 0.55), color: 0x4c4e54, roughness: 0.42, envMapIntensity: 1.6 }) ?? runMat;
    } else if (this.def.ground === 'snow') {
      runMat = extraPbr('snow', [1.2, 2], { normalScale: new THREE.Vector2(1.2, 1.2), color: 0xf4f7ff });
    }
    this.ribbon(() => [this.roadHalf + this.kerbWidth, 0.02, this.wallOffset, 0.02], 8, runMat, () => up);
    this.ribbon(() => [-this.wallOffset, 0.02, -this.roadHalf - this.kerbWidth, 0.02], 8, runMat, () => up);
    if (this.terrain && !this.hilly) {
      // short verge under the barrier stepping down to the terrain apron (12 cm below)
      this.ribbon(() => [this.wallOffset, 0.02, this.wallOffset + 0.9, -0.13], 8, runMat, () => up);
      this.ribbon(() => [-this.wallOffset - 0.9, -0.13, -this.wallOffset, 0.02], 8, runMat, () => up);
    }

    if (this.def.barrier === undefined || this.def.barrier === 'armco') {
      this.buildArmco();
      if (this.def.ground === 'snow') this.buildSnowbanks();
      return;
    }
    if (this.def.barrier === 'concrete') {
      this.buildConcreteWalls();
      return;
    }
    // concrete / wood barriers: inner face + top cap, alternating colour panels
    const wallTex = canvasTexture(64, 256, (ctx, w, h) => {
      noise(ctx, w, h, '#c9c9c4', 0.25, 3000, 2);
      ctx.fillStyle = '#c4161c';
      ctx.fillRect(w * 0.55, 0, w * 0.45, h / 2);
      ctx.fillStyle = '#f2f2f2';
      ctx.fillRect(w * 0.55, h / 2, w * 0.45, h / 2);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, 0, w, 2);
    }, { anisotropy: aniso });
    wallTex.wrapT = THREE.RepeatWrapping;
    let wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.7 });
    let H = 1.2;
    if (this.def.barrier === 'tape') {
      // rally stage: wooden stakes with red/white tape (collision stays at the same offset)
      const tape = canvasTexture(16, 128, (ctx, w, h) => {
        for (let y = 0; y < h; y += 32) { ctx.fillStyle = '#e8e8e8'; ctx.fillRect(0, y, w, 16); ctx.fillStyle = '#d0151b'; ctx.fillRect(0, y + 16, w, 16); }
      }, { anisotropy: aniso });
      tape.wrapT = THREE.RepeatWrapping;
      const tapeMat = new THREE.MeshStandardMaterial({ map: tape, side: THREE.DoubleSide, roughness: 0.6 });
      for (const side of [1, -1]) {
        for (const yh of [0.62, 0.98]) this.ribbon(() => [side * this.wallOffset, yh, side * this.wallOffset, yh + 0.07], 2, tapeMat, (i) => this.normals[i].clone().multiplyScalar(-side));
      }
      const step = 3;
      const cnt = Math.floor(this.N / step) * 2;
      const stakeGeo = new THREE.CylinderGeometry(0.05, 0.06, 1.15, 6);
      stakeGeo.translate(0, 0.575, 0);
      const stakes = new THREE.InstancedMesh(stakeGeo, new THREE.MeshStandardMaterial({ color: 0x7a5a38, roughness: 1 }), cnt);
      const sm = new THREE.Matrix4();
      let k = 0;
      for (let i = 0; i < this.N; i += step) {
        for (const side of [1, -1]) {
          if (k >= cnt) break;
          const p = this.points[i], n = this.normals[i];
          sm.makeTranslation(p.x + n.x * side * this.wallOffset, p.y, p.z + n.z * side * this.wallOffset);
          stakes.setMatrixAt(k++, sm);
        }
      }
      stakes.count = k;
      stakes.castShadow = true;
      this.group.add(stakes);
      return;
    }
    if (this.def.barrier === 'wood') {
      // rough wooden rail fence
      const wood = canvasTexture(64, 256, (ctx, w, h) => {
        noise(ctx, w, h, '#6b4a2b', 0.3, 3000, 2);
        ctx.fillStyle = 'rgba(0,0,0,0)';
        ctx.clearRect(0, 0, w, h);
        for (const [y0, y1] of [[0.08, 0.38], [0.55, 0.85]]) {
          ctx.fillStyle = '#6b4a2b';
          ctx.fillRect(y0 * w, 0, (y1 - y0) * w, h);
          ctx.strokeStyle = 'rgba(30,18,8,0.5)';
          for (let k = 0; k < 6; k++) { ctx.beginPath(); ctx.moveTo(y0 * w + Math.random() * (y1 - y0) * w, 0); ctx.lineTo(y0 * w + Math.random() * (y1 - y0) * w, h); ctx.stroke(); }
        }
        ctx.fillStyle = '#4a3220';
        for (let y = 0; y < h; y += 64) ctx.fillRect(0, y, w, 10); // posts
      }, { anisotropy: aniso });
      wood.wrapT = THREE.RepeatWrapping;
      wallMat = new THREE.MeshStandardMaterial({ map: wood, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95 });
      H = 0.95;
    }
    for (const side of [1, -1]) {
      this.ribbon(() => [side * this.wallOffset, 0, side * this.wallOffset, H], 6, wallMat, (i) => this.normals[i].clone().multiplyScalar(-side)).castShadow = true;
      this.ribbon(() => [side * this.wallOffset, H, side * (this.wallOffset + 0.5), H], 6, wallMat, () => up);
      this.ribbon(() => [side * (this.wallOffset + 0.5), H, side * (this.wallOffset + 0.5), 0], 6, wallMat, (i) => this.normals[i].clone().multiplyScalar(side));
    }
  }

  /**
   * Double steel armco: two galvanized W-beam rails (one merged mesh for both rails on both sides)
   * on spacer blocks and posts every ~4 m (one InstancedMesh). Rail faces sit exactly at wallOffset.
   */
  buildArmco() {
    const { N, points, normals } = this;
    const aniso = this.aniso;
    const galv = canvasTexture(256, 256, (ctx, w, h) => {
      noise(ctx, w, h, '#b9bdc0', 0.16, 26000, 1);
      // zinc spangle / weathering blotches
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle = Math.random() < 0.5 ? `rgba(255,255,255,${0.03 + Math.random() * 0.05})` : `rgba(60,58,52,${0.03 + Math.random() * 0.06})`;
        ctx.beginPath();
        ctx.ellipse(Math.random() * w, Math.random() * h, 3 + Math.random() * 14, 3 + Math.random() * 30, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // grime streaks running down the profile (u = across the rail), darker toward the bottom edge
      for (let i = 0; i < 50; i++) {
        const y = Math.random() * h;
        const g = ctx.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0, 'rgba(50,44,36,0.18)');
        g.addColorStop(0.6, 'rgba(50,44,36,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, y, w, 1 + Math.random() * 4);
      }
      // bolt-splice joint every rail length (texture covers 4 m, a splice per ~4 m)
      ctx.fillStyle = 'rgba(40,40,40,0.35)';
      ctx.fillRect(0, 0, w, 2);
      ctx.fillStyle = 'rgba(30,30,30,0.7)';
      for (const u of [0.3, 0.7]) for (const v of [4, 12]) { ctx.beginPath(); ctx.arc(u * w, v, 2.2, 0, Math.PI * 2); ctx.fill(); }
    }, { anisotropy: aniso });
    galv.wrapS = galv.wrapT = THREE.RepeatWrapping;
    const galvRough = canvasTexture(128, 128, (ctx, w, h) => noise(ctx, w, h, '#8a8a8a', 0.5, 12000, 2), { srgb: false, anisotropy: aniso });
    galvRough.wrapS = galvRough.wrapT = THREE.RepeatWrapping;
    const railMat = new THREE.MeshStandardMaterial({
      map: galv, roughnessMap: galvRough, color: 0xd8dcdf, metalness: 0.8, roughness: 0.48, side: THREE.DoubleSide,
    });

    // W-beam cross-section: [outward depth d, height y] relative to rail centre. Two ridges face the track.
    const prof = [[0.075, -0.158], [0.03, -0.14], [0.004, -0.105], [0, -0.075], [0.008, -0.045], [0.042, -0.012], [0.046, 0],
      [0.042, 0.012], [0.008, 0.045], [0, 0.075], [0.004, 0.105], [0.03, 0.14], [0.075, 0.158]];
    const P = prof.length;
    const pn = prof.map((_, j) => {
      const a = prof[Math.max(0, j - 1)], b = prof[Math.min(P - 1, j + 1)];
      const td = b[0] - a[0], ty = b[1] - a[1];
      let nd = ty, nyy = -td;
      if (nd > 0) { nd = -nd; nyy = -nyy; } // face the track (negative outward depth)
      const l = Math.hypot(nd, nyy);
      return [nd / l, nyy / l];
    });
    const railYs = [0.5, 0.86];
    const pos = [], nor = [], uv = [], idx = [];
    const vScale = 1 / 4;
    for (const side of [1, -1]) {
      for (const yc of railYs) {
        const base = pos.length / 3;
        for (let i = 0; i <= N; i++) {
          const k = i % N;
          const p = points[k], n = normals[k];
          const ox = n.x * side, oz = n.z * side;
          for (let j = 0; j < P; j++) {
            const off = this.wallOffset + prof[j][0];
            pos.push(p.x + ox * off, p.y + yc + prof[j][1], p.z + oz * off);
            nor.push(ox * pn[j][0], pn[j][1], oz * pn[j][0]);
            uv.push(j / (P - 1), i * this.spacing * vScale);
          }
        }
        // winding so the front face looks toward the track
        const A = new THREE.Vector3().fromArray(pos, base * 3);
        const B = new THREE.Vector3().fromArray(pos, (base + 1) * 3);
        const C = new THREE.Vector3().fromArray(pos, (base + P) * 3);
        const fn = new THREE.Vector3().fromArray(nor, base * 3);
        const flip = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A)).dot(fn) < 0;
        for (let i = 0; i < N; i++) {
          for (let j = 0; j < P - 1; j++) {
            const a = base + i * P + j, b = a + 1, c = a + P, d = c + 1;
            if (!flip) idx.push(a, b, c, b, d, c);
            else idx.push(a, c, b, b, c, d);
          }
        }
      }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    rg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    rg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    rg.setIndex(idx);
    const rails = new THREE.Mesh(rg, railMat);
    rails.castShadow = rails.receiveShadow = true;
    this.group.add(rails);

    // posts (local +X = outward) with a spacer block behind each rail
    const parts = [];
    const post = new THREE.BoxGeometry(0.11, 1.32, 0.16);
    post.translate(0.27, 1.0 - 0.66 - 0.22, 0); // 22 cm buried, top just above the upper rail
    parts.push(post);
    for (const yc of railYs) {
      const blk = new THREE.BoxGeometry(0.17, 0.26, 0.12);
      blk.translate(0.135, yc, 0);
      parts.push(blk);
    }
    const postGeo = mergeGeometries(parts);
    const postMat = new THREE.MeshStandardMaterial({ map: galv, color: 0xc4c8cb, metalness: 0.5, roughness: 0.6 });
    const step = Math.max(1, Math.round(4 / this.spacing));
    const cnt = Math.ceil(N / step) * 2;
    const posts = new THREE.InstancedMesh(postGeo, postMat, cnt);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), yAxis = new THREE.Vector3(0, 1, 0);
    let k = 0;
    for (let i = 0; i < N; i += step) {
      const p = points[i], n = normals[i];
      for (const side of [1, -1]) {
        // frame local +X is -normal at heading; flip for the +normal side
        q.setFromAxisAngle(yAxis, this.headings[i] + (side > 0 ? Math.PI : 0));
        m.compose(new THREE.Vector3(p.x + n.x * side * this.wallOffset, p.y, p.z + n.z * side * this.wallOffset), q, one);
        posts.setMatrixAt(k++, m);
      }
    }
    posts.count = k;
    posts.castShadow = true;
    posts.receiveShadow = true;
    this.group.add(posts);
  }

  /**
   * Street-circuit barriers: concrete blocks (real PBR concrete) with sponsor panels painted on the track face,
   * and a debris catch-fence on top. Collision stays at wallOffset (the inner face).
   */
  buildConcreteWalls() {
    const up = new THREE.Vector3(0, 1, 0);
    const W = this.wallOffset, H = 1.15, T = 0.6;
    const face = extraPbr('concrete', [0.45, 1], { color: 0xa9aaa8, normalScale: new THREE.Vector2(0.8, 0.8) });
    const cap = extraPbr('concrete', [0.25, 1], { color: 0xa9aaa8 });
    // painted sponsor panels along the wall (rotated text: canvas x = up the wall, canvas y = along the track)
    const panels = canvasTexture(64, 4096, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      BRANDS.forEach((b, k) => {
        const y0 = k * 512;
        ctx.fillStyle = b.bg;
        ctx.fillRect(4, y0 + 8, w - 8, 496);
        ctx.save();
        ctx.translate(w / 2, y0 + 256);
        ctx.rotate(Math.PI / 2);
        ctx.fillStyle = b.fg;
        ctx.font = 'bold italic 40px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.name, 0, 2);
        ctx.restore();
      });
    }, { anisotropy: this.aniso });
    panels.wrapT = THREE.RepeatWrapping;
    const panelsL = panels.clone();
    panelsL.repeat.set(1, -1); // the left wall is seen from the other side: flip so the text reads left-to-right
    const panelMat = (map) => new THREE.MeshStandardMaterial({
      map, transparent: true, depthWrite: false, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      emissive: 0xffffff, emissiveMap: map, emissiveIntensity: this.night ? 0.12 : 0,
    });
    for (const side of [1, -1]) {
      const inward = (i) => this.normals[i].clone().multiplyScalar(-side);
      this.ribbon(() => [side * W, 0, side * W, H], 3, face, inward).castShadow = true;
      this.ribbon(() => [side * W, H, side * (W + T), H], 3, cap, () => up);
      this.ribbon(() => [side * (W + T), H, side * (W + T), 0], 3, face, (i) => this.normals[i].clone().multiplyScalar(side));
      this.ribbon(() => [side * (W - 0.01), 0.12, side * (W - 0.01), H - 0.1], 64, panelMat(side > 0 ? panels : panelsL), inward).renderOrder = 1;
    }
    // debris fence: wire mesh panels on posts
    const wire = canvasTexture(64, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(200,205,210,1)';
      ctx.lineWidth = 2.2;
      for (let k = -1; k <= 2; k++) {
        ctx.beginPath(); ctx.moveTo(k * w / 2, 0); ctx.lineTo(k * w / 2 + w, h); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(k * w / 2 + w, 0); ctx.lineTo(k * w / 2, h); ctx.stroke();
      }
    }, { anisotropy: this.aniso });
    wire.wrapS = wire.wrapT = THREE.RepeatWrapping;
    wire.repeat.set(9, 1);
    const fenceMat = new THREE.MeshStandardMaterial({ map: wire, alphaTest: 0.35, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.45 });
    const FH = 3.4, FO = W + 0.3;
    for (const side of [1, -1]) this.ribbon(() => [side * FO, H, side * FO, H + FH], 0.36, fenceMat, (i) => this.normals[i].clone().multiplyScalar(-side));
    const step = Math.max(1, Math.round(4 / this.spacing));
    const postGeo = new THREE.BoxGeometry(0.1, FH + 0.15, 0.1);
    postGeo.translate(0, H + FH / 2, 0);
    const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ color: 0x55585e, metalness: 0.7, roughness: 0.4 }), Math.ceil(this.N / step) * 2);
    let k = 0;
    for (let i = 0; i < this.N; i += step) for (const side of [1, -1]) posts.setMatrixAt(k++, this.frameMatrix(i, side * (FO + 0.06)));
    posts.count = k;
    posts.castShadow = true;
    this.group.add(posts);
  }

  /** Ploughed snow banked up behind the armco on the mountain pass. */
  buildSnowbanks() {
    const up = new THREE.Vector3(0, 1, 0);
    const W = this.wallOffset;
    const snow = extraPbr('snow', [0.8, 1.5], { color: 0xf4f7ff, normalScale: new THREE.Vector2(1.3, 1.3) });
    for (const side of [1, -1]) {
      this.ribbon(() => [side * (W + 0.4), -0.08, side * (W + 2.3), 0.8], 6, snow, () => up);
      this.ribbon(() => [side * (W + 2.3), 0.8, side * (W + 5.5), -0.3], 6, snow, () => up);
    }
  }

  buildGround() {
    const sand = this.def.ground === 'sand';
    const tex = canvasTexture(512, 512, (ctx, w, h) => {
      noise(ctx, w, h, sand ? '#c08a5a' : '#4d7a2e', 0.28, 50000, 2);
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = sand ? 'rgba(120,70,40,0.08)' : 'rgba(30,60,10,0.1)';
        ctx.beginPath();
        ctx.arc(Math.random() * w, Math.random() * h, 20 + Math.random() * 60, 0, Math.PI * 2);
        ctx.fill();
      }
    }, { repeat: [300, 300], anisotropy: this.aniso });
    const fallback = new THREE.MeshStandardMaterial({
      map: tex, roughness: 1,
      normalMap: noiseNormalMap(256, 4, { repeat: [300, 300], anisotropy: this.aniso }), normalScale: new THREE.Vector2(1, 1),
    });
    const city = this.def.ground === 'city', snow = this.def.ground === 'snow';
    let mat = pbrMaterial(sand ? 'sand' : 'grass', sand ? [400, 400] : [260, 260], { normalScale: new THREE.Vector2(1.2, 1.2) }) ?? fallback;
    if (city) mat = pbrMaterial('asphalt', [700, 700], { color: 0x34363c, roughness: 0.55, normalScale: new THREE.Vector2(0.6, 0.6), envMapIntensity: 1.4 }) ?? fallback;
    if (snow) mat = extraPbr('snow', [1, 1], { color: 0xf2f5ff, normalScale: new THREE.Vector2(1.1, 1.1) });
    // Subdivided on purpose: a 6 km plane made of only 2 triangles gets clipped by the near plane into
    // huge screen-space triangles whose interpolated depth is too imprecise to keep the road/kerb/run-off
    // ribbons (2-5 cm above) in front at low camera angles - the ground then paints over the asphalt.
    // ~47 m tiles keep the rasterizer's depth error far below that gap; the small drop adds margin.
    let g;
    if (this.terrain) {
      // rolling terrain; flat (12 cm under the road) next to the track
      const size = this.hilly ? 4000 : 6000;
      const segs = this.hilly ? 256 : 360;
      const geo = new THREE.PlaneGeometry(size, size, segs, segs);
      geo.rotateX(-Math.PI / 2);
      const pa = geo.attributes.position;
      for (let i = 0; i < pa.count; i++) pa.setY(i, this.groundY(pa.getX(i), pa.getZ(i)));
      geo.computeVertexNormals();
      const rep = size / (sand ? 15 : snow ? 7 : 23);
      for (const t of [mat.map, mat.normalMap, mat.aoMap, mat.roughnessMap]) if (t) t.repeat.set(rep, rep);
      this.terrainShader(mat);
      g = new THREE.Mesh(geo, mat);
    } else {
      g = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000, 128, 128), mat);
      g.rotation.x = -Math.PI / 2;
      g.position.y = -0.02;
    }
    g.receiveShadow = true;
    this.group.add(g);
  }

  /**
   * Terrain shading: anti-tiling (second rotated sample blended by world-space noise), large-scale
   * brightness / dryness variation, and the 'dirt' set blended in on steep slopes (world normal y).
   */
  terrainShader(mat) {
    const snow = this.def.ground === 'snow';
    const dirtSrc = snow ? assets.tex.rock?.diff : assets.tex.dirt?.diff; // snow: bare grey rock on steep faces
    if (!mat.map || !dirtSrc) return;
    const dirt = dirtSrc.clone();
    dirt.wrapS = dirt.wrapT = THREE.RepeatWrapping;
    dirt.anisotropy = 8;
    dirt.needsUpdate = true;
    const sand = this.def.ground === 'sand';
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uDirt = { value: dirt };
      sh.vertexShader = 'varying vec3 vTWP;\nvarying vec3 vTWN;\n' + sh.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vTWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vTWN = normalize(mat3(modelMatrix) * objectNormal);`,
      );
      sh.fragmentShader = `varying vec3 vTWP;
varying vec3 vTWN;
uniform sampler2D uDirt;
float tHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float tNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), f.x), mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float tFbm(vec2 p) { return tNoise(p) * 0.55 + tNoise(p * 2.13 + 7.1) * 0.3 + tNoise(p * 4.7 + 3.3) * 0.15; }
` + sh.fragmentShader.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec2 tuv = vMapUv;
          vec3 c1 = texture2D(map, tuv).rgb;
          vec3 c2 = texture2D(map, mat2(0.8, -0.6, 0.6, 0.8) * tuv * 0.61 + vec2(0.31, 0.17)).rgb;
          vec2 wxz = vTWP.xz;
          float nA = tFbm(wxz / 38.0);
          vec3 gc = mix(c1, c2, smoothstep(0.35, 0.65, nA));
          gc *= mix(0.78, 1.15, tFbm(wxz / 170.0 + 11.0));
          float nP = tFbm(wxz / 260.0 + 3.0);
          ${sand || snow ? '' : 'gc *= vec3(0.9, 1.0, 0.8); // pull the olive photo texture a little greener'}
          gc = mix(gc, gc * vec3(${sand ? '1.05, 0.97, 0.9' : snow ? '1.0, 1.0, 1.0' : '1.06, 1.0, 0.84'}), smoothstep(0.55, 0.85, nP)); // drier patches
          gc = mix(gc, gc * vec3(${sand ? '0.92, 0.9, 0.88' : snow ? '0.9, 0.94, 1.02' : '0.82, 0.98, 0.78'}), smoothstep(0.45, 0.15, nP)); // lusher / darker patches
          vec3 dc = mix(texture2D(uDirt, wxz / 6.5).rgb, texture2D(uDirt, mat2(0.6, 0.8, -0.8, 0.6) * wxz / 15.0).rgb, 0.4);
          float slope = 1.0 - normalize(vTWN).y;
          ${snow ? `dc = vec3(dot(dc, vec3(0.3, 0.59, 0.11))) * vec3(0.78, 0.8, 0.86) * 1.2;
          float dirtW = smoothstep(0.12, 0.3, slope + (nA - 0.5) * 0.12);` : 'float dirtW = smoothstep(0.012, 0.05, slope + (nA - 0.5) * 0.02);'}
          diffuseColor.rgb *= mix(gc, dc, dirtW);
        #endif`,
      );
    };
  }

  /** Object3D placed at sample i, rotated so local +Z follows the track and +X is the track normal. */
  frameAt(i, lateral = 0) {
    const o = new THREE.Group();
    const p = this.points[i];
    const n = this.normals[i];
    o.position.set(p.x + n.x * lateral, p.y, p.z + n.z * lateral);
    o.rotation.y = this.headings[i];
    return o;
  }

  buildStart() {
    const f = this.frameAt(0);
    const checker = canvasTexture(256, 32, (ctx, w, h) => {
      const s = 16;
      for (let x = 0; x < w / s; x++) for (let y = 0; y < h / s; y++) {
        ctx.fillStyle = (x + y) % 2 ? '#111' : '#f5f5f5';
        ctx.fillRect(x * s, y * s, s, s);
      }
    });
    const line = new THREE.Mesh(new THREE.PlaneGeometry(this.roadHalf * 2, 2.25), new THREE.MeshStandardMaterial({ map: checker, roughness: 0.6 }));
    line.rotation.x = -Math.PI / 2;
    line.position.y = 0.045;
    line.receiveShadow = true;
    f.add(line);

    const metal = new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.8, roughness: 0.35 });
    for (const s of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 9, 0.9), metal);
      pillar.position.set(s * (this.wallOffset - 0.6), 4.5, 0);
      pillar.castShadow = true;
      f.add(pillar);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(this.wallOffset * 2, 1.8, 1.2), metal);
    beam.position.y = 8.6;
    beam.castShadow = true;
    f.add(beam);
    const banner = canvasTexture(1024, 64, (ctx, w, h) => {
      ctx.fillStyle = '#050608';
      ctx.fillRect(0, 0, w, h);
      ctx.font = 'bold italic 44px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ff3b3b';
      ctx.fillText('TURBO RUSH  ·  START / FINISH  ·  TURBO RUSH', w / 2, h / 2 + 2);
    });
    const bannerMat = new THREE.MeshStandardMaterial({ map: banner, emissive: 0xffffff, emissiveMap: banner, emissiveIntensity: 1.6 });
    for (const z of [-0.61, 0.61]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(this.wallOffset * 2 - 2, 1.4), bannerMat);
      p.position.set(0, 8.6, z);
      if (z < 0) p.rotation.y = Math.PI;
      f.add(p);
    }
    this.group.add(f);
  }

  buildPoles() {
    const step = 40;
    const count = Math.floor(this.N / step);
    const poleGeo = new THREE.CylinderGeometry(0.15, 0.2, 10, 8);
    poleGeo.translate(0, 5, 0);
    const lampGeo = new THREE.BoxGeometry(1.6, 0.25, 0.6);
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x555a60, metalness: 0.7, roughness: 0.4 }), count);
    const lamps = new THREE.InstancedMesh(lampGeo, new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffd9a0, emissiveIntensity: this.def.atmosphere.elevation < 10 ? 6 : 1.2 }), count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    for (let k = 0; k < count; k++) {
      const i = k * step + 20;
      const side = k % 2 ? 1 : -1;
      const p = this.points[i];
      const n = this.normals[i];
      const pos = new THREE.Vector3(p.x + n.x * side * (this.wallOffset + 2), p.y, p.z + n.z * side * (this.wallOffset + 2));
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.headings[i]);
      m.compose(pos, q, one);
      poles.setMatrixAt(k, m);
      pos.addScaledVector(n, -side * 0.8);
      pos.y = p.y + 10;
      m.compose(pos, q, one);
      lamps.setMatrixAt(k, m);
    }
    poles.castShadow = true;
    this.group.add(poles, lamps);
  }

  /**
   * Covered grandstand before the line: stepped concrete terraces, rows of instanced seats, a seated crowd
   * (instanced body + head cards), steel cantilever roof trusses. ~6 draw calls in total.
   */
  buildGrandstand() {
    const i0 = this.N - 20;
    const M = this.frameMatrix(i0, -(this.wallOffset + 4)); // -normal side: local +X points away from the track
    const k = this.kit;
    const len = 72, rows = 10, rowD = 1.1, rowH = 0.6, base = 1.7, x0 = 0.4;
    const topH = base + rows * rowH, backX = x0 + rows * rowD;
    // front parapet, terraces, back wall, end walls, stair cores, foundation
    k.box('paint', x0, base + 0.95, len, x0 / 2, (base + 0.95) / 2 - 0.5, 0, 0xc9c7c0, M);
    k.box('paint', backX + 1, 0.6, len + 1, backX / 2, -0.3, 0, 0x8d8b86, M);
    for (let r = 0; r < rows; r++) {
      const h = base + r * rowH;
      k.box('paint', rowD, h + 0.5, len, x0 + rowD * (r + 0.5), (h + 0.5) / 2 - 0.5, 0, r % 2 ? 0xa3a19b : 0x9a9892, M);
    }
    k.box('paint', 0.45, topH + 3.2, len + 0.9, backX + 0.22, (topH + 3.2) / 2, 0, 0x7c838c, M);
    for (const s of [-1, 1]) {
      k.box('paint', backX + 0.45, topH + 1.4, 0.45, (backX + 0.45) / 2, (topH + 1.4) / 2, s * (len / 2 + 0.22), 0x7c838c, M);
      k.box('paint', 3.4, topH + 3.2, 4.2, backX + 2.1, (topH + 3.2) / 2, s * (len / 2 - 6), 0x8a9098, M); // stair tower
    }
    // roof: columns at the back, cantilevered trusses reaching over the seats, a gently sloped roof sheet
    const roofY = topH + 4.2, front = -2.2;
    for (let z = -len / 2; z <= len / 2 + 0.01; z += 12) {
      k.box('metal', 0.45, roofY + 1.6, 0.45, backX + 0.9, (roofY + 1.6) / 2, z, 0x3c4148, M);
      k.beam('metal', backX + 0.9, roofY + 1.5, front, roofY + 0.9, z, 0.28, 0x3c4148, M); // top chord
      k.beam('metal', backX + 0.9, roofY - 1.1, front + 3, roofY + 0.6, z, 0.24, 0x3c4148, M); // bottom chord
      const n = 6;
      for (let j = 0; j < n; j++) { // web diagonals
        const t0 = j / n, t1 = (j + 1) / n;
        const xa = THREE.MathUtils.lerp(backX + 0.9, front + 3, t0), ya = THREE.MathUtils.lerp(roofY - 1.1, roofY + 0.6, t0);
        const xb = THREE.MathUtils.lerp(backX + 0.9, front, t1), yb = THREE.MathUtils.lerp(roofY + 1.5, roofY + 0.9, t1);
        k.beam('metal', xa, ya, xb, yb, z, 0.12, 0x5a6068, M);
      }
    }
    for (const yy of [roofY + 1.5, roofY + 0.9]) k.box('metal', 0.2, 0.2, len, yy > roofY + 1 ? backX + 0.9 : front, yy, 0, 0x3c4148, M); // purlins
    const slope = Math.atan2(0.6, backX + 0.9 - front);
    k.box('paint', backX + 3.4 - front, 0.16, len + 3, (backX + 0.9 + front) / 2, roofY + 1.28, 0, 0xe4e7ea, M, slope);
    k.box('paint', 0.12, 0.9, len + 3, front - 0.05, roofY + 0.95, 0, 0x1d2a44, M); // fascia
    // sponsor band on the parapet facing the track
    const adGeos = [];
    for (let z = -len / 2 + 4; z <= len / 2 - 4; z += 8.2) {
      const g = atlasRow(new THREE.PlaneGeometry(8, 1), Math.floor(Math.random() * 8));
      g.rotateY(-Math.PI / 2);
      g.translate(-0.02, base - 0.05, z);
      g.applyMatrix4(M);
      adGeos.push(g);
    }
    this.addAdGeometry(adGeos);

    // seats + crowd
    const seatParts = [new THREE.BoxGeometry(0.42, 0.07, 0.44), new THREE.BoxGeometry(0.06, 0.42, 0.44), new THREE.BoxGeometry(0.08, 0.36, 0.08)];
    seatParts[0].translate(0, 0.42, 0);
    seatParts[1].translate(0.2, 0.62, 0);
    seatParts[2].translate(0, 0.2, 0);
    const seatGeo = mergeGeometries(seatParts);
    const spots = [];
    for (let r = 0; r < rows; r++) {
      for (let z = -len / 2 + 0.6; z < len / 2 - 0.5; z += 0.55) {
        if (((z + len / 2) % 12) < 1.3) continue; // aisles
        spots.push([x0 + rowD * (r + 0.5) + 0.12, base + r * rowH, z, Math.floor((z + len / 2) / 12)]);
      }
    }
    const seatCols = [0xc4161c, 0x1f5fbf, 0xf0b400, 0x1f5fbf, 0xc4161c, 0x2e8b57];
    const seats = new THREE.InstancedMesh(seatGeo, new THREE.MeshStandardMaterial({ roughness: 0.55 }), spots.length);
    const people = spots.filter(() => Math.random() < 0.68);
    const bodyTex = canvasTexture(64, 96, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); // shoulders + torso
      ctx.moveTo(10, h); ctx.lineTo(8, 34); ctx.quadraticCurveTo(10, 14, 32, 12); ctx.quadraticCurveTo(54, 14, 56, 34); ctx.lineTo(54, h); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(8, 62, 48, 34); // lap / shadow
    });
    const headTex = canvasTexture(32, 32, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.ellipse(16, 17, 11, 14, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(40,28,18,0.85)'; // hair
      ctx.beginPath(); ctx.ellipse(16, 9, 11, 7, 0, Math.PI, 0); ctx.fill();
    });
    const bodyGeo = new THREE.PlaneGeometry(0.5, 0.72);
    bodyGeo.rotateY(-Math.PI / 2);
    bodyGeo.translate(0.05, 0.75, 0);
    const headGeo = new THREE.PlaneGeometry(0.24, 0.28);
    headGeo.rotateY(-Math.PI / 2);
    headGeo.translate(0.04, 1.24, 0);
    const cardMat = (map) => new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
    const bodies = new THREE.InstancedMesh(bodyGeo, cardMat(bodyTex), people.length);
    const heads = new THREE.InstancedMesh(headGeo, cardMat(headTex), people.length);
    const m = new THREE.Matrix4(), t = new THREE.Matrix4(), col = new THREE.Color();
    const shirts = [0xd62828, 0xf77f00, 0xfcbf49, 0x2a9d8f, 0x264653, 0xe9ecef, 0x1d3557, 0x6a4c93, 0x111111, 0x3a86ff];
    spots.forEach(([x, y, z, sec], j) => {
      t.makeTranslation(x, y, z);
      m.multiplyMatrices(M, t);
      seats.setMatrixAt(j, m);
      seats.setColorAt(j, col.set(seatCols[sec % seatCols.length]));
    });
    people.forEach(([x, y, z], j) => {
      const sc = 0.9 + Math.random() * 0.2;
      t.makeTranslation(x + (Math.random() - 0.5) * 0.08, y + (Math.random() < 0.12 ? 0.25 : 0), z + (Math.random() - 0.5) * 0.08); // some are standing up
      t.multiply(new THREE.Matrix4().makeScale(sc, sc, sc));
      m.multiplyMatrices(M, t);
      bodies.setMatrixAt(j, m);
      heads.setMatrixAt(j, m);
      bodies.setColorAt(j, col.set(shirts[Math.floor(Math.random() * shirts.length)]).multiplyScalar(0.8 + Math.random() * 0.3));
      heads.setColorAt(j, col.setHSL(0.06 + Math.random() * 0.03, 0.45, 0.25 + Math.random() * 0.45));
    });
    seats.castShadow = seats.receiveShadow = true;
    bodies.receiveShadow = heads.receiveShadow = true;
    this.group.add(seats, bodies, heads);
  }

  /** One merged, emissive-capable mesh for every sponsor board (shared atlas). */
  addAdGeometry(list) {
    if (!list.length) return;
    if (!this.adMat) {
      const map = adAtlasTexture(this.aniso);
      map.wrapS = THREE.RepeatWrapping;
      this.adMat = new THREE.MeshStandardMaterial({ map, roughness: 0.5, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: this.night ? 1.1 : 0.08 });
    }
    for (const g of list) for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
    const mesh = new THREE.Mesh(mergeGeometries(list), this.adMat);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /**
   * Pit building + race-control tower on the +normal side after the line (valley / canyon): garages with team
   * boards (canvas facade), glass hospitality level, overhanging canopy, tower with a glass control room.
   */
  buildPits() {
    const iC = 34;
    const M = this.frameMatrix(iC, this.wallOffset + 6); // local +X points back toward the track
    const k = this.kit;
    const L = 96, D = 16, H = 7.5;
    k.box('paint', D, H, L, -D / 2, H / 2 - 0.3, 0, 0xd6d9dc, M);
    k.box('paint', D + 1.6, 0.4, L + 1.6, -D / 2 + 0.4, H + 0.1, 0, 0x2d3238, M);
    k.box('glass', D - 5, 3.4, L - 12, -D / 2 - 1.5, H + 0.3 + 1.7, 0, 0x2a4656, M);
    for (let z = -L / 2 + 6; z <= L / 2 - 6 + 0.01; z += 6) k.box('metal', 0.14, 3.4, 0.14, -D / 2 - 1.5 + (D - 5) / 2 + 0.05, H + 2, z, 0x9aa0a8, M); // mullions
    k.box('paint', D - 3.6, 0.32, L - 10, -D / 2 - 1.5, H + 3.9, 0, 0xe9ebed, M);
    k.box('metal', 3.2, 0.2, L, 1.6, 4.7, 0, 0x8f969e, M); // canopy over the garage fronts
    for (let z = -L / 2 + 4; z <= L / 2 - 4 + 0.01; z += 11) k.box('metal', 0.14, 0.14, 3.2, 1.6, 4.55, z, 0x5a6068, M);
    // tower
    const tz = L / 2 + 7;
    k.box('paint', 5, 19, 5, -5, 9.2, tz, 0xc9ced4, M);
    k.box('paint', 9.6, 0.5, 9.6, -5, 18.6, tz, 0x2d3238, M);
    k.box('glass', 9, 3.8, 9, -5, 20.8, tz, 0x1c3644, M);
    k.box('paint', 10.2, 0.55, 10.2, -5, 22.95, tz, 0x2d3238, M);
    k.box('metal', 0.16, 7, 0.16, -5, 26.7, tz, 0x9aa0a8, M);
    k.box('glow', 0.35, 0.35, 0.35, -5, 30.3, tz, 0xff2020, M);
    // garages facade (plane facing +X = the track)
    const bays = 12;
    const facade = canvasTexture(2048, 160, (ctx, w, h) => {
      ctx.fillStyle = '#e2e5e8';
      ctx.fillRect(0, 0, w, h);
      const bw = w / bays;
      const teams = ['#c8102e', '#0050b5', '#00843d', '#ffb81c', '#5c068c', '#e35205', '#101820', '#00a3e0'];
      for (let b = 0; b < bays; b++) {
        const x = b * bw;
        ctx.fillStyle = '#9aa0a6';
        ctx.fillRect(x, 0, 3, h);
        const open = Math.random() < 0.4;
        // door / open garage
        if (open) {
          const g = ctx.createLinearGradient(0, 44, 0, h);
          g.addColorStop(0, '#f4f1e6');
          g.addColorStop(1, '#4a4d52');
          ctx.fillStyle = g;
        } else ctx.fillStyle = '#b7bcc1';
        ctx.fillRect(x + 10, 44, bw - 20, h - 44);
        if (!open) { ctx.fillStyle = 'rgba(0,0,0,0.12)'; for (let y = 48; y < h; y += 7) ctx.fillRect(x + 10, y, bw - 20, 2); }
        // team board above the door
        ctx.fillStyle = teams[b % teams.length];
        ctx.fillRect(x + 14, 8, bw - 28, 28);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 22px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${BRANDS[b % BRANDS.length].name}  ${b + 1}`, x + bw / 2, 23);
      }
    }, { anisotropy: this.aniso });
    const fg = new THREE.PlaneGeometry(L, H - 0.3);
    fg.rotateY(Math.PI / 2);
    fg.translate(0.02, (H - 0.3) / 2 - 0.3, 0);
    const fm = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ map: facade, roughness: 0.6, emissive: 0xffffff, emissiveMap: facade, emissiveIntensity: this.night ? 0.5 : 0.04 }));
    fm.applyMatrix4(M);
    fm.receiveShadow = true;
    this.group.add(fm);
    // RACE CONTROL sign on the tower
    const sign = canvasTexture(512, 96, (ctx, w, h) => {
      ctx.fillStyle = '#10151c';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 54px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('RACE CONTROL', w / 2, h / 2 + 2);
    });
    const sg = new THREE.PlaneGeometry(4.8, 0.9);
    sg.rotateY(Math.PI / 2);
    sg.translate(-2.47, 17.3, tz);
    const sm = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ map: sign, emissive: 0xffffff, emissiveMap: sign, emissiveIntensity: 0.9 }));
    sm.applyMatrix4(M);
    this.group.add(sm);
  }

  /** Sponsor boards on the straights, tyre walls on the outside of corners, marshal posts. */
  buildTrackside() {
    const { N } = this;
    const W = this.wallOffset;
    const city = this.def.ground === 'city';
    const nearStart = (i, a, b) => i < a || i > N - b;
    // --- sponsor boards behind the barrier on straights (city: the walls carry painted panels instead)
    if (!city) {
      const ads = [];
      const k = this.kit;
      let side = 1;
      for (let i = 30; i < N - 10; i += 27) {
        if (Math.abs(this.turnAt(i, 3)) > 0.06) continue;
        side = -side;
        const lat = side * (W + 1.05);
        const M = this.frameMatrix(i, lat);
        const g = atlasRow(new THREE.PlaneGeometry(8, 1.05), (i * 7) % 8);
        g.rotateY(side > 0 ? Math.PI / 2 : -Math.PI / 2);
        g.translate(side > 0 ? 0.06 : -0.06, 1.05, 0);
        g.applyMatrix4(M);
        ads.push(g);
        k.box('paint', 0.08, 1.15, 8.1, 0, 1.05, 0, 0x22262b, M);
        for (const z of [-3.6, 3.6]) k.box('metal', 0.08, 1.6, 0.08, 0, 0.8, z, 0x6a7078, M);
      }
      this.addAdGeometry(ads);
    }

    // --- tyre walls behind the barrier on the outside of the tighter corners
    if (!city) {
      const tyreTex = canvasTexture(64, 128, (ctx, w, h) => {
        for (let t = 0; t < 4; t++) {
          const y = t * 32;
          ctx.fillStyle = t === 0 ? '#e9e9e9' : '#161616';
          ctx.fillRect(0, y, w, 32);
          ctx.fillStyle = t === 0 ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.06)';
          for (let g = 6; g < 30; g += 6) ctx.fillRect(0, y + g, w, 1);
          ctx.fillStyle = 'rgba(0,0,0,0.6)';
          ctx.fillRect(0, y + 30, w, 2);
        }
      }, { anisotropy: this.aniso });
      const stackGeo = new THREE.CylinderGeometry(0.31, 0.31, 1.0, 12);
      stackGeo.translate(0, 0.5, 0);
      const spots = [];
      for (let i = 0; i < N; i++) {
        if (nearStart(i, 8, 30)) continue;
        const turn = this.turnAt(i, 6);
        if (Math.abs(turn) < 0.3) continue;
        const s = Math.sign(turn);
        for (let j = 0; j < 3; j++) spots.push([i, s, (j - 1) * 0.66]);
      }
      if (spots.length) {
        const tyres = new THREE.InstancedMesh(stackGeo, new THREE.MeshStandardMaterial({ map: tyreTex, roughness: 0.92 }), spots.length);
        const col = new THREE.Color(), t = new THREE.Matrix4(), m = new THREE.Matrix4();
        spots.forEach(([i, s, along], j) => {
          t.makeTranslation(0, 0, along);
          m.multiplyMatrices(this.frameMatrix(i, s * (W + 0.68)), t);
          tyres.setMatrixAt(j, m);
          tyres.setColorAt(j, (j % 6) < 3 ? col.set(0xffffff) : col.set(0xd42020));
        });
        tyres.castShadow = tyres.receiveShadow = true;
        this.group.add(tyres);
      }
    }

    // --- marshal posts: orange booth, roof, flag, marshal in overalls
    if (!city) {
      const k = this.kit;
      let side = 1;
      for (let i = 80; i < N - 60; i += 160) {
        side = -side;
        const lat = side * (W + 3.4);
        const p = this.points[i], n = this.normals[i];
        const y = this.groundY(p.x + n.x * lat, p.z + n.z * lat);
        const M = this.frameMatrix(i, lat, Math.max(y, p.y - 0.12), side > 0 ? Math.PI : 0); // local +X toward the outside
        k.box('paint', 2.4, 0.2, 2.4, 0, 0.1, 0, 0x8a8a86, M);
        k.box('paint', 2.0, 2.3, 2.0, 0.1, 1.35, 0, 0xf07a1a, M);
        k.box('glass', 0.05, 0.8, 1.5, -0.92, 1.75, 0, 0x22333d, M);
        k.box('paint', 2.7, 0.14, 2.7, 0, 2.58, 0, 0xf1f1f1, M);
        k.box('paint', 2.05, 0.35, 2.05, 0.1, 2.35, 0, 0xffffff, M);
        k.box('metal', 0.06, 3.4, 0.06, -1.3, 1.7, 1.2, 0xbfc4c8, M);
        k.box('paint', 0.02, 0.6, 0.9, -1.3, 3.05, 1.67, 0xffd400, M); // yellow flag
        // marshal standing toward the track
        k.box('paint', 0.36, 0.8, 0.22, -1.6, 0.4, -0.5, 0xff6a00, M); // legs (overalls)
        k.box('paint', 0.44, 0.62, 0.26, -1.6, 1.11, -0.5, 0xff6a00, M); // torso
        k.box('paint', 0.46, 0.08, 0.28, -1.6, 1.0, -0.5, 0xd8d8d8, M); // reflective band
        const head = new THREE.SphereGeometry(0.12, 8, 6);
        head.translate(-1.6, 1.56, -0.5);
        k.add('paint', head, 0xc8946a, M);
        k.cyl('paint', 0.08, 0.45, -1.0, 0.23, 0.9, 0xd01010, M); // extinguisher
      }
    }
  }

  /** True when (x,z) is at least `clear` metres from the centreline. */
  isClear(x, z, clear) {
    const c2 = clear * clear;
    for (let i = 0; i < this.N; i += 3) {
      const p = this.points[i];
      if ((p.x - x) ** 2 + (p.z - z) ** 2 < c2) return false;
    }
    return true;
  }

  buildScenery() {
    if (this.def.scenery === 'city') { this.buildCity(); return; }
    const box = new THREE.Box3().setFromPoints(this.points).expandByScalar(350);
    const alpine = this.def.scenery === 'alpine';
    const forest = this.def.scenery === 'forest' || alpine;
    const count = Math.floor((forest ? 1700 : 900) * this.sceneryAmount);
    const spots = [];
    let tries = 0;
    while (spots.length < count && tries < count * 6) {
      tries++;
      const x = THREE.MathUtils.lerp(box.min.x, box.max.x, Math.random());
      const z = THREE.MathUtils.lerp(box.min.z, box.max.z, Math.random());
      if (this.isClear(x, z, this.wallOffset + (alpine ? 7 : forest ? 4 : 10))) spots.push([x, z]);
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const color = new THREE.Color();
    const yAxis = new THREE.Vector3(0, 1, 0);

    if (alpine) this.buildAlpine();
    if (this.def.scenery === 'trees' || forest) {
      const trunkGeo = new THREE.CylinderGeometry(0.16, 0.36, 4.8, 8);
      trunkGeo.translate(0, 2.4, 0);
      // Leaf-card canopies (how racing games draw foliage): alpha-textured cards on a shell,
      // with normals pointing out from the canopy centre so the tree shades like a soft volume.
      const cards = (layout) => {
        const parts = [];
        for (const { cx, cy, cz, r, n, w, h, droop = 0 } of layout) {
          for (let k = 0; k < n; k++) {
            const g = new THREE.PlaneGeometry(w, h);
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(THREE.MathUtils.lerp(-0.35, 0.95, Math.random()));
            const dir = new THREE.Vector3(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta));
            g.rotateX(-droop);
            g.rotateY(Math.random() * Math.PI);
            g.rotateZ((Math.random() - 0.5) * 0.6);
            g.translate(cx + dir.x * r, cy + dir.y * r * 0.8, cz + dir.z * r);
            const nrm = g.attributes.normal;
            const pos = g.attributes.position;
            for (let v = 0; v < nrm.count; v++) {
              const d = new THREE.Vector3(pos.getX(v) - cx, (pos.getY(v) - cy) * 0.6 + 0.4, pos.getZ(v) - cz).normalize();
              nrm.setXYZ(v, d.x, d.y, d.z);
            }
            parts.push(g);
          }
        }
        return mergeGeometries(parts);
      };
      const leafGeo = cards([
        { cx: 0, cy: 4.6, cz: 0, r: 2.0, n: 26, w: 2.8, h: 2.4 },
        { cx: 0, cy: 4.6, cz: 0, r: 1.0, n: 10, w: 2.6, h: 2.2 },
        { cx: 1.0, cy: 5.6, cz: 0.5, r: 1.3, n: 9, w: 2.2, h: 2.0 },
        { cx: -0.9, cy: 5.3, cz: -0.7, r: 1.3, n: 9, w: 2.2, h: 2.0 },
        { cx: 0, cy: 6.5, cz: 0, r: 1.0, n: 7, w: 2.0, h: 1.8 },
      ]);
      const pineGeo = cards([
        { cx: 0, cy: 3.4, cz: 0, r: 2.2, n: 10, w: 2.4, h: 1.6, droop: 0.5 },
        { cx: 0, cy: 5.2, cz: 0, r: 1.7, n: 9, w: 2.0, h: 1.5, droop: 0.5 },
        { cx: 0, cy: 6.9, cz: 0, r: 1.2, n: 8, w: 1.6, h: 1.4, droop: 0.45 },
        { cx: 0, cy: 8.4, cz: 0, r: 0.6, n: 6, w: 1.1, h: 1.3, droop: 0.3 },
      ]);
      const foliageTex = (pine, snowy = false) => canvasTexture(256, 256, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        const n = pine ? 900 : 420;
        for (let k = 0; k < n; k++) {
          // denser in the middle, ragged at the edge
          const a = Math.random() * Math.PI * 2;
          const rr = Math.sqrt(Math.random()) * w * 0.46;
          const x = w / 2 + Math.cos(a) * rr;
          const y = h / 2 + Math.sin(a) * rr * 0.85;
          const shade = 0.55 + Math.random() * 0.45 - (rr / w) * 0.3;
          const g = Math.round((pine ? 95 : 120) * shade + 20);
          ctx.fillStyle = `rgb(${Math.round(g * (pine ? 0.35 : 0.5))},${g},${Math.round(g * 0.3)})`;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(Math.random() * Math.PI);
          ctx.beginPath();
          if (pine) ctx.ellipse(0, 0, 9, 1.4, 0, 0, Math.PI * 2);
          else ctx.ellipse(0, 0, 6 + Math.random() * 3, 3 + Math.random() * 1.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        if (snowy) {
          // snow lying on the upper side of each bough (canvas top = card top)
          for (let k = 0; k < 260; k++) {
            const a = Math.random() * Math.PI * 2;
            const rr = Math.sqrt(Math.random()) * w * 0.42;
            const x = w / 2 + Math.cos(a) * rr;
            const y = h / 2 + Math.sin(a) * rr * 0.85 - h * 0.08;
            if (y > h * 0.62) continue;
            const b = 215 + Math.random() * 40;
            ctx.fillStyle = `rgb(${b - 8},${b - 3},${b})`;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate((Math.random() - 0.5) * 0.6);
            ctx.beginPath();
            ctx.ellipse(0, 0, 7 + Math.random() * 7, 2 + Math.random() * 2.5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }, { anisotropy: this.aniso });
      const bark = canvasTexture(64, 256, (ctx, w, h) => {
        noise(ctx, w, h, '#4a3525', 0.3, 3000, 2);
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        for (let x = 0; x < w; x += 6 + Math.random() * 6) { ctx.lineWidth = 1 + Math.random() * 2; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + (Math.random() - 0.5) * 8, h); ctx.stroke(); }
      }, { anisotropy: this.aniso });
      const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ map: bark, roughness: 1 }), spots.length);
      const leafMat = new THREE.MeshStandardMaterial({ map: foliageTex(false), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
      const pineMat = new THREE.MeshStandardMaterial({ map: foliageTex(true, alpine), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 });
      const half = alpine ? 0 : Math.ceil(spots.length / 2);
      const leaves = new THREE.InstancedMesh(leafGeo, leafMat, half);
      const pines = new THREE.InstancedMesh(pineGeo, pineMat, spots.length - half);
      spots.forEach(([x, z], k) => {
        const s = alpine ? 1.0 + Math.random() * 1.1 : 0.8 + Math.random() * 0.9;
        q.setFromAxisAngle(yAxis, Math.random() * Math.PI * 2);
        m.compose(new THREE.Vector3(x, this.groundY(x, z) - 0.45, z), q, new THREE.Vector3(s, s * (alpine ? 1.1 + Math.random() * 0.5 : 0.9 + Math.random() * 0.4), s));
        trunks.setMatrixAt(k, m);
        if (alpine) color.setHSL(0.33, 0.12, 0.78 + Math.random() * 0.22);
        else color.setHSL(0.2 + Math.random() * 0.08, 0.35, 0.7 + Math.random() * 0.3);
        if (k < half) { leaves.setMatrixAt(k, m); leaves.setColorAt(k, color); }
        else { pines.setMatrixAt(k - half, m); pines.setColorAt(k - half, alpine ? color : color.offsetHSL(0.04, 0, -0.05)); }
      });
      for (const im of [trunks, leaves, pines]) { if (!im.count) continue; im.castShadow = true; im.receiveShadow = true; this.group.add(im); }
    } else {
      const rockGeo = boulderGeometry();
      const rockMat = pbrMaterial('dirt', [2, 2], { color: 0xd9b59a, normalScale: new THREE.Vector2(1.6, 1.6) })
        ?? new THREE.MeshStandardMaterial({ color: 0xb08060, roughness: 0.95 });
      const rocks = new THREE.InstancedMesh(rockGeo, rockMat, spots.length);
      const cactusGeo = new THREE.CylinderGeometry(0.35, 0.4, 4, 8);
      cactusGeo.translate(0, 2, 0);
      const cacti = new THREE.InstancedMesh(cactusGeo, new THREE.MeshStandardMaterial({ color: 0x4f6b35, roughness: 0.8 }), spots.length);
      let ci = 0;
      spots.forEach(([x, z], k) => {
        const s = 0.4 + Math.random() * 2.2;
        q.setFromEuler(new THREE.Euler(Math.random(), Math.random() * 6, Math.random()));
        m.compose(new THREE.Vector3(x, this.groundY(x, z) - s * 0.35, z), q, new THREE.Vector3(s * 1.3, s * (0.7 + Math.random() * 0.6), s));
        rocks.setMatrixAt(k, m);
        color.setHSL(0.04 + Math.random() * 0.03, 0.35, 0.45 + Math.random() * 0.2);
        rocks.setColorAt(k, color);
        if (Math.random() < 0.25) {
          q.setFromAxisAngle(yAxis, Math.random() * 6);
          const cs = 0.7 + Math.random() * 0.6;
          m.compose(new THREE.Vector3(x + 8, this.groundY(x + 8, z + 6), z + 6), q, new THREE.Vector3(cs, cs, cs));
          cacti.setMatrixAt(ci++, m);
        }
      });
      cacti.count = ci;
      for (const im of [rocks, cacti]) { im.castShadow = true; im.receiveShadow = true; this.group.add(im); }
    }
  }

  /**
   * Neon City dressing: sidewalks, instanced towers with procedurally lit windows (2 facade styles, world-scaled
   * window UVs in the shader), neon signs + billboards (one merged mesh each), street lamps with fake light pools
   * on the wet tarmac (+4 real spotlights over the grid), an elevated railway crossing the circuit with a train.
   */
  buildCity() {
    const { N } = this;
    const W = this.wallOffset;
    const up = new THREE.Vector3(0, 1, 0);
    const aniso = this.aniso;
    const rnd = (a, b) => a + Math.random() * (b - a);
    const k = this.kit;

    // ---- sidewalks behind the walls
    const paver = canvasTexture(256, 256, (ctx, w, h) => {
      noise(ctx, w, h, '#77746f', 0.2, 9000, 2);
      ctx.strokeStyle = 'rgba(25,25,25,0.55)';
      ctx.lineWidth = 2;
      for (let x = 0; x <= w; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (let y = 0; y <= h; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    }, { anisotropy: aniso });
    paver.wrapS = paver.wrapT = THREE.RepeatWrapping;
    paver.repeat.set(3, 1);
    const walkMat = new THREE.MeshStandardMaterial({ map: paver, roughness: 0.45, envMapIntensity: 1.4 });
    for (const side of [1, -1]) {
      this.ribbon(() => [side * (W + 0.6), 0.16, side * (W + 6.5), 0.16], 2, walkMat, () => up);
      this.ribbon(() => [side * (W + 6.5), 0.16, side * (W + 6.5), -0.02], 2, walkMat, (i) => this.normals[i].clone().multiplyScalar(side));
    }

    // ---- placement rules
    const VIA_Z = 160; // elevated railway runs along x at this z
    const gsI = N - 20, gsP = this.points[gsI], gsN = this.normals[gsI], gsL = -(W + 12);
    const blocked = [[gsP.x + gsN.x * gsL, gsP.z + gsN.z * gsL, 46]]; // grandstand
    const placed = [];
    const fits = (cx, cz, rot, sx, sz, clear) => {
      const c = Math.cos(rot), s = Math.sin(rot);
      for (const [a, b] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const lx = (a * sx) / 2, lz = (b * sz) / 2;
        if (!this.isClear(cx + lx * c + lz * s, cz - lx * s + lz * c, clear)) return false;
      }
      const r = Math.hypot(sx, sz) / 2;
      if (Math.abs(cz - VIA_Z) < 7 + r * 0.9) return false;
      if (blocked.some(([x, z, br]) => (x - cx) ** 2 + (z - cz) ** 2 < (br + r) ** 2)) return false;
      return true;
    };
    const buildings = [[], []]; // per facade style: [x, z, rot, sx, h, sz, color]
    const front = []; // street-facing info for signs: { b, side }
    const tint = () => new THREE.Color().setHSL(rnd(0.55, 0.7), rnd(0.02, 0.12), rnd(0.5, 0.95));
    for (const side of [1, -1]) {
      let i = 0;
      while (i < N) {
        const along = rnd(14, 34), depth = rnd(14, 30);
        const lat = side * (W + 7.4 + depth / 2);
        const p = this.points[i], n = this.normals[i];
        const cx = p.x + n.x * lat, cz = p.z + n.z * lat, rot = this.headings[i];
        if (fits(cx, cz, rot, depth, along, W + 6.7)) {
          const tall = Math.random() < 0.18;
          const h = tall ? rnd(55, 120) : rnd(10, 42);
          const b = [cx, cz, rot, depth, h, along, tint()];
          buildings[tall || Math.random() < 0.3 ? 1 : 0].push(b);
          placed.push([cx, cz, Math.hypot(depth, along) / 2]);
          front.push({ b, side, i });
        }
        i += Math.max(2, Math.ceil((along + rnd(1, 6)) / this.spacing));
      }
    }
    const box = new THREE.Box3().setFromPoints(this.points).expandByScalar(300);
    for (let t = 0; t < 900 * Math.max(0.5, this.sceneryAmount); t++) {
      const sx = rnd(16, 42), sz = rnd(16, 42);
      const cx = rnd(box.min.x, box.max.x), cz = rnd(box.min.z, box.max.z);
      const rot = Math.random() < 0.5 ? 0 : Math.PI / 2;
      const r = Math.hypot(sx, sz) / 2;
      if (placed.some(([x, z, pr]) => (x - cx) ** 2 + (z - cz) ** 2 < ((pr + r) * 0.72) ** 2)) continue;
      if (!fits(cx, cz, rot, sx, sz, W + 8)) continue;
      const h = 14 + Math.pow(Math.random(), 1.8) * 140;
      buildings[h > 50 || Math.random() < 0.35 ? 1 : 0].push([cx, cz, rot, sx, h, sz, tint()]);
      placed.push([cx, cz, r]);
    }

    // ---- facade textures: diffuse + lit-window emissive, one 8x8 window tile = 32 m x 28 m
    const facade = (style) => {
      const lit = [];
      const diff = canvasTexture(512, 512, (ctx, w, h) => {
        noise(ctx, w, h, style ? '#3a4048' : '#55514c', 0.18, 12000, 2);
        for (let fy = 0; fy < 8; fy++) for (let fx = 0; fx < 8; fx++) {
          const x = fx * 64, y = fy * 64;
          if (style) { // glass curtain wall: continuous glazing band per floor
            ctx.fillStyle = '#1b2430';
            ctx.fillRect(x, y + 6, 64, 42);
            ctx.fillStyle = 'rgba(120,150,180,0.25)';
            ctx.fillRect(x, y + 6, 64, 6);
            ctx.fillStyle = '#3a414a';
            ctx.fillRect(x + 62, y + 6, 2, 42);
          } else { // punched windows
            ctx.fillStyle = '#15181d';
            ctx.fillRect(x + 12, y + 10, 40, 40);
            ctx.fillStyle = '#5a5550';
            ctx.fillRect(x + 10, y + 50, 44, 4); // sill
          }
          const on = Math.random() < (style ? 0.32 : 0.42);
          lit.push(on ? [fx, fy, Math.random()] : null);
        }
      }, { anisotropy: aniso });
      const emis = canvasTexture(512, 512, (ctx) => {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, 512, 512);
        for (const l of lit) {
          if (!l) continue;
          const [fx, fy, r] = l;
          const x = fx * 64, y = fy * 64;
          const c = r < 0.55 ? [255, 196, 120] : r < 0.85 ? [200, 225, 255] : [255, 150, 210];
          const g = ctx.createLinearGradient(0, y + 8, 0, y + 50);
          const f = 0.55 + Math.random() * 0.45;
          g.addColorStop(0, `rgba(${c.map((v) => Math.round(v * f * 0.7)).join(',')},1)`);
          g.addColorStop(1, `rgba(${c.map((v) => Math.round(v * f)).join(',')},1)`);
          ctx.fillStyle = g;
          if (style) ctx.fillRect(x, y + 6, 64, 42);
          else {
            ctx.fillRect(x + 12, y + 10, 40, 40);
            if (Math.random() < 0.4) { ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x + 12, y + 10, 40, 10 + Math.random() * 22); } // blinds
          }
        }
      }, { anisotropy: aniso });
      for (const t of [diff, emis]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      const mat = new THREE.MeshStandardMaterial({
        map: diff, emissive: 0xffffff, emissiveMap: emis, emissiveIntensity: 2.4,
        roughness: style ? 0.22 : 0.75, metalness: style ? 0.6 : 0.05,
      });
      mat.onBeforeCompile = (sh) => {
        sh.vertexShader = 'varying float vRoof;\n' + sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
          vec3 bScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vec3 bp = position * bScale;
          vec2 fuv = abs(normal.x) > 0.5 ? vec2(bp.z, bp.y) : vec2(bp.x, bp.y);
          float seed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
          fuv = fuv / vec2(32.0, 28.0) + vec2(floor(seed * 8.0) / 8.0, floor(fract(seed * 13.0) * 8.0) / 8.0);
          vRoof = step(0.5, normal.y);
          vMapUv = fuv;
          vEmissiveMapUv = fuv;`);
        sh.fragmentShader = 'varying float vRoof;\n' + sh.fragmentShader
          .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06), vRoof);')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= 1.0 - vRoof;');
      };
      return mat;
    };
    const unit = new THREE.BoxGeometry(1, 1, 1);
    unit.translate(0, 0.5, 0);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), yAxis = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
    buildings.forEach((list, style) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(unit, facade(style), list.length);
      list.forEach(([x, z, rot, sx, h, sz, col], j) => {
        q.setFromAxisAngle(yAxis, rot);
        im.setMatrixAt(j, m.compose(v.set(x, -0.02, z), q, sc.set(sx, h, sz)));
        im.setColorAt(j, col);
        // roof plant rooms, aviation lights
        const R = new THREE.Matrix4().compose(v.set(x, h, z), q, sc.set(1, 1, 1));
        if (Math.random() < 0.6) k.box('paint', sx * rnd(0.2, 0.4), rnd(2, 4), sz * rnd(0.2, 0.4), sx * rnd(-0.2, 0.2), 1.4, sz * rnd(-0.2, 0.2), 0x3a3d42, R);
        if (h > 60) for (const [a, b] of [[1, 1], [-1, -1]]) k.box('glow', 0.5, 0.5, 0.5, (a * sx) / 2 - a * 0.5, 0.4, (b * sz) / 2 - b * 0.5, 0xff1a1a, R);
      });
      im.castShadow = im.receiveShadow = true;
      this.group.add(im);
    });

    // ---- neon signs (blade signs and wall signs) + rooftop billboards
    const NEON = [
      ['NOODLE BAR', '#ff3df2'], ['HOTEL LUMEN', '#3df5ff'], ['KARAOKE 24H', '#ffe23d'], ['PIXEL ARCADE', '#5dff4a'],
      ['NIGHT OWL', '#ff5a3d'], ['CAFE NOVA', '#b34dff'], ['NEON DRAGON', '#ff2a55'], ['SYNTHWAVE FM', '#3d8bff'],
    ];
    const neonTex = canvasTexture(1024, 1024, (ctx, w) => {
      ctx.fillStyle = '#050508';
      ctx.fillRect(0, 0, w, 1024);
      NEON.forEach(([txt, c], r) => {
        const y = r * 128;
        ctx.strokeStyle = c;
        ctx.shadowColor = c;
        ctx.shadowBlur = 14;
        ctx.lineWidth = 5;
        ctx.strokeRect(10, y + 12, w - 20, 104);
        ctx.font = 'bold 78px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.shadowBlur = 22;
        ctx.fillText(txt, w / 2, y + 66);
        ctx.fillStyle = c;
        ctx.globalAlpha = 0.5;
        ctx.fillText(txt, w / 2, y + 66);
        ctx.globalAlpha = 1;
      });
    }, { anisotropy: aniso });
    const signGeos = [], boardGeos = [];
    const facing = new THREE.Matrix4();
    for (const { b, side } of front) {
      const [x, z, rot, sx, h, sz] = b;
      q.setFromAxisAngle(yAxis, rot);
      const B = new THREE.Matrix4().compose(v.set(x, 0, z), q, sc.set(1, 1, 1));
      const fx = side > 0 ? sx / 2 : -sx / 2; // street-facing facade (local x)
      const toStreet = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      const r = Math.random();
      if (r < 0.4 && h > 9) { // wall sign above the shop fronts
        const wdt = Math.min(sz - 2, rnd(9, 16));
        const g = atlasRow(new THREE.PlaneGeometry(wdt, wdt / 8), Math.floor(Math.random() * 8));
        g.rotateY(toStreet);
        g.translate(fx + Math.sign(fx) * 0.25, rnd(4.5, Math.min(h - 2, 12)), rnd(-1, 1) * (sz / 2 - wdt / 2 - 1));
        signGeos.push(g.applyMatrix4(B));
      } else if (r < 0.75 && h > 14) { // vertical blade sign sticking out over the sidewalk, readable both ways
        const len = Math.min(h - 4, rnd(8, 14));
        const row = Math.floor(Math.random() * 8);
        const zz = (Math.random() < 0.5 ? -1 : 1) * (sz / 2 - 1.5);
        for (const flip of [0, Math.PI]) {
          const g = atlasRow(new THREE.PlaneGeometry(len, len / 8), row);
          g.rotateZ(Math.PI / 2);
          g.rotateY(flip);
          g.translate(fx + Math.sign(fx) * (len / 16 + 0.3), 4 + len / 2, zz + (flip ? -0.03 : 0.03));
          signGeos.push(g.applyMatrix4(B));
        }
        k.box('metal', len / 8 + 0.6, 0.15, 0.15, fx + Math.sign(fx) * (len / 16 + 0.3), 4 + len + 0.1, zz, 0x30333a, B);
      }
      if (h < 30 && Math.random() < 0.35) { // rooftop billboard on a steel frame
        const bw = Math.min(sz - 2, 18), bh = bw / 2;
        const g = new THREE.PlaneGeometry(bw, bh);
        const cell = Math.floor(Math.random() * 8);
        const uv = g.attributes.uv;
        for (let j = 0; j < uv.count; j++) uv.setXY(j, ((cell % 2) + uv.getX(j)) / 2, 1 - (Math.floor(cell / 2) + 1 - uv.getY(j)) / 4);
        g.rotateY(toStreet);
        g.translate(fx - Math.sign(fx) * 2, h + 2 + bh / 2, 0);
        boardGeos.push(g.applyMatrix4(B));
        for (const zz of [-bw / 3, bw / 3]) k.box('metal', 0.3, bh + 2, 0.3, fx - Math.sign(fx) * 2.4, h + (bh + 2) / 2, zz, 0x2a2d33, B);
        k.box('metal', 0.2, 0.2, bw, fx - Math.sign(fx) * 1.7, h + 1.8, 0, 0x2a2d33, B);
      }
    }
    if (signGeos.length) {
      const signs = new THREE.Mesh(mergeGeometries(signGeos), new THREE.MeshBasicMaterial({ map: neonTex, color: new THREE.Color(4.2, 4.2, 4.2) }));
      this.group.add(signs);
    }
    if (boardGeos.length) {
      const bb = canvasTexture(1024, 1024, (ctx) => {
        BRANDS.forEach((b, c) => {
          const x = (c % 2) * 512, y = Math.floor(c / 2) * 256;
          const g = ctx.createLinearGradient(x, y, x + 512, y + 256);
          g.addColorStop(0, b.bg);
          g.addColorStop(1, '#0a0a12');
          ctx.fillStyle = g;
          ctx.fillRect(x, y, 512, 256);
          ctx.fillStyle = b.fg;
          ctx.globalAlpha = 0.25;
          for (let s = 0; s < 3; s++) { ctx.beginPath(); ctx.arc(x + 420 - s * 30, y + 128, 90 - s * 22, 0, Math.PI * 2); ctx.fill(); }
          ctx.globalAlpha = 1;
          ctx.font = 'bold italic 64px sans-serif';
          ctx.textBaseline = 'middle';
          ctx.fillText(b.name, x + 26, y + 104);
          ctx.font = 'bold 28px sans-serif';
          ctx.fillText(b.sub, x + 30, y + 168);
          ctx.fillStyle = 'rgba(0,0,0,0.6)';
          ctx.fillRect(x, y + 250, 512, 6);
        });
      }, { anisotropy: aniso });
      this.group.add(new THREE.Mesh(mergeGeometries(boardGeos), new THREE.MeshBasicMaterial({ map: bb, color: new THREE.Color(2.2, 2.2, 2.2) })));
    }

    // ---- street lamps: instanced pole+arm, glowing heads, additive light pools; real spotlights over the grid
    const lampGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.11, 0.16, 9.6, 8).translate(0, 4.8, 0),
      new THREE.BoxGeometry(3.4, 0.12, 0.12).translate(1.65, 9.45, 0),
      new THREE.BoxGeometry(0.9, 0.16, 0.42).translate(3.25, 9.36, 0),
    ]);
    const headGeo = new THREE.BoxGeometry(0.8, 0.05, 0.36).translate(3.25, 9.26, 0);
    const poolTex = canvasTexture(128, 128, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
    const lampSpots = [];
    const lampStep = Math.round(34 / this.spacing);
    for (let i = 0; i < N; i += lampStep) for (const side of [1, -1]) lampSpots.push([(i + (side > 0 ? 0 : Math.round(lampStep / 2))) % N, side]);
    const startDist = (i) => Math.min(i, N - i);
    const real = lampSpots.filter(([i]) => startDist((i + 13) % N) < 26).slice(0, 4); // over the grid (N-8..N-18) and line
    const poles = new THREE.InstancedMesh(lampGeo, new THREE.MeshStandardMaterial({ color: 0x3a3e45, metalness: 0.7, roughness: 0.4 }), lampSpots.length);
    const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), lampSpots.length);
    const poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.32, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const pools = new THREE.InstancedMesh(poolGeo, poolMat, lampSpots.length);
    const col = new THREE.Color();
    let pc = 0;
    lampSpots.forEach(([i, side], j) => {
      const M = this.frameMatrix(i, side * (W + 1.3), 0.16, side > 0 ? 0 : Math.PI); // local +X toward the track
      poles.setMatrixAt(j, M);
      heads.setMatrixAt(j, M);
      const sodium = Math.floor(i / 120) % 2 === 0;
      const c = sodium ? 0xffb067 : 0xd8e6ff;
      heads.setColorAt(j, col.set(c).multiplyScalar(6));
      const p = this.points[i], n = this.normals[i];
      const lx = p.x + n.x * side * (W - 2.2), lz = p.z + n.z * side * (W - 2.2);
      if (real.some(([ri, rs]) => ri === i && rs === side)) {
        const s = new THREE.SpotLight(c, 220, 48, 0.95, 0.65, 2);
        s.position.set(lx, 9.2, lz);
        s.target.position.set(lx - n.x * side * 3, 0, lz - n.z * side * 3);
        this.group.add(s, s.target);
        return;
      }
      pools.setMatrixAt(pc, m.compose(v.set(lx - n.x * side * 1.5, 0.05, lz - n.z * side * 1.5), q.identity(), sc.set(17, 1, 17)));
      pools.setColorAt(pc++, col.set(c));
    });
    pools.count = pc;
    pools.renderOrder = 2;
    poles.castShadow = true;
    this.group.add(poles, heads, pools);

    // ---- elevated railway across the city (crosses the circuit twice), with a lit commuter train
    const VM = new THREE.Matrix4().makeTranslation(0, 0, VIA_Z);
    const span = 1400;
    k.box('paint', span, 1.4, 9, 0, 10.2, 0, 0x5f636a, VM);
    for (const s of [-1, 1]) {
      k.box('paint', span, 1.1, 0.3, 0, 11.45, s * 4.35, 0x6c7078, VM);
      k.box('glow', span, 0.12, 0.12, 0, 9.5, s * 4.45, 0x26d7ff, VM);
      k.box('metal', span, 0.18, 0.16, 0, 11.0, s * 1.6, 0x8a8f96, VM);
    }
    for (let x = -span / 2 + 10; x < span / 2; x += 32) {
      if (!this.isClear(x, VIA_Z, W + 3.5)) continue;
      k.box('paint', 2.2, 9.6, 3.4, x, 4.75, 0, 0x585c63, VM);
      k.box('paint', 2.8, 0.8, 8, x, 9.2, 0, 0x585c63, VM);
    }
    const trainParts = [], winParts = [];
    for (let c = 0; c < 4; c++) {
      const g = new THREE.BoxGeometry(23, 3.3, 3.0).translate(c * 24, 12.6, 0);
      trainParts.push(g);
      for (const s of [-1, 1]) winParts.push(new THREE.BoxGeometry(20, 0.9, 0.05).translate(c * 24, 12.9, s * 1.53));
    }
    const train = new THREE.Group();
    train.add(new THREE.Mesh(mergeGeometries(trainParts), new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 0.6, roughness: 0.35 })));
    train.add(new THREE.Mesh(mergeGeometries(winParts), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.0, 2.4) })));
    train.position.z = VIA_Z;
    this.train = train;
    this.trainSpan = span - 120;
    this.group.add(train);
  }

  /**
   * Alpine extras: grey snow-capped boulders and big rock faces on the steep cuts between the hairpins,
   * orange/black snow marker poles behind the barriers.
   */
  buildAlpine() {
    const rnd = (a, b) => a + Math.random() * (b - a);
    const W = this.wallOffset;
    const rockMat = pbrMaterial('rock', [2, 2], { color: 0xb9bcc2, normalScale: new THREE.Vector2(1.6, 1.6) })
      ?? new THREE.MeshStandardMaterial({ color: 0x8a8d92, roughness: 0.95 });
    // snow settles on the up-facing parts of every rock (world-space normal)
    rockMat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'varying float vUpN;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vUpN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal).y;`);
      sh.fragmentShader = 'varying float vUpN;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        float grey = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        diffuseColor.rgb = mix(clamp(vec3(grey) * 1.8, 0.0, 0.75) * vec3(0.9, 0.93, 1.0), vec3(0.93, 0.95, 1.0), smoothstep(0.35, 0.7, vUpN));`);
    };
    const geo = boulderGeometry();
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const list = [];
    // boulders scattered off the road
    for (let t = 0; t < 500 * this.sceneryAmount; t++) {
      const i = Math.floor(Math.random() * this.N), side = Math.random() < 0.5 ? -1 : 1;
      const lat = side * (W + rnd(6, 120));
      const p = this.points[i], n = this.normals[i];
      const x = p.x + n.x * lat, z = p.z + n.z * lat;
      if (!this.isClear(x, z, W + 6)) continue;
      const s = rnd(0.3, 1.6);
      list.push([x, z, s * 1.3, s * rnd(0.6, 1.1), s, s * 0.3]);
    }
    // rock faces where the terrain is steep (cuts between the hairpin terraces, the mountain wall)
    for (let t = 0; t < 2600 && list.length < 900 * this.sceneryAmount; t++) {
      const i = Math.floor(Math.random() * this.N), side = Math.random() < 0.5 ? -1 : 1;
      const lat = side * (W + rnd(9, 90));
      const p = this.points[i], n = this.normals[i];
      const x = p.x + n.x * lat, z = p.z + n.z * lat;
      const gx = this.groundY(x + 2, z) - this.groundY(x - 2, z), gz = this.groundY(x, z + 2) - this.groundY(x, z - 2);
      const slope = Math.hypot(gx, gz) / 4;
      if (slope < 0.45 || !this.isClear(x, z, W + 9)) continue;
      const s = rnd(2.2, 5);
      list.push([x, z, s * rnd(1.2, 2), s * rnd(0.8, 1.4), s, s * 0.45]);
    }
    const rocks = new THREE.InstancedMesh(geo, rockMat, list.length);
    list.forEach(([x, z, sx, sy, sz, sink], j) => {
      q.setFromEuler(e.set(rnd(-0.3, 0.3), rnd(0, 6.28), rnd(-0.3, 0.3)));
      rocks.setMatrixAt(j, m.compose(v.set(x, this.groundY(x, z) - sink, z), q, sc.set(sx, sy, sz)));
    });
    rocks.castShadow = rocks.receiveShadow = true;
    this.group.add(rocks);

    // snow marker poles (orange with black bands) along both sides, behind the armco
    const poleTex = canvasTexture(8, 64, (ctx, w, h) => {
      ctx.fillStyle = '#ff6a00';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#111111';
      for (const y of [0, 10, 20]) ctx.fillRect(0, y, w, 5);
    });
    const poleGeo = new THREE.CylinderGeometry(0.035, 0.035, 2.4, 6).translate(0, 1.2, 0);
    const step = Math.round(24 / this.spacing);
    const cnt = Math.ceil(this.N / step) * 2;
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ map: poleTex, roughness: 0.6 }), cnt);
    let k = 0;
    for (let i = 0; i < this.N; i += step) for (const side of [1, -1]) poles.setMatrixAt(k++, this.frameMatrix((i + (side > 0 ? 0 : step >> 1)) % this.N, side * (W + 0.95), this.points[i].y + 0.05));
    poles.count = k;
    poles.castShadow = true;
    this.group.add(poles);
  }

  buildMountains() {
    const geo = new THREE.ConeGeometry(1, 1, 7, 3);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > -0.5 && p.getY(i) < 0.5) {
        p.setX(i, p.getX(i) * (0.8 + Math.random() * 0.4));
        p.setZ(i, p.getZ(i) * (0.8 + Math.random() * 0.4));
      }
    }
    geo.translate(0, 0.5, 0);
    geo.computeVertexNormals();
    const count = 46;
    const mtnMat = pbrMaterial(this.def.ground === 'sand' ? 'sand' : 'rock', [6, 3], { color: new THREE.Color(this.def.mountain).lerp(new THREE.Color(0xffffff), 0.45), normalScale: new THREE.Vector2(2, 2) })
      ?? new THREE.MeshStandardMaterial({ color: this.def.mountain, roughness: 1, flatShading: true });
    const mtn = new THREE.InstancedMesh(geo, mtnMat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + Math.random() * 0.1;
      const r = 1500 + Math.random() * 500;
      const h = 180 + Math.random() * 380;
      const w = 250 + Math.random() * 300;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6);
      m.compose(new THREE.Vector3(Math.cos(a) * r, -5, Math.sin(a) * r), q, new THREE.Vector3(w, h, w));
      mtn.setMatrixAt(k, m);
    }
    this.group.add(mtn);
  }

  /** Thousands of instanced grass tufts beyond the barriers, in natural clumps, swaying in the wind. */
  buildGrass() {
    const sand = this.def.ground === 'sand';
    const count = Math.floor((sand ? 5000 : 16000) * this.sceneryAmount);
    if (!count) return;
    const rnd = (a, b) => a + Math.random() * (b - a);
    // Thin tapered blades, dark olive at the base to dry yellow-green tips (dry straw for the desert).
    const tex = canvasTexture(256, 256, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const blades = sand ? 46 : 80;
      for (let i = 0; i < blades; i++) {
        const x = w / 2 + (Math.random() + Math.random() + Math.random() - 1.5) * w * 0.3;
        const len = h * rnd(0.3, 0.95) * (1 - Math.abs(x - w / 2) / w);
        const lean = (x - w / 2) * rnd(0.1, 0.5) + rnd(-18, 18);
        const bw = rnd(1.4, 3.6);
        const tipX = x + lean, tipY = h - len;
        const dry = Math.random();
        const base = sand ? [100, 84, 54] : [50, 58, 30];
        const tip = sand ? [rnd(170, 200), rnd(148, 172), rnd(98, 120)]
          : dry < 0.25 ? [rnd(138, 158), rnd(132, 146), rnd(72, 88)] : [rnd(88, 112), rnd(100, 118), rnd(44, 58)];
        const g = ctx.createLinearGradient(0, h, 0, tipY);
        g.addColorStop(0, `rgb(${base.join(',')})`);
        g.addColorStop(1, `rgb(${tip.map(Math.round).join(',')})`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x - bw / 2, h);
        ctx.quadraticCurveTo(x - bw / 2 + lean * 0.25, h - len * 0.55, tipX, tipY);
        ctx.quadraticCurveTo(x + bw / 2 + lean * 0.25, h - len * 0.55, x + bw / 2, h);
        ctx.closePath();
        ctx.fill();
      }
    }, { anisotropy: this.aniso });
    const planes = [0, Math.PI / 3, (2 * Math.PI) / 3].map((a) => {
      const g = new THREE.PlaneGeometry(1.1, 0.75);
      g.translate(0, 0.375, 0);
      g.rotateY(a + rnd(-0.2, 0.2));
      return g;
    });
    const geo = mergeGeometries(planes);
    const nrm = geo.attributes.normal;
    for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0); // light like the ground below
    // Lambert: no Fresnel sky sheen on the near-vertical cards (that made them read pale blue)
    const mat = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.38, side: THREE.DoubleSide });
    this.windUniform = { value: 0 };
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uWind = this.windUniform;
      sh.vertexShader = 'uniform float uWind;\nvarying float vGrassH;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vGrassH = uv.y;
         vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
         float sway = sin(uWind * 1.7 + wp.x * 0.15 + wp.z * 0.11) * 0.14 + sin(uWind * 3.1 + wp.z * 0.3) * 0.04;
         transformed.x += sway * uv.y * uv.y;
         transformed.z += sway * 0.6 * uv.y * uv.y;`,
      );
      // self-shadowing inside the tuft: darker towards the roots
      sh.fragmentShader = 'varying float vGrassH;\n' + sh.fragmentShader.replace(
        '#include <map_fragment>',
        '#include <map_fragment>\n diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.0, 0.6, vGrassH));',
      ).replace(
        // the cards carry an "up" normal; don't flip it on back faces or half the blades render unlit (black)
        '#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'),
      );
    };
    const im = new THREE.InstancedMesh(geo, mat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const minLat = this.wallOffset + 1.3;
    let k = 0, tries = 0;
    while (k < count && tries < count) {
      tries++;
      // a clump: centre beyond the barrier (sparser right next to it), 3-14 tufts scattered around it
      const i = Math.floor(Math.random() * this.N);
      const p = this.points[i], n = this.normals[i];
      const side = Math.random() < 0.5 ? -1 : 1;
      const lat = minLat + 1 + Math.pow(Math.random(), 1.4) * 60;
      const cx = p.x + n.x * side * lat, cz = p.z + n.z * side * lat;
      if (!this.isClear(cx, cz, minLat)) continue;
      const near = lat < minLat + 5;
      const tufts = Math.floor(rnd(3, near ? 6 : 14));
      const rad = rnd(0.8, 3.2);
      for (let j = 0; j < tufts && k < count; j++) {
        const ox = (Math.random() + Math.random() - 1) * rad, oz = (Math.random() + Math.random() - 1) * rad;
        const x = cx + ox, z = cz + oz;
        const l = Math.abs((x - p.x) * n.x + (z - p.z) * n.z);
        if (l < minLat || (l < minLat + 3 && Math.random() < 0.6)) continue;
        // bigger, taller tufts in the clump centre
        const c = 1 - Math.min(1, Math.hypot(ox, oz) / (rad * 1.4));
        const sw = rnd(0.6, 1.1) * (0.75 + c * 0.5);
        const sh = sw * rnd(0.6, 1.5);
        q.setFromAxisAngle(yAxis, Math.random() * Math.PI * 2);
        m.compose(new THREE.Vector3(x, this.groundY(x, z) - 0.03, z), q, new THREE.Vector3(sw, sh, sw));
        im.setMatrixAt(k, m);
        col.setHSL(rnd(0.12, 0.2), rnd(0.2, 0.4), rnd(0.75, 0.95));
        im.setColorAt(k, col);
        k++;
      }
    }
    im.count = k;
    im.receiveShadow = true;
    this.group.add(im);
  }

  update(time) {
    if (this.windUniform) this.windUniform.value = time;
    if (this.train) this.train.position.x = ((time * 24) % (this.trainSpan * 2)) - this.trainSpan;
  }
}
