const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Slash']);
// race keys a gamepad sends: [pad 1, pad 2]; pad 2 is only read in split-screen and drives player 2
const PAD_RACE_KEYS = [
  { hand: 'Space', nitro: 'ShiftLeft', cam: 'KeyC', reset: 'KeyR' },
  { hand: 'ControlRight', nitro: 'ShiftRight', cam: 'KeyL', reset: 'NumpadSubtract' },
];

export class Input {
  constructor() {
    this.keys = new Set();
    this.justPressed = new Set();
    window.addEventListener('keydown', (e) => {
      if (GAME_KEYS.has(e.code) && e.target === document.body) e.preventDefault();
      if (!this.keys.has(e.code)) this.justPressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    this.setupTouch();
    // gamepad (standard mapping): analog values read by the race; digital buttons become key events
    this.pads = [0, 1].map(() => ({ throttle: 0, brake: 0, steer: 0, connected: false }));
    this.pad = this.pads[0];
    this.padHeld = [new Map(), new Map()];
    this.padMode = ['', ''];
    this.racing = false;
    this.split = false; // set by a split-screen race: pad 2 drives player 2, pad 1's d-pad becomes WASD
    window.addEventListener('gamepadconnected', (e) => { this.pad.connected = true; this.onPad?.(e.gamepad.id); });
    window.addEventListener('gamepaddisconnected', () => { this.pad.connected = false; this.padRelease(0); this.padRelease(1); });
  }

  padKey(code, on, i = 0) {
    if (on === !!this.padHeld[i].get(code)) return;
    this.padHeld[i].set(code, on);
    window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code }));
  }

  padRelease(i = 0) {
    for (const [code, on] of this.padHeld[i]) if (on) this.padKey(code, false, i);
    this.padHeld[i].clear();
    const p = this.pads[i];
    p.throttle = p.brake = p.steer = 0;
  }

  /** Call once per frame. */
  poll() {
    const pads = [...(navigator.getGamepads?.() ?? [])].filter((g) => g && g.connected);
    this.pollPad(0, pads[0]);
    this.pollPad(1, this.split ? pads[1] : null);
  }

  pollPad(i, gp) {
    if (!gp) { if (this.padHeld[i].size) this.padRelease(i); return; }
    const r = this.racing;
    const mode = `${r}/${this.split}`;
    if (mode !== this.padMode[i]) { this.padRelease(i); this.padMode[i] = mode; } // key set changes: drop held keys
    const key = (code, on) => this.padKey(code, on, i);
    const b = (k) => gp.buttons[k]?.value ?? 0;
    const pr = (k) => !!gp.buttons[k]?.pressed;
    const dz = (v, d = 0.12) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));
    const sx = dz(gp.axes[0] ?? 0), sy = dz(gp.axes[1] ?? 0);
    const p = this.pads[i];
    // race: RT throttle, LT brake, left stick steer (slight curve for precision)
    p.throttle = r ? b(7) : 0;
    p.brake = r ? b(6) : 0;
    p.steer = r ? -Math.sign(sx) * Math.abs(sx) ** 1.4 : 0;
    // d-pad always acts as arrows (WASD for player 1 in a split-screen race); the stick does too in menus
    const wasd = r && this.split && i === 0;
    const [up, down, left, right] = wasd ? ['KeyW', 'KeyS', 'KeyA', 'KeyD'] : ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    key(up, pr(12) || (!r && sy < -0.6));
    key(down, pr(13) || (!r && sy > 0.6));
    key(left, pr(14) || (!r && sx < -0.6));
    key(right, pr(15) || (!r && sx > 0.6));
    key('Enter', !r && pr(0));          // A: select
    key('Backspace', !r && pr(1));      // B: back (menus)
    const k = PAD_RACE_KEYS[i];
    key(k.hand, r && (pr(0) || pr(1))); // A/B: handbrake in race
    key(k.nitro, r && (pr(2) || pr(4) || pr(5))); // X / bumpers: nitro
    key(k.cam, r && pr(3));             // Y: camera
    key(k.reset, r && pr(8));           // View/Select: reset car
    key('KeyG', r && !this.split && pr(10)); // L3: toggle ghost (time trial)
    key('KeyT', r && !this.split && pr(11)); // R3: restart lap (time trial)
    key('Escape', pr(9));               // Start: pause / back
  }

  down(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  pressed(code) {
    return this.justPressed.has(code);
  }

  endFrame() {
    this.justPressed.clear();
  }

  /** On-screen buttons (shown on touch devices) map onto the same key codes. */
  setupTouch() {
    document.querySelectorAll('[data-key]').forEach((btn) => {
      const code = btn.dataset.key;
      const on = (e) => {
        e.preventDefault();
        if (!this.keys.has(code)) this.justPressed.add(code);
        this.keys.add(code);
        btn.classList.add('held');
      };
      const off = (e) => {
        e.preventDefault();
        this.keys.delete(code);
        btn.classList.remove('held');
      };
      btn.addEventListener('pointerdown', on);
      btn.addEventListener('pointerup', off);
      btn.addEventListener('pointercancel', off);
      btn.addEventListener('pointerleave', off);
    });
  }
}
