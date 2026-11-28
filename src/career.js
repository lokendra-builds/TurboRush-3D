// Career mode: championships per car class, points tables, prizes and unlocks.
// Pure game logic + save state (economy.data.career); the UI lives in main.js.
import { TRACKS } from './track.js';
import { CARS, CLASS_ORDER, classRank, carDef, DIFFICULTY } from './economy.js';

export const POINTS = [25, 18, 15, 12];
export const PODIUM_NAMES = ['1st', '2nd', '3rd', '4th'];

/**
 * Each event lists preferred track ids; missing ids fall back to an unused track from TRACKS
 * (more tracks get added over time, so nothing here is hard-wired to the current list).
 * tier → DIFFICULTY[`career_${class}_${tier}`] (AI field + skill + prize multiplier).
 */
export const CHAMPIONSHIPS = [
  {
    id: 'd-cup', name: 'D CUP', cls: 'D', desc: 'Grassroots racing in entry-level coupes. Learn the lines, beat the locals.',
    events: [
      { tracks: ['valley'], laps: 2, tier: 'rookie' },
      { tracks: ['canyon'], laps: 2, tier: 'rookie' },
      { tracks: ['forest'], laps: 2, tier: 'pro' },
      { tracks: ['valley'], laps: 3, tier: 'pro', weather: 'rain' },
    ],
    prize: [12000, 7000, 4000],
    rewards: { unlock: 'c-cup', paintTokens: 2 },
  },
  {
    id: 'c-cup', name: 'C CUP', cls: 'C', desc: 'Quicker grand tourers and open-wheel concepts. Mistakes cost more.',
    events: [
      { tracks: ['canyon'], laps: 2, tier: 'rookie' },
      { tracks: ['valley'], laps: 3, tier: 'pro', weather: 'rain' },
      { tracks: ['forest'], laps: 2, tier: 'pro' },
      { tracks: ['canyon'], laps: 3, tier: 'elite' },
    ],
    prize: [22000, 13000, 7000],
    rewards: { unlock: 'b-series', discount: { cls: 'B', off: 0.15 } },
  },
  {
    id: 'b-series', name: 'B SERIES', cls: 'B', desc: 'Sports coupes with real pace. The field gets serious.',
    events: [
      { tracks: ['forest'], laps: 2, tier: 'pro' },
      { tracks: ['valley'], laps: 3, tier: 'pro' },
      { tracks: ['canyon'], laps: 3, tier: 'elite', weather: 'rain' },
      { tracks: ['forest'], laps: 3, tier: 'elite' },
    ],
    prize: [38000, 22000, 12000],
    rewards: { unlock: 'a-masters', discount: { cls: 'A', off: 0.2 }, paintTokens: 2 },
  },
  {
    id: 'a-masters', name: 'A MASTERS', cls: 'A', desc: 'Mid-engine supercars and the drivers who tame them.',
    events: [
      { tracks: ['canyon'], laps: 3, tier: 'pro' },
      { tracks: ['forest'], laps: 3, tier: 'elite', weather: 'rain' },
      { tracks: ['valley'], laps: 3, tier: 'elite' },
      { tracks: ['canyon'], laps: 4, tier: 'elite' },
    ],
    prize: [60000, 35000, 20000],
    rewards: { unlock: 's-legends', discount: { cls: 'S', off: 0.25 } },
  },
  {
    id: 's-legends', name: 'S LEGENDS', cls: 'S', desc: 'Hypercars only. Win this and your name goes on the wall.',
    events: [
      { tracks: ['valley'], laps: 3, tier: 'elite' },
      { tracks: ['forest'], laps: 3, tier: 'elite' },
      { tracks: ['canyon'], laps: 3, tier: 'elite', weather: 'rain' },
      { tracks: ['valley'], laps: 4, tier: 'elite' },
    ],
    prize: [100000, 60000, 35000],
    rewards: { paintTokens: 5, title: 'LEGEND' },
  },
];

