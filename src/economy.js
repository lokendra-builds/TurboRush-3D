export const CARS = [
  {
    id: 'ox', name: 'Ox Coupe', price: 0, shape: 'coupeox', color: '#d23a1e', class: 'D', real: true,
    desc: 'Futuristic two-seat coupe with gold accents. Your starter car. Model: "Coupeox" by kolani3d (CC-BY 4.0).',
    stats: { maxSpeed: 54, accel: 16, grip: 6.4, steer: 2.15, nitro: 3.2 },
  },
  {
    id: 'volt', name: 'Volt GT', price: 8000, shape: 'c002', color: '#ff5a1f', class: 'C', real: true,
    desc: 'Smooth electric grand tourer. Instant torque. Model: "FREE Concept Car 002" by unityfan777 (CC0).',
    stats: { maxSpeed: 57, accel: 18.5, grip: 6.7, steer: 2.15, nitro: 3.6 },
  },
  {
    id: 'zenith', name: 'Zenith X', price: 12000, shape: 'futurecar', color: '#c0392b', class: 'C', real: true, paintable: false,
    desc: 'Open-wheel concept racer. Model: "Future Car" by Dennis Haupt, concept by Piotr Kupsc (CC-BY 4.0).',
    stats: { maxSpeed: 59, accel: 19, grip: 7.6, steer: 2.4, nitro: 3.4 },
  },
  {
    id: 'lumen', name: 'Lumen EV', price: 18000, shape: 'c038', color: '#f2f2f2', class: 'B', real: true,
    desc: 'Sleek white electric coupe. Model: "FREE Concept Car 038" by unityfan777 (CC0).',
    stats: { maxSpeed: 62, accel: 20.5, grip: 7.2, steer: 2.25, nitro: 3.8 },
  },
  {
    id: 'shade', name: 'Shade', price: 24000, shape: 'c040', color: '#141414', class: 'B', real: true,
    desc: 'Black sports coupe with a muscular stance. Model: "FREE Concept Car 040" by unityfan777 (CC0).',
    stats: { maxSpeed: 64, accel: 21.5, grip: 7.3, steer: 2.25, nitro: 4.0 },
  },
  {
    id: 'kestrel', name: 'Kestrel KR', price: 32000, shape: 'ktkr', color: '#e8590c', class: 'A', real: true,
    desc: 'Sharp mid-engine concept supercar. Model: "Concept Sport Car" by KTKR (CC-BY 4.0).',
    stats: { maxSpeed: 68, accel: 23, grip: 7.8, steer: 2.35, nitro: 4.0 },
  },
  {
    id: 'inferno', name: 'Inferno', price: 40000, shape: 'c039', color: '#c4161c', class: 'A', real: true,
    desc: 'Low red hypercar with dramatic curves. Model: "FREE Concept Car 039" by unityfan777 (CC0).',
    stats: { maxSpeed: 70, accel: 24, grip: 8.0, steer: 2.4, nitro: 4.2 },
  },
  {
    id: 'goblin', name: 'Goblin V12', price: 48000, shape: 'goblin', color: '#111111', class: 'S', real: true, paintable: false,
    desc: 'Fictional V12 hypercar in factory black carbon. Model: "Fictional supercar - V12 Goblin" by Olli Teittinen (CC-BY 4.0).',
    stats: { maxSpeed: 73, accel: 25, grip: 8.2, steer: 2.4, nitro: 4.3 },
  },
  {
    id: 'aurora', name: 'Aurora Concept', price: 55000, shape: 'concept', color: '#b0121b', class: 'S', real: true,
    desc: 'Fully detailed concept supercar with real interior. Model: "Car Concept" by Eric Chadwick (CC-BY 4.0).',
    stats: { maxSpeed: 74, accel: 25.5, grip: 8.4, steer: 2.5, nitro: 4.4 },
  },
];

export const UPGRADES = [
  { id: 'engine', name: 'Engine', icon: '⚙️', desc: '+5% top speed, +8% acceleration', costs: [1200, 2400, 4000, 6500, 10000] },
  { id: 'tires', name: 'Tyres', icon: '🛞', desc: '+7% grip in corners', costs: [900, 1800, 3000, 5000, 8000] },
  { id: 'handling', name: 'Handling', icon: '🎯', desc: '+5% steering response', costs: [800, 1600, 2700, 4300, 7000] },
  { id: 'nitro', name: 'Nitro', icon: '🔥', desc: '+25% tank, +6% boost', costs: [1000, 2000, 3500, 5500, 9000] },
];
export const MAX_LEVEL = 5;

