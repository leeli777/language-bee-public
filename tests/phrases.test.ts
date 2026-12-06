import { describe, expect, it } from 'vitest';
import { phraseKey, selectedPhrase, createPhraseEntry } from '../src/vocabulary/phrases';
import type { VocabContext } from '../src/shared/types';

const context: VocabContext = { sourceText: 'You can put up with it.', platform: 'youtube', videoTitle: 'Example', url: 'https://www.youtube.com/watch?v=example', timestamp: 10, savedAt: 100 };

describe('local phrase capture', () => {
  it('selects a contiguous range in either direction', () => {
    expect(selectedPhrase(context.sourceText, 2, 4)).toBe('put up with');
    expect(selectedPhrase(context.sourceText, 4, 2)).toBe('put up with');
    expect(selectedPhrase(context.sourceText, 2, 2)).toBeNull();
    expect(selectedPhrase(context.sourceText, -1, 4)).toBeNull();
  });
  it('normalizes phrase identity without altering legacy word keys', () => {
    expect(phraseKey('  “Put\n UP   with!” ')).toBe('phrase:put up with');
    expect(phraseKey('don’t give up')).toBe(phraseKey("don't give up"));
    expect(() => phraseKey('single')).toThrow();
    expect(() => phraseKey('word '.repeat(31))).toThrow();
  });
  it('preserves numbers in selected expressions', () => {
    expect(selectedPhrase('100 years ago', 0, 2)).toBe('100 years ago');
    expect(selectedPhrase('in 2024', 0, 1)).toBe('in 2024');
    expect(phraseKey('“in 2024.”')).toBe('phrase:in 2024');
  });
  it('keeps frozen context, deduplicates re-saves, and preserves review progress', () => {
    const first = createPhraseEntry('put up with', context, undefined, 100);
    expect(first.kind).toBe('phrase');
    expect(first.definitions).toEqual([]);
    expect(first.contexts[0]).toEqual(context);
    const reviewed = { ...first, review: { ...first.review, repetitions: 3, dueAt: 900 } };
    const again = createPhraseEntry('Put up with', { ...context, savedAt: 200 }, reviewed, 200);
    expect(again.contexts).toHaveLength(1);
    expect(again.review).toEqual(reviewed.review);
    expect(createPhraseEntry('put up with', { ...context, timestamp: 20 }, again, 300).contexts).toHaveLength(2);
  });
});
