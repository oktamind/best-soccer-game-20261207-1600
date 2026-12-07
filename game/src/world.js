// The game's rules and state, with no drawing and no browser in it: the pitch, the ball, ten
// players (one user-controlled striker, nine AI), goals, the two-minute clock and the full-time
// whistle. step() advances one fixed step and returns what happened as bit flags, so the caller
// can react (sounds, announcements) without the world knowing about screens or sound. The user
// steers with a control object {x, y, sprint, shoot, aim}; the AI steers everyone else. Nothing
// here allocates after createWorld returns.
import {
  AWAY, BALL, FIELD, FORMATION, GOAL, GOAL_HOLD, HOME, MATCH_SECONDS, PASS, PITCH,
  PLAYER, SHOOT,
} from './config.js';

export const EVENT_GOAL = 1;
export const EVENT_SHOT = 2;
export const EVENT_OVER = 4;
export const EVENT_KICKOFF = 8;
export const EVENT_SAVE = 16;
export const EVENT_STEAL = 32;

const PHASE_KICKOFF = 'kickoff';
const PHASE_PLAY = 'play';
const PHASE_GOAL = 'goal';
const PHASE_OVER = 'over';

/** The goal line each team defends: home defends the left line, away the right. */
function ownGoalX(team) {
  return team === HOME ? PITCH.x : PITCH.x + PITCH.width;
}

