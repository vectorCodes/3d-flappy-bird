/** Who a player can fly as: a chick, a crow, or Pip, a boy who flaps his arms. Only looks differ: size for hits, flight and scoring are the same for all. */
export const FEATHERED = ['chick', 'crow'] as const;
export type Feathered = (typeof FEATHERED)[number];
export const BIRD_KINDS = [...FEATHERED, 'pip'] as const;
export type BirdKind = (typeof BIRD_KINDS)[number];

type Rgb = readonly [number, number, number];
export interface Look {
  /** Half the distance between the wings. */
  shoulder: number;
  /** Plumage length in metres: the chick is fluffy, the crow is sleek. */
  fur: number;
  root: Rgb; tip: Rgb; pale: Rgb;
  /** Sheen on the head and back, face on and from the side, and how strongly it shows. */
  hood: Rgb; hoodEdge: Rgb; hoodAmount: number;
  wing: Rgb; wingLight: Rgb; wingTip: Rgb; wingTipAmount: number;
  tail: Rgb; tailLight: Rgb; tailTip: Rgb; tailTipAmount: number;
  beak: Rgb; feet: Rgb; eye: Rgb;
  /** Light caught around the outline, so that dark birds stand out at night. */
  rim: number;
  /** Loose feathers after a crash. */
  fluff: readonly number[];
}

const WHITE: Rgb = [0.9, 0.88, 0.82];
export const LOOKS: Record<Feathered, Look> = {
  chick: {
    shoulder: 0.33, fur: 0.1, root: [0.95, 0.5, 0.03], tip: [1, 0.72, 0.07], pale: [1, 0.86, 0.34], hood: WHITE, hoodEdge: WHITE, hoodAmount: 0,
    wing: [0.95, 0.42, 0.014], wingLight: [1, 0.65, 0.05], wingTip: WHITE, wingTipAmount: 0,
    tail: [0.95, 0.42, 0.014], tailLight: [1, 0.65, 0.05], tailTip: WHITE, tailTipAmount: 0,
    beak: [0.95, 0.2, 0.02], feet: [0.95, 0.2, 0.02], eye: [0.955, 0.94, 0.89], rim: 0, fluff: [0xffd23c, 0xffe27a, 0xf7b52a],
  },
  crow: {
    shoulder: 0.28, fur: 0.04, root: [0.014, 0.016, 0.026], tip: [0.034, 0.04, 0.062], pale: [0.04, 0.046, 0.066],
    hood: [0.03, 0.045, 0.1], hoodEdge: [0.075, 0.05, 0.16], hoodAmount: 0.8,
    wing: [0.016, 0.02, 0.036], wingLight: [0.05, 0.066, 0.12], wingTip: [0.01, 0.012, 0.02], wingTipAmount: 0.6,
    tail: [0.014, 0.017, 0.03], tailLight: [0.04, 0.052, 0.095], tailTip: [0.01, 0.012, 0.02], tailTipAmount: 0.6,
    beak: [0.05, 0.052, 0.062], feet: [0.05, 0.052, 0.062], eye: [0.9, 0.9, 0.88], rim: 0.15, fluff: [0x23273a, 0x3a4160, 0x14161f],
  },
};

/** Pip loses bits of wool instead of feathers. */
const WOOL = [0xf07a1e, 0xf2e2c0, 0xc8202a];
export const fluffOf = (kind: BirdKind): readonly number[] => (kind === 'pip' ? WOOL : LOOKS[kind].fluff);
