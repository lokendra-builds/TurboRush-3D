import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { ChaseCamera } from './effects.js';
import { AIDriver } from './ai.js';
import { FinalShader, ClampShader } from './graphics.js';
import { gearInfo } from './audio.js';
import { fmtTime } from './hud.js';

/**
 * Local 2-player split-screen for a Race: player 2's camera, both compact HUDs, per-player input,
 * and the two-viewport render path (Graphics.render defers to render() while graphics.split is set).
 */

// keyboard layout per player (gamepad 1/2 send the same codes, see input.js)
export const SPLIT_KEYS = [
  { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], nitro: ['ShiftLeft'], hand: ['Space'], cam: ['KeyC'], reset: ['KeyR'] },
  {
    up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
    nitro: ['ShiftRight', 'Numpad0', 'Slash'], hand: ['ControlRight', 'NumpadDecimal', 'Period'],
    cam: ['KeyL', 'Numpad5'], reset: ['Backspace', 'NumpadSubtract'],
  },
];
export const SPLIT_HINT = [
  'P1: WASD · L-Shift nitro · Space drift · C cam · R reset',
  'P2: Arrows · R-Shift / Num0 nitro · R-Ctrl / Num. drift · L cam · Backspace reset',
];
const GRACE = 45; // seconds the other human gets after the first one finishes
const ordinal = (n) => ['1st', '2nd', '3rd'][n - 1] ?? `${n}th`;

/** Compact per-player HUD inside one half of the screen. */
class SplitHUD {
  constructor(root, label, color, hint) {
    const el = (this.root = document.createElement('div'));
    el.className = `ss-hud ss-${label.toLowerCase()}`;
    el.innerHTML = `
      <div class="ss-tl panel"><span class="ss-tag" style="background:${color}">${label}</span>
        <div class="ss-pos"><b>-</b><small>/4</small></div><div class="ss-lap">LAP <b>1/3</b></div></div>
      <div class="ss-tr panel"><span>TIME</span><b class="ss-time">0:00.000</b><span>BEST</span><b class="ss-best">--:--.---</b></div>
      <div class="ss-speedo panel"><span class="ss-gear">N</span><b class="ss-kmh">0</b><small>KM/H</small>
        <div class="nitro"><div></div></div></div>
      <div class="ss-msg"></div><div class="ss-wrong">⚠ WRONG WAY</div><div class="ss-hint">${hint}</div>`;
    root.appendChild(el);
    const q = (s) => el.querySelector(s);
    this.e = { pos: q('.ss-pos b'), total: q('.ss-pos small'), lap: q('.ss-lap b'), time: q('.ss-time'), best: q('.ss-best'),
      gear: q('.ss-gear'), kmh: q('.ss-kmh'), nitro: q('.nitro div'), msg: q('.ss-msg'), wrong: q('.ss-wrong') };
    this.msgTimer = 0;
  }

  place(r) { Object.assign(this.root.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }); }

  message(text, cls = '', duration = 1.5) {
    const m = this.e.msg;
    m.textContent = text;
    m.className = 'ss-msg';
    void m.offsetWidth; // restart animation
    m.className = `ss-msg show ${cls}`;
    this.msgTimer = duration;
  }

  update(dt, d) {
    if (this.msgTimer > 0 && (this.msgTimer -= dt) <= 0) this.e.msg.className = 'ss-msg';
    const e = this.e;
    e.pos.textContent = ordinal(d.position);
    e.total.textContent = `/${d.total}`;
    e.lap.textContent = `${d.lap}/${d.laps}`;
    e.time.textContent = fmtTime(d.time);
    e.best.textContent = fmtTime(d.best);
    e.kmh.textContent = Math.round(d.speed);
    e.gear.textContent = d.gear;
    e.nitro.style.width = `${Math.round(d.nitro * 100)}%`;
    e.nitro.classList.toggle('active', d.nitroActive);
    e.wrong.classList.toggle('show', d.wrongWay);
  }

  dispose() { this.root.remove(); }
}

const gearOf = (car) => (car.gear !== undefined
  ? { gear: car.gear === -1 ? 'R' : car.gear === 0 ? 'N' : car.gear, rpm: car.rpm ?? 0.2 }
  : gearInfo(car.speed, car.stats.maxSpeed));

export class SplitScreen {
  /** opts = { p2: { def, stats, color }, vertical } */
  constructor(race, opts) {
    this.race = race;
    this.vertical = !!opts.vertical;
    this.hudRoot = document.getElementById('hud');
    this.hudRoot.classList.add('split', this.vertical ? 'split-v' : 'split-h');
    this.divider = document.createElement('div');
    this.divider.className = 'ss-divider';
    this.hudRoot.appendChild(this.divider);
    const cam2 = new THREE.PerspectiveCamera(60, 1, 0.1, 6000);
    this.players = [
      { car: race.player, camera: race.camera, chase: race.chase },
      { car: race.p2, camera: cam2, chase: new ChaseCamera(cam2) },
    ].map((p, i) => ({
      ...p, i, keys: SPLIT_KEYS[i], fx: { speed: 0, lines: 0 }, wrongWayTime: 0, done: false,
      hud: new SplitHUD(this.hudRoot, `P${i + 1}`, p.car.color, SPLIT_HINT[i]),
    }));
    this.grace = null;
    race.input.split = true;
    race.graphics.split = this;
  }

