/**
 * Every sound in the game, made from noise and sine waves as it plays, so there are no recordings to ship.
 * Sounds take the context they play in, which lets a test render them offline.
 */
type Ctx = BaseAudioContext;
const LOUDNESS = 0.8;
const between = (a: number, b: number) => a + Math.random() * (b - a);

/** A gain that jumps up and fades away. */
function envelope(ctx: Ctx, out: AudioNode, at: number, attack: number, length: number, level: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(level, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + length);
  g.connect(out);
  return g;
}

function tone(ctx: Ctx, out: AudioNode, at: number, length: number, level: number, from: number, to = from, type: OscillatorType = 'sine', attack = 0.006): void {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, at);
  if (to !== from) o.frequency.exponentialRampToValueAtTime(to, at + length);
  o.connect(envelope(ctx, out, at, attack, length, level));
  o.start(at);
  o.stop(at + length + 0.02);
}

const noises = new WeakMap<Ctx, AudioBuffer>();
function noiseBuffer(ctx: Ctx): AudioBuffer {
  let buffer = noises.get(ctx);
  if (!buffer) {
    const length = ctx.sampleRate * 4, blend = ctx.sampleRate / 2;
    buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const raw = Float32Array.from({ length: length + blend }, () => Math.random() * 2 - 1);
    const data = buffer.getChannelData(0);
    data.set(raw.subarray(0, length));
    // Cross-fade the end into the start, so the loop has no click.
    for (let i = 0; i < blend; i++) data[i] = raw[i]! * Math.sqrt(i / blend) + raw[length + i]! * Math.sqrt(1 - i / blend);
    noises.set(ctx, buffer);
  }
  return buffer;
}

function noise(ctx: Ctx, out: AudioNode, at: number, length: number, level: number, type: BiquadFilterType, from: number, to: number, attack = 0.01): void {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
  s.buffer = noiseBuffer(ctx);
  s.loop = true;
  f.type = type;
  f.Q.value = 0.8;
  f.frequency.setValueAtTime(from, at);
  f.frequency.exponentialRampToValueAtTime(to, at + length);
  s.connect(f).connect(envelope(ctx, out, at, attack, length, level));
  s.start(at, Math.random() * 3);
  s.stop(at + length + 0.02);
}

const bell = (ctx: Ctx, out: AudioNode, at: number, hz: number, level: number) => {
  tone(ctx, out, at, 0.7, level, hz);
  tone(ctx, out, at, 0.35, level * 0.35, hz * 2.01);
  tone(ctx, out, at, 0.12, level * 0.15, hz * 4.03);
};
/** C major pentatonic, so any two notes sound good together. */
const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];

