import type { DictionaryEntry, VocabularyEntry } from '@/shared/types';

export function mergeVocabularyEnrichment(
  existing: VocabularyEntry | undefined,
  dictionary: DictionaryEntry,
  now = Date.now()
): VocabularyEntry | null {
  if (!existing) return null;
  return {
    ...existing,
    pronunciation: dictionary.pronunciation ?? existing.pronunciation,
    partOfSpeech: dictionary.partOfSpeech ?? existing.partOfSpeech,
    definitions: existing.definitionSource === 'personal' ? existing.definitions : dictionary.definitions.length ? dictionary.definitions : existing.definitions,
    exampleSource: existing.exampleSource === 'personal' ? 'personal' : dictionary.examples?.length ? dictionary.exampleSource : existing.exampleSource,
    examples: existing.exampleSource === 'personal' ? existing.examples : dictionary.examples?.length ? dictionary.examples : existing.examples,
    definitionSource: existing.definitionSource === 'personal' ? 'personal' : dictionary.definitionSource ?? existing.definitionSource,
    chineseMeaning: dictionary.chineseMeaning ?? existing.chineseMeaning,
    updatedAt: now
  };
}
