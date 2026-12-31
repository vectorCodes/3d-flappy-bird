import { describe, expect, it } from 'vitest';
import { mergeSettings, type Settings } from '../src/core/settings';

const defaults: Settings = { quality: 'high', motionBlur: true, sound: true, timeOfDay: 'cycle', showFps: false, bird: 'chick' };

describe('mergeSettings', () => {
  it('uses defaults when nothing or nonsense is saved', () => {
    for (const saved of [null, undefined, 7, 'high', []]) expect(mergeSettings(defaults, saved)).toEqual(defaults);
  });
  it('keeps valid choices and drops invalid ones', () => {
    expect(mergeSettings(defaults, { quality: 'low', motionBlur: false, sound: false, timeOfDay: 'noon', showFps: 'yes', bird: 'crow', extra: 1 }))
      .toEqual({ quality: 'low', motionBlur: false, sound: false, timeOfDay: 'cycle', showFps: false, bird: 'crow' });
    expect(mergeSettings(defaults, { bird: 'dragon' }).bird).toBe('chick');
  });
});
