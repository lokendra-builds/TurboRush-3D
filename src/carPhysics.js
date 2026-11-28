import * as THREE from 'three';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const G = 9.81;

// ---- shared chassis constants (metres / seconds / kg) ----
const CG_FRONT = 1.4; // CG → front axle (mid/rear-engined: ~45/55 weight split)
const CG_REAR = 1.2; // CG → rear axle
const WHEELBASE = CG_FRONT + CG_REAR;
const CG_HEIGHT = 0.45;
const GEARS = [0.3, 0.43, 0.555, 0.67, 0.78, 0.89, 1.0]; // speed at redline per gear, × top-gear redline speed
const IDLE = 0.16; // engine idle as a fraction of redline
const SHIFT_TIME = 0.14; // seconds of torque cut per shift
const U_MIN = 4; // m/s floor for slip-angle maths (keeps low speed stable)
const OFF_ROLL = 0.8; // m/s² extra rolling drag on grass / sand
const DRIVE_FRONT = 0.25; // rear-biased AWD torque split
const ALPHA_PEAK = 0.11; // front slip angle at peak grip (rad)
// slipstream / drafting
const DRAFT_MAX = 0.3; // fraction of aero drag removed at full tow
const DRAFT_FULL = 8; // bumper-to-bumper gap (m) up to which the tow is full
const DRAFT_RANGE = 25; // gap (m) at which the tow has faded out
const CAR_LEN = 4.5;

/** Normalised engine torque (1 ≈ peak) vs. rpm fraction n (0..1): fat mid-range, gentle fall-off at the redline. */
const torqueCurve = (n) => clamp(0.6 + 1.25 * n - 1.05 * n * n, 0.35, 1);

/**
 * Pacejka-lite lateral curve: rises linearly, peaks at ~6° of slip, then falls off to ~85 % when fully sideways.
 * Returns −1..1 (odd in alpha).
 */
const tyreCurve = (alpha, B, C) => Math.sin(C * Math.atan(B * alpha));

/**
 * Car simulation shared by player and AI: a bicycle (two-axle) model with load-sensitive, saturating tyres,
 * weight transfer, aero, an engine/gearbox and a handful of light driving assists for keyboard players.
 * Forward = (sin yaw, 0, cos yaw). Positive steer increases yaw (turns towards +x when facing +z = screen left).
 * Body frame: u = forward speed, v = speed along (cos yaw, −sin yaw) = the side positive yaw turns towards.
 */
export class Car {
  constructor(model, stats, name = 'Car') {
    this.model = model;
    this.stats = stats;
    this.name = name;
    this.pos = new THREE.Vector3();
    this.vx = 0;
    this.vz = 0;
    this.yaw = 0;
    this.yawRate = 0;
    this.steer = 0;
    this.speed = 0; // forward speed m/s
    this.slip = 0; // sideways speed m/s
    this.slipAngle = 0; // body slip angle (rad)
    this.nitro = stats.nitroCap;
    this.nitroActive = false;
    this.offroad = false;
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
    this.locked = true;
    this.trackIndex = -1;
    this.lateral = 0;
    this.lap = 0;
    this.passedHalf = true;
    this.finished = false;
    this.finishTime = 0;
    this.lapStart = 0;
    this.lapTimes = [];
    this.pitch = 0;
    this.roll = 0;
    this.pitchVel = 0;
    this.rollVel = 0;
    this.ax = 0; // filtered longitudinal / lateral acceleration (m/s²), drives weight transfer + body motion
    this.ay = 0;
    this.lastImpact = 0;
    this.onImpact = null;
    // drivetrain (read by HUD / audio)
    this.gear = 1;
    this.rpm = IDLE;
    this.shiftTimer = 0;
    this.justShifted = 0; // +1 upshift / −1 downshift while the shift is in progress, else 0
    this.wheelspin = 0; // 0..1, rear tyres over the traction limit
    this.frontSlide = 0; // 0..1, front tyres past peak (understeer)
    this.rearSlide = 0; // 0..1, rear tyres past peak (oversteer / drift)
    // slipstream: 0..1 strength of the tow from a car ahead (set by collideCars → updateDrafting; read by AI / HUD / audio)
    this.drafting = 0;
    this.draftLeader = null; // the car whose wake we are in (or null)
    this.tune();
  }

