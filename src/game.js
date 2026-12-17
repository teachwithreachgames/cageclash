'use strict';
// ================= GAME: match flow · menus · HUD · camera · input · loop =================
const CAM = { mode: store.get('cam', 'SIDE') };
const camMode = () => camera.aspect < 0.9 ? 'BEHIND' : CAM.mode;     // tall phone screens look down the cage's length
const pad = { x: 0, z: 0, act: {}, prev: [], nav: '', navT: 0, connected: false, id: '' };
const game = {
  state: 'title', stateT: 0, paused: false, menu: null, mode: 'demo', league: store.get('league', 'M'),
  humanTeam: null, teamIdx: [0, 1], diff: store.get('diff', 1), score: [0, 0], clock: CFG.MATCH_LEN, golden: false,
  chaser: [null, null], shake: 0, scorers: [], kickTeam: 0, pendingSwitch: null, switchT: 0, postT: 0, excite: 0,
  aiSpeed: 1, aiErr: 1, aiThink: 0.3, aiTackle: 1, aiSkill: 1, aiShoot: 0.27, lastGoal: null, kits: null,
};
let time = 0;
function setDifficulty(i) { const D = DIFF[i]; Object.assign(game, { aiSpeed: D.speed, aiErr: D.err, aiThink: D.think, aiTackle: D.tackle, aiSkill: D.skill, aiShoot: D.shoot }); }
function setState(s) { game.state = s; game.stateT = 0; }

// ---------------- WORLD OBJECTS ----------------
buildArena();
function ballTexture() {             // an original ball: white with two swept bands
  return canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#f6f6f2'; g.fillRect(0, 0, w, h);
    for (const [c, o] of [['#ff5a1f', 0], ['#14254f', 0.5]]) {
      g.strokeStyle = c; g.lineWidth = 13; g.beginPath();
      for (let x = 0; x <= w; x += 4) { const y = h / 2 + Math.sin((x / w + o) * Math.PI * 4) * h * 0.28; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    g.fillStyle = '#14254f'; for (const [x, y] of [[64, 22], [192, 106]]) { g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill(); }
  });
}
const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(CFG.BALL_R, 24, 16), new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.45 }));
ballMesh.castShadow = true; scene.add(ballMesh);
const ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.26, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
ballShadow.rotation.x = -Math.PI / 2; ballShadow.position.y = 0.012; scene.add(ballShadow);
const humanRing = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 32), new THREE.MeshBasicMaterial({ color: 0xffd000, transparent: true, opacity: 0.9, depthWrite: false }));
humanRing.rotation.x = -Math.PI / 2; scene.add(humanRing);
const humanArrow = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.4, 4), new THREE.MeshBasicMaterial({ color: 0xffd000 }));
humanArrow.rotation.x = Math.PI; scene.add(humanArrow);
const passRing = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 28), new THREE.MeshBasicMaterial({ color: 0x9ad3ff, transparent: true, opacity: 0.7, depthWrite: false }));
passRing.rotation.x = -Math.PI / 2; scene.add(passRing);
let trophy = null;
function makeTrophy() {              // a silver cup on a pedestal, turned on a lathe
  const g = new THREE.Group();
  const pts = [[0, 0], [0.28, 0], [0.28, 0.08], [0.2, 0.1], [0.08, 0.2], [0.06, 0.45], [0.12, 0.52], [0.3, 0.62], [0.36, 0.85], [0.37, 1.0], [0.34, 1.0], [0.32, 0.86], [0.26, 0.66], [0.0, 0.6]].map(([x, y]) => new THREE.Vector2(x, y));
  const silver = new THREE.MeshStandardMaterial({ color: 0xdfe6ee, metalness: 0.45, roughness: 0.25, emissive: 0x2a2f36 });
  const cup = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), silver); cup.castShadow = true; g.add(cup);
  for (const s of [-1, 1]) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.025, 8, 20, Math.PI * 1.2), silver); h.position.set(s * 0.38, 0.8, 0); h.rotation.z = s > 0 ? -Math.PI * 0.6 : Math.PI * 0.4 + Math.PI; g.add(h); }
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 1, 20), new THREE.MeshStandardMaterial({ color: 0x14254f, roughness: 0.6 })); ped.position.y = -0.5; g.add(ped);
  g.position.y = 1; g.scale.setScalar(1.3); return g;
}

// ---------------- TEAMS ON THE PITCH ----------------
function clearPlayerVisuals() {
  for (const p of allPlayers) { if (p.rig) scene.remove(p.rig.root); if (p.mesh) scene.remove(p.mesh); p.rig = null; p.mesh = null; }
}
function attachVisuals() {
  clearPlayerVisuals();
  const g = game.league === 'F' && RIG.F.ready ? 'F' : 'M';
  for (let t = 0; t < 2; t++) teams[t].forEach(p => {
    const kit = { ...game.kits[t], boot: p.info.boot };
    if (RIG.ready) { p.rig = new RigPlayer(kit, p.info.look, g); scene.add(p.rig.root); p.loco = ''; }
    else { p.mesh = simplePlayerMesh(kit); scene.add(p.mesh); }
  });
}
function applyTeams() {
  const [a, b] = game.teamIdx, A = TEAMS[a], B = TEAMS[b];
  game.kits = kitsFor(A, B);
  const g = game.league;
  [A, B].forEach((T, t) => { const R = roster(T, g); teams[t].forEach((p, i) => { p.info = R[i]; p.goals = 0; p.shots = 0; p.human = false; }); });
  if (game.humanTeam != null) { const st = teams[game.humanTeam]; (st.find(p => p.info.pos === 'sht') || st[0]).human = true; }
  if (g === 'F' && !RIG.F.ready && RIG.ready) loadFemaleRig(() => { if (game.league === 'F') attachVisuals(); });
  attachVisuals();
  // scoreboard colours
  const css = c => '#' + new THREE.Color(c).getHexString();
  $('nameH').textContent = A.short; $('nameA').textContent = B.short;
  $('teamH').style.background = css(game.kits[0].shirt); $('teamA').style.background = css(game.kits[1].shirt);
  $('swH').style.background = css(game.kits[0].trim); $('swA').style.background = css(game.kits[1].trim);
  const dark = c => { const k = new THREE.Color(c); return k.r * 0.3 + k.g * 0.59 + k.b * 0.11 > 0.62; };
  $('teamH').style.color = dark(game.kits[0].shirt) ? '#111' : '#fff'; $('teamA').style.color = dark(game.kits[1].shirt) ? '#111' : '#fff';
}

