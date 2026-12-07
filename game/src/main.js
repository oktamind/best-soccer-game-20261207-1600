// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. The game
// moves between four screens: title, play, paused and full time.
//
// ?seed=N fixes the crowd, the AI jitter and the match. ?duration=N shortens the match (the
// default is two minutes). ?autopilot=1 lets the autopilot play the user striker too, for a
// demo. ?shot=start|play|goal|end (with &seed=N) stages that scene instead of running the loop,
// paints it twice and sets window.__shotReady for a screenshot.
import { BEST_KEY, MATCH_SECONDS, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_GOAL, EVENT_OVER, EVENT_SAVE, EVENT_SHOT } from './world.js';
import { ACTION_CONFIRM, ACTION_MUTE, ACTION_PAUSE, ACTION_SHOOT, createInput } from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { createAudio } from './audio.js';
import { autopilot, stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);
const durationParam = Number.parseInt(params.get('duration') ?? '', 10);
const matchSeconds = Number.isInteger(durationParam) && durationParam > 0 ? durationParam : MATCH_SECONDS;
const demo = params.get('autopilot') === '1';

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed), matchSeconds);
const renderer = createRenderer(canvas);
const audio = createAudio();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best result then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();

  // A read-only handle for play-testing: the live test reads the score, the clock and the
  // screen to prove a match really plays and really ends.
  window.__game = {
    state: world.state,
    screen() {
      return screen;
    },
  };

  // Screen readers (and anyone watching the page's text) hear the screen changes and each goal.
  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    audio.unlock();
    audio.click();
    input.takeClick();
    world.reset();
    accumulator = 0;
    screen = SCREEN_PLAY;
    announce('Playing. Azure versus Crimson, two minutes.');
  }

  function endGame() {
    screen = SCREEN_OVER;
    audio.whistle(true);
    const goals = world.state.score.home + world.state.score.away;
    if (goals > best) {
      best = goals;
      saveBest(best);
    }
    const result = world.state.score.home > world.state.score.away ? 'Azure win'
      : world.state.score.away > world.state.score.home ? 'Crimson win' : 'a draw';
    announce(`Full time. Azure ${world.state.score.home}, Crimson ${world.state.score.away}. ${result}.`);
  }

  // Returns true when the press started a (re)match, so the frame can keep that same press
  // from shooting on the first kickoff step.
  function handleActions(actions) {
    if (actions & ACTION_MUTE) {
      const muted = audio.toggleMute();
      announce(muted ? 'Sound off.' : 'Sound on.');
    }
    if (actions & (ACTION_CONFIRM | ACTION_SHOOT) && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) {
      startGame();
      return true;
    }
    if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      audio.click();
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      audio.click();
      announce('Playing.');
    }
    return false;
  }

  function controlFromInput(actions) {
    const move = input.move();
    const click = input.takeClick();
    return {
      x: move.x,
      y: move.y,
      sprint: input.sprint(),
      shoot: Boolean(actions & ACTION_SHOOT),
      aim: click ? renderer.toField(click.x, click.y) : null,
    };
  }

  function step(actions) {
    if (screen === SCREEN_TITLE) {
      // The title plays a demo match behind the panel; when it ends, kick off another.
      const events = world.step(STEP, autopilot(world.state));
      if (events & EVENT_OVER) world.reset();
      return;
    }
    const control = demo ? autopilot(world.state) : controlFromInput(actions);
    const events = world.step(STEP, control);
    if (events & EVENT_GOAL) {
      audio.cheer();
      const scorer = world.state.scorer;
      announce(`Goal! ${scorer ? scorer.team.name : ''} ${world.state.score.home} — ${world.state.score.away}.`);
    } else if (events & EVENT_SAVE) {
      audio.save();
    } else if (events & EVENT_SHOT) {
      audio.kick();
    }
    if (events & EVENT_OVER) endGame();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    const actions = input.takeActions();
    const started = handleActions(actions);
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      // The frame's actions belong to the first simulated step only, and a press that
      // started the match must not also shoot on the kickoff.
      let first = true;
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step(first ? (started ? actions & ~ACTION_SHOOT : actions) : 0);
        first = false;
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    const aim = input.pointer().seen ? renderer.toField(input.pointer().x, input.pointer().y) : null;
    renderer.draw(world.state, screen, best, { aim: screen === SCREEN_PLAY ? aim : null });
  }

  // Leaving the tab pauses a running game rather than letting the clock run unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Kickoff Kings. Press Space or click to start.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
