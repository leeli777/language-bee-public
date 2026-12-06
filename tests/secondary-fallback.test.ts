import { describe, expect, it } from 'vitest';
import { shouldUseSecondaryFallback } from '../src/content/secondary-fallback';

describe('secondary subtitle fallback', () => {
  it('falls back when a distinct secondary track exists but yields zero cues', () => {
    expect(shouldUseSecondaryFallback('en', 'zh-Hans', 0)).toBe(true);
  });

  it('keeps native subtitles when the secondary fetch returns cues', () => {
    expect(shouldUseSecondaryFallback('en', 'zh-Hans', 12)).toBe(false);
  });

  it('does not create a secondary fallback for the same language', () => {
    expect(shouldUseSecondaryFallback('en', 'en', 0)).toBe(false);
  });
});
