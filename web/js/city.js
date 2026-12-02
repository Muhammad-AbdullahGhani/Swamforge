import * as THREE from 'three';
import { OrbitControls } from '/vendor/OrbitControls.js';

const BG = new THREE.Color('#08070c');
const COL = { idle: new THREE.Color('#6a6780'), go: new THREE.Color('#5fd4c4'), carry: new THREE.Color('#c9b6ff'), wait: new THREE.Color('#ff6fae'), ok: new THREE.Color('#6fe0b5'), late: new THREE.Color('#ff6fae') };
const GAP = 13; // the two cities sit side by side in one scene
const MAX_WAIT = 160, MAX_RING = 220;

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export class Cities {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.single = !!opts.single; // one city, the evolved fleet, turning slowly: the landing page hero
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.r.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.r.setClearColor(BG, 1);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(BG, 16, 38);
    this.scene.add(new THREE.HemisphereLight('#9a90d6', '#0a0910', 1.1));
    const sun = new THREE.DirectionalLight('#ffffff', 1.6); sun.position.set(8, 14, 6); this.scene.add(sun);
    this.cams = [-1, 1].map((side) => { const c = new THREE.PerspectiveCamera(34, 1, 0.1, 100); c.userData.cx = side * GAP / 2; return c; });
    this.cams[0].position.set(-GAP / 2 + 6.5, 10.5, 9.5);
    this.controls = new OrbitControls(this.cams[0], this.single ? document.createElement('div') : canvas);
    Object.assign(this.controls, { enablePan: false, enableDamping: true, dampingFactor: 0.08, minDistance: 8, maxDistance: 24, maxPolarAngle: 1.25, minPolarAngle: 0.35 });
    this.controls.target.set(-GAP / 2, 0, 0);
    this.fleets = [];
    this.static = null;
    this.size();
    new ResizeObserver(() => this.size()).observe(canvas);
  }

  // where a city point (km) sits in the scene, for city 0 (left) or 1 (right)
  at(side, x, y, h = 0) { return new THREE.Vector3((side ? GAP / 2 : -GAP / 2) + x - 5, h, y - 5); }

  size() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return;
    this.r.setSize(w, h, false); this.vertical = !this.single && w < h * 1.05;
    for (const c of this.cams) c.aspect = this.single ? w / h : this.vertical ? w / (h / 2) : (w / 2) / h, c.updateProjectionMatrix();
  }

  build(city) {
    if (this.static) this.scene.remove(this.static);
    const g = new THREE.Group(); this.static = g; this.scene.add(g);
    for (const side of [0, 1]) {
      const gs = new THREE.Group(); gs.userData.side = side; g.add(gs);
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 10.6), new THREE.MeshStandardMaterial({ color: '#0f0e17', roughness: 1 }));
      ground.rotation.x = -Math.PI / 2; ground.position.copy(this.at(side, 5, 5, -0.01)); gs.add(ground);
      // streets every half kilometre, avenues every two and a half
      const pts = [], avs = [];
      for (let k = 0; k <= 20; k++) { const v = k * 0.5, list = k % 5 === 0 ? avs : pts; list.push(this.at(side, v, 0, 0.002), this.at(side, v, 10, 0.002), this.at(side, 0, v, 0.002), this.at(side, 10, v, 0.002)); }
      gs.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#221f30' })));
      gs.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(avs), new THREE.LineBasicMaterial({ color: '#36314c' })));
      // buildings: taller downtown, low at the edges, a few blocks left as parks
      const rand = rng(7), boxes = [];
      for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) {
        if (rand() < 0.1) continue;
        const cx = i * 0.5 + 0.25, cy = j * 0.5 + 0.25, d = Math.hypot(cx - 5, cy - 5.2), tall = 0.06 + 0.9 * Math.exp(-(d * d) / 7) * (0.5 + rand());
        const n = rand() < 0.5 ? 1 : 2;
        for (let k = 0; k < n; k++) { const w = 0.16 + rand() * 0.2, l = 0.16 + rand() * 0.2; boxes.push([cx + (rand() - 0.5) * (0.4 - w), cy + (rand() - 0.5) * (0.4 - l), w, l, tall * (0.4 + rand() * 0.8)]); }
      }
      const bm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 }), boxes.length);
      const m = new THREE.Matrix4(), c = new THREE.Color();
      boxes.forEach(([x, y, w, l, h], k) => { m.compose(this.at(side, x, y, h / 2), new THREE.Quaternion(), new THREE.Vector3(w, h, l)); bm.setMatrixAt(k, m); bm.setColorAt(k, c.setHSL(0.7, 0.12, 0.11 + rand() * 0.06 + h * 0.05)); });
      gs.add(bm);
      // restaurants glow
      const rm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 0.32, 10), new THREE.MeshBasicMaterial({ color: '#b48cff' }), city.rest.length);
      city.rest.forEach(([x, y], k) => { m.makeTranslation(this.at(side, x, y, 0.16)); rm.setMatrixAt(k, m); });
      gs.add(rm);
      const st = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.06, 8, 40), new THREE.MeshStandardMaterial({ color: '#4a4170', emissive: '#2a1f55' }));
      st.rotation.x = Math.PI / 2; st.position.copy(this.at(side, city.stadium[0], city.stadium[1], 0.05)); st.userData.stadium = true; gs.add(st);
    }
    // what moves, one set per fleet
    this.fleets = [0, 1].map((side) => {
      const riders = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 14, 10), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 40);
      const waits = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.07, 0.07), new THREE.MeshBasicMaterial({ color: '#ffffff' }), MAX_WAIT);
      const ring = new THREE.RingGeometry(0.8, 1, 28); ring.rotateX(-Math.PI / 2);
      const rings = new THREE.InstancedMesh(ring, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false }), MAX_RING);
      for (const x of [riders, waits, rings]) { x.instanceMatrix.setUsage(THREE.DynamicDrawUsage); x.count = 0; x.frustumCulled = false; this.scene.add(x); }
      return { side, riders, waits, rings };
    });
    this.city = city;
  }

  show(day) {
    this.day = day;
    this.static.traverse((x) => { if (x.userData.stadium) x.visible = day.kind === 'event'; });
    if (this.single) { // only the evolved city is drawn
      this.static.children.forEach((gs) => (gs.visible = gs.userData.side === 1));
      for (const x of [this.fleets[0].riders, this.fleets[0].waits, this.fleets[0].rings]) x.visible = false;
    }
  }

  frame(t) {
    const d = this.day; if (!d) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color(), T = Math.floor(t), f = t - T;
    for (const fl of this.fleets) {
      const data = d.fleets[fl.side ? 'evolved' : 'textbook'], N = data.pos.length;
      // riders, smoothly between minutes
      let n = 0;
      for (let i = 0; i < N; i++) {
        const st = data.state[i][Math.min(T, data.state[i].length - 1)];
        if (st < 0) continue;
        const p = data.pos[i], a = Math.min(T, p.length / 2 - 1), b = Math.min(a + 1, p.length / 2 - 1);
        const x = (p[2 * a] + (p[2 * b] - p[2 * a]) * f) / 100, y = (p[2 * a + 1] + (p[2 * b + 1] - p[2 * a + 1]) * f) / 100;
        m.compose(this.at(fl.side, x, y, 0.12), q, one); fl.riders.setMatrixAt(n, m); fl.riders.setColorAt(n, st === 0 ? COL.idle : st === 1 ? COL.go : COL.carry); n++;
      }
      fl.riders.count = n;
      // orders waiting at restaurants, stacked a little so you can see the queue
      let w = 0, r = 0;
      const stack = {};
      for (let k = 0; k < d.orders.length && (w < MAX_WAIT || r < MAX_RING); k++) {
        const o = d.orders[k], s = data.orders[k];
        if (o[0] > t) break;
        const picked = s[2] ?? Infinity, done = s[3];
        if (t < picked && !(s[4] && t > o[0] + 45) && w < MAX_WAIT) {
          const [rx, ry] = this.city.rest[o[1]], h = (stack[o[1]] = (stack[o[1]] || 0) + 1);
          m.compose(this.at(fl.side, rx + 0.09, ry, 0.33 + h * 0.085), q, one); fl.waits.setMatrixAt(w, m);
          fl.waits.setColorAt(w, c.copy(COL.wait).multiplyScalar(t > o[4] - 8 ? 1 : 0.55)); w++;
        }
        if (done != null && t >= done && t < done + 22 && r < MAX_RING) {
          const age = (t - done) / 22, s2 = 0.08 + age * 0.32;
          m.compose(this.at(fl.side, o[2], o[3], 0.02), q, new THREE.Vector3(s2, 1, s2)); fl.rings.setMatrixAt(r, m);
          fl.rings.setColorAt(r, c.copy(done <= o[4] ? COL.ok : COL.late).lerp(BG, age)); r++;
        }
      }
      fl.waits.count = w; fl.rings.count = r;
      for (const x of [fl.riders, fl.waits, fl.rings]) { x.instanceMatrix.needsUpdate = true; if (x.instanceColor) x.instanceColor.needsUpdate = true; }
    }
  }

  render(spin = 0) {
    if (this.single) { // a slow orbit around the right-hand city, framed wide for a page background
      const R = this.cams[1], a = 0.75 + spin, c = new THREE.Vector3(GAP / 2 + (this.offset || 0), 0, 0.6);
      R.position.set(c.x + Math.sin(a) * 12.5, 8.2, c.z + Math.cos(a) * 12.5); R.lookAt(c);
      this.r.setViewport(0, 0, this.canvas.clientWidth, this.canvas.clientHeight); this.r.render(this.scene, R); return;
    }
    this.controls.update();
    // the right camera mirrors the left one, around its own city
    const L = this.cams[0], R = this.cams[1];
    R.position.copy(L.position).add(new THREE.Vector3(GAP, 0, 0)); R.quaternion.copy(L.quaternion);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, pr = this.r.getPixelRatio();
    this.r.setScissorTest(true);
    this.cams.forEach((cam, k) => {
      const [x, y, vw, vh] = this.vertical ? [0, k ? 0 : h / 2, w, h / 2] : [k * w / 2, 0, w / 2, h];
      this.r.setViewport(x, y, vw, vh); this.r.setScissor(x, y, vw, vh); this.r.render(this.scene, cam);
    });
    this.r.setScissorTest(false);
    void pr;
  }
}
