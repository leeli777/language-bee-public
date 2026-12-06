import type { PhraseSelection } from '@/vocabulary/phrases';
import type { PhraseSuggestion } from '@/vocabulary/local-phrases';

export function PhraseSuggestionButtons({ suggestions, onSelect, className = '' }: {
  suggestions: readonly PhraseSuggestion[];
  onSelect: (selection: PhraseSelection) => void;
  className?: string;
}) {
  if (!suggestions.length) return null;
  return <div className={`lb-phrase-suggestions ${className}`.trim()}>
    {suggestions.map(suggestion => <button
      key={`${suggestion.startToken}:${suggestion.endToken}:${suggestion.canonical}`}
      className="lb-phrase-suggestion"
      aria-label={`Suggested phrase: ${suggestion.phrase}`}
      onClick={() => onSelect({
        startToken: suggestion.startToken,
        endToken: suggestion.endToken
      })}
    >Suggested phrase: {suggestion.phrase}</button>)}
  </div>;
}
