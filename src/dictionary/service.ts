import type { DictionaryEntry } from '@/shared/types';
import { DictionaryApiProvider } from './dictionary-api';
import { DatamuseProvider } from './datamuse';
import { lookupFunctionWord } from './function-words';

const dictionaryProvider = new DictionaryApiProvider();
const fallbackProvider = new DatamuseProvider();
const dictionaryCache = new Map<string, DictionaryEntry | null>();

export async function lookupEnglishWord(word: string, signal?: AbortSignal): Promise<DictionaryEntry | null> {
  const key = word.trim().toLowerCase();
  if (!key) return null;
  if (dictionaryCache.has(key)) return dictionaryCache.get(key) ?? null;

  const primary = await dictionaryProvider.lookup(key, signal).catch(() => null);
  signal?.throwIfAborted();
  const entry = primary ?? await fallbackProvider.lookup(key, signal).catch(() => null);
  signal?.throwIfAborted();
  if (!entry) return null;
  dictionaryCache.set(key, entry);

  if (dictionaryCache.size > 500) {
    const first = dictionaryCache.keys().next().value;
    if (first) dictionaryCache.delete(first);
  }
  return entry;
}

export async function lookupDictionaryWord(
  word: string,
  access: { onlineDictionary: boolean; local: DictionaryEntry | null; dictionarySignal?: AbortSignal }
): Promise<DictionaryEntry | null> {
  const entry = lookupFunctionWord(word) ?? (access.onlineDictionary
    ? await lookupEnglishWord(word, access.dictionarySignal) ?? access.local
    : access.local);
  if (access.onlineDictionary) access.dictionarySignal?.throwIfAborted();
  if (!entry) return null;
  const exampleEntry = entry.examples?.length ? entry : access.local;
  return { ...entry, examples: exampleEntry?.examples, exampleSource: exampleEntry?.exampleSource };
}