  /** Derive the physical car from the game stats (re-run automatically if the stats object changes). */
  tune() {
    const s = this.stats;
    this.wheelbase = WHEELBASE;
    this.tuneKey = `${s.maxSpeed}|${s.accel}|${s.grip}|${s.steer}`;
    const vmax = s.maxSpeed;
    // heavier, softer starters; lighter, stiffer top-class cars
    this.mass = clamp(1560 - (vmax - 54) * 11, 1240, 1560);
    // power-to-weight from the accel stat (W/kg): ~185 for the D-class starter, ~390 for a tuned S-class
    this.powerPerKg = s.accel * 11.5;
    // tyre friction coefficient from the grip stat: ~1.04 (D) .. ~1.35 (tuned S)
    this.mu = clamp(1.08 + (s.grip - 7) * 0.07, 0.9, 1.45);
    // aero: downforce as a fraction of weight at top speed, 15 % (D) .. ~38 % (S)
    const dfAtTop = clamp(0.15 + (vmax - 54) * 0.012, 0.12, 0.4);
    this.downforceK = dfAtTop / (vmax * vmax);
    // steering: lock and rate from the steer stat
    const st = s.steer / 2.3;
    this.maxLock = 0.56 * Math.sqrt(st);
    this.steerRate = 2.6 * st;
    this.inertiaK = clamp(1.75 - (s.steer - 2.15) * 0.8, 1.2, 1.8); // yaw inertia / mass (m²)
    // gearing: top gear redlines a bit above top speed (overdrive), so v_max is set by drag
    this.topGearV = vmax * 1.12;
    this.gearV = GEARS.map((g) => g * this.topGearV);
    // solve the drag coefficient so that drive force == drag + rolling at maxSpeed in top gear
    this.rollRes = 0.014 * G;
    const n = vmax / this.topGearV;
    const drive = this.driveAccel(n, this.topGearV);
    this.dragK = Math.max(1e-5, (drive - this.rollRes) / (vmax * vmax)); // (m/s²) per (m/s)²
    // off-road (grass/sand beside the road): extra resistance so flat-out off-road speed is ~55 % of v_max
    const vo = vmax * 0.55;
    const g4 = this.gearFor(vo);
    const drv = this.driveAccel(vo / this.gearV[g4 - 1], this.gearV[g4 - 1]);
    this.offK = Math.max(0, (drv - this.rollRes - OFF_ROLL - this.dragK * vo * vo) / (vo * vo));
    this.brakeDemand = 10 + this.mu * 1.5; // m/s² requested at full pedal (ABS caps it at what the tyres hold)
  }

  /** Engine drive acceleration (m/s², before traction limits) at rpm fraction n in a gear that redlines at gearV. */
  driveAccel(n, gearV) {
    const ne = Math.max(n, IDLE);
    // P = T·ω; normalise so full power arrives at the redline: a = P/(m·v_redline) · T(n)/T(1)
    return (this.powerPerKg / gearV) * (torqueCurve(ne) / torqueCurve(1));
  }

  /** Best gear for road speed v (used for the off-road solve and when the car is reset). */
  gearFor(v) {
    let g = 1;
    while (g < 7 && v > this.gearV[g - 1] * 0.92) g++;
    return g;
  }

  /** Lateral grip (m/s²) the tyres can hold at speed v on this track — used by the AI to plan corner speeds. */
  gripAccel(v, track) {
    return this.mu * (track?.grip ?? 1) * G * (1 + this.downforceK * v * v);
  }

  place(track, index, lateral) {
    const p = track.points[index];
    const n = track.normals[index];
    this.pos.set(p.x + n.x * lateral, p.y, p.z + n.z * lateral);
    this.vy = 0;
    this.air = false;
    this.yaw = track.headings[index];
    this.vx = this.vz = this.speed = this.slip = 0;
    this.yawRate = 0;
    this.slipAngle = 0;
    this.steer = 0;
    this.ax = this.ay = 0;
    this.gear = 1;
    this.rpm = IDLE;
    this.shiftTimer = 0;
    this.justShifted = 0;
    this.trackIndex = index;
    this.syncModel(0);
  }

  /** Put the car back on the centreline, facing the right way (R key / stuck AI). */
  reset(track) {
    const pr = track.project(this.pos, this.trackIndex);
    this.place(track, pr.index, THREE.MathUtils.clamp(pr.lateral, -5, 5));
    this.drafting = 0;
    this.draftLeader = null;
  }

  shift(dir) {
    this.gear = clamp(this.gear + dir, 1, 7);
    this.shiftTimer = SHIFT_TIME * (dir > 0 ? 1 : 0.7);
    this.justShifted = dir;
  }

