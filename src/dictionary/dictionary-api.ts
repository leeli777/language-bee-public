import type { DictionaryEntry } from '@/shared/types';
import type { DictionaryProvider } from './provider';

export class DictionaryApiProvider implements DictionaryProvider {
  id = 'dictionaryapi.dev';

  async lookup(word: string, signal?: AbortSignal): Promise<DictionaryEntry | null> {
    const clean = word.toLowerCase().replace(/[^a-z' -]/g, '').trim();
    if (!clean) return null;

    const response = await fetch(
      'https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(clean),
      { cache: 'no-store', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(6000)]) : AbortSignal.timeout(6000) }
    );
    if (!response.ok) return null;

    const data = await response.json();
    const first = Array.isArray(data) ? data[0] : null;
    if (!first) return null;

    const definitions: string[] = [];
    const examples: string[] = [];
    let partOfSpeech = '';

    for (const meaning of Array.isArray(first.meanings) ? first.meanings.slice(0, 30) : []) {
      if (!meaning || typeof meaning !== 'object') continue;
      if (!partOfSpeech && typeof meaning.partOfSpeech === 'string') {
        partOfSpeech = meaning.partOfSpeech;
      }
      for (const item of Array.isArray(meaning.definitions) ? meaning.definitions.slice(0, 100) : []) {
        if (!item || typeof item !== 'object') continue;
        if (typeof item.definition === 'string' && item.definition.trim() && item.definition.length <= 20000 && definitions.length < 4) {
          definitions.push(item.definition);
        }
        if (typeof item.example === 'string' && item.example.trim() && item.example.length <= 20000 && examples.length < 2) {
          examples.push(item.example);
        }
      }
    }
    if (!definitions.length) return null;

    return {
      word: clean,
      definitionSource: 'DictionaryAPI.dev',
      exampleSource: 'DictionaryAPI.dev',
      language: 'en',
      partOfSpeech: partOfSpeech || 'unknown',
      definitions,
      examples: examples.length ? examples : undefined,
      pronunciation:
        (typeof first.phonetic === 'string' ? first.phonetic.slice(0, 200) : undefined) ||
        (Array.isArray(first.phonetics) ? first.phonetics.find((item: { text?: unknown } | null) => typeof item?.text === 'string')?.text?.slice(0, 200) : undefined)
    };
  }
}
