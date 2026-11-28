import * as THREE from 'three';
import { assets, MODEL_FILES } from './assets.js';
import { FlakesTexture } from 'three/addons/textures/FlakesTexture.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Procedural car bodies. Profile numbers are side-view (x = along car, front positive, y = up).
 * cabin: [windshield base x, roof front x, roof rear x, rear deck x]
 */
export const SHAPES = {
  coupe: { L: 4.4, W: 1.9, r: 0.36, wb: 2.6, belt: 0.86, front: 0.74, rear: 0.92, cabin: [0.8, 0.05, -0.85, -1.5], roof: 1.33, spoiler: 'lip', rim: 0xb8bcc4, spokes: 10 },
  hatch: { L: 4.05, W: 1.86, r: 0.34, wb: 2.5, belt: 0.88, front: 0.78, rear: 1.02, cabin: [0.75, 0.15, -1.45, -1.7], roof: 1.42, spoiler: 'roof', rim: 0xf2f2f2, spokes: 6, stripes: true },
  sedan: { L: 4.75, W: 1.9, r: 0.36, wb: 2.85, belt: 0.88, front: 0.76, rear: 0.92, cabin: [0.95, 0.35, -1.0, -1.6], roof: 1.42, spoiler: 'none', rim: 0x8d929a, spokes: 5 },
  wedge: { L: 4.6, W: 1.96, r: 0.37, wb: 2.75, belt: 0.82, front: 0.68, rear: 0.9, cabin: [0.6, -0.15, -0.95, -1.6], roof: 1.22, spoiler: 'wing', rim: 0x2a2a2e, spokes: 10 },
  muscle: { L: 4.85, W: 1.98, r: 0.38, wb: 2.85, belt: 0.9, front: 0.82, rear: 0.94, cabin: [0.3, -0.3, -1.1, -1.6], roof: 1.33, spoiler: 'lip', rim: 0x111113, spokes: 5, scoop: true, stripes: true },
  gt: { L: 4.65, W: 2.0, r: 0.37, wb: 2.72, belt: 0.8, front: 0.69, rear: 0.88, cabin: [0.7, 0.0, -0.9, -1.55], roof: 1.2, spoiler: 'big', rim: 0xd9b24a, spokes: 10, stripes: true },
  hyper: { L: 4.75, W: 2.02, r: 0.38, wb: 2.85, belt: 0.79, front: 0.66, rear: 0.88, cabin: [0.95, 0.2, -0.65, -1.75], roof: 1.13, spoiler: 'big', rim: 0xd9b24a, spokes: 10, intakes: true },
  proto: { L: 4.95, W: 2.05, r: 0.38, wb: 2.8, belt: 0.77, front: 0.7, rear: 0.9, cabin: [1.1, 0.45, -0.35, -1.2], roof: 1.1, spoiler: 'big', rim: 0x1a1a1d, spokes: 10, intakes: true, scoop: true, fin: true },
};

const GROUND = 0.26;

export function lowerBodyShape(s) {
  const L2 = s.L / 2;
  const fx = s.wb / 2;
  const rx = -s.wb / 2;
  const ar = s.r + 0.088; // final arch = ar - body bevel (0.048)
  const [c0, , , c3] = s.cabin;
  const sh = new THREE.Shape();
  sh.moveTo(-L2 + 0.12, GROUND);
  sh.lineTo(rx - ar, GROUND);
  sh.absarc(rx, GROUND, ar, Math.PI, 0, true);
  sh.lineTo(fx - ar, GROUND);
  sh.absarc(fx, GROUND, ar, Math.PI, 0, true);
  sh.lineTo(L2 - 0.15, GROUND);
  sh.quadraticCurveTo(L2 + 0.02, GROUND, L2 + 0.02, GROUND + 0.16);
  sh.lineTo(L2, s.front - 0.14);
  sh.quadraticCurveTo(L2 - 0.02, s.front, L2 - 0.32, s.front);
  sh.quadraticCurveTo(c0 + 0.35, s.belt - 0.03, c0, s.belt);
  sh.lineTo(c3, s.belt + 0.03);
  sh.quadraticCurveTo(-L2 + 0.25, s.rear + 0.03, -L2 + 0.04, s.rear - 0.06);
  sh.lineTo(-L2, GROUND + 0.2);
  sh.quadraticCurveTo(-L2, GROUND, -L2 + 0.12, GROUND);
  return sh;
}

export function cabinShape(s) {
  const [c0, c1, c2, c3] = s.cabin;
  const sh = new THREE.Shape();
  sh.moveTo(c0, s.belt - 0.04);
  sh.quadraticCurveTo(c1 + 0.25, s.roof - 0.05, c1, s.roof);
  sh.quadraticCurveTo((c1 + c2) / 2, s.roof + 0.05, c2, s.roof);
  sh.quadraticCurveTo(c3 + 0.25, s.roof - 0.08, c3, s.belt);
  sh.lineTo(c0, s.belt - 0.04);
  return sh;
}

/**
 * Bend a flat-sided extrusion into a car-like volume:
 * plan-view rounding towards nose/tail, tumblehome (sides lean in going up),
 * and a tucked rocker panel at the bottom.
 */
function sculpt(g, s, { lean = 0.07, leanFrom = 0.55, leanTo = 1.0, plan = 0.16, tuck = 0.05 } = {}) {
  const p = g.attributes.position;
  const L2 = s.L / 2;
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const u = Math.min(1.15, Math.abs(z) / L2);
    let k = 1 - plan * u * u * u;
    k *= 1 - lean * smooth(leanFrom, leanTo, y);
    k *= 1 - tuck * (1 - smooth(GROUND - 0.05, GROUND + 0.18, y));
    p.setX(i, x * k);
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
}

function extrude(shape, width, bevel, material, sculptOpts = null, s = null) {
  const depth = width - bevel * 2;
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 5, curveSegments: 20,
  });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2); // profile +x -> world +z (front)
  if (sculptOpts && s) sculpt(g, s, sculptOpts);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}


/** Rounded tyre (sidewall + tread) revolved around the X axle. */
export function tyreGeometry(r, w) {
  const inner = r * 0.7;
  const pts = [];
  const h = w / 2;
  const c = 0.06;
  pts.push(new THREE.Vector2(inner, -h));
  pts.push(new THREE.Vector2(r - c, -h));
  for (let i = 1; i <= 6; i++) {
    const a = -Math.PI / 2 + (i / 6) * (Math.PI / 2);
    pts.push(new THREE.Vector2(r - c + Math.cos(a) * c, -h + c + Math.sin(a) * c));
  }
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    pts.push(new THREE.Vector2(r - c + Math.cos(a) * c, h - c + Math.sin(a) * c));
  }
  pts.push(new THREE.Vector2(inner, h));
  const g = new THREE.LatheGeometry(pts, 40);
  g.rotateZ(Math.PI / 2);
  return g;
}

export function airfoil() {
  const sh = new THREE.Shape();
  sh.moveTo(0.22, 0);
  sh.quadraticCurveTo(0.2, 0.05, 0.0, 0.055);
  sh.quadraticCurveTo(-0.2, 0.04, -0.24, 0.0);
  sh.quadraticCurveTo(-0.1, 0.01, 0.22, 0);
  return sh;
}

