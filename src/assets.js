import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * CC0 assets from Poly Haven (polyhaven.com), stored in public/assets.
 * Loaded once at startup; everything else in the game is procedural.
 */
const BASE = `${import.meta.env?.BASE_URL ?? "/"}assets/`;
export const assets = { ready: false, hdri: {}, tex: {}, models: {} };

/** Shown on the Credits screen. CC-BY assets MUST be listed here. */
export const CREDITS = [
  { what: '"Car Concept" 3D model (Aurora Concept)', who: 'Eric Chadwick, Darmstadt Graphics Group GmbH', license: 'CC-BY 4.0', url: 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept' },
  { what: '"Fictional supercar - V12 Goblin" 3D model (Goblin V12)', who: 'Olli Teittinen (ollitei)', license: 'CC-BY 4.0', url: 'https://sketchfab.com/3d-models/fictional-supercar-v12-goblin-0a20e49ad5774d778567cb5c3f345786' },
  { what: '"Concept Sport Car" 3D model (Kestrel KR)', who: 'KTKR', license: 'CC-BY 4.0', url: 'https://sketchfab.com/3d-models/concept-sport-car-566075bdb499404b908895a5f4dc6aa0' },
  { what: '"Coupeox futuristic vehicle" 3D model (Ox Coupe)', who: 'kolani3d', license: 'CC-BY 4.0', url: 'https://sketchfab.com/3d-models/coupeox-futuristic-vehicle-f4eeef5af2804647b933207303461e84' },
  { what: '"Future Car" 3D model (Zenith X)', who: 'Dennis Haupt (3DHaupt); concept design by Piotr Kupsc', license: 'CC-BY 4.0', url: 'https://sketchfab.com/3d-models/future-car-hliAt7xc6YU2XjXh5G4lzmQwFmR' },
  { what: '"FREE Concept Car 002 / 038 / 039 / 040" 3D models (Volt GT, Lumen EV, Inferno, Shade)', who: 'Unity Fan youtube channel (unityfan777)', license: 'CC0 (author dedication)', url: 'https://sketchfab.com/unityfan777' },
  { what: 'HDRIs: Kloofendal 48d Partly Cloudy, Kloofendal Overcast, Qwantani Sunset, Drakensberg Solitary Mountain, Shanghai Bund, Lago d\'Isola, Studio Small 09', who: 'Poly Haven (Greg Zaal, Jarod Guest)', license: 'CC0', url: 'https://polyhaven.com' },
  { what: 'Textures: Asphalt Track, Aerial Grass Rock, Aerial Sand, Rocky Terrain 02, Gravel Road, Dirt Aerial 02, Snow 02, Concrete Wall 008', who: 'Poly Haven', license: 'CC0', url: 'https://polyhaven.com' },
  { what: 'Engine sound: "2002-Honda-F20C.ogg" (edited loops)', who: 'Tyler Riddle', license: 'CC-BY 3.0', url: 'https://commons.wikimedia.org/wiki/File:2002-Honda-F20C.ogg' },
  { what: 'Idle sound: "HR12DE-March-K13.oga"', who: 'Oq10pass', license: 'CC0', url: 'https://commons.wikimedia.org/wiki/File:HR12DE-March-K13.oga' },
  { what: 'Blow-off valve sound (Peugeot 406 Turbo recording, edited)', who: 'nick7100, via Wikimedia Commons', license: 'CC-BY 3.0', url: 'https://commons.wikimedia.org/wiki/File:Peugeot_406_Turbo_(turbocharged,_HKS_blow-off_valve)_-_engine_and_exhaust_sound_(YouTube_kx0Tvu4_K04).opus' },
  { what: 'Tyre squeal: "Car tire squeal skid loop"', who: 'audible-edge (Tom Haigh), loop by qubodup', license: 'CC-BY 3.0', url: 'https://opengameart.org/content/car-tire-squeal-skid-loop' },
  { what: 'Nitro: "Racing Speed Boost Sound"', who: 'qubodup', license: 'CC-BY 3.0', url: 'https://opengameart.org/content/racing-speed-boost-sound' },
  { what: 'Crash sounds: Impact Sounds', who: 'Kenney', license: 'CC0', url: 'https://kenney.nl' },
  { what: '3D engine', who: 'three.js authors', license: 'MIT', url: 'https://threejs.org' },
  { what: 'Fonts: Orbitron, Rajdhani', who: 'Matt McInerney; Indian Type Foundry', license: 'SIL OFL 1.1', url: 'https://fonts.google.com' },
  { what: 'Game code, procedural cars, tracks, music & sound', who: 'Turbo Rush', license: '', url: '' },
];

/**
 * Realistic glTF cars (public/assets/models). Per model: which nodes are wheels, which material is the
 * paint, what to hide, and `flip` if the auto-detected front is backwards. Loaded lazily (ensureModels).
 */
export const MODEL_FILES = {
  concept: { file: 'carconcept.glb', wheels: /^wheel(front|rear)(l|r)$/i, paint: /^paint 1/i, paint2: /^paint 2/i, hide: /license|emblem/i },

  goblin: { file: 'candidates/goblin/goblin.glb', flip: true, wheels: /^car_wheel_(fl|fr|bl|br)$/i, paint: /car_body/i, hide: /shadow|^clearcoat|_clearcoat/i, tyre: /tire/i },
  coupeox: { file: 'candidates/coupeox/coupeox.glb', flip: true, paint: /carbody/i, tail: /redlights/i, head: /frlights|hlight/i, smooth: 40, wheelInner: /carbody/i, replaceTyres: true, fillCabin: {} },
  futurecar: { file: 'candidates/future-car/future-car.glb', flip: true, paint: /^$a/, hide: /^plane/i }, // keep its factory livery
  ktkr: { file: 'candidates/ktkr-sport/concept_sport_car.glb', paint: /material\.008/i, wheelMats: /aro_?externo|cylinder_?00[35]/i },
  c038: { file: 'candidates/concept038/concept038.glb', wheels: /^empty_fl_wheels(\.?00[123])?$/i, paint: /^body_color/i, hide: /^text/i }, // hide author's "Unity FAN" text badges
  c040: { file: 'candidates/concept040/concept040.glb', paint: /^body_color/i, hide: /^text/i },
  c039: { file: 'candidates/concept039/concept039.glb', paint: /^body_color/i, hide: /^text/i },
  c002: { file: 'candidates/concept002/concept002.glb', paint: /carpaint/i, hide: /^text/i },
};

function loadTexture(loader, url, srgb) {
  return new Promise((res) => {
    loader.load(url, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      res(t);
    }, undefined, () => res(null));
  });
}

