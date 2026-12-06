import { useEffect, useRef, useState } from 'react';
import { suggestLocalPhrases, type PhraseSuggestion } from '@/vocabulary/local-phrases';

type Suggest = (text: string) => Promise<PhraseSuggestion[]>;
type SuggestionMap = Record<string, PhraseSuggestion[]>;

export function createLatestPhraseBatch(suggest: Suggest = suggestLocalPhrases) {
  let generation = 0;
  return {
    invalidate() { generation += 1; },
    async load(texts: readonly string[]): Promise<SuggestionMap | null> {
      const request = ++generation;
      const unique = [...new Set(texts.filter(Boolean))];
      const entries = await Promise.all(unique.map(async text => [text, await suggest(text)] as const));
      return request === generation ? Object.fromEntries(entries) : null;
    }
  };
}

export function usePhraseSuggestions(texts: readonly string[]): SuggestionMap {
  const [suggestions, setSuggestions] = useState<SuggestionMap>({});
  const coordinator = useRef(createLatestPhraseBatch()).current;
  const key = JSON.stringify(texts);
  useEffect(() => {
    const requested = JSON.parse(key) as string[];
    void coordinator.load(requested).then(result => {
      if (result) setSuggestions(result);
    });
    return () => coordinator.invalidate();
  }, [coordinator, key]);
  return suggestions;
}
