import { Sound } from './audio/sound';
import { Company } from './play/cast';
import { BEATS, JOURNEYS, journeyOf, type BeatId, type JourneyId } from './play/beats';
import { Game, type At } from './play/game';
import { InputReader } from './play/input';
import { cheaper, FrameGuard, loadSettings, playLog, readResume, resumeKey, saveSettings, saveStore } from './play/settings';
import { Stage } from './render/stage';
import { startRecorder } from './review/recorder';
import { forgetEvening } from './stories/activities';
import { STORY } from './story/text';
import { Hud } from './ui/hud';
import { TitleCards } from './ui/title-cards';
import { Kit } from './world/kit';

const el = (id: string): HTMLElement => document.getElementById(id)!;

/** Set before a reload that should go straight back into a chapter. */
const RESUME = 'echo.resume';

const QUALITY_NAMES = { low: 'Fast', medium: 'Balanced', high: 'Best' } as const;

/** A plain message with one way forward, instead of a black screen. */
function fail(title: string, text: string, resume: At | null): void {
  for (const s of document.querySelectorAll<HTMLElement>('.screen')) { s.classList.remove('on'); s.inert = true; }
  el('fade').classList.remove('on');
  el('error-title').textContent = title;
  el('error-text').textContent = text;
  const screen = el('error');
  screen.classList.add('on');
  screen.inert = false;
  el('retry').onclick = () => {
    try { if (resume !== null) sessionStorage.setItem(RESUME, resumeKey(resume)); } catch { /* reload to the title instead */ }
    location.reload();
  };
  el('retry').focus();
}

