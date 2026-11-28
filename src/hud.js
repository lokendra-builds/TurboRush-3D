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
    this.lastMsgTime = performance.now();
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
    e.lap.textContent = `${d.lap}/${d.laps}`;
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
