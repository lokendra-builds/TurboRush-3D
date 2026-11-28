import * as THREE from 'three';
import { buildCarModel } from './carModel.js';
import { fmtTime as fmt } from './hud.js';

// ---------------------------------------------------------------- time trial + ghost car
// A ghost is the player's best lap sampled at HZ by lap time: model transform (position, yaw, slope pitch,
// body pitch/roll/lift), front-wheel steer and lap distance. Stored in economy.data.ghosts[track|weather]
// as base64 (Float32 x/z/dist + Int16 for the rest, ~26 bytes per sample).

const HZ = 30;
const MAX_GHOSTS = 8; // oldest ghosts are dropped beyond this
const MAX_B64 = 150000; // longer laps are stored at half rate to stay under this
export const PB_REWARD = 200; // small fixed prize for a new personal best

// Int16 channels and their scale
const I16 = [['y', 50], ['yaw', 10000], ['rp', 10000], ['bp', 10000], ['br', 10000], ['by', 1000], ['st', 10000]];
const F32 = ['x', 'z', 'd'];

export const ghostKey = (trackId, weather) => `${trackId}|${weather === 'rain' ? 'rain' : 'clear'}`;

/** Car shape of the saved ghost for this track/weather (so the race loader can fetch its model). */
export function ghostShape(economy, trackId, weather) {
  return economy.data.ghosts?.[ghostKey(trackId, weather)]?.shape ?? null;
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** samples: { x: [], z: [], ... } (plain arrays, one entry per sample) → base64 */
function encode(s, n, step) {
  const m = Math.ceil(n / step);
  const buf = new ArrayBuffer(m * (F32.length * 4 + I16.length * 2));
  const f = new Float32Array(buf, 0, m * F32.length);
  const h = new Int16Array(buf, m * F32.length * 4, m * I16.length);
  for (let j = 0; j < m; j++) {
    const i = j * step;
    F32.forEach((k, c) => { f[c * m + j] = s[k][i]; });
    I16.forEach(([k, sc], c) => { h[c * m + j] = Math.max(-32767, Math.min(32767, Math.round(s[k][i] * sc))); });
  }
  return toB64(new Uint8Array(buf));
}

function decode(b64, n) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const f = new Float32Array(bytes.buffer, 0, n * F32.length);
  const h = new Int16Array(bytes.buffer, n * F32.length * 4, n * I16.length);
  const s = {};
  F32.forEach((k, c) => { s[k] = f.slice(c * n, (c + 1) * n); });
  I16.forEach(([k, sc], c) => { s[k] = Float32Array.from(h.subarray(c * n, (c + 1) * n), (v) => v / sc); });
  return s;
}

