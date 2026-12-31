import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createSwitch } from '../silk/switch.js';

const HOME = 0.2; // start and target sit this far from the centre along the travel axis
const good = new THREE.Color('#63dfba'), warn = new THREE.Color('#ffd27a'), bad = new THREE.Color('#ff6f6a');

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.output = createSwitch(renderer);
    this.output.mount(document.querySelector('.intro'), () => this.draw());
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
    pmrem.dispose();

    const scene = this.scene = new THREE.Scene();
    scene.environment = this.environment;
    scene.environmentIntensity = 0.55;
    const key = new THREE.SpotLight('#fff3e2', 11, 0, 0.62, 0.5, 2);
    key.position.set(0.7, 1.45, 0.3);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 3;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.002;
    const rim = new THREE.PointLight('#8c6cff', 1.3), cool = new THREE.PointLight('#7fd8e8', 0.45);
    rim.position.set(-0.9, 0.7, 0.6);
    cool.position.set(-1.0, 0.75, -0.7);
    scene.add(key, key.target, rim, cool);
    key.target.position.set(0, 0.08, 0);

    this.marks('출발', HOME, '#b29aff');
    this.marks('목표', -HOME, '#63dfba');

    this.hand = new THREE.Group();
    this.fingers = [0, Math.PI].map(turn => {
      const side = new THREE.Group(), root = new THREE.Group();
      side.rotation.y = turn;
      side.add(root);
      this.hand.add(side);
      return { side, root };
    });
    this.carriage = new THREE.Group();
    this.object = new THREE.Group();
    this.yaw = new THREE.Group();
    this.object.add(this.yaw);
    scene.add(this.hand, this.carriage, this.object);

    this.trail = new Line2(new LineGeometry(), new LineMaterial({ vertexColors: true, linewidth: 3.5 }));
    this.trail.frustumCulled = false;
    this.trail.visible = false;
    scene.add(this.trail);

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.05, 10);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableZoom: false, enablePan: false, minPolarAngle: 0.35, maxPolarAngle: 1.5 });
    this.controls.addEventListener('change', () => this.draw());
    this.close = false;
    this.detail = 2;
    this.slow = 0;
    this.key = key;
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
  }

  marks(text, z, color) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.066, 0.069, 96), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.0006, z);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const pen = canvas.getContext('2d');
    pen.font = '700 62px system-ui, "Malgun Gothic", "Noto Sans KR", sans-serif';
    pen.textAlign = 'center';
    pen.fillStyle = color;
    pen.fillText(text, 128, 68);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.0375), new THREE.MeshBasicMaterial({ map, transparent: true }));
    // Reads left to right from the default camera on the +x side.
    label.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0)));
    label.position.set(0.115, 0.0006, z);
    this.scene.add(ring, label);
  }

  static lit(scene) {
    scene.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    return scene;
  }

  fixed({ table, beam, carriage, mast, motor, collar }) {
    for (const part of [table, beam, carriage, mast, motor, collar]) Stage.lit(part);
    beam.position.set(-0.052, 0.49, 0);
    carriage.position.set(0, 0.49, 0);
    this.carriage.add(carriage);
    this.drive = new THREE.Group();
    this.drive.add(mast, motor, collar);
    this.hand.add(this.drive);
    this.scene.add(table, beam);
  }

  /** Swaps in freshly generated design parts. */
  tool({ finger, pad, palm, jaw }, { length, open }) {
    const drop = [];
    for (const { root } of this.fingers) { drop.push(...root.children); root.clear(); }
    if (this.palm) { drop.push(this.palm); this.hand.remove(this.palm); }
    for (const part of drop) if (part.name !== 'jaw') part.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    this.fingers.forEach(({ root, side }, i) => {
      const copy = part => i ? part.clone() : part;
      const bend = new THREE.Group();
      for (const part of [finger, pad]) { const p = copy(Stage.lit(part)); p.position.y = -length; bend.add(p); }
      const block = jaw.clone();
      block.name = 'jaw';
      root.add(bend, Stage.lit(block));
      root.position.y = length;
      side.userData.bend = bend;
    });
    this.palm = Stage.lit(palm);
    palm.position.y = this.drive.position.y = length;
    this.hand.add(palm);
    this.size = { length, open };
  }

  show(root) {
    this.yaw.clear();
    this.yaw.add(root);
  }

  /** @param pose frame values from C#, plus the centre of mass and bend per newton */
  pose({ handY, handZ, close, bend, x, y, z, tilt, yaw, comY, comZ, squash = 1 }) {
    this.hand.position.set(0, handY, handZ);
    this.carriage.position.z = handZ;
    for (const { side } of this.fingers) {
      const sign = side.rotation.y ? 1 : -1;
      side.position.x = sign * (this.size.open + close);
      side.userData.bend.rotation.z = -bend / this.size.length;
    }
    this.object.position.set(x, y, z);
    this.object.rotation.x = tilt;
    this.object.scale.x = squash;
    this.yaw.position.set(0, -comY, -comZ);
    this.yaw.rotation.y = yaw;
    if (this.close) {
      const target = new THREE.Vector3(0, handY + 0.05, handZ), shift = target.clone().sub(this.controls.target);
      this.controls.target.copy(target);
      this.camera.position.add(shift);
    }
    this.draw();
  }

  path(points, uses) {
    const colors = new Float32Array(points.length), c = new THREE.Color();
    uses.forEach((use, i) => {
      if (use < 0.7) c.copy(good).lerp(warn, use / 0.7); else c.copy(warn).lerp(bad, Math.min(1, (use - 0.7) / 0.3));
      c.toArray(colors, i * 3);
    });
    this.trail.geometry.dispose();
    this.trail.visible = uses.length > 1;
    if (!this.trail.visible) return;
    this.trail.geometry = new LineGeometry().setPositions(points).setColors(colors);
    this.trail.geometry.instanceCount = 0;
  }

  view(close) {
    this.close = close;
    const wide = this.camera.aspect > 1.15;
    const target = close ? new THREE.Vector3(0, this.hand.position.y + 0.05, this.hand.position.z) : new THREE.Vector3(0, wide ? 0.125 : 0.15, 0);
    const reach = close ? (wide ? 0.62 : 0.8) : wide ? Math.max(1.02, 1.62 / this.camera.aspect) : 1.42 / this.camera.aspect;
    this.controls.target.copy(target);
    this.camera.position.copy(target).add(new THREE.Vector3(0.84, 0.34, close ? 0.52 : 0.4).normalize().multiplyScalar(reach));
    this.controls.update();
    this.draw();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.detail));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.view(this.close);
  }

  /** One small transparent portrait of a model, drawn before the main view starts. */
  portrait(root) {
    const scene = new THREE.Scene(), box = new THREE.Box3().setFromObject(root), ball = box.getBoundingSphere(new THREE.Sphere());
    scene.environment = this.environment;
    const light = new THREE.DirectionalLight('#ffffff', 2);
    light.position.set(1, 2, 1);
    scene.add(root, light);
    const camera = new THREE.PerspectiveCamera(20, 1, 0.01, 10);
    camera.position.copy(ball.center).add(new THREE.Vector3(0.9, 0.42, 0.55).normalize().multiplyScalar(ball.radius / Math.sin(Math.PI / 18) * 0.98));
    camera.lookAt(ball.center);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(160, 160, false);
    this.renderer.render(scene, camera);
    scene.remove(root);
    return this.canvas.toDataURL();
  }

  /** Weak or software renderers get fewer pixels instead of a slideshow. */
  pace(milliseconds) {
    this.slow = milliseconds > 70 ? this.slow + 1 : 0;
    if (this.slow < 6 || this.detail < 0.7) return;
    this.slow = 0;
    this.detail = this.detail > 1 ? 1 : 0.6;
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.map?.dispose();
    this.key.shadow.map = null;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.detail));
    this.draw();
  }

  draw() {
    this.pending ??= requestAnimationFrame(() => {
      this.pending = null;
      this.output.render(this.scene, this.camera);
    });
  }
}
