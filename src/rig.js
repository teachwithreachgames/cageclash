'use strict';
// ================= RIGGED PLAYERS =================
// Quaternius "Universal Base Characters" (CC0) on the "Universal Animation Library" clips (CC0), as in RHL.
// Kits are painted on by a shader (shirt, shorts, socks, boots) from each vertex's T-pose position.
// Kicks, headers, slide tackles and skill moves are animated in code on top of the clips (leg IK + body lean).
const RIG = {
  ready: false, failed: false, SCALE: 1.05,
  LOWER: /^(root|pelvis|thigh_|calf_|foot_|ball_|spine_|neck_01|Head)/,
};
RIG.M = { ready: false, scene: null, clips: {}, hair: {} };
RIG.F = { ready: false, loading: false, scene: null, clips: {}, hair: {} };
const gltfGet = url => new Promise((res, rej) => new THREE.GLTFLoader().load(url, res, undefined, rej));

function rigSubclip(clip, re, keep) {
  return new THREE.AnimationClip(clip.name + (keep ? '_lo' : '_up'), clip.duration, clip.tracks.filter(t => re.test(t.name.split('.')[0]) === keep));
}
function clipsFrom(anims, out) {
  for (const c of anims) { out[c.name] = c; out[c.name + '_lo'] = rigSubclip(c, RIG.LOWER, true); out[c.name + '_up'] = rigSubclip(c, RIG.LOWER, false); }
}
function rigBody(sc) { let b; sc.traverse(o => { if (o.isSkinnedMesh && /SuperHero|Body/i.test(o.name)) b = o; }); return b; }
function rigLandmarks(sc) {
  sc.updateMatrixWorld(true);
  const P = n => { const o = sc.getObjectByName(n), v = new THREE.Vector3(); o.updateWorldMatrix(true, false); return v.setFromMatrixPosition(o.matrixWorld); };
  const b = rigBody(sc); b.geometry.computeBoundingBox();
  const top = b.geometry.boundingBox.max.y, maxX = b.geometry.boundingBox.max.x;
  return { ys: [0, P('foot_l').y, P('calf_l').y, P('thigh_l').y, P('spine_01').y, P('spine_02').y, P('spine_03').y, P('neck_01').y, P('Head').y, top],
           xs: [0, Math.abs(P('upperarm_l').x), Math.abs(P('lowerarm_l').x), Math.abs(P('hand_l').x), maxX] };
}
const pw = (v, a, b) => {           // piecewise-linear map of v from knots a → knots b
  if (v <= a[0]) return b[0] + (v - a[0]);
  for (let i = 1; i < a.length; i++) if (v <= a[i]) return b[i - 1] + (v - a[i - 1]) / (a[i] - a[i - 1]) * (b[i] - b[i - 1]);
  return b[b.length - 1] + (v - a[a.length - 1]);
};
// 'zone' = where each vertex would sit on the men's body: the kit shader's regions are authored there once
function addZoneAttr(sc, map) {
  const o = rigBody(sc); if (!o || o.geometry.attributes.zone) return;
  const pos = o.geometry.attributes.position;
  if (!map) { o.geometry.setAttribute('zone', pos.clone()); return; }
  const z = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    z[i * 3] = Math.sign(x) * pw(Math.abs(x), map.fx, map.mx); z[i * 3 + 1] = pw(y, map.fy, map.my); z[i * 3 + 2] = pos.getZ(i);
  }
  o.geometry.setAttribute('zone', new THREE.BufferAttribute(z, 3));
}
// ---- body proportions: the base model is a superhero build; slim it toward a footballer's ----
const SLIM = { M: { arm: 0.8, chest: 0.86, lat: 0.76, neck: 0.86, thigh: 0.9, calf: 0.9 }, F: { arm: 0.9, chest: 0.95, lat: 0.9, neck: 0.95, thigh: 0.95, calf: 0.94 } };
function slimBody(sc, gender) {
  const K = SLIM[gender], body = rigBody(sc);
  sc.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
  const L = n => new THREE.Vector3().setFromMatrixPosition(sc.getObjectByName(n).matrixWorld).applyMatrix4(inv);
  const sh = L('upperarm_l'), hand = L('hand_l'), neck = L('neck_01'), head = L('Head'), sp2 = L('spine_02'), sp3 = L('spine_03');
  const th = L('thigh_l'), kn = L('calf_l'), ft = L('foot_l');
  const p = body.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const ax = Math.abs(x), sg = Math.sign(x) || 1;
    if (y > sh.y - 0.22 && ax > sh.x - 0.04 && ax < hand.x) {
      const t = hsm(sh.x - 0.04, sh.x + 0.05, ax) * (1 - hsm(hand.x - 0.07, hand.x - 0.01, ax)), k = 1 - (1 - K.arm) * t;
      y = sh.y + (y - sh.y) * k; z = sh.z + (z - sh.z) * k;
    } else if (y > sp2.y - 0.05 && y < neck.y + 0.02) {
      const t = hsm(sp2.y - 0.05, sp2.y + 0.1, y) * (1 - hsm(neck.y - 0.04, neck.y + 0.02, y));
      z = sp3.z + (z - sp3.z) * (1 - (1 - K.chest) * t);
      if (ax > 0.1) { const tx = t * (1 - hsm(sh.x - 0.07, sh.x - 0.01, ax)); x = sg * (0.1 + (ax - 0.1) * (1 - (1 - K.lat) * tx)); }
    }
    if (y > ft.y + 0.06 && y < th.y + 0.02) {
      const t = y > kn.y ? hsm(kn.y + 0.02, kn.y + 0.1, y) * (1 - hsm(th.y - 0.1, th.y + 0.02, y)) : hsm(ft.y + 0.06, ft.y + 0.16, y) * (1 - hsm(kn.y - 0.1, kn.y - 0.02, y));
      const k = 1 - (1 - (y > kn.y ? K.thigh : K.calf)) * t, f = clamp((y - kn.y) / (th.y - kn.y), 0, 1), lx = lerp(kn.x, th.x, f) * sg, lz = lerp(kn.z, th.z, y > kn.y ? f : 0);
      x = lx + (x - lx) * k; z = lz + (z - lz) * k;
    }
    if (y > neck.y - 0.06 && y < head.y + 0.02 && Math.abs(x) < 0.12) {
      const t = hsm(neck.y - 0.06, neck.y - 0.02, y) * (1 - hsm(head.y - 0.03, head.y + 0.02, y)), k = 1 - (1 - K.neck) * t;
      x *= k; z = neck.z + (z - neck.z) * k;
    }
    p.setXYZ(i, x, y, z);
  }
  p.needsUpdate = true; body.geometry.computeVertexNormals();
}
const firstMesh = g => { let m = null; if (g) g.scene.traverse(o => { if (o.isMesh && !m) m = o; }); return m; };
function loadRig(onReady, onFail) {
  if (!THREE.GLTFLoader || !THREE.SkeletonUtils) { RIG.failed = true; onFail && onFail('loader missing'); return; }
  const opt = u => gltfGet(u).catch(() => null);
  Promise.all([gltfGet('assets/player.glb'), gltfGet('assets/anims.glb'), opt('assets/beard.glb'), opt('assets/hair_buzzed.glb'), opt('assets/hair_simpleparted.glb')]).then(([p, a, bd, hb, hp]) => {
    const M = RIG.M; M.scene = p.scene; clipsFrom(a.animations, M.clips);
    M.beard = firstMesh(bd); M.hair = { buzzed: firstMesh(hb), parted: firstMesh(hp) };
    M.land = rigLandmarks(p.scene); addZoneAttr(p.scene, null); slimBody(p.scene, 'M');
    RIG.ready = M.ready = true; onReady && onReady();
  }).catch(e => { RIG.failed = true; console.warn('Rig load failed: using simple players', e); onFail && onFail(e); });
}
function loadFemaleRig(done) {
  const F = RIG.F; if (F.ready) { done && done(); return; } if (F.loading || !RIG.M.ready) return; F.loading = true;
  const opt = u => gltfGet(u).catch(() => null);
  Promise.all([gltfGet('assets/player_f.glb'), gltfGet('assets/anims_f.glb'), opt('assets/hair_long.glb'), opt('assets/hair_buns.glb'), opt('assets/hair_buzzedfemale.glb')]).then(([p, a, hl, hb, hz]) => {
    F.scene = p.scene; clipsFrom(a.animations, F.clips);
    F.hair = { long: firstMesh(hl), buns: firstMesh(hb), buzzedf: firstMesh(hz) };
    const fl = rigLandmarks(p.scene), ml = RIG.M.land;
    addZoneAttr(p.scene, { fy: fl.ys, my: ml.ys, fx: fl.xs, mx: ml.xs }); slimBody(p.scene, 'F');
    F.ready = true; F.loading = false; done && done();
  }).catch(e => { F.loading = false; console.warn("Women's players failed to load", e); });
}