export const SOUNDS = {
  flap(ctx: Ctx, out: AudioNode, at: number) {
    const pitch = between(0.88, 1.12);
    noise(ctx, out, at, 0.13, 0.5, 'bandpass', 950 * pitch, 320 * pitch, 0.02);
    tone(ctx, out, at, 0.09, 0.12, 190 * pitch, 95 * pitch);
  },
  /** Climbs a scale as the score grows, then starts over. */
  pass(ctx: Ctx, out: AudioNode, at: number, score = 1) {
    const i = (score - 1) % 8;
    bell(ctx, out, at, NOTES[i]!, 0.2);
  },
  milestone(ctx: Ctx, out: AudioNode, at: number) {
    [0, 2, 3, 5, 7].forEach((n, i) => bell(ctx, out, at + i * 0.085, NOTES[n]!, 0.17));
  },
  crash(ctx: Ctx, out: AudioNode, at: number) {
    tone(ctx, out, at, 0.28, 0.6, 150, 48);
    noise(ctx, out, at, 0.12, 0.5, 'lowpass', 1800, 300, 0.003);
    tone(ctx, out, at + 0.03, 0.2, 0.16, 1900, 620, 'triangle'); // a startled squeak
  },
  splash(ctx: Ctx, out: AudioNode, at: number) {
    tone(ctx, out, at, 0.22, 0.45, 210, 55); // the plunge
    noise(ctx, out, at, 0.9, 0.6, 'lowpass', 3200, 350, 0.012);
    noise(ctx, out, at + 0.12, 0.7, 0.16, 'highpass', 1800, 4200, 0.1);
    for (let i = 0; i < 5; i++) tone(ctx, out, at + 0.25 + i * between(0.07, 0.11), 0.07, 0.06, between(420, 700), between(900, 1500));
  },
  surface(ctx: Ctx, out: AudioNode, at: number) {
    noise(ctx, out, at, 0.35, 0.3, 'lowpass', 900, 3600, 0.02);
    noise(ctx, out, at + 0.08, 0.22, 0.07, 'bandpass', 1500, 2600, 0.08); // a gasp for air
    for (let i = 0; i < 7; i++) noise(ctx, out, at + 0.62 + i * 0.075, 0.06, 0.13, 'highpass', 2600, 4200, 0.012); // shaking it off
  },
  /** The wind takes hold. */
  pull(ctx: Ctx, out: AudioNode, at: number) {
    noise(ctx, out, at, 2.4, 0.42, 'bandpass', 260, 1500, 1.5);
    noise(ctx, out, at + 0.3, 2.1, 0.16, 'highpass', 900, 3800, 1.4);
    tone(ctx, out, at, 2.2, 0.1, 90, 240, 'sine', 1.4);
  },
  spin(ctx: Ctx, out: AudioNode, at: number) {
    const pitch = between(0.9, 1.15);
    noise(ctx, out, at, 0.34, 0.4, 'bandpass', 500 * pitch, 2400 * pitch, 0.1);
    tone(ctx, out, at, 0.3, 0.07, 420 * pitch, 980 * pitch, 'triangle', 0.05);
  },
  /** Out into the open. */
  burst(ctx: Ctx, out: AudioNode, at: number) {
    noise(ctx, out, at, 1.1, 0.4, 'lowpass', 3600, 400, 0.05);
    [0, 2, 4, 5, 7].forEach((n, i) => bell(ctx, out, at + 0.05 + i * 0.075, NOTES[n]!, 0.15));
  },
  bird(ctx: Ctx, out: AudioNode, at: number) {
    const base = between(2300, 4200), notes = Math.floor(between(2, 6)), rise = between(0.75, 1.35), gap = between(0.09, 0.17);
    for (let i = 0; i < notes; i++) tone(ctx, out, at + i * gap, gap * 0.75, 0.05, base * between(0.94, 1.06), base * rise, 'sine', 0.015);
  },
  cricket(ctx: Ctx, out: AudioNode, at: number, pitch = 4300) {
    for (let i = 0; i < 3; i++) tone(ctx, out, at + i * 0.042, 0.034, 0.03, pitch, pitch, 'sine', 0.01);
  },
  owl(ctx: Ctx, out: AudioNode, at: number) {
    for (const [t, length] of [[0, 0.22], [0.42, 0.55]] as const) tone(ctx, out, at + t, length, 0.07, 400, 345, 'sine', 0.07);
  },
};

export type SoundName = 'flap' | 'pass' | 'milestone' | 'crash' | 'splash' | 'surface' | 'pull' | 'spin' | 'burst';

