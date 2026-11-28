import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { N8AOPass } from 'n8ao';
import { Sky } from 'three/addons/objects/Sky.js';
import { assets } from './assets.js';

const dpr = window.devicePixelRatio || 1;

export const QUALITY_PRESETS = {
  low: { label: 'Low', pixelRatio: 1, shadowMapSize: 1024, bloom: false, samples: 0, scenery: 0.35, ao: false },
  medium: { label: 'Medium', pixelRatio: Math.min(dpr, 1.5), shadowMapSize: 2048, bloom: true, samples: 4, scenery: 0.65, ao: false },
  high: { label: 'High', pixelRatio: Math.min(dpr, 2), shadowMapSize: 4096, bloom: true, samples: 4, scenery: 1, ao: false },
  ultra: { label: 'Ultra', pixelRatio: Math.min(dpr, 2), shadowMapSize: 4096, bloom: true, samples: 4, scenery: 1.3, ao: true },
};

/** Owns the WebGL renderer and post-processing chain. One instance for the whole game. */
export class Graphics {
  constructor(container, quality = 'high') {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(r.domElement);
    this.maxAnisotropy = r.capabilities.getMaxAnisotropy();
    this.scene = null;
    this.camera = null;
    this.composer = null;
    this.bloom = null;
    this.resizeListeners = [];
    // per-frame cinematic inputs set by the active scene
    this.fx = { speed: 0, sun: null, grade: { saturation: 1.12, contrast: 1.06, vignette: 0.45, warmth: 0 } };
    this._v = new THREE.Vector3();
    this._t0 = performance.now();
    this.setQuality(quality);
    window.addEventListener('resize', () => this.resize());
  }

  get preset() {
    return QUALITY_PRESETS[this.quality];
  }

  setQuality(q) {
    this.quality = QUALITY_PRESETS[q] ? q : 'high';
    this.renderer.setPixelRatio(this.preset.pixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    if (this.scene) this.setView(this.scene, this.camera, this.bloomStrength, this.bloomThreshold, this.viewOpts);
  }

  /** Point the renderer at a scene/camera and (re)build the post-processing chain. */
  setView(scene, camera, bloomStrength = 0.35, bloomThreshold = 2.0, opts = {}) {
    this.viewOpts = opts;
    this.scene = scene;
    this.camera = camera;
    this.bloomStrength = bloomStrength;
    this.bloomThreshold = bloomThreshold;
    if (this.composer) {
      this.composer.renderTarget1.dispose();
      this.composer.renderTarget2.dispose();
      this.composer = null;
    }
    const p = this.preset;
    if (p.bloom && !this.split) { // split-screen builds its own per-view chains
      const rt = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, {
        type: THREE.HalfFloatType,
        samples: p.samples,
      });
      const c = new EffectComposer(this.renderer, rt);
      c.setPixelRatio(p.pixelRatio);
      // ambient occlusion (N8AO renders the scene itself, so it replaces the RenderPass)
      if (p.ao || opts.ao || this.quality === 'high') {
        const ao = new N8AOPass(scene, camera, window.innerWidth, window.innerHeight);
        const cfg = ao.configuration;
        cfg.aoRadius = opts.aoRadius ?? 2.2;
        cfg.distanceFalloff = 1.0;
        cfg.intensity = opts.aoIntensity ?? 2.6;
        cfg.gammaCorrection = false; // OutputPass does the colour conversion
        cfg.halfRes = this.quality !== 'ultra';
        ao.setQualityMode(this.quality === 'ultra' ? 'High' : 'Medium');
        this.ao = ao;
        c.addPass(ao);
      } else {
        this.ao = null;
        c.addPass(new RenderPass(scene, camera));
      }
      // clamp extreme HDR glints (sun specular on clear-coat) so bloom stays tight
      c.addPass(new ShaderPass(ClampShader));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), bloomStrength, 0.35, bloomThreshold);
      c.addPass(this.bloom);
      c.addPass(new OutputPass());
      this.finalPass = new ShaderPass(FinalShader);
      c.addPass(this.finalPass);
      this.composer = c;
    } else {
      this.bloom = null;
      this.finalPass = null;
    }
    this.split?.build();
    this.resize();
  }

  onResize(fn) {
    this.resizeListeners.push(fn);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
    if (this.camera) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    this.split?.resize(w, h);
    for (const fn of this.resizeListeners) fn(w, h);
  }

  render() {
    if (!this.scene) return;
    if (this.split) { this.split.render(); return; } // split-screen: one viewport per player
    if (this.finalPass) this.applyFx(this.finalPass, this.camera, window.innerWidth / window.innerHeight);
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  /** Per-frame uniforms of the final (speed blur / flare / grade) pass for one view. */
  applyFx(f, camera, aspect) {
    const u = f.uniforms;
    u.uTime.value = (performance.now() - this._t0) / 1000;
    u.uSpeed.value = this.fx.speed;
    u.uLines.value = this.fx.lines ?? 0;
    u.uAspect.value = aspect;
    u.uSaturation.value = this.fx.grade.saturation;
    u.uContrast.value = this.fx.grade.contrast;
    u.uVignette.value = this.fx.grade.vignette;
    u.uWarmth.value = this.fx.grade.warmth;
    let vis = 0;
    if (this.fx.sun) {
      const v = this._v.copy(camera.position).add(this.fx.sun).project(camera);
      const inFront = this.fx.sun.dot(camera.getWorldDirection(new THREE.Vector3())) > 0;
      if (inFront) {
        const edge = Math.max(Math.abs(v.x), Math.abs(v.y));
        vis = 1 - THREE.MathUtils.smoothstep(edge, 0.9, 1.3);
        u.uSunPos.value.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
      }
    }
    u.uSunVis.value = vis;
  }
}

