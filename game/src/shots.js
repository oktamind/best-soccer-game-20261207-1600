// The screenshot scenes behind ?shot=start|play|goal|end. Each one plays the real rules
// forward from a fresh world for a fixed number of steps, steered by an autopilot that plays
// the user striker the way a decent player would — chase the ball, dribble at goal, shoot in
// range — so the frame is what a real game looks like and the same seed always gives the same
// frame. The goal scene simmers until somebody scores; the end scene plays a whole match.
import { FIELD, PITCH, STEP } from './config.js';
import { EVENT_GOAL, EVENT_OVER } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 6;
const PLAY_SECONDS = 42;
const END_LIMIT_SECONDS = 600;
const GOAL_LIMIT_SECONDS = 240;

/** Steer the user striker: chase the ball, dribble at goal, shoot in range. */
export function autopilot(state) {
  const user = state.players.find((p) => p.isUser);
  const ball = state.ball;
  const carrier = ball.owner >= 0 ? state.players[ball.owner] : null;
  const goalX = PITCH.x + PITCH.width;
  const cy = PITCH.y + PITCH.height / 2;
  if (carrier === user) {
    const dGoal = Math.hypot(goalX - user.x, cy - user.y);
    if (dGoal < 300) return { x: 0, y: 0, sprint: false, shoot: true, aim: null };
    const dx = goalX - user.x;
    const dy = cy - user.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len, sprint: dGoal > 420, shoot: false, aim: null };
  }
  const tx = carrier ? carrier.x : ball.x;
  const ty = carrier ? carrier.y : ball.y;
  const dx = tx - user.x;
  const dy = ty - user.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len, sprint: len > 120, shoot: false, aim: null };
}

/**
 * Set `world` to the named scene (start, play, goal or end; any other name is start) and
 * return the screen to draw over it and the best score to show.
 */
export function stageShot(name, world) {
  world.reset();
  if (name !== 'play' && name !== 'goal' && name !== 'end') {
    for (let index = 0; index < START_SECONDS / STEP; index += 1) {
      world.step(STEP, autopilot(world.state));
    }
    return { screen: SCREEN_TITLE, best: 0 };
  }
  if (name === 'play') {
    for (let index = 0; index < PLAY_SECONDS / STEP; index += 1) {
      const events = world.step(STEP, autopilot(world.state));
      if (events & EVENT_OVER) break;
    }
    return { screen: SCREEN_PLAY, best: world.state.score.home + world.state.score.away };
  }
  if (name === 'goal') {
    for (let index = 0; index < GOAL_LIMIT_SECONDS / STEP; index += 1) {
      const events = world.step(STEP, autopilot(world.state));
      if (events & EVENT_GOAL) break;
      if (events & EVENT_OVER) break;
    }
    // If nobody scored in the limit, fall back to a lively play frame instead of an empty one.
    if (world.state.phase !== 'goal') {
      return { screen: SCREEN_PLAY, best: world.state.score.home + world.state.score.away };
    }
    // Let the confetti spread for half a second while the banner still holds.
    for (let index = 0; index < 30; index += 1) world.step(STEP, autopilot(world.state));
    return { screen: SCREEN_PLAY, best: world.state.score.home + world.state.score.away };
  }
  for (let index = 0; index < END_LIMIT_SECONDS / STEP; index += 1) {
    const events = world.step(STEP, autopilot(world.state));
    if (events & EVENT_OVER) break;
  }
  return { screen: SCREEN_OVER, best: world.state.score.home + world.state.score.away };
}
