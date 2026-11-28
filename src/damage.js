import * as THREE from 'three';

/**
 * Cosmetic car damage: dents (vertex displacement on per-car geometry copies), paint scuffs and
 * scratches, cracked glass, broken headlights, flying debris and wall-scrape sparks.
 * All deformation work happens on impact events only (rate limited per car); nothing per frame
 * except the debris pool and scrape checks.
 *
 * A vec4 `dmg` attribute carries (amount, body-space position) to the shaders; meshes that were
 * never hit share one zero buffer per template geometry.
 */

const MAX_DENT = 0.18; // m: per-vertex cap so cars never look wrecked
const COOLDOWN = 0.12; // s between deforming hits on one car
const _v = new THREE.Vector3();
const _c = new THREE.Vector3();
const _u = new THREE.Vector3();
const _n = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();

const NOISE = /* glsl */ `
  float dHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
  float dNoise(vec3 p) { vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(dHash(i), dHash(i + vec3(1,0,0)), f.x), mix(dHash(i + vec3(0,1,0)), dHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(dHash(i + vec3(0,0,1)), dHash(i + vec3(1,0,1)), f.x), mix(dHash(i + vec3(0,1,1)), dHash(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

// paint: dark scuffs, bright bare-metal scratch streaks, rougher and duller clear coat
const PAINT_FRAG = /* glsl */ `
  float dmgR = 0.0;
  float dm = clamp(vDmg.x, 0.0, 1.0);
  if (dm > 0.002) {
    vec3 q = vDmg.yzw;
    // thin hairline scratches: warped parallel lines, broken into short segments
    float wob = dNoise(q * 5.0) * 5.0;
    float l1 = pow(1.0 - abs(sin(dot(q, vec3(1.2, 0.35, 0.9)) * 85.0 + wob)), 40.0);
    float l2 = pow(1.0 - abs(sin(dot(q, vec3(-0.8, 0.5, 1.3)) * 120.0 + wob * 1.3)), 60.0);
    float seg = smoothstep(0.45, 0.7, dNoise(q * vec3(3.0, 7.0, 3.0) + 11.0));
    float scr = max(l1, l2 * 0.7) * seg * smoothstep(0.1, 0.55, dm);
    float scuff = dm * (0.45 + 0.55 * dNoise(q * 8.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.42 + vec3(0.025), scuff * 0.55);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.5 + vec3(0.3), scr * 0.55);
    dmgR = scuff * 0.35 + scr * 0.25;
  }`;

// glass: frosting plus voronoi crack lines where the hit was hard
const GLASS_FRAG = /* glsl */ `
  float dmgR = 0.0;
  float dm = clamp(vDmg.x, 0.0, 1.0);
  if (dm > 0.05) {
    vec3 p = vDmg.yzw * 11.0;
    vec3 ip = floor(p); vec3 fp = fract(p);
    float f1 = 8.0, f2 = 8.0;
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
      vec3 g = vec3(float(i), float(j), float(k));
      vec3 o = vec3(dHash(ip + g), dHash(ip + g + 7.1), dHash(ip + g + 13.7));
      float d = length(g + o - fp);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    float line = 1.0 - smoothstep(0.0, 0.07, f2 - f1);
    float crack = line * smoothstep(0.08, 0.5, dm);
    diffuseColor.rgb = mix(diffuseColor.rgb + vec3(0.06) * dm, vec3(0.8, 0.83, 0.85), crack * 0.75);
    diffuseColor.a = max(diffuseColor.a, crack * 0.85);
    dmgR = dm * 0.25 + crack * 0.5;
  }`;

function wrapMaterial(mat, kind) {
  if (mat.userData.dmgWrapped) return;
  mat.userData.dmgWrapped = true;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 dmg;\nvarying vec4 vDmg;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDmg = dmg;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vDmg;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${kind === 'glass' ? GLASS_FRAG : PAINT_FRAG}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + dmgR, 0.0, 1.0);')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= 1.0 - clamp(dmgR * 1.6, 0.0, 0.8);
          material.clearcoatRoughness = clamp(material.clearcoatRoughness + dmgR, 0.0, 1.0);
        #endif`);
  };
  mat.customProgramCacheKey = () => `${prevKey}|dmg-${kind}`;
  mat.needsUpdate = true;
}

/** One shared all-zero `dmg` attribute per (template) geometry, so wrapped materials always have it bound. */
function zeroDmg(g) {
  if (g.attributes.dmg) return;
  g.setAttribute('dmg', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4), 4));
}

