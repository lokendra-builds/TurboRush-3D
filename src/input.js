const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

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
    this.pad = { throttle: 0, brake: 0, steer: 0, connected: false };
    this.padHeld = new Map();
    this.racing = false;
    window.addEventListener('gamepadconnected', (e) => { this.pad.connected = true; this.onPad?.(e.gamepad.id); });
    window.addEventListener('gamepaddisconnected', () => { this.pad.connected = false; this.padRelease(); });
  }

  padKey(code, on) {
    if (on === !!this.padHeld.get(code)) return;
    this.padHeld.set(code, on);
    window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code }));
  }

  padRelease() {
    for (const [code, on] of this.padHeld) if (on) this.padKey(code, false);
    this.pad.throttle = this.pad.brake = this.pad.steer = 0;
  }

  /** Call once per frame. */
  poll() {
    const pads = navigator.getGamepads?.() ?? [];
    const gp = [...pads].find((g) => g && g.connected);
    if (!gp) { if (this.padHeld.size) { this.padRelease(); this.padHeld.clear(); } return; }
    const b = (i) => gp.buttons[i]?.value ?? 0;
    const pr = (i) => !!gp.buttons[i]?.pressed;
    const dz = (v, d = 0.12) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));
    const sx = dz(gp.axes[0] ?? 0), sy = dz(gp.axes[1] ?? 0);
    const r = this.racing;
    // race: RT throttle, LT brake, left stick steer (slight curve for precision)
    this.pad.throttle = r ? b(7) : 0;
    this.pad.brake = r ? b(6) : 0;
    this.pad.steer = r ? -Math.sign(sx) * Math.abs(sx) ** 1.4 : 0;
    // d-pad always acts as arrows; the stick does too in menus
    this.padKey('ArrowUp', pr(12) || (!r && sy < -0.6));
    this.padKey('ArrowDown', pr(13) || (!r && sy > 0.6));
    this.padKey('ArrowLeft', pr(14) || (!r && sx < -0.6));
    this.padKey('ArrowRight', pr(15) || (!r && sx > 0.6));
    this.padKey('Enter', !r && pr(0));          // A: select
    this.padKey('Space', r && (pr(0) || pr(1))); // A/B: handbrake in race
    this.padKey('Backspace', !r && pr(1));      // B: back (menus)
    this.padKey('ShiftLeft', r && (pr(2) || pr(4) || pr(5))); // X / bumpers: nitro
    this.padKey('KeyC', r && pr(3));            // Y: camera
    this.padKey('KeyR', r && pr(8));            // View/Select: reset car
    this.padKey('KeyG', r && pr(10));           // L3: toggle ghost (time trial)
    this.padKey('KeyT', r && pr(11));           // R3: restart lap (time trial)
    this.padKey('Escape', pr(9));               // Start: pause / back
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