  update(dt, track) {
    const s = this.stats;
    if (this.tuneKey !== `${s.maxSpeed}|${s.accel}|${s.grip}|${s.steer}`) this.tune();
    if (this.locked) {
      // held on the grid during the countdown (engine can still be revved)
      this.vx = this.vz = this.speed = this.slip = 0;
      this.yawRate = 0;
      const revT = this.input.throttle > 0 ? 0.55 + 0.4 * Math.sin(performance.now() * 0.004) ** 2 : IDLE;
      this.rpm += (revT - this.rpm) * Math.min(1, dt * 5);
      this.gear = 1;
      this.syncModel(dt, this.input);
      return;
    }
    const inp = this.input;
    const m = this.mass;
    const airborne = !!this.air;

    let fx = Math.sin(this.yaw);
    let fz = Math.cos(this.yaw);
    let u = this.vx * fx + this.vz * fz; // forward
    let v = this.vx * fz - this.vz * fx; // sideways (towards the positive-yaw side)
    let w = this.yawRate;

    this.offroad = Math.abs(this.lateral) > track.roadHalf + track.kerbWidth;
    this.bumpy = track.bumpy;
    this.travel = (this.travel ?? 0) + Math.abs(this.speed) * dt;
    const surface = (track.grip ?? 1) * (this.offroad ? 0.62 : 1);
    const mu = this.mu * surface;

    // ---- loads: static + aero + longitudinal weight transfer (from last step's filtered accel) ----
    const down = 1 + this.downforceK * u * u;
    const Wt = m * G * down;
    const transfer = (m * this.ax * CG_HEIGHT) / WHEELBASE;
    const minLoad = m * G * 0.12;
    const FzF = Math.max(minLoad, Wt * (CG_REAR / WHEELBASE) - transfer);
    const FzR = Math.max(minLoad, Wt * (CG_FRONT / WHEELBASE) + transfer);
    const capF = mu * FzF;
    const capR = mu * FzR;
    // lateral capacity sees only part of the pitch transfer (tyre load sensitivity + anti-dive geometry),
    // so braking still sharpens turn-in without snapping the rear round
    const capFy = mu * Math.max(minLoad, Wt * (CG_REAR / WHEELBASE) - transfer * 0.5);
    const capRy = mu * Math.max(minLoad, Wt * (CG_FRONT / WHEELBASE) + transfer * 0.5);

    // ---- gearbox ----
    const au = Math.abs(u);
    if (this.shiftTimer > 0) {
      this.shiftTimer -= dt;
      if (this.shiftTimer <= 0) { this.shiftTimer = 0; this.justShifted = 0; }
    }
    const reversing = u < -0.5 || (inp.brake > 0 && au < 1 && inp.throttle === 0);
    if (reversing) {
      this.gear = -1;
    } else if (this.gear < 1) {
      this.gear = 1;
    } else if (this.shiftTimer <= 0 && !airborne) {
      const n = au / this.gearV[this.gear - 1];
      if (n > 0.97 && this.gear < 7 && inp.throttle > 0) this.shift(1);
      else if (this.gear > 1 && au < this.gearV[this.gear - 2] * (inp.brake > 0 ? 0.7 : 0.58)) this.shift(-1);
    }
    const gearV = this.gear > 0 ? this.gearV[this.gear - 1] : 14;
    const nEngine = clamp(au / gearV, 0, 1.05);
    let rpmTarget = this.gear > 0 ? Math.max(IDLE, nEngine) : IDLE + clamp(au / 14, 0, 1) * 0.5;
    // clutch slip / wheelspin lets the revs flare at launch
    if (inp.throttle > 0 && this.gear === 1 && au < this.gearV[0] * 0.45) rpmTarget = Math.max(rpmTarget, 0.42 + au / this.gearV[0]);
    if (airborne && inp.throttle > 0) rpmTarget = Math.min(1, rpmTarget + 0.25);
    this.rpm += (clamp(rpmTarget, IDLE, 1) - this.rpm) * Math.min(1, dt * (this.shiftTimer > 0 ? 18 : 12));

    // ---- nitro ----
    this.nitroActive = false;
    let nitroAcc = 0;
    if (inp.nitro && this.nitro > 0 && u > 3) {
      this.nitroActive = true;
      this.nitro = Math.max(0, this.nitro - dt);
      // a push on top of the engine: ~+60 % power, so top speed rises ~15-20 %
      nitroAcc = (0.6 * s.nitroPower * this.powerPerKg) / Math.max(u, 12) + 2.5 * s.nitroPower;
    } else {
      this.nitro = Math.min(s.nitroCap, this.nitro + dt * (Math.abs(this.slip) > 4 ? 0.22 : 0.05));
    }

    // ---- longitudinal tyre forces ----
    let FxF = 0;
    let FxR = 0;
    let drive = 0;
    if (inp.throttle > 0 && this.shiftTimer <= 0) {
      if (u < -0.5) {
        // throttle while rolling backwards = brake
        FxF += m * this.brakeDemand * 0.6 * inp.throttle;
        FxR += m * this.brakeDemand * 0.4 * inp.throttle;
      } else if (nEngine < 1.0) {
        drive = m * this.driveAccel(nEngine, gearV) * inp.throttle;
      }
    }
    if (inp.brake > 0) {
      if (this.gear === -1 && u < 1) {
        drive = -m * 4.5 * inp.brake * (u > -14 ? 1 : 0); // reverse
      } else if (u > 0.3) {
        // electronic brake-force distribution: follow the axle loads, slightly front-biased so the rear stays planted
        const bias = clamp(FzF / (FzF + FzR) + 0.1, 0.55, 0.85);
        FxF -= m * this.brakeDemand * bias * inp.brake;
        FxR -= m * this.brakeDemand * (1 - bias) * inp.brake;
      }
    }
    if (inp.throttle === 0 && this.gear > 0 && u > 1) {
      // engine braking: stronger in low gears and high revs
      FxR -= m * (0.5 + 1.6 * nEngine) * Math.sqrt(this.topGearV / gearV) * 0.6;
    }
    const handbrake = inp.handbrake && !airborne;
    if (handbrake) {
      drive = Math.min(drive, 0); // clutch in
      if (Math.abs(u) > 0.5) FxR -= Math.sign(u) * capR * 0.7;
    }
    // traction control: drive force never exceeds ~93 % of what the tyres can transmit (rear-biased split)
    const tcCap = Math.min(capR / (1 - DRIVE_FRONT), capF / DRIVE_FRONT) * 0.93;
    this.wheelspin = drive > 0 ? clamp((drive - tcCap * 0.85) / (tcCap * 0.3), 0, 1) : 0;
    drive = clamp(drive, -tcCap, tcCap);
    FxR += drive * (1 - DRIVE_FRONT);
    FxF += drive * DRIVE_FRONT;
    // ABS: each axle's braking force is capped by its grip, and eased off when that axle is sliding sideways
    // so the tyres keep enough lateral bite to pull the car straight
    const slideF = clamp((Math.abs(Math.atan2(v + CG_FRONT * w, Math.max(au, U_MIN))) - 0.12) / 0.3, 0, 1);
    const slideR = clamp((Math.abs(Math.atan2(v - CG_REAR * w, Math.max(au, U_MIN))) - 0.1) / 0.3, 0, 1);
    FxF = clamp(FxF, -capF * (0.97 - 0.3 * slideF), capF * 0.97);
    FxR = clamp(FxR, -capR * (handbrake ? 0.75 : 0.97 - 0.6 * slideR), capR * 0.97);
    if (au < 0.3 && inp.throttle === 0 && !(this.gear === -1 && inp.brake > 0)) {
      // stopped: brakes / engine hold the car
      FxF = FxR = 0;
      u *= Math.max(0, 1 - dt * 8);
    }

    // ---- steering: speed-sensitive lock, self-centring, light counter-steer assist ----
    const target = clamp(inp.steer, -1, 1);
    const speedK = clamp(au / 45, 0, 1);
    const rate = (Math.abs(target) > Math.abs(this.steer) && Math.sign(target) === Math.sign(this.steer || target)
      ? this.steerRate * (1 - 0.45 * speedK)
      : this.steerRate * 2.2);
    this.steer += clamp(target - this.steer, -rate * dt, rate * dt);
    // the lock that puts the front tyres just past their peak at this speed (plus a margin for small corrections)
    const gripLat = this.mu * surface * G * down;
    const lock = (this.lock = clamp((WHEELBASE * gripLat) / Math.max(au * au, 1) + ALPHA_PEAK * 0.9, 0.05, this.maxLock));
    const beta = Math.atan2(v, Math.max(au, U_MIN)); // body slip angle
    let assist = 0;
    // counter-steer: once the rear axle slides past its grip peak, the wheels are turned into the slide for you
    const betaR = Math.atan2(v - CG_REAR * w, Math.max(au, U_MIN));
    if (u > 4) assist = clamp(Math.sign(betaR) * Math.max(0, Math.abs(betaR) - 0.07) * 1.05, -0.5, 0.5);
    const delta = clamp(this.steer * lock + assist, -this.maxLock - 0.2, this.maxLock + 0.2);

    // ---- lateral tyre forces (wheel frame), friction ellipse with the longitudinal force ----
    const cd = Math.cos(delta);
    const sd = Math.sin(delta);
    const vfy = v + CG_FRONT * w; // front axle lateral velocity (body)
    const wxF = u * cd + vfy * sd; // front wheel frame
    const wyF = -u * sd + vfy * cd;
    const alphaF = Math.atan2(wyF, Math.max(Math.abs(wxF), U_MIN));
    const vry = v - CG_REAR * w;
    const alphaR = Math.atan2(vry, Math.max(Math.abs(u), U_MIN));
    const ellipse = (fx2, cap, k) => cap * Math.sqrt(clamp(1 - k * (fx2 / (cap * cap)), 0.12, 1));
    const latF = (ellipse(FxF * FxF, capF, 0.8) * capFy) / capF;
    const latR = (ellipse(FxR * FxR, capR, handbrake ? 1 : FxR < 0 ? 0.55 : 0.75) * (handbrake ? 0.45 : 1) * capRy) / capR;
    // the rear has a little more grip and a flatter peak than the front: stable, but it lets go under power / handbrake
    let FyF = -latF * 0.97 * tyreCurve(alphaF, 21, 1.35);
    let FyR = -latR * 1.15 * tyreCurve(alphaR, 23, 1.3);
    // never push harder than it takes to stop the axle sliding this step (stability at low speed / 120 Hz)
    const mF = m * (CG_REAR / WHEELBASE);
    const mR = m * (CG_FRONT / WHEELBASE);
    FyF = clamp(FyF, -mF * Math.abs(wyF) / dt * 0.5, mF * Math.abs(wyF) / dt * 0.5);
    FyR = clamp(FyR, -mR * Math.abs(vry) / dt * 0.5, mR * Math.abs(vry) / dt * 0.5);
    this.frontSlide = clamp((Math.abs(alphaF) - 0.14) / 0.2, 0, 1);
    this.rearSlide = clamp((Math.abs(alphaR) - 0.12) / 0.25, 0, 1);
    if (airborne) { FxF = FxR = FyF = FyR = 0; }

    // ---- body forces ----
    let Fx = FxF * cd - FyF * sd + FxR;
    let Fy = FxF * sd + FyF * cd + FyR;
    let torque = CG_FRONT * (FxF * sd + FyF * cd) - CG_REAR * FyR;
    // resistances
    // slipstream: the car ahead punches a hole in the air, up to DRAFT_MAX less aerodynamic drag
    let resist = this.dragK * u * Math.abs(u) * m * (1 - DRAFT_MAX * this.drafting);
    if (!airborne) {
      resist += Math.sign(u) * Math.min(au * 20, 1) * m * this.rollRes * (track.bumpy ? 4 : 1);
      if (this.offroad) resist += Math.sign(u) * m * (this.offK * u * u + OFF_ROLL * Math.min(au, 1));
    }
    Fx -= resist;
    Fx += m * nitroAcc;
    const Iz = m * this.inertiaK;
    // stability assist (light ESC): only steps in when the car rotates well beyond what the grip can sustain,
    // or the slip angle runs away. Recent handbrake use opens the window so drifts stay possible.
    this.driftTimer = handbrake ? 1.2 : Math.max(0, (this.driftTimer ?? 0) - dt);
    if (!airborne && au > 5) {
      const drift = this.driftTimer > 0 || (inp.throttle > 0 && Math.abs(beta) > 0.12);
      const rMax = gripLat / au;
      const excess = Math.abs(w) - rMax * (drift ? 1.5 : 1.12);
      if (excess > 0) torque -= Math.sign(w) * excess * Iz * (drift ? 4 : 14);
      const bMax = drift ? 0.6 : 0.22;
      if (Math.abs(beta) > bMax) torque += Math.sign(beta) * (Math.abs(beta) - bMax) * Iz * (drift ? 5 : 20);
    }
    if (airborne) torque = -w * m * 2; // gyro-ish damping in the air

    // ---- integrate (semi-implicit, body frame) ----
    const axBody = Fx / m;
    const ayBody = Fy / m;
    u += (axBody + v * w) * dt;
    v += (ayBody - u * w) * dt;
    w += (torque / Iz) * dt;
    if (!airborne) {
      // hills: gravity along the slope
      const t0 = track.tangents[Math.max(0, this.trackIndex)];
      const slopeAlong = (track.slopes?.[Math.max(0, this.trackIndex)] ?? 0) * (fx * t0.x + fz * t0.z);
      this.slopeAlong = slopeAlong;
      u -= G * slopeAlong * dt;
    }
    if (airborne) w += (this.steer * 0.4 - w) * Math.min(1, dt * 0.5);
    // a dead-stopped car does not spin
    if (au < 1 && Math.abs(v) < 1) w *= Math.max(0, 1 - dt * 6);
    this.yaw += w * dt;
    this.yawRate = w;

    // filtered accelerations → weight transfer & body motion (the suspension takes a moment to settle)
    const kf = Math.min(1, dt * 9);
    this.ax += (clamp(axBody, -16, 12) - this.ax) * kf;
    this.ay += (clamp(ayBody, -16, 16) - this.ay) * kf;

    fx = Math.sin(this.yaw);
    fz = Math.cos(this.yaw);
    this.vx = fx * u + fz * v;
    this.vz = fz * u - fx * v;
    this.pos.x += this.vx * dt;
    this.pos.z += this.vz * dt;
    this.speed = u;
    this.slip = v;
    this.slipAngle = beta;

    this.collideTrack(track);
    this.updateVertical(dt, track);

    // suspension: spring-damper towards the load-transfer pose (nose dives on the brakes, squats under power)
    const pT = clamp(-this.ax * 0.0042, -0.06, 0.07);
    const rT = clamp(this.ay * 0.0055, -0.085, 0.085);
    this.pitchVel += ((pT - this.pitch) * 140 - this.pitchVel * 15) * dt;
    this.rollVel += ((rT - this.roll) * 110 - this.rollVel * 13) * dt;
    this.pitch = clamp(this.pitch + this.pitchVel * dt, -0.08, 0.09);
    this.roll = clamp(this.roll + this.rollVel * dt, -0.1, 0.1);
    this.sanitize();
    this.syncModel(dt, inp);
  }

