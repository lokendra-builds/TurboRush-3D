const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const GEAR_EDGES = [0, 0.15, 0.29, 0.44, 0.6, 0.78, 1.0];

/** Fake 6-speed gearbox derived from speed — drives the HUD and the engine pitch. */
export function gearInfo(speed, maxSpeed) {
  const a = Math.abs(speed);
  if (speed < -0.5) return { gear: 'R', rpm: 0.2 + clamp(a / 14, 0, 1) * 0.6 };
  if (a < 0.5) return { gear: 'N', rpm: 0.15 };
  const r = a / maxSpeed;
  let g = 1;
  while (g < 6 && r > GEAR_EDGES[g]) g++;
  const lo = GEAR_EDGES[g - 1];
  const hi = GEAR_EDGES[g];
  return { gear: g, rpm: 0.25 + 0.75 * clamp((r - lo) / (hi - lo), 0, 1) };
}

const SFX_BASE = `${import.meta.env?.BASE_URL ?? '/'}assets/sfx/`;

/**
 * Sample bank (see public/assets/sfx/CREDITS.txt). Engine layers are real recordings of a Honda F20C pulling
 * through the gears (on-load) and lifting off (off-load), each pitch-flattened into a seamless loop. `f0` is the
 * loop's half-order firing frequency in Hz, which the sampler uses to pick and pitch layers.
 */
const ENGINE_ON = [['engine_on_58', 58.5], ['engine_on_64', 64], ['engine_on_70', 70], ['engine_on_74', 73.5]];
const ENGINE_OFF = [['engine_off_50', 50.5], ['engine_off_60', 60]];
const SFX_FILES = [
  'engine_idle', ...ENGINE_ON.map((l) => l[0]), ...ENGINE_OFF.map((l) => l[0]),
  'skid_loop', 'nitro_start', 'nitro_loop', 'nitro_end', 'blowoff_1', 'blowoff_2',
  'crash_heavy_1', 'crash_heavy_2', 'crash_heavy_3', 'crash_light_1', 'crash_light_2',
];
// game rpm (0..1 of redline) -> half-order frequency of the recorded engine: 0.25 ~ 4800 rpm, 1.0 ~ 9100 rpm
const F_LO = 40;
const F_HI = 76;
const freqFor = (rpm) => F_LO * Math.pow(F_HI / F_LO, clamp((rpm - 0.25) / 0.75, -0.6, 1.05));

/** Equal-power weights for a bank of layers sorted by f0, evaluated at frequency f. */
function layerWeights(bank, f) {
  const w = bank.map(() => 0);
  if (f <= bank[0][1]) w[0] = 1;
  else if (f >= bank[bank.length - 1][1]) w[bank.length - 1] = 1;
  else {
    for (let i = 0; i < bank.length - 1; i++) {
      const a = bank[i][1];
      const b = bank[i + 1][1];
      if (f >= a && f <= b) {
        const x = Math.log(f / a) / Math.log(b / a);
        w[i] = Math.cos(x * Math.PI / 2);
        w[i + 1] = Math.sin(x * Math.PI / 2);
      }
    }
  }
  return w;
}

/**
 * Engine, tyres, nitro and crashes play real recordings (loaded on unlock()); wind/road noise, UI blips and
 * music are synthesised. If the samples fail to load, the old oscillator engine and noise effects are used.
 */
