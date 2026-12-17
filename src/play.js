'use strict';
// ================= PLAYERS · BALL · PHYSICS · ACTIONS =================
const atkDir = t => t === 0 ? 1 : -1;           // team 0 attacks +x (right on the side camera)
const goalX = t => atkDir(t) * CFG.HX;          // the goal a team shoots at
const ownGoalX = t => -atkDir(t) * CFG.HX;

class Player {
  constructor(team, idx) {
    Object.assign(this, { team, idx, x: 0, z: 0, vx: 0, vz: 0, facing: team === 0 ? 0 : Math.PI, stamina: 1, sprintHeld: false, sprintOn: false, inputMag: 0,
      stun: 0, knock: false, hitId: 0, pickupCD: 0, kick: null, jumpT: 0, headCD: 0, nodT: 0, slideT: 0, slideRec: 0, skillT: 0, skillCD: 0,
      charge: 0, charging: false, wantShotT: 0, wantPassT: 0, dp: 0, human: false, info: null, rig: null, mesh: null, ai: { t: 0, think: 0, tx: 0, tz: 0, role: '' },
      goals: 0, shots: 0, celeb: null });
  }
  get spdMul() { return 0.84 + this.info.r.spd * 0.024; }
}
const teams = [[], []];
for (let t = 0; t < 2; t++) for (let i = 0; i < 3; i++) teams[t].push(new Player(t, i));
const allPlayers = [...teams[0], ...teams[1]];
const ball = { kickId: 0, x: 0, y: CFG.BALL_R, z: 0, vx: 0, vy: 0, vz: 0, px: 0, pz: 0, owner: null, lastTouch: null, passTo: null, passT: 0, shotBy: null, shotT: null, spin: new THREE.Quaternion(), inGoal: 0 };

// ---------------- CAGE COLLISIONS ----------------
// Rounded-rect walls = inner rectangle grown by the corner radius (works for straight sides and corners alike)
function cageCollide(e, r, rest) {
  const ix = CFG.HX - CFG.CR, iz = CFG.HZ - CFG.CR;
  const cx = clamp(e.x, -ix, ix), cz = clamp(e.z, -iz, iz);
  const dx = e.x - cx, dz = e.z - cz, d = Math.hypot(dx, dz), max = CFG.CR - r;
  if (d <= max) return null;
  const nx = dx / d, nz = dz / d;
  e.x = cx + nx * max; e.z = cz + nz * max;
  const vn = e.vx * nx + e.vz * nz;
  if (vn > 0) { e.vx -= (1 + rest) * vn * nx; e.vz -= (1 + rest) * vn * nz; }
  return { nx, nz, impact: vn };
}
function circlePush(s, o, R) {
  const dx = s.x - o.x, dz = s.z - o.z, d = Math.hypot(dx, dz);
  if (d >= R || d < 1e-4) return;
  const nx = dx / d, nz = dz / d; s.x = o.x + nx * R; s.z = o.z + nz * R;
}

