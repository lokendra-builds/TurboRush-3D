const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const lerp = (a, b, t) => a + (b - a) * t;

const CAR_LEN = 4.6; // bumper to bumper, m
const K_CORNER = 1 / 170; // racing-line curvature (1/m) that counts as "a corner" for racecraft decisions
// Overall pace: fraction of the skill-scaled grip margin used. The racing line alone is worth ~10 % of lap time over
// the old lane-wandering AI, so this keeps easy/medium lap times where the career economy was balanced, while hard
// keeps a bit more of the gain. (globalThis.__aiPace = [easy, hard] overrides it for tuning.)
const paceFor = (skill) => {
  const [e, h] = globalThis.__aiPace ?? [0.76, 0.79];
  return lerp(e, h, clamp((skill - 0.8) / 0.17, -0.6, 1.2));
};

/**
 * Driver personalities. Multipliers are relative to the difficulty's skill:
 *  corner    – fraction of the skill's grip margin used mid-corner
 *  brake     – how late it brakes (× planned braking decel)
 *  mistakes  – × base mistake rate (the base rate falls steeply with skill)
 *  aggro     – eagerness to attack (speed advantage it needs, how close it pulls out)
 *  outside   – will also pass round the outside
 *  defend    – chance it covers the inside when attacked
 *  room      – centre-to-centre gap (m) it leaves a car alongside
 *  followT   – time gap (s) it is happy to sit behind a car
 *  patience  – seconds stuck behind before forcing a move
 *  precision – × line wander
 *  nitro     – when it spends nitro
 */
export const PERSONALITIES = {
  aggressive: { id: 'aggressive', label: 'Aggressive', corner: 1.01, brake: 1.04, mistakes: 1.2, aggro: 1.0, outside: true, defend: 0.6, room: 2.45, followT: 0.12, patience: 0.8, precision: 1.0, nitro: 'attack', mistakeMix: { late: 3, wide: 3, lift: 1, early: 1 } },
  consistent: { id: 'consistent', label: 'Consistent', corner: 1.0, brake: 1.0, mistakes: 0.45, aggro: 0.55, outside: false, defend: 0.35, room: 2.75, followT: 0.22, patience: 2.5, precision: 0.55, nitro: 'straight', mistakeMix: { late: 1, wide: 1, lift: 2, early: 2 } },
  defensive: { id: 'defensive', label: 'Defensive', corner: 0.98, brake: 0.99, mistakes: 0.75, aggro: 0.45, outside: false, defend: 1.0, room: 2.7, followT: 0.2, patience: 3.5, precision: 0.8, nitro: 'defend', mistakeMix: { late: 1, wide: 2, lift: 1, early: 3 } },
  lateBraker: { id: 'lateBraker', label: 'Late-braker', corner: 0.995, brake: 1.08, mistakes: 1.4, aggro: 0.8, outside: false, defend: 0.5, room: 2.55, followT: 0.15, patience: 1.5, precision: 0.9, nitro: 'exit', mistakeMix: { late: 5, wide: 2, lift: 1, early: 0 } },
};
const PERSONALITY_IDS = Object.keys(PERSONALITIES);
let bag = [];
let bagTime = -1e9;
/** Shuffle-bag so the cars in one race get different personalities. */
function pickPersonality() {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - bagTime > 1500 || bag.length === 0) {
    bag = PERSONALITY_IDS.slice();
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
  }
  bagTime = now;
  return PERSONALITIES[bag.pop()];
}

/**
 * Per-track data shared by all drivers: a minimum-curvature racing line (outside–apex–outside, as a lateral offset
 * from the centreline), its curvature, and the distance/inside side of the next corner from every sample.
 */
