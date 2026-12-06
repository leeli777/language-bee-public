import type { DictionaryEntry } from '@/shared/types';
import type { DictionaryProvider } from './provider';

const PARTS_OF_SPEECH: Record<string, string> = {
  n: 'noun', v: 'verb', adj: 'adjective', adv: 'adverb', u: 'unknown'
};

export class DatamuseProvider implements DictionaryProvider {
  id = 'datamuse';

  async lookup(word: string, signal?: AbortSignal): Promise<DictionaryEntry | null> {
    const clean = word.toLowerCase().replace(/[^a-z' -]/g, '').trim();
    if (!clean) return null;

    const url = new URL('https://api.datamuse.com/words');
    url.searchParams.set('sp', clean);
    url.searchParams.set('md', 'dpr');
    url.searchParams.set('ipa', '1');
    url.searchParams.set('max', '10');

    const response = await fetch(url, { cache: 'no-store', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(6000)]) : AbortSignal.timeout(6000) });
    if (!response.ok) return null;

    const words = await response.json() as Array<{
      word?: string;
      defs?: string[];
      tags?: string[];
    }>;
    const exact = Array.isArray(words)
      ? words.find(item => item && typeof item.word === 'string' && item.word.toLowerCase() === clean && Array.isArray(item.defs) && item.defs.length)
      : undefined;
    if (!exact) return null;

    const definitions = exact.defs!
      .filter(definition => typeof definition === 'string' && definition.length <= 20000)
      .map(definition => definition.split('\t').slice(1).join('\t').trim())
      .filter(Boolean)
      .slice(0, 4);
    if (!definitions.length) return null;

    const partTag = exact.defs!.find(definition => typeof definition === 'string')?.split('\t')[0] ?? 'u';
    const ipa = (Array.isArray(exact.tags) ? exact.tags.find(tag => typeof tag === 'string' && tag.startsWith('ipa_pron:')) : undefined)?.slice(9, 209).trim();

    return {
      word: clean,
      definitionSource: 'Datamuse',
      language: 'en',
      partOfSpeech: PARTS_OF_SPEECH[partTag] ?? 'unknown',
      definitions,
      pronunciation: ipa ? `/${ipa}/` : undefined
    };
  }
}