// ---------------- MOVEMENT ----------------
function stepPlayer(s, mx, mz, dt) {
  s.pickupCD = Math.max(0, s.pickupCD - dt); s.headCD = Math.max(0, s.headCD - dt); s.skillCD = Math.max(0, s.skillCD - dt);
  s.wantShotT = Math.max(0, s.wantShotT - dt); s.wantPassT = Math.max(0, s.wantPassT - dt); s.nodT = Math.max(0, s.nodT - dt);
  if (s.jumpT > 0) s.jumpT = Math.max(0, s.jumpT - dt);
  if (s.kick) { s.kick.t += dt; const u = s.kick.t / s.kick.dur; if (!s.kick.fired && u >= s.kick.at) { s.kick.fired = true; s.kick.fire && s.kick.fire(); } if (u >= 1) s.kick = null; }
  let mag = Math.hypot(mx, mz); if (mag > 1) { mx /= mag; mz /= mag; mag = 1; }
  s.inputMag = mag; s.sprintOn = false;
  if (s.stun > 0) {
    s.stun -= dt; const f = Math.exp(-3 * dt); s.vx *= f; s.vz *= f;
  } else if (s.slideT > 0) {
    s.slideT -= dt; const f = Math.exp(-1.6 * dt); s.vx *= f; s.vz *= f;
    if (s.slideT <= 0) s.slideRec = 0.4;
    slideContact(s);
  } else if (s.slideRec > 0) {
    s.slideRec -= dt; const f = Math.exp(-6 * dt); s.vx *= f; s.vz *= f;
  } else if (s.skillT > 0) {
    s.skillT -= dt;
  } else {
    const useSprint = s.sprintHeld && s.stamina > 0.03 && mag > 0.2;
    s.stamina = useSprint ? Math.max(0, s.stamina - dt * CFG.SPRINT_DRAIN) : Math.min(1, s.stamina + dt * CFG.SPRINT_FILL);
    s.sprintOn = useSprint;
    let maxSp = (useSprint ? CFG.SPRINT_SPD : CFG.RUN_SPD) * s.spdMul * (s.human ? 1 : game.aiSpeed);
    if (ball.owner === s) maxSp *= 0.92;
    if (s.charging) maxSp *= 0.55;
    if (s.kick) maxSp *= 0.45;
    const f = Math.min(1, (mag > 0.05 ? 7.5 : 6) * dt);
    s.vx += (mx * maxSp - s.vx) * f; s.vz += (mz * maxSp - s.vz) * f;
    if (mag > 0.1 && !s.kick) s.facing += clamp(angDiff(s.facing, Math.atan2(mz, mx)), -13 * dt, 13 * dt);
  }
  s.x += s.vx * dt; s.z += s.vz * dt;
  cageCollide(s, CFG.PL_R, 0.1);
}
function playerCollisions() {
  const R = CFG.PL_R * 2;
  for (let i = 0; i < allPlayers.length; i++) for (let j = i + 1; j < allPlayers.length; j++) {
    const a = allPlayers[i], b = allPlayers[j];
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
    if (d >= R || d < 1e-4) continue;
    const nx = dx / d, nz = dz / d, p = (R - d) / 2;
    a.x -= nx * p; a.z -= nz * p; b.x += nx * p; b.z += nz * p;
    const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
    if (rv < 0) {
      const j2 = -rv * 0.5; a.vx -= nx * j2; a.vz -= nz * j2; b.vx += nx * j2; b.vz += nz * j2;
      // a hard shoulder into the ball carrier can knock the ball loose
      if (-rv > 6 && a.team !== b.team && game.state === 'play') {
        const carrier = ball.owner === a ? a : ball.owner === b ? b : null, other = carrier === a ? b : a;
        if (carrier && other.sprintOn && carrier.skillT <= 0 && Math.random() < 0.3 + (-rv - 6) * 0.08) {
          looseBall(carrier, other.vx * 0.5 + rand(-2, 2), other.vz * 0.5 + rand(-2, 2)); stumble(carrier, 0.45); sfx.bump(-rv);
        } else if (-rv > 8) sfx.bump(-rv * 0.6);
      }
    }
  }
}
function stumble(s, t, knock) { s.stun = Math.max(s.stun, t); s.knock = !!knock; s.hitId++; s.kick = null; s.charging = false; }
function looseBall(owner, vx, vz) {
  if (ball.owner !== owner) return;
  ball.owner = null; ball.vx = vx; ball.vz = vz; ball.vy = 0; ball.passTo = null; owner.pickupCD = 0.6; ball.kickId++;
}
function gainBall(s) {
  if (ball.owner === s) return;
  const prev = ball.lastTouch;
  ball.owner = s; ball.kickId++; ball.lastTouch = s; ball.passTo = null; ball.shotT = null; ball.vy = 0; ball.y = CFG.BALL_R; s.dp = 0; s.charging = false; s.charge = 0;
  if (prev && prev.team !== s.team) s.ai.think = 0.15;
  sfx.touch();
  if (teams[s.team].some(p => p.human) && !s.human && s.team === game.humanTeam) switchHuman(false, s);
}