function trackData(track) {
  const key = `${track.N}|${track.roadHalf}|${track.kerbWidth}|${track.wallOffset}`;
  if (track.__aiData?.key === key) return track.__aiData;
  const { N, points, normals } = track;
  const sp = track.spacing ?? 2;
  const kerb = track.kerbWidth ?? 0;
  // usable half-width for the car's centre: may clip the kerb, never the wall
  const wMax = Math.max(0.5, Math.min(track.roadHalf + kerb * 0.35 - 1.5, track.wallOffset - 2.4));
  const wEdge = Math.max(wMax, Math.min(track.roadHalf + kerb * 0.6 - 1.1, track.wallOffset - 1.8));
  const cx = new Float64Array(N), cz = new Float64Array(N), nx = new Float64Array(N), nz = new Float64Array(N);
  for (let i = 0; i < N; i++) { cx[i] = points[i].x; cz[i] = points[i].z; nx[i] = normals[i].x; nz[i] = normals[i].z; }
  const o = new Float64Array(N);
  // relax towards the minimum-curvature path (biharmonic smoothing), coarse to fine, inside the road limits
  for (const [k, iters] of [[24, 80], [12, 100], [6, 120], [3, 120], [1, 60]]) {
    for (let it = 0; it < iters; it++) {
      for (let i = 0; i < N; i++) {
        const a = (i - k + N) % N, b = (i + k) % N, a2 = (i - 2 * k + 2 * N) % N, b2 = (i + 2 * k) % N;
        const px = (4 * (cx[a] + nx[a] * o[a] + cx[b] + nx[b] * o[b]) - (cx[a2] + nx[a2] * o[a2] + cx[b2] + nx[b2] * o[b2])) / 6;
        const pz = (4 * (cz[a] + nz[a] * o[a] + cz[b] + nz[b] * o[b]) - (cz[a2] + nz[a2] * o[a2] + cz[b2] + nz[b2] * o[b2])) / 6;
        const on = (px - cx[i]) * nx[i] + (pz - cz[i]) * nz[i];
        o[i] = clamp(o[i] + (on - o[i]) * 0.5, -wMax, wMax);
      }
    }
  }
  const line = new Float32Array(N);
  for (let i = 0; i < N; i++) line[i] = o[i];
  // curvature of the line itself (signed: > 0 turns towards −normal), smoothed over ~12 m, then local max
  const lx = new Float64Array(N), lz = new Float64Array(N);
  for (let i = 0; i < N; i++) { lx[i] = cx[i] + nx[i] * o[i]; lz[i] = cz[i] + nz[i] * o[i]; }
  const head = new Float64Array(N), seg = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    head[i] = Math.atan2(lx[j] - lx[i], lz[j] - lz[i]);
    seg[i] = Math.hypot(lx[j] - lx[i], lz[j] - lz[i]);
  }
  const W = 3;
  const ks = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let len = 0;
    for (let d = -W; d < W; d++) len += seg[(i + d + N) % N];
    ks[i] = wrap(head[(i + W) % N] - head[(i - W + N) % N]) / Math.max(1, len);
  }
  const kAbs = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let m = 0;
    for (let d = -2; d <= 2; d++) m = Math.max(m, Math.abs(ks[(i + d + N) % N]));
    kAbs[i] = m;
  }
  // distance to the next corner entry and which side its inside is (+1 = +lateral)
  const cornerDist = new Float32Array(N), cornerSide = new Int8Array(N);
  let start = 0;
  for (let i = 0; i < N; i++) if (kAbs[i] < K_CORNER) { start = i; break; }
  let dist = 1e6, side = 1;
  for (let s = 0; s < 2 * N; s++) {
    const i = (start - s + 2 * N) % N;
    if (kAbs[i] >= K_CORNER) { dist = 0; side = ks[i] > 0 ? -1 : 1; } else dist += sp;
    if (s >= N) { cornerDist[i] = dist; cornerSide[i] = side; }
  }
  track.__aiData = { key, wMax, wEdge, line, ks, kAbs, cornerDist, cornerSide };
  return track.__aiData;
}

/**
 * Drives a Car by writing to car.input, like a rival racer:
 *  - follows a minimum-curvature racing line and plans its speed from the line's curvature and the car's real grip,
 *  - races the cars around it (slipstream, pull out, side-by-side, inside dives, covering the inside, leaving room),
 *  - has a personality and makes skill-dependent mistakes, recovers from spins / off-track excursions.
 * API: new AIDriver(car, track, skill), driver.update(dt, gap, others) — gap = this car's progress − player's (laps).
 */
