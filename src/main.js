import * as THREE_DEBUG from 'three';
import { Graphics, QUALITY_PRESETS } from './graphics.js';
import { Showroom } from './garage.js';
import { Race } from './race.js';
import { HUD, fmtTime } from './hud.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { TRACKS } from './track.js';
import { loadAssets, CREDITS, ensureModels, ensureHdri, assets, setSkyDetail } from './assets.js';
import { Economy, CARS, UPGRADES, PAINTS, PAINT_COST, MAX_LEVEL, DIFFICULTY, POSITION_REWARD, computeStats, statBars, carDef, levelInfo, CLASS_REWARD } from './economy.js';
import { Career, CHAMPIONSHIPS, POINTS, PODIUM_NAMES, champDef, rewardText } from './career.js';
import { TimeTrial, ghostShape, ghostKey, PB_REWARD } from './ghost.js';
import { setupReplay } from './replay.js';
import { Damage } from './damage.js';

const $ = (id) => document.getElementById(id);
const economy = new Economy();
const career = new Career(economy);
const graphics = new Graphics($('canvas-wrap'), economy.data.settings.quality);
setSkyDetail(graphics.quality);
const showroom = new Showroom(graphics);
const input = new Input();
const sound = new Sound(economy.data.settings.volume);
sound.musicVolume = economy.data.settings.music ?? 0.5;
Damage.enabled = economy.data.settings.damage !== false;
// browsers only allow audio after a user gesture: start the music on the first click/key
const firstGesture = () => { sound.unlock(); sound.startMusic(); };
window.addEventListener('pointerdown', firstGesture, { once: true });
window.addEventListener('keydown', firstGesture, { once: true });
const hud = new HUD();

const app = {
  state: 'menu', // menu | garage | select | settings | race | paused | results | replay | photo
  race: null,
  viewing: economy.data.selected,
  track: economy.data.last.track,
  difficulty: DIFFICULTY[economy.data.last.difficulty] && !DIFFICULTY[economy.data.last.difficulty].career ? economy.data.last.difficulty : 'easy',
  weather: economy.data.last.weather === 'rain' ? 'rain' : 'clear',
  raceCfg: null, // config of the current/last race: { track, difficulty, weather, laps?, career? }
  champView: null, // championship selected on the career screen
};

