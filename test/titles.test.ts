import { describe, expect, it } from 'vitest';
import { dayTitle, ICONS, PLACE_TITLES } from '../src/ui/titles';
import { PLACES } from '../src/world/places';

describe('titles', () => {
  it('names the time of day with its weather', () => {
    expect([0, 1, 2, 3].map((part) => dayTitle(part, 'clear', 'valley').text)).toEqual(['Morning', 'Afternoon', 'Evening', 'Night']);
    expect(dayTitle(0, 'fog', 'valley').text).toBe('Foggy morning');
    expect(dayTitle(1, 'rain', 'blossom').text).toBe('Rainy afternoon');
    expect(dayTitle(2, 'leaves', 'autumn').text).toBe('Breezy evening');
  });
  it('only promises weather that the place really shows', () => {
    expect(dayTitle(3, 'rain', 'snow').text).toBe('Snowy night');
    expect(dayTitle(3, 'rain', 'desert').text).toBe('Night');
    expect(dayTitle(2, 'leaves', 'desert').text).toBe('Evening');
    expect(dayTitle(2, 'leaves', 'blossom').text).toBe('Evening');
  });
  it('has a title and a picture for every place', () => {
    for (const { kind, name } of PLACES) {
      expect(PLACE_TITLES[kind].text).toBe(name);
      expect(ICONS[PLACE_TITLES[kind].icon]).toBeTruthy();
    }
  });
});
