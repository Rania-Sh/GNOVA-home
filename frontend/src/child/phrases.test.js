import { beforeEach, describe, expect, it, vi } from 'vitest';

// phrases.js keeps a rotation counter at module level, so every test loads a fresh copy.
let pickPhrase, wordsOf;
beforeEach(async () => {
  vi.resetModules();
  ({ pickPhrase, wordsOf } = await import('./phrases.js'));
});

const pack = {
  phrases: [
    { id: 'a', trigger: 'step_start', text: 'one' },
    { id: 'b', trigger: 'step_start', text: 'two' },
    { id: 'c', trigger: 'step_done', text: 'You did it!' },
  ],
};

describe('pickPhrase', () => {
  it('returns null (Nova stays silent) when the pack has no phrase for the trigger', () => {
    expect(pickPhrase(pack, 'break')).toBeNull();
  });
  it('returns null for a missing or empty pack instead of throwing', () => {
    expect(pickPhrase(undefined, 'step_start')).toBeNull();
    expect(pickPhrase(null, 'step_start')).toBeNull();
    expect(pickPhrase({}, 'step_start')).toBeNull();
    expect(pickPhrase({ phrases: [] }, 'step_start')).toBeNull();
  });
  it('only ever returns phrases of the requested trigger', () => {
    for (let i = 0; i < 6; i++) expect(pickPhrase(pack, 'step_start').trigger).toBe('step_start');
  });
  it('rotates through the phrases so Nova does not repeat the same line', () => {
    const seen = [1, 2, 3, 4].map(() => pickPhrase(pack, 'step_start').id);
    expect(seen).toEqual(['a', 'b', 'a', 'b']);
  });
  it('keeps a separate rotation for each trigger', () => {
    expect(pickPhrase(pack, 'step_start').id).toBe('a');
    expect(pickPhrase(pack, 'step_done').id).toBe('c');
    expect(pickPhrase(pack, 'step_start').id).toBe('b');
  });
  it('always returns the only phrase when there is just one', () => {
    expect(pickPhrase(pack, 'step_done').id).toBe('c');
    expect(pickPhrase(pack, 'step_done').id).toBe('c');
  });
});

describe('wordsOf', () => {
  it('returns expected_words when it is an array', () => {
    const words = [{ word: 'Yes' }];
    expect(wordsOf({ expected_words: words })).toBe(words);
  });
  it('returns an empty list for null, missing or non-array values', () => {
    expect(wordsOf(null)).toEqual([]);
    expect(wordsOf({})).toEqual([]);
    expect(wordsOf({ expected_words: 'yes' })).toEqual([]);
  });
});