/** Find the sun in an equirect HDR (brightest pixel) and the average horizon colour. */
function analyseHdr(tex) {
  const { data: raw, width: W, height: H } = tex.image;
  const half = raw instanceof Uint16Array;
  const data = half ? { length: raw.length } : raw;
  const val = half ? (i) => THREE.DataUtils.fromHalfFloat(raw[i]) : (i) => raw[i];
  const ch = data.length / (W * H);
  let best = -1, bx = 0, by = 0;
  for (let y = 0; y < H / 2; y += 2) {
    for (let x = 0; x < W; x += 2) {
      const i = (y * W + x) * ch;
      const l = val(i) * 0.2126 + val(i + 1) * 0.7152 + val(i + 2) * 0.0722;
      if (l > best) { best = l; bx = x; by = y; }
    }
  }
  const el = (0.5 - (by + 0.5) / H) * Math.PI;
  const phi = ((bx + 0.5) / W - 0.5) * Math.PI * 2;
  const sunDir = new THREE.Vector3(Math.cos(phi) * Math.cos(el), Math.sin(el), Math.sin(phi) * Math.cos(el)).normalize();
  // horizon colour a few degrees above the horizon, averaged around the circle
  const hy = Math.floor(H * 0.47);
  const c = [0, 0, 0];
  for (let x = 0; x < W; x += 4) {
    const i = (hy * W + x) * ch;
    c[0] += val(i); c[1] += val(i + 1); c[2] += val(i + 2);
  }
  const n = W / 4;
  const horizon = new THREE.Color(c[0] / n, c[1] / n, c[2] / n);
  return { sunDir, horizon };
}

