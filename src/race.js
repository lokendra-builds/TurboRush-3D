import * as THREE from 'three';
import { Track } from './track.js';
import { buildCarModel } from './carModel.js';
import { Car, collideCars } from './carPhysics.js';
import { AIDriver } from './ai.js';
import { Particles, ChaseCamera } from './effects.js';
import { createAtmosphere } from './graphics.js';
import { ensureHdri } from './assets.js';
import { DIFFICULTY, computeStats, carDef, PAINTS } from './economy.js';
import { gearInfo } from './audio.js';
import { Rain, wetTrack, rainAtmosphere, addHeadlights } from './weather.js';
import { ReplayRecorder } from './replay.js';
import { Damage } from './damage.js';
import { SplitScreen } from './splitscreen.js';

// warm the rain sky in the background so the first rainy race already has it
setTimeout(() => ensureHdri('overcast'), 8000);

const AI_NAMES = ['Vortex', 'Blaze', 'Shadow'];
const STEP = 1 / 120;

export class Race {
  constructor({ graphics, trackDef, difficulty, player, input, sound, hud, onFinish, weather, mode, split }) {
    this.weather = weather ?? window.__forceWeather ?? trackDef.weather ?? 'clear';
    this.night = !!trackDef.night;
    this.graphics = graphics;
    this.trackDef = trackDef;
    this.difficulty = difficulty;
    this.input = input;
    this.sound = sound;
    this.hud = hud;
    this.onFinish = onFinish;
    this.mode = mode ?? 'race'; // 'timetrial': solo, endless laps; timing/ghost in this.tt (src/ghost.js)
    this.laps = this.mode === 'timetrial' ? Infinity : trackDef.laps;

    const scene = (this.scene = new THREE.Scene());
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 6000);
    const rainy = this.weather === 'rain';
    if (rainy && !this.night) ensureHdri('overcast'); // normally preloaded by startRace; first rainy race may use the fallback sky
    this.atmo = createAtmosphere(graphics, scene, rainy ? rainAtmosphere(trackDef.atmosphere, this.night) : trackDef.atmosphere);
    graphics.renderer.toneMappingExposure = trackDef.atmosphere.exposure ?? 1;
    const track = (this.track = new Track(trackDef, graphics));
    scene.add(track.group);
    if (rainy) {
      wetTrack(track);
      this.rain = new Rain(scene, graphics.quality === 'low' ? 2000 : 5000);
      sound.startRain?.();
    }

    // ---- grid ----
    const N = track.N;
    const slots = [[N - 8, 3.6], [N - 8, -3.6], [N - 18, 3.6], [N - 18, -3.6]];
    this.cars = [];
    this.drivers = new Map();
    const diff = DIFFICULTY[difficulty];
    const colors = PAINTS.filter((c) => c !== player.state.color && c !== split?.p2.color);
    for (let k = 0; k < (this.mode === 'timetrial' ? 0 : split ? 2 : 3); k++) { // split-screen: two humans + two AI
      const def = carDef(diff.aiCars[k]);
      const lvl = diff.aiLevel;
      const stats = computeStats(def, { engine: lvl, tires: lvl, handling: lvl, nitro: lvl });
      const color = def.paintable === false ? def.color : colors.splice(Math.floor(Math.random() * colors.length), 1)[0];
      const car = new Car(buildCarModel(def.shape, color), stats, AI_NAMES[k]);
      car.color = color;
      car.place(track, slots[k][0], slots[k][1]);
      this.drivers.set(car, new AIDriver(car, track, diff.skill * (0.96 + k * 0.02)));
      this.cars.push(car);
    }
    const pc = (this.player = new Car(buildCarModel(player.def.shape, player.state.color), player.stats, 'YOU'));
    pc.isPlayer = true;
    pc.color = player.state.color;
    pc.place(track, ...(this.mode === 'timetrial' ? [N - 8, 0] : slots[3]));
    this.cars.push(pc);
    // ---- split-screen: player 2 (shares the player flag; SplitScreen owns its camera/HUD/input) ----
    if (split) {
      pc.name = 'P1';
      const p2 = (this.p2 = new Car(buildCarModel(split.p2.def.shape, split.p2.color), split.p2.stats, 'P2'));
      p2.isPlayer = true;
      p2.color = split.p2.color;
      p2.place(track, slots[2][0], slots[2][1]);
      this.cars.push(p2);
    }
    if (this.night || rainy) for (const c of this.cars) addHeadlights(c, !!c.isPlayer);
    for (const c of this.cars) {
      scene.add(c.model.root);
      c.prevIndex = c.trackIndex;
      c.onImpact = (v, car, nx, nz) => this.impact(v, car, nx, nz);
      c.onLand = (v, car) => this.land(v, car);
    }

