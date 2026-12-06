import { describe, expect, it } from 'vitest';
import { buildCustomDictionaryUrl } from '../src/shared/urls';

describe('custom dictionary URL', () => {
  it('allows http and https templates', () => {
    expect(buildCustomDictionaryUrl('https://example.com?q={word}', 'hello world'))
      .toBe('https://example.com/?q=hello%20world');
  });

  it('rejects javascript and malformed URLs', () => {
    expect(buildCustomDictionaryUrl('javascript:alert("{word}")', 'x')).toBe('');
    expect(buildCustomDictionaryUrl('not a url/{word}', 'x')).toBe('');
  });
});
