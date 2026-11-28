export function fmtTime(t) {
  if (t == null || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

const ordinal = (n) => ['1st', '2nd', '3rd'][n - 1] ?? `${n}th`;

export class HUD {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.root = $('hud');
    this.el = {
      pos: $('hud-pos'), total: $('hud-total'), lap: $('hud-lap'), time: $('hud-time'), lapTime: $('hud-laptime'),
      best: $('hud-best'), speed: $('hud-speed'), gear: $('hud-gear'), nitro: $('hud-nitro'), arc: $('hud-arc'),
      msg: $('hud-msg'), wrong: $('hud-wrong'),
    };
    this.map = $('minimap');
    this.ctx = this.map.getContext('2d');
    this.msgTimer = 0;
    // slipstream badge + small race-event ticker (created here so index.html stays untouched)
    const mk = (id, css) => { const d = document.createElement('div'); d.id = id; d.style.cssText = css; this.root.appendChild(d); return d; };
    this.draftEl = mk('hud-draft', 'position:absolute;bottom:250px;right:60px;font:800 13px Orbitron,sans-serif;letter-spacing:.2em;color:#7fe7ff;text-shadow:0 0 12px #00d0ff;opacity:0;transition:opacity .25s');
    this.draftEl.textContent = '⟫ SLIPSTREAM';
    this.tickerEl = mk('hud-ticker', 'position:absolute;top:140px;left:22px;font:700 15px Rajdhani,sans-serif;letter-spacing:.06em;color:#fff;background:rgba(10,12,18,.55);border-left:3px solid #ff3b3b;padding:6px 12px;border-radius:4px;opacity:0;transition:opacity .3s');
    this.tickerTimer = 0;
    // time trial: live delta vs the ghost + 3 sector splits
    this.ttEl = mk('hud-tt', 'position:absolute;top:64px;left:50%;transform:translateX(-50%);text-align:center;display:none;font-family:Orbitron,sans-serif;pointer-events:none');
    this.ttEl.innerHTML = '<div class="tt-delta" style="font:900 30px Orbitron,sans-serif;font-variant-numeric:tabular-nums;text-shadow:0 2px 14px rgba(0,0,0,.7)">--.--</div><div class="tt-sec" style="display:flex;gap:6px;justify-content:center;margin-top:6px"></div><div class="tt-keys" style="font:600 11px Rajdhani,sans-serif;letter-spacing:.12em;color:rgba(255,255,255,.6);margin-top:6px">G GHOST · T RESTART LAP</div>';
    this.ttDelta = this.ttEl.firstChild;
    this.ttSec = this.ttEl.children[1];
    this.ttSec.innerHTML = [1, 2, 3].map((i) => `<span style="min-width:74px;padding:3px 8px;border-radius:4px;font:700 13px Rajdhani,sans-serif;background:rgba(10,12,18,.6);color:#aab;transition:background .3s">S${i}</span>`).join('');
    this.ttGhost = null;
    this.lastMsgTime = performance.now();
  }

  /** 'race' | 'timetrial': time trial hides the position and shows the delta/sector widget. */
  setMode(mode) {
    this.tt = mode === 'timetrial';
    this.el.pos.parentElement.style.display = this.tt ? 'none' : '';
    this.ttEl.style.display = this.tt ? '' : 'none';
    this.ttGhost = null;
  }

  timeTrial(d) {
    const dl = this.ttDelta;
    if (!d.valid) { dl.textContent = 'INVALID'; dl.style.color = '#ff6b6b'; } else if (d.delta == null) { dl.textContent = '--.---'; dl.style.color = '#ccd'; }
    else { dl.textContent = `${d.delta >= 0 ? '+' : '−'}${Math.abs(d.delta).toFixed(2)}`; dl.style.color = d.delta >= 0 ? '#ff4b4b' : '#3dff8a'; }
    const COL = { purple: '#a23cff', green: '#1fbf5a', yellow: '#d8b400' };
    const now = performance.now();
    [...this.ttSec.children].forEach((el, i) => {
      const s = d.sectors[i];
      const txt = s ? `S${i + 1} ${s.t.toFixed(2)}` : `S${i + 1}`;
      if (el.textContent !== txt) el.textContent = txt;
      const flash = s && now - s.at < 2500 && Math.floor((now - s.at) / 250) % 2 === 0;
      el.style.background = s ? (flash ? '#fff' : COL[s.cls]) : 'rgba(10,12,18,.6)';
      el.style.color = s ? (flash ? COL[s.cls] : '#fff') : '#aab';
    });
    this.ttGhost = d.ghostPos && d.ghostOn ? d.ghostPos : null;
    this.ttLap = d.lap;
  }

  show() { this.root.classList.remove('hidden'); }
  hide() { this.root.classList.add('hidden'); this.el.msg.className = ''; }

  setTrack(track) {
    const W = this.map.width;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of track.points) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }
    const pad = 14;
    const scale = (W - pad * 2) / Math.max(maxX - minX, maxZ - minZ);
    const ox = pad + ((W - pad * 2) - (maxX - minX) * scale) / 2;
    const oz = pad + ((W - pad * 2) - (maxZ - minZ) * scale) / 2;
    // true top-down view (from +Y with -Z up): screen x = +X, screen y = +Z
    this.toMap = (x, z) => [ox + (x - minX) * scale, oz + (z - minZ) * scale];
    const bg = document.createElement('canvas');
    bg.width = bg.height = W;
    const c = bg.getContext('2d');
    c.lineJoin = 'round';
    const path = () => {
      c.beginPath();
      track.points.forEach((p, i) => {
        const [x, y] = this.toMap(p.x, p.z);
        if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      });
      c.closePath();
    };
    path();
    c.strokeStyle = 'rgba(0,0,0,0.6)';
    c.lineWidth = 9;
    c.stroke();
    path();
    c.strokeStyle = 'rgba(255,255,255,0.85)';
    c.lineWidth = 4;
    c.stroke();
    const [sx, sy] = this.toMap(track.points[0].x, track.points[0].z);
    c.fillStyle = '#ff3b3b';
    c.fillRect(sx - 4, sy - 4, 8, 8);
    this.mapBg = bg;
  }

  ticker(text, seconds = 2.5) {
    this.tickerEl.textContent = text;
    this.tickerEl.style.opacity = '1';
    this.tickerTimer = seconds;
  }

  message(text, cls = '', duration = 1.5) {
    const m = this.el.msg;
    m.textContent = text;
    m.className = '';
    void m.offsetWidth; // restart animation
    m.className = `show ${cls}`;
    this.msgTimer = duration;
  }

  update(d) {
    const now = performance.now();
    const dt = (now - this.lastMsgTime) / 1000;
    this.lastMsgTime = now;
    if (this.msgTimer > 0) {
      this.msgTimer -= dt;
      if (this.msgTimer <= 0) this.el.msg.className = '';
    }
    if (this.tickerTimer > 0) { this.tickerTimer -= dt; if (this.tickerTimer <= 0) this.tickerEl.style.opacity = '0'; }
    this.draftEl.style.opacity = d.drafting > 0.25 ? String(Math.min(1, d.drafting * 1.4)) : '0';
    const e = this.el;
    e.pos.textContent = ordinal(d.position);
    e.total.textContent = `/${d.total}`;
    e.lap.textContent = isFinite(d.laps) ? `${d.lap}/${d.laps}` : String(this.ttLap ?? d.lap);
    e.time.textContent = fmtTime(d.time);
    e.lapTime.textContent = fmtTime(d.lapTime);
    e.best.textContent = fmtTime(d.best);
    e.speed.textContent = Math.round(d.speed);
    e.gear.textContent = d.gear;
    e.nitro.style.width = `${Math.round(d.nitro * 100)}%`;
    e.nitro.classList.toggle('active', d.nitroActive);
    const frac = Math.min(1, d.speed / 320);
    e.arc.style.strokeDashoffset = String(283 - 212 * frac); // 270° gauge
    e.wrong.classList.toggle('show', d.wrongWay);

    const c = this.ctx;
    const W = this.map.width;
    c.clearRect(0, 0, W, W);
    c.drawImage(this.mapBg, 0, 0);
    if (this.ttGhost) {
      const [x, y] = this.toMap(this.ttGhost.x, this.ttGhost.z);
      c.beginPath();
      c.arc(x, y, 5, 0, Math.PI * 2);
      c.fillStyle = 'rgba(80,220,255,0.7)';
      c.fill();
    }
    for (const car of d.cars) {
      const [x, y] = this.toMap(car.pos.x, car.pos.z);
      c.beginPath();
      c.arc(x, y, car.isPlayer ? 6 : 4.5, 0, Math.PI * 2);
      c.fillStyle = car.color;
      c.fill();
      c.lineWidth = car.isPlayer ? 2.5 : 1.5;
      c.strokeStyle = car.isPlayer ? '#fff' : '#000';
      c.stroke();
    }
  }
}
