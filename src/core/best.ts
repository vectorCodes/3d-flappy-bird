const KEY = 'best-score';

/** Best score on this device. Storage can be blocked, in which case it lasts for the visit. */
let best = 0;
try { best = Number(localStorage.getItem(KEY)) || 0; } catch { /* storage blocked */ }

export const bestScore = (): number => best;

export function resetBest(): void {
  best = 0;
  try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
}

/** Records a finished run and reports whether it set a new best. */
export function recordScore(score: number): { best: number; isRecord: boolean } {
  const isRecord = score > best;
  if (isRecord) {
    best = score;
    try { localStorage.setItem(KEY, String(best)); } catch { /* storage blocked */ }
  }
  return { best, isRecord };
}