    // live reflections of the track on the player's paint (High/Ultra only)
    if (['high', 'ultra'].includes(graphics.quality) && !split) {
      this.cubeRT = new THREE.WebGLCubeRenderTarget(graphics.quality === 'ultra' ? 256 : 128, { type: THREE.HalfFloatType });
      this.cubeCam = new THREE.CubeCamera(0.5, 1500, this.cubeRT);
      scene.add(this.cubeCam);
      for (const mat of [pc.model.paint, pc.model.paint2].filter(Boolean)) {
        mat.envMap = this.cubeRT.texture;
        mat.envMapIntensity = 1.0;
        mat.needsUpdate = true;
      }
      this.cubeFrame = 0;
    }
    this.smoke = new Particles(scene, 1800);
    this.sparks = new Particles(scene, 900, true);
    this.damage = new Damage(this);
    this.chase = new ChaseCamera(this.camera);
    this.recorder = new ReplayRecorder(this); // replay: this.replay / photo mode: this.photo take over update()
    if (split) this.split = new SplitScreen(this, split); // before setView: it hooks the render path
    graphics.setView(scene, this.camera, trackDef.atmosphere.elevation < 10 ? 0.28 : 0.3, 3.2);
    graphics.fx.sun = this.atmo.sunDir.clone().multiplyScalar(4500);
    graphics.fx.speed = 0;
    graphics.fx.grade = { saturation: 1.02, contrast: 1.04, vignette: 0.32, warmth: 0, ...(trackDef.grade ?? {}) };
    this.updateParticleScale();
    this.resizeHandler = () => this.updateParticleScale();
    window.addEventListener('resize', this.resizeHandler);

    this.state = 'countdown';
    this.countdown = 4;
    this.lastBeep = 5;
    this.raceTime = 0;
    this.finishOrder = [];
    this.wrongWayTime = 0;
    this.finishTimer = 0;
    this.paused = false;

