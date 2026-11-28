import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildCarModel } from './carModel.js';

/** 3D showroom used behind the main menu and the garage screen. */
export class Showroom {
  constructor(graphics) {
    this.graphics = graphics;
    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color(0x07080c);
    scene.fog = new THREE.Fog(0x07080c, 14, 34);
    this.camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 200);

    const pmrem = new THREE.PMREMGenerator(graphics.renderer);
    this.env = pmrem.fromScene(new RoomEnvironment(), 0.04);
    pmrem.dispose();
    scene.environment = this.env.texture;
    scene.environmentIntensity = 0.55;

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(40, 64),
      new THREE.MeshPhysicalMaterial({ color: 0x0c0d11, roughness: 0.3, metalness: 0.2, clearcoat: 0.6, envMapIntensity: 0.12 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    this.turntable = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(3.8, 3.9, 0.12, 96),
      new THREE.MeshStandardMaterial({ color: 0x24272e, metalness: 0.9, roughness: 0.3 }),
    );
    disc.position.y = 0.06;
    disc.receiveShadow = true;
    this.turntable.add(disc);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.85, 0.035, 8, 128),
      new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x00d0ff, emissiveIntensity: 4 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.12;
    this.turntable.add(ring);
    scene.add(this.turntable);

    const key = new THREE.SpotLight(0xffffff, 260, 40, Math.PI / 6, 0.5, 1.6);
    key.position.set(4, 11, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0002;
    scene.add(key);
    const rimA = new THREE.PointLight(0xff2a3a, 40, 25);
    rimA.position.set(-7, 2.5, -5);
    const rimB = new THREE.PointLight(0x2a7bff, 40, 25);
    rimB.position.set(7, 2.5, -5);
    scene.add(rimA, rimB, new THREE.AmbientLight(0xffffff, 0.08));

    // light strips on the back wall
    const stripMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 2.2 });
    for (let i = -3; i <= 3; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.08, 6, 0.08), stripMat);
      s.position.set(i * 3.2, 3, -14);
      scene.add(s);
    }

    this.car = null;
    this.angle = 0.6;
    this.spinVel = 0.25;
    this.dragging = false;
    this.offsetX = 0;
    this.active = false;
    const el = graphics.renderer.domElement;
    let lastX = 0;
    el.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      this.dragging = true;
      lastX = e.clientX;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      this.angle += dx * 0.01;
      this.spinVel = dx * 0.6;
    });
    window.addEventListener('pointerup', () => { this.dragging = false; });
  }

  /** Swap the generic room for a photographed studio (softboxes) so paint shows real highlights. */
  useStudio(tex) {
    const pmrem = new THREE.PMREMGenerator(this.graphics.renderer);
    const rt = pmrem.fromEquirectangular(tex);
    pmrem.dispose();
    this.env?.dispose();
    this.env = rt;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.9;
  }

  setCar(shape, color) {
    if (this.car && this.car.shape === shape) {
      this.car.model.setColor(color);
      return;
    }
    if (this.car) {
      this.turntable.remove(this.car.model.root);
      this.car.model.dispose();
    }
    const model = buildCarModel(shape, color);
    model.root.position.y = 0.12;
    model.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.turntable.add(model.root);
    this.car = { shape, model };
  }

  /** Shift the car sideways so UI panels don't cover it (fraction of screen). */
  setFraming(offsetX) {
    this.offsetX = offsetX;
  }

  activate() {
    this.active = true;
    this.graphics.renderer.toneMappingExposure = 1.0;
    this.graphics.fx.sun = null;
    this.graphics.fx.speed = 0;
    this.graphics.fx.lines = 0;
    this.graphics.fx.grade = { saturation: 1.1, contrast: 1.08, vignette: 0.6, warmth: 0 };
    this.graphics.setView(this.scene, this.camera, 0.4, 2.6, { ao: true, aoRadius: 0.9, aoIntensity: 3.2 });
  }

  deactivate() {
    this.active = false;
    this.dragging = false;
  }

  update(dt) {
    if (!this.dragging && !this.freeze) {
      this.spinVel += (0.25 - this.spinVel) * Math.min(1, dt * 1.5);
      this.angle += this.spinVel * dt;
    }
    this.turntable.rotation.y = this.angle;
    for (const w of this.car?.model.wheels ?? []) w.spin.rotation.x = 0;
    const aspect = window.innerWidth / window.innerHeight;
    const dist = (aspect < 1 ? 15 : 12) * (this.zoom ?? 1);
    this.camera.position.set(0, 2.6, dist);
    this.camera.lookAt(0, 0.7, 0);
    // pan the view so the car sits in the free part of the screen
    this.camera.setViewOffset(window.innerWidth, window.innerHeight, -this.offsetX * window.innerWidth, 0, window.innerWidth, window.innerHeight);
  }
}
