import { ICONS, type Title } from './titles';

/** Milliseconds: letters bounce in one after another, wait, then the whole title collapses. */
const STAGGER = 32, BOUNCE = 480, STAY = 1150, COLLAPSE = 280, PAUSE = 150;

/**
 * Cartoon titles for new places, times of day and weather. They sit beside the flight path, never over it,
 * and take turns, so there is only ever one.
 */
export class Banner {
  private readonly waiting: Title[] = [];
  private timer = 0;

  constructor(private readonly root: HTMLElement) {}

  show(title: Title): void {
    this.waiting.push(title);
    if (!this.timer) this.next();
  }

  /** Takes everything away at once, for a crash or the end of the run. */
  clear(): void {
    clearTimeout(this.timer);
    this.timer = 0;
    this.waiting.length = 0;
    this.root.replaceChildren();
  }

  private next(): void {
    this.timer = 0;
    const title = this.waiting.shift();
    this.root.replaceChildren();
    if (!title) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const spoken = document.createElement('span');
    spoken.className = 'spoken';
    spoken.textContent = title.text;
    const art = document.createElement('div');
    art.className = 'title';
    art.setAttribute('aria-hidden', 'true');
    art.innerHTML = `<svg viewBox="-3 -3 70 70">${ICONS[title.icon]}</svg>`;
    let count = 0;
    const pop = (el: Element, tilt: number) => {
      if (calm) return;
      const rest = `rotate(${tilt}deg)`;
      el.animate([
        { transform: `translateY(60%) scale(0) ${rest}`, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' },
        { transform: `translateY(-16%) scale(1.22, 1.12) ${rest}`, offset: 0.5, easing: 'ease-in-out' },
        { transform: `translateY(4%) scale(0.94, 0.97) ${rest}`, offset: 0.76, easing: 'ease-in-out' },
        { transform: `none ${rest}`.replace('none ', '') },
      ], { duration: BOUNCE, delay: count * STAGGER, fill: 'backwards' });
    };
    pop(art.firstElementChild!, 0);
    for (const word of title.text.split(' ')) {
      const line = document.createElement('span');
      line.className = 'word';
      for (const letter of word) {
        const el = document.createElement('i');
        el.textContent = letter;
        el.style.color = title.colors[count % title.colors.length]!;
        const tilt = count % 2 ? 4 : -4;
        el.style.transform = `rotate(${tilt}deg)`;
        count++;
        pop(el, tilt);
        line.append(el);
      }
      art.append(line);
    }
    this.root.append(spoken, art);
    const shown = (calm ? 0 : count * STAGGER + BOUNCE) + STAY;
    art.animate(calm ? [{ opacity: 1 }, { opacity: 0 }] : [
      { transform: 'none', opacity: 1 },
      { transform: 'scale(1.08, 0.9)', opacity: 1, offset: 0.3 },
      { transform: 'scale(0.1)', opacity: 0 },
    ], { duration: COLLAPSE, delay: shown, easing: 'ease-in', fill: 'forwards' });
    this.timer = window.setTimeout(() => this.next(), shown + COLLAPSE + PAUSE);
  }
}
