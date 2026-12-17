'use strict';
/* =========================================================
   CAGE CLASH · 3v3 street soccer in a cage
   core.js: config · helpers · audio · renderer · arena · particles
   Coordinates: x runs goal to goal (goals at ±HX), z across the cage, y up.
   ========================================================= */

// ---------------- CONFIG (tune here) ----------------
const CFG = {
  HX: 16, HZ: 10, CR: 1.2,          // cage half-length, half-width, corner radius (metres)
  ROOF: 6.5,                        // height of the cage roof
  GOAL_HW: 1.5, GOAL_H: 1.25, GOAL_D: 1.1,   // small goals: half-width, crossbar height, depth behind the end wall
  MATCH_LEN: 180,                   // one 3-minute game; a tie goes to golden goal
  BALL_R: 0.2, PL_R: 0.45, BLOCK_R: 0.36,   // ball radius · player body radius (for bumping) · body width a shot can hit
  GRAV: 18,
  RUN_SPD: 7.0, SPRINT_SPD: 9.2,    // running speeds (m/s)
  BALL_ROLL: 0.55,                  // rolling friction on the turf (per second, exponential)
  WALL_REST: 0.62, FLOOR_REST: 0.55, ROOF_REST: 0.5,
  SPRINT_DRAIN: 0.30, SPRINT_FILL: 0.16,
};

// ---------------- HELPERS ----------------
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[(Math.random() * arr.length) | 0];
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const hsm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const randn = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.87;   // roughly normal, sd ≈ 0.58·…
const store = {
  get(k, d) { try { const v = localStorage.getItem('cc_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('cc_' + k, JSON.stringify(v)); } catch (e) {} },
};

// ---------------- AUDIO (synthesized, no files) ----------------
const sfx = {
  ctx: null, buf: null, master: null, muted: store.get('muted', false), crowdG: null,
  init() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.6; this.master.connect(this.ctx.destination);
        const len = this.ctx.sampleRate * 2;
        this.buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        // crowd bed: looping filtered noise, swells on goals and chances
        const src = this.ctx.createBufferSource(); src.buffer = this.buf; src.loop = true;
        const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 550; f.Q.value = 0.6;
        this.crowdG = this.ctx.createGain(); this.crowdG.gain.value = 0.05;
        src.connect(f); f.connect(this.crowdG); this.crowdG.connect(this.master); src.start();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch (e) {}
  },
  toggleMute() { this.muted = !this.muted; store.set('muted', this.muted); if (this.master) this.master.gain.value = this.muted ? 0 : 0.6; },
  noise(dur, type, freq, gain, q) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this.buf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; if (q) f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t, Math.random() * 1.5); src.stop(t + dur);
  },
  tone(freq, dur, type, gain, to) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur);
  },
  crowd(level, secs = 2) {                         // swell the crowd, then settle back
    if (!this.crowdG) return; const t = this.ctx.currentTime, g = this.crowdG.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(level, t + 0.15); g.linearRampToValueAtTime(0.05, t + secs);
  },
  kick(p) { this.tone(140, 0.12, 'sine', Math.min(0.7, 0.25 + p / 40), 60); this.noise(0.06, 'lowpass', 900 + p * 40, Math.min(0.6, 0.2 + p / 40)); },
  touch() { this.tone(180, 0.05, 'sine', 0.08, 120); },
  fence(i) { this.noise(0.35, 'bandpass', 2600, Math.min(0.5, 0.05 + i / 40), 3); this.noise(0.18, 'lowpass', 300, Math.min(0.4, i / 40)); },
  post() { this.tone(1500, 0.5, 'triangle', 0.16, 1350); this.tone(2300, 0.3, 'sine', 0.07); },
  net() { this.noise(0.4, 'bandpass', 1400, 0.35, 0.8); },
  bump(p) { this.noise(0.2, 'lowpass', 300, Math.min(0.5, 0.15 + p / 30)); },
  whistle() { this.tone(2900, 0.3, 'sine', 0.13, 2750); },
  longWhistle() { this.tone(2900, 0.9, 'sine', 0.13, 2800); },
  tick() { this.tone(1300, 0.04, 'square', 0.04); },
  horn() { for (const f of [175, 220, 262]) this.tone(f, 1.6, 'sawtooth', 0.06); },
};