  /** Never let a bad step (NaN / Infinity) poison the car: fall back to the last good pose, at rest. */
  sanitize() {
    const ok = [this.pos.x, this.pos.y, this.pos.z, this.vx, this.vz, this.vy ?? 0, this.yaw, this.yawRate, this.pitch, this.roll,
      this.pitchVel, this.rollVel, this.ax, this.ay, this.rpm, this.speed, this.slip].every(Number.isFinite);
    if (ok) {
      (this.good ??= {}).x = this.pos.x; this.good.y = this.pos.y; this.good.z = this.pos.z; this.good.yaw = this.yaw;
      return;
    }
    const g = this.good ?? { x: 0, y: 0, z: 0, yaw: 0 };
    this.pos.set(g.x, g.y, g.z);
    this.yaw = g.yaw;
    this.vx = this.vz = this.vy = this.speed = this.slip = this.slipAngle = 0;
    this.yawRate = this.pitch = this.roll = this.pitchVel = this.rollVel = this.ax = this.ay = 0;
    this.rpm = IDLE;
    this.air = false;
  }

  /** Vertical speed of the road under the car, from the interpolated slope — smooth, so only real crests launch it. */
  groundVy(track, gh) {
    const sl = track.slopes;
    if (!sl || !track.tangents) return 0;
    const N = sl.length;
    const i = Math.max(0, this.trackIndex);
    const al = (this.along ?? 0) / (track.spacing ?? 2);
    const s0 = sl[i];
    const s = al >= 0 ? s0 + (sl[(i + 1) % N] - s0) * al : s0 + (s0 - sl[(i - 1 + N) % N]) * al;
    const t = track.tangents[i];
    return s * (this.vx * t.x + this.vz * t.z);
  }