// ---- kit shader. Regions (men's T-pose, metres): head/neck above 1.53 · short sleeves to |x| 0.335 ·
// shirt above 0.93 · shorts 0.66–0.93 · bare knees · socks 0.115–0.47 · boots below ---
const KIT_STYLES = ['PLAIN', 'STRIPES', 'HOOPS', 'HALVES', 'SASH', 'YOKE'];
function kitMaterial(base, kit) {
  const m = base.clone();
  m.normalScale = new THREE.Vector2(0.6, 0.6);
  m.userData.u = {
    uShirt: { value: new THREE.Color(kit.shirt) }, uTrim: { value: new THREE.Color(kit.trim) }, uShorts: { value: new THREE.Color(kit.shorts) },
    uSocks: { value: new THREE.Color(kit.socks) }, uBoot: { value: new THREE.Color(kit.boot || 0x151515) }, uStyle: { value: kit.style || 0 },
    uSkin: { value: new THREE.Vector3(1, 1, 1) }, uSkinCol: { value: new THREE.Vector3(1, 1, 1) }, uSkinLift: { value: 0 }, uGlow: { value: 0 },
  };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, m.userData.u);
    sh.vertexShader = 'attribute vec3 zone;\nvarying vec3 vBind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vBind = zone;
      {
        float ax = abs(zone.x), y = zone.y, bulk = 0.0;
        if (ax > 0.335 && y > 1.2) bulk = 0.0;                         // bare forearms + hands
        else if (y > 1.53 && ax < 0.2) bulk = 0.0;                     // neck + head
        else if (y > 0.93) bulk = ax > 0.2 && y > 1.2 ? 0.02 : 0.014;   // shirt (sleeves a little looser)
        else if (y > 0.66) bulk = 0.03;                                // shorts
        else if (y > 0.47) bulk = 0.0;                                 // knees
        else if (y > 0.115) bulk = 0.007;                              // socks
        else bulk = 0.014;                                             // boots
        transformed += objectNormal * bulk;
      }`);
    sh.fragmentShader = 'varying vec3 vBind;\nuniform vec3 uShirt, uTrim, uShorts, uSocks, uBoot, uSkin, uSkinCol;\nuniform float uStyle, uSkinLift, uGlow;\n' +
      sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      {
        float ax = abs(vBind.x), y = vBind.y, x = vBind.x;
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float shade = clamp(0.55 + lum * 1.1, 0.6, 1.15);
        vec3 col = diffuseColor.rgb; bool dressed = true;
        if (ax > 0.335 && y > 1.2) dressed = false;
        else if (y > 1.53 && ax < 0.2) dressed = false;
        else if (y > 0.93) {                                            // shirt
          col = uShirt;
          bool torso = ax < 0.215 || y < 1.2;
          if (uStyle > 0.5 && uStyle < 1.5 && torso && fract((x + 1.0) * 7.0) < 0.5) col = uTrim;                 // stripes
          else if (uStyle > 1.5 && uStyle < 2.5 && fract(y * 6.5) < 0.5) col = uTrim;                              // hoops
          else if (uStyle > 2.5 && uStyle < 3.5 && x > 0.0) col = uTrim;                                          // halves
          else if (uStyle > 3.5 && uStyle < 4.5 && torso && abs(x - (y - 1.22) * 0.75) < 0.055) col = uTrim;      // sash
          else if (uStyle > 4.5 && y > 1.38) col = uTrim;                                                          // yoke
          if (y > 1.49 && ax < 0.13) col = uTrim;                                                                  // collar
          if (ax > 0.305) col = uTrim;                                                                             // sleeve cuffs
          if (vBind.z > 0.03 && length(vec2(x - 0.09, y - 1.37)) < 0.03) col = mix(uTrim, vec3(1.0), 0.45);       // badge
        }
        else if (y > 0.66) { col = uShorts; if (ax > 0.19) col = uTrim; }                  // shorts + side stripe
        else if (y > 0.47) dressed = false;                                                // knees
        else if (y > 0.115) { col = uSocks; if (y > 0.43) col = uTrim; }                   // socks + top band
        else { col = uBoot; if (y < 0.022) col = vec3(0.08); }                             // boots + sole
        if (dressed) diffuseColor.rgb = col * shade;
        else diffuseColor.rgb = mix(diffuseColor.rgb * uSkin, uSkinCol * clamp(lum / 0.34, 0.5, 1.25), uSkinLift);
        diffuseColor.rgb += vec3(1.0, 0.85, 0.2) * uGlow * 0.25;
      }`);
  };
  m.customProgramCacheKey = () => 'cageKit';
  return m;
}
// ---- looks: skin tone, hair, beard ----
const SKIN_TONES = [[1, 1, 1], [1.16, 1.06, 1.0], [0.8, 0.68, 0.58], [0.58, 0.46, 0.38], [0.42, 0.32, 0.26],
  [1.1, 1.0, 0.95, 0.93, 0.7, 0.54, 0.7], [1.2, 1.08, 1.02, 1.0, 0.82, 0.7, 0.85]];