export const champDef = (id) => CHAMPIONSHIPS.find((c) => c.id === id);
export const eventDifficulty = (ch, ev) => `career_${ch.cls}_${ev.tier}`;

/** Resolve each event's track id against the live TRACKS list, preferring variety. */
export function resolveTracks(ch) {
  const ids = TRACKS.map((t) => t.id);
  const used = new Set();
  return ch.events.map((ev, i) => {
    let id = ev.tracks.find((t) => ids.includes(t) && !used.has(t)) ?? ev.tracks.find((t) => ids.includes(t));
    if (!id || (used.has(id) && used.size < ids.length)) id = ids.find((t) => !used.has(t)) ?? id ?? ids[i % ids.length];
    used.add(id);
    return id;
  });
}
const trackById = (id) => TRACKS.find((t) => t.id === id) ?? TRACKS[0];

export function rewardText(r) {
  const out = [];
  if (r.unlock) out.push(`Unlocks ${champDef(r.unlock).name}`);
  if (r.discount) out.push(`${Math.round(r.discount.off * 100)}% off a ${r.discount.cls}-class car`);
  if (r.paintTokens) out.push(`${r.paintTokens} free paint jobs`);
  if (r.title) out.push(`"${r.title}" driver title`);
  return out;
}

export class Career {
  constructor(economy) {
    this.economy = economy;
  }

  get data() {
    return this.economy.data.career;
  }

  get active() {
    return this.data.active;
  }

  /** Owned cars allowed in a championship: its class or lower, best first. */
  eligibleCars(ch) {
    return CARS.filter((c) => this.economy.owns(c.id) && classRank(c.class) <= classRank(ch.cls))
      .sort((a, b) => classRank(b.class) - classRank(a.class) || b.price - a.price);
  }

  status(ch) {
    const idx = CHAMPIONSHIPS.indexOf(ch);
    const unlocked = this.data.unlocked.includes(ch.id);
    const eligible = this.eligibleCars(ch);
    const hasClassCar = eligible.some((c) => c.class === ch.cls);
    let lock = null;
    if (!unlocked) lock = `Finish ${CHAMPIONSHIPS[idx - 1]?.name ?? 'the previous cup'} on the podium`;
    else if (!eligible.length) lock = `Needs a ${ch.cls}-class car or lower`;
    const active = this.active?.id === ch.id;
    return { unlocked, lock, eligible, hasClassCar, active, trophy: this.data.trophies[ch.id] ?? 0, completed: this.data.completed[ch.id] ?? 0 };
  }

  /** Start (or restart) a championship with the given car. Replaces any other active championship. */
  start(id, carId) {
    const ch = champDef(id);
    const st = this.status(ch);
    if (st.lock) return { ok: false, msg: st.lock };
    const car = st.eligible.find((c) => c.id === carId) ?? st.eligible[0];
    this.data.active = { id, event: 0, car: car.id, tracks: resolveTracks(ch), results: [], table: {} };
    this.economy.save();
    return { ok: true };
  }

  abandon() {
    this.data.active = null;
    this.economy.save();
  }

  setCar(carId) {
    if (!this.active) return;
    const ch = champDef(this.active.id);
    if (this.eligibleCars(ch).some((c) => c.id === carId)) { this.active.car = carId; this.economy.save(); }
  }

  /** Race config for the next event of the active championship (for main.js startRace). */
  nextEvent() {
    const a = this.active;
    if (!a) return null;
    const ch = champDef(a.id);
    if (a.event >= ch.events.length) return null;
    const ev = ch.events[a.event];
    // a track removed since the championship started: re-resolve
    if (!TRACKS.some((t) => t.id === a.tracks[a.event])) a.tracks = resolveTracks(ch);
    return {
      track: a.tracks[a.event], laps: ev.laps, difficulty: eventDifficulty(ch, ev), weather: ev.weather ?? 'clear',
      career: { id: ch.id, event: a.event }, car: a.car,
    };
  }