// ---------------- MATCH FLOW ----------------
function kickoffSpots(t, kicking) {
  const a = atkDir(t);
  return kicking ? [{ x: -a * 0.75, z: 0 }, { x: -a * 5, z: -4.5 }, { x: -a * 5, z: 4.5 }]
                 : [{ x: -a * 3.6, z: 0 }, { x: -a * 8, z: -3.5 }, { x: -a * 9, z: 3.5 }];
}
function startKickoff(team, instant) {
  game.kickTeam = team; ball.owner = null; ball.inGoal = 0; ball.passTo = null; ball.shotT = null;
  ball.x = 0; ball.z = 0; ball.y = CFG.BALL_R; ball.vx = ball.vy = ball.vz = 0;
  for (let t = 0; t < 2; t++) {
    const S = kickoffSpots(t, t === team);
    teams[t].forEach((p, i) => {
      p.ai.spot = S[i]; p.stun = 0; p.kick = null; p.slideT = p.slideRec = p.skillT = 0; p.charging = false; p.celeb = null; p.jumpT = 0;
      if (instant) { p.x = S[i].x; p.z = S[i].z; p.vx = p.vz = 0; p.facing = t === 0 ? 0 : Math.PI; }
    });
  }
  setState('kickoff');
}
function updateKickoff(dt) {
  let ready = true;
  for (const p of allPlayers) {
    const s = p.ai.spot, d = Math.hypot(s.x - p.x, s.z - p.z);
    if (d > 0.3) { ready = false; steer(p, s.x, s.z, dt, d > 4); } else { stepPlayer(p, 0, 0, dt); p.facing += angDiff(p.facing, p.team === 0 ? 0 : Math.PI) * Math.min(1, dt * 6); }
  }
  updateBall(dt);
  if ((ready && game.stateT > 0.9) || game.stateT > 3.2) {
    const k = teams[game.kickTeam][0];
    k.x = k.ai.spot.x; k.z = k.ai.spot.z; k.facing = game.kickTeam === 0 ? 0 : Math.PI;
    gainBall(k); setState(game.state === 'kickoff' && game.mode === 'demo' ? 'title' : 'play');
    if (game.mode !== 'demo') { sfx.whistle(); showHint(''); }
  }
}
function newMatch(mode, a, b, human) {
  game.mode = mode; game.teamIdx = [a, b]; game.humanTeam = human; setDifficulty(game.diff);
  game.score = [0, 0]; game.clock = CFG.MATCH_LEN; game.golden = false; game.scorers = []; game.lastGoal = null; game.paused = false;
  if (trophy) { scene.remove(trophy); trophy = null; }
  applyTeams(); hideOverlay();
  startKickoff(0, true);
  if (mode !== 'demo') {
    showHint('<b>SPACE</b> shoot (hold for power) · <b>J</b> pass · <b>L</b> lob · <b>K</b> sprint · <b>I</b> skill<small>No keepers. Small goals. Three minutes. The roof is in play.</small>', 5);
    sfx.crowd(0.18, 2);
  }
}
function startDemo() {
  const a = (Math.random() * TEAMS.length) | 0; let b = (Math.random() * TEAMS.length) | 0; if (b === a) b = (a + 1) % TEAMS.length;
  newMatch('demo', a, b, null); game.diff = store.get('diff', 1);
}
function updateLive(dt) {
  if (game.state === 'play' && !game.golden) {
    const before = Math.ceil(game.clock);
    game.clock -= dt;
    if (game.clock <= 10 && Math.ceil(game.clock) !== before && game.clock > 0) sfx.tick();
    if (game.clock <= 0) {
      game.clock = 0;
      if (game.score[0] === game.score[1]) { game.golden = true; showMsg('GOLDEN GOAL!', 'goal', 1.8); sfx.longWhistle(); showBanner('GOLDEN GOAL', 'NEXT GOAL WINS'); }
      else { endMatch(); return; }
    }
  }
  game.postT = Math.max(0, game.postT - dt); game.switchT = Math.max(0, game.switchT - dt);
  assignRoles(0); assignRoles(1);
  for (const p of allPlayers) { if (p.human) humanControl(p, dt); else aiPlayer(p, dt); }
  playerCollisions();
  touches(dt);
  updateBall(dt);
  if (game.pendingSwitch) { switchHuman(false, game.pendingSwitch); game.pendingSwitch = null; }
  // defending: hand control to whoever is clearly closer to the ball
  const ht = game.humanTeam;
  if (ht != null && game.switchT <= 0 && (!ball.owner || ball.owner.team !== ht)) {
    const h = teams[ht].find(p => p.human), dh = h ? dist(h, ball) : 99;
    let best = null, bd = 1e9; for (const p of teams[ht]) { const d = dist(p, ball); if (d < bd) { bd = d; best = p; } }
    if (best && best !== h && dh - bd > 6 && h.inputMag < 0.2 + (dh - bd > 9 ? 1 : 0)) switchHuman(false, best);
  }
}
function goalScored(team) {
  if (game.state !== 'play' && game.state !== 'title') return;
  const lt = ball.lastTouch, own = lt && lt.team !== team;
  if (game.state === 'title') { setState('demoGoal'); return; }
  game.score[team]++;
  const scorer = own ? null : lt;
  if (scorer) scorer.goals++;
  game.scorers.push({ team, name: scorer ? scorer.info.last : (lt ? lt.info.last + ' (OG)' : 'OWN GOAL'), t: game.golden ? 'GG' : fmtClock(CFG.MATCH_LEN - game.clock) });
  game.lastGoal = { team, scorer };
  setState('goal');
  showMsg(own ? 'OWN GOAL!' : pick(['GOAL!', 'GOOOAL!', 'IN THE NET!']), 'goal', 2);
  if (scorer) showNameBar(scorer, 'GOAL', 2.6);
  sfx.horn(); sfx.crowd(0.55, 4); game.excite = 3.2; game.shake = 0.35; rumble(0.8, 0.6, 300);
  for (let t = 0; t < 2; t++) for (const p of teams[t]) { p.charging = false; p.celeb = t === team ? (p === scorer ? 'scorer' : 'mate') : 'sad'; p.human = p.human; }
  if (scorer) { const a = atkDir(team); scorer.ai.cx = clamp(scorer.x + a * 1.5, -CFG.HX + 2, CFG.HX - 2); scorer.ai.cz = Math.sign(scorer.z || 1) * (CFG.HZ - 2.2); }
}
function updateGoal(dt) {
  const sc = game.lastGoal && game.lastGoal.scorer;
  for (const p of allPlayers) {
    if (p.celeb === 'scorer') {
      const d = Math.hypot(p.ai.cx - p.x, p.ai.cz - p.z);
      if (d > 0.6 && game.stateT < 2) steer(p, p.ai.cx, p.ai.cz, dt, true); else { stepPlayer(p, 0, 0, dt); p.celebDance = true; }
    } else if (p.celeb === 'mate' && sc) {
      const d = dist(p, sc);
      if (d > 1.6) steer(p, sc.x, sc.z, dt, true); else { stepPlayer(p, 0, 0, dt); p.facing += angDiff(p.facing, Math.atan2(sc.z - p.z, sc.x - p.x)) * Math.min(1, dt * 5); }
    } else stepPlayer(p, 0, 0, dt);
  }
  playerCollisions();
  updateBall(dt);
  if (game.stateT > 3.6) {
    for (const p of allPlayers) { p.celeb = null; p.celebDance = false; }
    if (game.golden) endMatch(); else startKickoff(1 - game.lastGoal.team);
  }
}
function endMatch() {
  setState('over'); sfx.longWhistle();
  const [a, b] = game.score, w = a > b ? 0 : 1;
  for (let t = 0; t < 2; t++) for (const p of teams[t]) { p.celeb = t === w ? 'mate' : 'sad'; p.charging = false; p.kick = null; }
  game.winner = w;
  if (game.mode === 'cup') cupRecord(a, b);
  setTimeout(() => { if (game.state === 'over' && !game.menu) showFinal(); }, 1600);
}
function updateOver(dt) {
  const w = game.winner, cx = 0;
  teams[w].forEach((p, i) => { const tx = cx + (i - 1) * 1.6, tz = 1.5; if (Math.hypot(tx - p.x, tz - p.z) > 0.5) steer(p, tx, tz, dt, false); else { stepPlayer(p, 0, 0, dt); p.celebDance = true; p.facing += angDiff(p.facing, Math.PI / 2) * Math.min(1, dt * 4); } });
  for (const p of teams[1 - w]) stepPlayer(p, 0, 0, dt);
  playerCollisions(); updateBall(dt);
}
const fmtClock = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// ---------------- KNOCKOUT CUP ----------------
let CUP = store.get('cup', null);
const RD_NAMES = ['QUARTER-FINAL', 'SEMI-FINAL', 'FINAL'];
function newCup(team) {
  const others = TEAMS.map((_, i) => i).filter(i => i !== team).sort(() => Math.random() - 0.5);
  const seeds = [team, ...others];
  CUP = { team, league: game.league, diff: game.diff, round: 0, rounds: [[[seeds[0], seeds[1]], [seeds[2], seeds[3]], [seeds[4], seeds[5]], [seeds[6], seeds[7]]].map(([a, b]) => ({ a, b, ga: null, gb: null }))], done: false, won: false };
  store.set('cup', CUP);
}
function simTie(m) {
  const A = TEAMS[m.a], B = TEAMS[m.b], d = (teamOvr(A) - teamOvr(B)) * 0.35;
  const goals = mu => { let k = 0, L = Math.exp(-Math.max(0.6, mu)), p = 1; do { k++; p *= Math.random(); } while (p > L); return k - 1; };
  m.ga = goals(2.6 + d); m.gb = goals(2.6 - d);
  if (m.ga === m.gb) { if (Math.random() < 0.5 + d * 0.2) m.ga++; else m.gb++; m.gg = true; }
}
const tieWinner = m => m.ga > m.gb ? m.a : m.b;
function cupMyTie() { return CUP && CUP.rounds[CUP.round] && CUP.rounds[CUP.round].find(m => m.a === CUP.team || m.b === CUP.team); }
function cupRecord(a, b) {
  const m = cupMyTie(); if (!m) return;
  const meHome = m.a === CUP.team; m.ga = meHome ? a : b; m.gb = meHome ? b : a; m.gg = game.golden;
  for (const x of CUP.rounds[CUP.round]) if (x.ga == null) simTie(x);
  if (tieWinner(m) !== CUP.team) { CUP.done = true; CUP.won = false; }
  else if (CUP.round === 2) { CUP.done = true; CUP.won = true; }
  else { const W = CUP.rounds[CUP.round].map(tieWinner), next = []; for (let i = 0; i < W.length; i += 2) next.push({ a: W[i], b: W[i + 1], ga: null, gb: null }); CUP.rounds.push(next); CUP.round++; }
  store.set('cup', CUP);
}
function playCupTie() {
  const m = cupMyTie(); if (!m) return;
  game.league = CUP.league; game.diff = CUP.diff;
  const opp = m.a === CUP.team ? m.b : m.a;
  newMatch('cup', CUP.team, opp, 0);
}
function cupCelebrate() {               // champions: the cup in the middle of the cage, the team dancing round it
  hideOverlay(); document.body.classList.add('inmenu'); setState('cupwin'); game.mode = 'cupwin';
  trophy = makeTrophy(); scene.add(trophy);
  ball.x = 0; ball.z = -6; ball.vx = ball.vz = 0; ball.owner = null;
  teams[0].forEach((p, i) => { p.celeb = 'mate'; p.ai.spot = { x: Math.cos(i * 2.1) * 2.4, z: Math.sin(i * 2.1) * 2.4 }; });
  for (const p of teams[1]) { p.x = 0; p.z = -CFG.HZ + 1 + p.idx; if (p.rig) p.rig.root.visible = false; if (p.mesh) p.mesh.visible = false; }
  showBanner('CHAMPIONS!', TEAMS[CUP.team].name.toUpperCase() + ' WIN THE CAGE CLASH CUP');
  sfx.horn(); sfx.crowd(0.6, 5); game.excite = 6;
}
function updateCupWin(dt) {
  if (Math.random() < 0.5) confetti(3);
  teams[0].forEach(p => { const s = p.ai.spot; if (Math.hypot(s.x - p.x, s.z - p.z) > 0.4) steer(p, s.x, s.z, dt, false); else { stepPlayer(p, 0, 0, dt); p.celebDance = true; p.facing += angDiff(p.facing, Math.atan2(-p.z, -p.x)) * Math.min(1, dt * 4); } });
  if (trophy) trophy.rotation.y += dt * 0.8;
  game.excite = Math.max(game.excite, 1);
  if (game.stateT > 9 && !game.menu) showCupScreen();
}

