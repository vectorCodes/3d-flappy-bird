import type { PlaceKind } from '../world/places';
import type { WeatherKind } from '../world/weather';

/** What a banner says: words, letter colours (used in turn) and a picture from `ICONS`. */
export interface Title { text: string; colors: readonly string[]; icon: Icon }
export type Icon = 'sunrise' | 'sun' | 'sunset' | 'moon' | 'fog' | 'rain' | 'snow' | 'leaf' | 'tree' | 'cactus' | 'flower';

export const PLACE_TITLES: Record<PlaceKind, Title> = {
  valley: { text: 'Green valley', colors: ['#8ee04e', '#c6f068', '#5fd06a'], icon: 'tree' },
  autumn: { text: 'Autumn forest', colors: ['#ff8a2b', '#ffc53a', '#ff6242'], icon: 'leaf' },
  snow: { text: 'Snowy pines', colors: ['#ffffff', '#bfeaff', '#8fd6ff'], icon: 'snow' },
  desert: { text: 'Desert oasis', colors: ['#ffd25a', '#ffab4a', '#7fe0b0'], icon: 'cactus' },
  blossom: { text: 'Blossom valley', colors: ['#ff9cc4', '#ffd3e4', '#ff7fae'], icon: 'flower' },
};

const PARTS: readonly Title[] = [
  { text: 'Morning', colors: ['#ffd84d', '#ffb057', '#ffe98a'], icon: 'sunrise' },
  { text: 'Afternoon', colors: ['#ffe14a', '#6fd8ff', '#fff3a6'], icon: 'sun' },
  { text: 'Evening', colors: ['#ff8f5a', '#ff6f91', '#ffc05c'], icon: 'sunset' },
  { text: 'Night', colors: ['#b9a7ff', '#8fc3ff', '#fff2b0'], icon: 'moon' },
];
const RAIN = ['#7fd0ff', '#b9e8ff', '#5fb0ff'], FOG = ['#f4fbfa', '#cfe6e4', '#a9d4d2'];

/** The time of day, with its weather if there is any: "Rainy afternoon". Follows what this place really shows. */
export function dayTitle(part: number, weather: WeatherKind, place: PlaceKind): Title {
  const now = PARTS[part]!, dress = (word: string, colors: readonly string[], icon: Icon): Title => ({ text: `${word} ${now.text.toLowerCase()}`, colors, icon });
  if (weather === 'fog') return dress('Foggy', FOG, 'fog');
  if (weather === 'rain' && place === 'snow') return dress('Snowy', PLACE_TITLES.snow.colors, 'snow');
  if (weather === 'rain' && place !== 'desert') return dress('Rainy', RAIN, 'rain');
  if (weather === 'leaves' && (place === 'valley' || place === 'autumn')) return dress('Breezy', PLACE_TITLES.autumn.colors, 'leaf');
  return now;
}

const RAYS = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M32 9V3" transform="rotate(${a} 32 32)"/>`).join('');
const HALF_RAYS = [-72, -36, 0, 36, 72].map((a) => `<path d="M32 19v-7" transform="rotate(${a} 32 44)"/>`).join('');
const CLOUD = '<path fill="#fff" d="M18 38a10 10 0 0 1 1-20 14 14 0 0 1 26-1 10.5 10.5 0 0 1 2 21z"/>';
/** Small cartoon pictures with the same dark outline as the letters. */
export const ICONS: Record<Icon, string> = {
  sunrise: `<g stroke="#ffb02e" stroke-width="5">${HALF_RAYS}</g><path fill="#ffd84d" d="M18 46a14 14 0 0 1 28 0z"/><path d="M8 47h48"/>`,
  sun: `<g stroke="#ffb02e" stroke-width="5">${RAYS}</g><circle cx="32" cy="32" r="15" fill="#ffe14a"/>`,
  sunset: `<path fill="#ff7a59" d="M16 38a16 16 0 0 1 32 0z"/><path stroke="#ffb35c" stroke-width="5" d="M10 46h44M18 55h28"/>`,
  moon: '<path fill="#fff2b0" d="M40 8a24 24 0 1 0 16 34A20 20 0 0 1 40 8z"/><path fill="#fff" stroke-width="2" d="m50 14 2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>',
  fog: `${CLOUD}<path stroke="#cfe6e4" stroke-width="5" d="M12 47h34M22 56h32"/>`,
  rain: `${CLOUD}<path stroke="#5fb0ff" stroke-width="5" d="m21 46-3 9M33 46l-3 9M45 46l-3 9"/>`,
  snow: `<g stroke="#bfeaff" stroke-width="5">${[0, 60, 120].map((a) => `<path d="M32 7v50M25 13l7 6 7-6M25 51l7-6 7 6" transform="rotate(${a} 32 32)"/>`).join('')}</g>`,
  leaf: '<path fill="#ff8a2b" d="M54 9C30 8 12 20 13 41c0 4 1 7 3 10 22 2 39-14 38-42z"/><path d="M9 57c8-13 18-23 32-34"/>',
  tree: '<path fill="#a86b3c" d="M27 40h10v17H27z"/><path fill="#7fd64a" d="M20 43a12 12 0 0 1-4-22 16 16 0 0 1 31-1 12 12 0 0 1-3 23z"/>',
  cactus: '<path fill="#5fcf83" d="M25 57V15a7 7 0 0 1 14 0v21h4v-9a5 5 0 0 1 10 0v12a7 7 0 0 1-7 7h-7v11zM25 44h-6a7 7 0 0 1-7-7v-8a5 5 0 0 1 10 0v6h3"/>',
  flower: `<g fill="#ff9cc4">${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="32" cy="17" rx="9" ry="12" transform="rotate(${a} 32 32)"/>`).join('')}</g><circle cx="32" cy="32" r="7" fill="#ffe14a"/>`,
};
