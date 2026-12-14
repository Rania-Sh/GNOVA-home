import { describe, expect, it } from 'vitest';
import { isRtl, t } from './ui.js';

const LANGS = ['en', 'he', 'ar'];

// Flatten { a: { b: 'x' } } to ['a.b'] so we can compare which texts each language has.
const keysOf = (obj, prefix = '') =>
  Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === 'object' ? keysOf(v, `${prefix}${k}.`) : [`${prefix}${k}`]);

describe('t (UI texts)', () => {
  it('falls back to English for an unknown language', () => {
    expect(t('fr')).toBe(t('en'));
    expect(t(undefined)).toBe(t('en'));
  });
  it.each(['he', 'ar'])('%s has exactly the same text keys as English (nothing untranslated or extra)', (lang) => {
    expect(keysOf(t(lang)).sort()).toEqual(keysOf(t('en')).sort());
  });
  it.each(LANGS)('%s: no text is empty', (lang) => {
    const empty = keysOf(t(lang)).filter((k) => {
      const v = k.split('.').reduce((o, p) => o[p], t(lang));
      return typeof v === 'string' && v.trim() === '';
    });
    expect(empty).toEqual([]);
  });
  it.each(LANGS)('%s: stepOf puts the step number and the total in the text', (lang) => {
    const s = t(lang).stepOf(2, 5);
    expect(s).toContain('2');
    expect(s).toContain('5');
  });
  it.each(LANGS)('%s: has a feeling label for every feeling the app can send', (lang) => {
    expect(Object.keys(t(lang).feel).sort()).toEqual(['good', 'need_space', 'tired', 'too_loud']);
  });
});

describe('isRtl', () => {
  it('is true for Hebrew and Arabic', () => {
    expect(isRtl('he')).toBe(true);
    expect(isRtl('ar')).toBe(true);
  });
  it('is false for English and unknown languages', () => {
    expect(isRtl('en')).toBe(false);
    expect(isRtl('fr')).toBe(false);
    expect(isRtl(undefined)).toBe(false);
  });
});