const texCache = {};
export function getCarbonTexture() {
  if (texCache.carbon) return texCache.carbon;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const g = ctx.createLinearGradient(x * 8, y * 8, x * 8 + 8, y * 8 + 8);
    const odd = (x + y) % 2;
    g.addColorStop(0, odd ? '#2a2a2e' : '#111113');
    g.addColorStop(1, odd ? '#151517' : '#2c2c30');
    ctx.fillStyle = g;
    ctx.fillRect(x * 8, y * 8, 8, 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 6);
  return (texCache.carbon = t);
}

export function getGrilleTexture() {
  if (texCache.grille) return texCache.grille;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#020202';
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = '#3a3b3f';
  ctx.lineWidth = 2;
  for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
    const cx = x * 14 + (y % 2) * 7;
    const cy = y * 13;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      ctx[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * 6, cy + Math.sin(a) * 6);
    }
    ctx.closePath();
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 1.5);
  return (texCache.grille = t);
}

/** Rounded tyre, deep-dish multi-spoke rim, disc and caliper on all four corners. */
export function makeWheels(root, s, wheelX) {
  const wheels = [];
  const chrome = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 1, roughness: 0.12 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.88, side: THREE.DoubleSide });
  const rimMat = new THREE.MeshStandardMaterial({ color: s.rim ?? 0x9da3ad, metalness: 1, roughness: 0.22 });
  const discMat = new THREE.MeshStandardMaterial({ color: 0x6b6e73, metalness: 0.9, roughness: 0.45 });
  const caliperMat = new THREE.MeshPhysicalMaterial({ color: 0xd4141a, roughness: 0.3, metalness: 0.2, clearcoat: 1 });
  const tireGeo = tyreGeometry(s.r, 0.3);
  const lipGeo = new THREE.TorusGeometry(s.r * 0.7, 0.022, 8, 40);
  lipGeo.rotateY(Math.PI / 2);
  const barrelGeo = new THREE.CylinderGeometry(s.r * 0.7, s.r * 0.7, 0.26, 32, 1, true);
  barrelGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.035, s.r * 0.58, 0.05);
  spokeGeo.translate(0, s.r * 0.34, 0);
  const fatSpokeGeo = new THREE.BoxGeometry(0.035, s.r * 0.58, 0.1);
  fatSpokeGeo.translate(0, s.r * 0.34, 0);
  const hubGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.06, 12);
  hubGeo.rotateZ(Math.PI / 2);
  const discGeo = new THREE.CylinderGeometry(s.r * 0.6, s.r * 0.6, 0.03, 32);
  discGeo.rotateZ(Math.PI / 2);
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, metalness: 0.6, roughness: 0.5, side: THREE.DoubleSide });
  for (const [x, z, front] of [[-1, 1, true], [1, 1, true], [-1, -1, false], [1, -1, false]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x * wheelX, s.r, z * (s.wb / 2));
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    spin.add(tire);
    spin.add(new THREE.Mesh(barrelGeo, barrelMat));
    const face = x * 0.12;
    const lip = new THREE.Mesh(lipGeo, rimMat);
    lip.position.x = face;
    spin.add(lip);
    const nSp = s.spokes ?? 10;
    for (let k = 0; k < nSp; k++) {
      const sp = new THREE.Mesh(nSp <= 6 ? fatSpokeGeo : spokeGeo, rimMat);
      sp.position.x = face - x * 0.02;
      sp.rotation.x = (k / nSp) * Math.PI * 2 + (nSp === 10 && k % 2 ? 0.12 : 0);
      sp.rotation.z = x * 0.12; // concave dish
      spin.add(sp);
    }
    const hub = new THREE.Mesh(hubGeo, chrome);
    hub.position.x = face - x * 0.01;
    spin.add(hub);
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.x = x * 0.02;
    spin.add(disc);
    pivot.add(spin);
    const cal = box(0.07, 0.16, 0.2, caliperMat, x * 0.06, s.r * 0.42, -0.05 * z);
    cal.castShadow = false;
    pivot.add(cal);
    root.add(pivot);
    wheels.push({ pivot, spin, front });
  }
  return wheels;
}