export class AIDriver {
  constructor(car, track, skill) {
    this.car = car;
    this.track = track;
    this.skill = skill; // ~0.7 (autopilot) .. 1.0 — fraction of the car's potential
    this.p = car.isPlayer ? PERSONALITIES.consistent : pickPersonality();
    this.personality = this.p;
    car.aiPersonality = this.p.label;
    this.data = trackData(track);
    // how much this driver's racecraft is affected by difficulty
    const s = clamp((skill - 0.8) / 0.17, -0.5, 1.2); // 0 = easy, 1 = hard
    this.sk = s;
    this.pace = paceFor(skill);
    this.aggro = this.p.aggro * (0.7 + 0.35 * s);
    this.room = this.p.room + (1 - s) * 0.3;
    this.mistakeRate = car.isPlayer ? 0 : this.p.mistakes * 0.9 * Math.pow(Math.max(0.02, 1 - skill), 1.5); // per second
    this.severity = clamp((1 - skill) * 6, 0.2, 1.3);
    this.wander = (1 - Math.min(skill, 0.99)) * 5 * this.p.precision; // m of line wander
    this.phase = [Math.random() * 6.28, Math.random() * 6.28];
    this.t = 0;
    // racecraft state
    this.mode = 'line'; // line | follow | pass | defend
    this.ovr = 0; // lateral the mode wants
    this.ovrW = 0; // 0 = racing line, 1 = ovr
    this.passSide = 0;
    this.target = null; // car being passed / followed / defended against
    this.modeT = 0;
    this.stuckBehind = 0;
    this.defendCool = 0;
    this.mistake = null;
    this.stuckTime = 0;
    this.wrongTime = 0;
    this.revT = 0;
    this.rejoinHold = 0;
    this.nitroTimer = Math.random() * 3;
    this.wasInCorner = false;
    this.exitT = 0;
    this.lastTarget = 0;
    this.log = { passes: 0, defends: 0, mistakes: 0 }; // counters (debug / stats)
  }

  /** The lateral this driver plans to be at, at sample i (racing line blended towards the mode's lane). */
  planLat(i) {
    const L = this.data.line[i];
    return L + this.ovrW * (this.ovr - L);
  }

