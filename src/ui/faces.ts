import type { BirdKind } from "../core/birds";

const LINE =
  'stroke="#12302b" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"';
const eye = (x: number, y: number, white: string, r = 6.5) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${white}" ${LINE} stroke-width="2.5"/><circle cx="${x + 1.5}" cy="${y}" r="${r * 0.5}" fill="#12201d"/>`;

/** Small cartoon faces for the picker. */
export const FACES: Record<BirdKind, string> = {
  chick: `<path d="M27 11q1-6 6-7-1 4 2 6" fill="#ffd23c" ${LINE}/><circle cx="29" cy="34" r="23" fill="#ffd23c" ${LINE}/>
    <path d="M48 31l12 6-13 6z" fill="#ff7a1a" ${LINE}/>${eye(38, 29, "#fff")}<circle cx="34" cy="43" r="4" fill="#ffab4a"/>`,
  crow: `<path d="M8 54C2 26 16 10 31 11c13 1 19 11 18 22-1 14-8 22-16 24z" fill="#39405c" ${LINE}/><path d="M14 36c1-10 7-17 15-18" fill="none" stroke="#6f7ba8" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M46 24c8 0 14 5 16 13-6-1-11 0-16 2z" fill="#171a26" ${LINE}/>${eye(37, 28, "#fff")}`,
  pip: `<circle cx="10" cy="36" r="6" fill="#f2b98f" ${LINE}/><circle cx="54" cy="36" r="6" fill="#f2b98f" ${LINE}/><circle cx="32" cy="35" r="22" fill="#f7c49b" ${LINE}/>
    <path d="M9 32C6 14 18 4 27 8c3-6 9-5 10-1 10-3 21 7 18 25-4-4-5-9-6-12-6 3-12 1-15-3-5 5-12 6-18 4-3 3-5 7-7 11z" fill="#8a4524" ${LINE}/>
    <circle cx="24" cy="35" r="7" fill="#fff" ${LINE} stroke-width="2.5"/><circle cx="41" cy="35" r="7" fill="#fff" ${LINE} stroke-width="2.5"/><circle cx="26" cy="36" r="2.6" fill="#12201d"/><circle cx="39" cy="36" r="2.6" fill="#12201d"/>
    <path d="M25 49q3-4 6-1t8-1" fill="none" ${LINE}/>`,
};
