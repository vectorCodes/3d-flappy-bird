export interface InputActions {
  /** While false, the menu has the keyboard. */
  playing: () => boolean;
  tap: () => void;
  key: () => void;
  pause: () => void;
  togglePerf: () => void;
  toggleBlur: () => void;
  toggleSound: () => void;
}

/** One-button input: tap, click, Space or Up, plus a few shortcuts. */
export function bindInput(target: HTMLElement, on: InputActions): void {
  target.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    if (on.playing()) on.tap();
  });
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || !on.playing()) return;
    if (e.code === 'Space' || e.code === 'ArrowUp') {
      // A focused button that is still showing handles Space itself.
      if (e.code === 'Space' && e.target instanceof HTMLButtonElement && e.target.checkVisibility()) return;
      e.preventDefault();
      on.key();
    } else if (e.code === 'Escape' || e.code === 'KeyP') on.pause();
    else if (e.code === 'KeyF') on.togglePerf();
    else if (e.code === 'KeyB') on.toggleBlur();
    else if (e.code === 'KeyM') on.toggleSound();
  });
}