  /** gap = this car's progress − player's progress (in laps). */
  update(dt, gap, others = []) {
    const { car, track, p, data } = this;
    const N = track.N;
    const sp = track.spacing ?? 2;
    const inp = car.input;
    const speed = car.speed;
    const v = Math.max(speed, 0);
    const idx = Math.max(0, car.trackIndex);
    const { wMax, wEdge } = data;
    this.t += dt;
    this.modeT += dt;
    this.defendCool = Math.max(0, this.defendCool - dt);
    const t0 = track.tangents[idx];
    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    const facing = fx * t0.x + fz * t0.z;
    const myV = car.vx * t0.x + car.vz * t0.z;
    const dC = data.cornerDist[idx];
    const sIn = data.cornerSide[idx];
    const inCorner = data.kAbs[idx] >= K_CORNER;
    if (this.wasInCorner && !inCorner) this.exitT = 2.5;
    this.exitT = Math.max(0, this.exitT - dt);
    this.wasInCorner = inCorner;

    // ---- grip margins (difficulty + personality + rubber band + mistakes) ----
    let margin = (0.4 + 0.55 * this.skill) * p.corner * this.pace;
    // subtle rubber band: a little more effort when well behind the player, a little less when well ahead
    margin += clamp(-gap * 0.06, -0.012, 0.015);
    let brakeK = p.brake;
    const mk = this.updateMistake(dt, gap);
    // attacking: push a little harder, and brake a little later up the inside
    if (this.mode === 'pass') {
      margin += 0.045 * this.aggro;
      if (this.passSide === this.data.cornerSide[idx]) brakeK *= 1 + 0.05 * this.aggro;
    }
    if (mk?.type === 'late') { brakeK *= 1 + 0.16 * this.severity; margin += 0.03 * this.severity; }
    if (mk?.type === 'early') margin -= 0.1 * this.severity;
    if ((track.grip ?? 1) < 1) margin *= 0.92; // loose surface: leave more in hand
    if (car.offroad) margin *= 0.8;
    // running out of road on the outside: back off until the car is pointed back in
    const nH = track.normals[idx];
    const edge = Math.abs(car.lateral) - (wMax + 0.4);
    const outward = Math.sign(car.lateral) * (car.vx * nH.x + car.vz * nH.z);
    if (edge > 0 && outward > 0) margin -= Math.min(0.2, edge * 0.08 + outward * 0.02);
    margin = clamp(margin, 0.5, 0.985);
    const aBrake = car.gripAccel(v * 0.7, track) * 0.82 * margin * brakeK;
    const brakeDist = (v * v) / (2 * aBrake);

    // ---- awareness ----
    let blocker = null, blockDs = Infinity;
    let attacker = null, attackDs = -Infinity;
    let lo = -wEdge, hi = wEdge;
    let squeezed = false, yieldTo = null;
    const near = [];
    for (const o of others) {
      if (o === car || o.trackIndex < 0) continue;
      let di = o.trackIndex - idx;
      if (di < -N / 2) di += N;
      if (di > N / 2) di -= N;
      const ds = di * sp + ((o.along ?? 0) - (car.along ?? 0));
      if (ds > 90 || ds < -45) continue;
      const tO = track.tangents[o.trackIndex];
      const oV = o.vx * tO.x + o.vz * tO.z;
      const dl = o.lateral - car.lateral;
      near.push({ o, ds, dl, oV });
      // overlapping: alongside, or a car behind whose nose is up to our rear wheels on one side (not directly behind)
      const overlap = (Math.abs(ds) < CAR_LEN + 0.9 && (ds <= 0 || Math.abs(dl) > 1.9)) || (ds < 0 && ds > -(CAR_LEN + 2.5) && Math.abs(dl) > 1.7);
      if (overlap) {
        // leave room (the car further back yields if the road runs out)
        if (Math.abs(dl) < this.room + 1.5) {
          if (dl > 0) hi = Math.min(hi, o.lateral - this.room);
          else lo = Math.max(lo, o.lateral + this.room);
          if (ds > 0.5) yieldTo = o;
        }
      } else if (ds > 0) {
        // ahead: is it in the path I plan to take?
        const pi = o.trackIndex;
        const myLatThere = lerp(car.lateral, this.planLat(pi), clamp(ds / (v * 0.9 + 12), 0, 1));
        if (Math.abs(o.lateral - myLatThere) < 2.3 && ds < blockDs) { blocker = { o, ds, oV }; blockDs = ds; }
      } else if (ds > -30 && oV > myV - 3) {
        // behind and keeping up
        if (ds > attackDs) { attacker = { o, ds, oV }; attackDs = ds; }
      }
    }
    if (lo > hi) { squeezed = true; const m = (lo + hi) / 2; lo = hi = m; }

    // ---- racecraft: choose a mode ----
    this.decide(dt, { v, myV, dC, sIn, inCorner, blocker, attacker, brakeDist, near });

    // smooth the lane the mode wants (no darting): lateral rate grows with speed
    const ovrRate = 2.5 + v * 0.05;
    this.ovr += clamp(this.ovrGoal - this.ovr, -ovrRate * dt, ovrRate * dt);
    const wGoal = this.mode === 'line' ? 0 : 1;
    this.ovrW += clamp(wGoal - this.ovrW, -0.6 * dt, 1.4 * dt);

    // ---- speed planning: slowest "corner speed + braking distance" along the planned path ----
    const reach = Math.min(Math.round((brakeDist + v * 0.6 + 25) / sp), Math.floor(N / 3));
    const a0 = car.gripAccel(0, track) * margin;
    const dK = car.downforceK ?? 0;
    let target = car.stats.maxSpeed * 1.4;
    for (let k = 1; k <= reach; k++) {
      const i = (idx + k) % N;
      const kap = data.kAbs[i];
      if (kap < 1e-4) continue;
      // off the racing line: tighter (inside) or wider (outside) radius
      const dev = this.planLat(i) - data.line[i];
      const R = Math.max(5, 1 / kap + dev * Math.sign(data.ks[i]) * 0.8);
      const vc = Math.sqrt((a0 * R) / Math.max(0.2, 1 - a0 * R * dK));
      const dist = Math.max(0, k * sp - 4);
      const allowed = Math.sqrt(vc * vc + 2 * aBrake * dist);
      if (allowed < target) target = allowed;
    }
    if (track.bumpy || track.def?.type === 'offroad') target *= 0.97;
    // rubber band on the straights: ease off a touch when well ahead of the player (less on hard)
    if (gap > 0.08) target = Math.min(target, car.stats.maxSpeed * (1 - clamp((gap - 0.08) * 0.2, 0, 0.03 * (1.3 - this.sk * 0.6))));
    this.lastTarget = target;

    // ---- traffic: never drive into the back of the car ahead ----
    if (blocker) {
      const gapMin = CAR_LEN + 0.8 + v * p.followT * (1.2 - 0.3 * this.sk);
      const free = blocker.ds - gapMin;
      const bv = Math.max(0, blocker.oV);
      const vAllow = free > 0 ? Math.sqrt(bv * bv + 2 * aBrake * 0.75 * free) : bv + free * 0.8;
      target = Math.min(target, vAllow);
    }
    if (squeezed && yieldTo) target = Math.min(target, Math.max(0, yieldTo.vx * t0.x + yieldTo.vz * t0.z) - 1.5);

    // ---- steering: pure pursuit on the planned lateral ----
    const lookM = clamp(7 + v * 0.42, 9, 42);
    const look = Math.max(3, Math.round(lookM / sp));
    const ti = (idx + look) % N;
    let lat = this.planLat(ti);
    // skill-dependent wander around the line (easy drivers are untidy)
    lat += this.wander * (0.6 * Math.sin(this.t * 0.31 + this.phase[0]) + 0.4 * Math.sin(this.t * 0.73 + this.phase[1]));
    if (mk?.type === 'wide') lat += -sIn * 2.6 * this.severity * Math.min(1, mk.t * 2);
    lat = clamp(lat, lo, hi);
    lat = clamp(lat, -wEdge, wEdge);
    // back on track after an excursion: hold the edge while traffic comes past
    if (car.offroad) {
      const sd = Math.sign(car.lateral);
      const comes = near.some((n) => n.ds < 0 && n.ds > -40 && n.oV > myV + 2 && Math.abs(n.o.lateral - sd * (track.roadHalf - 2)) < 4);
      this.rejoinHold = comes ? 0.6 : Math.max(0, this.rejoinHold - dt);
      if (this.rejoinHold > 0) lat = sd * Math.max(Math.abs(car.lateral) - 1, track.roadHalf - 1);
      target = Math.min(target, Math.max(12, v + 2));
    }
    const pT = track.points[ti];
    const n = track.normals[ti];
    const dx = pT.x + n.x * lat - car.pos.x;
    const dz = pT.z + n.z * lat - car.pos.z;
    const ahead = dx * fx + dz * fz;
    // aim along where the car is actually going (velocity), not where the nose points, so slides are corrected
    const vm = Math.hypot(car.vx, car.vz);
    const ux = vm > 3 && speed > 0 ? car.vx / vm : fx;
    const uz = vm > 3 && speed > 0 ? car.vz / vm : fz;
    const side = dx * uz - dz * ux; // + = towards positive steer
    const L2 = Math.max(16, dx * dx + dz * dz);
    const kappa = (2 * side) / L2;
    let steer;
    if (ahead < 0.5) {
      steer = Math.sign(side || 1);
    } else {
      const wb = car.wheelbase ?? 2.6;
      const lock = Math.max(0.05, car.lock ?? 0.3);
      const damp = (kappa * v - (car.yawRate ?? 0)) * 0.08;
      steer = (wb * kappa + damp) / lock;
    }
    inp.steer = clamp(steer, -1, 1);

    // ---- pedals ----
    const err = target - speed;
    if (err < -1.2) {
      inp.throttle = 0;
      inp.brake = clamp(-err / 6, 0.25, 1);
    } else if (err < 0.5) {
      inp.throttle = clamp(0.35 + err * 0.3, 0, 1);
      inp.brake = 0;
    } else {
      inp.throttle = 1;
      inp.brake = 0;
    }
    const slipA = Math.abs(car.slipAngle ?? 0);
    if (slipA > 0.22 && v > 8) inp.throttle *= 0.3; // sliding: ease off so the tyres hook up again
    if (mk?.type === 'lift') inp.throttle *= 0.35;
    inp.handbrake = false;

    // ---- nitro ----
    this.nitroTimer -= dt;
    inp.nitro = false;
    const cap = car.stats.nitroCap || 1;
    const nFrac = car.nitro / cap;
    if (this.nitroTimer < 0 && speed > 18 && slipA < 0.1 && target > speed + 3 && dC > 60 && !car.offroad) {
      const longStraight = dC > 160 && target > speed + 8;
      let use = false;
      switch (p.nitro) {
        case 'attack': use = ((this.mode === 'pass' || (this.mode === 'follow' && car.drafting > 0.3)) && nFrac > 0.15) || (longStraight && nFrac > 0.5); break;
        case 'straight': use = longStraight && nFrac > 0.35; break;
        case 'defend': use = (attacker && attacker.ds > -20 && nFrac > 0.15) || (this.mode === 'pass' && nFrac > 0.3) || (longStraight && nFrac > 0.9); break;
        case 'exit': use = (this.exitT > 0 && target > speed + 10 && nFrac > 0.25) || (longStraight && nFrac > 0.7); break;
      }
      if (use) inp.nitro = true;
      if (this.wasNitro && !use) this.nitroTimer = 0.8 + Math.random() * 1.5;
    }
    this.wasNitro = inp.nitro;

    // ---- recovery: spins, wrong way, stuck ----
    this.recover(dt, { speed, v, facing, slipA, idx });
  }