const HAIR_COLORS = [0x2a1d14, 0x5a3a22, 0x141414, 0x9a5a2a, 0xc8b080, 0x3b2a1c, 0x1a1a1a];
const HAIR_M = ['buzzed', 'parted', 'buzzed', 'parted', ''];          // '' = shaved head
const HAIR_F = ['long', 'buns', 'buzzedf', 'long', 'buns'];
function makeLook(seed, gender) {
  const f = k => Math.abs((Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453) % 1);
  const hairs = gender === 'F' ? HAIR_F : HAIR_M;
  return { skin: SKIN_TONES[Math.floor(f(1) * SKIN_TONES.length)], hair: hairs[Math.floor(f(2) * hairs.length)],
           hairColor: HAIR_COLORS[Math.floor(f(3) * HAIR_COLORS.length)], beard: gender !== 'F' && f(4) < 0.4 };
}

class RigPlayer {
  constructor(kit, look, gender = 'M') {
    this.gender = RIG[gender] && RIG[gender].ready ? gender : 'M';
    const RG = RIG[this.gender]; this.clips = RG.clips;
    this.root = new THREE.Group();                 // faces +x (game convention); +z = the player's right
    this.tilt = new THREE.Group(); this.root.add(this.tilt);   // slide tackles lean the whole body back from the feet
    this.model = THREE.SkeletonUtils.clone(RG.scene);
    this.model.rotation.y = Math.PI / 2; this.model.scale.setScalar(RIG.SCALE);
    this.tilt.add(this.model);
    this.model.traverse(o => {
      if (!o.isSkinnedMesh) return;
      o.castShadow = true; o.frustumCulled = false;
      if (/SuperHero|Body/i.test(o.name)) { o.material = kitMaterial(o.material, kit); this.bodyMat = o.material; }
      else if (/Eyebrows/i.test(o.name)) { o.material = o.material.clone(); this.browMat = o.material; }
    });
    this.bones = {};
    this.model.traverse(o => { if (o.isBone || o.type === 'Bone') this.bones[o.name] = o; });
    // hair (and beard) are authored in T-pose model space: attach them to the head bone in the rest pose
    this.model.updateMatrixWorld(true);
    const head = this.bones.Head, add = src => {
      if (!src || !head) return null;
      const m = src.clone(); m.material = src.material.clone(); m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); m.scale.set(1, 1, 1);
      m.castShadow = true; this.model.add(m); this.model.updateMatrixWorld(true); head.attach(m); return m;
    };
    if (look.hair && RG.hair[look.hair]) this.hairMesh = add(RG.hair[look.hair]);
    if (look.beard && RG.beard) this.beardMesh = add(RG.beard);
    if (this.beardMesh) this.beardMesh.scale.multiply(new THREE.Vector3(1.04, 1, 1.06));
    this.setLook(look);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.lo = this.up = this.full = null; this.loName = this.upName = this.fullName = '';
    this._post = ['spine_01', 'spine_02', 'neck_01', 'thigh_r', 'calf_r', 'foot_r', 'thigh_l', 'calf_l', 'foot_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r']
      .map(n => this.bones[n]).filter(Boolean);
    this._postQ = this._post.map(() => null);
    this.upLock = 0;
  }
  setLook(look) {
    this.look = look;
    const u = this.bodyMat && this.bodyMat.userData.u, t = look.skin;
    if (u && t) { u.uSkin.value.set(t[0], t[1], t[2]); u.uSkinCol.value.set(t[3] || 1, t[4] || 1, t[5] || 1); u.uSkinLift.value = t[6] || 0; }
    for (const m of [this.hairMesh, this.beardMesh]) if (m) m.material.color.setHex(look.hairColor);
    if (this.browMat) this.browMat.color.setHex(look.hairColor);
  }
  setKit(kit) {
    const u = this.bodyMat && this.bodyMat.userData.u; if (!u) return;
    u.uShirt.value.setHex(kit.shirt); u.uTrim.value.setHex(kit.trim); u.uShorts.value.setHex(kit.shorts); u.uSocks.value.setHex(kit.socks);
    u.uBoot.value.setHex(kit.boot || 0x151515); u.uStyle.value = kit.style || 0;
  }
  _play(layer, name, fade = 0.18, opts = {}) {
    const nameField = layer + 'Name';
    if (this[nameField] === name && !opts.restart) return this[layer];
    const clip = this.clips[name]; if (!clip) return null;
    const act = this.mixer.clipAction(clip), prev = this[layer];
    const live = act.isRunning() && act.getEffectiveWeight() > 0.05;
    if (!live || opts.restart || opts.once) {
      act.reset();
      if (layer === 'lo' && prev && prev !== act && !opts.once) act.time = (prev.time / prev.getClip().duration % 1) * clip.duration;   // carry the stride on
    }
    act.enabled = true; act.stopFading();
    act.setLoop(opts.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    act.clampWhenFinished = !!opts.once;
    act.timeScale = opts.speed || 1;
    act.setEffectiveWeight(1);
    if (prev && prev !== act) act.crossFadeFrom(prev, fade, false); else act.fadeIn(fade);
    act.play();
    this[layer] = act; this[nameField] = name;
    return act;
  }
  stopLayer(layer, fade = 0.15) { if (this[layer]) { this[layer].fadeOut(fade); this[layer] = null; this[layer + 'Name'] = ''; } }
  playFull(name, opts = {}) {
    if (this.fullName === name && !opts.restart) return;
    this.stopLayer('lo', 0.12); this.stopLayer('up', 0.12);
    this._play('full', name, opts.fade || 0.15, opts);
  }
  playLayers(loName, upName, loSpeed = 1) {
    if (this.full) this.stopLayer('full', 0.2);
    const lo = this._play('lo', loName + '_lo', 0.2, { speed: loSpeed }); if (lo) lo.timeScale = loSpeed;
    if (!(this.upLock > 0)) { const up = this._play('up', upName + '_up', 0.2, { speed: loSpeed }); if (up && upName === loName) up.timeScale = loSpeed; }
  }
  playUpperOnce(name, speed = 1) {
    const clip = this.clips[name + '_up']; if (!clip) return;
    if (this.full) this.stopLayer('full', 0.1);
    this._play('up', name + '_up', 0.1, { once: true, speed, restart: true });
    this.upLock = clip.duration / speed;
  }
  // pose: { lean, kick: {u, kind, bx}, header: u, slide: u, arms }
  update(dt, pose) {
    if (this.upLock > 0) this.upLock -= dt;
    this._post.forEach((b, i) => { if (this._postQ[i]) b.quaternion.copy(this._postQ[i]); });   // the clip's pose from last frame (three skips unchanged tracks)
    this.mixer.update(dt);
    this._post.forEach((b, i) => { (this._postQ[i] || (this._postQ[i] = new THREE.Quaternion())).copy(b.quaternion); });
    // slide tackle: tip the whole body back from the feet
    const sl = pose.slide || 0;
    this.tilt.rotation.z = 1.1 * sl; this.tilt.position.y = -0.1 * sl;
    const sp = this.bones.spine_01;
    if (sp && pose.lean) sp.rotateX(pose.lean);
    this.model.updateMatrixWorld(true);
    const B = this.bones, R = RigPlayer;
    if (pose.kick) this._kick(pose.kick);
    if (sl > 0.01) {
      const w = sl;
      this._legTo('r', R.t5.set(1.05, 0.12, 0.16), w);
      this._legTo('l', R.t5.set(0.45, 0.1, -0.2), w);
      this._armTo('l', R.t5.set(-0.35, 0.12, -0.45), w);
    }
    if (pose.header) {                                   // jump: knees tucked a little; the lean (set by the caller) does the nod
      const w = Math.sin(Math.PI * clamp(pose.header, 0, 1)) * 0.8;
      for (const s of ['l', 'r']) { const f = this._bonePos('foot_' + s, R.t6); f.x -= 0.18; f.y += 0.22; this._legTo(s, f, w); }
      this._armTo('l', R.t5.set(0.2, 1.35, -0.5), w * 0.8); this._armTo('r', R.t5.set(0.2, 1.35, 0.5), w * 0.8);
    }
    if (pose.arms) {                                     // celebration: arms out wide
      this._armTo('l', R.t5.set(0.1, 1.5, -0.95), pose.arms); this._armTo('r', R.t5.set(0.1, 1.5, 0.95), pose.arms);
    }
  }
  // kick: windup → strike through the ball → follow-through → back to the running pose. All in root space (+x forward).
  _kick(k) {
    const R = RigPlayer, u = clamp(k.u, 0, 1), bx = k.bx || 0.6, P = RigPlayer.KICK[k.kind] || RigPlayer.KICK.pass;
    const F = this._bonePos('foot_r', R.t1).clone();
    const Bk = R.t2.set(P.b[0], P.b[1], P.b[2]), C = R.t3.set(bx + P.c[0], P.c[1], P.c[2]), D = R.t4.set(bx + P.d[0], P.d[1], P.d[2]);
    const T = R.t5;
    if (u < 0.4) T.copy(F).lerp(Bk, hsm(0, 0.4, u));
    else if (u < 0.5) T.copy(Bk).lerp(C, (u - 0.4) / 0.1);
    else if (u < 0.75) T.copy(C).lerp(D, hsm(0.5, 0.75, u));
    else T.copy(D).lerp(F, hsm(0.75, 1, u));
    this._legTo('r', T, 1);
    if (P.arms) {                                        // balance: left arm out front, right arm back
      const w = Math.sin(Math.PI * u) * P.arms;
      this._armTo('l', R.t6.set(0.25, 1.2, -0.6), w); this._armTo('r', R.t6.set(-0.3, 1.05, 0.5), w);
    }
  }
  _legTo(s, local, w) {
    if (w <= 0.001) return;
    const B = this.bones, R = RigPlayer, F = this._bonePos('foot_' + s, R.w1).clone();
    const T = R.g1.copy(F).lerp(local, Math.min(1, w)); this.root.localToWorld(T);
    this._twoBoneIK(B['thigh_' + s], B['calf_' + s], B['foot_' + s], T, R.g2.set(0, 0, 0));
  }
  _armTo(s, local, w) {
    if (w <= 0.001) return;
    const B = this.bones, R = RigPlayer, H = this._bonePos('hand_' + s, R.w1).clone();
    const T = R.g1.copy(H).lerp(local, Math.min(1, w)); this.root.localToWorld(T);
    this._twoBoneIK(B['upperarm_' + s], B['lowerarm_' + s], B['hand_' + s], T);
  }
  _bonePos(name, out) { out.setFromMatrixPosition(this.bones[name].matrixWorld); return this.root.worldToLocal(out); }
  _twoBoneIK(upper, lower, hand, T) {
    if (!upper || !lower || !hand) return;
    const R = RigPlayer;
    const S = R.w1.setFromMatrixPosition(upper.matrixWorld), E = R.w2.setFromMatrixPosition(lower.matrixWorld), H = R.w3.setFromMatrixPosition(hand.matrixWorld);
    const a = S.distanceTo(E), b = E.distanceTo(H);
    const dirST = R.w4.copy(T).sub(S); let c = dirST.length(); if (c < 1e-4) return; dirST.divideScalar(c);
    c = Math.min(c, (a + b) * 0.995); c = Math.max(c, Math.abs(a - b) + 0.01);
    const pole = R.w5.copy(E).sub(S); pole.addScaledVector(dirST, -pole.dot(dirST));
    if (pole.lengthSq() < 1e-6) pole.set(0, -1, 0); pole.normalize();
    const cosA = clamp((a * a + c * c - b * b) / (2 * a * c), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
    const newE = R.w6.copy(S).addScaledVector(dirST, a * cosA).addScaledVector(pole, a * sinA);
    this._rotateBone(upper, R.w7.copy(E).sub(S), R.w8.copy(newE).sub(S));
    upper.updateMatrixWorld(true);
    E.setFromMatrixPosition(lower.matrixWorld); H.setFromMatrixPosition(hand.matrixWorld);
    const goal = R.w7.copy(S).addScaledVector(dirST, c);
    this._rotateBone(lower, R.w8.copy(H).sub(E), goal.sub(E));
    lower.updateMatrixWorld(true);
  }
  _rotateBone(bone, from, to) {
    if (from.lengthSq() < 1e-8 || to.lengthSq() < 1e-8) return;
    const R = RigPlayer, qw = R.q1.setFromUnitVectors(from.normalize(), to.normalize());
    const parentQ = bone.parent.getWorldQuaternion(R.q2);
    const boneWorld = R.q3.copy(parentQ).multiply(bone.quaternion);
    boneWorld.premultiply(qw);
    bone.quaternion.copy(parentQ.invert().multiply(boneWorld));
  }
}
// kick shapes (root space, metres): b = top of the backswing, c = contact (x relative to the ball), d = follow-through
RigPlayer.KICK = {
  shot:  { b: [-0.5, 0.55, 0.2],  c: [-0.12, 0.14, 0.14], d: [0.45, 0.8, 0.06], arms: 0.8 },
  pass:  { b: [-0.28, 0.32, 0.22], c: [-0.12, 0.13, 0.16], d: [0.25, 0.35, 0.1], arms: 0.35 },
  lob:   { b: [-0.38, 0.42, 0.2],  c: [-0.16, 0.08, 0.14], d: [0.3, 0.95, 0.08], arms: 0.6 },
  volley:{ b: [-0.4, 0.7, 0.25],  c: [-0.1, 0.55, 0.14], d: [0.45, 0.95, 0.05], arms: 0.9 },
  poke:  { b: [0.05, 0.3, 0.25],  c: [0.2, 0.1, 0.12],   d: [0.15, 0.15, 0.2], arms: 0.2 },
  skill: { b: [0.35, 0.12, 0.32], c: [0.05, 0.32, -0.02], d: [-0.05, 0.12, -0.28], arms: 0.3 },
};
for (const k of ['t1','t2','t3','t4','t5','t6','w1','w2','w3','w4','w5','w6','w7','w8','g1','g2']) RigPlayer[k] = new THREE.Vector3();
for (const k of ['q1','q2','q3']) RigPlayer[k] = new THREE.Quaternion();

// fallback when the models can't load (opened straight from disk): a simple capsule player in kit colours
function simplePlayerMesh(kit) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.24, 0.8, 10), new THREE.MeshLambertMaterial({ color: kit.shirt })); body.position.y = 1.15;
  const shorts = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.3, 10), new THREE.MeshLambertMaterial({ color: kit.shorts })); shorts.position.y = 0.65;
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.5, 8), new THREE.MeshLambertMaterial({ color: kit.socks })); legs.position.y = 0.25;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), new THREE.MeshLambertMaterial({ color: 0xd9a77a })); head.position.y = 1.72;
  for (const m of [body, shorts, legs, head]) { m.castShadow = true; g.add(m); }
  return g;
}