/** Clamps extreme HDR glints and NaN/Inf before bloom. */
export const ClampShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main() {
      vec3 v = texture2D(tDiffuse, vUv).rgb;
      // the HDRI sun can overflow half-float to Inf; Inf * 0 = NaN, which bloom then smears over the frame
      if (!(v.r < 60000.0) || !(v.g < 60000.0) || !(v.b < 60000.0)) v = vec3(4.0);
      v = max(v, vec3(0.0));
      float m = max(v.r, max(v.g, v.b));
      gl_FragColor = vec4(v * min(1.0, 4.0 / max(m, 1e-4)), 1.0);
    }`,
};

/**
 * Physically based sky + image based lighting generated from it, plus sun & fill lights.
 * Returns the sun light so callers can make its shadow follow the player.
 */
export function createAtmosphere(graphics, scene, opts) {
  const pmrem = new THREE.PMREMGenerator(graphics.renderer);
  const hd = opts.hdri && assets.hdri[opts.hdri];
  let sky = null;
  let sunDir;
  let envRT;
  if (hd) {
    // photographed sky: real clouds, real light, real reflections
    sunDir = hd.sunDir.clone();
    if (sunDir.y < 0.06) sunDir.y = 0.06;
    sunDir.normalize();
    scene.background = hd.texture;
    scene.backgroundIntensity = opts.bgIntensity ?? 1;
    envRT = pmrem.fromEquirectangular(hd.texture);
    scene.environment = envRT.texture;
    scene.environmentIntensity = opts.envIntensity ?? 0.8;
    opts = { ...opts, fog: hd.horizon.clone().multiplyScalar(opts.bgIntensity ?? 1) }; // blend the ground edge into the photo's horizon
  } else {
    sky = new Sky();
    sky.scale.setScalar(10000);
    const u = sky.material.uniforms;
    u.turbidity.value = opts.turbidity ?? 4;
    u.rayleigh.value = opts.rayleigh ?? 1.2;
    u.mieCoefficient.value = opts.mie ?? 0.004;
    u.mieDirectionalG.value = 0.85;
    if (u.cloudCoverage) {
      u.cloudCoverage.value = opts.clouds ?? 0.35;
      u.cloudDensity.value = 0.5;
    }
    // The shader's sun disc is ~10^4 brighter than the sky and floods the bloom pass; draw our own instead.
    if (u.showSunDisc) u.showSunDisc.value = 0;
    sunDir = new THREE.Vector3().setFromSphericalCoords(
      1,
      THREE.MathUtils.degToRad(90 - opts.elevation),
      THREE.MathUtils.degToRad(opts.azimuth),
    );
    u.sunPosition.value.copy(sunDir);
    const envScene = new THREE.Scene();
    envScene.add(sky);
    envRT = pmrem.fromScene(envScene, 0.02);
    scene.add(sky);
    scene.environment = envRT.texture;
    scene.environmentIntensity = opts.envIntensity ?? 0.5;
    scene.background = null;
  }
  pmrem.dispose();

  const sunDisc = new THREE.Mesh(
    new THREE.CircleGeometry(opts.elevation < 10 ? 90 : 60, 32),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(opts.sunColor ?? 0xfff1dc).multiplyScalar(opts.elevation < 10 ? 3 : 6), fog: false }),
  );
  sunDisc.visible = !hd; // the HDRI already contains the sun
  sunDisc.position.copy(sunDir).multiplyScalar(4500);
  sunDisc.lookAt(0, 0, 0);
  scene.add(sunDisc);

  const sun = new THREE.DirectionalLight(opts.sunColor ?? 0xfff1dc, opts.sunIntensity ?? 3.2);
  sun.castShadow = true;
  const size = graphics.preset.shadowMapSize;
  sun.shadow.mapSize.set(size, size);
  const s = graphics.preset.shadowMapSize >= 4096 ? 110 : 70; // wider shadow area on High/Ultra
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 400 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 2;
  scene.add(sun, sun.target);

  const hemi = new THREE.HemisphereLight(opts.skyColor ?? 0xbcd7ff, opts.groundColor ?? 0x4a5a32, opts.hemiIntensity ?? 0.3);
  scene.add(hemi);

  if (opts.fog) scene.fog = new THREE.Fog(opts.fog, opts.fogNear ?? 250, opts.fogFar ?? 2400);

  const follow = (target) => {
    sun.position.copy(target).addScaledVector(sunDir, 200);
    sun.target.position.copy(target);
  };

  const followCam = (camPos) => {
    sunDisc.position.copy(camPos).addScaledVector(sunDir, 4500);
    sunDisc.lookAt(camPos);
  };

  return { sky, sun, sunDir, hemi, envRT, follow, followCam };
}

/** Procedural normal map from value noise (several octaves). */
export function noiseNormalMap(size, strength = 2, { repeat = null, anisotropy = 8, scales = [4, 16, 64] } = {}) {
  const h = new Float32Array(size * size);
  for (const sc of scales) {
    const g = sc + 1;
    const grid = Array.from({ length: g * g }, () => Math.random());
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = (x / size) * sc, fy = (y / size) * sc;
      const ix = Math.floor(fx), iy = Math.floor(fy);
      const tx = fx - ix, ty = fy - iy;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const at = (a, b) => grid[(b % sc) * g + (a % sc)];
      const v = (at(ix, iy) * (1 - sx) + at(ix + 1, iy) * sx) * (1 - sy) + (at(ix, iy + 1) * (1 - sx) + at(ix + 1, iy + 1) * sx) * sy;
      h[y * size + x] += v / Math.sqrt(sc);
    }
  }
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const H = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    const i = (y * size + x) * 4;
    img.data[i] = ((-dx / l) * 0.5 + 0.5) * 255;
    img.data[i + 1] = ((dy / l) * 0.5 + 0.5) * 255;
    img.data[i + 2] = ((1 / l) * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
}

/** Helper: canvas → texture. */
export function canvasTexture(w, h, draw, { repeat = null, srgb = true, anisotropy = 8 } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

export function noise(ctx, w, h, base, spread, count, size = 1) {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < count; i++) {
    const v = (Math.random() - 0.5) * spread;
    ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, size, size);
  }
}

/**
 * Final display-space pass: colour grade, speed radial blur, sun lens-flare (occlusion read
 * from the frame itself), vignette and film grain.
 */
export const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uLines: { value: 0 },
    uAspect: { value: 1 },
    uSaturation: { value: 1.1 },
    uContrast: { value: 1.05 },
    uVignette: { value: 0.45 },
    uWarmth: { value: 0 },
    uSunPos: { value: new THREE.Vector2(0.5, 0.5) },
    uSunVis: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uSpeed, uLines, uAspect, uSaturation, uContrast, uVignette, uWarmth, uSunVis;
    uniform vec2 uSunPos;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    void main() {
      vec2 uv = vUv;
      vec2 dir = uv - 0.5;
      float d = length(dir * vec2(uAspect, 1.0));
      vec3 col = texture2D(tDiffuse, uv).rgb;

      // radial motion blur towards the edges at speed
      float blur = uSpeed * smoothstep(0.2, 0.85, d);
      if (blur > 0.002) {
        vec3 acc = col;
        for (int i = 1; i < 8; i++) {
          float k = float(i) / 7.0 * blur * 0.045;
          acc += texture2D(tDiffuse, uv - dir * k).rgb;
        }
        col = acc / 8.0;
        // slight chromatic fringe
        col.r = mix(col.r, texture2D(tDiffuse, uv - dir * blur * 0.006).r, 0.6);
        col.b = mix(col.b, texture2D(tDiffuse, uv + dir * blur * 0.006).b, 0.6);
      }

      // speed lines: thin streaks flickering in at the screen edges
      if (uLines > 0.01) {
        float ang = atan(dir.y, dir.x);
        float lane = floor(ang * 95.0);
        float seed = hash(vec2(lane, floor(uTime * 14.0 + hash(vec2(lane, 3.0)) * 10.0)));
        float on = step(0.93, seed);
        float along = fract(d * 2.2 - uTime * 6.0 + hash(vec2(lane, 7.0)));
        float streak = on * smoothstep(0.0, 0.25, along) * (1.0 - smoothstep(0.35, 0.6, along));
        float edge = smoothstep(0.45, 0.95, d);
        col = mix(col, col + vec3(0.9, 0.95, 1.0) * 0.22, streak * edge * uLines);
      }

      // lens flare, only if the sun pixel is actually unobstructed sky
      if (uSunVis > 0.0) {
        float occ = 0.0;
        for (int i = 0; i < 5; i++) {
          float a = float(i) * 1.2566;
          occ += smoothstep(0.88, 0.99, luma(texture2D(tDiffuse, uSunPos + vec2(cos(a), sin(a)) * 0.006).rgb));
        }
        float vis = uSunVis * occ / 5.0;
        if (!(vis >= 0.0 && vis <= 1.0)) vis = 0.0; // never let a bad sample poison every pixel
        vec2 sv = (uv - uSunPos) * vec2(uAspect, 1.0);
        float sd = length(sv);
        col += vec3(1.0, 0.82, 0.6) * (exp(-sd * 9.0) * 0.14 + exp(-sd * 40.0) * 0.22) * vis;
        col += vec3(1.0, 0.75, 0.5) * exp(-abs(sv.y) * 160.0) * exp(-abs(sv.x) * 2.5) * 0.12 * vis; // anamorphic streak
        vec2 axis = vec2(0.5) - uSunPos;
        for (int i = 1; i <= 5; i++) {
          float fi = float(i);
          vec2 gp = uSunPos + axis * (fi * 0.42);
          float r = 0.018 + 0.014 * fi;
          float g = 1.0 - smoothstep(r * 0.55, r, length((uv - gp) * vec2(uAspect, 1.0)));
          vec3 tint = mix(vec3(0.4, 0.7, 1.0), vec3(1.0, 0.6, 0.3), fract(fi * 0.37));
          col += tint * g * 0.05 * vis;
        }
      }

      // grade
      float l = luma(col);
      col = mix(vec3(l), col, uSaturation);
      col = (col - 0.5) * uContrast + 0.5;
      col += vec3(0.03, 0.01, -0.03) * uWarmth;
      // lift shadows slightly blue, highlights slightly warm (filmic split tone)
      col += mix(vec3(-0.004, 0.0, 0.012), vec3(0.012, 0.006, -0.008), smoothstep(0.2, 0.8, l));

      col *= mix(1.0, 1.0 - smoothstep(0.25, 1.05, d), uVignette);
      col += (hash(uv * 1000.0 + uTime) - 0.5) * 0.025;
      if (!(col.r >= 0.0) || !(col.g >= 0.0) || !(col.b >= 0.0)) col = texture2D(tDiffuse, vUv).rgb;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`,
};