  /** Mistakes: rate and severity fall steeply with skill; personality picks the kind. */
  updateMistake(dt, gap) {
    if (this.mistake) {
      this.mistake.t += dt;
      if (this.mistake.t > this.mistake.dur) this.mistake = null;
      return this.mistake;
    }
    // fewer mistakes when chasing the player from far behind, a few more when cruising well ahead
    const rate = this.mistakeRate * clamp(1 + gap * 2, 0.6, 1.4);
    if (!this.car.locked && Math.random() < rate * dt) {
      const mix = this.p.mistakeMix;
      let r = Math.random() * Object.values(mix).reduce((a, b) => a + b, 0);
      let type = 'lift';
      for (const [k, w] of Object.entries(mix)) { if ((r -= w) <= 0) { type = k; break; } }
      const dur = { late: 2.5, wide: 1.6, lift: 0.5 + 0.7 * this.severity, early: 2 }[type];
      this.mistake = { type, t: 0, dur };
      this.log.mistakes++;
    }
    return this.mistake;
  }

  /** Racecraft state machine: sets this.mode / this.ovrGoal. */
  decide(dt, s) {
    const { car, p, data } = this;
    const { v, myV, dC, sIn, inCorner, blocker, attacker, brakeDist } = s;
    const wMax = data.wMax;
    const nearCorner = dC < Math.max(45, brakeDist * 1.1 + 25) || inCorner;
    const sep = this.room + 0.5; // lateral offset to pass at
    const laneBeside = (o, side) => clamp(o.lateral + side * sep, -wMax, wMax);
    const roomBeside = (o, side) => (laneBeside(o, side) - o.lateral) * side >= this.room;
    const set = (mode, goal, tgt = this.target) => {
      if (mode !== this.mode) this.modeT = 0;
      this.mode = mode;
      this.ovrGoal = goal;
      this.target = tgt;
    };
    if (this.ovrGoal === undefined) this.ovrGoal = 0;

    // stuck-behind timer
    if (blocker && blocker.ds < 25 && myV - blocker.oV < 1) this.stuckBehind += dt;
    else this.stuckBehind = Math.max(0, this.stuckBehind - dt * 0.5);

    // ---- currently passing ----
    if (this.mode === 'pass' && this.target) {
      const o = this.target;
      const ds = s.near.find((n) => n.o === o)?.ds ?? -99;
      let side = this.passSide;
      const turnIn = dC < brakeDist + 15 || inCorner;
      const alongside = ds < CAR_LEN + 2.5;
      if (ds < -CAR_LEN - 1.5 || ds > 45 || this.modeT > 10) {
        set('line', 0, null); // done (or gave up)
        this.cooldown = ds > 0 ? 3 : 0;
        return;
      }
      // still behind and the next corner's inside is the other side: switch over behind them
      if (!alongside && nearCorner && side !== sIn && roomBeside(o, sIn)) side = this.passSide = sIn;
      const closingO = s.myV - (s.near.find((n) => n.o === o)?.oV ?? 0);
      this.passSlow = !alongside && !roomBeside(o, side) && closingO < 0.5 ? (this.passSlow ?? 0) + dt : 0;
      if (this.passSlow > 0.7 || (ds > this.passStartDs + 8)) {
        // the door closed before we got alongside / they pulled away: tuck back in behind
        set('follow', o.lateral, o);
        this.cooldown = 2;
        return;
      }
      if (turnIn && side !== sIn && ds > -0.5 * CAR_LEN && !(p.outside && this.aggro > 0.75 && ds < 0.5 * CAR_LEN)) {
        // on the outside at turn-in and not ahead: concede, do not run them out of road
        set('follow', o.lateral, o);
        this.stuckBehind = 0;
        this.cooldown = 2.5;
        return;
      }
      this.ovrGoal = laneBeside(o, side);
      return;
    }
    this.cooldown = Math.max(0, (this.cooldown ?? 0) - dt);

    // ---- defending: one move to cover the inside, made before the braking zone ----
    if (this.mode === 'defend') {
      const a = this.target;
      const ds = s.near.find((n) => n.o === a)?.ds ?? -99;
      if (inCorner || ds < -35 || ds > 0 || this.modeT > 6) { set('line', 0, null); this.defendCool = 4; }
      else return;
    }
    if (attacker && !blocker && this.defendCool <= 0 && this.mode === 'line' && !inCorner && dC < 140 && dC > Math.max(25, brakeDist + 5)
      && attacker.ds < -CAR_LEN - 0.5 && attacker.ds > -25 && (attacker.oV > myV - 0.5 || attacker.o.drafting > 0.3)) {
      // roll the dice once per approach
      this.defendCool = 3;
      if (Math.random() < p.defend * (0.6 + 0.4 * this.sk)) {
        const cover = sIn * wMax * 0.6;
        // only if the attacker is not already committed to that side (no blocking a car that is alongside)
        if (Math.abs(attacker.o.lateral - cover) > 1.5 || attacker.ds < -10) { set('defend', cover, attacker.o); this.log.defends++; return; }
      }
    }

    // ---- car ahead in our path ----
    if (blocker && blocker.ds < 50) {
      const o = blocker.o;
      const closing = myV - blocker.oV;
      const potential = Math.min(this.lastTarget, car.stats.maxSpeed) - blocker.oV; // pace advantage
      const want = this.cooldown <= 0 && ((potential > 2.5 - 1.5 * this.aggro && closing > 0.3 && blocker.ds < 20 + 12 * this.aggro)
        || (this.stuckBehind > p.patience && blocker.ds < 18)
        || (car.drafting > 0.4 && closing > 0 && blocker.ds < 14))
        || blocker.oV < 8; // crashed / spun car: go round
      // pull-out point: stay in the tow until close on the straights
      const pullOut = CAR_LEN + 3 + Math.max(0, closing) * (1.2 + 0.6 * this.aggro);
      if (want) {
        let side = 0;
        if (nearCorner) {
          if (roomBeside(o, sIn)) side = sIn; // dive up the inside
          else if (p.outside && this.aggro > 0.75 && roomBeside(o, -sIn) && dC > 25) side = -sIn;
        } else {
          const roomPos = wMax - o.lateral, roomNeg = o.lateral + wMax;
          side = roomPos > roomNeg + 1 ? 1 : roomNeg > roomPos + 1 ? -1 : sIn; // more room, else the next corner's inside
          if (!roomBeside(o, side)) side = roomBeside(o, -side) ? -side : 0;
        }
        // on the straights, keep drafting until the pull-out point (unless very slow car ahead)
        if (side !== 0 && (nearCorner || blocker.ds < pullOut || blocker.oV < 8 || this.stuckBehind > p.patience)) {
          // don't pull out into a car that is coming past us
          const lane = laneBeside(o, side);
          const clash = s.near.some((n) => n.o !== o && n.ds > -12 && n.ds < blocker.ds + 6 && Math.abs(n.o.lateral - lane) < 2.4);
          if (!clash) {
            this.passSide = side;
            this.passStartDs = blocker.ds;
            this.passSlow = 0;
            set('pass', lane, o);
            this.log.passes++;
            return;
          }
        }
      }
      // sit in the slipstream on the straights, take the proper line near corners
      if (!nearCorner && blocker.ds < 30 && v > 20) { set('follow', clamp(o.lateral, -wMax, wMax), o); return; }
      set('line', 0, null);
      return;
    }
    // nothing ahead: back to the racing line
    if (this.mode !== 'line') set('line', 0, null);
  }