export class Sound {
  constructor(volume = 0.7) {
    this.ctx = null;
    this.volume = volume;
    this.engineOn = false;
    this.samples = null; // name -> AudioBuffer once decoded
    this.eng = null; // sample-engine graph
    this.st = { rpm: 0.15, load: 0, gear: null, lastRpm: 0.15, t: 0, nitro: false, popCd: 0 };
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(ctx.destination);

      // noise buffer shared by skid / wind / nitro / crash
      const len = ctx.sampleRate * 2;
      this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

      // fallback engine: three detuned oscillators through a resonant low-pass (silent once samples load)
      this.engFilter = ctx.createBiquadFilter();
      this.engFilter.type = 'lowpass';
      this.engFilter.Q.value = 3;
      this.engGain = ctx.createGain();
      this.engGain.gain.value = 0;
      this.engFilter.connect(this.engGain).connect(this.master);
      this.oscs = [
        ['sawtooth', 1, 0.5],
        ['square', 0.5, 0.35],
        ['sawtooth', 2.01, 0.15],
      ].map(([type, mul, vol]) => {
        const o = ctx.createOscillator();
        o.type = type;
        const g = ctx.createGain();
        g.gain.value = vol;
        o.connect(g).connect(this.engFilter);
        o.start();
        return { o, mul };
      });

      this.skid = this.loopNoise('bandpass', 1400, 1.2); // fallback squeal
      this.wind = this.loopNoise('lowpass', 500, 0.7); // wind (always synthesised)
      this.road = this.loopNoise('lowpass', 160, 0.9); // tyre/road rumble (always synthesised)
      this.nitroN = this.loopNoise('lowpass', 900, 0.8); // hiss under the nitro sample
      this.loadSamples();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  loadSamples() {
    if (this.samplesLoading) return this.samplesLoading;
    const ctx = this.ctx;
    const decode = (buf) => new Promise((res, rej) => {
      const p = ctx.decodeAudioData(buf, res, rej); // callback form for old Safari
      if (p && p.catch) p.catch(rej);
    });
    this.samplesLoading = Promise.all(SFX_FILES.map(async (name) => {
      const r = await fetch(`${SFX_BASE}${name}.wav`);
      if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
      return [name, await decode(await r.arrayBuffer())];
    })).then((list) => {
      this.samples = Object.fromEntries(list);
      this.buildSampleEngine();
      return true;
    }).catch((e) => {
      console.warn('[audio] samples unavailable, using synthesised engine:', e?.message ?? e);
      this.samples = null;
      return false;
    });
    return this.samplesLoading;
  }

  buildSampleEngine() {
    const ctx = this.ctx;
    const S = this.samples;
    // engine bus: layers -> tone low-pass -> shift dip -> engine level -> master
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 6000;
    tone.Q.value = 0.5;
    const shiftG = ctx.createGain();
    const level = ctx.createGain();
    level.gain.value = 0;
    tone.connect(shiftG).connect(level).connect(this.master);
    const layer = (name, f0) => {
      const src = ctx.createBufferSource();
      src.buffer = S[name];
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(tone);
      src.start(0, Math.random() * S[name].duration);
      return { src, g, f0 };
    };
    const loopTo = (name, dest) => {
      const src = ctx.createBufferSource();
      src.buffer = S[name];
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(dest);
      src.start(0, Math.random() * S[name].duration);
      return { src, g };
    };
    this.eng = {
      tone, shiftG, level,
      idle: layer('engine_idle', 0),
      on: ENGINE_ON.map(([n, f]) => layer(n, f)),
      off: ENGINE_OFF.map(([n, f]) => layer(n, f)),
      skid: loopTo('skid_loop', this.master),
      nitro: loopTo('nitro_loop', this.master),
    };
    // hand over from the fallback oscillators
    const t = ctx.currentTime;
    this.engGain.gain.setTargetAtTime(0, t, 0.1);
    this.skid.gain.setTargetAtTime(0, t, 0.1);
  }

  /** Play a decoded sample once. Returns the source (or null). */
  playSample(name, gain = 1, rate = 1, when = 0) {
    const b = this.samples?.[name];
    if (!this.ctx || !b) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.master);
    src.start(Math.max(this.ctx.currentTime, when));
    return src;
  }

  loopNoise(type, freq, q) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(this.master);
    src.start();
    return g;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  startEngine() {
    this.engineOn = true;
    Object.assign(this.st, { gear: null, lastRpm: this.st.rpm, t: 0, nitro: false });
  }

