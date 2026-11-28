import * as THREE from 'three';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const $ = (id) => document.getElementById(id);
const RANGE = 120; // how far the free camera may roam from the subject (m)

/** Frozen-time free camera with exposure / grade / depth-of-field controls and PNG capture. */
export class PhotoMode {
  constructor(race, { graphics, input, from, focusCar }) {
    this.race = race;
    this.graphics = graphics;
    this.input = input;
    this.from = from;
    this.car = focusCar;
    const cam = (this.camera = race.camera);
    this.saved = {
      pos: cam.position.clone(), quat: cam.quaternion.clone(), fov: cam.fov, near: cam.near,
      exposure: graphics.renderer.toneMappingExposure, grade: { ...graphics.fx.grade }, speed: graphics.fx.speed, lines: graphics.fx.lines,
    };
    const e = new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ');
    this.yaw = e.y;
    this.pitch = e.x;
    this.pos = cam.position.clone();
    graphics.fx.speed = 0;
    graphics.fx.lines = 0;
    this.post = !!graphics.composer;
    this.values = {
      fov: Math.round(cam.fov), exposure: 1, saturation: this.saved.grade.saturation, vignette: this.saved.grade.vignette,
      blur: 0, focus: Math.round(Math.min(150, Math.max(1, cam.position.distanceTo(focusCar.pos)))),
    };
    if (this.post) {
      this.bokeh = new BokehPass(race.scene, cam, { focus: this.values.focus, aperture: 0, maxblur: 0 });
      this.bokeh.enabled = false;
      const c = graphics.composer;
      const out = c.passes.findIndex((p) => p instanceof OutputPass);
      c.insertPass(this.bokeh, out < 0 ? c.passes.length - 1 : out); // before tone mapping, on linear HDR
    }
    $('ph-post-note').classList.toggle('hidden', this.post);
    for (const k of ['saturation', 'vignette', 'blur', 'focus']) $(`ph-${k}`).disabled = !this.post;
    for (const [k, v] of Object.entries(this.values)) $(`ph-${k}`).value = String(v);
    this.apply();
    this.setUI(true);
  }

  set(key, v) {
    this.values[key] = v;
    this.apply();
  }

  apply() {
    const v = this.values, g = this.graphics;
    this.camera.fov = v.fov;
    this.camera.near = 0.1;
    this.camera.updateProjectionMatrix();
    g.renderer.toneMappingExposure = this.saved.exposure * v.exposure;
    g.fx.grade = { ...this.saved.grade, saturation: v.saturation, vignette: v.vignette };
    if (this.bokeh) {
      const u = this.bokeh.uniforms;
      u.focus.value = v.focus;
      u.maxblur.value = v.blur * 0.0025;
      u.aperture.value = (v.blur * 0.0025) / Math.max(6, v.focus * 0.8); // full blur ~focus distance away
      this.bokeh.enabled = v.blur > 0;
    }
    const fmt = { fov: `${Math.round(v.fov)}°`, exposure: `${v.exposure.toFixed(2)}×`, saturation: v.saturation.toFixed(2), vignette: v.vignette.toFixed(2),
      blur: v.blur ? v.blur.toFixed(1) : 'OFF', focus: `${Math.round(v.focus)} m` };
    for (const [k, t] of Object.entries(fmt)) $(`ph-${k}-v`).textContent = t;
  }

  setUI(on) {
    this.uiOn = on;
    $('ph-panel').classList.toggle('hidden', !on);
    $('ph-help').classList.toggle('hidden', !on);
  }

  toggleUI() { this.setUI(!this.uiOn); }

