import { useEffect, useState } from 'react';
import { readVocabularyMarks, type VocabularyMark } from '@/shared/messages';
export function useVocabularyMarks() {
  const [items, setItems] = useState<Record<string, VocabularyMark>>({});
  useEffect(() => {
    let alive = true; let sequence = 0;
    const refresh = async () => {
      const id = ++sequence;
      try { const result = await readVocabularyMarks();
        if (alive && id === sequence) setItems(Object.fromEntries(result.map(item => [item.key, item])));
      } catch { /* Existing marks remain until the next successful refresh. */ }
    };
    void refresh();
    const changed = (changes: Record<string, chrome.storage.StorageChange>) => { if (changes.language_bee_vocabulary_revision) void refresh(); };
    chrome.storage.onChanged.addListener(changed);
    return () => { alive = false; chrome.storage.onChanged.removeListener(changed); };
  }, []);
  return items;
}
