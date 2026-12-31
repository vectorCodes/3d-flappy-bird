import { bestScore, resetBest } from '../core/best';
import { BIRD_KINDS, type BirdKind } from '../core/birds';
import type { Settings } from '../core/settings';
import { FACES } from './faces';

const el = (id: string) => document.getElementById(id)!;
const NAMES: Record<BirdKind, string> = { chick: 'Chick', crow: 'Crow', pip: 'Pip' };
const NOTES = {
  low: 'Smoothest. Less grass, no glow or light shafts.',
  medium: 'Balanced. Some grass and softer shadows.',
  high: 'Best looking. Full grass, sharp shadows, glow and light shafts.',
};

/** The main menu and its pages. Buttons marked `data-set` change a setting; `data-open` moves between pages. */
export class Menu {
  private readonly root = el('menu');
  private readonly start = el('start');
  private readonly reset = el('reset-best');
  private confirming = false;

  constructor(private readonly settings: Settings, private readonly onChange: () => void, onStart: () => void) {
    el('birds').innerHTML = BIRD_KINDS.map((kind) => `<button type="button" data-set="bird" data-value="${kind}"><svg viewBox="0 0 64 64" aria-hidden="true">${FACES[kind]}</svg>${NAMES[kind]}</button>`).join('');
    this.start.addEventListener('click', onStart);
    this.root.addEventListener('click', (e) => {
      const button = (e.target as Element).closest('button');
      if (!button) return;
      const { open, set, value } = button.dataset;
      if (button === this.reset) this.resetBest();
      else if (open) this.page(open);
      else if (set) this.choose(set as keyof Settings, value!);
    });
    // On the window, so keys still work after a click outside the menu.
    window.addEventListener('keydown', (e) => { if (this.isOpen) this.navigate(e); });
    this.refresh();
  }

  get isOpen(): boolean { return !this.root.hidden; }

  open(startLabel = 'Start Game'): void {
    this.start.textContent = startLabel;
    this.root.hidden = false;
    this.page('main');
  }

  close(): void { this.root.hidden = true; }

  /** Marks the current choices; call after a setting changes elsewhere. */
  refresh(): void {
    el('birds').style.setProperty('--at', String(BIRD_KINDS.indexOf(this.settings.bird)));
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-set]')) {
      b.setAttribute('aria-pressed', String(String(this.settings[b.dataset.set as keyof Settings]) === b.dataset.value));
    }
    el('quality-note').textContent = NOTES[this.settings.quality];
    const best = bestScore();
    el('menu-best').textContent = best ? `Best score: ${best}` : 'How far can you fly?';
    this.confirming = false;
    this.reset.textContent = best ? 'Reset Best Score' : 'No best score yet';
    (this.reset as HTMLButtonElement).disabled = !best;
  }

  private page(name: string): void {
    const from = this.root.querySelector<HTMLElement>('.page:not([hidden])')?.dataset.page;
    this.refresh();
    for (const p of this.root.querySelectorAll<HTMLElement>('.page')) p.hidden = p.dataset.page !== name;
    this.root.scrollTop = 0;
    const page = this.root.querySelector<HTMLElement>(`.page[data-page="${name}"]`)!;
    // Coming back lands on the button that opened the page; otherwise the menu is ready to start.
    const target = (name === 'main' && (page.querySelector<HTMLElement>(`[data-open="${from}"]`) ?? this.start))
      || page.querySelector<HTMLElement>('[aria-pressed="true"]') || page.querySelector<HTMLElement>('button');
    target?.focus({ preventScroll: true });
  }

  private choose(key: keyof Settings, value: string): void {
    Object.assign(this.settings, { [key]: value === 'true' ? true : value === 'false' ? false : value });
    this.refresh();
    this.onChange();
  }

  private resetBest(): void {
    if (!this.confirming) {
      this.confirming = true;
      this.reset.textContent = 'Tap again to reset';
      return;
    }
    resetBest();
    this.refresh();
    this.root.querySelector<HTMLElement>('.page:not([hidden]) .back')?.focus();
  }

  private navigate(e: KeyboardEvent): void {
    if (e.code === 'Escape') {
      if (this.root.querySelector<HTMLElement>('.page[data-page="main"]')!.hidden) this.page('main');
      return;
    }
    const side = { ArrowRight: 1, ArrowLeft: -1 }[e.code];
    if (side && !this.root.querySelector<HTMLElement>('.page[data-page="main"]')!.hidden) {
      e.preventDefault();
      this.choose('bird', BIRD_KINDS[(BIRD_KINDS.indexOf(this.settings.bird) + side + BIRD_KINDS.length) % BIRD_KINDS.length]!);
      return;
    }
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.code];
    if (!step) return;
    e.preventDefault();
    const buttons = [...this.root.querySelectorAll<HTMLButtonElement>('.page:not([hidden]) button:not(:disabled)')];
    const now = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[now < 0 ? 0 : (now + step + buttons.length) % buttons.length]?.focus();
  }
}