// ---------------- RENDERER + SCENE ----------------
const GFX = { mode: store.get('gfx', null) || (((navigator.deviceMemory && navigator.deviceMemory <= 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4)) ? 'LOW' : 'HIGH') };
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('game').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b16);
scene.fog = new THREE.Fog(0x070b16, 45, 110);
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 300);
camera.position.set(0, 15, 20);
scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x1a2a1a, 0.55));
const sun = new THREE.DirectionalLight(0xffffff, 0.85);      // the floodlights, as one soft key light
sun.position.set(6, 26, 10); sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 16, bottom: -16, near: 1, far: 70 });
scene.add(sun);
const gfxRatio = () => GFX.mode === 'HIGH' ? Math.min(2, window.devicePixelRatio || 1) : 0.8;
function applyGraphics() {
  const hi = GFX.mode === 'HIGH';
  renderer.setPixelRatio(gfxRatio()); renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = hi; sun.castShadow = hi;
  scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => { m.needsUpdate = true; }); });
}
applyGraphics();

// ---------------- ARENA ----------------
const NEAR_SIDE = [];          // near-side fence: hidden for the side-on camera so it never blocks the view
const ROOF_PARTS = [];         // roof net + beams: hidden while playing (the camera looks down through them), shown in menus and replays of the cage
const ARENA = { crowd: null, crowdBase: null, glows: [] };
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
function turfTexture() {
  const PX = 40, W = (CFG.HX * 2 + 4) * PX, H = (CFG.HZ * 2 + 4) * PX;   // 2 m apron of turf outside the walls
  return canvasTex(W, H, (g, w, h) => {
    const bands = 12;
    for (let i = 0; i < bands; i++) { g.fillStyle = i % 2 ? '#2f8a3c' : '#2a7e36'; g.fillRect(i * w / bands, 0, w / bands + 1, h); }
    const img = g.getImageData(0, 0, w, h), d = img.data;                // grain
    for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 22; d[i] += n * 0.5; d[i + 1] += n; d[i + 2] += n * 0.4; }
    g.putImageData(img, 0, 0);
    const X = x => (x + CFG.HX + 2) * PX, Z = z => (z + CFG.HZ + 2) * PX;
    g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 0.12 * PX; g.lineJoin = 'round';
    const ix = CFG.HX - 0.25, iz = CFG.HZ - 0.25;
    g.strokeRect(X(-ix), Z(-iz), X(ix) - X(-ix), Z(iz) - Z(-iz));                     // boundary
    g.beginPath(); g.moveTo(X(0), Z(-iz)); g.lineTo(X(0), Z(iz)); g.stroke();         // halfway
    g.beginPath(); g.arc(X(0), Z(0), 3 * PX, 0, Math.PI * 2); g.stroke();             // centre circle
    g.fillStyle = '#fff'; g.beginPath(); g.arc(X(0), Z(0), 0.2 * PX, 0, Math.PI * 2); g.fill();
    for (const s of [-1, 1]) {                                                         // shooting arcs (no keepers: just markings)
      g.beginPath(); g.arc(X(s * ix), Z(0), 4 * PX, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? Math.PI * 1.5 : Math.PI / 2); g.stroke();
      g.beginPath(); g.arc(X(s * (ix - 7)), Z(0), 0.16 * PX, 0, Math.PI * 2); g.fill();
    }
  });
}
function fenceTexture() {           // chain-link diamonds on transparent (alpha-tested)
  const t = canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.strokeStyle = '#c9d2dc'; g.lineWidth = 7;
    g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w / 2, 0); g.lineTo(w, h / 2); g.lineTo(w / 2, h); g.closePath(); g.stroke();
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function netTexture() {
  const t = canvasTex(64, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = '#f4f4f4'; g.lineWidth = 5; g.strokeRect(0, 0, w, h); });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function boardTexture(len) {        // low kickboard around the cage, with the game's name repeated
  return canvasTex(Math.round(len * 64), 64, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h); grd.addColorStop(0, '#1b2436'); grd.addColorStop(1, '#0d1322');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffd000'; g.fillRect(0, 0, w, 5);
    g.font = 'italic 34px Bungee, Impact, sans-serif'; g.textBaseline = 'middle';
    for (let x = 30; x < w - 120; x += 420) { g.fillStyle = '#ffffff'; g.fillText('CAGE', x, h / 2 + 3); g.fillStyle = '#ff5a1f'; g.fillText('CLASH', x + 112, h / 2 + 3); }
  });
}
function buildArena() {
  const { HX, HZ, ROOF, GOAL_HW, GOAL_H, GOAL_D } = CFG;
  // ground: dark asphalt lot, turf inside
  const lot = new THREE.Mesh(new THREE.PlaneGeometry(260, 200), new THREE.MeshLambertMaterial({ color: 0x15181d }));
  lot.rotation.x = -Math.PI / 2; lot.position.y = -0.02; lot.receiveShadow = true; scene.add(lot);
  const turf = new THREE.Mesh(new THREE.PlaneGeometry(HX * 2 + 4, HZ * 2 + 4), new THREE.MeshLambertMaterial({ map: turfTexture() }));
  turf.rotation.x = -Math.PI / 2; turf.receiveShadow = true; scene.add(turf);
  // fence + steel frame
  const steel = new THREE.MeshStandardMaterial({ color: 0x3b4352, roughness: 0.5, metalness: 0.6 });
  const fenceTex = fenceTexture();
  const fenceMat = (w, h) => { const t = fenceTex.clone(); t.needsUpdate = true; t.repeat.set(w / 0.55, h / 0.55);
    return new THREE.MeshLambertMaterial({ map: t, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, depthWrite: true }); };
  const wall = (w, h, x, y, z, ry, near) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), fenceMat(w, h)); m.position.set(x, y, z); m.rotation.y = ry; scene.add(m);
    if (near) NEAR_SIDE.push(m); return m;
  };
  wall(HX * 2, ROOF, 0, ROOF / 2, -HZ, 0, false);                 // far side
  wall(HX * 2, ROOF, 0, ROOF / 2, HZ, 0, true);                   // near side
  for (const s of [-1, 1]) {                                     // end walls with a goal-shaped gap
    const side = HZ - GOAL_HW;
    wall(side, ROOF, s * HX, ROOF / 2, -(GOAL_HW + side / 2), Math.PI / 2);
    wall(side, ROOF, s * HX, ROOF / 2, GOAL_HW + side / 2, Math.PI / 2);
    wall(GOAL_HW * 2, ROOF - GOAL_H, s * HX, GOAL_H + (ROOF - GOAL_H) / 2, 0, Math.PI / 2);
  }
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(HX * 2, HZ * 2), fenceMat(HX * 2, HZ * 2));
  roof.material.opacity = 0.35; roof.rotation.x = Math.PI / 2; roof.position.y = ROOF; scene.add(roof); ROOF_PARTS.push(roof);
  const bar = (a, b, r) => {
    const d = new THREE.Vector3().subVectors(b, a), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), steel);
    m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); m.castShadow = true; scene.add(m); return m;
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  for (let x = -HX; x <= HX + 0.01; x += HX / 4) for (const zs of [-1, 1]) { const p = bar(V(x, 0, zs * HZ), V(x, ROOF, zs * HZ), 0.07); if (zs > 0) NEAR_SIDE.push(p); }
  for (const s of [-1, 1]) for (const z of [-HZ / 2, -GOAL_HW - 0.05, GOAL_HW + 0.05, HZ / 2]) bar(V(s * HX, 0, z), V(s * HX, ROOF, z), 0.07);
  for (let x = -HX; x <= HX + 0.01; x += HX / 4) ROOF_PARTS.push(bar(V(x, ROOF, -HZ), V(x, ROOF, HZ), 0.05));       // roof beams
  for (const zs of [-1, 1]) { const r = bar(V(-HX, ROOF, zs * HZ), V(HX, ROOF, zs * HZ), 0.07); if (zs > 0) NEAR_SIDE.push(r); }
  for (const s of [-1, 1]) ROOF_PARTS.push(bar(V(s * HX, ROOF, -HZ), V(s * HX, ROOF, HZ), 0.07));
  // kickboards (0.5 m) along the walls, broken by the goal mouths
  const board = (len, x, z, ry, near) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.5, 0.08), [steel, steel, steel, steel, new THREE.MeshLambertMaterial({ map: boardTexture(len) }), new THREE.MeshLambertMaterial({ map: boardTexture(len) })]);
    m.position.set(x, 0.25, z); m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; scene.add(m); if (near) NEAR_SIDE.push(m);
  };
  board(HX * 2, 0, -HZ, 0); board(HX * 2, 0, HZ, 0, true);
  for (const s of [-1, 1]) { const L = HZ - GOAL_HW; board(L, s * HX, -(GOAL_HW + L / 2), Math.PI / 2); board(L, s * HX, GOAL_HW + L / 2, Math.PI / 2); }
  // goals (frame + net), set into the end walls
  const white = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.35, metalness: 0.2 });
  const nt = netTexture();
  for (const s of [-1, 1]) {
    const gx = s * HX, bx = s * (HX + GOAL_D);
    const post = (a, b) => { const m = bar(a, b, 0.06); m.material = white; };
    post(V(gx, 0, -GOAL_HW), V(gx, GOAL_H, -GOAL_HW)); post(V(gx, 0, GOAL_HW), V(gx, GOAL_H, GOAL_HW)); post(V(gx, GOAL_H, -GOAL_HW), V(gx, GOAL_H, GOAL_HW));
    post(V(gx, GOAL_H, -GOAL_HW), V(bx, GOAL_H * 0.75, -GOAL_HW)); post(V(gx, GOAL_H, GOAL_HW), V(bx, GOAL_H * 0.75, GOAL_HW));
    post(V(bx, 0, -GOAL_HW), V(bx, GOAL_H * 0.75, -GOAL_HW)); post(V(bx, 0, GOAL_HW), V(bx, GOAL_H * 0.75, GOAL_HW));
    const nm = (w, h) => { const t = nt.clone(); t.needsUpdate = true; t.repeat.set(w / 0.15, h / 0.15); return new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide }); };
    const back = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_HW * 2, GOAL_H * 0.75), nm(GOAL_HW * 2, GOAL_H * 0.75)); back.position.set(bx, GOAL_H * 0.375, 0); back.rotation.y = Math.PI / 2; scene.add(back);
    for (const zs of [-1, 1]) {
      const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(GOAL_D, 0); sh.lineTo(GOAL_D, GOAL_H * 0.75); sh.lineTo(0, GOAL_H); sh.closePath();
      const g = new THREE.ShapeGeometry(sh); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, g.attributes.position.getX(i), g.attributes.position.getY(i));
      const m = new THREE.Mesh(g, nm(1, 1)); m.material.map.repeat.set(1 / 0.15, 1 / 0.15); m.scale.x = s; m.position.set(gx, 0, zs * GOAL_HW); scene.add(m);
    }
    const top = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_D * 1.03, GOAL_HW * 2), nm(GOAL_D, GOAL_HW * 2)); top.position.set(s * (HX + GOAL_D / 2), GOAL_H * 0.875, 0);
    top.rotation.x = -Math.PI / 2; top.rotation.y = s * 0.22; scene.add(top);
  }
  // floodlight towers at the corners
  const glow = canvasTex(64, 64, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); r.addColorStop(0, 'rgba(255,255,240,1)'); r.addColorStop(0.3, 'rgba(255,250,220,0.5)'); r.addColorStop(1, 'rgba(255,250,220,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (HX + 5), z = sz * (HZ + 5), h = 15;
    bar(V(x, 0, z), V(x, h, z), 0.18);
    const head = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.2, 0.4), new THREE.MeshBasicMaterial({ color: 0xfffbe8 }));
    head.position.set(x, h + 0.5, z); head.lookAt(0, 0, 0); scene.add(head);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xfff6d0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.scale.set(9, 9, 1); s.position.set(x, h + 0.5, z); scene.add(s); ARENA.glows.push(s);
  }
  // city skyline (lit windows) far beyond the cage
  const winTex = canvasTex(64, 128, (g, w, h) => {
    g.fillStyle = '#0c1220'; g.fillRect(0, 0, w, h);
    for (let y = 6; y < h - 4; y += 10) for (let x = 5; x < w - 4; x += 10) if (Math.random() < 0.38) { g.fillStyle = pick(['#ffd88a', '#ffe9b8', '#9ad3ff', '#ffc070']); g.fillRect(x, y, 5, 6); }
  });
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + rand(-0.03, 0.03), r = rand(75, 105), w = rand(6, 14), h = rand(14, 46);
    const t = winTex.clone(); t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(w / 10, h / 20);
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), new THREE.MeshBasicMaterial({ map: t, fog: true }));
    b.position.set(Math.cos(a) * r, h / 2, Math.sin(a) * r * 0.8); b.lookAt(0, h / 2, 0); scene.add(b);
  }
  buildCrowd();
}
// crowd: simple instanced figures standing outside the far fence and the ends; they bounce on goals
function buildCrowd() {
  const body = new THREE.CylinderGeometry(0.22, 0.26, 1.15, 7); body.translate(0, 0.58, 0);
  const head = new THREE.SphereGeometry(0.17, 8, 6); head.translate(0, 1.33, 0);
  const merge = (a, b) => {
    const g = new THREE.BufferGeometry(), A = a.toNonIndexed(), B = b.toNonIndexed();
    for (const k of ['position', 'normal']) { const x = A.attributes[k].array, y = B.attributes[k].array, z = new Float32Array(x.length + y.length); z.set(x); z.set(y, x.length); g.setAttribute(k, new THREE.BufferAttribute(z, 3)); }
    return g;
  };
  const spots = [];
  const { HX, HZ } = CFG;
  for (let i = 0; i < 70; i++) spots.push([rand(-HX + 1, HX - 1), -HZ - rand(1.2, 5)]);
  for (const s of [-1, 1]) for (let i = 0; i < 26; i++) spots.push([s * (HX + rand(1.5, 4.5)), rand(-HZ + 1, HZ - 1)]);
  const m = new THREE.InstancedMesh(merge(body, head), new THREE.MeshLambertMaterial({ color: 0xffffff }), spots.length);
  const cols = [0x2b4a7a, 0x7a2b2b, 0x2b6a3a, 0xd0d0d0, 0x222222, 0x9a6a2b, 0x5a2b7a, 0xd96a1a, 0x1a8ad9];
  const M = new THREE.Matrix4(), C = new THREE.Color();
  ARENA.crowdBase = spots.map(([x, z], i) => {
    const s = rand(0.9, 1.08); M.makeScale(s, s, s).setPosition(x, 0, z); m.setMatrixAt(i, M); m.setColorAt(i, C.setHex(pick(cols)));
    return { x, z, s, ph: rand(0, 6) };
  });
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.castShadow = false; scene.add(m); ARENA.crowd = m;
}
function updateCrowd(t, excite) {
  const m = ARENA.crowd; if (!m) return;
  const M = new THREE.Matrix4();
  ARENA.crowdBase.forEach((c, i) => {
    const y = excite > 0 ? Math.max(0, Math.sin(t * 9 + c.ph)) * 0.35 * excite : Math.sin(t * 1.3 + c.ph) * 0.015;
    M.makeScale(c.s, c.s, c.s).setPosition(c.x, y, c.z); m.setMatrixAt(i, M);
  });
  m.instanceMatrix.needsUpdate = true;
}