export async function loadAssets(onProgress = () => {}) {
  const tl = new THREE.TextureLoader();
  const hl = new HDRLoader().setDataType(THREE.FloatType);
  const jobs = [];
  let done = 0;
  const track = (p) => p.then((v) => { done++; onProgress(done / jobs.length); return v; });

  for (const name of ['asphalt', 'grass', 'sand', 'rock', 'gravel', 'dirt']) {
    assets.tex[name] = {};
    for (const [k, srgb] of [['diff', true], ['nor', false], ['arm', false]]) {
      jobs.push(track(loadTexture(tl, `${BASE}tex/${name}_${k}.jpg`, srgb).then((t) => { assets.tex[name][k] = t; })));
    }
  }
  await Promise.all(jobs);
  assets.ready = true;
  return assets;
}

/** A PBR material from a downloaded set (diffuse + GL normal + AO/rough/metal packed). */
export function pbrMaterial(name, repeat, extra = {}) {
  const set = assets.tex[name];
  if (!set || !set.diff) return null;
  const clone = (t) => {
    if (!t) return null;
    const c = t.clone();
    c.repeat.set(repeat[0], repeat[1]);
    c.anisotropy = 8;
    c.needsUpdate = true;
    return c;
  };
  const arm = clone(set.arm);
  return new THREE.MeshStandardMaterial({
    map: clone(set.diff),
    normalMap: clone(set.nor),
    aoMap: arm,
    roughnessMap: arm,
    metalnessMap: arm,
    roughness: 1,
    metalness: 1,
    ...extra,
  });
}

const modelLoads = {};
/** Load (once) the glTF cars with these ids; resolves when all are ready. Unknown ids are ignored. */
export function ensureModels(ids) {
  const gl = new GLTFLoader();
  return Promise.all(ids.filter((id) => MODEL_FILES[id]).map((id) => {
    if (!modelLoads[id]) {
      modelLoads[id] = new Promise((res) => gl.load(`${BASE}models/${MODEL_FILES[id].file}`, async (g) => {
        await upgradeSpecGloss(g);
        assets.models[id] = g.scene;
        res();
      }, undefined, (e) => { console.warn('model failed', id, e); res(); }));
    }
    return modelLoads[id];
  }));
}

/** three.js dropped KHR_materials_pbrSpecularGlossiness: rebuild those materials' colour/texture by hand. */
async function upgradeSpecGloss(gltf) {
  const defs = gltf.parser.json.materials ?? [];
  const jobs = [];
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      const idx = gltf.parser.associations.get(m)?.materials;
      const ext = idx !== undefined ? defs[idx]?.extensions?.KHR_materials_pbrSpecularGlossiness : null;
      if (!ext || m.userData.sgDone) continue;
      m.userData.sgDone = true;
      if (ext.diffuseFactor) { m.color.setRGB(ext.diffuseFactor[0], ext.diffuseFactor[1], ext.diffuseFactor[2], THREE.SRGBColorSpace); if (ext.diffuseFactor[3] < 1) { m.transparent = true; m.opacity = ext.diffuseFactor[3]; } }
      m.roughness = 1 - (ext.glossinessFactor ?? 0.5);
      m.metalness = 0;
      if (ext.diffuseTexture) {
        jobs.push(gltf.parser.getDependency('texture', ext.diffuseTexture.index).then((t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          m.map = t;
          m.needsUpdate = true;
        }));
      }
    }
  });
  await Promise.all(jobs);
}

const hdriLoads = {};
// Low/Medium graphics and touch devices load the 2k skies (~6 MB) instead of the 4k ones (~25 MB).
let smallSkies = false;
export function setSkyDetail(quality) {
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  smallSkies = coarse || quality === 'low' || quality === 'medium';
}
/** Load (once) a sky HDRI for a track; half-float keeps 4k skies at ~64 MB each. */
export function ensureHdri(name) {
  if (!name) return Promise.resolve();
  if (!hdriLoads[name]) {
    const hl = new HDRLoader().setDataType(THREE.HalfFloatType);
    const file = smallSkies ? name.replace(/4k$/, '2k') : name;
    hdriLoads[name] = new Promise((res) => hl.load(`${BASE}hdri/${file}.hdr`, (t) => {
      t.mapping = THREE.EquirectangularReflectionMapping;
      assets.hdri[name] = { texture: t, ...analyseHdr(t) };
      res();
    }, undefined, (e) => { console.warn('hdri failed', name, e); res(); }));
  }
  return hdriLoads[name];
}