  /** Follow the road height; leave the ground over crests that drop away faster than gravity. */
  updateVertical(dt, track) {
    const G = 24;
    const gh = track.heightAt ? track.heightAt(this.trackIndex, this.along ?? 0) : 0;
    this.groundH = gh;
    if (this.air) {
      this.vy -= G * dt;
      this.pos.y += this.vy * dt;
      this.airTime += dt;
      if (this.pos.y <= gh) {
        const impact = -this.vy;
        this.pos.y = gh;
        this.air = false;
        this.vy = this.groundVy(track, gh);
        // landing compresses the suspension
        this.pitchVel += clamp(impact * 0.02, 0, 0.4);
        if (impact > 3 && this.airTime > 0.15) this.onLand?.(impact, this);
      }
      return;
    }
    const vyG = this.groundVy(track, gh);
    if (vyG < (this.vy ?? 0) - G * dt * 0.65 && this.speed > 14) {
      this.air = true;
      this.airTime = 0;
      this.pos.y += this.vy * dt;
    } else {
      this.vy = vyG;
      this.pos.y = gh;
    }
  }

  collideTrack(track) {
    const pr = track.project(this.pos, this.trackIndex);
    this.trackIndex = pr.index;
    this.lateral = pr.lateral;
    this.along = pr.along;
    const limit = track.wallOffset - this.model.width * 0.55;
    if (Math.abs(pr.lateral) > limit) {
      const side = Math.sign(pr.lateral);
      const n = track.normals[pr.index];
      const pen = Math.abs(pr.lateral) - limit;
      this.pos.x -= n.x * side * pen;
      this.pos.z -= n.z * side * pen;
      this.lateral = side * limit;
      const vn = (this.vx * n.x + this.vz * n.z) * side; // speed into the wall
      if (vn > 0) {
        this.vx -= n.x * side * vn * 1.3;
        this.vz -= n.z * side * vn * 1.3;
        // scrape: friction along the wall grows with the impact
        const keep = clamp(1 - 0.02 - vn * 0.012, 0.75, 0.98);
        this.vx *= keep;
        this.vz *= keep;
        // turn the car to face along the wall and kill most of the spin
        const t = track.tangents[pr.index];
        const along = this.vx * t.x + this.vz * t.z;
        const wallYaw = Math.atan2(t.x * Math.sign(along || 1), t.z * Math.sign(along || 1));
        const d = Math.atan2(Math.sin(wallYaw - this.yaw), Math.cos(wallYaw - this.yaw));
        this.yaw += d * 0.25;
        this.yawRate *= 0.5;
        if (vn > 2 && this.onImpact) this.onImpact(vn, this, n.x * side, n.z * side); // + world direction into the wall
      }
    }
  }