// ---------------- KICKS ----------------
function startKick(s, kind, dur, fire, at = 0.45) {
  if (s.kick || s.stun > 0 || s.slideT > 0) return false;
  s.kick = { kind, t: 0, dur, at, fire, fired: false, bx: 0.62 }; return true;
}
function shotAim(s, mv) {                     // where on the goal line to aim
  const G = CFG.GOAL_HW;
  if (mv && Math.abs(mv.z) > 0.3) return Math.sign(mv.z) * G * 0.72;
  return (Math.abs(ball.z) < 1 ? pick([-1, 1]) : -Math.sign(ball.z)) * G * rand(0.35, 0.65);
}
function pressureOn(s) { let n = 0; for (const q of teams[1 - s.team]) if (dist(q, s) < 2.2) n++; return n; }
function launchShot(s, power, aimZ, chip) {
  const atk = atkDir(s.team), gx = goalX(s.team), R = s.info.r;
  const err = (0.012 + (10 - R.sht) * 0.006 + power * power * 0.03) * (s.human ? 1 : game.aiErr) * (pressureOn(s) ? 1.35 : 1);
  const dx = gx - ball.x, dz = aimZ - ball.z, d = Math.max(1, Math.hypot(dx, dz)), ang = Math.atan2(dz, dx) + randn() * err;
  let speed, vy;
  if (chip) {
    const T = clamp(0.75 + d * 0.035, 0.85, 1.45); speed = d / T; const hy = 0.9 + randn() * 0.12;
    vy = (hy - ball.y) / T + 0.5 * CFG.GRAV * T;
  } else {
    speed = (13 + 17 * power) * (0.85 + R.sht * 0.02);
    const T = d / speed, hy = 0.25 + power * 0.6 + randn() * 0.14 * (0.4 + power);
    vy = clamp((hy - ball.y) / T + 0.5 * CFG.GRAV * T, 0, 13);
  }
  ball.owner = null; ball.kickId++; ball.vx = Math.cos(ang) * speed; ball.vz = Math.sin(ang) * speed; ball.vy = vy;
  ball.lastTouch = s; ball.shotBy = s; ball.shotT = 0; ball.passTo = null; s.pickupCD = 0.35; s.shots++;
  sfx.kick(speed); turfKick(ball.x, ball.z, 6, 0.7 + power); s.charge = 0; s.charging = false;
  if (speed > 22) game.shake = Math.max(game.shake, 0.12);
  if (atk) sfx.crowd(0.16, 1.6);
}
function laneBlock(a, b, team, w = 1.0) {     // opponents near the straight line a→b
  let n = 0; for (const q of teams[team]) if (segDist(q.x, q.z, a.x, a.z, b.x, b.z) < w) n++; return n;
}
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
function bestPassTarget(s, mv) {
  const mag = mv ? Math.hypot(mv.x, mv.z) : 0, atk = atkDir(s.team); let best = null, bs = -1e9;
  for (const m of teams[s.team]) {
    if (m === s || m.stun > 0) continue;
    const dx = m.x - s.x, dz = m.z - s.z, d = Math.hypot(dx, dz); if (d < 1.2) continue;
    let sc = mag > 0.3 ? (dx * mv.x + dz * mv.z) / (d * mag) * 10 : dx * atk * 0.25;
    sc -= laneBlock(s, m, 1 - s.team) * 3.5 + d * 0.06;
    if (sc > bs) { bs = sc; best = m; }
  }
  return best;
}
function launchPass(s, m, lob) {
  const R = s.info.r, d0 = Math.max(1, dist(s, m));
  let speed = lob ? 0 : clamp(7 + d0 * 0.95, 9, 22) * (0.86 + R.pas * 0.02);
  const lead = lob ? clamp(0.55 + d0 * 0.05, 0.7, 1.5) : d0 / speed * 1.15;
  let tx = m.x + m.vx * lead * 0.85, tz = m.z + m.vz * lead * 0.85;
  tx = clamp(tx, -CFG.HX + 1, CFG.HX - 1); tz = clamp(tz, -CFG.HZ + 1, CFG.HZ - 1);
  const dx = tx - ball.x, dz = tz - ball.z, d = Math.max(0.5, Math.hypot(dx, dz)), ang = Math.atan2(dz, dx) + randn() * (0.01 + (10 - R.pas) * 0.005);
  ball.owner = null;
  if (lob) { const T = clamp(0.55 + d * 0.05, 0.7, 1.5); speed = d / T; ball.vy = 0.5 * CFG.GRAV * T; }
  else { speed *= 1 + d * 0.012; ball.vy = 0; }
  ball.vx = Math.cos(ang) * speed; ball.vz = Math.sin(ang) * speed; ball.kickId++;
  ball.lastTouch = s; ball.passTo = m; ball.passT = 0; ball.shotT = null; s.pickupCD = 0.3;
  sfx.kick(speed * 0.6);
  if (s.human && s.team === game.humanTeam) game.pendingSwitch = m;     // control follows the ball
}
function launchClear(s, dirX, dirZ, speed, vy) {   // headers, volleys, deflections into space
  const l = Math.hypot(dirX, dirZ) || 1;
  ball.owner = null; ball.kickId++; ball.vx = dirX / l * speed; ball.vz = dirZ / l * speed; ball.vy = vy; ball.lastTouch = s; ball.passTo = null; s.pickupCD = 0.3;
}
// ---- the actions a player (human or AI) can take ----
function doShoot(s, power, aimZ) {
  if (ball.owner !== s) return;
  s.facing = Math.atan2(aimZ - s.z, goalX(s.team) - s.x) * 0.6 + s.facing * 0.4;
  startKick(s, 'shot', 0.42, () => { if (ball.owner === s) launchShot(s, power, aimZ); });
}
function doChip(s, aimZ) {
  if (ball.owner !== s) return;
  startKick(s, 'lob', 0.4, () => { if (ball.owner === s) launchShot(s, 0.5, aimZ, true); });
}
function doPass(s, m, lob) {
  if (ball.owner !== s || !m) return;
  s.facing = Math.atan2(m.z - s.z, m.x - s.x);
  startKick(s, lob ? 'lob' : 'pass', lob ? 0.38 : 0.3, () => { if (ball.owner === s) launchPass(s, m, lob); });
}
function doSkill(s, side) {                    // quick cut: step over and burst off at an angle
  if (ball.owner !== s || s.skillCD > 0 || s.kick) return;
  const a = s.facing + side * 1.15, sp = 8.6 * s.spdMul;
  s.skillT = 0.36; s.skillCD = 1.1; s.vx = Math.cos(a) * sp; s.vz = Math.sin(a) * sp;
  s.kick = { kind: 'skill', t: 0, dur: 0.36, at: 2, fired: true, bx: 0.5 };
  s.facing = a; sfx.touch();
}
function doSlide(s) {
  if (s.slideT > 0 || s.slideRec > 0 || s.stun > 0 || ball.owner === s) return;
  const sp = 10.5; s.slideT = 0.55; s.vx = Math.cos(s.facing) * sp; s.vz = Math.sin(s.facing) * sp;
  turfKick(s.x, s.z, 8, 0.8); sfx.bump(4);
}
function slideContact(s) {
  const cf = Math.cos(s.facing), sf = Math.sin(s.facing), fx = s.x + cf * 0.95, fz = s.z + sf * 0.95;
  if (ball.y < 0.6 && Math.hypot(ball.x - fx, ball.z - fz) < 0.85) {
    const o = ball.owner;
    if (o && o.team !== s.team) { looseBall(o, 0, 0); stumble(o, 0.5); }
    if (!ball.owner && s.pickupCD <= 0) {
      const sp = rand(6, 10); launchClear(s, cf + rand(-0.4, 0.4), sf + rand(-0.4, 0.4), sp, rand(0, 2)); sfx.kick(sp);
      turfKick(fx, fz, 10, 1); s.pickupCD = 0.25;
    }
  }
  for (const q of teams[1 - s.team]) {           // took the legs instead of the ball
    if (q.stun > 0 || q === ball.owner) continue;
    if (Math.hypot(q.x - fx, q.z - fz) < 0.6 && Math.random() < 0.5) stumble(q, 0.9, true);
  }
}
function doTackle(s) {                         // standing tackle: a poke at the ball carrier's ball
  const o = ball.owner; if (!o || o.team === s.team || s.kick || s.stun > 0) return false;
  if (dist(s, ball) > 1.6) return false;
  s.facing = Math.atan2(ball.z - s.z, ball.x - s.x);
  startKick(s, 'poke', 0.3, () => {
    if (ball.owner !== o || dist(s, ball) > 1.35 || o.skillT > 0) return;
    const ch = 0.35 + s.info.r.tkl * 0.045 - o.info.r.spd * 0.015;
    if (Math.random() < ch) { looseBall(o, Math.cos(s.facing) * 4 + rand(-1.5, 1.5), Math.sin(s.facing) * 4 + rand(-1.5, 1.5)); stumble(o, 0.25); sfx.kick(5); }
  }, 0.5);
  return true;
}