/** Fine random normals under the clear-coat = metallic flake sparkle. */
export function getFlakeTexture() {
  if (texCache.flake) return texCache.flake;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(128, 128);
  for (let i = 0; i < 128 * 128; i++) {
    const x = (Math.random() - 0.5) * 0.9, y = (Math.random() - 0.5) * 0.9;
    const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
    img.data[i * 4] = (x * 0.5 + 0.5) * 255;
    img.data[i * 4 + 1] = (y * 0.5 + 0.5) * 255;
    img.data[i * 4 + 2] = (z * 0.5 + 0.5) * 255;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(24, 24);
  return (texCache.flake = t);
}

/** Original racing livery: slanted stripes + number roundel (transparent elsewhere). */
export const LIVERY_ACCENTS = ['#ffffff', '#111111', '#ffcc00', '#00d0ff'];
export function liveryTexture(number, accent, mirror) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (mirror) { ctx.translate(1024, 0); ctx.scale(-1, 1); }
  const skew = (x0, w, col) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(x0, 256); ctx.lineTo(x0 + w, 256); ctx.lineTo(x0 + w + 140, 0); ctx.lineTo(x0 + 140, 0);
    ctx.closePath();
    ctx.fill();
  };
  // two speed stripes towards the rear, fading in
  skew(80, 70, accent);
  skew(175, 28, accent);
  ctx.globalAlpha = 0.9;
  // number roundel
  const cx = 600, cy = 128;
  ctx.fillStyle = '#f4f4f4';
  ctx.beginPath(); ctx.arc(cx, cy, 98, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 12; ctx.strokeStyle = accent === '#ffffff' ? '#111' : accent;
  ctx.stroke();
  if (mirror) { ctx.setTransform(1, 0, 0, 1, 0, 0); }
  const nx = mirror ? 1024 - cx : cx;
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#111';
  ctx.font = 'italic 900 128px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(number), nx, cy + 6);
  // thin pin-stripe along the sill
  ctx.fillStyle = accent;
  ctx.fillRect(0, 236, 1024, 10);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

let blobTexture = null;
export function getBlobTexture() {
  if (blobTexture) return blobTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.85)');
  g.addColorStop(0.6, 'rgba(0,0,0,0.5)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  blobTexture = new THREE.CanvasTexture(c);
  return blobTexture;
}

/** Builds a car. Front faces local +Z. Returns handles used by physics/visual updates. */
export function buildCarModel(shapeId, color) {
  if (!SHAPES[shapeId] && assets.models[shapeId]) return buildGltfCar(shapeId, color);
  const s = SHAPES[shapeId] ?? SHAPES.coupe;
  const L2 = s.L / 2;
  const root = new THREE.Group();
  const body = new THREE.Group(); // tilts with suspension
  root.add(body);

  const paint = new THREE.MeshPhysicalMaterial({
    color, metalness: 0.45, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.03,
    normalMap: getFlakeTexture(), normalScale: new THREE.Vector2(0.12, 0.12),
  });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0a1016, metalness: 0.1, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.0, envMapIntensity: 2.2 });
  const black = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.6, metalness: 0.1 });
  const gloss = new THREE.MeshPhysicalMaterial({ color: 0x050506, roughness: 0.15, metalness: 0.2, clearcoat: 1 });
  const carbon = new THREE.MeshPhysicalMaterial({ map: getCarbonTexture(), color: 0x666666, roughness: 0.35, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 });
  const grille = new THREE.MeshStandardMaterial({ map: getGrilleTexture(), roughness: 0.5, metalness: 0.4 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 1, roughness: 0.12 });
  const lensMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.35, clearcoat: 1 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xeaf4ff, emissiveIntensity: 6 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff0000, emissiveIntensity: 2.2 });
  const tailHousing = new THREE.MeshPhysicalMaterial({ color: 0x3a0306, roughness: 0.1, metalness: 0.2, clearcoat: 1 });

  const BODY_SCULPT = { lean: 0.06, leanFrom: 0.5, leanTo: s.belt + 0.05, plan: 0.17, tuck: 0.05 };
  body.add(extrude(lowerBodyShape(s), s.W, 0.06, paint, BODY_SCULPT, s));
  // half-width of the sculpted body surface at height y / position z, so side parts sit on it
  const bodyX = (y, z) => {
    const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const u = Math.min(1.15, Math.abs(z) / L2);
    let k = 1 - BODY_SCULPT.plan * u * u * u;
    k *= 1 - BODY_SCULPT.lean * sm(BODY_SCULPT.leanFrom, BODY_SCULPT.leanTo, y);
    k *= 1 - BODY_SCULPT.tuck * (1 - sm(GROUND - 0.05, GROUND + 0.18, y));
    return (s.W / 2) * k;
  };
  // the bevel grows the outline by this much: details must sit on the real surface
  const B = 0.048;
  const CB = 0.064;
  const F = L2 + B;
  const R = -L2 - B;
  const cabinW = s.W * 0.8;
  body.add(extrude(cabinShape(s), cabinW, 0.1, glass, { lean: 0.08, leanFrom: s.belt, leanTo: s.roof + 0.08, plan: 0.08, tuck: 0 }, s));
  const [c0, c1, c2, c3] = s.cabin;
  const cw2 = cabinW / 2;

  // roof panel, pillars and window trims turn the glass bubble into a real greenhouse
  body.add(box(cabinW * 0.84, 0.06, c1 - c2 + 0.05, paint, 0, s.roof + CB + 0.02, (c1 + c2) / 2));
  const strip = (x0, y0, x1, y1, w, t, mat, side) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const m = box(t, w, len + 0.04, mat, side, (y0 + y1) / 2, (x0 + x1) / 2);
    m.rotation.x = -Math.atan2(y1 - y0, x1 - x0);
    return m;
  };
  for (const sx of [-1, 1]) {
    const x = sx * (cw2 * 0.965 + 0.012);
    const xr = sx * (cw2 * 0.925 + 0.012);
    body.add(strip(c0 + CB, s.belt, c1 + CB * 0.6, s.roof + CB * 0.6, 0.13, 0.03, paint, x)); // A pillar
    body.add(strip(c2 - CB * 0.6, s.roof + CB * 0.6, c3 - CB, s.belt, 0.2, 0.03, paint, x)); // C pillar
    body.add(strip(c1 + CB * 0.5, s.roof + CB * 0.5, c2 - CB * 0.5, s.roof + CB * 0.5, 0.09, 0.03, paint, xr)); // roof rail
    const bx = c1 + (c2 - c1) * 0.35;
    body.add(strip(bx, s.belt, bx - 0.05, s.roof - 0.03, 0.07, 0.03, gloss, x)); // B pillar
    body.add(strip(c0, s.belt + 0.01, c3, s.belt + 0.02, 0.035, 0.035, chrome, sx * (cw2 + 0.012))); // belt-line chrome
    // side mirror on a stalk
    const mz = c0 - 0.22;
    body.add(box(0.05, 0.05, 0.12, gloss, sx * (cw2 + 0.06), s.belt + 0.04, mz));
    body.add(box(0.2, 0.11, 0.13, paint, sx * (cw2 + 0.18), s.belt + 0.08, mz));
    body.add(box(0.008, 0.09, 0.1, glass, sx * (cw2 + 0.18), s.belt + 0.08, mz - 0.066));
  }

  // body sides: fender flares, skirts, door shut lines, handles
  const ar = s.r + 0.05;
  const linerMat = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1, side: THREE.DoubleSide });
  const flareGeo = new THREE.TorusGeometry(s.r + 0.05, 0.05, 10, 28, Math.PI);
  flareGeo.rotateY(Math.PI / 2);
  for (const sx of [-1, 1]) {
    const x = sx * (s.W / 2 - 0.03);
    for (const z of [s.wb / 2, -s.wb / 2]) {
      const f = new THREE.Mesh(flareGeo, paint);
      f.position.set(x, GROUND, z);
      f.castShadow = true;
      body.add(f);
      // dark wheel-well liner so you can't see through the arch
      const linerGeo = new THREE.CylinderGeometry(s.r + 0.035, s.r + 0.035, 0.5, 20, 1, true, 0, Math.PI);
      linerGeo.rotateZ(Math.PI / 2); // axle along X, half-shell over the top of the wheel
      const liner = new THREE.Mesh(linerGeo, linerMat);
      liner.position.set(sx * (s.W / 2 - 0.3), GROUND, z);
      body.add(liner);
    }
    body.add(box(0.05, 0.1, s.wb - ar * 2 - 0.08, gloss, x + sx * 0.02, GROUND - B + 0.05, 0)); // skirt
    const doorF = c0 - 0.05;
    const doorR = Math.max(c3 + 0.35, -s.wb / 2 + ar + 0.1);
    const y0 = GROUND + 0.2, y1 = s.belt - 0.05, segs = 6;
    for (const z of [doorF, doorR]) {
      for (let k = 0; k < segs; k++) {
        const ya = y0 + ((y1 - y0) * (k + 0.5)) / segs;
        body.add(box(0.006, (y1 - y0) / segs + 0.004, 0.012, black, sx * (bodyX(ya, z) + 0.002), ya, z));
      }
    }
    body.add(box(0.006, 0.012, doorF - doorR, black, sx * (bodyX(y0, 0) + 0.002), y0, (doorF + doorR) / 2));
    const hy = s.belt - 0.12, hz = doorR + 0.22;
    body.add(box(0.02, 0.03, 0.16, chrome, sx * (bodyX(hy, hz) + 0.008), hy, hz)); // handle
  }

  // ---- racing livery on both doors, bent to follow the curved body side
  if (s.livery !== false) {
    const number = (shapeId.split('').reduce((a, ch) => a + ch.charCodeAt(0), 0) % 89) + 7;
    const accent = LIVERY_ACCENTS[number % LIVERY_ACCENTS.length];
    const zF = c0 + 0.15, zR = -s.wb / 2 + ar + 0.05;
    const yB = GROUND + 0.1, yT = s.belt - 0.04;
    for (const sx of [-1, 1]) {
      const g = new THREE.PlaneGeometry(zF - zR, yT - yB, 24, 10);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const u = pos.getX(i), v = pos.getY(i);
        const z = sx > 0 ? (zF + zR) / 2 - u : (zF + zR) / 2 + u;
        const y = (yT + yB) / 2 + v;
        pos.setXYZ(i, sx * (bodyX(y, z) + 0.004), y, z);
      }
      g.computeVertexNormals();
      const mat = new THREE.MeshPhysicalMaterial({
        map: liveryTexture(number, accent, false), transparent: true, depthWrite: false, roughness: 0.3, clearcoat: 1,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide,
      });
      const decal = new THREE.Mesh(g, mat);
      decal.renderOrder = 1;
      body.add(decal);
    }
  }

  // ---- front: headlight clusters, grille, splitter, hood vents
  const fy = s.front - 0.17;
  for (const sx of [-1, 1]) {
    const hx = sx * (bodyX(fy, L2) - 0.32);
    body.add(box(0.52, 0.15, 0.1, gloss, hx, fy, F - 0.03));
    for (const k of [-1, 1]) {
      const proj = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 16), headMat);
      proj.rotation.x = Math.PI / 2;
      proj.position.set(hx + k * 0.12, fy - 0.01, F + 0.025);
      body.add(proj);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.012, 8, 20), chrome);
      ring.position.set(hx + k * 0.12, fy - 0.01, F + 0.03);
      body.add(ring);
    }
    body.add(box(0.46, 0.022, 0.03, headMat, hx, fy + 0.06, F + 0.025)); // LED daytime strip
    body.add(box(0.54, 0.17, 0.02, lensMat, hx, fy, F + 0.05));
  }
  const gW = s.W * 0.52;
  body.add(box(gW, 0.2, 0.06, grille, 0, GROUND + 0.27, F + 0.01));
  body.add(box(gW + 0.04, 0.03, 0.07, chrome, 0, GROUND + 0.385, F + 0.01));
  body.add(box(bodyX(GROUND, L2) * 2 - 0.06, 0.03, 0.12, carbon, 0, GROUND - B + 0.03, F - 0.02)); // splitter
  for (const sx of [-1, 1]) body.add(box(0.26, 0.12, 0.05, grille, sx * (bodyX(GROUND + 0.12, L2) - 0.2), GROUND + 0.12, F + 0.005)); // brake ducts
  if (s.spoiler !== 'lip') {
    for (const sx of [-1, 1]) {
      const v = box(0.32, 0.02, 0.36, grille, sx * 0.3, 0, (L2 + c0) / 2 + 0.1);
      const hoodY = s.front + (s.belt - s.front) * 0.45 + B + 0.01;
      v.position.y = hoodY;
      v.rotation.x = -0.12;
      body.add(v);
    }
  }

  // ---- rear: light bar + clusters, diffuser with fins
  const ty = s.rear - 0.17;
  body.add(box(bodyX(ty, L2) * 2 - 0.4, 0.03, 0.03, tailMat, 0, ty + 0.03, R - 0.01));
  for (const sx of [-1, 1]) {
    const tx = bodyX(ty, L2) - 0.27;
    body.add(box(0.42, 0.12, 0.06, tailHousing, sx * tx, ty, R + 0.005));
    body.add(box(0.36, 0.035, 0.02, tailMat, sx * tx, ty + 0.015, R - 0.03));
    body.add(box(0.36, 0.02, 0.02, tailMat, sx * tx, ty - 0.035, R - 0.03));
  }
  body.add(box(s.W * 0.78, 0.16, 0.26, carbon, 0, GROUND - B + 0.08, R + 0.1));
  for (let k = -2; k <= 2; k++) body.add(box(0.02, 0.14, 0.3, carbon, k * 0.22, GROUND - B + 0.06, R + 0.06));
  const under = box(s.W - 0.2, 0.04, s.L - 0.4, black, 0, GROUND + 0.02, 0);
  under.castShadow = false;
  body.add(under);

  // exhausts + nitro flames
  const exhausts = [];
  const flames = [];
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x66aaff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const flameCore = new THREE.MeshBasicMaterial({ color: 0xffbb55, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const pipeGeo = new THREE.CylinderGeometry(0.065, 0.075, 0.25, 16, 1, true);
  for (const x of [-0.42, 0.42]) {
    const pipe = new THREE.Mesh(pipeGeo, chrome);
    pipe.material.side = THREE.DoubleSide;
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(x, GROUND + 0.14, R - 0.02);
    body.add(pipe);
    const soot = new THREE.Mesh(new THREE.CircleGeometry(0.06, 16), black);
    soot.position.set(x, GROUND + 0.14, R + 0.06);
    soot.rotation.y = Math.PI;
    body.add(soot);
    exhausts.push(new THREE.Vector3(x, GROUND + 0.14, R - 0.15));
    const fg = new THREE.ConeGeometry(0.09, 0.9, 10, 1, true);
    fg.translate(0, 0.45, 0); // base at origin, tip at +y
    fg.rotateX(-Math.PI / 2); // tip now points backwards (-z)
    const f = new THREE.Group();
    const outer = new THREE.Mesh(fg, flameMat);
    const inner = new THREE.Mesh(fg, flameCore);
    inner.scale.set(0.55, 0.55, 0.6);
    f.add(outer, inner);
    f.position.set(x, GROUND + 0.14, R - 0.12);
    f.visible = false;
    body.add(f);
    flames.push(f);
  }

  // spoiler
  if (s.spoiler === 'none') {
    // clean sedan boot
  } else if (s.spoiler === 'roof') {
    const rs = box(cabinW * 0.95, 0.04, 0.34, paint, 0, s.roof + CB + 0.01, c2 - 0.1);
    rs.rotation.x = 0.12;
    body.add(rs);
  } else if (s.spoiler === 'lip') {
    body.add(box(s.W * 0.8, 0.04, 0.24, carbon, 0, s.rear + B + 0.01, -L2 + 0.18));
  } else {
    const h = s.spoiler === 'big' ? 0.48 : 0.32;
    const wingGeo = new THREE.ExtrudeGeometry(airfoil(), { depth: s.W * 0.95, bevelEnabled: false, curveSegments: 12 });
    wingGeo.translate(0, 0, -s.W * 0.475);
    wingGeo.rotateY(-Math.PI / 2);
    const wing = new THREE.Mesh(wingGeo, carbon);
    wing.position.set(0, s.rear + B + h, -L2 + 0.3);
    wing.rotation.x = -0.08;
    wing.castShadow = true;
    body.add(wing);
    for (const x of [-0.5, 0.5]) body.add(box(0.04, h, 0.16, gloss, x, s.rear + B + h / 2, -L2 + 0.32));
    for (const x of [-1, 1]) body.add(box(0.025, 0.2, 0.5, carbon, x * s.W * 0.48, s.rear + B + h + 0.03, -L2 + 0.3));
  }
  if (s.scoop) {
    const hoodZ = (L2 + c0) / 2 - 0.1;
    const hoodY = s.front + (s.belt - s.front) * 0.6 + B;
    body.add(box(0.5, 0.12, 0.8, gloss, 0, hoodY + 0.04, hoodZ));
    body.add(box(0.42, 0.08, 0.02, grille, 0, hoodY + 0.05, hoodZ + 0.41));
  }
  if (s.stripes) {
    const stripeMat = new THREE.MeshPhysicalMaterial({ color: 0xf4f4f4, roughness: 0.3, clearcoat: 1 });
    for (const sx of [-0.17, 0.17]) {
      body.add(strip(L2 - 0.3, s.front + B + 0.004, c0, s.belt + B + 0.004, 0.006, 0.18, stripeMat, sx)); // hood
      body.add(strip(c1, s.roof + CB + 0.056, c2, s.roof + CB + 0.056, 0.006, 0.18, stripeMat, sx)); // roof
    }
  }
  if (s.fin) body.add(box(0.03, 0.32, 1.3, paint, 0, s.roof - 0.05, c2 - 0.75)); // shark fin
  if (s.intakes) {
    for (const x of [-1, 1]) body.add(box(0.04, 0.22, 0.7, grille, x * (bodyX(0.56, -0.75) + 0.005), 0.56, -0.75)); // side intakes
    body.add(box(0.22, 0.12, 0.5, grille, 0, s.roof + CB + 0.1, c2 - 0.1)); // roof scoop
  }

  const wheels = makeWheels(root, s, s.W / 2 - 0.2);

  // contact shadow
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(s.W + 0.9, s.L + 0.9),
    new THREE.MeshBasicMaterial({ map: getBlobTexture(), transparent: true, depthWrite: false, opacity: 0.75 }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.06;
  blob.renderOrder = 1;
  root.add(blob);

  return {
    root, body, wheels, blob, paint, headMat, tailMat, tailBase: 2.2, flames, exhausts, glass, ownMats: [paint, glass],
    wheelRadius: s.r, length: s.L, width: s.W,
    rearWheelPoints: [new THREE.Vector3(-(s.W / 2 - 0.2), 0.1, -s.wb / 2), new THREE.Vector3(s.W / 2 - 0.2, 0.1, -s.wb / 2)],
    setColor(c) { paint.color.set(c); },
    dispose() {
      root.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
    },
  };
}

// ---------------------------------------------------------------- realistic glTF cars

export function makeFlames(body, points) {
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x66aaff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const flameCore = new THREE.MeshBasicMaterial({ color: 0xffbb55, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const fg = new THREE.ConeGeometry(0.09, 0.9, 10, 1, true);
  fg.translate(0, 0.45, 0);
  fg.rotateX(-Math.PI / 2);
  return points.map((p) => {
    const f = new THREE.Group();
    const inner = new THREE.Mesh(fg, flameCore);
    inner.scale.set(0.55, 0.55, 0.6);
    f.add(new THREE.Mesh(fg, flameMat), inner);
    f.position.copy(p);
    f.visible = false;
    body.add(f);
    return f;
  });
}

const templates = {};

/** Normalise a loaded glTF once: hide junk, front along +Z, sensible size, wheels on the ground, centred. */
function getTemplate(id) {
  if (templates[id]) return templates[id];
  const cfg = MODEL_FILES[id] ?? {};
  const scene = assets.models[id].clone(true);
  scene.traverse((o) => { if (cfg.hide && cfg.hide.test(o.name) || (o.isMesh && cfg.hide && cfg.hide.test(o.material?.name ?? ''))) o.visible = false; });
  const holder = new THREE.Group();
  holder.add(scene);
  holder.updateMatrixWorld(true);
  const visibleBox = (obj) => {
    const b = new THREE.Box3();
    obj.updateMatrixWorld(true);
    obj.traverse((o) => { if (o.isMesh && o.visible && isVisible(o)) b.expandByObject(o); });
    return b;
  };
  // which way is "long"? use the wheels if we know them, else the longest horizontal axis
  const wheelNodes = [];
  if (cfg.wheels) scene.traverse((o) => { if (cfg.wheels.test(o.name)) wheelNodes.push(o); });
  let axis;
  if (wheelNodes.length >= 4) {
    const cs = wheelNodes.map((w) => visibleBox(w).getCenter(new THREE.Vector3()));
    const spread = (k) => Math.max(...cs.map((c) => c[k])) - Math.min(...cs.map((c) => c[k]));
    axis = spread('x') > spread('z') ? 'x' : 'z';
  } else {
    const sz = visibleBox(holder).getSize(new THREE.Vector3());
    axis = sz.x > sz.z ? 'x' : 'z';
  }
  holder.rotation.y = (axis === 'x' ? -Math.PI / 2 : 0) + (cfg.flip ? Math.PI : 0);
  holder.updateMatrixWorld(true);
  let box = visibleBox(holder);
  const len = box.max.z - box.min.z;
  const k = len < 3.6 || len > 5.8 ? (cfg.length ?? 4.6) / len : 1;
  holder.scale.setScalar(k);
  box = visibleBox(holder);
  const c = box.getCenter(new THREE.Vector3());
  holder.position.set(-c.x, -box.min.y, -c.z);
  const wrap = new THREE.Group();
  wrap.add(holder);
  if (cfg.smooth) {
    // low-poly sources: rebuild normals so curved panels shade smoothly but real edges stay sharp
    wrap.traverse((o) => {
      if (o.isMesh && o.visible && o.geometry?.attributes.normal) o.geometry = toCreasedNormals(o.geometry, THREE.MathUtils.degToRad(cfg.smooth));
    });
  }
  bakeCarHeight(wrap);
  return (templates[id] = { wrap, size: visibleBox(wrap).getSize(new THREE.Vector3()), cfg });
}

function isVisible(o) {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

export function buildGltfCar(id, color) {
  const t = getTemplate(id);
  const cfg = t.cfg;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const inst = t.wrap.clone(true);
  body.add(inst);
  root.updateMatrixWorld(true);

  // metallic paint: three.js webgl_materials_car / clearcoat example values, flakes under a glossy coat
  const paint = new THREE.MeshPhysicalMaterial({
    color, metalness: 0.85, roughness: 0.45, clearcoat: 1, clearcoatRoughness: 0.04,
    normalMap: getCarFlakes(), normalScale: new THREE.Vector2(0.05, 0.05), envMapIntensity: 1.1,
  });
  const paintNoUv = new THREE.MeshPhysicalMaterial({ color, metalness: 0.85, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.1 });
  objectSpaceFlakes(paintNoUv);
  const paint2 = paint.clone();
  const parts = partMaterials();
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0c1116, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.6, clearcoat: 1, envMapIntensity: 1.8 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
  let tailMat = null;
  let headMat = null;
  const meshes = [];
  const detail = []; // interior & hidden mechanicals: only worth drawing up close
  inst.traverse((o) => { if (o.isMesh && isVisible(o)) meshes.push(o); });
  const tailRe = cfg.tail ?? /brakelight|taillight|redlight|rear.?light/i;
  const headRe = cfg.head ?? /headlight(?!cover)|frontlight/i;
  for (const m of meshes) {
    const name = m.material?.name ?? '';
    m.userData.origMat = name; // remember the source material name before we swap materials
    // keep textured paint (e.g. a livery atlas) but tint it; plain paint gets our flake clear-coat
    if ((cfg.paint ?? /^paint 1/i).test(name)) {
      if (m.material.map) { m.material = m.material.clone(); m.material.color.set(color); m.userData.tint = true; } else m.material = m.geometry.attributes.uv ? paint : paintNoUv;
    } else if (cfg.paint2?.test(name)) m.material = paint2;
    else if (!m.material.map && classifyPart(name, m.name, parts)) m.material = classifyPart(name, m.name, parts);
    else if (/glass|window|windshield/i.test(name) || m.material?.transmission > 0) m.material = glass;
    else if (cfg.tyre?.test(name)) m.material = tyre;
    else if (tailRe.test(name)) {
      if (!tailMat) {
        tailMat = m.material.clone();
        tailMat.emissive = new THREE.Color(0xff0000);
        if (!tailMat.emissiveIntensity || tailMat.emissiveIntensity < 3) tailMat.emissiveIntensity = 3;
      }
      m.material = tailMat;
    } else if (headRe.test(name)) {
      if (!headMat) {
        headMat = m.material.clone();
        headMat.emissive = new THREE.Color(0xeaf4ff);
        headMat.emissiveIntensity = Math.max(headMat.emissiveIntensity || 0, 6);
      }
      m.material = headMat;
    }
    const small = /^interior|pedal|wiper|engine|axle|hoodinterior|hoodunder|underside/i.test(m.name);
    if (small) detail.push(m);
    m.castShadow = !small;
    m.receiveShadow = true;
  }
  paint2.color.copy(paint.color).multiplyScalar(0.35);
  tailMat ??= new THREE.MeshStandardMaterial({ emissive: 0xff0000, emissiveIntensity: 2.2 });
  headMat ??= new THREE.MeshStandardMaterial({ emissive: 0xffffff, emissiveIntensity: 4 });
  const tinted = meshes.filter((m) => m.userData.tint).map((m) => m.material);
  for (const mat of [paint, paintNoUv, paint2, ...tinted]) roadGrime(mat, 1);
  for (const m of meshes) {
    const mat = m.material;
    if (!mat || mat.userData.grimed || mat === glass) continue;
    if (mat === parts.tyre || mat === tyre) roadGrime(mat, 0.6, true);
    else if (!/emissive/.test(mat.type) && !mat.transparent) roadGrime(mat, 0.5);
  }

  // re-parent each wheel under a pivot at its own centre so it can spin and steer
  const wheels = [];
  const wheelNodes = [];
  if (cfg.wheels) inst.traverse((o) => { if (cfg.wheels.test(o.name)) wheelNodes.push(o); });
  let wheelRadius = 0.35;
  const rearWheelPoints = [];
  for (const w of wheelNodes) {
    const box = new THREE.Box3().setFromObject(w);
    const center = box.getCenter(new THREE.Vector3());
    wheelRadius = box.getSize(new THREE.Vector3()).y / 2;
    const pivot = new THREE.Group();
    pivot.position.copy(root.worldToLocal(center.clone()));
    root.add(pivot);
    const spin = new THREE.Group();
    pivot.add(spin);
    const fix = new THREE.Group(); // undoes any steering angle baked into the model
    spin.add(fix);
    root.updateMatrixWorld(true);
    if (w.isMesh) fix.attach(w);
    else for (const ch of [...w.children]) fix.attach(ch);
    const front = pivot.position.z > 0;
    let best = 0, bestW = Infinity;
    for (let a = -45; a <= 45; a += 1) {
      fix.rotation.y = THREE.MathUtils.degToRad(a);
      pivot.updateMatrixWorld(true);
      const wb = new THREE.Box3().setFromObject(fix);
      const wx = wb.max.x - wb.min.x;
      if (wx < bestW - 1e-4) { bestW = wx; best = a; }
    }
    fix.rotation.y = THREE.MathUtils.degToRad(best);
    pivot.updateMatrixWorld(true);
    wheels.push({ pivot, spin, front });
    if (!front) rearWheelPoints.push(new THREE.Vector3(pivot.position.x, 0.1, pivot.position.z));
  }

  // models whose four wheels are baked into shared meshes: cut them apart so they can spin
  if (!wheelNodes.length && cfg.splitWheels !== false) {
    const split = splitMergedWheels(root, meshes, cfg.wheelMats ?? /rim|tire|tyre|rubber|tireprotector|^metal_1|^metal2/i, cfg, parts);
    for (const w of split) {
      wheels.push(w);
      wheelRadius = w.radius;
      if (!w.front) rearWheelPoints.push(new THREE.Vector3(w.pivot.position.x, 0.1, w.pivot.position.z));
    }
  }

  if (cfg.fillCabin) addCabinInterior(body, meshes, glass, cfg.fillCabin);
  const blurDiscs = addWheelBlur(root, wheels, wheelRadius);

  const L = t.size.z;
  const W = Math.min(t.size.x, 2.2);
  if (!rearWheelPoints.length) rearWheelPoints.push(new THREE.Vector3(-W * 0.4, 0.1, -L * 0.3), new THREE.Vector3(W * 0.4, 0.1, -L * 0.3));
  // driver's eye point: just above and behind the steering wheel
  let cockpit = null;
  const steering = meshes.filter((m) => /steeringwheel/i.test(m.name));
  if (steering.length) {
    const sb = new THREE.Box3();
    for (const m of steering) sb.expandByObject(m);
    const c = body.worldToLocal(sb.getCenter(new THREE.Vector3()));
    cockpit = new THREE.Vector3(c.x, c.y + 0.36, c.z - 0.62);
  }
  const exhausts = [new THREE.Vector3(-0.35, 0.35, -L / 2 - 0.05), new THREE.Vector3(0.35, 0.35, -L / 2 - 0.05)];
  const flames = makeFlames(body, exhausts.map((e) => e.clone().setZ(e.z + 0.05)));

  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(W + 0.9, L + 0.9),
    new THREE.MeshBasicMaterial({ map: getBlobTexture(), transparent: true, depthWrite: false, opacity: 0.75 }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.06;
  blob.renderOrder = 1;
  root.add(blob);

  return {
    root, body, wheels, blob, paint, paint2, headMat, tailMat, tailBase: tailMat.emissiveIntensity, flames, exhausts,
    glass, ownMats: [paint, paintNoUv, paint2, ...tinted, glass], // per-car materials (safe to give per-car shader tweaks)
    wheelRadius, length: L, width: W, rearWheelPoints, cockpit, blurDiscs,
    setColor(c) { paint.color.set(c); paintNoUv.color.set(c); paint2.color.copy(paint.color).multiplyScalar(0.35); for (const m of tinted) m.color.set(c); },
    setDetail(on) { for (const m of detail) m.visible = on; },
    detailCount: detail.length,
    dispose() { /* geometry is shared with the template */ },
  };
}

/**
 * Split wheel geometry that is merged across the car into four wheels.
 * Triangles of wheel-material meshes that sit low and away from the car's middle are bucketed by
 * quadrant (left/right x front/back); each bucket becomes its own mesh under a spinning pivot at the
 * bucket's centre. Everything else stays in the original mesh (per-instance geometry copies).
 */
function splitMergedWheels(root, meshes, re, cfg = {}, mats = null) {
  const cands = meshes.filter((m) => m.visible && re.test(`${m.userData.origMat ?? m.material?.name ?? ''} ${m.name} ${m.parent?.name ?? ''}`));
  if (!cands.length) return [];
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const parts = []; // {mesh, geo(root space, non-indexed), quad[] per triangle}
  const boxes = [new THREE.Box3(), new THREE.Box3(), new THREE.Box3(), new THREE.Box3()];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), ctr = new THREE.Vector3();
  for (const m of cands) {
    const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone());
    const rel = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    g.applyMatrix4(rel);
    const pos = g.attributes.position;
    const quad = new Int8Array(pos.count / 3);
    for (let t = 0; t < pos.count / 3; t++) {
      a.fromBufferAttribute(pos, t * 3); b.fromBufferAttribute(pos, t * 3 + 1); c.fromBufferAttribute(pos, t * 3 + 2);
      ctr.copy(a).add(b).add(c).divideScalar(3);
      if (ctr.y > 1.1 || Math.abs(ctr.z) < 0.45 || Math.abs(ctr.x) < 0.25) { quad[t] = -1; continue; }
      const q = (ctr.x > 0 ? 1 : 0) + (ctr.z > 0 ? 2 : 0);
      quad[t] = q;
      boxes[q].expandByPoint(a).expandByPoint(b).expandByPoint(c);
    }
    parts.push({ m, g, rel, quad });
  }
  if (boxes.some((bx) => bx.isEmpty())) return []; // not four clear wheels: leave the model alone

  // optional: rim inserts modelled in another material (e.g. body-coloured spokes) that sit inside a wheel
  if (cfg.wheelInner) {
    const wc = boxes.map((bx) => ({ c: bx.getCenter(new THREE.Vector3()), s: bx.getSize(new THREE.Vector3()) }));
    for (const m of meshes) {
      if (!m.visible || cands.includes(m) || !cfg.wheelInner.test(m.userData.origMat ?? '')) continue;
      const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone());
      const rel = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
      g.applyMatrix4(rel);
      const pos = g.attributes.position;
      const quad = new Int8Array(pos.count / 3).fill(-1);
      let any = false;
      for (let t = 0; t < pos.count / 3; t++) {
        a.fromBufferAttribute(pos, t * 3); b.fromBufferAttribute(pos, t * 3 + 1); c.fromBufferAttribute(pos, t * 3 + 2);
        ctr.copy(a).add(b).add(c).divideScalar(3);
        for (let q = 0; q < 4; q++) {
          const { c: cc, s } = wc[q];
          const r = Math.max(s.y, s.z) / 2;
          if (Math.abs(ctr.x - cc.x) < s.x / 2 + 0.02 && Math.hypot(ctr.y - cc.y, ctr.z - cc.z) < r * 0.8) { quad[t] = q; any = true; break; }
        }
      }
      if (any) parts.push({ m, g, rel, quad, inner: true });
    }
  }

  const pick = (g, quad, q) => {
    const out = new THREE.BufferGeometry();
    const tris = [];
    for (let t = 0; t < quad.length; t++) if (quad[t] === q) tris.push(t);
    for (const [name, attr] of Object.entries(g.attributes)) {
      const n = attr.itemSize;
      const arr = new attr.array.constructor(tris.length * 3 * n);
      tris.forEach((t, i) => arr.set(attr.array.subarray(t * 3 * n, t * 3 * n + 3 * n), i * 3 * n));
      out.setAttribute(name, new THREE.BufferAttribute(arr, n, attr.normalized));
    }
    return tris.length ? out : null;
  };

  const wheels = [];
  for (let q = 0; q < 4; q++) {
    const center = boxes[q].getCenter(new THREE.Vector3());
    const size = boxes[q].getSize(new THREE.Vector3());
    const pivot = new THREE.Group();
    pivot.position.copy(center);
    const spin = new THREE.Group();
    pivot.add(spin);
    root.add(pivot);
    for (const p of parts) {
      const g = pick(p.g, p.quad, q);
      if (!g) continue;
      g.translate(-center.x, -center.y, -center.z);
      if (cfg.replaceTyres && mats && p.m.material === mats.tyre) continue; // replaced below
      const wm = new THREE.Mesh(g, p.inner && mats ? mats.gunmetal : p.m.material);
      wm.castShadow = true;
      spin.add(wm);
    }
    if (cfg.replaceTyres && mats) {
      // round, high-res tyre with shoulders in place of a faceted low-poly one
      const tyreW = Math.min(0.34, size.x * 0.95);
      const tm = new THREE.Mesh(tyreGeometry((Math.max(size.y, size.z) / 2) * 0.995, tyreW), mats.tyre);
      tm.castShadow = true;
      tm.geometry.setAttribute('carY', new THREE.BufferAttribute(new Float32Array(tm.geometry.attributes.position.count).fill(center.y * 0.5), 1));
      spin.add(tm);
    }
    wheels.push({ pivot, spin, front: center.z > 0, radius: Math.max(size.y, size.z) / 2 });
  }
  // what is left of each original mesh goes back into its own local space
  for (const p of parts) {
    const rest = pick(p.g, p.quad, -1);
    if (rest) {
      rest.applyMatrix4(new THREE.Matrix4().copy(p.rel).invert());
      p.m.geometry = rest;
    } else {
      p.m.visible = false;
    }
  }
  return wheels;
}

// ---------------------------------------------------------------- physically based part materials
let carFlakes = null;
function getCarFlakes() {
  if (carFlakes) return carFlakes;
  carFlakes = new THREE.CanvasTexture(new FlakesTexture());
  carFlakes.wrapS = carFlakes.wrapT = THREE.RepeatWrapping;
  carFlakes.repeat.set(32, 20); // fine flakes: a sparkle up close, smooth metallic from a distance
  carFlakes.anisotropy = 8;
  return carFlakes;
}

let partCache = null;
/** Reference-value materials for parts of colour-only car models (Filament / physicallybased.info ranges). */
function partMaterials() {
  if (partCache) return partCache;
  partCache = {
    tyre: new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.88, metalness: 0 }),
    rim: new THREE.MeshPhysicalMaterial({ color: 0xc9cdd3, metalness: 1, roughness: 0.22, clearcoat: 0.5, clearcoatRoughness: 0.1 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xdedede, metalness: 1, roughness: 0.06 }),
    gunmetal: new THREE.MeshPhysicalMaterial({ color: 0x3a3d42, metalness: 1, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.1 }),
    gold: new THREE.MeshPhysicalMaterial({ color: 0xd9a83a, metalness: 1, roughness: 0.28, clearcoat: 0.5, clearcoatRoughness: 0.1 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xa9adb3, metalness: 1, roughness: 0.38 }),
    disc: new THREE.MeshStandardMaterial({ color: 0x77797d, metalness: 1, roughness: 0.5 }),
    caliper: new THREE.MeshPhysicalMaterial({ color: 0xb3141b, metalness: 0.1, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x121214, metalness: 0, roughness: 0.6 }),
    gloss: new THREE.MeshPhysicalMaterial({ color: 0x08080a, metalness: 0, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 }),
    // headlight covers: clear glass that glows a little, so cars without a separate emitter still look lit
    lens: new THREE.MeshPhysicalMaterial({ color: 0xffffff, emissive: 0xeaf2ff, emissiveIntensity: 1.6, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.55, clearcoat: 1, clearcoatRoughness: 0, depthWrite: false }),
    carbon: new THREE.MeshPhysicalMaterial({ map: getCarbonTexture(), color: 0x777777, metalness: 0.3, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 }),
  };
  return partCache;
}

function classifyPart(matName, meshName, p) {
  const n = `${matName} ${meshName}`.toLowerCase();
  if (/steer|interior|seat|dash/.test(n)) return null; // leave the cabin alone
  if (/caliper/.test(n)) return p.caliper;
  if (/disc|disk|rotor/.test(n)) return p.disc;
  if (/tire|tyre|rubber|tread|tireprotector/.test(n)) return p.tyre;
  if (/rim|alloy|spoke|wheel/.test(n)) return p.rim;
  if (/chrome|mirror(?!.*color)/.test(n)) return p.chrome;
  if (/carbon/.test(n)) return p.carbon;
  if (/yellow|gold/.test(n)) return p.gold;
  if (/headlightcover|lens|lamp.?cover|optic/.test(n)) return p.lens;
  if (/^metal|metal_|metal2|steel|alu/.test(n)) return p.metal;
  if (/plastic|blocker|matte|trim|grill|black/.test(n)) return p.trim;
  return null;
}

/**
 * Metallic flake + faint roughness variation for paint on meshes without UVs:
 * perturb the base normal with high-frequency object-space noise (the clear-coat stays smooth).
 */
function objectSpaceFlakes(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObjPos;
        float fHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        vec3 fHash3(vec3 p) { return vec3(fHash(p), fHash(p + 13.1), fHash(p + 27.7)); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 cell = floor(vObjPos * 700.0);
        vec3 flake = fHash3(cell) * 2.0 - 1.0;
        normal = normalize(normal + flake * 0.035);`);
  };
  mat.customProgramCacheKey = () => 'objflakes';
}

/** Store each vertex's height above the ground (car space) in a `carY` attribute, once per template. */
function bakeCarHeight(wrap) {
  wrap.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  wrap.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes.position) return;
    const g = o.geometry;
    if (g.attributes.carY) return;
    const pos = g.attributes.position;
    const arr = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) arr[i] = v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).y;
    g.setAttribute('carY', new THREE.BufferAttribute(arr, 1));
  });
}

/**
 * Road grime: lower body gets darker and rougher (sills, bumpers, arches), plus faint dust patches.
 * Chains with any existing onBeforeCompile (e.g. object-space flakes).
 */
function roadGrime(mat, strength = 1, tyre = false) {
  if (mat.userData.grimed) return;
  mat.userData.grimed = true;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey?.() ?? '';
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uGrime = { value: strength };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float carY;\nvarying float vCarY;\nvarying vec3 vGrimePos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarY = carY;\nvGrimePos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uGrime;
        varying float vCarY;
        varying vec3 vGrimePos;
        float gHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
        float gNoise(vec3 p) { vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(gHash(i), gHash(i + vec3(1,0,0)), f.x), mix(gHash(i + vec3(0,1,0)), gHash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(gHash(i + vec3(0,0,1)), gHash(i + vec3(1,0,1)), f.x), mix(gHash(i + vec3(0,1,1)), gHash(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float dustPatch = gNoise(vGrimePos * 3.0) * 0.6 + gNoise(vGrimePos * 11.0) * 0.4;
        float low = 1.0 - smoothstep(0.12, 0.62, vCarY);
        float grime = clamp(low * (0.55 + 0.6 * dustPatch), 0.0, 1.0) * uGrime; // dust only low down: no blotches on top panels
        ${tyre ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.145, 0.13), grime * 0.45);' : 'diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.6 + vec3(0.035, 0.03, 0.022), grime * 0.55);'}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + grime * 0.3, 0.0, 1.0);`);
  };
  mat.customProgramCacheKey = () => `${prevKey}|grime${strength}${tyre ? 't' : ''}`;
  mat.needsUpdate = true;
}