export const PAINTS = ['#c81d25', '#1f6fd6', '#f5b400', '#16a05a', '#141414', '#f0f0f0', '#7a2bd6', '#ff6a00', '#00b8c8', '#8d969f', '#e5357d', '#3b2a1a'];
export const PAINT_COST = 300;

export const DIFFICULTY = {
  easy: { label: 'Easy', skill: 0.8, reward: 1.0, aiCars: ['ox', 'volt', 'zenith'], aiLevel: 0 },
  medium: { label: 'Medium', skill: 0.9, reward: 1.7, aiCars: ['lumen', 'shade', 'kestrel'], aiLevel: 2 },
  hard: { label: 'Hard', skill: 0.97, reward: 2.6, aiCars: ['inferno', 'goblin', 'aurora'], aiLevel: 4 },
};

// ---- career: one DIFFICULTY-like entry per car class × tier (career_<class>_<tier>) ----
// Race builds the AI field from DIFFICULTY[key].aiCars / aiLevel, so championships pick their grid here.
// `career: true` hides them from the quick-race difficulty picker.
export const CLASS_ORDER = ['D', 'C', 'B', 'A', 'S'];
export const classRank = (cls) => CLASS_ORDER.indexOf(cls);
/** Prize multiplier by car class: higher classes pay more so progression feels earned. */
export const CLASS_REWARD = { D: 1.0, C: 1.7, B: 2.6, A: 3.8, S: 5.5 };
const CAREER_FIELD = {
  D: { cars: ['ox', 'ox', 'ox'], level: 0 },
  C: { cars: ['volt', 'zenith', 'volt'], level: 1 },
  B: { cars: ['lumen', 'shade', 'shade'], level: 2 },
  A: { cars: ['kestrel', 'inferno', 'inferno'], level: 3 },
  S: { cars: ['goblin', 'aurora', 'aurora'], level: 4 },
};
const CAREER_TIER = {
  rookie: { label: 'Rookie', skill: 0.82, reward: 1.0, lvl: 0 },
  pro: { label: 'Pro', skill: 0.9, reward: 1.25, lvl: 1 },
  elite: { label: 'Elite', skill: 0.96, reward: 1.5, lvl: 1 },
};
for (const cls of CLASS_ORDER) {
  for (const [tier, t] of Object.entries(CAREER_TIER)) {
    const f = CAREER_FIELD[cls];
    DIFFICULTY[`career_${cls}_${tier}`] = {
      label: `${cls}-Class ${t.label}`, tierLabel: t.label, career: true, cls,
      skill: t.skill, reward: +(CLASS_REWARD[cls] * t.reward).toFixed(2),
      aiCars: f.cars, aiLevel: Math.min(MAX_LEVEL, f.level + t.lvl),
    };
  }
}

export const POSITION_REWARD = [2000, 1200, 700, 300];

export function computeStats(def, upg) {
  const s = def.stats;
  return {
    maxSpeed: s.maxSpeed * (1 + 0.05 * upg.engine),
    accel: s.accel * (1 + 0.08 * upg.engine),
    grip: s.grip * (1 + 0.07 * upg.tires),
    steer: s.steer * (1 + 0.05 * upg.handling),
    nitroCap: s.nitro * (1 + 0.25 * upg.nitro),
    nitroPower: 1 + 0.06 * upg.nitro,
  };
}

/** 0..100 bars for the garage UI, relative to a fully upgraded top car. */
export function statBars(stats) {
  const top = computeStats(CARS[CARS.length - 1], { engine: 5, tires: 5, handling: 5, nitro: 5 });
  return {
    'Top Speed': stats.maxSpeed / top.maxSpeed,
    Acceleration: stats.accel / top.accel,
    Grip: stats.grip / top.grip,
    Handling: stats.steer / top.steer,
    Nitro: (stats.nitroCap * stats.nitroPower) / (top.nitroCap * top.nitroPower),
  };
}

