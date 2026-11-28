import * as THREE from 'three';
import { ChaseCamera } from './effects.js';
import { fmtTime } from './hud.js';
import { PhotoMode } from './photo.js';

// ---------------------------------------------------------------- recording
export const REPLAY_HZ = 30;
// per-car channels, one Float32 each per sample (~80 B per car per sample)
const CH = ['x', 'y', 'z', 'yaw', 'rx', 'pitch', 'roll', 'speed', 'steer', 'slipAngle', 'vx', 'vz', 'travel', 'groundH',
  'progress', 'lateral', 'rpm', 'gear', 'throttle'];
const F = CH.length;
const C = Object.fromEntries(CH.map((k, i) => [k, i]));
const NITRO = 1, BRAKE = 2;
const MAX_SAMPLES = REPLAY_HZ * 60 * 30; // hard cap: 30 minutes

/** Records every car's visible state at ~30 Hz into growable typed arrays. */
export class ReplayRecorder {
  constructor(race) {
    this.race = race;
    this.cars = race.cars.slice(); // the grid at the start (cars added later, e.g. ghosts, aren't recorded)
    this.n = 0;
    this.cap = 2048;
    this.time = new Float64Array(this.cap);
    this.data = race.cars.map(() => new Float32Array(this.cap * F));
    this.flags = race.cars.map(() => new Uint8Array(this.cap));
    this.clock = 0;
    this.goTime = null;
    this.stopped = false;
  }

  grow() {
    this.cap *= 2;
    const t = new Float64Array(this.cap); t.set(this.time); this.time = t;
    this.data = this.data.map((a) => { const b = new Float32Array(this.cap * F); b.set(a); return b; });
    this.flags = this.flags.map((a) => { const b = new Uint8Array(this.cap); b.set(a); return b; });
  }

  record(dt) {
    this.clock += dt;
    const r = this.race;
    if (this.stopped) return;
    if (this.goTime === null && r.state !== 'countdown') this.goTime = this.clock;
    // keep rolling a few seconds past the player's finish, then stop (the race idles behind the results)
    if (r.state === 'finished') {
      this.endAt ??= this.clock + 6;
      if (this.clock > this.endAt) { this.stopped = true; return; }
    }
    if (this.n && this.clock - this.time[this.n - 1] < 1 / REPLAY_HZ - 1e-4) return;
    if (this.n >= MAX_SAMPLES) { this.stopped = true; return; }
    if (this.n === this.cap) this.grow();
    const i = this.n++;
    this.time[i] = this.clock;
    const N = r.track.N;
    this.cars.forEach((c, k) => {
      const d = this.data[k];
      const o = i * F;
      d[o] = c.pos.x; d[o + 1] = c.pos.y; d[o + 2] = c.pos.z;
      d[o + 3] = c.yaw; d[o + 4] = c.model.root.rotation.x; d[o + 5] = c.pitch ?? 0; d[o + 6] = c.roll ?? 0;
      d[o + 7] = c.speed; d[o + 8] = c.steer ?? 0; d[o + 9] = c.slipAngle ?? 0; d[o + 10] = c.vx; d[o + 11] = c.vz;
      d[o + 12] = c.travel ?? 0; d[o + 13] = c.groundH ?? c.pos.y; d[o + 14] = c.lap + c.trackIndex / N; d[o + 15] = c.lateral ?? 0;
      d[o + 16] = c.rpm ?? 0.2; d[o + 17] = typeof c.gear === 'number' ? c.gear : 1; d[o + 18] = c.input?.throttle ?? 0;
      this.flags[k][i] = (c.nitroActive ? NITRO : 0) | (c.input?.brake > 0 ? BRAKE : 0);
    });
  }

  get duration() { return this.n ? this.time[this.n - 1] : 0; }
  /** Bytes actually holding samples (allocated capacity may be up to 2x). */
  get bytes() { return this.n * (8 + this.data.length * (F * 4 + 1)); }
  get allocated() { return this.cap * (8 + this.data.length * (F * 4 + 1)); }
}

// ---------------------------------------------------------------- playback
const SNAP_KEYS = ['yaw', 'pitch', 'roll', 'speed', 'steer', 'slipAngle', 'vx', 'vz', 'travel', 'groundH', 'lateral', 'rpm',
  'gear', 'air', 'slopeAlong', 'airPitch', 'nitroActive', 'trackIndex'];
const lerpAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const CAMS = ['auto', 'chase', 'bumper', 'trackside', 'orbit'];