/** Holographic see-through material: fresnel rim + faint scanlines, no depth writes, no shadows. */
function ghostMaterial(color) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uOpacity: { value: 1 } },
    vertexShader: `
      varying vec3 vN; varying vec3 vV; varying float vY;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        vY = (modelMatrix * vec4(position, 1.0)).y;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uTime; uniform float uOpacity;
      varying vec3 vN; varying vec3 vV; varying float vY;
      void main() {
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        float scan = 0.8 + 0.2 * sin(vY * 40.0 - uTime * 5.0);
        vec3 col = mix(uColor, vec3(0.8, 1.0, 1.0), f) * 1.6;
        gl_FragColor = vec4(col, (0.22 + 0.7 * f) * scan * uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** The visible ghost car: the same model with every material swapped for the hologram material. */
class GhostCar {
  constructor(shape, scene) {
    const m = (this.model = buildCarModel(shape, '#ffffff'));
    this.mat = ghostMaterial(0x39d0ff);
    m.setDetail?.(false);
    m.root.traverse((o) => {
      o.castShadow = o.receiveShadow = false;
      if (o.material) o.material = this.mat; // never touch the shared originals
      o.renderOrder = 5;
    });
    for (const h of [m.blob, ...(m.flames ?? []), ...(m.blurDiscs ?? [])]) if (h) h.visible = false;
    m.blurDiscs = [];
    m.root.visible = false;
    scene.add(m.root);
  }

  /** Pose from a decoded ghost at fractional sample index u. */
  pose(s, u, dt) {
    const n = s.x.length;
    const i = Math.min(n - 2, Math.floor(u));
    const a = Math.min(1, u - i);
    const L = (k) => s[k][i] + (s[k][i + 1] - s[k][i]) * a;
    const m = this.model;
    const px = m.root.position.x, pz = m.root.position.z;
    m.root.position.set(L('x'), L('y'), L('z'));
    m.root.rotation.set(L('rp'), s.yaw[i] + wrap(s.yaw[i + 1] - s.yaw[i]) * a, 0, 'YXZ');
    m.body.rotation.set(L('bp'), 0, L('br'));
    m.body.position.y = L('by');
    // wheels spin with the distance covered since the last frame
    const moved = Math.hypot(m.root.position.x - px, m.root.position.z - pz);
    const spin = dt > 0 && moved < 5 ? moved / (m.wheelRadius || 0.35) : 0;
    const st = L('st');
    for (const w of m.wheels) {
      w.spin.rotation.x += spin;
      if (w.front) w.pivot.rotation.y = st;
    }
  }
}

export class TimeTrial {
  /** race: the Race (mode 'timetrial'); opts: { economy, trackId, weather, carName, shape, color, toast, onPb } */
  constructor(race, opts) {
    this.race = race;
    this.o = opts;
    this.key = ghostKey(opts.trackId, opts.weather);
    this.showGhost = true;
    this.active = false; // timing a lap
    this.valid = true;
    this.lapNo = 0;
    this.lapStartT = 0;
    this.ghost = null; // { t, n, hz, s(decoded), sec, mono(dist running max) }
    this.ghostCar = null;
    this.bestSec = [null, null, null];
    this.sessionBest = null;
    this.delta = null;
    this.sectors = [null, null, null]; // { t, cls } for the current lap
    const saved = opts.economy.data.ghosts?.[this.key];
    if (saved) {
      try { this.setGhost(saved, decode(saved.d, saved.n)); } catch (e) { console.warn('ghost decode failed', e); }
      this.bestSec = saved.bs ?? this.bestSec;
    }
    // resets (R) void the lap: the ghost has to be a clean run
    const p = race.player;
    const reset = p.reset.bind(p);
    p.reset = (tr) => { if (this.active) { this.valid = false; this.race.hud.ticker('Lap invalidated (reset)'); } reset(tr); };
  }

  get best() { return this.ghost?.t ?? null; }

  setGhost(meta, s) {
    const n = s.x.length;
    const mono = new Float32Array(n);
    let mx = 0;
    for (let i = 0; i < n; i++) mono[i] = mx = Math.max(mx, s.d[i]);
    this.ghost = { t: meta.t, hz: meta.hz, n, s, sec: meta.sec, mono, car: meta.car };
    const shape = meta.shape ?? this.o.shape;
    if (!this.ghostCar || this.ghostCar.shape !== shape) {
      if (this.ghostCar) this.race.scene.remove(this.ghostCar.model.root);
      this.ghostCar = new GhostCar(shape, this.race.scene);
      this.ghostCar.shape = shape;
    }
  }

  /** Lap time the ghost needed to reach lap distance d. */
  ghostTimeAt(d) {
    const g = this.ghost;
    const m = g.mono;
    let lo = 0, hi = g.n - 1;
    if (d <= m[0]) return 0;
    if (d >= m[hi]) return g.t;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (m[mid] < d) lo = mid; else hi = mid; }
    const a = (d - m[lo]) / Math.max(1e-6, m[hi] - m[lo]);
    return (lo + a) / g.hz;
  }

  lapDist() {
    const car = this.race.player;
    const tr = this.race.track;
    let d = Math.max(0, car.trackIndex) * tr.spacing + (car.along ?? 0);
    if (d > tr.length * 0.8 && this.lapT() < 5) d -= tr.length; // just behind the line
    return Math.min(tr.length, Math.max(0, d));
  }

  lapT() { return this.race.raceTime - this.lapStartT; }

  /** Restart the lap from the grid (T / R3). */
  restart() {
    const r = this.race, p = r.player;
    p.place(r.track, r.track.N - 8, 0);
    p.lap = 0;
    p.passedHalf = true;
    p.prevIndex = p.trackIndex;
    p.nitro = p.stats.nitroCap;
    r.chase.initialized = false;
    this.active = false;
    this.delta = null;
    this.sectors = [null, null, null];
    if (this.ghostCar) this.ghostCar.model.root.visible = false;
    r.hud.message('RESTART', '', 0.9);
  }

  /** Race hook: the player crossed the start/finish line. */
  onLap() {
    const now = this.race.raceTime;
    // only a full lap counts (reversing back over the line must not produce a 3-second 'lap')
    if (this.active && this.half && this.sector === 2) this.finishLap(now - this.lapStartT);
    this.active = true;
    this.valid = true;
    this.lapNo++;
    this.lapStartT = now;
    this.sector = 0;
    this.half = false;
    this.sectors = [null, null, null];
    this.splitT = [0, 0, 0];
    this.rec = { n: 0, s: Object.fromEntries([...F32, ...I16.map((c) => c[0])].map((k) => [k, []])) };
    this.prev = null;
    this.sample(0);
  }

  split(i, t) {
    const prevT = i ? this.splitT[i - 1] : 0;
    const st = t - prevT;
    this.splitT[i] = t;
    const ref = this.ghost?.sec?.[i];
    let cls = 'yellow';
    if (this.bestSec[i] == null || st < this.bestSec[i]) { cls = 'purple'; if (this.valid) this.bestSec[i] = st; }
    else if (ref == null || st < ref) cls = 'green';
    if (!this.valid) cls = 'yellow';
    this.sectors[i] = { t: st, cls, at: performance.now() };
  }

  finishLap(t) {
    this.split(2, t);
    const sec = [this.splitT[0], this.splitT[1] - this.splitT[0], t - this.splitT[1]];
    this.sessionBest = this.sessionBest == null ? t : Math.min(this.sessionBest, t);
    const pb = this.valid && (this.best == null || t < this.best);
    const hud = this.race.hud;
    if (!this.valid) { hud.message(`${fmt(t)} · INVALID`, '', 2); return; }
    if (!pb) {
      hud.message(`${fmt(t)}  +${(t - this.best).toFixed(3)}`, '', 2);
      this.saveBests();
      return;
    }
    const prev = this.best;
    const s = this.rec.s;
    const meta = { t, hz: HZ, n: this.rec.n, shape: this.o.shape, car: this.o.carName, sec };
    this.setGhost(meta, Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Float32Array.from(v)])));
    hud.message(prev == null ? `LAP SET ${fmt(t)}` : `⏱ NEW PB ${fmt(t)}`, 'gold', 2.4);
    this.store(meta, s);
    // lap records screen + a small fixed prize
    const eco = this.o.economy;
    eco.record(this.o.trackId, { bestLap: t, time: null }, this.o.carName, 0, 1);
    eco.data.money += PB_REWARD;
    eco.data.stats.earned += PB_REWARD;
    eco.save();
    this.o.onPb?.(t, prev);
  }

  /** Persist the PB ghost (compact, capped) + best sectors. */
  store(meta, s) {
    const eco = this.o.economy;
    const ghosts = (eco.data.ghosts ??= {});
    let step = 1, d;
    do { d = encode(s, meta.n, step); step++; } while (d.length > MAX_B64 && step <= 4);
    ghosts[this.key] = { ...meta, hz: HZ / (step - 1), n: Math.ceil(meta.n / (step - 1)), d, bs: this.bestSec, at: Date.now() };
    const keys = Object.keys(ghosts).sort((a, b) => (ghosts[b].at ?? 0) - (ghosts[a].at ?? 0));
    for (const k of keys.slice(MAX_GHOSTS)) delete ghosts[k];
    try { eco.save(); } catch (e) {
      // storage full: keep the save usable without this ghost
      delete ghosts[this.key];
      eco.save();
      this.o.toast?.('Ghost could not be saved (storage full)', 'err');
    }
  }

  saveBests() {
    const g = this.o.economy.data.ghosts?.[this.key];
    if (g) { g.bs = this.bestSec; this.o.economy.save(); }
  }

  /** Record one sample at lap time ts (lerped between the previous and current frame). */
  sample(t) {
    const m = this.race.player.model;
    const cur = {
      t, x: m.root.position.x, y: m.root.position.y, z: m.root.position.z, d: this.lapDist(),
      yaw: wrap(m.root.rotation.y), rp: m.root.rotation.x, bp: m.body.rotation.x, br: m.body.rotation.z, by: m.body.position.y,
      st: m.wheels.find((w) => w.front)?.pivot.rotation.y ?? 0,
    };
    const rec = this.rec;
    const p = this.prev ?? cur;
    while (rec.n / HZ <= t + 1e-9) {
      const ts = rec.n / HZ;
      const a = cur.t > p.t ? (ts - p.t) / (cur.t - p.t) : 1;
      for (const k in rec.s) rec.s[k].push(k === 'yaw' ? wrap(p.yaw + wrap(cur.yaw - p.yaw) * a) : p[k] + (cur[k] - p[k]) * a);
      rec.n++;
    }
    this.prev = cur;
  }

  /** Called every frame after physics + lap counting. */
  update(dt) {
    const r = this.race;
    const inp = r.input;
    if (inp.pressed('KeyG')) {
      this.showGhost = !this.showGhost;
      r.hud.ticker(this.showGhost ? 'Ghost ON' : 'Ghost OFF', 1.5);
    }
    if (inp.pressed('KeyT') && r.state === 'racing') this.restart();
    const t = this.lapT();
    let d = 0;
    if (this.active) {
      d = this.lapDist();
      if (this.rec.n < HZ * 600) this.sample(t);
      const L = r.track.length;
      if (d > L * 0.4 && d < L * 0.6) this.half = true;
      const b = (L * (this.sector + 1)) / 3;
      if (this.sector < 2 && d >= b && d < b + L * 0.15 && t > 1) this.split(this.sector++, t);
    }
    const g = this.ghost;
    const gc = this.ghostCar;
    this.delta = g && this.active && t > 1 && d > 5 ? t - this.ghostTimeAt(d) : null;
    let ghostPos = null;
    if (gc) {
      const u = t * g.hz;
      const on = this.showGhost && this.active && u < g.n - 1;
      gc.model.root.visible = on;
      if (on) {
        gc.pose(g.s, u, dt);
        ghostPos = gc.model.root.position;
        // fade out when it overlaps the player so the car stays readable
        const near = ghostPos.distanceTo(r.player.pos);
        gc.mat.uniforms.uOpacity.value = Math.min(1, 0.25 + near / 8);
        gc.mat.uniforms.uTime.value += dt;
      }
    }
    r.hud.timeTrial({ delta: this.delta, sectors: this.sectors, lap: Math.max(1, this.lapNo), valid: this.valid, ghostPos, ghostOn: this.showGhost && !!g });
  }
}
