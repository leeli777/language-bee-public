import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookupLocalWord } from '../src/dictionary/local-wordnet';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('packaged WordNet lookup', () => {
  it('returns an English definition without a remote dictionary request', async () => {
    vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => `chrome-extension://test/${path}` } });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ course: ['noun', ['education imparted in a series of lessons']] })
    });
    vi.stubGlobal('fetch', fetchMock);

    expect(await lookupLocalWord('course')).toMatchObject({
      word: 'course',
      partOfSpeech: 'noun',
      definitions: ['education imparted in a series of lessons']
    });
    expect(fetchMock).toHaveBeenCalledWith('chrome-extension://test/wordnet/c.json');
  });

  it('uses a base form for a regular inflection', async () => {
    vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => `chrome-extension://test/${path}` } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ open: ['verb', ['to become open']] })
    }));

    expect(await lookupLocalWord('opened')).toMatchObject({
      word: 'opened',
      partOfSpeech: 'verb',
      definitions: ['to become open']
    });
  });

  it('returns null when the packaged chunk has no matching word', async () => {
    vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => `chrome-extension://test/${path}` } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));

    expect(await lookupLocalWord('quizzicality')).toBeNull();
  });
});