/** Plays a recording back on the race's own car models with auto-switching TV cameras. No physics runs. */
export class ReplayPlayer {
  constructor(race) {
    this.race = race;
    this.rec = race.recorder;
    this.cars = this.rec.cars;
    this.camera = race.camera;
    this.t0 = Math.max(0, (this.rec.goTime ?? 0) - 1.5); // skip most of the countdown
    this.t = this.t0;
    this.rate = 1;
    this.playing = true;
    this.follow = Math.max(0, this.cars.indexOf(race.player));
    this.camMode = 'auto';
    this.shot = null; // current camera in auto mode
    this.shotTime = 0;
    this.chase = new ChaseCamera(this.camera);
    this.inp = this.cars.map(() => ({ brake: 0, throttle: 0, steer: 0 }));
    this.s = new Float32Array(F);
    this._v = new THREE.Vector3();
    this.spot = null;
    this.orbitA = 0;
    // snapshot what we overwrite so the race resumes untouched afterwards
    this.snap = this.cars.map((c) => ({ pos: c.pos.clone(), ...Object.fromEntries(SNAP_KEYS.map((k) => [k, c[k]])) }));
    race.replay = this;
    this.cut();
  }

  get end() { return this.rec.duration; }
  get length() { return this.end - this.t0; }

  stop() {
    const r = this.race;
    this.cars.forEach((c, k) => {
      const s = this.snap[k];
      c.pos.copy(s.pos);
      for (const key of SNAP_KEYS) c[key] = s[key];
      c.syncModel(0);
    });
    r.chase.initialized = false;
    this.camera.near = 0.1;
    this.camera.fov = 60;
    this.camera.updateProjectionMatrix();
    r.replay = null;
  }

  seek(t) {
    this.t = THREE.MathUtils.clamp(t, this.t0, this.end);
    this.cut();
  }

  setRate(r) { this.rate = r; }
  toggle() {
    if (!this.playing && this.t >= this.end - 1e-3) this.t = this.t0;
    this.playing = !this.playing;
  }

  nextCar(dir = 1) {
    const n = this.cars.length;
    this.follow = (this.follow + dir + n) % n;
    this.cut();
  }

  nextCam() {
    this.camMode = CAMS[(CAMS.indexOf(this.camMode) + 1) % CAMS.length];
    this.cut();
  }

  /** Hard cut: the next frame snaps every camera instead of easing. */
  cut() {
    this.chase.initialized = false;
    this.spot = null;
    this.shot = null;
    this.snapCam = true;
  }