// ---------------- HUD ----------------
const msgEl = $('msg'); let msgT = 0;
function showMsg(text, kind = '', dur = 1.3) { msgEl.textContent = text; msgEl.className = ''; void msgEl.offsetWidth; msgEl.className = 'show ' + kind; msgT = dur; }
function updateMsg(dt) { if (msgT > 0) { msgT -= dt; if (msgT <= 0) msgEl.className = ''; } }
let nameT = 0;
function showNameBar(p, tag, dur = 2.2) {
  $('nbTeam').textContent = TEAMS[game.teamIdx[p.team]].short; $('nbNum').textContent = '#' + p.info.num;
  $('nbName').textContent = (p.info.first[0] + '. ' + p.info.last).toUpperCase(); $('nbTag').textContent = tag || ''; $('nbTag').style.display = tag ? '' : 'none';
  $('nameBar').classList.add('show'); nameT = dur;
}
function showBanner(big, small) { const b = $('banner'); b.innerHTML = big + (small ? `<small>${small}</small>` : ''); b.className = ''; void b.offsetWidth; b.className = 'show'; }
let hintT = 0;
function showHint(html, dur = 4) { const h = $('hint'); h.innerHTML = html; h.style.opacity = html ? 1 : 0; hintT = html ? dur : 0; }
function updateHUD(dt) {
  if (nameT > 0) { nameT -= dt; if (nameT <= 0) $('nameBar').classList.remove('show'); }
  if (hintT > 0) { hintT -= dt; if (hintT <= 0) $('hint').style.opacity = 0; }
  $('scoreH').textContent = game.score[0]; $('scoreA').textContent = game.score[1];
  const ck = $('clock');
  if (game.golden) { $('clockT').textContent = 'GG'; $('clockSub').textContent = 'GOLDEN GOAL'; ck.className = 'gg'; }
  else { $('clockT').textContent = fmtClock(game.clock); $('clockSub').textContent = game.state === 'kickoff' ? 'KICK-OFF' : game.state === 'over' ? 'FULL TIME' : 'TIME'; ck.className = ''; }
  const h = game.humanTeam != null ? teams[game.humanTeam].find(p => p.human) : null;
  $('meters').style.display = h ? '' : 'none';
  if (h) { $('sprintBar').style.width = (h.stamina * 100).toFixed(0) + '%'; $('chargeWrap').style.opacity = h.charging ? 1 : 0; $('chargeBar').style.width = (h.charge * 100).toFixed(0) + '%'; }
}