/** Small instanced pool of tumbling shards (paint, plastic, glass). */
class Debris {
  constructor(scene, max = 90) {
    const g = new THREE.TetrahedronGeometry(1);
    g.scale(1, 0.25, 0.7);
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.3 }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    scene.add(this.mesh);
    this.max = max;
    this.items = [];
  }

  emit(p, vel, size, color, ground) {
    if (this.items.length >= this.max) this.items.shift();
    this.items.push({
      p: p.clone(), v: vel.clone(), size, color: color.clone(), ground, life: 2.5 + Math.random() * 1.5,
      rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
      spin: new THREE.Vector3((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20),
    });
  }

  update(dt) {
    const it = this.items;
    for (let i = it.length - 1; i >= 0; i--) {
      const d = it[i];
      d.life -= dt;
      if (d.life <= 0) { it.splice(i, 1); continue; }
      d.v.y -= 9.81 * dt;
      d.p.addScaledVector(d.v, dt);
      if (d.p.y < d.ground + d.size * 0.3) {
        d.p.y = d.ground + d.size * 0.3;
        if (d.v.y < 0) d.v.y *= -0.3;
        d.v.x *= 0.55; d.v.z *= 0.55;
        d.spin.multiplyScalar(0.5);
        if (Math.abs(d.v.y) < 0.4) { d.v.y = 0; d.rot.x = d.rot.z = 0; } // lie flat
      }
      d.rot.x += d.spin.x * dt; d.rot.y += d.spin.y * dt; d.rot.z += d.spin.z * dt;
    }
    for (let i = 0; i < it.length; i++) {
      const d = it[i];
      const k = d.size * Math.min(1, d.life / 0.6);
      _m.compose(d.p, _q.setFromEuler(d.rot), _s.set(k, k, k));
      this.mesh.setMatrixAt(i, _m);
      this.mesh.setColorAt(i, d.color);
    }
    this.mesh.count = it.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

export class Damage {
  static enabled = true;

  constructor(race) {
    this.race = race;
    this.enabled = Damage.enabled;
    this.debris = new Debris(race.scene);
    this.state = new Map();
    for (const c of race.cars) this.add(c);
  }

  /** Index a car's body meshes in body space and prepare its own materials. */
  add(car) {
    const m = car.model;
    m.root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(m.body.matrixWorld).invert();
    const own = new Set((m.ownMats ?? [m.paint, m.paint2, m.glass]).filter(Boolean));
    const meshes = [];
    const box = new THREE.Box3();
    m.body.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || !o.geometry?.attributes.position) return;
      if (Array.isArray(o.material) || o.material.isMeshBasicMaterial || o.geometry.morphAttributes?.position) return;
      for (let p = o; p && p !== m.body; p = p.parent) if (!p.visible) return;
      const g = o.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const toBody = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      const sphere = g.boundingSphere.clone().applyMatrix4(toBody);
      const scale = toBody.getMaxScaleOnAxis();
      const bb = (g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox)).clone().applyMatrix4(toBody);
      if (!o.material.transparent) box.union(bb);
      const glass = o.material === m.glass;
      const kind = glass ? 'glass' : own.has(o.material) ? 'paint' : null;
      meshes.push({ mesh: o, toBody, fromBody: toBody.clone().invert(), sphere, scale, center: bb.getCenter(new THREE.Vector3()), kind, cloned: false, acc: null });
    });
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 0.7, 0), new THREE.Vector3(m.width ?? 1.9, 1.3, m.length ?? 4.5));
    // outline: outermost solid surface per heading at bumper/door height, so dents land on real panels
    const BINS = 48, ext = new Float32Array(BINS);
    const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
    const y0 = box.min.y + (box.max.y - box.min.y) * 0.2, y1 = box.min.y + (box.max.y - box.min.y) * 0.7;
    for (const e of meshes) {
      if (e.mesh.material.transparent) continue;
      const pos = e.mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        _v.fromBufferAttribute(pos, i).applyMatrix4(e.toBody);
        if (_v.y < y0 || _v.y > y1) continue;
        const x = _v.x - cx, z = _v.z - cz;
        const bin = Math.floor(((Math.atan2(x, z) / (Math.PI * 2)) + 1) * BINS) % BINS;
        const r = Math.hypot(x, z);
        if (r > ext[bin]) ext[bin] = r;
      }
    }
    // headlights / lenses: emissive or see-through parts in the front quarter (not the windows)
    const front = box.max.z - (box.max.z - box.min.z) * 0.25;
    const lights = meshes.filter((e) => e.center.z > front && e.mesh.material !== m.glass &&
      (e.mesh.material === m.headMat || e.mesh.material.transparent));
    const st = { car, meshes, box, ext, lights, broken: { [-1]: false, [1]: false }, cool: 0, scrape: 0, scrapeHit: 0 };
    this.state.set(car, st);
    if (!this.enabled) return;
    for (const e of meshes) if (e.kind) wrapMaterial(e.mesh.material, e.kind);
    // every mesh drawn with a wrapped material needs the attribute bound (wheels may use paint too)
    m.root.traverse((o) => { if (o.isMesh && o.material?.userData?.dmgWrapped && o.geometry?.attributes.position) zeroDmg(o.geometry); });
  }

  /** Impact from physics: v = closing speed (m/s), (nx, nz) = world direction towards what was hit. */
  hit(car, v, nx, nz) {
    const st = this.state.get(car);
    if (!st || nx === undefined) return;
    const yaw = car.yaw;
    const dx = nx * Math.cos(yaw) - nz * Math.sin(yaw);
    const dz = nx * Math.sin(yaw) + nz * Math.cos(yaw);
    const pt = this.contact(st, dx, dz);
    const world = car.model.body.localToWorld(pt.clone());
    if (st.cool > 0 && v < (st.lastV ?? 0) * 1.5) return;
    st.cool = COOLDOWN;
    st.lastV = v;
    this.sparks(car, world, nx, nz, v);
    if (!this.enabled) return;
    const depth = THREE.MathUtils.clamp((v - 3) * 0.008, 0, 0.13);
    const radius = 0.6 + Math.min(0.35, v * 0.015);
    const scratch = THREE.MathUtils.clamp(v / 22, 0.12, 0.7);
    const crack = v > 9 ? Math.min(1, (v - 9) / 9) : 0;
    this.deform(st, pt, _u.set(-dx, 0, -dz), depth, radius, scratch, crack);
    if (v > 6) this.shatter(car, world, nx, nz, v, crack > 0.3);
    // a hard hit on the nose breaks the headlight on that side
    if (dz > 0.55 && v > 10) {
      const side = pt.x >= 0 ? 1 : -1;
      if (!st.broken[side]) this.breakLight(st, side, world, nx, nz);
    }
  }

  /** Where a ray from the body centre in direction (dx, dz) meets the outer panels, about bumper/door height. */
  contact(st, dx, dz) {
    const b = st.box;
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    const hw = (b.max.x - b.min.x) / 2, hl = (b.max.z - b.min.z) / 2;
    const BINS = st.ext.length;
    const bin = Math.floor(((Math.atan2(dx, dz) / (Math.PI * 2)) + 1) * BINS) % BINS;
    const t = st.ext[bin] || Math.min(hw / Math.max(1e-3, Math.abs(dx)), hl / Math.max(1e-3, Math.abs(dz)));
    const y = b.min.y + (b.max.y - b.min.y) * (0.32 + Math.random() * 0.14);
    return new THREE.Vector3(cx + dx * t * 0.97, y, cz + dz * t * 0.97);
  }

  /** Push vertices near `c` (body space) along `u`, with smooth falloff; normals follow analytically. */
  deform(st, c, u, depth, R, scratch, crack) {
    let budget = 300000; // vertex visits per hit
    const R2s = (R * 1.35) ** 2; // scuffs spread a bit wider than the dent
    for (const e of st.meshes) {
      if (e.sphere.center.distanceTo(c) > e.sphere.radius + R * 1.35) continue;
      const g0 = e.mesh.geometry;
      const n = g0.attributes.position.count;
      if ((budget -= n) < 0) break;
      const glass = e.kind === 'glass';
      const amt = glass ? crack : scratch;
      if (!e.cloned) this.cloneMesh(e);
      const g = e.mesh.geometry;
      const pos = g.attributes.position;
      const nor = g.attributes.normal;
      const dmg = e.kind ? g.attributes.dmg : null;
      // body-space centre/direction into this mesh's local space
      const lc = _c.copy(c).applyMatrix4(e.fromBody);
      const lu = _v.copy(u).transformDirection(e.fromBody);
      const s = e.scale;
      const Rl = R / s, Rl2 = Rl * Rl, Rs2 = R2s / (s * s);
      const a = (depth * (glass ? 0.6 : 1)) / s;
      const cap = MAX_DENT / s;
      let moved = false, marked = false;
      for (let i = 0; i < n; i++) {
        const px = pos.getX(i) - lc.x, py = pos.getY(i) - lc.y, pz = pos.getZ(i) - lc.z;
        const r2 = px * px + py * py + pz * pz;
        if (r2 > Rs2) continue;
        if (dmg && amt > 0) {
          const k = 1 - r2 / Rs2;
          dmg.setX(i, Math.min(1, dmg.getX(i) + amt * k * k));
          marked = true;
        }
        if (r2 >= Rl2 || a <= 0) continue;
        const q = 1 - r2 / Rl2;
        // crumple: wrinkles of ~0.3 m so dents read as bent metal, not a smooth bowl
        const X = pos.getX(i) * s, Y = pos.getY(i) * s, Z = pos.getZ(i) * s;
        const al = 20 * (0.8 * X + 0.6 * Y), be = 18 * Z;
        const sa = Math.sin(al), sb = Math.sin(be);
        const w = 1 + 0.35 * sa * sb;
        const full = a * q * q * w;
        let gv = full;
        const left = cap - e.acc[i];
        if (left <= 0) continue;
        if (gv > left) gv = left;
        e.acc[i] += gv;
        pos.setXYZ(i, pos.getX(i) + lu.x * gv, pos.getY(i) + lu.y * gv, pos.getZ(i) + lu.z * gv);
        if (nor) {
          // first-order normal update for x' = x + u g(x):  n' = n - grad(g) (u . n)
          _n.fromBufferAttribute(nor, i);
          const un = lu.x * _n.x + lu.y * _n.y + lu.z * _n.z;
          const r = (gv / full) * a * un; // capped vertices bend less
          const ca = 0.35 * s * Math.cos(al) * sb, cb = 0.35 * s * sa * Math.cos(be);
          const radial = (-4 * q * w) / Rl2; // d(q^2)/dp = -4 q p / R^2
          const gx = q * q * ca * 16 + radial * px, gy = q * q * ca * 12 + radial * py, gz = q * q * cb * 18 + radial * pz;
          _n.set(_n.x - gx * r, _n.y - gy * r, _n.z - gz * r).normalize();
          nor.setXYZ(i, _n.x, _n.y, _n.z);
        }
        moved = true;
      }
      if (moved) { pos.needsUpdate = true; if (nor) nor.needsUpdate = true; }
      if (marked) dmg.needsUpdate = true;
    }
  }

  /** Give a mesh its own geometry copy (templates share geometry between cars) and a real `dmg` buffer. */
  cloneMesh(e) {
    const g = e.mesh.geometry.clone();
    const pos = g.attributes.position;
    if (e.kind) {
      const arr = new Float32Array(pos.count * 4);
      for (let i = 0; i < pos.count; i++) {
        _v.fromBufferAttribute(pos, i).applyMatrix4(e.toBody);
        arr[i * 4 + 1] = _v.x; arr[i * 4 + 2] = _v.y; arr[i * 4 + 3] = _v.z;
      }
      g.setAttribute('dmg', new THREE.BufferAttribute(arr, 4));
    }
    e.mesh.geometry = g;
    e.acc = new Float32Array(pos.count);
    e.cloned = true;
  }

  breakLight(st, side, world, nx, nz) {
    st.broken[side] = true;
    const m = st.car.model;
    const both = st.broken[-1] && st.broken[1];
    let deadHead = null, deadLens = null;
    for (const e of st.lights) {
      const s = e.center.x > 0.12 ? 1 : e.center.x < -0.12 ? -1 : 0;
      if (s !== side && !(s === 0 && both)) continue;
      const mat = e.mesh.material;
      if (mat === m.headMat || mat.emissiveIntensity > 0.5) {
        deadHead ??= new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.6, metalness: 0.4, emissive: 0x99a4b0, emissiveIntensity: 0.04 });
        e.mesh.material = deadHead;
      } else {
        deadLens ??= new THREE.MeshPhysicalMaterial({ color: 0xc8ccd2, roughness: 0.55, metalness: 0, transparent: true, opacity: 0.5, depthWrite: false });
        e.mesh.material = deadLens;
      }
    }
    // night/rain headlight beams on that side go out (or dim, for single-beam AI cars)
    for (const l of m.root.children) {
      if (!l.isSpotLight) continue;
      const lx = l.position.x;
      if (Math.abs(lx) < 0.1) l.intensity *= 0.5;
      else if (Math.sign(lx) === side) l.intensity = 0;
    }
    const glassCol = new THREE.Color(0xdfe8ee);
    for (let i = 0; i < 7; i++) this.debris.emit(world, this.flyVel(st.car, nx, nz, 4), 0.03 + Math.random() * 0.03, glassCol, st.car.pos.y);
  }

  flyVel(car, nx, nz, k) {
    // shards bounce back off the obstacle, keep some of the car's speed and pop upwards
    return new THREE.Vector3(
      car.vx * 0.6 - nx * k * (0.5 + Math.random()) + (Math.random() - 0.5) * k,
      1.5 + Math.random() * k * 0.8,
      car.vz * 0.6 - nz * k * (0.5 + Math.random()) + (Math.random() - 0.5) * k,
    );
  }

  shatter(car, world, nx, nz, v, glass) {
    if (car.pos.distanceToSquared(this.race.camera.position) > 80 * 80) return;
    const paint = car.model.paint?.color ?? new THREE.Color(0x888888);
    const plastic = new THREE.Color(0x141416);
    const glassCol = new THREE.Color(0xd6e2ea);
    const n = Math.min(14, Math.floor((v - 4) * 0.7));
    for (let i = 0; i < n; i++) {
      const r = Math.random();
      const col = glass && r < 0.3 ? glassCol : r < 0.65 ? paint : plastic;
      this.debris.emit(world, this.flyVel(car, nx, nz, 3 + v * 0.15), 0.05 + Math.random() * 0.07, col, car.pos.y);
    }
  }

  /** Bigger impact sparks from the contact point, flung along the car's motion and off the obstacle. */
  sparks(car, p, nx, nz, v) {
    if (car.pos.distanceToSquared(this.race.camera.position) > 90 * 90) return;
    const n = Math.min(45, Math.floor(v * 1.6));
    for (let i = 0; i < n; i++) {
      const hot = Math.random() < 0.35;
      const k = 3 + Math.random() * (4 + v * 0.3);
      this.race.sparks.emit(
        p.x + (Math.random() - 0.5) * 0.4, p.y + (Math.random() - 0.5) * 0.3, p.z + (Math.random() - 0.5) * 0.4,
        car.vx * 0.7 - nx * k + (Math.random() - 0.5) * k, Math.random() * k * 0.6, car.vz * 0.7 - nz * k + (Math.random() - 0.5) * k,
        0.18 + Math.random() * 0.45, 0.05 + Math.random() * 0.11, -0.1,
        hot ? 3.2 : 3.0, hot ? 2.6 : 1.3, hot ? 1.8 : 0.35, 1,
      );
    }
  }

  update(dt) {
    this.debris.update(dt);
    const track = this.race.track;
    const cam = this.race.camera.position;
    for (const st of this.state.values()) {
      const car = st.car;
      st.cool = Math.max(0, st.cool - dt);
      // sustained wall contact: grind sparks + slowly spreading scuffs
      const limit = track.wallOffset - car.model.width * 0.55;
      const sp = Math.hypot(car.vx, car.vz);
      const touching = Math.abs(car.lateral ?? 0) >= limit - 0.12 && sp > 5 && !car.air; // rebounds leave a small gap
      st.scrape = touching ? st.scrape + dt : 0;
      if (!touching || st.scrape < 0.05) continue;
      const side = Math.sign(car.lateral);
      const wn = track.normals[car.trackIndex];
      const nx = wn.x * side, nz = wn.z * side;
      const yaw = car.yaw;
      const dx = nx * Math.cos(yaw) - nz * Math.sin(yaw);
      const dz = nx * Math.sin(yaw) + nz * Math.cos(yaw);
      const pt = this.contact(st, dx, dz);
      const b = st.box;
      pt.z = THREE.MathUtils.clamp(pt.z + (Math.random() - 0.5) * (b.max.z - b.min.z) * 0.6, b.min.z, b.max.z);
      pt.y = b.min.y + (b.max.y - b.min.y) * 0.28;
      if (car.pos.distanceToSquared(cam) < 70 * 70) {
        const w = car.model.body.localToWorld(pt.clone());
        const cnt = Math.min(6, Math.ceil(sp / 9));
        for (let i = 0; i < cnt; i++) {
          this.race.sparks.emit(
            w.x, w.y + (Math.random() - 0.5) * 0.15, w.z,
            car.vx * (0.2 + Math.random() * 0.3) - nx * Math.random() * 2, 0.5 + Math.random() * 2.5, car.vz * (0.2 + Math.random() * 0.3) - nz * Math.random() * 2,
            0.15 + Math.random() * 0.3, 0.07 + Math.random() * 0.08, -0.1, 3.0, 1.5 + Math.random() * 0.8, 0.4, 1,
          );
        }
      }
      st.scrapeHit -= dt;
      if (this.enabled && st.scrapeHit <= 0) {
        st.scrapeHit = 0.3;
        this.deform(st, pt, _u.set(-dx, 0, -dz), 0, 0.7, Math.min(0.25, sp / 160), 0);
      }
    }
  }
}
