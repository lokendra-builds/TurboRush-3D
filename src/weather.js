import * as THREE from 'three';

/** Sky/fog overrides for rain: overcast photographed sky, close fog, weak sun. */
export function rainAtmosphere(base, night = false) {
  if (night) {
    // keep the night sky; just close the fog in and soften the moonlight
    return { ...base, fogNear: 30, fogFar: 520, sunIntensity: (base.sunIntensity ?? 0.2) * 0.6, bgIntensity: (base.bgIntensity ?? 1) * 0.85 };
  }
  return {
    ...base,
    hdri: 'overcast',
    bgIntensity: 0.75,
    envIntensity: 0.8,
    sunIntensity: 0.55,
    hemiIntensity: 0.45,
    fogNear: 40,
    fogFar: 650,
    exposure: (base.exposure ?? 0.9) * 0.95,
  };
}

/** Wet surfaces: darker, much glossier ground materials so the sky and lights reflect off the road. */
export function wetTrack(track) {
  const done = new Set();
  track.group.traverse((o) => {
    if (!o.isMesh || !o.material || done.has(o.material)) return;
    const m = o.material;
    done.add(m);
    if (m.transparent || m.emissiveIntensity > 0.5 || !('roughness' in m)) return;
    m.roughness *= 0.32;
    if (m.color) m.color.multiplyScalar(0.72);
    m.envMapIntensity = (m.envMapIntensity ?? 1) * 1.35;
    m.needsUpdate = true;
  });
  track.grip = (track.grip ?? 1) * 0.85; // wet tarmac/gravel
}

/** Falling rain streaks in a box that follows the camera (one draw call). */
export class Rain {
  constructor(scene, count = 5000) {
    this.count = count;
    this.box = new THREE.Vector3(70, 32, 70);
    const pos = new Float32Array(count * 6);
    this.drops = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.drops[i * 3] = (Math.random() - 0.5) * this.box.x;
      this.drops[i * 3 + 1] = Math.random() * this.box.y;
      this.drops[i * 3 + 2] = (Math.random() - 0.5) * this.box.z;
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.LineBasicMaterial({ color: 0xaab8c8, transparent: true, opacity: 0.35, depthWrite: false, fog: true });
    this.lines = new THREE.LineSegments(this.geo, this.mat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 3;
    scene.add(this.lines);
  }

  /** wind: world-space x/z drift; speed: how fast the camera moves (streaks lean with motion). */
  update(dt, camera, carVel = { x: 0, z: 0 }) {
    const p = this.geo.attributes.position.array;
    const d = this.drops;
    const fall = 26;
    const hx = this.box.x / 2, hz = this.box.z / 2;
    const cx = camera.position.x, cy = camera.position.y - 6, cz = camera.position.z;
    // streak direction: falling, leaning against the car's motion
    const sx = -carVel.x * 0.025, sz = -carVel.z * 0.025, len = 0.9;
    for (let i = 0; i < this.count; i++) {
      let y = d[i * 3 + 1] - fall * dt;
      let x = d[i * 3] - carVel.x * dt * 0.2;
      let z = d[i * 3 + 2] - carVel.z * dt * 0.2;
      if (y < 0) { y += this.box.y; x = (Math.random() - 0.5) * this.box.x; z = (Math.random() - 0.5) * this.box.z; }
      if (x < -hx) x += this.box.x; else if (x > hx) x -= this.box.x;
      if (z < -hz) z += this.box.z; else if (z > hz) z -= this.box.z;
      d[i * 3] = x; d[i * 3 + 1] = y; d[i * 3 + 2] = z;
      const o = i * 6;
      p[o] = cx + x; p[o + 1] = cy + y; p[o + 2] = cz + z;
      p[o + 3] = cx + x + sx * len; p[o + 4] = cy + y + len; p[o + 5] = cz + z + sz * len;
    }
    this.geo.attributes.position.needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
    this.lines.removeFromParent();
  }
}

let poolTex = null;
function lightPoolTexture() {
  if (poolTex) return poolTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 120, 4, 32, 80, 80);
  g.addColorStop(0, 'rgba(255,248,230,0.9)');
  g.addColorStop(0.5, 'rgba(255,240,215,0.35)');
  g.addColorStop(1, 'rgba(255,240,215,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 128);
  poolTex = new THREE.CanvasTexture(c);
  return poolTex;
}

/**
 * Headlights: the player's car gets two real spotlights; AI cars get one (keeps the light count low).
 * Every car also gets a cheap additive "light pool" on the road in front of it.
 */
export function addHeadlights(car, isPlayer) {
  const m = car.model;
  const L = m.length ?? 4.5;
  const lights = [];
  const xs = isPlayer ? [-0.55, 0.55] : [0];
  for (const x of xs) {
    const s = new THREE.SpotLight(0xfff4e0, isPlayer ? 60 : 45, isPlayer ? 75 : 55, 0.42, 0.55, 1.4);
    s.position.set(x, 0.65, L / 2 - 0.1);
    s.target.position.set(x * 2, 0, L / 2 + 25);
    m.root.add(s, s.target);
    lights.push(s);
  }
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(4.5, 16),
    new THREE.MeshBasicMaterial({ map: lightPoolTexture(), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, 0.07, L / 2 + 8);
  pool.renderOrder = 2;
  m.root.add(pool);
  if (m.headMat) m.headMat.emissiveIntensity = Math.max(m.headMat.emissiveIntensity, 9);
  return { lights, pool };
}
