/** All gameplay tuning. Units are metres and seconds. */
export const CONFIG = {
  step: 1 / 120,
  startY: 6,
  waterY: 0,
  ceilingY: 14,

  birdRadius: 0.42,
  gravity: -23,
  flapVelocity: 7.6,
  maxFall: -13,

  pipeRadius: 1.05,
  lipRadius: 1.3,
  lipHeight: 0.8,
  firstPipe: 30,
  /** Enough to reach past the haze, so new pipes never pop into view. */
  pipesAhead: 16,

  /** Start and end values, blended over `rampPipes` pipes. */
  speed: [10.5, 14.5],
  gap: [4.2, 3.3],
  spacing: [14, 16],
  rampPipes: 70,
  /** After the ramp it keeps getting harder with every pipe, until these limits. */
  after: { speed: 0.025, gap: 0.005, maxSpeed: 19, minGap: 2.6 },

  gapMargin: 1.4,
  /** Vertical speed we assume a player can comfortably average between two gaps. */
  comfortableClimb: 2.4,
  knockback: 6,
  /** Ignore presses this long after a crash, so a panic tap doesn't skip the result. */
  restartDelay: 0.55,

  /** A ride between two places: the wind pulls the bird in, and nobody can crash until it lets go. */
  tunnel: {
    /** Seconds of flying before the first one, early enough for beginners to see it, and between the rest. */
    first: 20, every: 35,
    /** Metres past the last pipe before the wind takes over. */
    clear: 2.5,
    /** Seconds: being pulled in, inside, gliding out if nobody taps, and from there to the next pipe. */
    pull: 1.9, seconds: 5, glide: 2, warning: 1.25,
    /** Seconds after the way out in which taps still only spin, so a stray one doesn't end the glide. */
    grace: 0.3,
    /** Height of its middle, and its radius inside. */
    y: 3.8, radius: 4.9,
  },
} as const;