// ---------------- RENDER SYNC ----------------
function pickLoco(s, sp, dt) {
  const cur = s.loco || 'Idle_Loop';
  s.locoHold = Math.max(0, (s.locoHold || 0) - dt);
  let want;
  if (sp < (cur === 'Idle_Loop' ? 1.0 : 0.6)) want = 'Idle_Loop';
  else if (sp > (cur === 'Sprint_Loop' ? 6.4 : 7.4)) want = 'Sprint_Loop';
  else want = 'Jog_Fwd_Loop';
  if (want !== cur && s.locoHold <= 0) { s.loco = want; s.locoHold = 0.3; }
  return s.loco || want;
}
function syncRig(s, dt) {
  const r = s.rig, sp = Math.hypot(s.vx, s.vz);
  const ju = s.jumpT > 0 ? 1 - s.jumpT / 0.6 : 0, lift = s.jumpT > 0 ? Math.sin(Math.PI * ju) * 0.5 : 0;
  r.root.position.set(s.x, lift, s.z);
  const twist = s.skillT > 0 ? Math.sin(Math.PI * (1 - s.skillT / 0.36)) * 0.5 : 0;
  r.root.rotation.y = -s.facing + twist;
  const pose = { lean: 0, kick: null, header: 0, slide: 0, arms: 0 };
  if (s.stun > 0) {
    if (s.hitSeen !== s.hitId) { s.hitSeen = s.hitId; r.playFull(s.knock ? 'Death01' : 'Hit_Chest', { once: true, speed: s.knock ? 2.2 : 1.2, restart: true, fade: 0.08 }); }
  } else if (s.celebDance) { r.playFull('Dance_Loop', { fade: 0.3 }); }
  else if (s.celeb === 'sad' && sp < 0.6) { r.playFull('Crouch_Idle_Loop', { fade: 0.5 }); }
  else {
    const loco = pickLoco(s, sp, dt);
    const k = loco === 'Idle_Loop' ? 1 : loco === 'Sprint_Loop' ? clamp(sp / 8.2, 0.85, 1.3) : clamp(sp / 4.4, 0.7, 1.55);
    r.playLayers(loco, loco, k);
    pose.lean = loco === 'Sprint_Loop' ? 0.14 : loco === 'Jog_Fwd_Loop' ? 0.06 : 0;
    if (s.celeb === 'mate' || s.celeb === 'scorer') pose.arms = 0.85;
  }
  if (s.charging) pose.lean -= 0.08 * s.charge;
  if (s.kick) { pose.kick = { u: s.kick.t / s.kick.dur, kind: s.kick.kind, bx: s.kick.bx }; if (s.kick.kind === 'shot' || s.kick.kind === 'volley') pose.lean += 0.12 * Math.sin(Math.PI * pose.kick.u); }
  if (s.jumpT > 0) { pose.header = ju; pose.lean += s.nodT > 0 ? 0.55 * (s.nodT / 0.3) : -0.25 * Math.sin(Math.PI * ju); }
  if (s.slideT > 0) pose.slide = Math.min(1, (0.55 - s.slideT) / 0.1);
  else if (s.slideRec > 0) pose.slide = s.slideRec / 0.4;
  r.update(dt, pose);
}
function syncVisuals(dt) {
  for (const s of allPlayers) {
    if (s.rig) syncRig(s, dt);
    else if (s.mesh) { s.mesh.position.set(s.x, s.jumpT > 0 ? Math.sin(Math.PI * (1 - s.jumpT / 0.6)) * 0.5 : 0, s.z); s.mesh.rotation.y = -s.facing; s.mesh.rotation.z = s.slideT > 0 ? 1.1 : 0; }
  }
  ballMesh.position.set(ball.x, ball.y, ball.z); ballMesh.quaternion.copy(ball.spin);
  ballShadow.position.x = ball.x; ballShadow.position.z = ball.z; ballShadow.scale.setScalar(1 + ball.y * 0.12); ballShadow.material.opacity = clamp(0.4 - ball.y * 0.04, 0.12, 0.4);
  const h = game.humanTeam != null && ['play', 'kickoff', 'goal'].includes(game.state) ? teams[game.humanTeam].find(p => p.human) : null;
  humanRing.visible = humanArrow.visible = !!h;
  if (h) { humanRing.position.set(h.x, 0.02, h.z); humanArrow.position.set(h.x, 2.45 + Math.sin(time * 6) * 0.08, h.z); humanRing.material.opacity = game.switchT > 0 ? 0.5 + 0.5 * Math.sin(time * 30) : 0.9; }
  const pt = ball.passTo; passRing.visible = !!(pt && !ball.owner && pt.team === game.humanTeam);
  if (passRing.visible) passRing.position.set(pt.x, 0.02, pt.z);
  updateCrowd(time, game.excite);
}