/** One audio device for the whole visit; each run wakes it on the first flap and puts it back to sleep. */
class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private effects!: GainNode;
  private wildlife!: GainNode;
  private wind!: GainNode;
  private rain!: GainNode;
  /** How much every sound echoes: only in a tunnel. */
  private cave!: GainNode;
  private nextBird = 0;
  private nextCricket = 0;
  private nextOwl = 0;
  private awake = false;
  private on = true;

  /** Sets everything up in silence while the game loads: it takes a tenth of a second, which would spoil the first flap. */
  prepare(): void {
    if (this.ctx) return;
    try { this.build(); } catch (error) { console.warn('Playing without sound', error); }
  }

  /** Browsers only allow this during a key press or click. */
  wake(): void {
    this.prepare();
    if (!this.ctx) return;
    this.awake = true;
    if (this.on) void this.ctx.resume().catch(() => {});
  }

  /** Silences everything while paused and between runs. */
  sleep(): void {
    this.awake = false;
    void this.ctx?.suspend().catch(() => {});
  }

  setOn(on: boolean): void {
    this.on = on;
    if (!this.ctx) return;
    this.master.gain.value = on ? LOUDNESS : 0;
    if (on && this.awake) void this.ctx.resume().catch(() => {});
    else if (!on) void this.ctx.suspend().catch(() => {});
  }

  play(name: SoundName, score = 0): void {
    const { ctx } = this;
    if (ctx && this.on && this.awake) SOUNDS[name](ctx, this.effects, ctx.currentTime, score);
  }

  /** Call every frame: birds by day, crickets and an owl by night, and wind that follows the speed. Rain patters; rain and snow hush the animals.
   * `inside` a tunnel, 0 to 1, everything echoes and the animals fall silent; `pulled` is the wind carrying the bird. */
  update(night: number, speed: number, weather: { rain: number; leaves: number; snowfall: number }, inside: number, pulled: boolean): void {
    const { ctx } = this;
    if (!ctx || !this.on || !this.awake || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    this.wind.gain.setTargetAtTime(speed * 0.05 + weather.leaves * 0.05 + weather.snowfall * 0.07 + (pulled ? 0.1 : 0), now, 0.4);
    this.cave.gain.setTargetAtTime(inside * 0.45, now, 0.15);
    this.rain.gain.setTargetAtTime(weather.rain, now, 0.3);
    const dry = inside < 0.3 && weather.rain < 0.4 && weather.snowfall < 0.2;
    if (now > this.nextBird) {
      this.nextBird = now + between(0.7, 2.6);
      if (night < 0.25 && dry) SOUNDS.bird(ctx, this.somewhere(), now);
    }
    if (now > this.nextCricket) {
      this.nextCricket = now + between(0.24, 0.42);
      if (night > 0.4 && dry) SOUNDS.cricket(ctx, this.somewhere(), now, Math.random() < 0.5 ? 4250 : 4700);
    }
    if (now > this.nextOwl) {
      if (this.nextOwl && night > 0.8 && dry) SOUNDS.owl(ctx, this.somewhere(), now);
      this.nextOwl = now + between(7, 14);
    }
  }

  private build(): void {
    const ctx = this.ctx = new AudioContext();
    this.master = ctx.createGain();
    this.master.gain.value = this.on ? LOUDNESS : 0;
    const limiter = ctx.createDynamicsCompressor();
    this.master.connect(limiter).connect(ctx.destination);
    const bus = (level: number) => { const g = ctx.createGain(); g.gain.value = level; g.connect(this.master); return g; };
    this.effects = bus(1);
    this.wildlife = bus(1.5);
    // A soft echo off the valley walls.
    const echo = ctx.createDelay(1), tail = ctx.createGain();
    echo.delayTime.value = 0.23;
    tail.gain.value = 0.28;
    this.cave = ctx.createGain();
    this.cave.gain.value = 0;
    this.effects.connect(this.cave).connect(echo);
    this.wildlife.connect(echo).connect(tail).connect(echo);
    tail.connect(this.master);
    this.loop(bus(0.1), 'lowpass', 620); // the river's body
    this.loop(bus(0.02), 'bandpass', 2400); // and its trickle
    this.loop(this.wind = bus(0), 'bandpass', 480);
    // Rain is a bright hiss on the leaves over a duller drumming on the river.
    this.rain = bus(0);
    const hiss = ctx.createGain(), drum = ctx.createGain();
    hiss.gain.value = 0.045;
    drum.gain.value = 0.07;
    hiss.connect(this.rain);
    drum.connect(this.rain);
    this.loop(hiss, 'highpass', 3800);
    this.loop(drum, 'bandpass', 1100);
  }

  private loop(out: AudioNode, type: BiquadFilterType, hz: number): void {
    const s = this.ctx!.createBufferSource(), f = this.ctx!.createBiquadFilter();
    s.buffer = noiseBuffer(this.ctx!);
    s.loop = true;
    f.type = type;
    f.frequency.value = hz;
    s.connect(f).connect(out);
    s.start(0, Math.random() * 4);
  }

  /** A random spot to the left or right, near or far. */
  private somewhere(): AudioNode {
    const pan = this.ctx!.createStereoPanner(), far = this.ctx!.createGain();
    pan.pan.value = between(-0.85, 0.85);
    far.gain.value = between(0.35, 1);
    far.connect(pan).connect(this.wildlife);
    return far;
  }
}

export const sound = new Sound();