function attackGoalX(team) {
  return team === HOME ? PITCH.x + PITCH.width : PITCH.x;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** Where a player stands at kickoff, from the formation slot and the team's direction. The
 * away team mirrors both axes, so the two midfielders never start on the same spot. */
function slotPosition(team, slot, ballX, ballY) {
  const dir = team.attack;
  const sx = dir === 1 ? slot.x : 1 - slot.x;
  const sy = dir === 1 ? slot.y : 1 - slot.y;
  const x = PITCH.x + sx * PITCH.width;
  const y = PITCH.y + sy * PITCH.height;
  // Everyone edges a little toward the ball so the shape breathes instead of standing still.
  const pull = slot.role === 'GK' ? 0.02 : 0.12;
  return { x: x + (ballX - x) * pull, y: y + (ballY - y) * pull };
}

export function createWorld(random, matchSeconds = MATCH_SECONDS) {
  const players = [];
  for (const team of [HOME, AWAY]) {
    for (let index = 0; index < 5; index += 1) {
      const slot = FORMATION[index];
      players.push({
        team,
        role: slot.role,
        number: team === HOME ? [1, 4, 5, 8, 9][index] : [1, 2, 3, 6, 10][index],
        x: 0, y: 0, vx: 0, vy: 0,
        face: team.attack,
        stamina: 100,
        stealCd: 0,
        /** Seconds after trapping a pass during which the player dribbles, never passes back. */
        settle: 0,
        /** Seconds until the player may shoot again: no shot-spam off the rebound. */
        shootCd: 0,
        isUser: team === HOME && slot.role === 'FW',
        home: { x: 0, y: 0 },
        tx: 0, ty: 0,
      });
    }
  }
  const user = players.find((p) => p.isUser);
  const ball = { x: 0, y: 0, vx: 0, vy: 0, owner: -1, lastTouch: -1, hot: 0 };
  /** Juice, not rules: a fixed pool of particles (goal confetti, kick dust, tackle puffs,
   * save sparks) that never allocates after boot. */
  const particles = [];
  for (let index = 0; index < 160; index += 1) {
    particles.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 3, color: '#ffffff', gravity: 0 });
  }
  const state = {
    players,
    ball,
    particles,
    score: { home: 0, away: 0 },
    clock: 0,
    phase: PHASE_KICKOFF,
    phaseT: 0,
    scorer: null,
    stats: { shotsHome: 0, shotsAway: 0, savesHome: 0, savesAway: 0, steals: 0 },
    matchSeconds,
    over: false,
  };

  function resetPositions(kickoffTeam) {
    const cx = PITCH.x + PITCH.width / 2;
    const cy = PITCH.y + PITCH.height / 2;
    for (const player of players) {
      const slot = FORMATION[player.role === 'GK' ? 0 : player.role === 'DF' ? (player.number % 2 === 0 ? 1 : 2) : player.role === 'MF' ? 3 : 4];
      const pos = slotPosition(player.team, slot, cx, cy);
      player.x = pos.x;
      player.y = pos.y;
      player.vx = 0;
      player.vy = 0;
      player.face = player.team.attack;
      player.stamina = 100;
      player.stealCd = 0;
      player.home = pos;
    }
    ball.x = cx;
    ball.y = cy;
    ball.vx = 0;
    ball.vy = 0;
    const kicker = players.find((p) => p.team === kickoffTeam && p.role === 'FW');
    kicker.x = cx - kickoffTeam.attack * 26;
    kicker.y = cy;
    ball.owner = players.indexOf(kicker);
    ball.lastTouch = ball.owner;
  }

  function kickoff(team) {
    resetPositions(team);
    // A new kickoff is a new shot: the keeper's last guess dies with the last attack.
    diveHot = false;
    ball.hot = 0;
    state.phase = PHASE_KICKOFF;
    state.phaseT = 0.7;
    state.scorer = null;
  }

  function reset() {
    state.score.home = 0;
    state.score.away = 0;
    state.clock = 0;
    state.over = false;
    state.stats.shotsHome = 0;
    state.stats.shotsAway = 0;
    state.stats.savesHome = 0;
    state.stats.savesAway = 0;
    state.stats.steals = 0;
    kickoff(HOME);
  }

  function spawnBurst(x, y, count, colors, speed, life, gravity, size) {
    let spawned = 0;
    for (const p of particles) {
      if (spawned >= count) break;
      if (p.active) continue;
      const angle = random() * Math.PI * 2;
      const power = speed * (0.4 + random() * 0.6);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * power;
      p.vy = Math.sin(angle) * power - speed * 0.35;
      p.max = life * (0.7 + random() * 0.6);
      p.life = p.max;
      p.size = size * (0.7 + random() * 0.6);
      p.color = colors[Math.floor(random() * colors.length)];
      p.gravity = gravity;
      spawned += 1;
    }
  }

  function updateParticles(dt) {
    for (const p of particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  /** A shot or pass: the ball leaves its owner with a velocity. A shot stays hot for a
   * moment — nobody traps a fresh shot, so a rebound is a real second chance, not a
   * shot-spam loop off the shooter's own foot. */
  function kick(from, vx, vy, isShot) {
    ball.owner = -1;
    ball.vx = clamp(vx, -BALL.maxSpeed, BALL.maxSpeed);
    ball.vy = clamp(vy, -BALL.maxSpeed, BALL.maxSpeed);
    ball.lastTouch = players.indexOf(from);
    ball.hot = isShot ? 1.0 : 0;
    from.shootCd = isShot ? 0.9 : from.shootCd;
    spawnBurst(ball.x, ball.y, isShot ? 7 : 4, ['#e2e8f0', '#94a3b8', '#ffffff'], isShot ? 130 : 70, 0.45, 60, 3);
    if (isShot) {
      if (from.team === HOME) state.stats.shotsHome += 1;
      else state.stats.shotsAway += 1;
    }
  }

  /** Set by shootAtGoal whenever any player shoots; step() folds it into its events. */
  let pendingShot = false;
  /** One error per shot, rolled when the shot starts and kept until it ends: a keeper who
   * re-guesses every step averages out to the perfect intercept and never gets beaten. */
  let diveError = 0;
  let diveSave = 23;
  let diveHot = false;

  function shootAtGoal(player, power) {
    pendingShot = true;
    const gx = attackGoalX(player.team);
    // Aim at the far post from the shooter's line, with a little human wobble.
    const targetY = PITCH.y + PITCH.height / 2 + (player.y < PITCH.y + PITCH.height / 2 ? 1 : -1) * (GOAL.halfHeight - 14) + (random() - 0.5) * SHOOT.aimJitter;
    const dx = gx - player.x;
    const dy = targetY - player.y;
    const len = Math.hypot(dx, dy) || 1;
    kick(player, (dx / len) * power, (dy / len) * power, true);
  }

  function passTo(player, tx, ty) {
    const dx = tx - player.x;
    const dy = ty - player.y;
    const len = Math.hypot(dx, dy) || 1;
    const power = Math.min(PASS.power, 260 + len * 0.55);
    kick(player, (dx / len) * power, (dy / len) * power, false);
  }

  function movePlayer(player, mx, my, sprint, dt) {
    const speed = sprint && player.stamina > 1 ? PLAYER.sprint : PLAYER.walk;
    const len = Math.hypot(mx, my);
    const nx = len > 0 ? mx / len : 0;
    const ny = len > 0 ? my / len : 0;
    player.vx += nx * PLAYER.accel * dt;
    player.vy += ny * PLAYER.accel * dt;
    const v = Math.hypot(player.vx, player.vy);
    if (v > speed) {
      player.vx = (player.vx / v) * speed;
      player.vy = (player.vy / v) * speed;
    }
    // Friction so players stop instead of sliding forever.
    player.vx *= Math.max(0, 1 - 6 * dt);
    player.vy *= Math.max(0, 1 - 6 * dt);
    player.x = clamp(player.x + player.vx * dt, PITCH.x - 8, PITCH.x + PITCH.width + 8);
    player.y = clamp(player.y + player.vy * dt, PITCH.y - 8, PITCH.y + PITCH.height + 8);
    if (Math.abs(player.vx) > 12) player.face = player.vx > 0 ? 1 : -1;
    if (sprint && v > 200) player.stamina = Math.max(0, player.stamina - PLAYER.staminaDrain * dt);
    else player.stamina = Math.min(100, player.stamina + PLAYER.staminaRegen * dt);
    if (player.stealCd > 0) player.stealCd -= dt;
    if (player.settle > 0) player.settle -= dt;
    if (player.shootCd > 0) player.shootCd -= dt;
  }

  /** The AI's steering for one non-user player; returns {x, y, sprint}. */
  function aiSteer(player) {
    const team = player.team;
    const goalX = ownGoalX(team);
    const attackX = attackGoalX(team);
    const cy = PITCH.y + PITCH.height / 2;
    const ballOwner = ball.owner >= 0 ? players[ball.owner] : null;
    const iOwnIt = ballOwner === player;
    const myTeamOwns = ballOwner !== null && ballOwner.team === team;

    // Goalkeeper: hold the line, track the ball, burst at shots heading for the goal.
    if (player.role === 'GK') {
      const gx = goalX + (team === HOME ? 14 : -14);
      // Hold a spot between the ball and the middle of the goal, not on the ball's own
      // line: a keeper glued to the ball's height is beaten by every far-post shot.
      let ty = clamp(cy + (ball.y - cy) * 0.5, cy - GOAL.halfHeight - 20, cy + GOAL.halfHeight + 20);
      let sprint = false;
      const shotComing = ball.owner < 0 && Math.abs(ball.vx) > 300 &&
        ((team === HOME && ball.vx < 0) || (team === AWAY && ball.vx > 0));
      if (shotComing) {
        // A fresh shot gets one fresh error and one fresh reach; the keeper then commits.
        if (!diveHot) {
          diveError = (random() - 0.5) * 52;
          diveSave = 18 + random() * 10;
          diveHot = true;
        }
        // Intercept where the ball will cross the line, off by the keeper's guess.
        const t = (gx - ball.x) / (ball.vx || 1);
        if (t > 0 && t < 0.7) {
          ty = clamp(ball.y + ball.vy * t + diveError, cy - GOAL.halfHeight - 10, cy + GOAL.halfHeight + 10);
          sprint = false;
        }
      } else if (ball.hot <= 0) {
        diveHot = false;
      }
      const dx = gx - player.x;
      const dy = ty - player.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: len > 6 ? dx / len : 0, y: len > 6 ? dy / len : 0, sprint };
    }

    if (iOwnIt) {
      // Dribble at the goal; shoot once in range, pass if crowded. A defender who wins the
      // ball deep clears it upfield instead of dribbling into trouble.
      const dGoal = dist(player.x, player.y, attackX, cy);
      const nearestFoe = nearestOpponent(player);
      const ownThird = dist(player.x, player.y, goalX, cy) < 380;
      if (player.role === 'DF' && ownThird) {
        const mate = bestPassTarget(player);
        if (mate) {
          passTo(player, mate.x, mate.y);
        } else {
          kick(player, player.team.attack * 520, (random() - 0.5) * 260, false);
        }
        return { x: 0, y: 0, sprint: false };
      }
      if (dGoal < 300 && player.shootCd <= 0) {
        shootAtGoal(player, SHOOT.power);
        return { x: 0, y: 0, sprint: false };
      }
      if (nearestFoe && player.settle <= 0 && dist(player.x, player.y, nearestFoe.x, nearestFoe.y) < 34) {
        const mate = bestPassTarget(player);
        if (mate) {
          passTo(player, mate.x, mate.y);
          return { x: 0, y: 0, sprint: false };
        }
      }
      const dx = attackX - player.x;
      const dy = cy + (player.y < cy ? -40 : 40) * 0.4 - player.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: dx / len, y: dy / len, sprint: dGoal > 420 };
    }

    if (ball.owner < 0) {
      // Loose ball: the closest outfield player of each team chases it.
      if (isClosestChaser(player)) {
        const dx = ball.x - player.x;
        const dy = ball.y - player.y;
        const len = Math.hypot(dx, dy) || 1;
        return { x: dx / len, y: dy / len, sprint: len > 130 };
      }
    } else if (!myTeamOwns) {
      // They have it: the closest player presses, the rest fall back goal-side.
      if (isClosestChaser(player)) {
        const dx = ballOwner.x - player.x;
        const dy = ballOwner.y - player.y;
        const len = Math.hypot(dx, dy) || 1;
        return { x: dx / len, y: dy / len, sprint: len > 110 };
      }
    } else {
      // We have it: push up in support, spread wide of the carrier.
      const home = formationHome(player);
      const dx = home.x - player.x;
      const dy = home.y - player.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: len > 10 ? dx / len : 0, y: len > 10 ? dy / len : 0, sprint: false };
    }

    // Default: hold a goal-side shape that shifts with the ball.
    const home = formationHome(player);
    const dx = home.x - player.x;
    const dy = home.y - player.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: len > 10 ? dx / len : 0, y: len > 10 ? dy / len : 0, sprint: false };
  }

  function formationHome(player) {
    const slot = FORMATION[player.role === 'GK' ? 0 : player.role === 'DF' ? (player.number % 2 === 0 ? 1 : 2) : player.role === 'MF' ? 3 : 4];
    const pos = slotPosition(player.team, slot, ball.x, ball.y);
    // When the other team has the ball, drop goal-side of the home spot.
    if (ball.owner >= 0 && players[ball.owner].team !== player.team) {
      const pull = player.role === 'DF' ? 0.35 : 0.2;
      pos.x += (ownGoalX(player.team) - pos.x) * pull;
    }
    return pos;
  }

  function nearestOpponent(player) {
    let best = null;
    let bestD = Infinity;
    for (const other of players) {
      if (other.team === player.team) continue;
      const d = dist(player.x, player.y, other.x, other.y);
      if (d < bestD) {
        bestD = d;
        best = other;
      }
    }
    return best;
  }

  function bestPassTarget(player) {
    let best = null;
    let bestScore = -Infinity;
    for (const mate of players) {
      if (mate.team !== player.team || mate === player) continue;
      const forward = (mate.x - player.x) * player.team.attack;
      const d = dist(player.x, player.y, mate.x, mate.y);
      if (d > PASS.maxRange) continue;
      const foe = nearestOpponent(mate);
      const space = foe ? dist(mate.x, mate.y, foe.x, foe.y) : 200;
      // Never pass to a marked mate: the pass would come straight back.
      if (space < 60) continue;
      const score = forward * 1.2 + space - d * 0.2;
      if (score > bestScore) {
        bestScore = score;
        best = mate;
      }
    }
    return best;
  }

  /** Is this player the closest outfield player of its team to the ball (or its carrier)? */
  function isClosestChaser(player) {
    const tx = ball.owner >= 0 ? players[ball.owner].x : ball.x;
    const ty = ball.owner >= 0 ? players[ball.owner].y : ball.y;
    const mine = dist(player.x, player.y, tx, ty);
    for (const mate of players) {
      if (mate.team !== player.team || mate === player || mate.role === 'GK') continue;
      if (dist(mate.x, mate.y, tx, ty) < mine - 4) return false;
    }
    return true;
  }

  /** Tackles: a defender who actually reaches the carrier — within a touch — wins the ball
   * loose. Both sides then get a short immunity so one touch cannot chain into a pinball
   * of tackles; the carrier gets a little longer, to dribble away with it. */
  function trySteals(dt) {
    if (ball.owner < 0) return 0;
    const carrier = players[ball.owner];
    if (carrier.stealCd > 0) return 0;
    for (const foe of players) {
      if (foe.team === carrier.team || foe.stealCd > 0) continue;
      const d = dist(foe.x, foe.y, carrier.x, carrier.y);
      if (d > PLAYER.radius + 2) continue;
      foe.stealCd = PLAYER.stealCooldown;
      carrier.stealCd = 1.2;
      ball.owner = -1;
      const angle = Math.atan2(carrier.y - foe.y, carrier.x - foe.x) + (random() - 0.5) * 1.2;
      ball.vx = Math.cos(angle) * 190;
      ball.vy = Math.sin(angle) * 190;
      spawnBurst(carrier.x, carrier.y, 8, ['#e2e8f0', '#94a3b8'], 120, 0.5, 80, 3);
      state.stats.steals += 1;
      return EVENT_STEAL;
    }
    return 0;
  }

  function stepBall(dt) {
    if (ball.owner >= 0) {
      const carrier = players[ball.owner];
      // The ball rides just ahead of its carrier, never past the goal line while owned:
      // a dribble into the net is not a goal.
      ball.x = clamp(
        carrier.x + carrier.face * 24,
        PITCH.x + BALL.radius,
        PITCH.x + PITCH.width - BALL.radius,
      );
      ball.y = clamp(carrier.y + 10, PITCH.y + BALL.radius, PITCH.y + PITCH.height - BALL.radius);
      ball.vx = carrier.vx;
      ball.vy = carrier.vy;
      return 0;
    }
    ball.vx *= Math.max(0, 1 - BALL.friction * dt);
    ball.vy *= Math.max(0, 1 - BALL.friction * dt);
    if (ball.hot > 0) ball.hot -= dt;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    const speed = Math.hypot(ball.vx, ball.vy);

    // Top and bottom walls always bounce.
    if (ball.y < PITCH.y + BALL.radius) {
      ball.y = PITCH.y + BALL.radius;
      ball.vy = Math.abs(ball.vy) * 0.55;
    } else if (ball.y > PITCH.y + PITCH.height - BALL.radius) {
      ball.y = PITCH.y + PITCH.height - BALL.radius;
      ball.vy = -Math.abs(ball.vy) * 0.55;
    }

    // Goal lines: a goal inside the mouth (any crossing of the line scores), a bounce off
    // the post, a bounce elsewhere. The net stops the ball a little behind the line.
    const cy = PITCH.y + PITCH.height / 2;
    const leftX = PITCH.x;
    const rightX = PITCH.x + PITCH.width;
    const pastLeft = ball.x < leftX;
    const pastRight = ball.x > rightX;
    if (pastLeft || pastRight) {
      const offCenter = Math.abs(ball.y - cy);
      const inMouth = offCenter < GOAL.halfHeight - BALL.radius * 0.4;
      if (inMouth) {
        if (pastLeft) return goalScored(AWAY);
        return goalScored(HOME);
      }
      if (offCenter < GOAL.halfHeight + GOAL.post + BALL.radius) {
        // Off the woodwork: bounce back with a little chaos.
        ball.vx = -ball.vx * 0.6;
        ball.vy += (random() - 0.5) * 120;
        ball.x = pastLeft ? leftX + BALL.radius : rightX - BALL.radius;
      } else {
        // Behind the goal, off the line: bounce back into play.
        ball.x = pastLeft ? leftX + BALL.radius : rightX - BALL.radius;
        ball.vx = pastLeft ? Math.abs(ball.vx) * 0.55 : -Math.abs(ball.vx) * 0.55;
      }
    }

    // A slow ball is trapped by the nearest player; a fast one is blocked by the keeper.
    let events = 0;
    for (const player of players) {
      const d = dist(player.x, player.y, ball.x, ball.y);
      if (d > PLAYER.radius + BALL.radius + 2) continue;
      if (speed < BALL.trapSpeed && ball.hot <= 0) {
        ball.owner = players.indexOf(player);
        ball.lastTouch = ball.owner;
        ball.vx = 0;
        ball.vy = 0;
        player.settle = 0.45;
        break;
      }
      if (player.role === 'GK') {
        if (d > diveSave) break; // Beaten: the ball flies on toward the goal.
        // The keeper parries a shot: the ball spills wide toward a flank, not back into the
        // goalmouth, and stays hot so nobody volleys the rebound straight back in.
        const cy = PITCH.y + PITCH.height / 2;
        const out = player.team === HOME ? 1 : -1;
        const flank = ball.y < cy ? -1 : 1;
        ball.vx = out * 380 + (random() - 0.5) * 80;
        ball.vy = flank * 320 + (random() - 0.5) * 80;
        ball.x = player.x + out * (PLAYER.radius + BALL.radius + 3);
        ball.y = player.y + flank * (PLAYER.radius + BALL.radius + 3);
        ball.hot = 1.0;
        spawnBurst(ball.x, ball.y, 10, ['#f5c518', '#ffffff', '#fde68a'], 200, 0.6, 200, 3);
        if (player.team === HOME) state.stats.savesHome += 1;
        else state.stats.savesAway += 1;
        events |= EVENT_SAVE;
        break;
      }
      // A field player in a fast ball's path takes the sting out of it.
      ball.vx *= 0.45;
      ball.vy *= 0.45;
    }
    return events;
  }

  function goalScored(team) {
    if (team === HOME) state.score.home += 1;
    else state.score.away += 1;
    state.scorer = {
      team,
      name: team === HOME ? 'Azure' : 'Crimson',
      scorer: ball.lastTouch >= 0 ? players[ball.lastTouch] : null,
    };
    state.phase = PHASE_GOAL;
    state.phaseT = GOAL_HOLD;
    ball.vx *= 0.25;
    ball.vy *= 0.25;
    // Confetti rains from the goal that was just scored in.
    const gx = team === HOME ? PITCH.x + PITCH.width : PITCH.x;
    spawnBurst(gx, PITCH.y + PITCH.height / 2, 60, ['#f5c518', team.color, '#ffffff', '#f8fafc'], 260, 1.6, 340, 4);
    return EVENT_GOAL;
  }

  /**
   * One fixed step. `control` steers the user player: {x, y, sprint, shoot, aim} where aim is a
   * field point or null (a mouse click shoots at that point). The caller decides what the
   * control is — live input in play, the autopilot for the title demo and the screenshot
   * scenes — so the user striker is never steered by two minds at once.
   */
  function step(dt, control) {
    let events = 0;
    // The confetti keeps falling whatever the phase: a goal celebration does not freeze.
    updateParticles(dt);
    if (state.phase === PHASE_KICKOFF) {
      // Teams hold their shape; the whistle to start comes from the timer, not the players.
      state.phaseT -= dt;
      if (state.phaseT <= 0) {
        state.phase = PHASE_PLAY;
        events |= EVENT_KICKOFF;
      }
      return events;
    }
    if (state.phase === PHASE_GOAL) {
      // The ball settles in the net while the banner holds, then the conceding team kicks off.
      ball.vx *= Math.max(0, 1 - 4 * dt);
      ball.vy *= Math.max(0, 1 - 4 * dt);
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      state.phaseT -= dt;
      if (state.phaseT <= 0) {
        const conceded = state.scorer.team === HOME ? AWAY : HOME;
        kickoff(conceded);
        events |= EVENT_KICKOFF;
      }
      return events;
    }
    if (state.phase === PHASE_OVER) return events;

    // PHASE_PLAY: the clock runs, and the whistle ends the match at full time.
    state.clock += dt;
    if (state.clock >= state.matchSeconds) {
      state.clock = state.matchSeconds;
      state.phase = PHASE_OVER;
      state.over = true;
      ball.owner = -1;
      return EVENT_OVER;
    }

    // Steer everyone. The user player takes the caller's control; the AI steers the other nine.
    for (const player of players) {
      if (player.isUser) {
        movePlayer(player, control.x, control.y, control.sprint, dt);
        if (ball.owner === players.indexOf(player) && player.shootCd <= 0) {
          if (control.shoot) {
            shootAtGoal(player, SHOOT.power);
          } else if (control.aim) {
            const dx = control.aim.x - player.x;
            const dy = control.aim.y - player.y;
            const len = Math.hypot(dx, dy) || 1;
            kick(player, (dx / len) * SHOOT.aimPower, (dy / len) * SHOOT.aimPower, true);
          }
        }
      } else {
        const steer = aiSteer(player);
        movePlayer(player, steer.x, steer.y, steer.sprint, dt);
      }
    }

    events |= trySteals(dt);
    events |= stepBall(dt);
    if (pendingShot) {
      events |= EVENT_SHOT;
      pendingShot = false;
    }
    return events;
  }

  reset();
  return { state, reset, step, kickoff };
}
