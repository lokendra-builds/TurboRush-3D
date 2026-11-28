import * as THREE from 'three';

function softDot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** GPU point particles with per-particle size, colour and alpha (tyre smoke, dust, sparks). */
export class Particles {
  constructor(scene, max = 1500, additive = false) {
    this.max = max;
    this.count = 0;
    this.items = [];
    const g = (this.geo = new THREE.BufferGeometry());
    this.aPos = new Float32Array(max * 3);
    this.aCol = new Float32Array(max * 3);
    this.aSize = new Float32Array(max);
    this.aAlpha = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.aPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.aCol, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('psize', new THREE.BufferAttribute(this.aSize, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('palpha', new THREE.BufferAttribute(this.aAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      uniforms: { map: { value: softDot() }, scale: { value: window.innerHeight } },
      vertexShader: /* glsl */ `
        attribute vec3 pcolor; attribute float psize; attribute float palpha;
        uniform float scale;
        varying vec3 vCol; varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = psize * scale / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv;
          vCol = pcolor; vAlpha = palpha;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        varying vec3 vCol; varying float vAlpha;
        void main() {
          float a = texture2D(map, gl_PointCoord).a * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vCol, a);
        }`,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    scene.add(this.points);
  }

  setScale(px) {
    this.material.uniforms.scale.value = px;
  }

  emit(x, y, z, vx, vy, vz, life, size, grow, r, g, b, alpha) {
    if (this.items.length >= this.max) return;
    this.items.push({ x, y, z, vx, vy, vz, life, max: life, size, grow, r, g, b, alpha });
  }

  update(dt) {
    const it = this.items;
    for (let i = it.length - 1; i >= 0; i--) {
      const p = it[i];
      p.life -= dt;
      if (p.life <= 0) {
        it[i] = it[it.length - 1];
        it.pop();
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 1 - dt * 1.5;
      p.vz *= 1 - dt * 1.5;
      p.size += p.grow * dt;
    }
    for (let i = 0; i < it.length; i++) {
      const p = it[i];
      const k = p.life / p.max;
      this.aPos[i * 3] = p.x;
      this.aPos[i * 3 + 1] = p.y;
      this.aPos[i * 3 + 2] = p.z;
      this.aCol[i * 3] = p.r;
      this.aCol[i * 3 + 1] = p.g;
      this.aCol[i * 3 + 2] = p.b;
      this.aSize[i] = p.size;
      this.aAlpha[i] = p.alpha * Math.min(1, k * 2.5) * Math.min(1, (1 - k) * 8 + 0.2);
    }
    const g = this.geo;
    for (const name of ['position', 'pcolor', 'psize', 'palpha']) g.attributes[name].needsUpdate = true;
    g.setDrawRange(0, it.length);
  }

  dispose() {
    this.geo.dispose();
    this.material.dispose();
    this.points.removeFromParent();
  }
}

/** Smooth chase / near / hood cameras with speed-dependent FOV and impact shake. */
export class ChaseCamera {
  constructor(camera) {
    this.camera = camera;
    this.mode = 0;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.shake = 0;
    this.initialized = false;
    this._eye = new THREE.Vector3();
    this._ahead = new THREE.Vector3();
  }

  static MODES = [
    { dist: 7.2, height: 2.3, look: 1.1, ahead: 5 },
    { dist: 5.0, height: 1.7, look: 0.9, ahead: 6 },
    { dist: -0.3, height: 1.15, look: 1.05, ahead: 20, hood: true },
    { cockpit: true, hood: true },
  ];

  next(car) {
    do {
      this.mode = (this.mode + 1) % ChaseCamera.MODES.length;
    } while (ChaseCamera.MODES[this.mode].cockpit && !car?.model.cockpit); // cockpit only for cars with an interior
    this.initialized = false;
  }

  update(dt, car, maxSpeed, track = null) {
    const m = ChaseCamera.MODES[this.mode];
    if (m.cockpit && car.model.cockpit) {
      const eye = car.model.body.localToWorld(this._eye.copy(car.model.cockpit));
      const ahead = car.model.body.localToWorld(this._ahead.set(car.model.cockpit.x, car.model.cockpit.y - 0.15, car.model.cockpit.z + 20));
      this.shake = Math.max(0, this.shake - dt * 2.5);
      const sh = this.shake * this.shake * 0.15 + Math.min(1, Math.abs(car.speed) / maxSpeed) ** 2 * 0.006;
      this.camera.position.set(eye.x + (Math.random() - 0.5) * sh, eye.y + (Math.random() - 0.5) * sh, eye.z);
      this.camera.lookAt(ahead);
      const fov = 68 + Math.min(1, Math.abs(car.speed) / maxSpeed) * 10 + (car.nitroActive ? 6 : 0);
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 4);
      this.camera.near = 0.05;
      this.camera.updateProjectionMatrix();
      return;
    }
    if (this.camera.near !== 0.1) { this.camera.near = 0.1; this.camera.updateProjectionMatrix(); }
    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    // camera trails the velocity direction a little when drifting
    const sp = Math.hypot(car.vx, car.vz);
    let dx = fx, dz = fz;
    if (sp > 4 && !m.hood) {
      const k = 0.35;
      dx = fx * (1 - k) + (car.vx / sp) * k;
      dz = fz * (1 - k) + (car.vz / sp) * k;
      const l = Math.hypot(dx, dz);
      dx /= l; dz /= l;
    }
    const speedK = Math.min(1, Math.abs(car.speed) / maxSpeed);
    // longitudinal g: the camera hangs back when accelerating and swings in under braking
    const acc = (car.speed - (this.prevSpeed ?? car.speed)) / Math.max(dt, 1e-4);
    this.prevSpeed = car.speed;
    this.accel = (this.accel ?? 0) + (THREE.MathUtils.clamp(acc, -30, 30) - (this.accel ?? 0)) * Math.min(1, dt * 3);
    const surge = m.hood ? 0 : THREE.MathUtils.clamp(this.accel * 0.03, -0.7, 0.9);
    const dist = m.dist + (m.hood ? 0 : speedK * 1.0) + surge;
    const tx = car.pos.x - dx * dist;
    const tz = car.pos.z - dz * dist;
    const ty = car.pos.y + m.height - (m.hood ? 0 : speedK * 0.3);
    const lx = car.pos.x + fx * m.ahead;
    const lz = car.pos.z + fz * m.ahead;
    const ly = car.pos.y + m.look;
    if (!this.initialized) {
      this.pos.set(tx, ty, tz);
      this.look.set(lx, ly, lz);
      this.initialized = true;
    }
    const a = m.hood ? 1 : 1 - Math.exp(-dt * 9);
    this.pos.x += (tx - this.pos.x) * a;
    this.pos.y += (ty - this.pos.y) * a;
    this.pos.z += (tz - this.pos.z) * a;
    const b = m.hood ? 1 : 1 - Math.exp(-dt * 14);
    this.look.x += (lx - this.look.x) * b;
    this.look.y += (ly - this.look.y) * b;
    this.look.z += (lz - this.look.z) * b;

    // road buzz rises with speed; kerbs and dirt rattle the camera; impacts add a decaying shake
    this.t = (this.t ?? 0) + dt;
    const rumble = this.surface(car, track);
    this.shake = Math.max(0, this.shake - dt * 2.5);
    const t = this.t;
    const buzz = speedK * speedK * 0.035 + rumble * (0.03 + speedK * 0.06) + (car.nitroActive ? 0.025 : 0);
    const n1 = Math.sin(t * 37.0) * 0.6 + Math.sin(t * 59.0 + 1.3) * 0.4;
    const n2 = Math.sin(t * 41.0 + 2.1) * 0.6 + Math.sin(t * 67.0 + 0.4) * 0.4;
    const hit = this.shake * this.shake * 0.5;
    this.camera.position.set(
      this.pos.x + n1 * buzz * 0.5 + (Math.random() - 0.5) * hit,
      this.pos.y + n2 * buzz + (Math.random() - 0.5) * hit,
      this.pos.z + (Math.random() - 0.5) * hit,
    );
    this.camera.lookAt(this.look);
    // lean into corners a touch
    this.roll = (this.roll ?? 0) + ((m.hood ? 0.5 : 1) * -car.steer * speedK * 0.035 - (this.roll ?? 0)) * Math.min(1, dt * 3);
    this.camera.rotateZ(this.roll);
    const fov = 58 + Math.pow(speedK, 1.4) * 20 + (car.nitroActive ? 10 : 0);
    this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * (car.nitroActive ? 6 : 3));
    this.camera.updateProjectionMatrix();
  }

  /** 0 on clean asphalt, ~1 on kerbs, ~0.8 on dirt / run-off. */
  surface(car, track) {
    if (!track) return 0;
    const lat = Math.abs(car.lateral ?? 0);
    if (track.kerbWidth > 0 && lat > track.roadHalf && lat < track.roadHalf + track.kerbWidth) return 1;
    if (car.offroad) return 0.8;
    return track.bumpy ? 0.35 : 0;
  }

  bump(amount) {
    this.shake = Math.min(1, this.shake + amount);
  }
}