  /** Interpolated sample of car k at time t into this.s; returns the flags of the earlier sample. */
  sample(k, t) {
    const rec = this.rec, T = rec.time, n = rec.n;
    let lo = 0, hi = n - 1;
    if (t <= T[0]) hi = 0;
    else if (t >= T[n - 1]) lo = hi = n - 1;
    else {
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m; else hi = m; }
    }
    const a = lo * F, b = hi * F, d = rec.data[k], s = this.s;
    const u = hi > lo ? (t - T[lo]) / (T[hi] - T[lo]) : 0;
    for (let i = 0; i < F; i++) s[i] = d[a + i] + (d[b + i] - d[a + i]) * u;
    s[C.yaw] = lerpAngle(d[a + C.yaw], d[b + C.yaw], u);
    s[C.gear] = d[(u < 0.5 ? a : b) + C.gear];
    return rec.flags[k][u < 0.5 ? lo : hi];
  }

  applyCars(dt) {
    const r = this.race, N = r.track.N, s = this.s;
    this.order = [];
    this.cars.forEach((c, k) => {
      const f = this.sample(k, this.t);
      c.pos.set(s[C.x], s[C.y], s[C.z]);
      c.yaw = s[C.yaw];
      c.pitch = s[C.pitch]; c.roll = s[C.roll];
      c.speed = s[C.speed]; c.steer = s[C.steer]; c.slipAngle = s[C.slipAngle];
      c.vx = s[C.vx]; c.vz = s[C.vz]; c.travel = s[C.travel]; c.groundH = s[C.groundH]; c.lateral = s[C.lateral];
      c.rpm = s[C.rpm]; c.gear = s[C.gear];
      c.air = false;
      c.slopeAlong = Math.tan(-s[C.rx]);
      c.nitroActive = !!(f & NITRO);
      const p = s[C.progress];
      c.trackIndex = Math.min(N - 1, Math.floor((((p % 1) + 1) % 1) * N));
      this.order.push({ k, p });
      const inp = this.inp[k];
      inp.brake = f & BRAKE ? 1 : 0;
      inp.throttle = s[C.throttle];
      c.syncModel(dt, inp);
    });
    this.order.sort((a, b) => b.p - a.p);
  }

  update(dt) {
    const r = this.race;
    if (this.playing) {
      this.t += dt * this.rate;
      if (this.t >= this.end) { this.t = this.end; this.playing = false; }
    }
    const sdt = this.playing ? dt * this.rate : 0;
    this.applyCars(sdt);
    const car = this.cars[this.follow];
    this.updateCamera(sdt, car);
    this.snapCam = false;

    // LOD, lighting, ambience — the same bookkeeping Race.update does, minus physics
    for (const c of r.cars) {
      if (!c.model.setDetail) continue;
      const near = c.pos.distanceToSquared(this.camera.position) < 28 * 28;
      if (c.detailOn !== near) { c.model.setDetail(near); c.detailOn = near; }
    }
    r.rain?.update(dt, this.camera, { x: car.vx, z: car.vz });
    r.smoke.update(sdt);
    r.sparks.update(sdt);
    if (car.nitroActive && sdt > 0) {
      for (const e of car.model.exhausts ?? []) {
        const v = this._v.copy(e);
        car.model.body.localToWorld(v);
        r.sparks.emit(v.x, v.y, v.z, -Math.sin(car.yaw) * 4, 0.3, -Math.cos(car.yaw) * 4, 0.2, 0.35, -0.5, 0.4, 0.7, 2.0, 0.8);
      }
    }
    r.atmo.follow(car.pos);
    if (r.cubeCam && r.cubeFrame++ % 3 === 0) {
      const p = r.player;
      p.model.root.visible = false;
      r.cubeCam.position.set(p.pos.x, 0.8, p.pos.z);
      r.cubeCam.update(r.graphics.renderer, r.scene);
      p.model.root.visible = true;
    }
    r.track.update(performance.now() / 1000);
    r.atmo.followCam(this.camera.position);
    r.graphics.fx.speed = 0;
    r.graphics.fx.lines = 0;
    const k = this.inp[this.follow];
    if (this.playing) r.sound.updateEngine(car.rpm, k.throttle, car.nitroActive, 0, Math.abs(car.speed) / car.stats.maxSpeed, car.gear);
    else r.sound.updateEngine(0.15, 0, false, 0, 0, 'N');
    this.onUpdate?.(this);
  }

  // ---------------------------------------------------------------- cameras
  updateCamera(dt, car) {
    let mode = this.camMode;
    if (mode === 'auto') {
      this.shotTime -= dt;
      if (!this.shot || this.shotTime <= 0 || (this.shot === 'trackside' && this.spotDone)) {
        const pool = ['trackside', 'trackside', 'chase', 'bumper', 'orbit', 'trackside'].filter((m) => m !== this.shot);
        this.shot = pool[Math.floor(Math.random() * pool.length)];
        this.shotTime = this.shot === 'trackside' ? 9 : 3.5 + Math.random() * 3;
        this.chase.initialized = false;
        this.spot = null;
        this.spotDone = false;
        this.snapCam = true;
      }
      mode = this.shot;
    }
    this.mode = mode;
    const cam = this.camera;
    if (cam.near !== 0.1) { cam.near = 0.1; cam.updateProjectionMatrix(); }
    if (mode === 'chase') {
      if (this.snapCam) cam.fov = 60;
      this.chase.update(dt, car, car.stats.maxSpeed, this.race.track);
    } else if (mode === 'bumper') {
      const m = car.model;
      m.root.updateMatrixWorld();
      const v = this._v.set(0, 0.55, (m.length ?? 4.4) * 0.5 + 0.15);
      m.root.localToWorld(v);
      cam.position.copy(v);
      const look = this._v.set(0, 0.5, 30);
      m.root.localToWorld(look);
      cam.lookAt(look);
      cam.fov = 72 + Math.min(1, Math.abs(car.speed) / car.stats.maxSpeed) * 8;
      cam.updateProjectionMatrix();
    } else if (mode === 'orbit') {
      // helicopter: high, slowly circling the car
      this.orbitA += dt * 0.25;
      const a = car.yaw + Math.PI * 0.75 + this.orbitA;
      cam.position.set(car.pos.x + Math.sin(a) * 30, car.pos.y + 20, car.pos.z + Math.cos(a) * 30);
      cam.lookAt(car.pos.x + car.vx * 0.3, car.pos.y + 0.5, car.pos.z + car.vz * 0.3);
      cam.fov = 45;
      cam.updateProjectionMatrix();
    } else {
      this.trackside(dt, car);
    }
  }

  /** TV camera on a tripod beside the track ahead of the car: long lens that pans with it and widens as it passes. */
  trackside(dt, car) {
    const tr = this.race.track, N = tr.N, cam = this.camera;
    const ci = car.trackIndex;
    if (this.spot) {
      // car passed the spot by 25 m (or wandered far): place the next camera
      const ahead = ((this.spot.i - ci + N * 1.5) % N) - N * 0.5;
      if (ahead < -12 || ahead > 90) { this.spotDone = true; if (this.camMode !== 'auto') this.spot = null; }
    }
    if (!this.spot) {
      const sp = Math.max(10, Math.abs(car.speed));
      const i = (ci + Math.round(THREE.MathUtils.clamp(sp * 3.2, 30, 110) / tr.spacing)) % N;
      // outside of the bend, inside the wall (no armco in the way), tripod height
      const turn = tr.turnAt(i, 8);
      const side = Math.abs(turn) > 0.05 ? Math.sign(turn) : (Math.random() < 0.5 ? -1 : 1);
      const lat = side * THREE.MathUtils.clamp((tr.roadHalf + tr.kerbWidth + tr.wallOffset) / 2 + 0.5, tr.roadHalf + 2, tr.wallOffset - 1);
      const p = tr.points[i], n = tr.normals[i];
      const x = p.x + n.x * lat, z = p.z + n.z * lat;
      const y = Math.max(p.y, tr.groundY(x, z)) + 1.2 + Math.random() * 1.6;
      this.spot = { i, pos: new THREE.Vector3(x, y, z) };
      this.spotDone = false;
      this.aim = null;
    }
    cam.position.copy(this.spot.pos);
    // aim slightly ahead of the car, eased like a camera operator
    const tx = car.pos.x + car.vx * 0.12, ty = car.pos.y + 0.7, tz = car.pos.z + car.vz * 0.12;
    if (!this.aim || this.snapCam) this.aim = new THREE.Vector3(tx, ty, tz);
    else {
      const a = 1 - Math.exp(-dt * 10);
      this.aim.x += (tx - this.aim.x) * a; this.aim.y += (ty - this.aim.y) * a; this.aim.z += (tz - this.aim.z) * a;
    }
    cam.lookAt(this.aim);
    const d = cam.position.distanceTo(car.pos);
    cam.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(5.5 / d)), 7, 55);
    cam.updateProjectionMatrix();
  }
}