  syncModel(dt, inp = this.input) {
    const m = this.model;
    m.root.position.copy(this.pos);
    // nose follows the hill; in the air it slowly dips
    const slopePitch = this.air ? (this.airPitch = (this.airPitch ?? 0) + 0.6 * dt) : (this.airPitch = -Math.atan(this.slopeAlong ?? 0));
    m.root.rotation.set(slopePitch, this.yaw, 0, 'YXZ');
    if (m.blob) m.blob.position.y = (this.groundH ?? this.pos.y) - this.pos.y + 0.06;
    // rough surfaces: the body bobs and rocks with distance travelled
    let bob = 0, rock = 0, nod = 0;
    if (this.bumpy) {
      const tr = this.travel ?? 0;
      const k = Math.min(1, Math.abs(this.speed) / 12);
      bob = (Math.sin(tr * 1.7) * 0.5 + Math.sin(tr * 3.3 + 1.3) * 0.3 + Math.sin(tr * 7.1) * 0.2) * 0.035 * k;
      rock = Math.sin(tr * 2.3 + 0.7) * 0.012 * k;
      nod = Math.sin(tr * 1.9 + 2.1) * 0.01 * k;
    }
    m.body.rotation.set(this.pitch + nod, 0, this.roll + rock);
    m.body.position.y = Math.abs(this.roll) * 0.3 - Math.max(0, this.pitch) * 0.4 + bob;
    for (const w of m.wheels) {
      w.spin.rotation.x += (this.speed * dt) / m.wheelRadius;
      // front wheels show the real road-wheel angle (incl. counter-steer), exaggerated a little at speed
      if (w.front) w.pivot.rotation.y = clamp(this.steer * 0.45 + (this.slipAngle ?? 0) * 0.6, -0.6, 0.6);
    }
    // spinning-rim blur: fades in from ~35 km/h, full by ~150 km/h
    if (m.blurDiscs?.length) {
      const k = Math.min(0.85, Math.max(0, (Math.abs(this.speed) - 10) / 32));
      for (const d of m.blurDiscs) { d.visible = k > 0.01; d.material.opacity = k; }
    }
    const braking = inp && inp.brake > 0 && this.speed > 0.5;
    m.tailMat.emissiveIntensity = (m.tailBase ?? 2.2) * (braking ? 4 : 1);
    for (const f of m.flames) {
      f.visible = this.nitroActive;
      if (this.nitroActive) {
        const k = 0.8 + Math.random() * 0.5;
        f.scale.set(1, 1, k);
      }
    }
  }
}

