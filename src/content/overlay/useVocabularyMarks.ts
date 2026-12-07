import { watchLocalStorage } from '@/shared/extension-context';
import { useCallback, useEffect, useRef, useState } from 'react';
import { readVocabularyMarks, type VocabularyMark } from '@/shared/messages';
import { EMPTY_MARKS } from './vocabularyHighlight';

export function useVocabularyMarks() {
  const [items, setItems] = useState(EMPTY_MARKS);
  const refreshMarks = useRef<() => void>();
  const updateWordMark = useCallback((key: string, saved: boolean) => {
    if (!refreshMarks.current) return;
    const mark: VocabularyMark = { key, marked: saved, status: 'learning' };
    setItems(previous => ({ ...previous, [key]: mark }));
    // Read back the committed state even if the storage notice already arrived.
    refreshMarks.current();
  }, []);

  useEffect(() => {
    let alive = true;
    let sequence = 0;
    const refresh = async () => {
      const id = ++sequence;
      try {
        const result = await readVocabularyMarks();
        if (alive && id === sequence) setItems(Object.fromEntries(result.map(item => [item.key, item])));
      } catch { /* Existing marks remain until the next successful refresh. */ }
    };
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes.language_bee_vocabulary_revision) void refresh();
    };
    const stopWatchingStorage = watchLocalStorage(changed);
    refreshMarks.current = refresh;
    void refresh();
    return () => {
      alive = false;
      refreshMarks.current = undefined;
      stopWatchingStorage();
    };
  }, []);
  return { vocabulary: items, updateWordMark };
}