// ---------------------------------------------------------------- UI glue
const $ = (id) => document.getElementById(id);
const RATES = [0.25, 0.5, 1, 2];
const CAM_LABEL = { auto: 'AUTO', chase: 'CHASE', bumper: 'BUMPER', trackside: 'TV', orbit: 'HELI' };

/** Wires the results "watch replay" / pause "photo mode" buttons and the replay + photo overlays. */
export function setupReplay({ app, hud, sound, input, graphics, showScreen }) {
  const race = () => app.race;
  const seek = $('rp-seek');
  let seeking = false;

  $('rp-speeds').innerHTML = RATES.map((r) => `<button class="btn small" data-rate="${r}" tabindex="-1">${r}×</button>`).join('');
  const syncUI = (p) => {
    $('rp-play').textContent = p.playing ? '❚❚' : '▶';
    $('rp-cam').textContent = `CAM · ${CAM_LABEL[p.camMode]}${p.camMode === 'auto' ? ` (${CAM_LABEL[p.mode] ?? ''})` : ''}`;
    document.querySelectorAll('#rp-speeds [data-rate]').forEach((b) => b.classList.toggle('sel', +b.dataset.rate === p.rate));
    const c = p.cars[p.follow];
    const pos = p.order.findIndex((o) => o.k === p.follow) + 1;
    const lap = THREE.MathUtils.clamp(Math.floor(p.order[pos - 1].p), 1, p.race.laps);
    $('rp-car').innerHTML = `<span class="sw" style="background:${c.color}"></span>P${pos} · ${c.name} <span class="muted">LAP ${lap}/${p.race.laps}</span>`;
    $('rp-time').textContent = fmtTime(Math.max(0, p.t - (p.rec.goTime ?? 0))).slice(0, -2);
    $('rp-dur').textContent = fmtTime(p.end - (p.rec.goTime ?? 0)).slice(0, -2);
    if (!seeking) seek.value = String(Math.round(((p.t - p.t0) / Math.max(1e-3, p.length)) * 1000));
  };

  function startReplay() {
    const r = race();
    if (!r?.recorder?.n || app.state !== 'results') return;
    sound.click();
    const p = new ReplayPlayer(r);
    p.onUpdate = syncUI;
    hud.hide();
    app.state = 'replay';
    showScreen('replay');
    requestAnimationFrame(() => document.activeElement?.blur());
  }
  function exitReplay() {
    const r = race();
    if (!r?.replay) return;
    sound.click();
    r.replay.stop();
    app.state = 'results';
    showScreen('results');
  }

  // photo mode: from the pause menu or from the replay
  function startPhoto() {
    const r = race();
    if (!r || !['paused', 'replay'].includes(app.state)) return;
    sound.click();
    const from = app.state;
    if (from === 'replay') { r.replay.playing = false; sound.stopEngine(); }
    r.photo = new PhotoMode(r, { graphics, input, from, focusCar: from === 'replay' ? r.replay.cars[r.replay.follow] : r.player });
    hud.hide();
    app.state = 'photo';
    showScreen('photo');
    requestAnimationFrame(() => document.activeElement?.blur());
  }
  function exitPhoto() {
    const r = race();
    if (!r?.photo) return;
    const from = r.photo.from;
    r.photo.stop();
    r.photo = null;
    app.state = from;
    if (from === 'replay') { sound.startEngine(); showScreen('replay'); requestAnimationFrame(() => document.activeElement?.blur()); }
    else { hud.show(); showScreen('pause'); }
  }

  $('btn-res-replay').addEventListener('click', startReplay);
  $('btn-photo').addEventListener('click', startPhoto);
  $('rp-photo').addEventListener('click', startPhoto);
  $('rp-exit').addEventListener('click', exitReplay);
  $('rp-play').addEventListener('click', () => race()?.replay?.toggle());
  $('rp-camera').addEventListener('click', () => race()?.replay?.nextCam());
  $('rp-next').addEventListener('click', () => race()?.replay?.nextCar());
  $('rp-speeds').addEventListener('click', (e) => { const b = e.target.closest('[data-rate]'); if (b) race()?.replay?.setRate(+b.dataset.rate); });
  seek.addEventListener('input', () => {
    const p = race()?.replay;
    seeking = true;
    if (p) p.seek(p.t0 + (seek.value / 1000) * p.length);
  });
  seek.addEventListener('change', () => { seeking = false; seek.blur(); });
  // overlay buttons give focus back so Space/arrows keep driving the replay
  $('screen-replay').addEventListener('click', (e) => { if (e.target.closest('button')) e.target.closest('button').blur(); });
  PhotoMode.bindUI({ exit: exitPhoto, race });

  const KEYS = new Set(['Space', 'Enter', 'NumpadEnter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Tab', 'KeyC', 'KeyP', 'Escape', 'Backspace',
    'BracketLeft', 'BracketRight', 'Minus', 'Equal', 'Digit1', 'Digit2', 'Digit3', 'Digit4']);
  window.addEventListener('keydown', (e) => {
    if (app.state === 'photo') {
      if (e.code === 'Escape' || (e.code === 'Backspace' && document.activeElement?.tagName !== 'INPUT')) { e.preventDefault(); exitPhoto(); }
      else if (e.code === 'KeyH' && !e.repeat) race()?.photo?.toggleUI();
      return;
    }
    if (app.state !== 'replay' || !KEYS.has(e.code)) return;
    const p = race()?.replay;
    if (!p) return;
    e.preventDefault();
    if (e.code === 'Escape' || e.code === 'Backspace') { if (!e.repeat) exitReplay(); return; }
    if (e.repeat && !['ArrowLeft', 'ArrowRight'].includes(e.code)) return;
    const ri = RATES.indexOf(p.rate);
    switch (e.code) {
      case 'Space': case 'Enter': case 'NumpadEnter': p.toggle(); break;
      case 'ArrowLeft': p.seek(p.t - 5); break;
      case 'ArrowRight': p.seek(p.t + 5); break;
      case 'ArrowUp': case 'KeyC': p.nextCam(); break; // pad Y is only KeyC while racing, so d-pad up cycles cameras
      case 'ArrowDown': case 'Tab': p.nextCar(e.shiftKey ? -1 : 1); break;
      case 'KeyP': startPhoto(); break;
      case 'BracketLeft': case 'Minus': p.setRate(RATES[Math.max(0, ri - 1)]); break;
      case 'BracketRight': case 'Equal': p.setRate(RATES[Math.min(RATES.length - 1, ri + 1)]); break;
      default: if (e.code.startsWith('Digit')) p.setRate(RATES[+e.code.slice(5) - 1]);
    }
  });
  // swallow the key-up of Space/Enter so a focused button never double-fires
  window.addEventListener('keyup', (e) => { if (app.state === 'replay' && (e.code === 'Space' || e.code === 'Enter')) e.preventDefault(); });
}