// ---------------- CAMERA ----------------
const camPos = new THREE.Vector3(0, 15, 20), camLook = new THREE.Vector3();
function updateCamera(dt) {
  const portrait = camera.aspect < 1, fov = portrait ? 62 : 45;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
  const menuCam = ['title', 'demoGoal', 'cupwin'].includes(game.state) || !!(game.menu && game.mode === 'demo');
  for (const m of NEAR_SIDE) m.visible = camMode() === 'BEHIND' && !menuCam && game.state !== 'over';
  for (const m of ROOF_PARTS) m.visible = menuCam;
  let tp, tl, k = 1 - Math.exp(-3.5 * dt);
  if (game.state === 'title' || game.state === 'demoGoal' || (game.menu && game.mode === 'demo')) {
    const a = time * 0.06; tp = new THREE.Vector3(Math.cos(a) * 26, 12, Math.sin(a) * 20); tl = new THREE.Vector3(0, 0, 0); k = 1 - Math.exp(-1.5 * dt);
  } else if (game.state === 'cupwin') {
    const a = time * 0.25; tp = new THREE.Vector3(Math.cos(a) * 9, 4.5, Math.sin(a) * 9); tl = new THREE.Vector3(0, 1.3, 0);
  } else if (game.state === 'goal' && game.lastGoal && game.lastGoal.scorer && game.stateT > 0.6) {
    const s = game.lastGoal.scorer; tp = new THREE.Vector3(s.x * 0.85, 4.2, s.z + (s.z > 0 ? -1 : 1) * 0 + 8.5); tl = new THREE.Vector3(s.x, 1.1, s.z); k = 1 - Math.exp(-2 * dt);
  } else {
    const focus = ball.owner || ball;
    const fx = clamp(focus.x, -(CFG.HX - (portrait ? 9 : 5.5)), CFG.HX - (portrait ? 9 : 5.5)), fz = clamp(focus.z, -CFG.HZ, CFG.HZ);
    if (camMode() === 'BEHIND') {
      const a = atkDir(game.humanTeam != null ? game.humanTeam : 0), bx = clamp(focus.x, -CFG.HX + 4, CFG.HX - 4);
      tp = new THREE.Vector3(bx - a * (portrait ? 15 : 12), portrait ? 14 : 10.5, fz * 0.4); tl = new THREE.Vector3(bx + a * 4.5, 0, fz * 0.55);
    } else {
      tp = new THREE.Vector3(fx * 0.9, portrait ? 24 : 14.5, (portrait ? 24 : 18.5) + fz * 0.25); tl = new THREE.Vector3(fx, 0, fz * 0.3 + (portrait ? -0.5 : 0.3));
    }
    if (game.state === 'over') { tp = new THREE.Vector3(0, 5, 12); tl = new THREE.Vector3(0, 1, 1); k = 1 - Math.exp(-1.5 * dt); }
  }
  if (window.DEBUGCAM) { tp = DEBUGCAM.pos; tl = DEBUGCAM.look; k = 1; }   // for screenshots while testing
  camPos.lerp(tp, k); camLook.lerp(tl, k);
  game.shake *= Math.exp(-6 * dt); const sh = game.shake * 0.6;
  camera.position.set(camPos.x + rand(-sh, sh), camPos.y + rand(-sh, sh), camPos.z + rand(-sh, sh));
  camera.lookAt(camLook);
}
function onResize() { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); }
addEventListener('resize', onResize);

