// Drawing only: the world's state and the current screen in, pixels out. The 1280x720
// playfield is scaled to fit the window and centred; the margin around it is the stadium —
// stands, crowd and floodlights pre-rendered once per resize into an offscreen canvas, so a
// frame is one blit plus the pitch, the players and the HUD. Text that holds a number is
// rebuilt only when the number changes, so a frame allocates nothing.
import { FIELD, FONT, GOAL, HOME, AWAY, PALETTE, PITCH } from './config.js';
import { createRandom } from './random.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const PANEL = { width: 640, top: 150, line: 34, bottom: 76 };
const STRIPES = 10;

function cachedLabel(prefix) {
  let value = null;
  let text = '';
  return function label(next) {
    if (next !== value) {
      value = next;
      text = prefix + next;
    }
    return text;
  };
}

function clockText(seconds) {
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  let stands = null;

  const scoreHome = cachedLabel('');
  const scoreAway = cachedLabel('');
  const clockLabel = cachedLabel('');

  function renderStands() {
    const width = canvas.width;
    const height = canvas.height;
    stands = document.createElement('canvas');
    stands.width = width;
    stands.height = height;
    const ctx = stands.getContext('2d');
    ctx.fillStyle = PALETTE.stands;
    ctx.fillRect(0, 0, width, height);
    // Floodlight glow from the top corners.
    for (const cx of [width * 0.12, width * 0.88]) {
      const glow = ctx.createRadialGradient(cx, -height * 0.1, 10, cx, -height * 0.1, width * 0.55);
      glow.addColorStop(0, '#fef9c355');
      glow.addColorStop(1, '#fef9c300');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);
    }
    // The crowd: thousands of tiny dots, seeded so a resize draws the same crowd.
    const random = createRandom(20261207);
    const colors = [PALETTE.crowdA, PALETTE.crowdB, PALETTE.crowdC, '#f87171', '#38bdf8', '#f8fafc'];
    const dot = Math.max(2, Math.round(width / 640));
    for (let index = 0; index < Math.floor((width * height) / 260); index += 1) {
      ctx.fillStyle = colors[Math.floor(random() * colors.length)];
      ctx.globalAlpha = 0.35 + random() * 0.5;
      ctx.fillRect(random() * width, random() * height, dot, dot);
    }
    ctx.globalAlpha = 1;
    // Stand tiers: faint horizontal bands give the crowd its rows.
    ctx.fillStyle = PALETTE.standLine;
    for (let y = 0; y < height; y += Math.max(18, height / 24)) {
      ctx.fillRect(0, y, width, 2);
    }
  }

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    view.scale = Math.min(canvas.width / FIELD.width, canvas.height / FIELD.height);
    view.x = (canvas.width - FIELD.width * view.scale) / 2;
    view.y = (canvas.height - FIELD.height * view.scale) / 2;
    renderStands();
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align, weight = 700) {
    const key = `${weight}:${size}`;
    if (!fonts.has(key)) fonts.set(key, `${weight} ${size}px ${FONT}`);
    context.font = fonts.get(key);
    context.fillStyle = color;
    context.textAlign = align;
    context.fillText(value, x, y);
  }

  function drawGoals() {
    const cy = PITCH.y + PITCH.height / 2;
    const top = cy - GOAL.halfHeight;
    const bottom = cy + GOAL.halfHeight;
    for (const side of [0, 1]) {
      const lineX = side === 0 ? PITCH.x : PITCH.x + PITCH.width;
      const netX = side === 0 ? lineX - GOAL.depth : lineX;
      // Net: a pale box behind the line with a crosshatch.
      context.fillStyle = '#f8fafc22';
      context.fillRect(netX, top, GOAL.depth, GOAL.halfHeight * 2);
      context.strokeStyle = '#f8fafc55';
      context.lineWidth = 1;
      for (let gx = netX; gx <= netX + GOAL.depth; gx += 8) {
        context.beginPath();
        context.moveTo(gx, top);
        context.lineTo(gx, bottom);
        context.stroke();
      }
      for (let gy = top; gy <= bottom; gy += 8) {
        context.beginPath();
        context.moveTo(netX, gy);
        context.lineTo(netX + GOAL.depth, gy);
        context.stroke();
      }
      // Posts and crossbar, white and solid.
      context.fillStyle = '#ffffff';
      context.fillRect(lineX - 3, top - 3, 6, 6);
      context.fillRect(lineX - 3, bottom - 3, 6, 6);
    }
  }

  function drawPitch() {
    // Mowing stripes.
    const stripeW = PITCH.width / STRIPES;
    for (let index = 0; index < STRIPES; index += 1) {
      context.fillStyle = index % 2 === 0 ? PALETTE.pitchA : PALETTE.pitchB;
      context.fillRect(PITCH.x + index * stripeW, PITCH.y, stripeW + 1, PITCH.height);
    }
    // Advertising boards between the pitch and the stands. The top row stays clear: the
    // scoreboard owns that band, and board text under it reads as a collision.
    const boards = ['GOLDEN BOOT CUP', 'KICKOFF KINGS', 'MAKE.FUN', 'AZURE × CRIMSON'];
    context.textBaseline = 'middle';
    boards.forEach((board, index) => {
      const bx = PITCH.x + ((index + 0.5) / boards.length) * PITCH.width;
      text(board, bx, PITCH.y + PITCH.height + 22, 15, '#e2e8f0', 'center', 800);
    });
    // Chalk.
    context.strokeStyle = PALETTE.chalk;
    context.lineWidth = 3;
    context.strokeRect(PITCH.x, PITCH.y, PITCH.width, PITCH.height);
    context.beginPath();
    context.moveTo(PITCH.x + PITCH.width / 2, PITCH.y);
    context.lineTo(PITCH.x + PITCH.width / 2, PITCH.y + PITCH.height);
    context.stroke();
    const cx = PITCH.x + PITCH.width / 2;
    const cy = PITCH.y + PITCH.height / 2;
    context.beginPath();
    context.arc(cx, cy, 80, 0, Math.PI * 2);
    context.stroke();
    context.fillStyle = PALETTE.chalk;
    context.beginPath();
    context.arc(cx, cy, 4, 0, Math.PI * 2);
    context.fill();
    // Penalty and goal boxes, both ends.
    for (const side of [0, 1]) {
      const x0 = side === 0 ? PITCH.x : PITCH.x + PITCH.width;
      const dir = side === 0 ? 1 : -1;
      context.strokeRect(Math.min(x0, x0 + dir * 150), cy - 150, 150, 300);
      context.strokeRect(Math.min(x0, x0 + dir * 60), cy - 90, 60, 180);
      context.beginPath();
      context.arc(x0 + dir * 105, cy, 4, 0, Math.PI * 2);
      context.fill();
      // Corner arcs: a quarter circle in each corner, opening into the pitch.
      const corners = [
        { x: PITCH.x, y: PITCH.y, from: 0, to: Math.PI / 2 },
        { x: PITCH.x + PITCH.width, y: PITCH.y, from: Math.PI / 2, to: Math.PI },
        { x: PITCH.x + PITCH.width, y: PITCH.y + PITCH.height, from: Math.PI, to: (Math.PI * 3) / 2 },
        { x: PITCH.x, y: PITCH.y + PITCH.height, from: (Math.PI * 3) / 2, to: Math.PI * 2 },
      ];
      for (const corner of corners) {
        context.beginPath();
        context.arc(corner.x, corner.y, 14, corner.from, corner.to);
        context.stroke();
      }
    }
    drawGoals();
  }

  function drawPlayer(player, now) {
    const speed = Math.hypot(player.vx, player.vy);
    // A running player bobs; a standing one does not.
    const bob = speed > 60 ? Math.abs(Math.sin(now / 110 + player.x * 0.05)) * 2.5 : 0;
    const y = player.y - bob;
    const shadowY = player.y + 12;
    context.fillStyle = PALETTE.shadow;
    context.beginPath();
    context.ellipse(player.x, shadowY, 15, 5, 0, 0, Math.PI * 2);
    context.fill();
    // The user striker wears a pulsing gold ring and a marker.
    if (player.isUser) {
      const pulse = 3 + Math.sin(now / 240) * 1.5;
      context.strokeStyle = PALETTE.gold;
      context.lineWidth = 3;
      context.beginPath();
      context.arc(player.x, y, 22 + pulse, 0, Math.PI * 2);
      context.stroke();
      context.fillStyle = PALETTE.gold;
      context.beginPath();
      context.moveTo(player.x, y - 34);
      context.lineTo(player.x - 7, y - 44);
      context.lineTo(player.x + 7, y - 44);
      context.closePath();
      context.fill();
    }
    context.fillStyle = player.team.color;
    context.strokeStyle = player.team.dark;
    context.lineWidth = 2;
    context.beginPath();
    context.arc(player.x, y, 14, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    // Facing tick.
    context.strokeStyle = '#ffffffcc';
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(player.x, y);
    context.lineTo(player.x + player.face * 12, y);
    context.stroke();
    // Shirt number.
    context.textBaseline = 'middle';
    text(String(player.number), player.x, y + 1, 12, '#ffffff', 'center', 800);
  }

  function drawBall(ball) {
    context.fillStyle = PALETTE.shadow;
    context.beginPath();
    context.ellipse(ball.x, ball.y + 8, 10, 4, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#ffffff';
    context.strokeStyle = '#0f172a';
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(ball.x, ball.y, 9, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    // The classic pentagon patches.
    context.fillStyle = '#0f172a';
    context.beginPath();
    context.arc(ball.x, ball.y, 3, 0, Math.PI * 2);
    context.fill();
    for (let index = 0; index < 4; index += 1) {
      const angle = (index / 4) * Math.PI * 2 + 0.6;
      context.beginPath();
      context.arc(ball.x + Math.cos(angle) * 6.5, ball.y + Math.sin(angle) * 6.5, 1.8, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawScoreboard(state) {
    const cx = FIELD.width / 2;
    const panelW = 560;
    const panelH = 56;
    const x = cx - panelW / 2;
    const y = 12;
    context.fillStyle = PALETTE.board;
    context.strokeStyle = PALETTE.boardEdge;
    context.lineWidth = 2;
    context.beginPath();
    context.roundRect(x, y, panelW, panelH, 10);
    context.fill();
    context.stroke();
    context.textBaseline = 'middle';
    text('AZURE', x + 24, y + panelH / 2, 24, HOME.color, 'left', 800);
    text(scoreHome(state.score.home), cx - 58, y + panelH / 2, 30, PALETTE.text, 'center', 800);
    text('—', cx, y + panelH / 2, 24, PALETTE.muted, 'center', 800);
    text(scoreAway(state.score.away), cx + 58, y + panelH / 2, 30, PALETTE.text, 'center', 800);
    text('CRIMSON', x + panelW - 24, y + panelH / 2, 24, AWAY.color, 'right', 800);
    text(clockLabel(clockText(state.clock)), cx, y + panelH + 20, 20, PALETTE.text, 'center', 700);
    text('GOLDEN BOOT CUP · 2:00', cx, y + panelH + 44, 13, PALETTE.muted, 'center', 600);
  }

  function drawStamina(player) {
    if (!player) return;
    const x = 24;
    const y = FIELD.height - 34;
    const w = 190;
    const h = 12;
    context.fillStyle = '#0f172a';
    context.beginPath();
    context.roundRect(x - 8, y - 18, w + 16, h + 26, 8);
    context.fill();
    text('SPRINT', x, y - 4, 12, PALETTE.muted, 'left', 700);
    context.fillStyle = '#1e293b';
    context.beginPath();
    context.roundRect(x, y, w, h, 6);
    context.fill();
    context.fillStyle = player.stamina > 25 ? PALETTE.gold : '#ef4444';
    context.beginPath();
    context.roundRect(x, y, (w * player.stamina) / 100, h, 6);
    context.fill();
  }

  function drawHints() {
    context.textBaseline = 'alphabetic';
    text('WASD / arrows move · Shift sprint · Space shoot · Click aim & shoot · P pause · M mute', FIELD.width - 24, FIELD.height - 16, 14, PALETTE.muted, 'right', 600);
  }

  function drawAimMarker(aim, now) {
    if (!aim) return;
    const pulse = 2 + Math.sin(now / 160) * 1.5;
    context.strokeStyle = PALETTE.gold;
    context.lineWidth = 2;
    context.beginPath();
    context.arc(aim.x, aim.y, 12 + pulse, 0, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.moveTo(aim.x - 18, aim.y);
    context.lineTo(aim.x - 7, aim.y);
    context.moveTo(aim.x + 7, aim.y);
    context.lineTo(aim.x + 18, aim.y);
    context.moveTo(aim.x, aim.y - 18);
    context.lineTo(aim.x, aim.y - 7);
    context.moveTo(aim.x, aim.y + 7);
    context.lineTo(aim.x, aim.y + 18);
    context.stroke();
  }

  function drawPanel(title, lines, prompt) {
    const height = PANEL.top + lines.length * PANEL.line + PANEL.bottom;
    const x = (FIELD.width - PANEL.width) / 2;
    const y = (FIELD.height - height) / 2;
    context.fillStyle = PALETTE.panel;
    context.strokeStyle = PALETTE.gold;
    context.lineWidth = 2;
    context.beginPath();
    context.roundRect(x, y, PANEL.width, height, 16);
    context.fill();
    context.stroke();
    context.textBaseline = 'alphabetic';
    text(title, FIELD.width / 2, y + 78, 46, PALETTE.text, 'center', 800);
    for (let index = 0; index < lines.length; index += 1) {
      text(lines[index], FIELD.width / 2, y + PANEL.top + index * PANEL.line, 21, PALETTE.muted, 'center', 600);
    }
    text(prompt, FIELD.width / 2, y + height - 38, 23, PALETTE.gold, 'center', 700);
  }

  function drawGoalBanner(state) {
    const scorer = state.scorer;
    if (!scorer) return;
    const color = scorer.team === HOME ? HOME.color : AWAY.color;
    context.fillStyle = '#0f172add';
    context.fillRect(0, FIELD.height / 2 - 92, FIELD.width, 184);
    context.fillStyle = PALETTE.gold;
    context.fillRect(0, FIELD.height / 2 - 92, FIELD.width, 4);
    context.fillRect(0, FIELD.height / 2 + 88, FIELD.width, 4);
    context.textBaseline = 'alphabetic';
    text('GOAL!', FIELD.width / 2, FIELD.height / 2 + 8, 84, color, 'center', 800);
    const who = scorer.scorer ? `#${scorer.scorer.number} ${scorer.team.name}` : scorer.team.name;
    text(`${who} · ${state.score.home} — ${state.score.away}`, FIELD.width / 2, FIELD.height / 2 + 56, 26, PALETTE.text, 'center', 700);
  }

  function drawParticles(state) {
    for (const p of state.particles) {
      if (!p.active) continue;
      context.globalAlpha = Math.max(0, p.life / p.max);
      context.fillStyle = p.color;
      context.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    context.globalAlpha = 1;
  }

  /** Paint one frame: the stadium, the pitch, the players, then the HUD or a panel. */
  function draw(state, screen, best, extras = {}) {
    const now = performance.now();
    context.setTransform(1, 0, 0, 1, 0, 0);
    if (stands) context.drawImage(stands, 0, 0);
    else {
      context.fillStyle = PALETTE.backdrop;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    drawPitch();
    const players = state.players;
    for (let index = 0; index < players.length; index += 1) drawPlayer(players[index], now);
    drawBall(state.ball);
    if (screen === SCREEN_PLAY || screen === SCREEN_PAUSED) drawAimMarker(extras.aim, now);

    if (screen === SCREEN_TITLE) {
      drawScoreboard({ ...state, clock: 0, score: { home: 0, away: 0 } });
      const lines = [
        'You are #9 for Azure. Beat Crimson before the whistle.',
        'Dribble with WASD or the arrow keys. Shift to sprint.',
        'Space shoots at goal. Click anywhere to aim a shot there.',
        best > 0 ? `Best result: ${best}` : 'First derby under the lights — make it count.',
      ];
      drawPanel('KICKOFF KINGS', lines, 'Press Space or click to kick off');
      drawParticles(state);
      return;
    }
    drawScoreboard(state);
    if (screen === SCREEN_PLAY) {
      drawStamina(state.players.find((p) => p.isUser));
      drawHints();
      if (state.phase === 'goal') drawGoalBanner(state);
    } else if (screen === SCREEN_PAUSED) {
      drawPanel('Paused', ['The derby waits for you.'], 'Press P to resume');
    } else if (screen === SCREEN_OVER) {
      const winner = state.score.home > state.score.away ? 'AZURE WIN THE DERBY'
        : state.score.away > state.score.home ? 'CRIMSON WIN THE DERBY' : 'A DERBY DRAW';
      const lines = [
        winner,
        `Final score  Azure ${state.score.home} — ${state.score.away} Crimson`,
        `Shots  ${state.stats.shotsHome} — ${state.stats.shotsAway}   Saves  ${state.stats.savesHome} — ${state.stats.savesAway}   Steals  ${state.stats.steals}`,
        best > 0 ? `Best result: ${best}` : '',
      ];
      drawPanel('FULL TIME', lines, 'Press Space or click for a rematch');
    }
    // Particles ride on top of every panel: confetti falls over the GOAL banner, not under it.
    drawParticles(state);
  }

  /** Convert client (CSS pixel) coordinates to field coordinates. */
  function toField(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const ratio = canvas.width / rect.width;
    const px = (clientX - rect.left) * ratio;
    const py = (clientY - rect.top) * ratio;
    return { x: (px - view.x) / view.scale, y: (py - view.y) / view.scale };
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw, toField };
}
