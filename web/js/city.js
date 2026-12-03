import * as THREE from 'three';
import { OrbitControls } from '/vendor/OrbitControls.js';

// Two looks: the night city (lit windows, light trails) and the same model in daylight.
export const THEMES = {
  light: { night: false, bg: '#f5f5f7', fog: [22, 44], ground: '#eceef2', street: '#d5d9e1', avenue: '#bcc3cf', wall: '#ffffff', roof: '#ffffff', hemi: ['#ffffff', '#98a2b8', 1.25], sun: ['#ffffff', 2.0], rim: ['#ffd9b0', 0.4],
    rest: '#e0421a', stadium: '#c4cad6', idle: '#8e8e93', go: '#0071e3', carry: '#d97800', wait: '#e0421a', ok: '#1a8f3c', late: '#d70015' },
  dark: { night: true, bg: '#000000', fog: [15, 30], ground: '#141925', street: '#28324a', avenue: '#46557a', wall: '#49536a', roof: '#6b7791', hemi: ['#a9c2f5', '#161b26', 2.1], sun: ['#cfe0ff', 3.2], rim: ['#ffab5e', 2.2],
    rest: '#c9654c', stadium: '#4a5575', idle: '#c7c7cc', go: '#58c4ff', carry: '#ffb454', wait: '#ff7a59', ok: '#30d158', late: '#ff453a' },
};
const GAP = 13; // the two cities sit side by side in one scene
const MAX_WAIT = 160, MAX_RING = 220, MAX_RIDERS = 40, MAX_TRAIL = 1400;
const TRAIL = 14; // minutes of route lit behind a moving rider
// phones get a lighter picture: no shadows and fewer pixels
const small = () => Math.min(innerWidth, innerHeight) <= 600;

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function canvasTexture(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// a sheet of windows, a few of them lit, repeated over the walls
const windowSheet = () => {
  const t = canvasTexture(512, (g, n) => {
    const r = rng(5); g.fillStyle = '#000'; g.fillRect(0, 0, n, n);
    for (let x = 0; x < 16; x++) for (let y = 0; y < 32; y++) { const p = r(); if (p > 0.2) continue; g.fillStyle = p < 0.13 ? '#ffd9a0' : '#bcd8ff'; g.globalAlpha = 0.35 + r() * 0.65; g.fillRect(x * 32 + 9, y * 16 + 5, 13, 6); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
};
const glowSprite = () => canvasTexture(128, (g, n) => { const q = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); q.addColorStop(0, '#ffffff'); q.addColorStop(0.18, '#ffffffaa'); q.addColorStop(1, '#ffffff00'); g.fillStyle = q; g.fillRect(0, 0, n, n); });

// many boxes as one mesh, so a whole city costs two draw calls
function merge(parts) {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const size = parts[0].attributes[name].itemSize, data = new Float32Array(parts.reduce((n, p) => n + p.attributes[name].array.length, 0));
    let at = 0; for (const p of parts) { data.set(p.attributes[name].array, at); at += p.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  parts.forEach((p) => p.dispose());
  return out;
}

export class Cities {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.single = !!opts.single; // one city, the evolved fleet, turning slowly: the landing page
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: !!opts.clear });
    this.r.setPixelRatio(Math.min(devicePixelRatio, small() ? 1.5 : 2));
    this.r.shadowMap.type = THREE.PCFShadowMap;
    this.r.shadowMap.autoUpdate = false; // only buildings cast shadows and they never move
    this.clear = !!opts.clear; // transparent background: the page shows through
    this.scene = new THREE.Scene();
    this.hemi = new THREE.HemisphereLight('#ffffff', '#000000', 1); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#ffffff', 2); this.sun.position.set(-7, 14, 6); this.scene.add(this.sun); this.scene.add(this.sun.target);
    this.rim = new THREE.DirectionalLight('#ffffff', 1); this.rim.position.set(8, 4, -7); this.scene.add(this.rim);
    const sc = this.sun.shadow.camera; Object.assign(sc, { left: -15, right: 15, top: 12, bottom: -12, near: 1, far: 50 });
    const map = this.single ? 2048 : 4096; this.sun.shadow.mapSize.set(map, map); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.02;
    this.cams = [-1, 1].map((side) => { const c = new THREE.PerspectiveCamera(34, 1, 0.1, 100); c.userData.cx = side * GAP / 2; return c; });
    this.cams[0].position.set(-GAP / 2 + 6.5, 10.5, 9.5);
    this.controls = new OrbitControls(this.cams[0], this.single ? document.createElement('div') : canvas);
    Object.assign(this.controls, { enablePan: false, enableDamping: true, dampingFactor: 0.08, minDistance: 8, maxDistance: 24, maxPolarAngle: 1.25, minPolarAngle: 0.35 });
    this.controls.target.set(-GAP / 2, 0, 0);
    this.windows = windowSheet(); this.glow = glowSprite();
    this.fleets = [];
    this.static = null;
    this.theme(opts.theme || 'dark');
    this.size();
    new ResizeObserver(() => this.size()).observe(canvas);
  }

  theme(name) {
    const T = THEMES[name] || THEMES.dark;
    this.T = T; this.name = name;
    this.col = Object.fromEntries(['idle', 'go', 'carry', 'wait', 'ok', 'late'].map((k) => [k, new THREE.Color(T[k])]));
    this.bg = new THREE.Color(T.bg);
    this.r.setClearColor(this.bg, this.clear ? 0 : 1);
    this.r.toneMapping = T.night ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping; this.r.toneMappingExposure = 1.25;
    this.scene.fog = new THREE.Fog(this.bg, ...T.fog);
    this.hemi.color.set(T.hemi[0]); this.hemi.groundColor.set(T.hemi[1]); this.hemi.intensity = T.hemi[2];
    this.sun.color.set(T.sun[0]); this.sun.intensity = T.sun[1]; this.rim.color.set(T.rim[0]); this.rim.intensity = T.rim[1];
    this.sun.castShadow = this.r.shadowMap.enabled = !small();
    if (this.city) { this.build(this.city); if (this.day) this.show(this.day); }
  }

  // where a city point (km) sits in the scene, for city 0 (left) or 1 (right)
  at(side, x, y, h = 0) { return new THREE.Vector3((side ? GAP / 2 : -GAP / 2) + x - 5, h, y - 5); }

  size() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return;
    this.r.setSize(w, h, false); this.vertical = !this.single && w < h * 1.05;
    for (const c of this.cams) c.aspect = this.single ? w / h : this.vertical ? w / (h / 2) : (w / 2) / h, c.updateProjectionMatrix();
  }

  build(city) {
    const T = this.T;
    const drop = (o) => { this.scene.remove(o); o.traverse((x) => { x.geometry?.dispose(); [x.material].flat().forEach((m) => m?.dispose()); }); };
    if (this.static) drop(this.static);
    for (const fl of this.fleets) for (const x of fl.all) drop(x);
    const g = new THREE.Group(); this.static = g; this.scene.add(g);
    const flat = (w, l, colour) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshBasicMaterial({ color: colour, toneMapped: false })); m.rotation.x = -Math.PI / 2; return m; };
    for (const side of [0, 1]) {
      const gs = new THREE.Group(); gs.userData.side = side; g.add(gs);
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 10.6), new THREE.MeshStandardMaterial({ color: T.ground, roughness: T.night ? 0.6 : 1, metalness: T.night ? 0.3 : 0 }));
      ground.rotation.x = -Math.PI / 2; ground.position.copy(this.at(side, 5, 5, -0.01)); ground.receiveShadow = true; gs.add(ground);
      // streets every half kilometre, avenues every two and a half
      for (let k = 0; k <= 20; k++) {
        const v = k * 0.5, major = k % 5 === 0, width = major ? 0.035 : 0.012, colour = major ? T.avenue : T.street;
        const a = flat(width, 10, colour); a.position.copy(this.at(side, v, 5, 0.002)); const b = flat(10, width, colour); b.position.copy(this.at(side, 5, v, 0.002)); gs.add(a, b);
      }
      // buildings: taller downtown, low at the edges, a few blocks left as parks
      const rand = rng(7), walls = [], roofs = [];
      for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) {
        if (rand() < 0.1) continue;
        const cx = i * 0.5 + 0.25, cy = j * 0.5 + 0.25, d = Math.hypot(cx - 5, cy - 5.2), tall = 0.06 + 0.8 * Math.exp(-(d * d) / 7) * (0.45 + rand());
        const w = 0.2 + rand() * 0.16, l = 0.2 + rand() * 0.16, h = tall * (0.5 + rand() * 0.8), at = this.at(side, cx, cy, h / 2);
        const box = new THREE.BoxGeometry(w, h, l).toNonIndexed(), du = rand(), dv = rand();
        const uv = box.attributes.uv, normal = box.attributes.normal;
        for (let v = 0; v < uv.count; v++) uv.setXY(v, uv.getX(v) * w * 1.1 + du, uv.getY(v) * h * 0.55 + dv);
        box.translate(at.x, at.y, at.z);
        const pick = (top) => { const keep = []; for (let v = 0; v < uv.count; v++) if ((normal.getY(v) > 0.5) === top) keep.push(v); const part = new THREE.BufferGeometry(); for (const n of ['position', 'normal', 'uv']) { const s = box.attributes[n].itemSize, data = new Float32Array(keep.length * s); keep.forEach((v, k) => data.set(box.attributes[n].array.subarray(v * s, v * s + s), k * s)); part.setAttribute(n, new THREE.BufferAttribute(data, s)); } return part; };
        walls.push(pick(false)); roofs.push(pick(true)); box.dispose();
      }
      const surface = (colour, lit) => new THREE.MeshStandardMaterial({ color: colour, roughness: T.night ? 0.42 : 0.85, metalness: T.night ? 0.35 : 0, ...(lit ? { emissive: '#ffffff', emissiveMap: this.windows, emissiveIntensity: 0.85 } : {}) });
      for (const [parts, material] of [[walls, surface(T.wall, T.night)], [roofs, surface(T.roof, false)]]) { const mesh = new THREE.Mesh(merge(parts), material); mesh.castShadow = mesh.receiveShadow = true; gs.add(mesh); }
      // restaurants
      const rm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 10), new THREE.MeshBasicMaterial({ color: T.rest, toneMapped: false }), city.rest.length);
      const m = new THREE.Matrix4();
      city.rest.forEach(([x, y], k) => { m.makeTranslation(this.at(side, x, y, 0.07)); rm.setMatrixAt(k, m); });
      gs.add(rm);
      const st = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.06, 8, 40), new THREE.MeshStandardMaterial({ color: T.stadium }));
      st.rotation.x = Math.PI / 2; st.position.copy(this.at(side, city.stadium[0], city.stadium[1], 0.05)); st.userData.stadium = true; gs.add(st);
    }
    // what moves, one set per fleet
    this.fleets = [0, 1].map((side) => {
      const basic = (extra) => new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false, ...extra });
      const riders = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 16, 12), basic(), MAX_RIDERS);
      const waits = new THREE.InstancedMesh(new THREE.BoxGeometry(0.065, 0.065, 0.065), basic(), MAX_WAIT);
      const ring = new THREE.RingGeometry(0.82, 1, 32); ring.rotateX(-Math.PI / 2);
      const rings = new THREE.InstancedMesh(ring, basic({ transparent: true, opacity: 0.9, depthWrite: false }), MAX_RING);
      const light = T.night ? { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false } : {};
      const trails = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), basic(light), MAX_TRAIL);
      const halo = new THREE.BufferGeometry();
      halo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_RIDERS * 3), 3));
      halo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_RIDERS * 3), 3));
      const halos = new THREE.Points(halo, new THREE.PointsMaterial({ size: 0.65, map: this.glow, vertexColors: true, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false }));
      halo.setDrawRange(0, 0);
      for (const x of [riders, waits, rings, trails]) { x.instanceMatrix.setUsage(THREE.DynamicDrawUsage); x.count = 0; x.frustumCulled = false; this.scene.add(x); }
      halos.frustumCulled = false; this.scene.add(halos);
      return { side, riders, waits, rings, trails, halos, all: [riders, waits, rings, trails, halos] };
    });
    this.city = city;
    this.r.shadowMap.needsUpdate = true;
  }

  show(day) {
    this.day = day;
    this.static.traverse((x) => { if (x.userData.stadium) x.visible = day.kind === 'event'; });
    this.r.shadowMap.needsUpdate = true;
  }

  frame(t) {
    const d = this.day; if (!d) return;
    const C = this.col, night = this.T.night, m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color(), T = Math.floor(t), f = t - T;
    for (const fl of this.fleets) {
      const data = d.fleets[fl.side ? 'evolved' : 'textbook'], N = data.pos.length;
      const halo = fl.halos.geometry.attributes.position, tint = fl.halos.geometry.attributes.color;
      let n = 0, s = 0;
      // one lit segment of a rider's route
      const segment = (ax, ay, bx, by, colour, strength) => {
        const len = Math.hypot(bx - ax, by - ay); if (len < 0.005 || s >= MAX_TRAIL) return;
        q.setFromAxisAngle(up, -Math.atan2(by - ay, bx - ax));
        m.compose(this.at(fl.side, (ax + bx) / 2, (ay + by) / 2, 0.03), q, new THREE.Vector3(len + 0.025, 0.008, night ? 0.045 : 0.04));
        fl.trails.setMatrixAt(s, m);
        fl.trails.setColorAt(s, night ? c.copy(colour).multiplyScalar(strength) : c.copy(colour).lerp(this.bg, 1 - strength)); s++;
        q.identity();
      };
      for (let i = 0; i < N && n < MAX_RIDERS; i++) {
        const st = data.state[i][Math.min(T, data.state[i].length - 1)];
        if (st < 0) continue;
        const p = data.pos[i], a = Math.min(T, p.length / 2 - 1), b = Math.min(a + 1, p.length / 2 - 1);
        const x = (p[2 * a] + (p[2 * b] - p[2 * a]) * f) / 100, y = (p[2 * a + 1] + (p[2 * b + 1] - p[2 * a + 1]) * f) / 100;
        const colour = st === 0 ? C.idle : st === 1 ? C.go : C.carry, here = this.at(fl.side, x, y, 0.11);
        // the route behind a busy rider, along one street and then the other, fading with age
        if (st > 0) {
          const from = Math.max(0, a - TRAIL);
          let px = p[2 * from] / 100, py = p[2 * from + 1] / 100;
          for (let k = from + 1; k <= a; k++) {
            const nx = p[2 * k] / 100, ny = p[2 * k + 1] / 100, strength = Math.max(0.08, 1 - (a - k) / TRAIL);
            segment(px, py, nx, py, colour, strength); segment(nx, py, nx, ny, colour, strength); px = nx; py = ny;
          }
          segment(px, py, x, py, colour, 1); segment(x, py, x, y, colour, 1);
        }
        m.compose(here, q, one); fl.riders.setMatrixAt(n, m); fl.riders.setColorAt(n, colour);
        halo.setXYZ(n, here.x, here.y, here.z); const dim = st === 0 ? 0.35 : 1; tint.setXYZ(n, colour.r * dim, colour.g * dim, colour.b * dim); n++;
      }
      fl.riders.count = n; fl.trails.count = s;
      fl.halos.geometry.setDrawRange(0, night ? n : 0); halo.needsUpdate = tint.needsUpdate = true;
      // orders waiting at restaurants, stacked a little so you can see the queue
      let w = 0, r = 0;
      const stack = {};
      for (let k = 0; k < d.orders.length && (w < MAX_WAIT || r < MAX_RING); k++) {
        const o = d.orders[k], rec = data.orders[k];
        if (o[0] > t) break;
        const picked = rec[2] ?? Infinity, done = rec[3];
        if (t < picked && !(rec[4] && t > o[0] + 45) && w < MAX_WAIT) {
          const [rx, ry] = this.city.rest[o[1]], h = (stack[o[1]] = (stack[o[1]] || 0) + 1);
          m.compose(this.at(fl.side, rx + 0.09, ry, 0.31 + h * 0.08), q, one); fl.waits.setMatrixAt(w, m);
          fl.waits.setColorAt(w, c.copy(C.wait).lerp(this.bg, t > o[4] - 8 ? 0 : 0.45)); w++;
        }
        if (done != null && t >= done && t < done + 22 && r < MAX_RING) {
          const age = (t - done) / 22, s2 = 0.08 + age * 0.32;
          m.compose(this.at(fl.side, o[2], o[3], 0.02), q, new THREE.Vector3(s2, 1, s2)); fl.rings.setMatrixAt(r, m);
          fl.rings.setColorAt(r, c.copy(done <= o[4] ? C.ok : C.late).lerp(this.bg, age)); r++;
        }
      }
      fl.waits.count = w; fl.rings.count = r;
      for (const x of [fl.riders, fl.waits, fl.rings, fl.trails]) { x.instanceMatrix.needsUpdate = true; if (x.instanceColor) x.instanceColor.needsUpdate = true; }
    }
  }

  // each view shows its own city only, so the neighbour never peeks in
  only(side) {
    this.static.children.forEach((gs) => (gs.visible = gs.userData.side === side));
    for (const fl of this.fleets) for (const x of fl.all) x.visible = fl.side === side;
  }

  render(spin = 0) {
    if (!this.static) return;
    if (this.single) { // a slow orbit around the right-hand city
      const R = this.cams[1], a = 0.75 + spin, c = new THREE.Vector3(GAP / 2 + (this.offset || 0), this.lookY || 0, 0.35);
      if (this.fov && R.fov !== this.fov) { R.fov = this.fov; R.updateProjectionMatrix(); }
      R.position.set(c.x + Math.sin(a) * (this.radius || 12.5), this.height || 8.2, c.z + Math.cos(a) * (this.radius || 12.5)); R.lookAt(c);
      this.sun.position.set(c.x - 7, 14, 6); this.sun.target.position.copy(c);
      this.only(1);
      this.r.setViewport(0, 0, this.canvas.clientWidth, this.canvas.clientHeight); this.r.render(this.scene, R); return;
    }
    this.controls.update();
    // the right camera mirrors the left one, around its own city
    const L = this.cams[0], R = this.cams[1];
    R.position.copy(L.position).add(new THREE.Vector3(GAP, 0, 0)); R.quaternion.copy(L.quaternion);
    this.sun.position.set(-7, 14, 6); this.sun.target.position.set(0, 0, 0);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    // shadows are drawn once with both cities visible
    if (this.r.shadowMap.needsUpdate) { this.static.children.forEach((gs) => (gs.visible = true)); this.r.setScissorTest(false); this.r.render(this.scene, L); }
    this.r.setScissorTest(true);
    this.cams.forEach((cam, k) => {
      const [x, y, vw, vh] = this.vertical ? [0, k ? 0 : h / 2, w, h / 2] : [k * w / 2, 0, w / 2, h];
      this.only(k);
      this.r.setViewport(x, y, vw, vh); this.r.setScissor(x, y, vw, vh); this.r.render(this.scene, cam);
    });
    this.r.setScissorTest(false);
  }
}