/**
 * Slipstream: a car running in the wake of another (0–25 m behind its tail, within about a car width of its path,
 * pointing the same way) gets up to 30 % less aero drag. Sets car.drafting (0..1, smoothed) and car.draftLeader.
 * The tow scales with the leader's speed (no wake worth having below ~45 km/h).
 */
export function updateDrafting(cars, dt = 1 / 120) {
  for (const a of cars) {
    let best = 0;
    let leader = null;
    const va = Math.hypot(a.vx, a.vz);
    if (!a.locked && !a.air && va > 8) {
      const uax = a.vx / va, uaz = a.vz / va;
      for (const b of cars) {
        if (b === a || b.locked) continue;
        const vb = Math.hypot(b.vx, b.vz);
        if (vb < 10) continue;
        const ubx = b.vx / vb, ubz = b.vz / vb;
        if (uax * ubx + uaz * ubz < 0.85) continue; // not heading the same way
        const dx = a.pos.x - b.pos.x;
        const dz = a.pos.z - b.pos.z;
        const behind = -(dx * ubx + dz * ubz); // > 0: a is behind b
        const gap = behind - CAR_LEN;
        if (gap < -1 || gap > DRAFT_RANGE) continue;
        const lat = Math.abs(dx * ubz - dz * ubx);
        const halfW = 1.0 + 0.035 * Math.max(0, gap); // the wake spreads with distance
        const sLat = clamp((halfW * 1.6 - lat) / (halfW * 0.8), 0, 1);
        const sGap = clamp((DRAFT_RANGE - gap) / (DRAFT_RANGE - DRAFT_FULL), 0, 1);
        const sV = clamp((vb - 12) / 14, 0, 1);
        const s = sLat * sGap * sV;
        if (s > best) { best = s; leader = b; }
      }
    }
    // the tow builds up / fades over ~0.2 s
    a.drafting = clamp((a.drafting ?? 0) + (best - (a.drafting ?? 0)) * Math.min(1, dt * 5), 0, 1);
    if (a.drafting < 0.01) a.drafting = 0;
    a.draftLeader = best > 0.05 ? leader : null;
  }
}

