import { describe, expect, it, vi } from 'vitest';
import {
  buildPhraseIndex,
  createLocalPhraseService,
  findPhraseSuggestions,
  type LocalPhraseLexicon
} from '../src/vocabulary/local-phrases';

const payload: LocalPhraseLexicon = {
  version: 1,
  phrases: ['figure out', 'give up', 'look up', 'look up to', 'make sure']
};

describe('local phrase detection', () => {
  const index = buildPhraseIndex(payload);

  it('returns picker-aligned exact, regular, irregular, and punctuated matches', () => {
    expect(findPhraseSuggestions('“Make sure,” she said.', index)).toEqual([{
      phrase: 'Make sure', canonical: 'make sure', startToken: 0, endToken: 1,
      matchKind: 'exact', source: 'wordnet'
    }]);
    expect(findPhraseSuggestions('We figured out the answer.', index)[0]).toMatchObject({
      phrase: 'figured out', canonical: 'figure out', startToken: 1, endToken: 2,
      matchKind: 'inflected'
    });
    expect(findPhraseSuggestions('He gave up.', index)[0]).toMatchObject({
      phrase: 'gave up', canonical: 'give up', startToken: 1, endToken: 2,
      matchKind: 'inflected'
    });
  });

  it('prefers the longest shared-start match and suppresses overlaps', () => {
    expect(findPhraseSuggestions('I look up to her.', index).map(x => x.canonical))
      .toEqual(['look up to']);
  });

  it.each([
    'Please give. Up next is the news.',
    'We should look! Up there is a bird.',
    'Look? Up there?',
    'Please give… Up next is the news.',
    'They said “give.” Up next is the news.',
    'Look; up there is a bird.',
    'Look: up there is a bird.',
    'Look, up there is a bird.',
    'Look— up there is a bird.',
    'Look —up there is a bird.'
  ])('does not join words across an internal punctuation boundary: %s', text => {
    expect(findPhraseSuggestions(text, index)).toEqual([]);
  });

  it('preserves surrounding punctuation and line-wrapped phrases', () => {
    expect(findPhraseSuggestions('“Look up!” she said.', index)[0]).toMatchObject({
      phrase: 'Look up', startToken: 0, endToken: 1
    });
    expect(findPhraseSuggestions('We figured\nout the answer.', index)[0]).toMatchObject({
      phrase: 'figured out', startToken: 1, endToken: 2
    });
  });

  it('returns at most two deterministic non-overlapping suggestions', () => {
    expect(findPhraseSuggestions('Make sure, then look up and give up.', index)
      .map(x => x.canonical)).toEqual(['make sure', 'look up']);
  });

  it('does not treat separated particles or unrelated adjacency as a match', () => {
    expect(findPhraseSuggestions('Please give it up.', index)).toEqual([]);
    expect(findPhraseSuggestions('The answer is very clear.', index)).toEqual([]);
  });
});

describe('local phrase service', () => {
  it('evicts least-recently-used cue results, including misses, without reloading the lexicon', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify(payload)));
    const service = createLocalPhraseService(fetcher, () => 'extension://phrases');
    const recent = await service.suggest('We figured out the answer.');
    const oldest = await service.suggest('No matching expression.');
    for (let i = 0; i < 498; i++) await service.suggest(`Unrelated subtitle ${i}`);
    expect(await service.suggest('We figured out the answer.')).toBe(recent);
    await service.suggest('Another unrelated subtitle');
    expect(await service.suggest('We figured out the answer.')).toBe(recent);
    const recomputed = await service.suggest('No matching expression.');
    expect(recomputed).toEqual([]);
    expect(recomputed).not.toBe(oldest);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('loads once concurrently and caches exact cue text', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify(payload)));
    const service = createLocalPhraseService(fetcher, () => 'extension://phrases');
    const [first, concurrent] = await Promise.all([
      service.suggest('We figured out the answer.'),
      service.suggest('We figured out the answer.')
    ]);
    const cached = await service.suggest('We figured out the answer.');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(concurrent).toBe(first);
    expect(cached).toBe(first);
  });

  it('caches a failed or malformed local asset as unavailable', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ version: 2, phrases: [] })));
    const service = createLocalPhraseService(fetcher, () => 'extension://phrases');
    expect(await service.suggest('figure out')).toEqual([]);
    expect(await service.suggest('give up')).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('degrades a missing asset to an empty result without retrying every cue', async () => {
    const fetcher = vi.fn(async () => { throw new Error('missing asset'); });
    const service = createLocalPhraseService(fetcher, () => 'extension://phrases');
    expect(await service.suggest('figure out')).toEqual([]);
    expect(await service.suggest('give up')).toEqual([]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
