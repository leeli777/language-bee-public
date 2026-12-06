import { afterEach, expect, it, vi } from 'vitest';
import { lookupLocalWord } from '../src/dictionary/local-wordnet';
import { lookupDictionaryWord, lookupEnglishWord } from '../src/dictionary/service';
afterEach(() => vi.unstubAllGlobals());
it('provides common grammatical senses offline, including the reported what case and contractions', async () => {
  const fetcher = vi.fn(() => { throw new Error('Must not use network'); }); vi.stubGlobal('fetch', fetcher);
  for (const word of ['what','who','which','the','a','because','if','you','is','does',"don't",'can’t']) {
    const result = await lookupLocalWord(word);
    expect(result?.definitions.length).toBeGreaterThan(0);
    expect(result?.definitionSource).toContain('常用语法词');
    expect(result?.examples?.[0]).toMatch(/[.?]$/);
    expect(await lookupDictionaryWord(word, { local: null, onlineDictionary: true })).toMatchObject({ definitions: result!.definitions });
  }
  expect(fetcher).not.toHaveBeenCalled();
});
it('rejects object-valued remote definitions and malformed part-of-speech lists', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok: true, json: async () => [{ meanings: [{ definitions: [{ definition: { x: 1 } }] }] }] }).mockResolvedValueOnce({ ok: true, json: async () => [] }));
  expect(await lookupEnglishWord('invalidremoteexample')).toBeNull();
});