    hud.setTrack(track);
    hud.setMode?.(this.mode);
    hud.show();
    sound.startEngine();
  }

  updateParticleScale() {
    const h = this.split?.particleHeight() ?? window.innerHeight * this.graphics.preset.pixelRatio;
    const s = h / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.smoke.setScale(s);
    this.sparks.setScale(s);
  }

  impact(v, car, nx, nz) {
    this.damage.hit(car, v, nx, nz);
    const near = car.isPlayer || car.pos.distanceTo(this.player.pos) < 25;
    if (car.isPlayer) this.chaseFor(car).bump(Math.min(0.8, v / 18));
    if (near) this.sound.crash(Math.min(1, v / 20));
    const n = Math.min(30, Math.floor(v * 1.5));
    for (let i = 0; i < n; i++) {
      this.sparks.emit(
        car.pos.x + (Math.random() - 0.5) * 2, car.pos.y + 0.5 + Math.random() * 0.5, car.pos.z + (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 12 + car.vx * 0.5, Math.random() * 5, (Math.random() - 0.5) * 12 + car.vz * 0.5,
        0.25 + Math.random() * 0.35, 0.18, -0.2, 3.0, 1.6, 0.5, 1,
      );
    }
  }

  land(v, car) {
    if (car.isPlayer) { this.chaseFor(car).bump(Math.min(0.7, v / 14)); this.sound.crash(Math.min(0.6, v / 25)); }
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      this.smoke.emit(car.pos.x + Math.cos(a) * 1.2, car.pos.y + 0.3, car.pos.z + Math.sin(a) * 1.8,
        Math.cos(a) * 3, 1 + Math.random(), Math.sin(a) * 3, 1.4 + Math.random(), 1.2, 2.5, 0.6, 0.5, 0.38, 0.45);
    }
  }

  readPlayerInput() {
    const i = this.input;
    const inp = this.player.input;
    const pad = i.pad ?? { throttle: 0, brake: 0, steer: 0 };
    inp.throttle = Math.max(i.down('KeyW', 'ArrowUp') ? 1 : 0, pad.throttle);
    inp.brake = Math.max(i.down('KeyS', 'ArrowDown') ? 1 : 0, pad.brake);
    const keySteer = (i.down('KeyA', 'ArrowLeft') ? 1 : 0) - (i.down('KeyD', 'ArrowRight') ? 1 : 0);
    inp.steer = keySteer || pad.steer;
    inp.handbrake = i.down('Space');
    inp.nitro = i.down('ShiftLeft', 'ShiftRight', 'KeyN');
    if (i.pressed('KeyR') && this.state === 'racing') this.player.reset(this.track);
    if (i.pressed('KeyC')) this.chase.next(this.player);
  }

  chaseFor(car) { return this.split?.of(car)?.chase ?? this.chase; }
  hudFor(car) { return this.split?.of(car)?.hud ?? this.hud; }
  /** Squared distance from pos to the nearest view camera. */
  camDist2(pos) { return this.split ? this.split.camDist2(pos) : pos.distanceToSquared(this.camera.position); }

  progressOf(car) {
    return car.lap + car.trackIndex / this.track.N;
  }

  standings() {
    const done = this.finishOrder;
    const rest = this.cars.filter((c) => !c.finished).sort((a, b) => this.progressOf(b) - this.progressOf(a));
    return [...done, ...rest];
  }

  updateLaps(car) {
    const N = this.track.N;
    const prev = car.prevIndex;
    const idx = car.trackIndex;
    if (prev > N * 0.8 && idx < N * 0.2) {
      if (car.passedHalf) {
        car.passedHalf = false;
        car.lap += 1;
        if (car.lap > 1) car.lapTimes.push(this.raceTime - car.lapStart);
        car.lapStart = this.raceTime;
        if (car.lap > this.laps && !car.finished) {
          car.finished = true;
          car.finishTime = this.raceTime;
          this.finishOrder.push(car);
          if (car.isPlayer) this.playerFinished(car);
        } else if (car.isPlayer && car.lap === this.laps) {
          this.hudFor(car).message('FINAL LAP', 'gold', 1.8);
        } else if (car.isPlayer && car.lap > 1) {
          this.hudFor(car).message(`LAP ${car.lap}`, '', 1.4);
        }
        if (car.isPlayer) this.tt?.onLap();
      }
    } else if (prev < N * 0.2 && idx > N * 0.8) {
      car.lap -= 1;
      car.passedHalf = true;
    }
    if (idx > N * 0.4 && idx < N * 0.6) car.passedHalf = true;
    car.prevIndex = idx;
  }

  playerFinished(car = this.player) {
    if (this.split) { this.drivers.set(car, new AIDriver(car, this.track, 0.7)); this.split.finished(car); return; }
    this.state = 'finished';
    const pos = this.finishOrder.length;
    this.hud.message(pos === 1 ? '🏆 YOU WIN!' : `FINISHED P${pos}`, pos === 1 ? 'gold' : '', 3);
    // autopilot takes over so the race keeps running behind the results screen
    this.drivers.set(this.player, new AIDriver(this.player, this.track, 0.7));
  }

  buildResults() {
    const p = this.player;
    const position = this.finishOrder.indexOf(p) + 1;
    const best = p.lapTimes.length ? Math.min(...p.lapTimes) : null;
    const aiBest = this.cars.filter((c) => !c.isPlayer).flatMap((c) => c.lapTimes);
    const fastestLap = best !== null && (aiBest.length === 0 || best < Math.min(...aiBest));
    return {
      players: this.split?.results(),
      position,
      time: p.finishTime,
      bestLap: best,
      fastestLap,
      standings: this.standings().map((c) => ({ name: c.name, color: c.color, isPlayer: !!c.isPlayer, time: c.finished ? c.finishTime : null })),
    };
  }

  update(dt) {
    if (this.photo) return this.photo.update(dt);
    if (this.replay) return this.replay.update(dt);
    if (this.paused) return;
    const player = this.player;

    if (this.state === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown - 1);
      if (n !== this.lastBeep && n >= 0) {
        this.lastBeep = n;
        if (n > 0) { this.hud.message(String(n), 'count', 0.9); this.sound.beep(false); }
        else { this.hud.message('GO!', 'go', 1); this.sound.beep(true); }
      }
      if (this.countdown <= 1) {
        this.state = 'racing';
        for (const c of this.cars) c.locked = false;
      }
    } else {
      this.raceTime += dt;
    }

    if (this.split) this.split.readInput();
    else if (this.state !== 'finished') this.readPlayerInput();
    else if (this.input.pressed('KeyC')) this.chase.next(this.player);

    const pp = this.split ? this.split.leadProgress() : this.progressOf(player);
    for (const [car, drv] of this.drivers) drv.update(dt, this.progressOf(car) - pp, this.cars);

    // fixed-step physics
    let t = dt;
    while (t > 1e-6) {
      const h = Math.min(STEP, t);
      for (const c of this.cars) c.update(h, this.track);
      collideCars(this.cars);
      t -= h;
    }
    for (const c of this.cars) this.updateLaps(c);
    this.tt?.update(dt);
    this.recorder.record(dt);

    // level of detail: interiors only for the player and cars close to the camera
    for (const c of this.cars) {
      if (!c.model.setDetail) continue;
      const near = c.isPlayer || this.camDist2(c.pos) < 28 * 28;
      if (c.detailOn !== near) { c.model.setDetail(near); c.detailOn = near; }
    }
    this.emitEffects(dt);
    this.rain?.update(dt, this.camera, { x: player.vx, z: player.vz });
    this.smoke.update(dt);
    this.damage.update(dt);
    this.sparks.update(dt);

    // camera
    if (this.state === 'countdown' && this.countdown > 1) {
      const k = (this.countdown - 1) / 3;
      const a = player.yaw + Math.PI + k * 2.4;
      const d = 7.2 + k * 3;
      this.camera.position.set(player.pos.x + Math.sin(a) * d, player.pos.y + 2.3 + k * 1.5, player.pos.z + Math.cos(a) * d);
      this.camera.lookAt(player.pos.x, player.pos.y + 1.0, player.pos.z);
      this.chase.initialized = false;
    } else {
      this.chase.update(dt, player, player.stats.maxSpeed, this.track);
    }
    this.atmo.follow(player.pos);
    if (this.cubeCam && this.cubeFrame++ % 3 === 0) {
      player.model.root.visible = false;
      this.cubeCam.position.set(player.pos.x, 0.8, player.pos.z);
      this.cubeCam.update(this.graphics.renderer, this.scene);
      player.model.root.visible = true;
    }
    this.track.update(performance.now() / 1000);
    this.atmo.followCam(this.camera.position);
    const sk = Math.min(1, Math.max(0, (Math.abs(player.speed) / player.stats.maxSpeed - 0.45) / 0.55));
    const fxTarget = sk * sk * 0.7 + (player.nitroActive ? 0.45 : 0);
    this.graphics.fx.speed += (fxTarget - this.graphics.fx.speed) * Math.min(1, dt * 4);
    const kmh = Math.abs(player.speed) * 3.6;
    const linesTarget = Math.min(1, Math.max(0, (kmh - 150) / 130)) + (player.nitroActive ? 0.6 : 0);
    this.graphics.fx.lines = (this.graphics.fx.lines ?? 0) + (Math.min(1, linesTarget) - (this.graphics.fx.lines ?? 0)) * Math.min(1, dt * 3);

    // wrong way
    const t0 = this.track.tangents[player.trackIndex];
    const dot = Math.sin(player.yaw) * t0.x + Math.cos(player.yaw) * t0.z;
    this.wrongWayTime = this.state === 'racing' && dot < -0.3 && Math.abs(player.speed) > 3 ? this.wrongWayTime + dt : 0;

    this.split?.update(dt); // player 2 camera, per-view fx, both split HUDs

    // sound
    // real gearbox from the physics model (falls back to the speed-based estimate)
    const g = player.gear !== undefined
      ? { gear: player.gear === -1 ? 'R' : player.gear === 0 ? 'N' : player.gear, rpm: player.rpm ?? 0.2 }
      : gearInfo(player.speed, player.stats.maxSpeed);
    const skid = player.offroad ? 0 : Math.min(1, Math.max(0, Math.abs(player.slip) - 3) / 8);
    this.sound.updateEngine(g.rpm, player.input.throttle, player.nitroActive, skid, Math.abs(player.speed) / player.stats.maxSpeed, g.gear);

    // HUD
    const standings = this.standings();
    this.hud.update({
      speed: Math.abs(player.speed) * 3.6,
      gear: g.gear,
      position: standings.indexOf(player) + 1,
      total: this.cars.length,
      lap: Math.min(Math.max(player.lap, 1), this.laps),
      laps: this.laps,
      time: this.raceTime,
      lapTime: player.lap >= 1 && !player.finished ? this.raceTime - player.lapStart : 0,
      best: this.tt ? this.tt.best : player.lapTimes.length ? Math.min(...player.lapTimes) : null,
      nitro: player.nitro / player.stats.nitroCap,
      nitroActive: player.nitroActive,
      wrongWay: this.wrongWayTime > 1,
      drafting: player.drafting ?? 0,
      cars: this.cars,
      player,
    });

    // rival chatter: who is attacking or defending against the player
    this.chatterCD = Math.max(0, (this.chatterCD ?? 4) - dt);
    if (this.state === 'racing' && this.chatterCD === 0) {
      for (const [car, drv] of this.drivers) {
        if (car.isPlayer || !drv.mode) continue;
        const near = car.pos.distanceToSquared(player.pos) < 18 * 18;
        if (!near) continue;
        const aheadOfPlayer = this.progressOf(car) > this.progressOf(player);
        if (drv.mode === 'pass' && !aheadOfPlayer) { this.hud.ticker(`${car.name} is attacking!`); this.chatterCD = 9; break; }
        if (drv.mode === 'defend' && aheadOfPlayer) { this.hud.ticker(`${car.name} is defending the inside`); this.chatterCD = 9; break; }
      }
    }

    if (this.state === 'finished' && this.onFinish) {
      this.finishTimer += dt;
      if (this.finishTimer > 2.5) {
        const cb = this.onFinish;
        this.onFinish = null;
        cb(this.buildResults());
      }
    }
  }

  emitEffects(dt) {
    const v = new THREE.Vector3();
    for (const c of this.cars) {
      const slip = Math.abs(c.slip);
      const sp = Math.abs(c.speed);
      const drifting = slip > 3.5 && sp > 5;
      const dusty = (c.offroad && sp > 6) || (this.track.def.dust && sp > 7);
      // rain: tyres throw up a fine mist behind the car
      if (this.rain && sp > 9 && this.camDist2(c.pos) < 90 * 90) {
        for (const wp of c.model.rearWheelPoints) {
          if (Math.random() > Math.min(0.9, sp / 40)) continue;
          v.copy(wp);
          c.model.root.localToWorld(v);
          this.smoke.emit(v.x, c.pos.y + 0.35, v.z, c.vx * 0.35 + (Math.random() - 0.5) * 2, 0.6 + Math.random(), c.vz * 0.35 + (Math.random() - 0.5) * 2,
            0.45 + Math.random() * 0.35, 0.6, 2.0, 0.78, 0.8, 0.84, 0.08);
        }
      }
      const burnout = c.input.handbrake && sp > 4;
      if (!drifting && !dusty && !burnout) continue;
      if (this.camDist2(c.pos) > 70 * 70) continue;
      const rate = dusty ? Math.min(0.55, sp / 60) : Math.min(1, (slip - 2) / 6 + (burnout ? 0.5 : 0));
      for (const wp of c.model.rearWheelPoints) {
        if (Math.random() > rate) continue;
        v.copy(wp);
        c.model.root.localToWorld(v);
        const col = dusty ? [0.62, 0.5, 0.36] : [0.86, 0.86, 0.88];
        this.smoke.emit(
          v.x, c.pos.y + 0.3, v.z,
          c.vx * 0.15 + (Math.random() - 0.5) * 1.5, 0.6 + Math.random() * 0.8, c.vz * 0.15 + (Math.random() - 0.5) * 1.5,
          1.0 + Math.random() * 1.0, 0.8, 1.8, col[0], col[1], col[2], dusty ? 0.16 : 0.28,
        );
      }
    }
    // nitro sparkle trail for the player(s)
    for (const p of this.p2 ? [this.player, this.p2] : [this.player]) {
      if (!p.nitroActive) continue;
      for (const e of p.model.exhausts) {
        v.copy(e);
        p.model.body.localToWorld(v);
        this.sparks.emit(v.x, v.y, v.z, -Math.sin(p.yaw) * 4, 0.3, -Math.cos(p.yaw) * 4, 0.2, 0.35, -0.5, 0.4, 0.7, 2.0, 0.8);
      }
    }
  }

  dispose() {
    window.removeEventListener('resize', this.resizeHandler);
    this.split?.dispose();
    this.sound.stopEngine();
    this.sound.stopRain?.();
    this.rain?.dispose();
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          for (const k of Object.keys(m)) if (m[k] && m[k].isTexture) m[k].dispose();
          m.dispose();
        }
      }
    });
    this.atmo.envRT.dispose();
    this.cubeRT?.dispose();
  }
}