  /** Events of a championship with resolved tracks (for the UI). */
  events(ch) {
    const tracks = this.active?.id === ch.id ? this.active.tracks : resolveTracks(ch);
    return ch.events.map((ev, i) => ({ ...ev, track: trackById(tracks[i]), diff: DIFFICULTY[eventDifficulty(ch, ev)] }));
  }

  /** Record a finished career race. Returns points per driver for this event. */
  recordResult(res) {
    const a = this.active;
    if (!a) return null;
    const ev = { order: [], points: {} };
    res.standings.forEach((s, i) => {
      const name = s.isPlayer ? 'YOU' : s.name;
      const pts = POINTS[i] ?? 0;
      ev.order.push(name);
      ev.points[name] = pts;
      const row = (a.table[name] ??= { pts: 0, wins: 0, best: 9, isPlayer: s.isPlayer, color: s.color });
      row.pts += pts;
      row.color = s.isPlayer ? row.color : s.color;
      if (i === 0) row.wins++;
      row.best = Math.min(row.best, i + 1);
    });
    a.table.YOU.color = this.economy.carState(a.car)?.color ?? a.table.YOU.color;
    a.results.push(ev);
    a.event += 1;
    this.economy.save();
    return { points: ev.points.YOU, ev };
  }

  /** Championship table sorted by points (ties: wins, then best finish). */
  standings() {
    const a = this.active;
    if (!a) return [];
    return Object.entries(a.table)
      .map(([name, r]) => ({ name, ...r, perEvent: a.results.map((e) => e.points[name] ?? 0) }))
      .sort((x, y) => y.pts - x.pts || y.wins - x.wins || x.best - y.best || (x.isPlayer ? -1 : 1));
  }

  isFinished() {
    const a = this.active;
    return !!a && a.event >= champDef(a.id).events.length;
  }

  /** Pay out the final prize, apply unlocks and close the championship. */
  finish() {
    const a = this.active;
    if (!a || !this.isFinished()) return null;
    const ch = champDef(a.id);
    const table = this.standings();
    const position = table.findIndex((r) => r.isPlayer) + 1;
    const e = this.economy;
    const d = e.data;
    const prize = ch.prize[position - 1] ?? 0;
    const unlocks = [];
    d.money += prize;
    d.stats.earned += prize;
    d.career.completed[ch.id] = (d.career.completed[ch.id] ?? 0) + 1;
    const prevTrophy = d.career.trophies[ch.id] ?? 0;
    if (position <= 3) {
      if (!prevTrophy || position < prevTrophy) d.career.trophies[ch.id] = position;
      const r = ch.rewards;
      const firstPodium = !prevTrophy;
      if (r.unlock && !d.career.unlocked.includes(r.unlock)) { d.career.unlocked.push(r.unlock); unlocks.push(`${champDef(r.unlock).name} unlocked`); }
      // one-off bonuses only on the first podium of this championship
      if (firstPodium) {
        if (r.discount) {
          d.discounts[r.discount.cls] = Math.max(d.discounts[r.discount.cls] ?? 0, r.discount.off);
          unlocks.push(`${Math.round(r.discount.off * 100)}% discount on your next ${r.discount.cls}-class car`);
        }
        if (r.paintTokens) { d.paintTokens += r.paintTokens; unlocks.push(`${r.paintTokens} free paint jobs`); }
        if (r.title) { d.title = r.title; unlocks.push(`Driver title: ${r.title}`); }
      }
    }
    const xp = Math.round([600, 400, 250, 100][position - 1] * (1 + classRank(ch.cls) * 0.5));
    e.data.career.active = null;
    const lv = e.gainXp(xp); // saves
    return { ch, position, prize, unlocks, table, xp, levelUp: lv.levelUp, levelBonus: lv.bonus };
  }
}

export { CLASS_ORDER, carDef };
