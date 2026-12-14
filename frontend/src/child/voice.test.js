import { describe, expect, it } from 'vitest';
import { canListen, matchWord } from './voice.js';

const expected = [
  { word: 'Yes', action: 'yes' },
  { word: 'Not yet', action: 'not_yet' },
  { word: "I don't want to", action: 'dont_want' },
];

describe('matchWord', () => {
  it('matches the exact word', () => {
    expect(matchWord('yes', expected).action).toBe('yes');
  });
  it('ignores case and surrounding spaces', () => {
    expect(matchWord('  YES  ', expected).action).toBe('yes');
  });
  it('ignores punctuation', () => {
    expect(matchWord('Not yet!', expected).action).toBe('not_yet');
    // the apostrophe is stripped from both the speech and the expected word, so "dont" still matches "don't"
    expect(matchWord('I dont want to.', expected).action).toBe('dont_want');
  });
  it('matches when the word is inside a longer sentence', () => {
    expect(matchWord('um yes please', expected).action).toBe('yes');
  });
  it('returns null when nothing matches', () => {
    expect(matchWord('banana', expected)).toBeNull();
  });
  it('returns null for empty speech or empty expected list', () => {
    expect(matchWord('', expected)).toBeNull();
    expect(matchWord('yes', [])).toBeNull();
  });
  it('does not match an expected entry whose word is empty', () => {
    expect(matchWord('anything', [{ word: '' }, { word: '!!!' }])).toBeNull();
  });
  it('works with Hebrew and Arabic', () => {
    expect(matchWord('כן', [{ word: 'כן', action: 'yes' }]).action).toBe('yes');
    expect(matchWord('نعم', [{ word: 'نعم', action: 'yes' }]).action).toBe('yes');
  });
});

describe('canListen', () => {
  it('is false when the browser has no SpeechRecognition (jsdom)', () => {
    expect(canListen()).toBe(false);
  });
});

