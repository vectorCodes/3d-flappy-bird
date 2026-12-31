import '@fontsource-variable/fredoka';
import './ui/style.css';
import { sound } from './audio';
import { bindInput } from './core/input';
import { FixedStep } from './core/loop';
import { loadSettings, saveSettings } from './core/settings';
import { CONFIG } from './game/config';
import { tunnelAt, tunnelsBefore } from './game/course';
import { Sim } from './game/sim';
import { loadAssets } from './render/assets';
import { View } from './render/view';
import { Hud } from './ui/hud';
import { Menu } from './ui/menu';
import { dayTitle, PLACE_TITLES } from './ui/titles';
import { placeOf } from './world/places';
import { partOfDay } from './world/weather';

/** Seconds to see it splash, pop up and shake itself before the result appears, and the longest that may take after a crash. */
const SPLASH_TIME = 2, FALL_TIME = 3;
const CHEERS: Record<number, string> = { 10: 'Nice flying!', 25: 'Soaring!', 50: 'Sky high!', 100: 'Unstoppable!' };
const cheerFor = (score: number) => CHEERS[score] ?? (score > 100 && score % 50 === 0 ? `${score} and still going!` : undefined);

const newSeed = () => Math.floor(Math.random() * 2 ** 32);
const matches = (query: string) => window.matchMedia(query).matches;

async function start(): Promise<void> {
  const hud = new Hud();
  try {
    const sim = new Sim(newSeed());
    const view = new View(document.getElementById('stage')!, sim.seed, await loadAssets());
    const loop = new FixedStep(CONFIG.step);
    await view.renderer.init();

    // Phones and browsers without WebGPU start on Medium.
    const settings = loadSettings({
      quality: view.backend === 'WebGPU' && !matches('(pointer: coarse)') ? 'high' : 'medium',
      motionBlur: !matches('(prefers-reduced-motion: reduce)'),
      sound: true,
      timeOfDay: 'cycle',
      showFps: import.meta.env.DEV,
      bird: 'chick',
    });
    const apply = () => { view.apply(settings); hud.showPerf(settings.showFps); hud.showSound(settings.sound); sound.setOn(settings.sound); };
    apply();
    await view.init(sim);
    view.reset(sim.seed);
    sound.prepare();

    /** What this run has already shown. `splashed` is when the bird reached the river, in seconds after the crash. */
    const fresh = () => ({ score: 0, crashed: false, splashed: Infinity, gasped: false, visit: -1, part: -1, pulled: -1, spinHint: -1 });
    let seen = fresh();
    const restart = () => { sim.reset(newSeed()); view.reset(sim.seed); hud.banner.clear(); seen = fresh(); };
    const press = () => {
      const { spins } = sim;
      if (sim.press()) { restart(); return; }
      sound.wake();
      if (sim.phase === 'playing') sound.play(sim.spins > spins ? 'spin' : 'flap');
    };
    const pause = () => { sim.pause(); sound.sleep(); };
    const changed = () => { saveSettings(settings); apply(); };
    const menu = new Menu(settings, changed, () => {
      menu.close();
      if (sim.phase === 'paused') press();
    });
    const openMenu = () => {
      if (sim.phase === 'dead') restart();
      sound.sleep();
      menu.open(sim.phase === 'paused' ? 'Resume' : 'Start Game');
    };
    const toggle = (key: 'motionBlur' | 'showFps' | 'sound') => { settings[key] = !settings[key]; menu.refresh(); changed(); };

    hud.bind({ playAgain: press, menu: openMenu, pause, toggleSound: () => toggle('sound') });
    bindInput(document.getElementById('stage')!, {
      playing: () => !menu.isOpen,
      // After a crash, only a button or key moves on, so a panicked tap can't dismiss the result.
      tap: () => { if (sim.phase !== 'dead') press(); },
      key: press,
      pause: () => { if (sim.phase === 'paused') press(); else pause(); },
      togglePerf: () => toggle('showFps'),
      toggleBlur: () => toggle('motionBlur'),
      toggleSound: () => toggle('sound'),
    });
    window.addEventListener('blur', pause);
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

    if (import.meta.env.DEV) Object.assign(window, { __game: { sim, view, menu, sound, hud } });

    /** Titles, sounds and bursts for whatever just happened. None of it touches the flight. */
    const react = () => {
      if (sim.phase === 'playing') {
        // The new place is announced as the bird bursts out of the tunnel, not while it is still hidden.
        const visit = tunnelsBefore(sim.s), part = partOfDay(view.lighting.time), { kind } = placeOf(visit);
        if (visit !== seen.visit) {
          if (seen.visit >= 0) { sound.play('burst'); view.celebrate('milestone', sim.speed); hud.say('Tap to fly!'); }
          seen.visit = visit;
          hud.banner.show(PLACE_TITLES[kind]);
        }
        if (sim.guided && seen.pulled !== sim.rides) { seen.pulled = sim.rides; sound.play('pull'); }
        if (sim.guided && seen.spinHint !== sim.rides && sim.s > tunnelAt(sim.rides).mouth) { seen.spinHint = sim.rides; hud.say('Tap to spin!'); }
        if (part !== seen.part) { seen.part = part; hud.banner.show(dayTitle(part, view.weather.plan[part]!, kind)); }
      }
      if (sim.score > seen.score) {
        seen.score = sim.score;
        const cheer = cheerFor(sim.score), what = cheer ? 'milestone' : 'pass';
        hud.scored(cheer);
        sound.play(what, sim.score);
        view.celebrate(what, sim.speed);
      }
      if (sim.phase !== 'dead') return;
      const inWater = sim.y <= CONFIG.waterY + CONFIG.birdRadius;
      if (!seen.crashed) {
        seen.crashed = true;
        hud.banner.clear();
        if (!inWater) { sound.play('crash'); view.celebrate('crash', 0); }
      }
      if (inWater && seen.splashed === Infinity) { seen.splashed = sim.sinceDeath; sound.play('splash'); view.celebrate('splash', 0); }
      if (view.surfaced && !seen.gasped) { seen.gasped = true; sound.play('surface'); }
    };

    menu.open();
    let last = performance.now();
    view.renderer.setAnimationLoop((now: number) => {
      const ms = Math.max(now - last, 0);
      last = now;
      const alpha = loop.advance(ms / 1000, () => sim.step());
      view.pace(ms);
      view.render(sim, alpha, Math.min(ms / 1000, 0.1), menu.isOpen);
      react();
      sound.update(view.lighting.night, sim.phase === 'playing' ? sim.speed / CONFIG.speed[1] : 0, view.shelter, view.inside, sim.guided && sim.phase === 'playing');
      hud.update(sim, menu.isOpen, sim.sinceDeath >= Math.min(seen.splashed + SPLASH_TIME, FALL_TIME));
      hud.recordFrame(ms);
    });
  } catch (error) {
    console.error(error);
    hud.fail('Try a recent version of Chrome, Edge or Safari with graphics acceleration turned on.');
  }
}

void start();