// ---------------- PARTICLES ----------------
const particles = [];
const partGeo = new THREE.BoxGeometry(1, 1, 1);
function spawnP(x, y, z, vx, vy, vz, color, size, life, grav = 14) {
  const m = new THREE.Mesh(partGeo, new THREE.MeshBasicMaterial({ color, transparent: true }));
  m.position.set(x, y, z); m.scale.setScalar(size); scene.add(m);
  particles.push({ m, vx, vy, vz, life, max: life, grav, spin: rand(-8, 8) });
}
function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.life -= dt;
    if (p.life <= 0) { scene.remove(p.m); p.m.material.dispose(); particles.splice(i, 1); continue; }
    p.vy -= p.grav * dt; p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt;
    if (p.m.position.y < 0.02) { p.m.position.y = 0.02; p.vy *= -0.3; p.vx *= 0.7; p.vz *= 0.7; }
    p.m.rotation.x += p.spin * dt; p.m.rotation.y += p.spin * dt; p.m.material.opacity = Math.min(1, p.life / p.max * 2);
  }
}
function turfKick(x, z, n, power = 1) {
  for (let i = 0; i < n; i++) spawnP(x + rand(-0.2, 0.2), 0.05, z + rand(-0.2, 0.2), rand(-1.5, 1.5) * power, rand(1.5, 3.5) * power, rand(-1.5, 1.5) * power, pick([0x2f8a3c, 0x256b2f, 0x1c1c1c]), rand(0.04, 0.08), rand(0.4, 0.7));
}
function confetti(n) {
  for (let i = 0; i < n; i++) spawnP(rand(-8, 8), rand(7, 11), rand(-6, 6), rand(-1, 1), rand(-1, 1), rand(-1, 1), pick([0xffd000, 0xff3b3b, 0xffffff, 0x3ba0ff, 0x3ddc84]), rand(0.08, 0.16), rand(3, 5), 1.6);
}