// ---------------- BALL ----------------
const _q = new THREE.Quaternion(), _ax = new THREE.Vector3();
function updateBall(dt) {
  ball.px = ball.x; ball.pz = ball.z;
  const live = game.state === 'play' || game.state === 'title';
  const o = ball.owner, R = CFG.BALL_R;
  if (o) {
    const sp = Math.hypot(o.vx, o.vz), before = Math.floor(o.dp);
    o.dp += sp * dt / 1.9;
    const cf = Math.cos(o.facing), sf = Math.sin(o.facing);
    let reach = 0.5 + (0.12 + 0.32 * clamp(sp / 9, 0, 1)) * (0.5 - 0.5 * Math.cos(o.dp * Math.PI * 2));
    if (o.kick) reach = 0.62;
    ball.x = o.x + cf * reach - sf * 0.1; ball.z = o.z + sf * reach + cf * 0.1; ball.y = R; ball.vy = 0;
    ball.vx = o.vx; ball.vz = o.vz;
    if (Math.floor(o.dp) !== before && o.human && sp > 2) sfx.touch();
    if (!(Math.abs(ball.z) < CFG.GOAL_HW - R && Math.abs(ball.x) > CFG.HX - 1)) cageCollide(ball, R, 0);
    if (live) goalLine(ball.px, ball.x);
    spinBall(dt);
    return;
  }
  const steps = 4, h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const ox = ball.x;
    ball.x += ball.vx * h; ball.z += ball.vz * h;
    if (ball.y > R || ball.vy > 0) { ball.vy -= CFG.GRAV * h; ball.y += ball.vy * h; }
    if (ball.y < R) { ball.y = R; if (ball.vy < -2) { ball.vy = -ball.vy * CFG.FLOOR_REST; if (ball.vy > 4) sfx.touch(); } else ball.vy = 0; }
    if (ball.y > CFG.ROOF - R) { ball.y = CFG.ROOF - R; if (ball.vy > 0) { ball.vy = -ball.vy * CFG.ROOF_REST; sfx.fence(Math.hypot(ball.vx, ball.vz) + 6); } }
    if (ball.inGoal) { containInGoal(); continue; }
    if (live && goalLine(ox, ball.x)) continue;
    goalFrame();
    const inMouth = Math.abs(ball.z) < CFG.GOAL_HW - R * 0.5 && ball.y < CFG.GOAL_H - R * 0.5;
    if (!inMouth || Math.abs(ball.x) < CFG.HX - 1) {
      const b = cageCollide(ball, R, CFG.WALL_REST);
      if (b && b.impact > 3) sfx.fence(b.impact);
    }
  }
  const ground = ball.y <= R + 0.01;
  const f = Math.exp(-(ground ? CFG.BALL_ROLL : 0.06) * dt); ball.vx *= f; ball.vz *= f;
  if (ground && Math.hypot(ball.vx, ball.vz) < 0.15) { ball.vx = ball.vz = 0; }
  if (ball.shotT != null) { ball.shotT += dt; if (ball.shotT > 2) ball.shotT = null; }
  if (ball.passTo) { ball.passT += dt; if (ball.passT > 2) ball.passTo = null; }
  spinBall(dt);
}
function spinBall(dt) {
  const vx = ball.x - ball.px, vz = ball.z - ball.pz, d = Math.hypot(vx, vz);
  if (d < 1e-5) return;
  _ax.set(vz, 0, -vx).normalize(); _q.setFromAxisAngle(_ax, d / CFG.BALL_R); ball.spin.premultiply(_q);
}
// crossing the goal line between the posts, under the bar
function goalLine(ox, x) {
  for (const side of [1, -1]) {
    if (ox * side < CFG.HX && x * side >= CFG.HX && Math.abs(ball.z) < CFG.GOAL_HW - CFG.BALL_R * 0.3 && ball.y < CFG.GOAL_H - CFG.BALL_R * 0.3) {
      ball.inGoal = side; if (ball.owner) { ball.owner.pickupCD = 1; ball.owner = null; }
      sfx.net(); goalScored(side === 1 ? 0 : 1); return true;
    }
  }
  return false;
}
function containInGoal() {
  const s = ball.inGoal, R = CFG.BALL_R;
  const lx = clamp(ball.x * s, CFG.HX, CFG.HX + CFG.GOAL_D - R);
  if (lx !== ball.x * s) { ball.vx *= -0.2; }
  ball.x = lx * s; ball.z = clamp(ball.z, -CFG.GOAL_HW + R, CFG.GOAL_HW - R);
  if (ball.y > CFG.GOAL_H * 0.8) { ball.y = CFG.GOAL_H * 0.8; ball.vy = -Math.abs(ball.vy) * 0.2; }
  ball.vx *= 0.97; ball.vz *= 0.97;
}
// posts and crossbar (round), seen from inside the cage
function goalFrame() {
  const R = CFG.BALL_R, pr = 0.06;
  for (const side of [1, -1]) {
    const gx = side * CFG.HX; if (Math.abs(ball.x - gx) > 1) continue;
    if (ball.y < CFG.GOAL_H + R) for (const pz of [-CFG.GOAL_HW, CFG.GOAL_HW]) {
      const dx = ball.x - gx, dz = ball.z - pz, d = Math.hypot(dx, dz), Rr = pr + R;
      if (d < Rr && d > 1e-4) {
        const nx = dx / d, nz = dz / d, vn = ball.vx * nx + ball.vz * nz;
        ball.x = gx + nx * Rr; ball.z = pz + nz * Rr;
        if (vn < 0) { ball.vx -= 1.7 * vn * nx; ball.vz -= 1.7 * vn * nz; if (vn < -5) { sfx.post(); postMsg(); } }
      }
    }
    if (Math.abs(ball.z) < CFG.GOAL_HW + R) {                 // crossbar: a horizontal round bar along z at (gx, GOAL_H)
      const dx = ball.x - gx, dy = ball.y - CFG.GOAL_H, d = Math.hypot(dx, dy), Rr = pr + R;
      if (d < Rr && d > 1e-4) {
        const nx = dx / d, ny = dy / d, vn = ball.vx * nx + ball.vy * ny;
        ball.x = gx + nx * Rr; ball.y = CFG.GOAL_H + ny * Rr;
        if (vn < 0) { ball.vx -= 1.6 * vn * nx; ball.vy -= 1.6 * vn * ny; if (vn < -5) { sfx.post(); postMsg(true); } }
      }
    }
  }
}
function postMsg(bar) { if (game.state === 'play' && !game.postT) { showMsg(bar ? 'OFF THE BAR!' : 'OFF THE POST!', 'save', 0.9); sfx.crowd(0.3, 1.5); game.postT = 1; } }