  stopEngine() {
    this.engineOn = false;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const g of [this.engGain, this.skid, this.wind, this.road, this.nitroN]) g.gain.setTargetAtTime(0, t, 0.1);
    if (this.eng) {
      this.eng.level.gain.setTargetAtTime(0, t, 0.12);
      this.eng.skid.g.gain.setTargetAtTime(0, t, 0.08);
      this.eng.nitro.g.gain.setTargetAtTime(0, t, 0.08);
    }
    this.st.nitro = false;
  }

  /**
   * Gear change: a short torque-cut dip and, on an upshift under throttle, a turbo blow-off; on a downshift
   * off-throttle, a couple of exhaust pops. Called automatically by updateEngine when the gear (or a big rpm
   * jump) changes, but can also be called directly. dir: +1 up, -1 down.
   */
  shift(dir = 1) {
    if (!this.ctx || !this.engineOn) return;
    const t = this.ctx.currentTime;
    if (this.eng) {
      const g = this.eng.shiftG.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      if (dir > 0) {
        g.linearRampToValueAtTime(0.3, t + 0.03);
        g.setValueAtTime(0.3, t + 0.1);
        g.linearRampToValueAtTime(1, t + 0.28);
      } else {
        g.linearRampToValueAtTime(0.6, t + 0.03);
        g.linearRampToValueAtTime(1, t + 0.16);
      }
    }
    if (dir > 0 && this.st.load > 0.5 && Math.random() < 0.75) this.blowoff(0.22 + Math.random() * 0.15);
    if (dir < 0 && this.st.load < 0.3) this.backfire(2);
  }

  /** Turbo blow-off valve "pssh" (real recording; noise fallback). */
  blowoff(gain = 0.3) {
    if (!this.ctx) return;
    if (this.samples) {
      this.playSample(Math.random() < 0.5 ? 'blowoff_1' : 'blowoff_2', gain, 0.9 + Math.random() * 0.2);
      return;
    }
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 2;
    f.frequency.setValueAtTime(6500, t);
    f.frequency.exponentialRampToValueAtTime(3000, t + 0.4);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain * 0.6, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.5);
  }

  /** Exhaust pops / crackle on lift-off: n short low-passed bursts with a click. */
  backfire(n = 3, gain = 0.35) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    let t = ctx.currentTime + 0.03;
    for (let i = 0; i < n; i++) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 700 + Math.random() * 1400;
      f.Q.value = 1.5;
      const g = ctx.createGain();
      const a = gain * (0.5 + Math.random() * 0.5);
      const d = 0.03 + Math.random() * 0.05;
      g.gain.setValueAtTime(a, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + d);
      src.connect(f).connect(g).connect(this.master);
      src.start(t, Math.random() * 1.5);
      src.stop(t + d + 0.02);
      t += 0.04 + Math.random() * 0.12;
    }
  }

  /**
   * Per-frame engine/tyre/wind update.
   * rpm 0..1 (fraction of redline), throttle 0..1 (or bool), nitro bool, skid 0..1, speedK = |speed|/maxSpeed.
   * gear (optional): current gear (number, or 'R'/'N'); a change triggers shift(). Without it, shifts are
   * inferred from rpm jumps (gearInfo drops rpm from ~1 to 0.25 on an upshift).
   */
  updateEngine(rpm, throttle, nitro, skid, speedK, gear) {
    if (!this.ctx || !this.engineOn) return;
    const t = this.ctx.currentTime;
    const st = this.st;
    const dt = st.t ? clamp(t - st.t, 0.001, 0.1) : 1 / 60;
    st.t = t;
    const thr = clamp(Number(throttle) || 0, 0, 1);
    rpm = clamp(Number.isFinite(rpm) ? rpm : 0.15, 0, 1.05);
    skid = clamp(skid || 0, 0, 1);
    speedK = clamp(speedK || 0, 0, 1.5);

    // standing still in neutral with the throttle down: free-rev instead of sitting at idle
    if (rpm <= 0.16 && speedK < 0.02 && thr > 0) rpm = 0.15 + thr * 0.55;

    // shift detection
    let shiftDir = 0;
    if (gear !== undefined) {
      const gn = gear === 'R' ? -1 : gear === 'N' ? 0 : Number(gear);
      if (st.gear !== null && gn > 0 && st.gear > 0 && gn !== st.gear) shiftDir = Math.sign(gn - st.gear);
      st.gear = gn;
    } else if (st.lastRpm > 0.75 && rpm < st.lastRpm - 0.35) shiftDir = 1;
    else if (rpm > st.lastRpm + 0.35 && st.lastRpm < 0.4 && speedK > 0.05) shiftDir = -1;
    // lift-off from high revs: pops and the odd blow-off
    st.popCd -= dt;
    if (st.load > 0.7 && thr < 0.2 && rpm > 0.65 && st.popCd <= 0) {
      this.backfire(2 + Math.floor(Math.random() * 3), 0.3);
      if (Math.random() < 0.5) this.blowoff(0.2);
      st.popCd = 1.2;
    }
    st.lastRpm = rpm;
    if (shiftDir) this.shift(shiftDir);

    // smoothed audio state
    st.rpm += (rpm - st.rpm) * Math.min(1, dt * (shiftDir > 0 ? 9 : 14));
    st.load += (thr - st.load) * Math.min(1, dt * (thr > st.load ? 10 : 6));
    const r = st.rpm;
    const load = st.load;

    if (this.eng) {
      const E = this.eng;
      const f = freqFor(r);
      const idleW = clamp((0.245 - r) / 0.075, 0, 1);
      const runW = Math.sqrt(1 - idleW * idleW);
      const onW = Math.sin(load * Math.PI / 2) * runW;
      const offW = Math.cos(load * Math.PI / 2) * runW * 0.75;
      const wOn = layerWeights(ENGINE_ON, f);
      const wOff = layerWeights(ENGINE_OFF, f);
      const k = 0.04;
      E.on.forEach((l, i) => {
        l.g.gain.setTargetAtTime(wOn[i] * onW, t, k);
        l.src.playbackRate.setTargetAtTime(f / l.f0, t, 0.02);
      });
      E.off.forEach((l, i) => {
        l.g.gain.setTargetAtTime(wOff[i] * offW, t, k);
        l.src.playbackRate.setTargetAtTime(f / l.f0, t, 0.02);
      });
      E.idle.g.gain.setTargetAtTime(idleW * (0.9 + load * 0.3), t, k);
      E.idle.src.playbackRate.setTargetAtTime(1 + clamp(r - 0.15, 0, 0.4) * 2.2, t, 0.03);
      // throttle opens the tone up; off-load is darker and quieter
      E.tone.frequency.setTargetAtTime(1500 + 5500 * load + 2500 * r + (nitro ? 2000 : 0), t, 0.06);
      E.level.gain.setTargetAtTime((0.3 + 0.28 * load + 0.14 * r) * (nitro ? 1.15 : 1), t, 0.05);
      // tyres
      E.skid.g.gain.setTargetAtTime(skid * skid * 0.3 + skid * 0.08, t, 0.05);
      E.skid.src.playbackRate.setTargetAtTime(0.85 + 0.2 * skid + 0.1 * Math.min(1, speedK), t, 0.1);
      // nitro: start / loop / end
      if (nitro && !st.nitro) this.playSample('nitro_start', 0.3);
      if (!nitro && st.nitro) this.playSample('nitro_end', 0.25);
      E.nitro.g.gain.setTargetAtTime(nitro ? 0.2 : 0, t, nitro ? 0.15 : 0.05);
      this.nitroN.gain.setTargetAtTime(nitro ? 0.08 : 0, t, 0.08);
    } else {
      const f = 42 + r * 165;
      for (const { o, mul } of this.oscs) o.frequency.setTargetAtTime(f * mul, t, 0.03);
      this.engFilter.frequency.setTargetAtTime(350 + (load > 0.5 ? 2200 : 700) * r, t, 0.05);
      this.engGain.gain.setTargetAtTime(0.06 + 0.1 * load + 0.03 * (1 - load) + r * 0.04, t, 0.05);
      this.skid.gain.setTargetAtTime(skid * 0.22, t, 0.05);
      this.nitroN.gain.setTargetAtTime(nitro ? 0.25 : 0, t, 0.05);
    }
    st.nitro = !!nitro;
    this.wind.gain.setTargetAtTime(speedK * speedK * 0.1, t, 0.1);
    this.road.gain.setTargetAtTime(Math.min(1, speedK) * 0.12, t, 0.1);
  }

  crash(intensity) {
    if (!this.ctx) return;
    intensity = clamp(intensity || 0, 0, 1);
    if (this.samples) {
      const heavy = intensity > 0.4;
      const pool = heavy ? ['crash_heavy_1', 'crash_heavy_2', 'crash_heavy_3'] : ['crash_light_1', 'crash_light_2'];
      const name = pool[Math.floor(Math.random() * pool.length)];
      this.playSample(name, 0.25 + intensity * 0.75, 0.85 + Math.random() * 0.25);
      if (intensity > 0.7) this.playSample('crash_light_2', 0.3 * intensity, 0.8, this.ctx.currentTime + 0.05);
    }
    // body thump (noise burst) under the sample, or on its own as the fallback
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = this.samples ? 250 + intensity * 400 : 600 + intensity * 1500;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime((0.5 * intensity + 0.1) * (this.samples ? 0.6 : 1), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.4);
  }

  beep(high) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = high ? 880 : 440;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    const d = high ? 0.6 : 0.25;
    g.gain.setValueAtTime(0.15, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + d);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + d);
  }

  click() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = 1200;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.07);
  }

  cash() {
    if (!this.ctx) return;
    [988, 1319].forEach((fr, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = fr;
      const g = this.ctx.createGain();
      const t = this.ctx.currentTime + i * 0.08;
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 0.32);
    });
  }

  // ---------------------------------------------------------------- background music
  // A light, looping synth track (Am-F-C-G): soft pads, plucked arpeggio, bass, gentle beat.

  setMusicVolume(v) {
    this.musicVolume = v;
    if (this.musicGain) this.musicGain.gain.setTargetAtTime(v * (this.ducked ? 0.4 : 1), this.ctx.currentTime, 0.2);
  }

  duck(on) {
    this.ducked = on;
    this.setMusicVolume(this.musicVolume ?? 0.5);
  }

  startMusic() {
    if (!this.ctx || this.musicOn) return;
    const ctx = this.ctx;
    this.musicOn = true;
    this.musicVolume ??= 0.5;
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0;
    this.musicGain.gain.setTargetAtTime(this.musicVolume * (this.ducked ? 0.4 : 1), ctx.currentTime, 1.5);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2600;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.39;
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    tone.connect(this.musicGain);
    tone.connect(delay);
    delay.connect(fb).connect(delay);
    delay.connect(wet).connect(this.musicGain);
    this.musicGain.connect(this.master);
    this.musicIn = tone;
    this.step = 0;
    this.nextNote = ctx.currentTime + 0.2;
    this.musicTimer = setInterval(() => this.scheduleMusic(), 60);
  }

  stopMusic() {
    if (!this.musicOn) return;
    this.musicOn = false;
    clearInterval(this.musicTimer);
    const g = this.musicGain;
    g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
    setTimeout(() => g.disconnect(), 2000);
  }

  scheduleMusic() {
    const eighth = 60 / 92 / 2;
    while (this.nextNote < this.ctx.currentTime + 0.25) {
      this.playStep(this.step, this.nextNote, eighth);
      this.nextNote += eighth;
      this.step++;
    }
  }

  playStep(step, t, e) {
    const chords = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 66]];
    const ch = chords[Math.floor(step / 16) % 4];
    const f = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const s = step % 16;
    if (s === 0) {
      for (const n of ch.slice(0, 3)) this.pad(f(n), t, e * 16);
      this.bass(f(ch[0] - 24), t, e * 6);
    }
    if (s === 8) this.bass(f(ch[0] - 24), t, e * 4);
    if (s === 12) this.bass(f(ch[2] - 24), t, e * 3);
    const arp = [0, 2, 1, 3, 2, 1, 3, 2];
    if (step % 2 === 0 || s > 11) this.pluck(f(ch[arp[step % 8]] + 12), t, e * 2);
    if (Math.floor(step / 64) % 2 === 1) { // beat comes in every other phrase
      if (s % 4 === 0) this.kick(t);
      if (s % 2 === 1) this.hat(t);
    }
  }

  voice(type, freq, t, dur, vol, attack, cutoff, detune = 0) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp).connect(g).connect(this.musicIn);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  pad(freq, t, dur) {
    this.voice('sawtooth', freq, t, dur, 0.018, 0.9, 900, -7);
    this.voice('sawtooth', freq, t, dur, 0.018, 0.9, 900, 7);
  }

  pluck(freq, t, dur) { this.voice('triangle', freq, t, dur, 0.05, 0.005, 3000); }

  bass(freq, t, dur) { this.voice('sine', freq, t, dur, 0.11, 0.02, 400); }

  kick(t) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(this.musicIn);
    o.start(t);
    o.stop(t + 0.3);
  }

  hat(t) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.025, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    src.connect(hp).connect(g).connect(this.musicIn);
    src.start(t, Math.random());
    src.stop(t + 0.06);
  }

  // ---------------------------------------------------------------- rain bed (filtered noise)
  startRain() {
    if (!this.ctx || this.rainGain) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 900;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 7000;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    this.rainGain.gain.setTargetAtTime(0.12, ctx.currentTime, 1.5);
    src.connect(hp).connect(lp).connect(this.rainGain).connect(this.master);
    src.start();
    this.rainSrc = src;
  }

  stopRain() {
    if (!this.rainGain) return;
    const g = this.rainGain, s = this.rainSrc;
    g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
    setTimeout(() => { try { s.stop(); } catch { /* already stopped */ } g.disconnect(); }, 1500);
    this.rainGain = null;
  }
}