  look(dx, dy) {
    this.yaw -= dx * 0.004;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.004, -1.5, 1.5);
  }

  zoom(d) {
    this.values.fov = THREE.MathUtils.clamp(this.values.fov + d, 8, 100);
    $('ph-fov').value = String(Math.round(this.values.fov));
    this.apply();
  }

  update(dt) {
    const i = this.input;
    const sp = (i.down('ShiftLeft', 'ShiftRight') ? 24 : 7) * dt;
    const f = (i.down('KeyW', 'ArrowUp') ? 1 : 0) - (i.down('KeyS', 'ArrowDown') ? 1 : 0);
    const s = (i.down('KeyD', 'ArrowRight') ? 1 : 0) - (i.down('KeyA', 'ArrowLeft') ? 1 : 0);
    const u = (i.down('KeyR') ? 1 : 0) - (i.down('KeyF') ? 1 : 0);
    this.yaw += ((i.down('KeyQ') ? 1 : 0) - (i.down('KeyE') ? 1 : 0)) * dt * 1.2;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const p = this.pos;
    p.x += (-sy * f + cy * s) * sp;
    p.z += (-cy * f - sy * s) * sp;
    p.y += u * sp;
    // stay near the subject and above the ground
    const c = this.car.pos;
    const d = Math.hypot(p.x - c.x, p.z - c.z);
    if (d > RANGE) { p.x = c.x + ((p.x - c.x) * RANGE) / d; p.z = c.z + ((p.z - c.z) * RANGE) / d; }
    p.y = THREE.MathUtils.clamp(p.y, this.race.track.groundY(p.x, p.z) + 0.25, c.y + 80);
    const cam = this.camera;
    cam.position.copy(p);
    cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    cam.updateMatrixWorld();
    this.race.atmo.followCam(cam.position);
    this.race.rain?.update(0, cam, { x: 0, z: 0 });
  }

  /** Render a fresh frame and read the canvas in the same task (no preserveDrawingBuffer needed). */
  save() {
    const g = this.graphics;
    g.render();
    return new Promise((res) => g.renderer.domElement.toBlob((blob) => {
      if (blob) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `turbo-rush-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      }
      const fl = $('ph-flash');
      fl.classList.remove('go');
      void fl.offsetWidth;
      fl.classList.add('go');
      res(blob);
    }, 'image/png'));
  }

  stop() {
    const g = this.graphics, s = this.saved, cam = this.camera;
    if (this.bokeh) {
      g.composer?.removePass(this.bokeh);
      this.bokeh.dispose();
    }
    cam.position.copy(s.pos);
    cam.quaternion.copy(s.quat);
    cam.fov = s.fov;
    cam.near = s.near;
    cam.updateProjectionMatrix();
    g.renderer.toneMappingExposure = s.exposure;
    g.fx.grade = s.grade;
    g.fx.speed = s.speed;
    g.fx.lines = s.lines;
  }

  /** DOM listeners, bound once; they act on the active race's photo mode. */
  static bindUI({ exit, race }) {
    const pm = () => race()?.photo;
    for (const k of ['fov', 'exposure', 'saturation', 'vignette', 'blur', 'focus']) {
      const el = $(`ph-${k}`);
      el.addEventListener('input', () => pm()?.set(k, +el.value));
      el.addEventListener('change', () => el.blur()); // arrows go back to flying the camera
    }
    $('ph-save').addEventListener('click', (e) => { e.currentTarget.blur(); pm()?.save(); });
    $('ph-hide').addEventListener('click', (e) => { e.currentTarget.blur(); pm()?.setUI(false); });
    $('ph-back').addEventListener('click', exit);
    // drag on the free area to look around, wheel to zoom
    const scr = $('screen-photo');
    let drag = null;
    scr.addEventListener('pointerdown', (e) => {
      if (e.target.closest('#ph-panel')) return;
      if (!pm()?.uiOn && e.button === 0 && e.detail > 1) pm()?.setUI(true); // double-click brings the UI back
      drag = { x: e.clientX, y: e.clientY };
      scr.setPointerCapture(e.pointerId);
    });
    scr.addEventListener('pointermove', (e) => {
      if (!drag) return;
      pm()?.look(e.clientX - drag.x, e.clientY - drag.y);
      drag = { x: e.clientX, y: e.clientY };
    });
    const end = () => { drag = null; };
    scr.addEventListener('pointerup', end);
    scr.addEventListener('pointercancel', end);
    scr.addEventListener('wheel', (e) => {
      if (e.target.closest('#ph-panel')) return;
      e.preventDefault();
      pm()?.zoom(e.deltaY * 0.02);
    }, { passive: false });
  }
}
