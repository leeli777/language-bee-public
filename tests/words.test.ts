import { describe, expect, it } from 'vitest';
import { normalizeWord, stripWordEdges } from '../src/shared/words';

describe('word normalization', () => {
  it('normalizes curly apostrophes consistently', () => {
    expect(normalizeWord("Don’t")).toBe("don't");
  });

  it('preserves non-ASCII letters while trimming punctuation', () => {
    expect(normalizeWord('“Café!”')).toBe('café');
    expect(stripWordEdges('—Naïve?')).toBe('Naïve');
  });
});