// ---------------- MENUS ----------------
const overlay = $('overlay');
function showOverlay(html, cls = '') { overlay.innerHTML = html; overlay.className = cls; document.body.classList.add('inmenu'); MENU.focus = 0; markFocus(); }
function hideOverlay() { overlay.className = 'hidden'; overlay.innerHTML = ''; game.menu = null; document.body.classList.remove('inmenu'); }
const MENU = { focus: 0, sel: { a: store.get('team', 0), b: 1 } };
const focusables = () => [...overlay.querySelectorAll('[data-a],[data-row]')].filter(e => !e.disabled);
function markFocus() { const f = focusables(); MENU.focus = clamp(MENU.focus, 0, Math.max(0, f.length - 1)); f.forEach((e, i) => e.classList.toggle('focus', i === MENU.focus)); }
function menuKey(code) {
  const f = focusables(), cur = f[MENU.focus];
  if (code === 'ArrowDown' || code === 'KeyS') { MENU.focus = (MENU.focus + 1) % f.length; markFocus(); sfx.tick(); }
  else if (code === 'ArrowUp' || code === 'KeyW') { MENU.focus = (MENU.focus - 1 + f.length) % f.length; markFocus(); sfx.tick(); }
  else if ((code === 'ArrowLeft' || code === 'ArrowRight' || code === 'KeyA' || code === 'KeyD') && cur) {
    const d = code === 'ArrowLeft' || code === 'KeyA' ? -1 : 1;
    if (cur.dataset.row) { selChange(cur.dataset.row, d); sfx.tick(); }
    else { MENU.focus = (MENU.focus + d + f.length) % f.length; markFocus(); }
  }
  else if ((code === 'Enter' || code === 'Space') && cur) { if (cur.dataset.a) menuAct(cur.dataset.a); }
  else if (code === 'Escape') { const b = overlay.querySelector('[data-back]'); if (b) menuAct(b.dataset.back); }
}
overlay.addEventListener('click', e => {
  const el = e.target.closest('[data-a]'); if (!el) return; sfx.init();
  const f = focusables(); MENU.focus = Math.max(0, f.indexOf(el.closest('[data-row]') || el)); menuAct(el.dataset.a);
});
function menuAct(a) {
  const [cmd, arg, arg2] = a.split(':');
  switch (cmd) {
    case 'main': showMainMenu(); break;
    case 'quick': showSelect('quick'); break;
    case 'cup': CUP && !CUP.done ? showCupScreen() : showSelect('cup'); break;
    case 'newcup': showSelect('cup'); break;
    case 'controls': showControls(); break;
    case 'settings': showSettings(); break;
    case 'league': game.league = arg; store.set('league', arg); if (arg === 'F') loadFemaleRig(() => { if (game.league === 'F') { applyTeams(); } }); if (game.mode === 'demo') applyTeams(); showMainMenu(); break;
    case 'sel': selChange(arg, +arg2); break;
    case 'go': {
      store.set('team', MENU.sel.a); store.set('diff', game.diff);
      if (MENU.selMode === 'cup') { newCup(MENU.sel.a); showCupScreen(); }
      else { if (MENU.sel.a === MENU.sel.b) MENU.sel.b = (MENU.sel.b + 1) % TEAMS.length; newMatch('quick', MENU.sel.a, MENU.sel.b, 0); }
      break;
    }
    case 'playtie': playCupTie(); break;
    case 'resume': togglePause(); break;
    case 'restart': game.paused = false; if (game.mode === 'cup') playCupTie(); else newMatch('quick', game.teamIdx[0], game.teamIdx[1], 0); break;
    case 'quit': game.paused = false; hideOverlay(); startDemo(); showMainMenu(); break;
    case 'rematch': newMatch('quick', game.teamIdx[0], game.teamIdx[1], 0); break;
    case 'cupnext': if (CUP && CUP.done && CUP.won) cupCelebrate(); else showCupScreen(); break;
    case 'cam': CAM.mode = arg; store.set('cam', arg); game.menu === 'pause' ? showPause() : showSettings(); break;
    case 'gfx': GFX.mode = arg; store.set('gfx', arg); applyGraphics(); showSettings(); break;
    case 'snd': if ((arg === 'ON') === sfx.muted) sfx.toggleMute(); showSettings(); break;
  }
}
function swatch(T) { const c = n => '#' + new THREE.Color(n).getHexString(); return `<div class="sw"><i style="background:${c(T.home.shirt)}"></i><i style="background:${c(T.home.trim)}"></i><i style="background:${c(T.home.shirt)}"></i></div>`; }
function showMainMenu() {
  game.menu = 'main';
  const L = game.league;
  showOverlay(`<h1 class="logo">CAGE<span>CLASH</span></h1>
    <div class="sub">3 V 3 · NO KEEPERS · NO WAY OUT</div>
    <div class="mrow"><button class="mbtn ${L === 'M' ? 'on' : ''}" data-a="league:M">MEN'S</button><button class="mbtn ${L === 'F' ? 'on' : ''}" data-a="league:F">WOMEN'S</button></div>
    <div class="mlist">
      <button class="mbtn big hot" data-a="quick">QUICK MATCH</button>
      <button class="mbtn big" data-a="cup">KNOCKOUT CUP${CUP && !CUP.done ? ' (CONTINUE)' : ''}</button>
      <button class="mbtn" data-a="controls">CONTROLS</button>
      <button class="mbtn" data-a="settings">SETTINGS</button>
    </div>
    <div class="foot" id="loadNote">${RIG.failed ? 'Using simple players: the 3D models load when the game runs from a web server.' : RIG.ready ? 'Players &amp; animations: Quaternius (CC0). All clubs and players are fictional.' : 'Loading players…'}</div>`, 'clear');
  MENU.focus = 2; markFocus();
}
function teamRow(row, i) {
  const T = TEAMS[i], r = T.r, bar = (k, v) => `<span>${k}</span><div class="bar"><i style="width:${v * 10}%"></i></div>`;
  return `<div class="row" data-row="${row}"><span class="lab">${row === 'a' ? 'YOUR TEAM' : 'OPPONENT'}</span><button class="arrow" data-a="sel:${row}:-1">◀</button>
    <div class="card">${swatch(T)}<div class="tname"><b>${T.name.toUpperCase()}</b><small>${T[game.league].map(p => p[0] + ' ' + p[1]).join(' · ')}</small></div>
    <div class="stats">${bar('SPD', r.spd)}${bar('SHT', r.sht)}${bar('PAS', r.pas)}${bar('TKL', r.tkl)}</div></div>
    <button class="arrow" data-a="sel:${row}:1">▶</button></div>`;
}
function showSelect(mode) {
  game.menu = 'select'; MENU.selMode = mode;
  if (MENU.sel.b === MENU.sel.a) MENU.sel.b = (MENU.sel.a + 1) % TEAMS.length;
  showOverlay(`<h1 class="mt">${mode === 'cup' ? 'KNOCKOUT CUP' : 'QUICK MATCH'}</h1>
    <div class="sel">${teamRow('a', MENU.sel.a)}${mode === 'cup' ? '' : teamRow('b', MENU.sel.b)}
      <div class="row" data-row="d"><span class="lab">LEVEL</span><button class="arrow" data-a="sel:d:-1">◀</button><div class="diff">${DIFF[game.diff].name}</div><button class="arrow" data-a="sel:d:1">▶</button></div>
      <button class="mbtn big hot" data-a="go">${mode === 'cup' ? 'START THE CUP' : 'KICK OFF'}</button>
      <button class="mbtn" data-a="main" data-back="main">BACK</button></div>
    ${mode === 'cup' ? '<div class="foot">Eight clubs, three knockout rounds. Lose once and you are out.</div>' : ''}`);
}
function selChange(row, d) {
  const n = TEAMS.length;
  if (row === 'a') { MENU.sel.a = (MENU.sel.a + d + n) % n; if (MENU.sel.a === MENU.sel.b) MENU.sel.b = (MENU.sel.b + d + n) % n; }
  else if (row === 'b') { MENU.sel.b = (MENU.sel.b + d + n) % n; if (MENU.sel.b === MENU.sel.a) MENU.sel.b = (MENU.sel.b + d + n) % n; }
  else if (row === 'd') game.diff = (game.diff + d + DIFF.length) % DIFF.length;
  const f = MENU.focus; showSelect(MENU.selMode); MENU.focus = f; markFocus();
}
function showControls() {
  game.menu = 'controls';
  showOverlay(`<h1 class="mt">CONTROLS</h1>
    <table class="controls"><tr><th>KEYBOARD</th><th>CONTROLLER</th><th></th></tr>
      <tr><td>WASD / ARROWS</td><td>LEFT STICK</td><td>Run</td></tr>
      <tr><td>SPACE</td><td>A / ✕</td><td>Shoot (hold for power) · without the ball: tackle, or slide when running</td></tr>
      <tr><td>J</td><td>X / □</td><td>Pass (aim with the stick) · without the ball: switch player</td></tr>
      <tr><td>L</td><td>B / ○</td><td>Lob pass, or chip the goal when you're close</td></tr>
      <tr><td>K / SHIFT</td><td>RT / RB</td><td>Sprint (uses stamina)</td></tr>
      <tr><td>I</td><td>Y / △</td><td>Skill move: a quick cut past a defender</td></tr>
      <tr><td>SPACE / J</td><td>A / X</td><td>Ball in the air nearby: volley or header (shot / pass)</td></tr>
      <tr><td>C</td><td></td><td>Switch camera</td></tr>
      <tr><td>P / ESC</td><td>START</td><td>Pause</td></tr>
      <tr><td>M</td><td>BACK</td><td>Mute</td></tr></table>
    <div class="foot">No keepers, so the goals are small. The walls and the roof are in play: bounce passes off the cage.</div>
    <button class="mbtn" data-a="main" data-back="main">BACK</button>`);
}
function showSettings() {
  game.menu = 'settings';
  const b = (a, on, t) => `<button class="mbtn ${on ? 'on' : ''}" data-a="${a}">${t}</button>`;
  showOverlay(`<h1 class="mt">SETTINGS</h1>
    <div class="sub">CAMERA</div><div class="mrow">${b('cam:SIDE', CAM.mode === 'SIDE', 'SIDE ON')}${b('cam:BEHIND', CAM.mode === 'BEHIND', 'BEHIND YOUR TEAM')}</div>
    <div class="sub">GRAPHICS</div><div class="mrow">${b('gfx:HIGH', GFX.mode === 'HIGH', 'HIGH')}${b('gfx:LOW', GFX.mode === 'LOW', 'LOW (FASTER)')}</div>
    <div class="sub">SOUND</div><div class="mrow">${b('snd:ON', !sfx.muted, 'ON')}${b('snd:OFF', sfx.muted, 'OFF')}</div>
    <button class="mbtn" data-a="main" data-back="main">BACK</button>`);
}
function showPause() {
  game.menu = 'pause';
  showOverlay(`<h1 class="mt">PAUSED</h1><div class="mlist">
    <button class="mbtn big hot" data-a="resume" data-back="resume">RESUME</button>
    <button class="mbtn" data-a="cam:${CAM.mode === 'SIDE' ? 'BEHIND' : 'SIDE'}">CAMERA: ${CAM.mode === 'SIDE' ? 'SIDE ON' : 'BEHIND'}</button>
    <button class="mbtn" data-a="restart">RESTART MATCH</button>
    <button class="mbtn" data-a="quit">QUIT TO MENU</button></div>`);
}
function togglePause() {
  if (!['play', 'kickoff', 'goal'].includes(game.state) || game.mode === 'demo') return;
  game.paused = !game.paused;
  if (game.paused) showPause(); else hideOverlay();
}
function showFinal() {
  game.menu = 'final';
  const [a, b] = game.score, A = TEAMS[game.teamIdx[0]], B = TEAMS[game.teamIdx[1]], won = a > b;
  const sc = t => game.scorers.filter(s => s.team === t).map(s => `${s.name} ${s.t}`).join('<br>') || '&nbsp;';
  let btns;
  if (game.mode === 'cup') btns = CUP.done && CUP.won ? `<button class="mbtn big hot" data-a="cupnext">LIFT THE CUP</button>`
    : CUP.done ? `<button class="mbtn big" data-a="cupnext">SEE THE BRACKET</button><button class="mbtn" data-a="quit">MAIN MENU</button>`
    : `<button class="mbtn big hot" data-a="cupnext">NEXT ROUND</button><button class="mbtn" data-a="quit">MAIN MENU</button>`;
  else btns = `<button class="mbtn big hot" data-a="rematch">REMATCH</button><button class="mbtn" data-a="quick">CHANGE TEAMS</button><button class="mbtn" data-a="quit">MAIN MENU</button>`;
  showOverlay(`<h1 class="mt ${won ? '' : 'lose'}">${won ? 'YOU WIN!' : 'YOU LOSE'}</h1>
    <div class="final">${swatch(A)}<span>${A.short} ${a} – ${b} ${B.short}</span>${swatch(B)}</div>
    ${game.golden ? '<div class="sub">WON ON A GOLDEN GOAL</div>' : ''}
    <div class="scorers"><div>${sc(0)}</div><div>${sc(1)}</div></div>
    <div class="mlist">${btns}</div>`, 'clear');
}
function showCupScreen() {
  game.menu = 'cupscreen';
  if (!CUP) { showSelect('cup'); return; }
  const nm = i => TEAMS[i].short, me = CUP.team;
  const tie = (m, r) => {
    if (!m) return '<div class="tie">&nbsp;<div>TBD</div></div>';
    const played = m.ga != null, wa = played && m.ga > m.gb;
    const line = (i, g, w) => `<div class="${played ? (w ? 'w' : 'out') : ''}"><span>${TEAMS[i].name}</span><span>${played ? g : ''}</span></div>`;
    return `<div class="tie ${m.a === me || m.b === me ? 'me' : ''}">${line(m.a, m.ga, wa)}${line(m.b, m.gb, played && !wa)}${m.gg ? '<small>golden goal</small>' : ''}</div>`;
  };
  const cols = [0, 1, 2].map(r => { const R = CUP.rounds[r] || Array(4 >> r).fill(null); return `<div class="rd"><b>${RD_NAMES[r]}</b>${R.map(m => tie(m, r)).join('')}</div>`; }).join('');
  const m = cupMyTie();
  let head, btn;
  if (CUP.done && CUP.won) { head = 'CHAMPIONS!'; btn = `<button class="mbtn big" data-a="newcup">NEW CUP</button>`; }
  else if (CUP.done) { head = 'KNOCKED OUT'; btn = `<button class="mbtn big hot" data-a="newcup">TRY AGAIN</button>`; }
  else { head = RD_NAMES[CUP.round]; btn = `<button class="mbtn big hot" data-a="playtie">PLAY ${nm(m.a === me ? m.b : m.a)}</button>`; }
  showOverlay(`<h1 class="mt ${CUP.done && !CUP.won ? 'lose' : ''}">${head}</h1>
    <div class="sub">${TEAMS[me].name.toUpperCase()} · ${CUP.league === 'F' ? "WOMEN'S" : "MEN'S"} · ${DIFF[CUP.diff].name}</div>
    <div class="bracket">${cols}</div><div class="mlist">${btn}<button class="mbtn" data-a="quit" data-back="quit">MAIN MENU</button></div>`);
}

