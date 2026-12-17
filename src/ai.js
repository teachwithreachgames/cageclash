'use strict';
// ================= AI: 3v3 with no keepers =================
// Each team gives its three players a role every frame:
//   with the ball   → CARRIER · SUPPORT (gets open ahead) · ANCHOR (stays back)
//   without it      → PRESS (goes at the ball) · GUARD (last player back, on the ball-goal line) · MARK (shadows a runner)
const DIFF = [
  { name: 'EASY',   speed: 0.9,  err: 1.45, think: 0.45, tackle: 0.55, skill: 0.4, shoot: 0.42 },
  { name: 'NORMAL', speed: 0.97, err: 1.1,  think: 0.3,  tackle: 0.95, skill: 0.8, shoot: 0.35 },
  { name: 'HARD',   speed: 1.03, err: 0.85, think: 0.2,  tackle: 1.4,  skill: 1.2, shoot: 0.3 },
];
function interceptPoint(s) {
  if (ball.owner) return { x: ball.x, z: ball.z };
  const sp = CFG.RUN_SPD * s.spdMul * 1.05, k = CFG.BALL_ROLL;
  let px = ball.x, pz = ball.z;
  for (let t = 0.1; t <= 2.0; t += 0.1) {
    const dd = ball.y > 0.6 ? t : (1 - Math.exp(-k * t)) / k;
    px = clamp(ball.x + ball.vx * dd, -CFG.HX + 0.5, CFG.HX - 0.5); pz = clamp(ball.z + ball.vz * dd, -CFG.HZ + 0.5, CFG.HZ - 0.5);
    if (Math.hypot(px - s.x, pz - s.z) <= sp * t + 0.7) return { x: px, z: pz };
  }
  return { x: px, z: pz };
}
function assignRoles(t) {
  const T = teams[t], o = ball.owner, atk = atkDir(t), og = ownGoalX(t);
  for (const p of T) p.ai.role = '';
  if (o && o.team === t) {
    o.ai.role = 'carrier';
    const rest = T.filter(p => p !== o).sort((a, b) => (b.x - a.x) * atk);
    rest[0].ai.role = 'support'; if (rest[1]) rest[1].ai.role = 'anchor';
    return;
  }
  // the player who can reach the ball first presses it (with a little stickiness so roles don't flicker)
  let ch = null, bd = 1e9;
  for (const p of T) {
    if (p.stun > 0) continue;
    const ip = interceptPoint(p), d = Math.hypot(ip.x - p.x, ip.z - p.z) - (p === game.chaser[t] ? 1.2 : 0) - (ball.passTo === p ? 50 : 0);
    if (d < bd) { bd = d; ch = p; }
  }
  game.chaser[t] = ch;
  if (ch) ch.ai.role = 'press';
  const rest = T.filter(p => p !== ch).sort((a, b) => Math.abs(a.x - og) - Math.abs(b.x - og));
  if (rest[0]) rest[0].ai.role = 'guard';
  if (rest[1]) rest[1].ai.role = o ? 'mark' : 'support';
}
function steer(s, tx, tz, dt, sprint) {
  tx = clamp(tx, -CFG.HX + 0.6, CFG.HX - 0.6); tz = clamp(tz, -CFG.HZ + 0.6, CFG.HZ - 0.6);
  const dx = tx - s.x, dz = tz - s.z, d = Math.hypot(dx, dz);
  const mag = clamp(d / 1.4, 0, 1);
  s.sprintHeld = !!sprint && d > 3 && s.stamina > 0.25;
  if (d < 0.15) { stepPlayer(s, 0, 0, dt); return; }
  stepPlayer(s, dx / d * mag, dz / d * mag, dt);
}
function faceBall(s, dt) { const a = Math.atan2(ball.z - s.z, ball.x - s.x); s.facing += clamp(angDiff(s.facing, a), -8 * dt, 8 * dt); }
// how good a shot is from here: distance, angle on the small goal, bodies in the way
function shotQuality(s, aimZ) {
  const gx = goalX(s.team), dx = Math.abs(gx - ball.x), dg = Math.hypot(dx, ball.z - aimZ);
  if (dx < 0.8) return -1;
  let q = 1.05 - dg / 15 - Math.max(0, Math.abs(ball.z) - 4) * 0.05;
  q -= laneBlock(ball, { x: gx, z: aimZ }, 1 - s.team, 0.55) * 0.7;
  return q;
}
function bestCorner(s) {
  const G = CFG.GOAL_HW * 0.68; let best = G, bq = -9;
  for (const z of [-G, 0, G]) { const q = shotQuality(s, z) - (z === 0 ? 0.08 : 0) + rand(0, 0.05); if (q > bq) { bq = q; best = z; } }
  return { z: best, q: bq };
}
function openness(m, t) { let d = 9; for (const q of teams[1 - t]) d = Math.min(d, dist(q, m)); return d; }
function aiCarry(s, dt) {
  const t = s.team, atk = atkDir(t), gx = goalX(t);
  if (s.kick || s.skillT > 0) { stepPlayer(s, Math.cos(s.facing) * 0.4, Math.sin(s.facing) * 0.4, dt); return; }
  s.ai.think -= dt;
  let near = null, nd = 1e9; for (const q of teams[1 - t]) { const d = dist(q, s); if (d < nd) { nd = d; near = q; } }
  if (s.ai.think <= 0 && game.state === 'play') {
    s.ai.think = game.aiThink * rand(0.7, 1.3);
    const c = bestCorner(s), dg = Math.abs(gx - s.x);
    if (c.q > game.aiShoot && dg < 16) { doShoot(s, clamp(0.3 + dg * 0.045, 0.3, 0.95), c.z); return; }
    // passing options: further forward, open, clear lane; the human teammate gets a small preference
    let m = null, ms = -1e9;
    for (const p of teams[t]) {
      if (p === s || p.stun > 0) continue;
      const sc = (p.x - s.x) * atk * 0.25 + openness(p, t) * 0.6 - laneBlock(s, p, 1 - t, 1.0) * 3 + (p.human ? 1.2 : 0) - Math.max(0, dist(s, p) - 12) * 0.3;
      if (sc > ms) { ms = sc; m = p; }
    }
    const mine = nd * 0.6;
    if (m && (nd < 2.2 || ms > mine + 2.5) && Math.random() < 0.75) { doPass(s, m, laneBlock(s, m, 1 - t, 1.0) > 0 && dist(s, m) > 5); return; }
    if (near && nd < 2.0 && s.skillCD <= 0 && Math.random() < 0.35 * game.aiSkill) {
      const side = Math.sign(angDiff(s.facing, Math.atan2(near.z - s.z, near.x - s.x))) || 1; doSkill(s, -side); return;
    }
    if (dg < 11 && c.q < 0 && Math.random() < 0.25) { doChip(s, c.z); return; }
  }
  // dribble at goal, bending around defenders
  let tx = gx - atk * 2.5, tz = clamp(ball.z * 0.5, -CFG.GOAL_HW * 2, CFG.GOAL_HW * 2);
  let dx = tx - s.x, dz = tz - s.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
  for (const q of teams[1 - t]) {
    const ox = q.x - s.x, oz = q.z - s.z, od = Math.hypot(ox, oz);
    if (od > 4 || od < 1e-3 || (ox * dx + oz * dz) < -0.5) continue;
    const w = (4 - od) / 4, cross = dx * oz - dz * ox, away = cross > 0 ? -1 : 1;   // bend round the side the defender isn't on
    const px = -dz * away, pz = dx * away;
    dx += px * w * 1.2 - ox / od * w * 0.5; dz += pz * w * 1.2 - oz / od * w * 0.5;
  }
  const l = Math.hypot(dx, dz) || 1;
  s.sprintHeld = nd > 3 && s.stamina > 0.35;
  stepPlayer(s, dx / l, dz / l, dt);
}
function aiPlayer(s, dt) {
  const t = s.team, atk = atkDir(t), og = ownGoalX(t), role = s.ai.role;
  if (ball.owner === s) return aiCarry(s, dt);
  s.ai.t -= dt;
  if (ball.passTo === s && !ball.owner) { const ip = interceptPoint(s); steer(s, ip.x, ip.z, dt, true); return; }
  switch (role) {
    case 'press': {
      const o = ball.owner;
      if (!o) { const ip = interceptPoint(s); steer(s, ip.x, ip.z, dt, true); return; }
      // goal-side of the ball, then poke at it
      const gx = og - ball.x, gz = -ball.z, gl = Math.hypot(gx, gz) || 1;
      const d = dist(s, ball), off = d > 3 ? 1.2 : 0.6, tx = ball.x + gx / gl * off, tz = ball.z + gz / gl * off;
      steer(s, tx, tz, dt, d > 3);
      if (d < 3) faceBall(s, dt);
      if (game.state === 'play' && d < 1.5 && !s.kick && Math.random() < game.aiTackle * dt * (0.6 + s.info.r.tkl * 0.06)) doTackle(s);
      else if (game.state === 'play' && d < 2.4 && d > 1.2 && game.aiTackle > 1.2 && Math.random() < 0.25 * dt && Math.abs(angDiff(s.facing, Math.atan2(ball.z - s.z, ball.x - s.x))) < 0.4) doSlide(s);
      return;
    }
    case 'guard': {                     // the last player back: on the line between the ball and our goal
      const dx = ball.x - og, dz = ball.z, d = Math.hypot(dx, dz) || 1;
      const k = clamp(d * 0.4, 1.3, 5.2);
      steer(s, og + dx / d * k, dz / d * k, dt, d < 10);
      faceBall(s, dt);
      return;
    }
    case 'mark': {                      // shadow the most dangerous runner, goal-side
      let tgt = null, bd = 1e9;
      for (const q of teams[1 - t]) { if (q === ball.owner) continue; const d = Math.abs(q.x - og) + Math.abs(q.z) * 0.3; if (d < bd) { bd = d; tgt = q; } }
      if (!tgt) break;
      const gx = og - tgt.x, gz = -tgt.z, gl = Math.hypot(gx, gz) || 1;
      steer(s, tgt.x + gx / gl * 1.3 + (ball.x - tgt.x) * 0.1, tgt.z + gz / gl * 1.3 + (ball.z - tgt.z) * 0.1, dt, true);
      faceBall(s, dt);
      return;
    }
    case 'anchor': {
      const tx = clamp(ball.x - atk * 7, -CFG.HX + 3, CFG.HX - 3), tz = ball.z * 0.3;
      steer(s, atk > 0 ? Math.min(tx, 4) : Math.max(tx, -4), tz, dt, false); faceBall(s, dt); return;
    }
  }
  // support: find a pocket of space ahead of the ball, re-chosen every half second
  if (s.ai.t <= 0) {
    s.ai.t = 0.5 + rand(0, 0.3);
    let best = null, bs = -1e9;
    const fx = clamp(ball.x + atk * rand(4, 7), -CFG.HX + 2.5, CFG.HX - 2.5);
    for (const z of [-7, -4, -1.5, 1.5, 4, 7]) {
      const p = { x: fx + rand(-1, 1), z };
      const sc = openness(p, t) - laneBlock(ball, p, 1 - t, 1.0) * 3 - Math.abs(z - ball.z) * 0.08 - (Math.abs(z - ball.z) < 2.5 ? 2 : 0);
      if (sc > bs) { bs = sc; best = p; }
    }
    s.ai.tx = best.x; s.ai.tz = best.z;
  }
  steer(s, s.ai.tx, s.ai.tz, dt, dist(s, { x: s.ai.tx, z: s.ai.tz }) > 5);
}