function hasWebGL2(): boolean {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

async function boot(): Promise<void> {
  if (!hasWebGL2()) {
    fail('Echo needs WebGL 2', 'This browser or device cannot draw the game. An up-to-date Chrome, Edge, Firefox or Safari will, and turning on graphics acceleration in the browser settings may help.', null);
    return;
  }
  const settings = loadSettings();
  const saves = saveStore();
  const hud = new Hud();
  hud.show('loading');
  hud.loading('Echo', '', 0.02);
  hud.fade(false);
  const stage = new Stage(el('game'));
  stage.quality = settings.quality;
  const sound = new Sound();
  const stick = el('stick');
  const input = new InputReader(stage.renderer.domElement, { base: stick, knob: stick.querySelector('b')! });
  const cast = await Company.load('assets/people/');
  const kit = new Kit('assets/');
  // Developers can look at one system on its own: ?lab=<name> runs src/labs/<name>.ts in place of the game.
  const lab = import.meta.env.DEV ? new URLSearchParams(location.search).get('lab') : null;
  if (lab) {
    const { runLab } = await import('./open/lab');
    const page = await runLab(lab, { stage, kit, cast, input });
    // Only the picture: no menus, no journal button over what is being looked at.
    for (const id of ['loading', 'hud', 'stick']) el(id).hidden = true;
    el('fade').classList.remove('on');
    Object.assign(window, { lab: page, ready: true });
    return;
  }
  const game = new Game(stage, hud, input, sound, kit, cast, settings, saves);
  // Local play recording for review: on in dev builds, opt-in elsewhere (src/review/recorder.ts).
  let recorder = startRecorder(game);
  let broken = false;
  game.onFail = (e, at) => {
    console.error(e);
    broken = true;
    fail('Part of this chapter did not load', 'The connection may have dropped. Your progress is kept; try again to load it once more.', at);
  };
  // Moving between places that cannot both live in one page goes through a reload (see SWITCH).
  game.onReload = (at) => {
    broken = true;
    try { if (at) sessionStorage.setItem(RESUME, resumeKey(at)); } catch { /* the title is shown instead */ }
    location.reload();
  };

  // The browser may take the graphics card back, for example after a driver update or when memory runs out.
  stage.renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    broken = true;
    game.setPaused(false);
    sound.pause(true);
    fail('The picture stopped', 'The graphics card was taken away from the game. Your progress is kept; try again to carry on from the start of this chapter.', game.playable ? { journey: game.journey.id, index: game.index } : null);
  });

  const apply = (): void => {
    sound.setVolume(settings.volume);
    input.sensitivity = settings.sensitivity;
    input.invertY = settings.invertY;
    document.body.classList.toggle('large', settings.largeText);
    document.body.classList.toggle('still', settings.reduceMotion);
    if (stage.quality !== settings.quality) { stage.setQuality(settings.quality); guard.reset(); }
    saveSettings(settings);
    // The play log starts and stops with its switch.
    if (chosen !== playLog()) { chosen = playLog(); recorder?.stop(); recorder = chosen ? startRecorder(game) : null; }
  };
  let chosen = playLog();
  const guard = new FrameGuard();
  hud.bindSettings(settings, apply);
  apply();
  for (const type of ['pointerdown', 'keydown', 'touchend'] as const) addEventListener(type, () => sound.unlock(), { once: true });

  // Menu buttons only work on their own screen, so a second click during a fade does nothing.
  const on = (id: string): boolean => el(id).classList.contains('on');
  const ready = (): boolean => on('title') && game.mode === 'title';
  const afresh = (journey: JourneyId): void => {
    saves.reset(journey);
    game.forget(journey);
    // What Noor has in her pockets lives in Harbor's stories.
    if (journey === 'harbor') forgetEvening();
  };
  const begin = (journey: JourneyId): void => { if (!ready()) return; afresh(journey); void game.start(0, journey); };
  const resume = (journey: JourneyId): void => { if (ready()) void game.start(saves.get(journey).chapter, journey); };
  const cards = new TitleCards(el('journeys'), { begin, resume });
  // The cards open on the journey behind them: the one played last (start() notes it).
  const offerContinue = (): void => cards.update((id) => saves.get(id), saves.last());
  const home = (): void => {
    hud.fade(true);
    offerContinue();
    void game.title().then(offerContinue);
    // The newest picture becomes the card's, once it is made small.
    void game.keepCard().then(offerContinue);
  };
  el('begin').onclick = () => begin('harbor');
  el('continue').onclick = () => resume('harbor');
  el('resume').onclick = () => game.setPaused(false);
  el('menu').onclick = () => game.setPaused(true);
  el('journal-open').onclick = () => input.onAction('journal');
  el('horn').onclick = () => input.onAction('keep');
  hud.watch(game);
  el('restart').onclick = () => { if (!game.paused) return; game.setPaused(false); game.restart(); };
  el('quit').onclick = () => { if (!game.paused) return; game.setPaused(false); home(); };
  el('again').onclick = () => { if (!on('ending') || game.mode !== 'ending') return; afresh(game.journey.id); void game.start(0); };
  el('home').onclick = () => { if (on('ending') && game.mode === 'ending') home(); };
  document.addEventListener('visibilitychange', () => {
    // Sound stops with the tab; the menu waits for the player when they come back.
    sound.pause(document.hidden || game.paused);
    guard.reset();
    if (document.hidden && game.playable && !game.paused && !navigator.webdriver) game.setPaused(true);
  });
  addEventListener('resize', () => guard.reset());

  let last = performance.now();
  const frame = (now: number): void => {
    const real = (now - last) / 1000;
    last = now;
    // A long gap (a hidden tab, a stall) moves the game on by one short step, never a jump.
    const dt = Math.min(real, 1 / 15);
    if (!broken) {
      input.poll(dt);
      if (!manual) game.frame(dt);
      watch(real);
    }
    requestAnimationFrame(frame);
  };

  /** Step the picture down when the real frame rate stays low, unless the player chose it. */
  const watch = (real: number): void => {
    if (manual || settings.qualityChosen || game.paused || document.hidden || (game.mode !== 'free' && game.mode !== 'busy' && game.mode !== 'drive')) { guard.reset(); return; }
    if (!guard.tick(real)) return;
    const q = cheaper(settings.quality);
    if (!q) return;
    settings.quality = q;
    hud.syncSettings(settings);
    apply();
    hud.notice(`Picture set to ${QUALITY_NAMES[q]} to keep it smooth. You can change it in the pause menu.`);
  };

  // Automated play-tests step time themselves so results do not depend on speed.
  let manual = false;
  Object.assign(window, {
    game, BEATS, JOURNEYS,
    stepGame: async (frames: number, dt = 1 / 60, draw = false) => {
      manual = true;
      const render = stage.render;
      if (!draw) stage.render = () => {};
      for (let i = 0; i < frames; i++) { game.frame(dt); for (let k = 0; k < 8; k++) await Promise.resolve(); }
      stage.render = render;
      if (!draw) stage.render(dt);
    },
  });
  // For the tools that prove a place can be left and come back to (tools/memory-check.mjs).
  if (import.meta.env.DEV) {
    Object.assign(window, {
      Echo: {
        settle: (frames: number, dt: number) => { manual = true; return game.settle(frames, dt); },
        memory: () => game.memory(),
        fingerprint: () => kit.fingerprint(),
      },
    });
  }
  offerContinue();
  let back: At | null = null;
  try {
    back = readResume(sessionStorage.getItem(RESUME));
    sessionStorage.removeItem(RESUME);
  } catch { /* no session storage: start at the title */ }
  // Developers can open any stretch of any journey directly: ?beat=cafe, ?beat=siwa-night
  const asked = new URLSearchParams(location.search).get('beat');
  const deep = asked && Object.hasOwn(STORY, asked) ? journeyOf(asked as BeatId) : null;
  if (import.meta.env.DEV && deep) await game.start(deep.beats.findIndex((b) => b.id === asked), deep.id);
  else if (back) await game.start(back.index, back.journey);
  else await game.title();
  offerContinue();
  requestAnimationFrame(frame);
  (window as { ready?: boolean }).ready = true;
}

boot().catch((e: unknown) => {
  console.error(e);
  fail('Echo could not start', 'Something it needs did not load, or this device ran out of graphics memory. Check the connection and try again.', null);
});
