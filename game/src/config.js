// Every tuning number and colour in one place. The playfield is a fixed 1280x720 logical
// area; the renderer scales it to the window, so no rule below depends on the screen size.
// The pitch sits inside it with room around for the stadium stands the renderer draws.

export const FIELD = { width: 1280, height: 720 };

/** The chalked pitch: x 70..1210, y 90..630. Centre spot (640, 360). */
export const PITCH = { x: 70, y: 90, width: 1140, height: 540 };

/** Goal mouth: centred on y 360, 140 tall; the net is 26 deep behind the line. */
export const GOAL = { halfHeight: 70, depth: 26, post: 5 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** A match lasts two minutes of play; the clock counts up and the whistle ends it. */
export const MATCH_SECONDS = 120;

/** Seconds the GOAL banner holds before the conceding team kicks off again. */
export const GOAL_HOLD = 2.2;

export const BALL = {
  radius: 9,
  /** Exponential damping per second on a loose ball. */
  friction: 0.55,
  maxSpeed: 950,
  /** A ball slower than this can be trapped by a field player. */
  trapSpeed: 430,
};

export const PLAYER = {
  radius: 14,
  walk: 255,
  sprint: 345,
  accel: 2600,
  /** Stamina 0..100: sprint drains, rest refills. */
  staminaDrain: 32,
  staminaRegen: 24,
  /** Seconds between steal attempts by the same player. */
  stealCooldown: 0.8,
};

export const SHOOT = {
  /** Shot speed from open play — fast enough that a keeper must guess, not just react. */
  power: 600,
  /** Aimed (mouse) shot speed. */
  aimPower: 640,
  /** AI shots vary this much around the far post. */
  aimJitter: 22,
};

export const PASS = { power: 430, maxRange: 520 };

/** The two teams. Home attacks to the right (+1), away to the left (-1). */
export const HOME = { name: 'AZURE', short: 'AZU', color: '#38bdf8', dark: '#075985', attack: 1 };
export const AWAY = { name: 'CRIMSON', short: 'CRI', color: '#f87171', dark: '#7f1d1d', attack: -1 };

/** Formation slots as fractions of the pitch from a team's own goal line: GK, DF, DF, MF, FW. */
export const FORMATION = [
  { role: 'GK', x: 0.04, y: 0.5 },
  { role: 'DF', x: 0.26, y: 0.22 },
  { role: 'DF', x: 0.26, y: 0.78 },
  { role: 'MF', x: 0.48, y: 0.32 },
  { role: 'FW', x: 0.72, y: 0.5 },
];

export const PALETTE = {
  backdrop: '#0a1120',
  stands: '#0d1526',
  standLine: '#1b2947',
  crowdA: '#cbd5e1',
  crowdB: '#64748b',
  crowdC: '#f59e0b',
  pitchA: '#1e8a46',
  pitchB: '#1a7a3d',
  chalk: '#f8fafc',
  chalkDim: '#e2e8f0',
  board: '#0f172a',
  boardEdge: '#38bdf8',
  gold: '#f5c518',
  text: '#f1f5f9',
  muted: '#94a3b8',
  panel: '#0f172acc',
  shadow: '#00000055',
};

/** System stack only: the game ships no font files and makes no network request. */
export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best result is kept between visits (this browser only). */
export const BEST_KEY = 'kickoff-kings.best';