// ---------------- TOUCHES: first touch, headers, volleys, deflections ----------------
function touches(dt) {
  if (ball.owner || ball.inGoal) return;
  const R = CFG.BALL_R, bs = Math.hypot(ball.vx, ball.vy, ball.vz), shot = ball.shotT != null;
  const order = ball.passTo ? [ball.passTo, ...allPlayers.filter(p => p !== ball.passTo)] : allPlayers;
  // one try per player per kick: a fast ball that beats you has gone past (no second roll every frame)
  const tryTouch = (p, chance) => { if (p.touchId === ball.kickId) return false; p.touchId = ball.kickId; return Math.random() < chance; };
  for (const p of order) {
    if (p.stun > 0 || p.slideT > 0 || ball.owner) continue;
    const d = Math.hypot(ball.x - p.x, ball.z - p.z), y = ball.y, mine = ball.passTo === p;
    const reach = mine || bs < 8 ? 0.95 : clamp(0.95 - (bs - 8) * 0.025, 0.5, 0.95);
    if (y < 0.5) {                                                       // ground ball
      if (d < reach && p.pickupCD <= 0) {
        const ctl = mine || bs < 8 ? 1 : shot ? clamp(0.85 - bs / 32, 0.1, 0.55) : clamp(1.2 - bs / 26, 0.25, 0.95);
        if (mine || bs < 8 || tryTouch(p, ctl)) { gainBall(p); return; }
      }
    } else if (y < 1.4) {                                                // volley / chest height
      if (d < Math.min(reach, 0.85) && p.pickupCD <= 0) {
        if (wantsVolley(p)) { volley(p); return; }
        if (bs < 15 && (mine || tryTouch(p, shot ? 0.4 : 0.9))) { gainBall(p); return; }
      }
    } else if (y < 2.55) {                                               // header height
      if (d < 0.8 && p.headCD <= 0 && p.pickupCD <= 0 && (mine || !shot || tryTouch(p, 0.45))) { headBall(p); return; }
    }
    if (d < CFG.BLOCK_R + R && y < 1.85) deflect(p);
  }
  // players see a high ball coming and jump for it
  if (ball.y > 1.3 && ball.vy < 4) for (const p of allPlayers) {
    if (p.jumpT > 0 || p.stun > 0 || p.slideT > 0) continue;
    const t = 0.28, fx = ball.x + ball.vx * t, fz = ball.z + ball.vz * t, fy = ball.y + ball.vy * t - 0.5 * CFG.GRAV * t * t;
    if (fy > 1.35 && fy < 2.6 && Math.hypot(fx - p.x, fz - p.z) < 1.0 && (!p.human || p.wantShotT > 0 || p.wantPassT > 0 || true)) p.jumpT = 0.6;
  }
}
function deflect(p) {
  const dx = ball.x - p.x, dz = ball.z - p.z, d = Math.hypot(dx, dz) || 1, nx = dx / d, nz = dz / d, R = CFG.PL_R + CFG.BALL_R;
  const vn = ball.vx * nx + ball.vz * nz;
  if (vn > -2) { if (d < R) { ball.x = p.x + nx * R; ball.z = p.z + nz * R; } return; }     // a slow ball just gets nudged: no lost touch
  if (vn < 0) { ball.vx -= 1.45 * vn * nx; ball.vz -= 1.45 * vn * nz; ball.vx *= 0.6; ball.vz *= 0.6; ball.vy *= 0.5; if (-vn > 9) { sfx.bump(-vn * 0.5); if (ball.shotT != null && p.team !== ball.shotBy?.team && game.state === 'play') showMsg(pick(['BLOCKED!', 'GREAT BLOCK!', 'IN THE WAY!']), 'save', 0.8); } }
  ball.x = p.x + nx * R; ball.z = p.z + nz * R; ball.lastTouch = p; ball.passTo = null; ball.shotT = null; p.pickupCD = 0.25;
}
function wantsVolley(p) {
  if (p.human) return p.wantShotT > 0;
  const dg = Math.abs(goalX(p.team) - p.x);
  return dg < 13 && Math.random() < 0.7;
}
function volley(p) {
  const aimZ = shotAim(p, null); p.facing = Math.atan2(aimZ - p.z, goalX(p.team) - p.x);
  p.kick = { kind: 'volley', t: 0.14, dur: 0.4, at: 2, fired: true, bx: 0.5 };
  launchShot(p, 0.85, aimZ); showMsg('VOLLEY!', '', 0.7); p.wantShotT = 0;
}
function headBall(p) {
  const atk = atkDir(p.team), dg = Math.abs(goalX(p.team) - p.x);
  p.headCD = 0.5; p.nodT = 0.3; if (p.jumpT <= 0) p.jumpT = 0.45;
  let kind;
  if (p.human) kind = p.wantShotT > 0 ? 'shot' : p.wantPassT > 0 ? 'pass' : 'flick';
  else kind = dg < 11 ? 'shot' : (Math.abs(ownGoalX(p.team) - p.x) < 9 ? 'clear' : 'pass');
  if (kind === 'shot') {
    const gz = shotAim(p, null), gx = goalX(p.team), dx = gx - ball.x, dz = gz - ball.z, d = Math.hypot(dx, dz) || 1;
    const sp = 14 + p.info.r.sht * 0.5, T = d / sp, err = 0.03 + (10 - p.info.r.sht) * 0.008;
    const ang = Math.atan2(dz, dx) + randn() * err;
    ball.owner = null; ball.kickId++; ball.vx = Math.cos(ang) * sp; ball.vz = Math.sin(ang) * sp; ball.vy = (0.55 - ball.y) / T + 0.5 * CFG.GRAV * T;
    ball.lastTouch = p; ball.shotBy = p; ball.shotT = 0; ball.passTo = null; p.shots++; p.pickupCD = 0.3;
    showMsg('HEADER!', '', 0.7); sfx.kick(10);
  } else if (kind === 'pass') {
    const m = bestPassTarget(p, p.human ? readMove() : null);
    if (m) { const dx = m.x - ball.x, dz = m.z - ball.z; launchClear(p, dx, dz, clamp(Math.hypot(dx, dz) * 1.3, 6, 13), 3); ball.passTo = m; ball.passT = 0; if (p.human) game.pendingSwitch = m; }
    else launchClear(p, atk, 0, 10, 3);
    sfx.kick(7);
  } else if (kind === 'clear') {
    launchClear(p, atk * 1, rand(-0.6, 0.6), 13, 5.5); sfx.kick(9);
  } else {
    launchClear(p, Math.cos(p.facing), Math.sin(p.facing), 8, 2.5); sfx.kick(6);
  }
  p.wantShotT = p.wantPassT = 0;
}