  recover(dt, { speed, v, facing, slipA, idx }) {
    const { car, track } = this;
    const inp = car.input;
    if (car.locked) { this.stuckTime = this.wrongTime = this.revT = 0; return; }
    // spinning at speed: both feet in, let it scrub off, steer along the velocity (pure pursuit already does)
    if (slipA > 0.75 && v > 6) { inp.throttle = 0; inp.brake = 1; inp.nitro = false; }
    // facing the wrong way and slow: three-point turn (reverse with opposite lock, then drive out)
    const dYaw = wrap(track.headings[idx] - car.yaw);
    if (facing < -0.1 && Math.abs(speed) < 5) this.revT += dt;
    else if (facing > 0.5) this.revT = 0;
    if (this.revT > 0.4) {
      inp.nitro = false;
      if (this.revT < 2.4 && Math.abs(dYaw) > 1.1) {
        inp.throttle = 0; inp.brake = 1; inp.steer = -Math.sign(dYaw || 1);
      } else {
        inp.brake = 0; inp.throttle = 0.6; inp.steer = Math.sign(dYaw || 1);
        if (this.revT > 4.4) this.revT = 0.41; // try again
      }
    }
    // nose against a wall / another car (throttle on, going nowhere): back off it for a second
    if (this.revT <= 0.4) {
      this.blockedT = inp.throttle > 0.3 && speed < 0.8 && (this.backT ?? 0) <= 0 ? (this.blockedT ?? 0) + dt : 0;
      if (this.blockedT > 0.8) { this.backT = 1.0; this.blockedT = 0; }
      if (this.backT > 0) {
        this.backT -= dt;
        inp.throttle = 0; inp.brake = 1; inp.nitro = false;
        inp.steer = -Math.sign(dYaw || 1);
      }
    }
    if (Math.abs(speed) < 2) this.stuckTime += dt;
    else this.stuckTime = 0;
    this.wrongTime = facing < -0.2 ? this.wrongTime + dt : 0;
    if (this.stuckTime > 5 || this.wrongTime > 6) {
      car.reset(track);
      this.stuckTime = 0;
      this.wrongTime = 0;
      this.revT = 0;
      this.mode = 'line'; this.ovrW = 0; this.target = null;
    }
  }
}
