import { recordScore } from '../core/best';
import type { Sim } from '../game/sim';
import { Banner } from './banner';

const el = (id: string) => document.getElementById(id)!;

export class Hud {
  private readonly score = el('score');
  private readonly panel = el('panel');
  private readonly title = el('title');
  private readonly hint = el('hint');
  private readonly gameOver = el('gameover');
  private readonly again = el('again');
  private readonly perf = el('perf');
  private readonly pause = el('pause');
  private readonly mute = el('mute');
  readonly banner = new Banner(el('banner'));
  private readonly pauseMenu = el('pause-menu');
  private shown = '';
  private frames = 0;
  private elapsed = 0;

  bind(on: { playAgain: () => void; menu: () => void; pause: () => void; toggleSound: () => void }): void {
    this.again.addEventListener('click', on.playAgain);
    // Let go of the button, so Space carries on instead of pressing it again.
    this.pause.addEventListener('click', () => { this.pause.blur(); on.pause(); });
    this.mute.addEventListener('click', () => { this.mute.blur(); on.toggleSound(); });
    for (const button of [this.pauseMenu, el('over-menu')]) button.addEventListener('click', on.menu);
  }

  /** The score hops when it goes up; milestones also get a short message under it. */
  scored(message: string | undefined): void {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!calm) this.score.firstElementChild!.animate(
      [{ transform: 'scale(1)' }, { transform: `scale(${message ? 1.45 : 1.18})`, offset: 0.3 }, { transform: 'scale(1)' }],
      { duration: message ? 420 : 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
    if (message) this.say(message);
  }

  /** A short message under the score. */
  say(message: string): void {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const cheer = el('cheer'), from = calm ? 'none' : 'translateY(14px) scale(0.9)';
    cheer.textContent = message;
    cheer.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: 'none', offset: 0.12 }, { opacity: 1, transform: 'none', offset: 0.8 }, { opacity: 0, transform: 'none' }], { duration: 1700, easing: 'ease-out' });
  }

  showSound(on: boolean): void {
    this.mute.dataset.icon = on ? 'sound' : 'muted';
    this.mute.setAttribute('aria-label', on ? 'Turn sound off' : 'Turn sound on');
  }

  /** Touches the DOM only when something changed. `finished` is true once the fall and splash have been seen. */
  update(sim: Sim, menuOpen: boolean, finished: boolean): void {
    const over = !menuOpen && sim.phase === 'dead' && finished;
    const key = `${sim.phase}:${sim.score}:${over}:${menuOpen}`;
    if (key === this.shown) return;
    this.shown = key;
    this.score.firstElementChild!.textContent = String(sim.score);
    this.score.lastElementChild!.textContent = sim.score === 1 ? 'pipe' : 'pipes';
    this.score.hidden = sim.phase === 'ready' || over || menuOpen;
    this.pause.hidden = sim.phase !== 'playing' || menuOpen;
    this.mute.hidden = menuOpen;
    this.panel.hidden = menuOpen || sim.phase === 'playing' || sim.phase === 'dead';
    this.pauseMenu.hidden = sim.phase !== 'paused';
    if (sim.phase === 'ready') this.message('Fly through the gaps', 'Tap, click or press Space to flap');
    if (sim.phase === 'paused') this.message('Paused', 'Tap or press Space to carry on');
    if (over) this.showGameOver(sim.score);
    else this.gameOver.hidden = true;
  }

  private showGameOver(score: number): void {
    const { best, isRecord } = recordScore(score);
    el('over-score').textContent = String(score);
    el('over-best').textContent = String(best);
    el('over-best-label').textContent = isRecord ? 'New best' : 'Best';
    el('over-best-box').classList.toggle('record', isRecord);
    this.gameOver.hidden = false;
    this.again.focus({ preventScroll: true });
  }

  fail(text: string): void {
    this.score.hidden = this.gameOver.hidden = this.pause.hidden = this.mute.hidden = true;
    this.panel.hidden = false;
    this.message('The game could not start', text);
  }

  showPerf(on: boolean): void { this.perf.hidden = !on; }

  /** Shows the average frame rate, twice a second. */
  recordFrame(ms: number): void {
    if (this.perf.hidden) return;
    this.frames++;
    this.elapsed += ms;
    if (this.elapsed < 500) return;
    this.perf.firstElementChild!.textContent = String(Math.round((this.frames * 1000) / this.elapsed));
    this.frames = this.elapsed = 0;
  }

  private message(title: string, hint: string): void {
    this.title.textContent = title;
    this.hint.textContent = hint;
  }
}