  of(car) { return this.players.find((p) => p.car === car); }

  camDist2(pos) {
    return Math.min(pos.distanceToSquared(this.players[0].camera.position), pos.distanceToSquared(this.players[1].camera.position));
  }

  leadProgress() { return Math.max(...this.players.map((p) => this.race.progressOf(p.car))); }

  // ---- layout ----
  rects(W = window.innerWidth, H = window.innerHeight) {
    if (this.vertical) {
      const w = Math.floor(W / 2);
      return [{ x: 0, y: 0, w, h: H }, { x: w, y: 0, w: W - w, h: H }];
    }
    const h = Math.floor(H / 2);
    return [{ x: 0, y: 0, w: W, h }, { x: 0, y: h, w: W, h: H - h }];
  }

  /** Render resolution scale: capped at 1 for performance. */
  get pixelRatio() { return Math.min(1, this.race.graphics.preset.pixelRatio); }

  particleHeight() {
    const zoom = this.players[0].camera.zoom;
    return this.rects()[0].h * zoom * (this.race.graphics.preset.bloom ? this.pixelRatio : this.race.graphics.preset.pixelRatio);
  }

  /** (Re)build one cheap post chain per view: no AO, no cube reflections; bloom + grade/speed fx kept for parity. */
  build() {
    const g = this.race.graphics;
    const p = g.preset;
    for (const pl of this.players) {
      this.disposeChain(pl);
      if (!p.bloom) continue; // Low: direct render, exactly like single player on Low
      const rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: p.samples });
      const c = new EffectComposer(g.renderer, rt);
      c.setPixelRatio(this.pixelRatio);
      c.addPass(new RenderPass(this.race.scene, pl.camera));
      c.addPass(new ShaderPass(ClampShader));
      c.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), g.bloomStrength, 0.35, g.bloomThreshold));
      c.addPass(new OutputPass());
      c.addPass((pl.finalPass = new ShaderPass(FinalShader)));
      pl.composer = c;
    }
  }

  disposeChain(pl) {
    pl.composer?.passes.forEach((p) => p.dispose?.());
    pl.composer?.dispose();
    pl.composer = pl.finalPass = null;
  }

  resize(W = window.innerWidth, H = window.innerHeight) {
    const rs = this.rects(W, H);
    this.players.forEach((pl, i) => {
      const r = (pl.rect = rs[i]);
      pl.camera.aspect = r.w / r.h;
      // a wide half-height view would get a fish-eye horizontal FOV: zoom in part of the way back
      pl.camera.zoom = Math.max(1, Math.sqrt(r.w / r.h / (W / H)));
      pl.camera.updateProjectionMatrix();
      pl.composer?.setSize(r.w, r.h);
      pl.hud.place(r);
    });
  }

  render() {
    const race = this.race;
    const g = race.graphics;
    const r = g.renderer;
    const H = window.innerHeight;
    const keep = { camera: g.camera, speed: g.fx.speed, lines: g.fx.lines };
    r.setScissorTest(true);
    for (const pl of this.players) {
      const { x, y, w, h } = pl.rect;
      const gy = H - y - h; // GL viewports start bottom-left
      r.setViewport(x, gy, w, h);
      r.setScissor(x, gy, w, h);
      // shadows, sun disc and rain follow whichever player this view belongs to
      race.atmo.follow(pl.car.pos);
      race.atmo.followCam(pl.camera.position);
      race.rain?.update(0, pl.camera, { x: pl.car.vx, z: pl.car.vz });
      if (pl.composer) {
        g.camera = pl.camera;
        g.fx.speed = pl.fx.speed;
        g.fx.lines = pl.fx.lines;
        g.applyFx(pl.finalPass, pl.camera, w / h);
        pl.composer.render();
      } else {
        r.render(race.scene, pl.camera);
      }
    }
    r.setScissorTest(false);
    r.setViewport(0, 0, window.innerWidth, H);
    Object.assign(g.fx, { speed: keep.speed, lines: keep.lines });
    g.camera = keep.camera;
  }

  // ---- per frame ----
  readInput() {
    const race = this.race;
    const i = race.input;
    for (const pl of this.players) {
      const k = pl.keys;
      if (i.pressed(k.cam[0]) || k.cam.slice(1).some((c) => i.pressed(c))) pl.chase.next(pl.car);
      if (pl.car.finished || race.state === 'finished') continue; // autopilot drives
      const inp = pl.car.input;
      const pad = i.pads?.[pl.i] ?? { throttle: 0, brake: 0, steer: 0 };
      inp.throttle = Math.max(i.down(...k.up) ? 1 : 0, pad.throttle);
      inp.brake = Math.max(i.down(...k.down) ? 1 : 0, pad.brake);
      const keySteer = (i.down(...k.left) ? 1 : 0) - (i.down(...k.right) ? 1 : 0);
      inp.steer = keySteer || pad.steer;
      inp.handbrake = i.down(...k.hand);
      inp.nitro = i.down(...k.nitro);
      if (k.reset.some((c) => i.pressed(c)) && race.state === 'racing') pl.car.reset(race.track);
    }
  }

  /** Called by Race.update after player 1's camera/fx/wrong-way are done. */
  update(dt) {
    const race = this.race;
    const g = race.graphics;
    const [p1, p2] = this.players;
    // player 2 camera (player 1's is driven by Race itself)
    const car = p2.car;
    if (race.state === 'countdown' && race.countdown > 1) {
      const k = (race.countdown - 1) / 3;
      const a = car.yaw + Math.PI - k * 2.4; // orbit the other way round
      const d = 7.2 + k * 3;
      p2.camera.position.set(car.pos.x + Math.sin(a) * d, car.pos.y + 2.3 + k * 1.5, car.pos.z + Math.cos(a) * d);
      p2.camera.lookAt(car.pos.x, car.pos.y + 1.0, car.pos.z);
      p2.chase.initialized = false;
    } else {
      p2.chase.update(dt, car, car.stats.maxSpeed, race.track);
    }
    // speed blur / lines: Race computed player 1's into graphics.fx; same formula for player 2
    p1.fx.speed = g.fx.speed;
    p1.fx.lines = g.fx.lines ?? 0;
    const sk = Math.min(1, Math.max(0, (Math.abs(car.speed) / car.stats.maxSpeed - 0.45) / 0.55));
    p2.fx.speed += (sk * sk * 0.7 + (car.nitroActive ? 0.45 : 0) - p2.fx.speed) * Math.min(1, dt * 4);
    const kmh2 = Math.abs(car.speed) * 3.6;
    const lines = Math.min(1, Math.min(1, Math.max(0, (kmh2 - 150) / 130)) + (car.nitroActive ? 0.6 : 0));
    p2.fx.lines += (lines - p2.fx.lines) * Math.min(1, dt * 3);
    // wrong way (player 1's timer lives on Race)
    const t0 = race.track.tangents[car.trackIndex];
    const dot = Math.sin(car.yaw) * t0.x + Math.cos(car.yaw) * t0.z;
    p2.wrongWayTime = race.state === 'racing' && dot < -0.3 && Math.abs(car.speed) > 3 && !car.finished ? p2.wrongWayTime + dt : 0;
    p1.wrongWayTime = race.wrongWayTime;

    const standings = race.standings();
    for (const pl of this.players) {
      const c = pl.car;
      pl.hud.root.classList.toggle('racing', race.raceTime > 5); // control hints fade once racing
      pl.hud.update(dt, {
        speed: Math.abs(c.speed) * 3.6,
        gear: gearOf(c).gear,
        position: standings.indexOf(c) + 1,
        total: race.cars.length,
        lap: Math.min(Math.max(c.lap, 1), race.laps),
        laps: race.laps,
        time: c.finished ? c.finishTime : race.raceTime,
        best: c.lapTimes.length ? Math.min(...c.lapTimes) : null,
        nitro: c.nitro / c.stats.nitroCap,
        nitroActive: c.nitroActive,
        wrongWay: pl.wrongWayTime > 1,
      });
    }
    // the race ends once both humans are home (or the grace period after the first runs out)
    if (this.grace !== null && race.state !== 'finished') {
      this.grace -= dt;
      if (this.grace <= 0) {
        race.state = 'finished';
        for (const pl of this.players) if (!pl.done) race.drivers.set(pl.car, new AIDriver(pl.car, race.track, 0.7));
      }
    }
  }

  finished(car) {
    const pl = this.of(car);
    pl.done = true;
    const pos = this.race.finishOrder.indexOf(car) + 1;
    pl.hud.message(pos === 1 ? '🏆 WINNER!' : `FINISHED P${pos}`, pos === 1 ? 'gold' : '', 3);
    if (this.players.every((p) => p.done)) this.race.state = 'finished';
    else if (this.grace === null) this.grace = GRACE;
  }

  results() {
    const race = this.race;
    const standings = race.standings();
    return this.players.map((pl) => {
      const c = pl.car;
      return {
        name: c.name, color: c.color, finished: !!c.finished,
        position: standings.indexOf(c) + 1,
        time: c.finished ? c.finishTime : null,
        bestLap: c.lapTimes.length ? Math.min(...c.lapTimes) : null,
      };
    });
  }

  dispose() {
    const g = this.race.graphics;
    for (const pl of this.players) {
      pl.hud.dispose();
      this.disposeChain(pl);
    }
    this.divider.remove();
    this.hudRoot.classList.remove('split', 'split-v', 'split-h');
    this.race.input.split = false;
    this.race.camera.zoom = 1;
    if (g.split === this) g.split = null;
    g.renderer.setScissorTest(false);
    g.resize();
  }
}