// ---------------- HUMAN ----------------
const keys = {}, touchAct = {}, latch = {}, stick = { x: 0, z: 0 };
const KEYMAP = { Space: 'shoot', KeyJ: 'pass', KeyK: 'sprint', ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyL: 'lob', KeyI: 'skill', KeyU: 'skill' };
const ACTS = ['shoot', 'pass', 'sprint', 'lob', 'skill'];
function act(n) { if (touchAct[n] || pad.act[n]) return true; for (const k in KEYMAP) if (KEYMAP[k] === n && keys[k]) return true; return false; }
const pressed = n => { if (!latch[n]) return false; latch[n] = false; return true; };
function readMove() {
  let x = 0, z = 0;
  if (keys.KeyA || keys.ArrowLeft) x -= 1; if (keys.KeyD || keys.ArrowRight) x += 1;
  if (keys.KeyW || keys.ArrowUp) z -= 1; if (keys.KeyS || keys.ArrowDown) z += 1;
  x += stick.x + pad.x; z += stick.z + pad.z;
  const m = Math.hypot(x, z); if (m > 1) { x /= m; z /= m; }
  if (camMode() === 'BEHIND' && game.state !== 'title') { const a = atkDir(game.humanTeam); return { x: -z * a, z: x * a }; }   // behind-the-team camera: up = attack
  return { x, z };
}
function switchHuman(manual, to) {
  const t = game.humanTeam; if (t == null) return;
  const cur = teams[t].find(p => p.human);
  let next = to;
  if (!next) {                                             // the teammate best placed to get the ball
    let bd = 1e9; for (const p of teams[t]) { if (p === cur && manual) continue; const d = dist(p, ball) + (p.stun > 0 ? 6 : 0); if (d < bd) { bd = d; next = p; } }
  }
  if (!next || next === cur) return;
  if (cur) { cur.human = false; cur.charging = false; }
  next.human = true; game.switchT = 0.6;
}
function humanControl(s, dt) {
  const mv = readMove();
  s.sprintHeld = act('sprint');
  if (ball.owner === s) {
    if (act('shoot') && !s.kick) { if (!s.charging) { s.charging = true; s.charge = 0; } s.charge = Math.min(1, s.charge + dt / 0.8); }
    else if (s.charging) { s.charging = false; doShoot(s, Math.max(0.25, s.charge), shotAim(s, mv)); }
    if (pressed('pass')) { const m = bestPassTarget(s, mv); if (m) doPass(s, m, false); }
    if (pressed('lob')) {
      const dg = Math.abs(goalX(s.team) - s.x), toGoal = mv.x * atkDir(s.team) > 0.5 || Math.hypot(mv.x, mv.z) < 0.3;
      const m = bestPassTarget(s, mv);
      if (dg < 15 && toGoal && (!m || Math.hypot(mv.x, mv.z) < 0.3 ? dg < 12 : true) && (!m || (m.x - s.x) * atkDir(s.team) < 2)) doChip(s, shotAim(s, mv));
      else if (m) doPass(s, m, true);
    }
    if (pressed('skill')) { const side = Math.abs(mv.x) + Math.abs(mv.z) > 0.3 ? Math.sign(angDiff(s.facing, Math.atan2(mv.z, mv.x))) || 1 : pick([-1, 1]); doSkill(s, side); }
  } else {
    s.charging = false;
    if (pressed('shoot')) {
      s.wantShotT = 0.45;
      const airborne = !ball.owner && ball.y > 0.5 && dist(s, ball) < 4;
      if (!airborne && !doTackle(s) && Math.hypot(s.vx, s.vz) > 4 && (ball.owner ? ball.owner.team !== s.team : true) && dist(s, ball) < 6) doSlide(s);
    }
    if (pressed('pass')) { s.wantPassT = 0.45; const airborne = !ball.owner && ball.y > 0.5 && dist(s, ball) < 4; if (!airborne && ball.owner !== s) switchHuman(true); }
    if (pressed('lob')) s.wantPassT = 0.45;
    pressed('skill');
  }
  stepPlayer(s, mv.x, mv.z, dt);
}