// ---------------- INPUT ----------------
addEventListener('keydown', e => {
  const tag = e.target && e.target.tagName; if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  sfx.init();
  if (e.code === 'KeyM') { sfx.toggleMute(); return; }
  if (game.menu) { if (!e.repeat) menuKey(e.code); return; }
  if (!e.repeat && KEYMAP[e.code]) latch[KEYMAP[e.code]] = true;
  if (!e.repeat && e.code === 'KeyC') { CAM.mode = CAM.mode === 'SIDE' ? 'BEHIND' : 'SIDE'; store.set('cam', CAM.mode); showMsg(CAM.mode === 'SIDE' ? 'SIDE CAMERA' : 'BEHIND CAMERA', '', 1); }
  if (!e.repeat && (e.code === 'KeyP' || e.code === 'Escape')) togglePause();
  if (game.state === 'cupwin' && (e.code === 'Enter' || e.code === 'Space') && game.stateT > 1.5) showCupScreen();
  keys[e.code] = true;
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
if (window.matchMedia && matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
(() => {
  const zone = $('stickZone'), base = $('stickBase'), knob = $('stickKnob'); let id = null;
  const move = e => {
    const r = base.getBoundingClientRect(); let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const m = Math.hypot(dx, dy), max = 50; if (m > max) { dx *= max / m; dy *= max / m; }
    const mag = Math.hypot(dx, dy) / max; stick.x = mag < 0.15 ? 0 : dx / max; stick.z = mag < 0.15 ? 0 : dy / max;
    knob.style.transform = `translate(${dx}px,${dy}px)`;
  };
  const end = e => { if (e.pointerId !== id) return; id = null; stick.x = stick.z = 0; knob.style.transform = ''; };
  zone.addEventListener('pointerdown', e => { id = e.pointerId; zone.setPointerCapture(id); sfx.init(); move(e); });
  zone.addEventListener('pointermove', e => { if (e.pointerId === id) move(e); });
  zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
  document.querySelectorAll('#btns button').forEach(b => {
    const a = b.dataset.act;
    b.addEventListener('pointerdown', e => { e.preventDefault(); sfx.init(); touchAct[a] = true; latch[a] = true; b.classList.add('on'); });
    const off = () => { touchAct[a] = false; b.classList.remove('on'); };
    b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
  });
  $('pauseBtn').addEventListener('click', () => togglePause());
})();
// ---- gamepad ("standard" layout): A shoot · X pass · B lob · Y skill · RT/RB sprint · START pause · BACK mute ----
const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
function activePad() { const l = navigator.getGamepads ? navigator.getGamepads() : []; for (const g of l) if (g && g.connected) return g; return null; }
const sendKey = code => { dispatchEvent(new KeyboardEvent('keydown', { code })); dispatchEvent(new KeyboardEvent('keyup', { code })); };
function pollPad(dt) {
  const g = activePad();
  if (!g) { if (pad.connected) { pad.connected = false; pad.x = pad.z = 0; pad.act = {}; } return; }
  if (!pad.connected || pad.id !== g.id) { pad.connected = true; pad.id = g.id; pad.prev = []; }
  const b = i => !!(g.buttons[i] && (g.buttons[i].pressed || g.buttons[i].value > 0.4)), down = i => b(i) && !pad.prev[i];
  let ax = g.axes[0] || 0, az = g.axes[1] || 0; const m = Math.hypot(ax, az), DZ = 0.22;
  if (m < DZ) ax = az = 0; else { const k = Math.min(1, (m - DZ) / (1 - DZ)) / m; ax *= k; az *= k; }
  if (b(BTN.LEFT)) ax = -1; if (b(BTN.RIGHT)) ax = 1; if (b(BTN.UP)) az = -1; if (b(BTN.DOWN)) az = 1;
  if (down(BTN.BACK)) sfx.toggleMute();
  if (game.menu || game.state === 'cupwin') {
    pad.x = pad.z = 0; pad.act = {};
    const dir = Math.abs(az) > 0.6 && Math.abs(az) >= Math.abs(ax) ? (az < 0 ? 'ArrowUp' : 'ArrowDown') : Math.abs(ax) > 0.6 ? (ax < 0 ? 'ArrowLeft' : 'ArrowRight') : '';
    if (dir && dir !== pad.nav) { sendKey(dir); pad.navT = 0.38; } else if (dir) { pad.navT -= dt; if (pad.navT <= 0) { sendKey(dir); pad.navT = 0.14; } }
    pad.nav = dir;
    if (down(BTN.A) || down(BTN.START)) sendKey(game.menu === 'pause' && down(BTN.START) ? 'KeyP' : 'Enter');
    if (down(BTN.B)) sendKey('Escape');
  } else {
    pad.nav = ''; pad.x = ax; pad.z = az;
    pad.act.shoot = b(BTN.A); pad.act.pass = b(BTN.X); pad.act.lob = b(BTN.B); pad.act.skill = b(BTN.Y); pad.act.sprint = b(BTN.RT) || b(BTN.RB);
    for (const [k, n] of [[BTN.A, 'shoot'], [BTN.X, 'pass'], [BTN.B, 'lob'], [BTN.Y, 'skill']]) if (down(k)) latch[n] = true;
    if (down(BTN.START)) sendKey('KeyP');
    if (m > DZ) sfx.init();
  }
  pad.prev = g.buttons.map((x, i) => b(i));
}
function rumble(strong, weak, ms) {
  const g = activePad(), v = g && g.vibrationActuator; if (!v || !v.playEffect) return;
  try { v.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {}); } catch (e) {}
}

// ---------------- MAIN LOOP ----------------
let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  let dt = (now - last) / 1000; last = now;
  if (!(dt > 0)) return; if (dt > 0.05) dt = 0.05;
  time += dt;
  pollPad(dt);
  if (!game.paused) {
    game.stateT += dt;
    switch (game.state) {
      case 'title': updateLive(dt); break;
      case 'demoGoal': updateBall(dt); for (const p of allPlayers) stepPlayer(p, 0, 0, dt); if (game.stateT > 1.5) startKickoff(ball.inGoal === 1 ? 1 : 0); break;
      case 'kickoff': updateKickoff(dt); break;
      case 'play': updateLive(dt); break;
      case 'goal': updateGoal(dt); break;
      case 'over': updateOver(dt); break;
      case 'cupwin': updateCupWin(dt); break;
    }
    game.excite = Math.max(0, game.excite - dt);
    updateParticles(dt); updateMsg(dt);
    syncVisuals(dt);
  }
  updateCamera(dt); updateHUD(dt);
  for (const n of ACTS) latch[n] = false;
  renderer.render(scene, camera);
}
onResize();
startDemo();
showMainMenu();
loadRig(() => { attachVisuals(); const n = $('loadNote'); if (n) n.innerHTML = 'Players &amp; animations: Quaternius (CC0). All clubs and players are fictional.'; if (game.league === 'F') loadFemaleRig(() => { if (game.league === 'F') attachVisuals(); }); },
        () => { const n = $('loadNote'); if (n) n.textContent = 'Using simple players: the 3D models load when the game runs from a web server.'; });
requestAnimationFrame(loop);