/** Car contacts: two circles per car along its length; off-centre hits also twist the cars. Also updates drafting. */
export function collideCars(cars, dt = 1 / 120) {
  updateDrafting(cars, dt);
  const R = 2.1;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > R * R * 4 || d2 < 1e-6) continue;
      let hit = false;
      for (const oa of [-1, 1]) {
        for (const ob of [-1, 1]) {
          const ax = a.pos.x + Math.sin(a.yaw) * oa * 1.1;
          const az = a.pos.z + Math.cos(a.yaw) * oa * 1.1;
          const bx = b.pos.x + Math.sin(b.yaw) * ob * 1.1;
          const bz = b.pos.z + Math.cos(b.yaw) * ob * 1.1;
          const ex = bx - ax;
          const ez = bz - az;
          const e2 = ex * ex + ez * ez;
          const rr = 2.1;
          if (e2 < rr * rr && !hit) {
            hit = true;
            const e = Math.sqrt(e2) || 1;
            const nx = ex / e;
            const nz = ez / e;
            const pen = (rr - e) / 2;
            a.pos.x -= nx * pen; a.pos.z -= nz * pen;
            b.pos.x += nx * pen; b.pos.z += nz * pen;
            const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
            if (rel < 0) {
              const ma = a.mass ?? 1400;
              const mb = b.mass ?? 1400;
              const J = (-rel * 1.5) / (1 / ma + 1 / mb); // restitution 0.5
              a.vx -= (nx * J) / ma; a.vz -= (nz * J) / ma;
              b.vx += (nx * J) / mb; b.vz += (nz * J) / mb;
              // off-centre contact twists each car: lever = contact point offset along the car × normal
              const leverA = oa * 1.1 * (Math.sin(a.yaw) * nz - Math.cos(a.yaw) * nx);
              const leverB = ob * 1.1 * (Math.sin(b.yaw) * nz - Math.cos(b.yaw) * nx);
              if (a.yawRate !== undefined) a.yawRate = clamp(a.yawRate + (leverA * J * 0.35) / (ma * (a.inertiaK ?? 1.6)), -3, 3);
              if (b.yawRate !== undefined) b.yawRate = clamp(b.yawRate - (leverB * J * 0.35) / (mb * (b.inertiaK ?? 1.6)), -3, 3);
              const imp = J / Math.min(ma, mb);
              if (imp > 3) { a.onImpact?.(imp, a, nx, nz); b.onImpact?.(imp, b, -nx, -nz); }
            }
          }
        }
      }
    }
  }
}