let blurTex = null;
/** Radial "spinning rim" texture: a soft metallic disc with a darker tyre ring. */
function getBlurTexture() {
  if (blurTex) return blurTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(70,70,74,0.95)');
  g.addColorStop(0.18, 'rgba(150,152,158,0.9)');
  g.addColorStop(0.62, 'rgba(120,122,128,0.75)');
  g.addColorStop(0.7, 'rgba(60,60,64,0.6)');
  g.addColorStop(0.72, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  blurTex = new THREE.CanvasTexture(c);
  blurTex.colorSpace = THREE.SRGBColorSpace;
  return blurTex;
}

/** One translucent disc on the outer face of each wheel; its opacity follows wheel speed (see carPhysics). */
function addWheelBlur(root, wheels, radius) {
  const discs = [];
  root.updateMatrixWorld(true);
  for (const w of wheels) {
    const b = new THREE.Box3().setFromObject(w.spin);
    if (b.isEmpty()) continue;
    const local = b.clone().applyMatrix4(new THREE.Matrix4().copy(w.pivot.matrixWorld).invert());
    const side = Math.sign(w.pivot.position.x) || 1;
    const outerX = side > 0 ? local.max.x : local.min.x;
    const r = Math.max(local.max.y - local.min.y, local.max.z - local.min.z) / 2 || radius;
    const mat = new THREE.MeshStandardMaterial({ map: getBlurTexture(), transparent: true, opacity: 0, depthWrite: false, metalness: 0.8, roughness: 0.35 });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 40), mat);
    disc.rotation.y = side * Math.PI / 2; // face outwards along ±X
    disc.position.x = outerX - side * 0.004;
    disc.visible = false;
    w.pivot.add(disc); // steers with the wheel, does not spin
    discs.push(disc);
  }
  return discs;
}