export const carDef = (id) => CARS.find((c) => c.id === id) ?? CARS[0];

const KEY = 'turbo-rush-save-v1';
const freshUpgrades = () => ({ engine: 0, tires: 0, handling: 0, nitro: 0 });
const defaultSave = () => ({
  money: 100000,
  startCash: 100000,
  selected: 'ox',
  cars: { ox: { upgrades: freshUpgrades(), color: '#d23a1e' } },
  giftOx: true,
  topUp2: true,
  settings: { quality: 'high', volume: 0.7 },
  stats: { races: 0, wins: 0, earned: 0 },
  last: { track: 'valley', difficulty: 'easy' },
  ...progressDefaults(),
});
// progression fields (added with career mode); merged into older saves by migrate()
const progressDefaults = () => ({
  xp: 0,
  records: {}, // trackId -> { lap, lapCar, time, timeCar, laps }
  paintTokens: 0, // free paint jobs won in championships
  discounts: {}, // class -> fraction off the next car of that class
  career: { active: null, trophies: {}, unlocked: ['d-cup'], completed: {} },
  ghosts: {}, // time trial: 'track|weather' -> best-lap ghost (see src/ghost.js)
});

/** XP needed to go from level n to n+1. */
export const xpForLevel = (n) => 400 + 200 * (n - 1);
export function levelInfo(xp) {
  let lvl = 1;
  let rest = xp;
  while (rest >= xpForLevel(lvl)) { rest -= xpForLevel(lvl); lvl++; }
  return { level: lvl, into: rest, need: xpForLevel(lvl) };
}