// ---------------------------------------------------------------- helpers
let toastTimer = 0;
function toast(msg, kind = '') {
  const t = $('toast');
  t.textContent = msg;
  t.className = `show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 1800);
}

input.onPad = () => toast('🎮 Controller connected — RT gas · LT brake · A drift · X nitro · Y camera');

function refreshMoney(bump = false) {
  document.querySelectorAll('.money').forEach((el) => { el.textContent = economy.money.toLocaleString('en-US'); });
  if (bump) document.querySelectorAll('.money-chip').forEach((c) => { c.classList.remove('bump'); void c.offsetWidth; c.classList.add('bump'); });
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === `screen-${id}`));
  requestAnimationFrame(() => focusPrimary());
}

function go(screen, fromUser = true, opts = {}) {
  if (fromUser) {
    sound.unlock();
    sound.startMusic();
    sound.click();
  }
  if (['menu', 'garage', 'select', 'settings', 'credits', 'career', 'records'].includes(screen) && app.race) endRace();
  app.state = screen;
  showScreen(screen);
  refreshMoney();
  if (['menu', 'garage', 'career'].includes(screen)) app.twoPlayer = false; // 2P mode: from its menu entry to the race
  if (screen === 'p2car') renderP2Car();
  if (screen === 'menu') {
    const sel = economy.selected();
    ensureModels([sel.def.shape]).then(() => { if (app.state === 'menu') showroom.setCar(sel.def.shape, sel.state.color); });
    showroom.setFraming(0.18);
    const s = economy.data.stats;
    $('career-stats').textContent = `Races ${s.races} · Wins ${s.wins} · Earned $${s.earned.toLocaleString('en-US')}`;
    $('driver-lv').innerHTML = driverChip();
  }
  if (screen === 'career') renderCareer();
  if (screen === 'records') renderRecords();
  if (screen === 'garage') {
    app.viewing = economy.data.selected;
    showroom.setFraming(0);
    renderGarage();
  }
  if (screen === 'select') { app.tt = !!opts.tt; showroom.setFraming(0); renderSelect(); }
  if (screen === 'settings') renderSettings();
  if (screen === 'credits') {
    $('credits-list').innerHTML = CREDITS.map((c) => `<div class="credit"><b>${c.what}</b><span>${c.who}${c.license ? ` · <i>${c.license}</i>` : ''}</span>${c.url ? `<a href="${c.url}" target="_blank" rel="noopener">${c.url.replace(/^https:\/\//, '')}</a>` : ''}</div>`).join('');
  }
}

document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go, true, { tt: b.dataset.mode === 'tt' })));

// ---------------------------------------------------------------- garage
function renderGarage() {
  const id = app.viewing;
  const def = carDef(id);
  const owned = economy.owns(id);
  const state = economy.carState(id);
  const upg = owned ? state.upgrades : { engine: 0, tires: 0, handling: 0, nitro: 0 };
  const color = owned ? state.color : def.color;
  ensureModels([def.shape]).then(() => { if (app.viewing === id && app.state === 'garage') showroom.setCar(def.shape, color); });

  $('car-list').innerHTML = CARS.map((c) => {
    const own = economy.owns(c.id);
    const sel = economy.data.selected === c.id;
    const col = own ? economy.carState(c.id).color : c.color;
    const st = sel ? '<span class="st own">● SELECTED</span>' : own ? '<span class="st own">OWNED</span>' : `<span class="st lock">${priceHtml(c.id)}</span>`;
    return `<div class="car-item ${c.id === id ? 'viewing' : ''}" data-car="${c.id}" tabindex="0">
      <div class="sw" style="background:${col}"></div><div class="grow"><div class="nm">${c.name}</div>${st}</div>${c.real ? '<span class="real">REAL</span>' : ''}<span class="cls cls-${c.class}">${c.class}</span></div>`;
  }).join('');
  document.querySelectorAll('.car-item').forEach((el) => el.addEventListener('click', () => {
    app.viewing = el.dataset.car;
    sound.click();
    renderGarage();
  }));

  $('g-name').innerHTML = `${def.name} <span class="cls cls-${def.class}">${def.class}</span>`;
  $('g-desc').textContent = def.desc;
  const bars = statBars(computeStats(def, upg));
  $('g-stats').innerHTML = Object.entries(bars).map(([k, v]) => `
    <div class="stat"><div class="lbl"><span>${k}</span><span>${Math.round(v * 100)}</span></div>
    <div class="bar"><div style="width:${Math.round(v * 100)}%"></div></div></div>`).join('');

  $('g-owned').style.display = owned ? '' : 'none';
  if (owned) {
    $('g-upgrades').innerHTML = UPGRADES.map((u) => {
      const lvl = upg[u.id];
      const maxed = lvl >= MAX_LEVEL;
      const cost = maxed ? 0 : u.costs[lvl];
      const pips = Array.from({ length: MAX_LEVEL }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
      return `<div class="upg"><div class="ico">${u.icon}</div>
        <div class="info"><div class="t">${u.name}</div><div class="d">${u.desc}</div><div class="pips">${pips}</div></div>
        <button class="btn ${maxed ? '' : 'primary'}" data-upg="${u.id}" ${maxed || economy.money < cost ? 'disabled' : ''}>${maxed ? 'MAX' : `$${cost.toLocaleString('en-US')}`}</button></div>`;
    }).join('');
    document.querySelectorAll('[data-upg]').forEach((b) => b.addEventListener('click', () => {
      const r = economy.upgrade(id, b.dataset.upg);
      if (r.ok) sound.cash();
      toast(r.msg, r.ok ? 'ok' : 'err');
      refreshMoney(r.ok);
      renderGarage();
    }));
    $('g-paints').previousElementSibling.style.display = def.paintable === false ? 'none' : '';
    $('g-paints').previousElementSibling.innerHTML = `PAINT <small class="muted">${economy.data.paintTokens > 0 ? `<b class="free">${economy.data.paintTokens} FREE</b>` : `$${PAINT_COST}`}</small>`;
    $('g-paints').style.display = def.paintable === false ? 'none' : '';
    $('g-paints').innerHTML = PAINTS.map((p) => `<button style="background:${p}" class="${p === state.color ? 'cur' : ''}" data-paint="${p}" title="$${PAINT_COST}"></button>`).join('');
    document.querySelectorAll('[data-paint]').forEach((b) => b.addEventListener('click', () => {
      const r = economy.paint(id, b.dataset.paint);
      if (r.ok) sound.cash();
      toast(r.msg, r.ok ? 'ok' : 'err');
      refreshMoney(r.ok);
      renderGarage();
    }));
  }

  const act = $('g-action');
  if (!owned) {
    act.innerHTML = `<button class="btn primary" id="g-buy" ${economy.money < economy.priceOf(id) ? 'disabled' : ''}>BUY ${priceHtml(id)}</button>`;
    $('g-buy').addEventListener('click', () => {
      const r = economy.buyCar(id);
      if (r.ok) sound.cash();
      toast(r.msg, r.ok ? 'ok' : 'err');
      refreshMoney(r.ok);
      renderGarage();
    });
  } else if (economy.data.selected !== id) {
    act.innerHTML = '<button class="btn primary" id="g-select">SELECT CAR</button>';
    $('g-select').addEventListener('click', () => {
      economy.select(id);
      toast(`${def.name} selected`, 'ok');
      renderGarage();
    });
  } else {
    act.innerHTML = '<button class="btn primary" id="g-race">▶ RACE</button>';
    $('g-race').addEventListener('click', () => go('select'));
  }
}

function priceHtml(id) {
  const def = carDef(id);
  const p = economy.priceOf(id);
  return p < def.price ? `<s>$${def.price.toLocaleString('en-US')}</s> $${p.toLocaleString('en-US')}` : `$${def.price.toLocaleString('en-US')}`;
}

// ---------------------------------------------------------------- race select
function drawTrackThumb(canvas, def) {
  const ctx = canvas.getContext('2d');
  const W = (canvas.width = 400);
  const H = (canvas.height = 120);
  const xs = def.points.map((p) => p[0]);
  const zs = def.points.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const s = Math.min((W - 30) / (maxX - minX), (H - 24) / (maxZ - minZ));
  const ox = (W - (maxX - minX) * s) / 2;
  const oz = (H - (maxZ - minZ) * s) / 2;
  ctx.beginPath();
  // smooth closed curve through the points
  const pts = def.points.map(([x, z]) => [ox + (x - minX) * s, oz + (z - minZ) * s]);
  const n = pts.length;
  ctx.moveTo((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2);
  for (let i = 1; i <= n; i++) {
    const p = pts[i % n];
    const q = pts[(i + 1) % n];
    ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
  }
  ctx.strokeStyle = def.ground === 'sand' ? '#ffae5c' : def.type === 'offroad' ? '#d9a066' : '#7cf0a0';
  ctx.lineWidth = 4;
  ctx.shadowColor = ctx.strokeStyle;
  ctx.shadowBlur = 10;
  ctx.stroke();
}

const WEATHER = { clear: '☀ CLEAR', rain: '🌧 RAIN' };
const TRACK_TYPES = { all: 'ALL', circuit: '🏁 CIRCUIT', offroad: '🌲 OFF-ROAD' };
function renderSelect() {
  app.trackType ??= 'all';
  $('track-filter').innerHTML = Object.entries(TRACK_TYPES).map(([k, l]) =>
    `<button class="btn small ${app.trackType === k ? 'sel' : ''}" data-ttype="${k}">${l}</button>`).join('');
  document.querySelectorAll('[data-ttype]').forEach((b) => b.addEventListener('click', () => {
    app.trackType = b.dataset.ttype;
    const visible = TRACKS.filter((t) => app.trackType === 'all' || t.type === app.trackType);
    if (!visible.some((t) => t.id === app.track)) app.track = visible[0].id;
    sound.click();
    renderSelect();
  }));
  const shown = TRACKS.filter((t) => app.trackType === 'all' || t.type === app.trackType);
  $('track-list').innerHTML = shown.map((t) => `
    <div class="track-card panel ${t.id === app.track ? 'sel' : ''}" data-track="${t.id}" tabindex="0">
      <canvas></canvas><h4>${t.name} <span class="ttype ${t.type}">${t.type === 'offroad' ? 'OFF-ROAD' : 'CIRCUIT'}</span></h4><p>${t.desc}</p>
      <span class="tag">${t.laps} laps · prize ×${t.reward}</span></div>`).join('');
  document.querySelectorAll('.track-card').forEach((el) => {
    drawTrackThumb(el.querySelector('canvas'), TRACKS.find((t) => t.id === el.dataset.track));
    el.addEventListener('click', () => { app.track = el.dataset.track; sound.click(); renderSelect(); });
  });
  if (!DIFFICULTY[app.difficulty] || DIFFICULTY[app.difficulty].career) app.difficulty = 'easy';
  if (!TRACKS.some((t) => t.id === app.track)) app.track = TRACKS[0].id;
  $('weather-list').innerHTML = Object.entries(WEATHER).map(([k, l]) =>
    `<button class="btn ${k === app.weather ? 'sel' : ''}" data-weather="${k}">${l}</button>`).join('');
  document.querySelectorAll('[data-weather]').forEach((b) => b.addEventListener('click', () => { app.weather = b.dataset.weather; sound.click(); renderSelect(); }));
  $('diff-list').innerHTML = Object.entries(DIFFICULTY).filter(([, d]) => !d.career).map(([k, d]) =>
    `<button class="btn ${k === app.difficulty ? 'sel' : ''}" data-diff="${k}">${d.label.toUpperCase()} ×${d.reward}</button>`).join('');
  document.querySelectorAll('[data-diff]').forEach((b) => b.addEventListener('click', () => { app.difficulty = b.dataset.diff; sound.click(); renderSelect(); }));
  const t = TRACKS.find((x) => x.id === app.track);
  const mult = t.reward * DIFFICULTY[app.difficulty].reward;
  const prize = (p) => `$${(Math.round((POSITION_REWARD[p] * mult) / 10) * 10).toLocaleString('en-US')}`;
  // time trial reuses this screen: no difficulty, PB prize instead of positions
  $('diff-list').style.display = $('diff-list').previousElementSibling.style.display = app.tt ? 'none' : '';
  $('btn-start').textContent = app.tt ? 'START TIME TRIAL' : app.twoPlayer ? 'NEXT: CHOOSE CARS ▶' : 'START RACE';
  if (app.tt) {
    const pb = economy.data.ghosts?.[ghostKey(app.track, app.weather)];
    $('prize-preview').innerHTML = `Solo · unlimited laps · ghost of your best lap · new PB <b>$${PB_REWARD}</b>${pb ? ` · PB <b>${fmtTime(pb.t)}</b>` : ''}`;
    return;
  }
  if (app.twoPlayer) { $('prize-preview').innerHTML = '👥 2-player split-screen · no prize money'; return; }
  $('prize-preview').innerHTML = `Prize: 1st <b>${prize(0)}</b> · 2nd <b>${prize(1)}</b> · 3rd <b>${prize(2)}</b> · 4th <b>${prize(3)}</b>`;
}

$('btn-start').addEventListener('click', () => (app.twoPlayer ? go('p2car') : startRace()));

// ---------------------------------------------------------------- race lifecycle
/** Start a race. cfg = { track, difficulty, weather, laps?, career? }; without cfg: the quick-race selection,
 *  with cfg === 'again': the same config as the last race. */
function startRace(cfg) {
  sound.unlock();
  sound.click();
  if (cfg === 'again') cfg = app.raceCfg;
  if (!cfg || cfg instanceof Event) cfg = { track: app.track, difficulty: app.difficulty, weather: app.weather, mode: app.tt ? 'timetrial' : undefined };
  app.raceCfg = cfg;
  if (!cfg.career) {
    economy.data.last = { track: cfg.track, difficulty: cfg.difficulty, weather: cfg.weather };
    economy.save();
  }
  showScreen('none');
  $('loading').classList.remove('hidden');
  showroom.deactivate();
  // load any realistic models this race needs, then let the loading screen paint before the heavy build
  const tt = cfg.mode === 'timetrial';
  const tp = cfg.twoPlayer ? twoPlayerSetup(cfg.twoPlayer) : null;
  const shapes = [economy.selected().def.shape, ...(tp ? [tp.p1.def.shape, tp.split.p2.def.shape] : []), ...(tt ? [ghostShape(economy, cfg.track, cfg.weather)].filter(Boolean) : DIFFICULTY[cfg.difficulty].aiCars.map((id) => carDef(id).shape))];
  const baseDef = TRACKS.find((t) => t.id === cfg.track) ?? TRACKS[0];
  const hdri = baseDef.atmosphere?.hdri;
  Promise.all([ensureModels(shapes), ensureHdri(hdri), cfg.weather === 'rain' ? ensureHdri('overcast') : null]).then(() => setTimeout(() => {
    if (app.race) app.race.dispose();
    // career events may run a different lap count: shallow copy so the shared track def stays untouched
    const trackDef = cfg.laps && cfg.laps !== baseDef.laps ? { ...baseDef, laps: cfg.laps } : baseDef;
    // replay and photo mode drive a single camera: not offered in split-screen
    $('btn-res-replay').style.display = $('btn-photo').style.display = tp ? 'none' : '';
    app.race = new Race({
      graphics, trackDef, difficulty: cfg.difficulty, player: tp?.p1 ?? economy.selected(), input, sound, hud, weather: cfg.weather ?? 'clear', split: tp?.split,
      onFinish: (res) => showResults(res, trackDef, cfg), mode: cfg.mode,
    });
    if (tt) {
      const sel = economy.selected();
      app.race.tt = new TimeTrial(app.race, {
        economy, trackId: trackDef.id, weather: cfg.weather ?? 'clear', carName: sel.def.name, shape: sel.def.shape, toast,
        onPb: () => { toast(`New personal best! +$${PB_REWARD}`, 'ok'); refreshMoney(true); },
      });
    }
    app.state = 'race';
    sound.duck(true);
    $('loading').classList.add('hidden');
  }, 30));
}

function endRace() {
  if (!app.race) return;
  app.race.dispose();
  app.race = null;
  sound.duck(false);
  hud.hide();
  showroom.activate();
}

function pause(on) {
  if (!app.race) return;
  if (on && app.state === 'race') {
    app.state = 'paused';
    app.race.paused = true;
    sound.stopEngine();
    showScreen('pause');
  } else if (!on && app.state === 'paused') {
    app.state = 'race';
    app.race.paused = false;
    sound.startEngine();
    showScreen('none');
  }
}

$('btn-pause').addEventListener('click', () => pause(true));
$('btn-resume').addEventListener('click', () => pause(false));
$('btn-restart').addEventListener('click', () => startRace('again'));
$('btn-quit').addEventListener('click', () => go('menu'));

function showResults(res, trackDef, cfg = app.raceCfg) {
  if (cfg.twoPlayer) { showResults2p(res, trackDef, cfg); return; }
  const reward = economy.award(res.position, trackDef, cfg.difficulty, res.fastestLap);
  const xp = economy.addXp(res.position, cfg.difficulty);
  const rec = economy.record(trackDef.id, res, economy.selected().def.name, trackDef.laps, (TRACKS.find((t) => t.id === trackDef.id) ?? trackDef).laps);
  const champ = cfg.career ? career.recordResult(res) : null;
  app.state = 'results';
  hud.hide();
  sound.cash();
  const ord = PODIUM_NAMES[res.position - 1] ?? `${res.position}th`;
  $('res-trophy').innerHTML = res.position <= 3 ? trophySvg(res.position) : '';
  $('res-pos').textContent = ord;
  $('res-pos').className = `res-pos ${['win', 'p2', 'p3'][res.position - 1] ?? ''}`;
  const ch = cfg.career ? champDef(cfg.career.id) : null;
  $('res-track').textContent = `${ch ? `${ch.name} · Event ${cfg.career.event + 1}/${ch.events.length} · ` : ''}${trackDef.name} · ${DIFFICULTY[cfg.difficulty].label}${cfg.weather === 'rain' ? ' · Rain' : ''}`;
  $('res-time').textContent = fmtTime(res.time);
  $('res-best').textContent = fmtTime(res.bestLap) + (res.fastestLap ? ' ⚡' : '');
  $('res-standings').innerHTML = res.standings.map((s, i) => `
    <div class="r ${s.isPlayer ? 'me' : ''}"><span class="p">${i + 1}</span><span class="sw" style="background:${s.color}"></span>
    <span class="n">${s.name}</span><span>${s.time != null ? fmtTime(s.time) : 'racing…'}</span></div>`).join('');
  $('res-reward').innerHTML = `Prize $${reward.prize.toLocaleString('en-US')}${reward.bonus ? ` + fastest lap bonus $${reward.bonus.toLocaleString('en-US')}` : ''}
    <span class="total">+$${reward.total.toLocaleString('en-US')}</span>`;
  const extra = [];
  if (champ) extra.push(`<span class="pts">+${champ.points} PTS</span>`);
  extra.push(`<span class="xp">+${xp.gain} XP</span>`);
  if (rec.lap) extra.push('<span class="rec">⏱ NEW LAP RECORD</span>');
  else if (rec.time) extra.push('<span class="rec">⏱ NEW TRACK RECORD</span>');
  $('res-extra').innerHTML = extra.join('');
  if (xp.levelUp) setTimeout(() => toast(`DRIVER LEVEL ${xp.levelUp}! +$${xp.bonus.toLocaleString('en-US')}`, 'ok'), 400);
  $('btn-res-champ').classList.toggle('hidden', !champ);
  $('btn-res-again').classList.toggle('hidden', !!champ);
  $('btn-res-garage').classList.toggle('hidden', !!champ);
  refreshMoney(true);
  showScreen('results');
}

$('btn-res-champ').addEventListener('click', () => { sound.click(); showChampStandings(); });

$('btn-res-garage').addEventListener('click', () => go('garage'));
$('btn-res-again').addEventListener('click', () => startRace('again'));
$('btn-res-menu').addEventListener('click', () => go('menu'));

// ---------------------------------------------------------------- 2 players (split-screen)
// Menu → race select (twoPlayer flag) → car choice screen → split-screen race. No money/XP/records in 2P.
const ownedCars = () => CARS.filter((c) => economy.owns(c.id));
function carEntry(id, color) {
  const def = carDef(id);
  const state = economy.carState(id);
  return { def, state: { ...state, color: color ?? state.color }, stats: computeStats(def, state.upgrades) };
}
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const farthestPaint = (c) => PAINTS.reduce((best, p) => {
  const d = (x) => rgb(x).reduce((s, v, i) => s + (v - rgb(c)[i]) ** 2, 0);
  return d(p) > d(best) ? p : best;
}, PAINTS[0]);
/** cfg.twoPlayer = { p1, p2, vertical } (car ids) → Race player + split options. */
function twoPlayerSetup({ p1, p2, vertical }) {
  const a = carEntry(economy.owns(p1) ? p1 : economy.data.selected);
  const id2 = economy.owns(p2) ? p2 : a.def.id;
  let c2 = economy.carState(id2).color;
  if (c2 === a.state.color || id2 === a.def.id) c2 = farthestPaint(a.state.color); // same car or paint: make P2 easy to tell apart
  const b = carEntry(id2, c2);
  return { p1: a, split: { p2: { def: b.def, stats: b.stats, color: c2 }, vertical } };
}
function renderP2Car() {
  const own = ownedCars();
  app.p2cars ??= { p1: economy.data.selected, p2: (own.find((c) => c.id !== economy.data.selected) ?? own[0]).id };
  for (const k of ['p1', 'p2']) if (!economy.owns(app.p2cars[k])) app.p2cars[k] = own[0].id;
  const vertical = !!economy.data.settings.splitV;
  const t = TRACKS.find((x) => x.id === app.track) ?? TRACKS[0];
  $('p2-track').textContent = `${t.name} · ${DIFFICULTY[app.difficulty].label} · ${app.weather === 'rain' ? 'Rain' : 'Clear'} · 2 AI rivals`;
  const keys = [['A', 'D', 'WASD · L-Shift nitro · Space drift · C cam'], ['←', '→', 'Arrows · R-Shift nitro · R-Ctrl drift · L cam']];
  const tp = twoPlayerSetup(app.p2cars);
  const cols = [tp.p1.state.color, tp.split.p2.color];
  ['p1', 'p2'].forEach((k, i) => {
    const def = carDef(app.p2cars[k]);
    const col = cols[i];
    $(`p2-col-${i}`).innerHTML = `<div class="p2-lbl">PLAYER ${i + 1}</div>
      <div class="p2-pick"><button class="btn small" data-p2pick="${k}" data-dir="-1">◀ ${keys[i][0]}</button>
      <div class="p2-car"><span class="sw" style="background:${col}"></span><b>${def.name}</b> <span class="cls cls-${def.class}">${def.class}</span></div>
      <button class="btn small" data-p2pick="${k}" data-dir="1">${keys[i][1]} ▶</button></div><small class="muted">${keys[i][2]}</small>`;
  });
  document.querySelectorAll('[data-p2pick]').forEach((b) => b.addEventListener('click', () => p2Cycle(b.dataset.p2pick, +b.dataset.dir)));
  $('p2-split').innerHTML = [['h', '⬒ TOP / BOTTOM'], ['v', '◫ SIDE BY SIDE']].map(([k, l]) =>
    `<button class="btn small ${(k === 'v') === vertical ? 'sel' : ''}" data-split="${k}">${l}</button>`).join('');
  document.querySelectorAll('[data-split]').forEach((b) => b.addEventListener('click', () => p2Split(b.dataset.split === 'v')));
  // the showroom shows player 2's pick
  const d2 = carDef(app.p2cars.p2);
  ensureModels([d2.shape]).then(() => { if (app.state === 'p2car' && app.p2cars.p2 === d2.id) showroom.setCar(d2.shape, cols[1]); });
  showroom.setFraming(0);
}
function p2Cycle(k, dir) {
  const own = ownedCars();
  const i = own.findIndex((c) => c.id === app.p2cars[k]);
  app.p2cars[k] = own[(i + dir + own.length) % own.length].id;
  sound.click();
  renderP2Car();
}
function p2Split(v) {
  economy.data.settings.splitV = v;
  economy.save();
  sound.click();
  renderP2Car();
}
$('btn-2p').addEventListener('click', () => { app.twoPlayer = true; go('select'); });
$('btn-p2-back').addEventListener('click', () => go('select'));
$('btn-p2-start').addEventListener('click', () => startRace({
  track: app.track, difficulty: app.difficulty, weather: app.weather,
  twoPlayer: { ...app.p2cars, vertical: !!economy.data.settings.splitV },
}));
window.addEventListener('keydown', (e) => {
  if (app.state !== 'p2car' || e.repeat) return;
  const k = { KeyA: ['p1', -1], KeyD: ['p1', 1], ArrowLeft: ['p2', -1], ArrowRight: ['p2', 1] }[e.code];
  if (k) { e.preventDefault(); p2Cycle(...k); }
  else if (e.code === 'KeyV') p2Split(!economy.data.settings.splitV);
  else if (['Enter', 'NumpadEnter', 'Space'].includes(e.code)) { e.preventDefault(); $('btn-p2-start').click(); }
  else if (e.code === 'Escape' || e.code === 'Backspace') go('select');
});
function showResults2p(res, trackDef, cfg) {
  app.state = 'results';
  hud.hide();
  sound.cash();
  const [a, b] = res.players;
  const win = a.position <= b.position ? a : b;
  $('res-trophy').innerHTML = win.position <= 3 ? trophySvg(win.position) : '';
  $('res-pos').textContent = win.position === 1 ? `${win.name} WINS!` : `${win.name} BEATS ${win === a ? b.name : a.name}`;
  $('res-pos').className = 'res-pos win';
  $('res-track').textContent = `${trackDef.name} · ${DIFFICULTY[cfg.difficulty].label}${cfg.weather === 'rain' ? ' · Rain' : ''} · 2 Players`;
  $('res-time').textContent = fmtTime(win.time);
  const laps = res.players.map((p) => p.bestLap).filter((t) => t != null);
  $('res-best').textContent = fmtTime(laps.length ? Math.min(...laps) : null);
  $('res-standings').innerHTML = res.standings.map((s, i) => `
    <div class="r ${s.isPlayer ? 'me' : ''}"><span class="p">${i + 1}</span><span class="sw" style="background:${s.color}"></span>
    <span class="n">${s.name}</span><span>${s.time != null ? fmtTime(s.time) : 'racing…'}</span></div>`).join('');
  $('res-reward').innerHTML = res.players.map((p) => `<div class="p2-res"><span class="sw" style="background:${p.color}"></span><b>${p.name}</b>
    <span>${PODIUM_NAMES[p.position - 1] ?? `${p.position}th`}${p.finished ? '' : ' (DNF)'}</span><span>${fmtTime(p.time)}</span><span class="muted">best ${fmtTime(p.bestLap)}</span></div>`).join('');
  $('res-extra').innerHTML = '<span class="muted">2-player race · no prize money or XP</span>';
  $('btn-res-champ').classList.add('hidden');
  $('btn-res-again').classList.remove('hidden');
  $('btn-res-garage').classList.remove('hidden');
  showScreen('results');
}

// ---------------------------------------------------------------- trophies / driver level
const TROPHY_COLORS = { 1: ['#fff3b0', '#ffc23d', '#a86f00'], 2: ['#ffffff', '#cfd6e0', '#6f7988'], 3: ['#ffd6ad', '#cd7f32', '#6e3d10'] };
let trophyIds = 0;
/** Inline SVG trophy cup for 1st/2nd/3rd (no external images). */
function trophySvg(place, size = 96) {
  const [hi, mid, lo] = TROPHY_COLORS[place] ?? TROPHY_COLORS[3];
  const g = `trg${++trophyIds}`;
  return `<svg class="trophy t${place}" viewBox="0 0 64 64" width="${size}" height="${size}" aria-label="${PODIUM_NAMES[place - 1]} place trophy">
    <defs><linearGradient id="${g}" x1="0" x2="1" y1="0" y2="0.3"><stop offset="0" stop-color="${lo}"/><stop offset="0.42" stop-color="${hi}"/><stop offset="1" stop-color="${mid}"/></linearGradient></defs>
    <path d="M17 12 C7 12 6 19 8 24 C10 29 15 31 20 31" fill="none" stroke="url(#${g})" stroke-width="4" stroke-linecap="round"/>
    <path d="M47 12 C57 12 58 19 56 24 C54 29 49 31 44 31" fill="none" stroke="url(#${g})" stroke-width="4" stroke-linecap="round"/>
    <path d="M15 7 H49 V19 C49 31 41 38 32 38 C23 38 15 31 15 19 Z" fill="url(#${g})"/>
    <path d="M20 10 V19 C20 25 23 30 27 33" fill="none" stroke="#fff" stroke-opacity="0.55" stroke-width="2" stroke-linecap="round"/>
    <rect x="29" y="37" width="6" height="9" fill="${mid}"/>
    <path d="M22 46 H42 L44 52 H20 Z" fill="url(#${g})"/>
    <rect x="17" y="52" width="30" height="6" rx="1.5" fill="${lo}"/>
    <text x="33" y="27" text-anchor="middle" font-family="Orbitron, sans-serif" font-weight="900" font-size="14" fill="${lo}">${place}</text>
  </svg>`;
}

function driverChip() {
  const l = levelInfo(economy.data.xp);
  const pct = Math.round((l.into / l.need) * 100);
  return `<div class="lv"><small>LV</small><b>${l.level}</b></div>
    <div class="grow"><div class="t">DRIVER${economy.data.title ? ` · <span class="title">${economy.data.title}</span>` : ''}</div>
    <div class="bar"><div style="width:${pct}%"></div></div><small>${l.into} / ${l.need} XP</small></div>`;
}

// ---------------------------------------------------------------- career
const TIER_ICON = { rookie: '●', pro: '●●', elite: '●●●' };
function renderCareer() {
  $('career-driver').innerHTML = driverChip();
  if (!champDef(app.champView)) {
    app.champView = career.active?.id
      ?? CHAMPIONSHIPS.find((c) => { const s = career.status(c); return !s.lock && !s.trophy; })?.id
      ?? CHAMPIONSHIPS[0].id;
  }
  $('champ-list').innerHTML = CHAMPIONSHIPS.map((ch) => {
    const st = career.status(ch);
    const status = st.active ? `<span class="ch-st live">IN PROGRESS ${career.active.event}/${ch.events.length}</span>`
      : st.lock ? '<span class="ch-st lock">🔒 LOCKED</span>'
        : st.trophy ? `<span class="ch-st done">BEST ${PODIUM_NAMES[st.trophy - 1]}</span>` : '<span class="ch-st open">OPEN</span>';
    return `<div class="champ-card panel ${ch.id === app.champView ? 'sel' : ''} ${st.lock ? 'locked' : ''}" data-champ="${ch.id}" tabindex="0">
      <div class="ch-top"><span class="cls cls-${ch.cls}">${ch.cls}</span>${st.trophy ? trophySvg(st.trophy, 30) : ''}</div>
      <h4>${ch.name}</h4>${status}
      <span class="tag">1st $${ch.prize[0].toLocaleString('en-US')}</span></div>`;
  }).join('');
  document.querySelectorAll('[data-champ]').forEach((el) => el.addEventListener('click', () => {
    app.champView = el.dataset.champ;
    sound.click();
    renderCareer();
    document.querySelector(`[data-champ="${app.champView}"]`)?.focus({ preventScroll: true });
  }));

  const ch = champDef(app.champView);
  const st = career.status(ch);
  const act = career.active;
  const mine = act?.id === ch.id;
  const evs = career.events(ch);
  const rows = evs.map((ev, i) => {
    let state = '';
    if (mine && i < act.event) {
      const r = act.results[i];
      const pos = r.order.indexOf('YOU');
      state = `<span class="ev-res p${pos + 1}">${PODIUM_NAMES[pos]} · +${r.points.YOU}</span>`;
    } else if (mine && i === act.event) state = '<span class="ev-next">NEXT ▶</span>';
    return `<div class="ev ${mine && i === act.event ? 'cur' : ''}"><span class="n">${i + 1}</span>
      <span class="grow"><b>${ev.track.name}</b> <span class="muted">· ${ev.laps} laps · ${ev.diff.tierLabel}${ev.weather === 'rain' ? ' · 🌧 Rain' : ''}</span></span>
      <span class="tier" title="${ev.diff.tierLabel}">${TIER_ICON[ev.tier]}</span>${state}</div>`;
  }).join('');
  const chosen = mine ? act.car : (st.eligible.some((c) => c.id === app.champCar) ? app.champCar : st.eligible[0]?.id);
  app.champCar = chosen;
  const cars = st.lock ? '' : `<h3>YOUR CAR <small class="muted">(${ch.cls}-class or lower)</small></h3>
    <div class="seg wrap">${st.eligible.map((c) => `<button class="btn small ${c.id === chosen ? 'sel' : ''}" data-ccar="${c.id}">${c.name} <span class="cls cls-${c.class}">${c.class}</span></button>`).join('')}</div>
    ${st.hasClassCar ? '' : `<p class="warn">⚠ You don't own a ${ch.cls}-class car — rivals will be faster. Buy one in the garage.</p>`}`;
  let buttons;
  if (st.lock) {
    buttons = `<button class="btn primary" id="btn-champ-go" disabled>🔒 LOCKED</button>`;
  } else if (mine) {
    buttons = `<button class="btn primary" id="btn-champ-go">▶ EVENT ${act.event + 1}/${ch.events.length}</button>
      <button class="btn" id="btn-champ-table">STANDINGS</button><button class="btn ghost small" id="btn-champ-quit">ABANDON</button>`;
  } else {
    buttons = `<button class="btn primary" id="btn-champ-go">▶ START CHAMPIONSHIP</button>`;
  }
  const other = act && !mine ? `<p class="warn">Starting will abandon ${champDef(act.id).name} (event ${act.event + 1}/${champDef(act.id).events.length}).</p>` : '';
  $('champ-detail').innerHTML = `
    <div class="cd-head"><h2>${ch.name} <span class="cls cls-${ch.cls}">${ch.cls}</span></h2>
      ${st.trophy ? `<div class="cd-trophy">${trophySvg(st.trophy, 44)}</div>` : ''}</div>
    <p class="muted">${ch.desc}</p>
    ${st.lock ? `<div class="lock-why">🔒 ${st.lock}</div>` : ''}
    <h3>EVENTS</h3><div class="events">${rows}</div>
    <div class="cd-info">
      <div><span>POINTS</span><b>${POINTS.join(' · ')}</b></div>
      <div><span>PRIZE</span><b>${ch.prize.map((p, i) => `${PODIUM_NAMES[i]} $${p.toLocaleString('en-US')}`).join(' · ')}</b></div>
      <div><span>PODIUM REWARD</span><b>${rewardText(ch.rewards).join(' · ')}</b></div>
      <div><span>RACE PAY</span><b>×${CLASS_REWARD[ch.cls]} class bonus</b></div>
    </div>
    ${cars}${other}
    <div class="res-buttons">${buttons}${st.lock && /car/.test(st.lock) ? '<button class="btn" data-go="garage">🔧 GARAGE</button>' : ''}</div>`;
  document.querySelectorAll('#champ-detail [data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
  document.querySelectorAll('[data-ccar]').forEach((b) => b.addEventListener('click', () => {
    app.champCar = b.dataset.ccar;
    if (mine) career.setCar(app.champCar);
    sound.click();
    renderCareer();
    document.querySelector(`[data-ccar="${app.champCar}"]`)?.focus({ preventScroll: true });
  }));
  $('btn-champ-go').addEventListener('click', () => {
    if (!mine) {
      const r = career.start(ch.id, app.champCar);
      if (!r.ok) { toast(r.msg, 'err'); return; }
    }
    startCareerEvent();
  });
  $('btn-champ-table')?.addEventListener('click', () => { sound.click(); showChampStandings(); });
  $('btn-champ-quit')?.addEventListener('click', (e) => {
    // two-step confirm without a blocking dialog
    if (e.currentTarget.dataset.armed !== '1') { e.currentTarget.dataset.armed = '1'; e.currentTarget.textContent = 'CONFIRM ABANDON?'; return; }
    career.abandon();
    toast(`${ch.name} abandoned`, 'err');
    renderCareer();
    focusPrimary();
  });
}

function startCareerEvent() {
  const cfg = career.nextEvent();
  if (!cfg) return;
  if (economy.owns(cfg.car)) economy.select(cfg.car);
  startRace(cfg);
}

function showChampStandings() {
  const act = career.active;
  if (!act) { go('career'); return; }
  const ch = champDef(act.id);
  const done = act.event;
  const fin = career.isFinished();
  app.state = 'champ';
  $('champ-title').innerHTML = `${ch.name} <span class="cls cls-${ch.cls}">${ch.cls}</span>`;
  $('champ-sub').textContent = fin ? 'Final standings' : done ? `Standings after event ${done} of ${ch.events.length}` : 'Championship standings';
  const evs = career.events(ch);
  $('champ-events').innerHTML = evs.map((ev, i) => `<span class="${i < done ? 'done' : i === done ? 'cur' : ''}">${i + 1}. ${ev.track.name}</span>`).join('');
  const table = career.standings();
  const head = `<div class="r h"><span class="p">POS</span><span class="sw"></span><span class="n">DRIVER</span>${evs.map((_, i) => `<span class="e">R${i + 1}</span>`).join('')}<span class="t">PTS</span></div>`;
  $('champ-table').innerHTML = head + (table.length ? table : [{ name: 'YOU', isPlayer: true, pts: 0, color: '#fff', perEvent: [] }]).map((r, i) => `
    <div class="r ${r.isPlayer ? 'me' : ''}"><span class="p">${i + 1}</span><span class="sw" style="background:${r.color}"></span><span class="n">${r.name}</span>
    ${evs.map((_, k) => `<span class="e">${r.perEvent[k] ?? '–'}</span>`).join('')}<span class="t">${r.pts}</span></div>`).join('');
  const next = career.nextEvent();
  const nextTrack = next ? (TRACKS.find((t) => t.id === next.track)?.name ?? '') : '';
  $('champ-buttons').innerHTML = fin
    ? '<button class="btn primary" id="btn-champ-next">🏆 FINAL RESULTS</button>'
    : `<button class="btn primary" id="btn-champ-next">▶ EVENT ${done + 1}: ${nextTrack.toUpperCase()}</button><button class="btn ghost" id="btn-champ-career">CAREER</button>`;
  $('btn-champ-next').addEventListener('click', () => (fin ? showPodium() : startCareerEvent()));
  $('btn-champ-career')?.addEventListener('click', () => go('career'));
  showScreen('champ');
}

function showPodium() {
  const r = career.finish();
  if (!r) { go('career'); return; }
  app.state = 'podium';
  sound.cash();
  const top = r.table.slice(0, 3);
  const order = [1, 0, 2].filter((i) => top[i]);
  $('pod-title').innerHTML = `${r.ch.name} <span class="cls cls-${r.ch.cls}">${r.ch.cls}</span>`;
  $('pod-stage').innerHTML = order.map((i) => `<div class="step s${i + 1} ${top[i].isPlayer ? 'me' : ''}">
      ${trophySvg(i + 1, i === 0 ? 92 : 64)}<div class="nm"><span class="sw" style="background:${top[i].color}"></span>${top[i].name}</div>
      <div class="block"><b>${i + 1}</b><small>${top[i].pts} PTS</small></div></div>`).join('');
  $('pod-pos').textContent = r.position === 1 ? 'CHAMPION!' : `${PODIUM_NAMES[r.position - 1]} OVERALL`;
  $('pod-pos').className = `res-pos ${['win', 'p2', 'p3'][r.position - 1] ?? ''}`;
  $('pod-reward').innerHTML = r.prize
    ? `Championship prize · +${r.xp} XP<span class="total">+$${r.prize.toLocaleString('en-US')}</span>`
    : `No prize this time · +${r.xp} XP`;
  const un = r.unlocks.length ? r.unlocks : r.position > 3 ? ['Finish on the podium to unlock the next championship'] : [];
  $('pod-unlocks').innerHTML = un.map((u) => `<li>${r.position <= 3 ? '🔓' : '🔒'} ${u}</li>`).join('');
  if (r.levelUp) setTimeout(() => toast(`DRIVER LEVEL ${r.levelUp}! +$${r.levelBonus.toLocaleString('en-US')}`, 'ok'), 400);
  app.champView = CHAMPIONSHIPS.find((c) => c.id === r.ch.rewards.unlock && r.position <= 3)?.id ?? r.ch.id;
  refreshMoney(true);
  showScreen('podium');
}
$('btn-pod-career').addEventListener('click', () => go('career'));
$('btn-pod-garage').addEventListener('click', () => go('garage'));

// ---------------------------------------------------------------- records
function renderRecords() {
  const rec = economy.data.records;
  $('records-list').innerHTML = `<div class="r h"><span class="n">TRACK</span><span>BEST LAP</span><span>BEST RACE</span></div>` + TRACKS.map((t) => {
    const r = rec[t.id] ?? {};
    return `<div class="r"><span class="n">${t.name}<small>${t.laps} laps · ${t.type === 'offroad' ? 'off-road' : 'circuit'}</small></span>
      <span>${r.lap != null ? `<b>${fmtTime(r.lap)}</b><small>${r.lapCar}</small>` : '<i>—</i>'}</span>
      <span>${r.time != null ? `<b>${fmtTime(r.time)}</b><small>${r.timeCar}</small>` : '<i>—</i>'}</span></div>`;
  }).join('');
  $('trophy-cabinet').innerHTML = CHAMPIONSHIPS.map((ch) => {
    const t = economy.data.career.trophies[ch.id];
    return `<div class="slot ${t ? '' : 'empty'}">${t ? trophySvg(t, 52) : '<div class="ph">?</div>'}<span>${ch.name}</span></div>`;
  }).join('');
}

// ---------------------------------------------------------------- settings
function renderSettings() {
  $('quality-list').innerHTML = Object.entries(QUALITY_PRESETS).map(([k, p]) =>
    `<button class="btn small ${graphics.quality === k ? 'sel' : ''}" data-q="${k}">${p.label.toUpperCase()}</button>`).join('');
  document.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
    graphics.setQuality(b.dataset.q);
    setSkyDetail(b.dataset.q);
    economy.data.settings.quality = b.dataset.q;
    economy.save();
    sound.click();
    renderSettings();
  }));
  $('volume').value = economy.data.settings.volume;
  $('music').value = economy.data.settings.music ?? 0.5;
  // cosmetic car damage (applies from the next race)
  $('damage-list').innerHTML = [['on', 'ON'], ['off', 'OFF']].map(([k, l]) => `<button class="btn small ${Damage.enabled === (k === 'on') ? 'sel' : ''}" data-dmg="${k}">${l}</button>`).join('');
  document.querySelectorAll('[data-dmg]').forEach((b) => b.addEventListener('click', () => {
    Damage.enabled = economy.data.settings.damage = b.dataset.dmg === 'on';
    economy.save(); sound.click(); renderSettings();
  }));
}
$('music').addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  sound.setMusicVolume(v);
  economy.data.settings.music = v;
  economy.save();
});
$('volume').addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  sound.setVolume(v);
  economy.data.settings.volume = v;
  economy.save();
});
$('btn-reset').addEventListener('click', () => {
  if (!confirm('Reset all money, cars and upgrades?')) return;
  localStorage.removeItem('turbo-rush-save-v1');
  location.reload();
});

// ---------------------------------------------------------------- keyboard menus
const PRIMARY = {
  menu: '[data-go="select"]', select: '#btn-start', garage: '#g-action .btn', settings: '[data-go="menu"]',
  credits: '[data-go="menu"]', paused: '#btn-resume', results: '#btn-res-champ:not(.hidden), #btn-res-again',
  career: '#btn-champ-go', champ: '#btn-champ-next', podium: '#btn-pod-career', records: '[data-go="menu"]',
};
const BACK = { select: 'menu', garage: 'menu', settings: 'menu', credits: 'menu', career: 'menu', records: 'menu', champ: 'career', podium: 'career' };
function focusables() {
  const scr = document.querySelector('.screen.active');
  if (!scr) return [];
  return [...scr.querySelectorAll('button:not([disabled]), a.btn, .track-card, .car-item, .champ-card, input')].filter((el) => el.offsetParent !== null);
}
function focusPrimary() {
  const el = document.querySelector(`.screen.active ${PRIMARY[app.state] ?? 'button'}`);
  if (el && !el.disabled) el.focus({ preventScroll: true });
}
window.addEventListener('keydown', (e) => {
  if (!PRIMARY[app.state] || e.repeat) return;
  const list = focusables();
  const cur = list.indexOf(document.activeElement);
  if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.code)) {
    if (document.activeElement?.type === 'range' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) return; // sliders
    e.preventDefault();
    const dir = e.code === 'ArrowDown' || e.code === 'ArrowRight' ? 1 : -1;
    const next = cur < 0 ? 0 : (cur + dir + list.length) % list.length;
    list[next]?.focus({ preventScroll: false });
    sound.unlock();
    sound.click();
  } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    e.preventDefault();
    if (cur >= 0 && document.activeElement.tagName !== 'INPUT') document.activeElement.click();
    else document.querySelector(`.screen.active ${PRIMARY[app.state]}`)?.click();
    requestAnimationFrame(() => { if (!focusables().includes(document.activeElement)) focusPrimary(); });
  } else if ((e.code === 'Escape' || e.code === 'Backspace') && BACK[app.state]) {
    if (e.code === 'Backspace' && document.activeElement?.tagName === 'INPUT') return;
    go(BACK[app.state]);
  }
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    if (app.state === 'race') pause(true);
    else if (app.state === 'paused') pause(false);
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
// replay + photo mode (registered after the Escape handler above so it sees the pre-exit state)
setupReplay({ app, hud, sound, input, graphics, showScreen });

// ---------------------------------------------------------------- main loop
let last = performance.now();
// auto quality: if a race keeps running below ~28 fps, step the quality down one level
const QUALITY_ORDER = ['low', 'medium', 'high', 'ultra'];
const perf = { frames: 0, time: 0, strikes: 0 };
function watchFps(dt) {
  if (app.state !== 'race' || !app.race || app.race.state === 'countdown') { perf.frames = perf.time = 0; return; }
  perf.frames++;
  perf.time += dt;
  if (perf.time < 3) return;
  const fps = perf.frames / perf.time;
  perf.frames = perf.time = 0;
  perf.strikes = fps < 28 ? perf.strikes + 1 : 0;
  const i = QUALITY_ORDER.indexOf(graphics.quality);
  if (perf.strikes >= 2 && i > 0) {
    perf.strikes = 0;
    const q = QUALITY_ORDER[i - 1];
    graphics.setQuality(q);
    setSkyDetail(q);
    economy.data.settings.quality = q;
    economy.save();
    toast(`Low FPS (${Math.round(fps)}) — graphics set to ${q.toUpperCase()}`, 'err');
  }
}

function frame(now) {
  if (window.__manual) { last = now; requestAnimationFrame(frame); return; } // frame-by-frame capture mode
  const rawDt = (now - last) / 1000;
  const dt = Math.min(0.05, rawDt);
  last = now;
  input.racing = app.state === 'race';
  input.poll();
  watchFps(Math.min(rawDt, 1));
  if (app.race && ['race', 'results', 'paused', 'champ', 'podium', 'replay', 'photo'].includes(app.state)) {
    app.race.update(dt);
  } else {
    showroom.update(dt);
  }
  graphics.render();
  input.endFrame();
  requestAnimationFrame(frame);
}

showroom.activate();
$('loading').classList.remove('hidden');
const loadLabel = $('loading').lastElementChild;
loadAssets((p) => { loadLabel.textContent = `LOADING ASSETS ${Math.round(p * 100)}%`; }).then(() => {
  loadLabel.textContent = 'LOADING TRACK…';
  $('loading').classList.add('hidden');
  ensureHdri('studio').then(() => { const h = assets.hdri.studio; if (h) showroom.useStudio(h.texture); });
  go('menu', false);
  requestAnimationFrame(frame);
});

// debug handle for testing in the console
window.__game = { app, economy, graphics, career, showResults, showChampStandings, showPodium };
window.__showroom = showroom;
// debug/capture: advance the game by exactly dt seconds and render one frame
window.__advance = (dt) => {
  input.racing = app.state === 'race';
  input.poll();
  if (app.race && ['race', 'results', 'paused', 'champ', 'podium', 'replay', 'photo'].includes(app.state)) app.race.update(dt);
  else showroom.update(dt);
  graphics.render();
  input.endFrame();
};
window.__ensure = ensureModels;
window.__sound = sound;
window.__THREE = THREE_DEBUG;