/**
 * Models that are just an outer shell (no interior) look see-through: you can spot the far wheel and
 * the floor through the windows. Build a simple dark cabin under the glass: tub up to the window line,
 * two bucket seats, dashboard and a steering wheel. Size/position come from the glass meshes.
 */
function addCabinInterior(body, meshes, glassMat, opts = {}) {
  body.updateMatrixWorld(true);
  const gb = new THREE.Box3();
  for (const m of meshes) if (m.material === glassMat && m.visible) gb.expandByObject(m);
  if (gb.isEmpty()) return;
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
  gb.applyMatrix4(inv);
  const leather = new THREE.MeshStandardMaterial({ color: 0x1b1a1a, roughness: 0.78, metalness: 0 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.55, metalness: 0.2 });
  const stitch = new THREE.MeshStandardMaterial({ color: 0x8a1a16, roughness: 0.6 });
  const g = new THREE.Group();
  const halfW = Math.min((gb.max.x - gb.min.x) / 2, 0.72) * (opts.width ?? 0.92);
  const zF = gb.max.z - 0.1, zR = gb.min.z + 0.15;
  const belt = gb.min.y - 0.02;
  const floor = opts.floor ?? 0.32;
  const add = (geo, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = false; m.receiveShadow = true; g.add(m); return m; };
  // tub: floor + door cards + rear bulkhead, open on top
  add(new THREE.BoxGeometry(halfW * 2, 0.04, zF - zR), trim, 0, floor, (zF + zR) / 2);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.04, belt - floor, zF - zR), trim, sx * halfW, (belt + floor) / 2, (zF + zR) / 2);
  add(new THREE.BoxGeometry(halfW * 2, belt - floor, 0.04), trim, 0, (belt + floor) / 2, zR);
  // centre tunnel
  add(new THREE.BoxGeometry(0.22, 0.2, (zF - zR) * 0.7), trim, 0, floor + 0.1, zF - (zF - zR) * 0.4);
  // seats
  const seatZ = zR + (zF - zR) * 0.32;
  for (const sx of [-1, 1]) {
    const x = sx * halfW * 0.5;
    add(new THREE.BoxGeometry(0.46, 0.12, 0.5), leather, x, floor + 0.2, seatZ + 0.12);
    // keep the whole seat below the glass line so nothing pokes out of the roof
    const top = Math.min(belt + 0.18, gb.max.y - 0.12);
    const backH = Math.max(0.3, top - floor - 0.3);
    const back = add(new THREE.BoxGeometry(0.46, backH, 0.12), leather, x, floor + 0.26 + backH / 2, seatZ - 0.15, -0.18);
    add(new THREE.BoxGeometry(0.05, backH - 0.02, 0.125), stitch, 0, 0, 0, -0.18).position.copy(back.position);
    add(new THREE.BoxGeometry(0.24, 0.12, 0.08), leather, x, floor + 0.3 + backH, seatZ - 0.22, -0.18); // headrest
  }
  // dashboard + steering wheel (driver on the left, x > 0 is the car's left)
  add(new THREE.BoxGeometry(halfW * 2, 0.16, 0.4), trim, 0, belt - 0.06, zF - 0.2);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 10, 28), leather);
  wheel.position.set(halfW * 0.5, belt - 0.02, zF - 0.48);
  wheel.rotation.x = -0.35;
  g.add(wheel);
  g.traverse((o) => {
    if (o.isMesh) o.geometry.setAttribute('carY', new THREE.BufferAttribute(new Float32Array(o.geometry.attributes.position.count).fill(1), 1));
  });
  body.add(g);
}
