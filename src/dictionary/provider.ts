import type { DictionaryEntry } from '@/shared/types';

export interface DictionaryProvider {
  id: string;
  lookup(word: string): Promise<DictionaryEntry | null>;
}