export class Economy {
  constructor() {
    this.data = defaultSave();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const loaded = JSON.parse(raw);
        this.data = { ...this.data, ...loaded };
        if (!loaded.startCash) this.data.startCash = 0;
        if (!loaded.giftOx) this.data.giftOx = false;
        if (!loaded.topUp2) this.data.topUp2 = false;
      }
    } catch {
      /* corrupt save: start fresh */
    }
    this.migrate();
    // older saves get the realistic Ox Coupe once
    if (!this.data.giftOx) {
      this.data.cars.ox ??= { upgrades: freshUpgrades(), color: '#d23a1e' };
      this.data.giftOx = true;
      this.save();
    }
    // cars removed from the roster (old code-built ones): fall back to an owned realistic car
    if (!CARS.some((c) => c.id === this.data.selected && this.data.cars[c.id])) {
      this.data.cars.ox ??= { upgrades: freshUpgrades(), color: '#d23a1e' };
      this.data.selected = CARS.find((c) => this.data.cars[c.id])?.id ?? 'ox';
      this.save();
    }
    // one more top-up for existing players (requested): back to at least $100,000
    if (!this.data.topUp2) {
      this.data.money = Math.max(this.data.money, 100000);
      this.data.topUp2 = true;
      this.save();
    }
    // saves from before the $100,000 starting cash get topped up once
    if (!this.data.startCash) {
      this.data.money = Math.max(this.data.money, 100000);
      this.data.startCash = 100000;
      this.save();
    }
  }

  /** Fill in fields added after the save was written (career/progression v1). Never resets existing data. */
  migrate() {
    const d = this.data;
    const def = progressDefaults();
    for (const k of Object.keys(def)) {
      if (d[k] == null || typeof d[k] !== typeof def[k]) d[k] = def[k];
    }
    d.stats = { races: 0, wins: 0, earned: 0, ...(d.stats || {}) };
    d.settings = { quality: 'high', volume: 0.7, ...(d.settings || {}) };
    const c = d.career;
    c.trophies ??= {};
    c.completed ??= {};
    if (!Array.isArray(c.unlocked)) c.unlocked = ['d-cup'];
    if (!c.unlocked.includes('d-cup')) c.unlocked.unshift('d-cup');
    if (c.active && typeof c.active !== 'object') c.active = null;
    if (!this.data.progressV1) {
      this.data.progressV1 = true;
      this.save();
    }
  }

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.data));
  }

  get money() {
    return this.data.money;
  }

  owns(id) {
    return !!this.data.cars[id];
  }

  carState(id) {
    return this.data.cars[id];
  }

  selected() {
    const def = carDef(this.data.selected);
    const state = this.data.cars[def.id];
    return { def, state, stats: computeStats(def, state.upgrades) };
  }

  select(id) {
    if (!this.owns(id)) return false;
    this.data.selected = id;
    this.save();
    return true;
  }

  spend(amount) {
    if (this.data.money < amount) return false;
    this.data.money -= amount;
    return true;
  }

  /** Price after any championship discount for this car's class. */
  priceOf(id) {
    const def = carDef(id);
    const off = this.data.discounts?.[def.class] ?? 0;
    return Math.round((def.price * (1 - off)) / 10) * 10;
  }

  buyCar(id) {
    const def = carDef(id);
    if (this.owns(id)) return { ok: false, msg: 'Already owned' };
    if (!this.spend(this.priceOf(id))) return { ok: false, msg: 'Not enough money' };
    if (this.data.discounts?.[def.class] && def.price > 0) delete this.data.discounts[def.class]; // one-time coupon
    this.data.cars[id] = { upgrades: freshUpgrades(), color: def.color };
    this.data.selected = id;
    this.save();
    return { ok: true, msg: `${def.name} purchased!` };
  }

  upgrade(carId, upgId) {
    const st = this.data.cars[carId];
    const u = UPGRADES.find((x) => x.id === upgId);
    const lvl = st.upgrades[upgId];
    if (lvl >= MAX_LEVEL) return { ok: false, msg: 'Max level' };
    if (!this.spend(u.costs[lvl])) return { ok: false, msg: 'Not enough money' };
    st.upgrades[upgId] = lvl + 1;
    this.save();
    return { ok: true, msg: `${u.name} upgraded to level ${lvl + 1}` };
  }

  paint(carId, color) {
    const st = this.data.cars[carId];
    if (st.color === color) return { ok: false, msg: 'Already this colour' };
    if (this.data.paintTokens > 0) {
      this.data.paintTokens -= 1;
      st.color = color;
      this.save();
      return { ok: true, msg: 'Free paint job applied' };
    }
    if (!this.spend(PAINT_COST)) return { ok: false, msg: 'Not enough money' };
    st.color = color;
    this.save();
    return { ok: true, msg: 'New paint applied' };
  }

  /** Called after a race. Returns breakdown shown on the results screen. */
  award(position, track, difficultyId, bestLapBonus) {
    const d = DIFFICULTY[difficultyId];
    const base = POSITION_REWARD[position - 1] ?? 0;
    const prize = Math.round((base * d.reward * track.reward) / 10) * 10;
    const bonus = bestLapBonus ? Math.round((250 * d.reward) / 10) * 10 : 0;
    const total = prize + bonus;
    this.data.money += total;
    this.data.stats.races += 1;
    if (position === 1) this.data.stats.wins += 1;
    this.data.stats.earned += total;
    this.save();
    return { prize, bonus, total };
  }

  /** XP for a finished race: more for better positions and higher classes. Returns level-up info. */
  addXp(position, difficultyId) {
    const d = DIFFICULTY[difficultyId] ?? DIFFICULTY.easy;
    const gain = Math.round((60 + ([140, 90, 50, 20][position - 1] ?? 20)) * Math.max(1, d.reward ** 0.5));
    return this.gainXp(gain);
  }

  /** Add XP; each level-up pays $1,000 × new level. */
  gainXp(gain) {
    const before = levelInfo(this.data.xp).level;
    this.data.xp += gain;
    const after = levelInfo(this.data.xp).level;
    let bonus = 0;
    for (let l = before + 1; l <= after; l++) bonus += 1000 * l;
    this.data.money += bonus;
    this.save();
    return { gain, levelUp: after > before ? after : 0, bonus };
  }

  /** Store best lap / best race time per track. Returns which records were broken. */
  record(trackId, res, carName, laps, defaultLaps) {
    const r = (this.data.records[trackId] ??= {});
    const out = { lap: false, time: false };
    if (res.bestLap != null && (r.lap == null || res.bestLap < r.lap)) { r.lap = res.bestLap; r.lapCar = carName; out.lap = true; }
    if (laps === defaultLaps && res.time != null && (r.time == null || res.time < r.time)) { r.time = res.time; r.timeCar = carName; out.time = true; }
    this.save();
    return out;
  }
}
