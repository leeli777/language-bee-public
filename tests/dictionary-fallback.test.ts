import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookupEnglishWord, lookupDictionaryWord } from '../src/dictionary/service';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('English dictionary fallback', () => {
  it('uses Datamuse when DictionaryAPI.dev is unavailable', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('origin timed out'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{
          word: 'course',
          tags: ['n', 'ipa_pron:kˈɔrs'],
          defs: ['n\tA sequence of events.', 'n\tA learning programme.']
        }]
      });
    vi.stubGlobal('fetch', fetchMock);

    const entry = await lookupEnglishWord('course');

    expect(entry).toMatchObject({
      word: 'course',
      partOfSpeech: 'noun',
      pronunciation: '/kˈɔrs/',
      definitions: ['A sequence of events.', 'A learning programme.']
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the primary result when DictionaryAPI.dev works', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [{ word: 'fable', meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'A short story.' }] }] }]
    });
    vi.stubGlobal('fetch', fetchMock);

    expect((await lookupEnglishWord('fable'))?.definitions).toEqual(['A short story.']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back when the primary response has no usable definition', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => [{ word: 'hollow', meanings: [] }] })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{ word: 'hollow', defs: ['adj\tHaving an empty space inside.'] }]
      });
    vi.stubGlobal('fetch', fetchMock);

    expect((await lookupEnglishWord('hollow'))?.definitions).toEqual(['Having an empty space inside.']);
  });

  it('does not turn a fuzzy Datamuse match into a definition for another word', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, json: async () => [{ word: 'coarse', defs: ['adj\tRough.'] }] });
    vi.stubGlobal('fetch', fetchMock);

    expect(await lookupEnglishWord('corse')).toBeNull();
  });

  it('does not disclose a slow successful query to the fallback', async () => {
    vi.useFakeTimers();
    let resolvePrimary!: (value: unknown) => void;
    const fetchMock = vi.fn().mockImplementationOnce(() => new Promise(resolve => { resolvePrimary = resolve; }));
    vi.stubGlobal('fetch', fetchMock);

    const result = lookupEnglishWord('glimmer');
    await vi.advanceTimersByTimeAsync(299);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolvePrimary({ ok: true, json: async () => [{ meanings: [{ definitions: [{ definition: 'A faint light.' }] }] }] });
    expect((await result)?.definitions).toEqual(['A faint light.']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('preserves packaged examples while fetching English definitions', async () => {
    let finishEnglish!: (response: unknown) => void;
    const englishResponse = new Promise(resolve => { finishEnglish = resolve; });
    const fetchMock = vi.fn((url: string | URL) => {
      if (String(url).includes('dictionaryapi.dev')) return englishResponse;
      throw new Error('Unexpected provider');
    });
    vi.stubGlobal('fetch', fetchMock);

    const local = { word: 'fablefast', language: 'en' as const, partOfSpeech: 'noun', definitions: ['Packaged definition.'], examples: ['A packaged example.'] };
    const result = lookupDictionaryWord('fablefast', { onlineDictionary: true, local });
    expect(fetchMock).toHaveBeenCalledOnce();
    finishEnglish({
      ok: true,
      json: async () => [{ word: 'fablefast', meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'A story.' }] }] }]
    });
    expect(await result).toMatchObject({ definitions: ['A story.'], examples: local.examples });
  });
});
