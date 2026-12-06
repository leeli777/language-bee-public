import type { ReactNode } from 'react';
import { usePhraseSuggestions } from './usePhraseSuggestions';
import type { PhraseSuggestion } from '@/vocabulary/local-phrases';

// A conservative UI allowlist, separate from the detector's broader lexicon.
const COMMON = new Set('make sense|figure out|find out|give up|come up|come back|go back|go on|get up|get out|get back|take off|take over|take care|look for|look after|look up|look out|put on|put off|put up with|turn on|turn off|turn out|work out|carry on|end up|pick up|bring up|break down|run out|run into|set up|show up|take for granted|get along|come across|hold on|let go|keep up|deal with|point out'.split('|'));
export function InteractiveText({ text, marks, renderWord, onPhrase, onMarkPhrase, isMarked }: {
  text: string; marks: boolean; renderWord: (word: string, index: number) => ReactNode;
  onPhrase: (phrase: PhraseSuggestion, anchor: HTMLButtonElement) => void;
  onMarkPhrase: (phrase: PhraseSuggestion) => void;
  isMarked?: (phrase: string) => boolean;
}) {
  const map = usePhraseSuggestions(marks ? [text] : []);
  const tokens = text.trim().split(/\s+/);
  const spaces = [...text.trim().matchAll(/\s+/g)].map(match => match[0]);
  // A multiline inline-block aligns by its last baseline, lifting earlier
  // words above the surrounding sentence. Preserve source breaks outside groups.
  const suggestions = (map[text] ?? []).filter(item => COMMON.has(item.canonical)
    && !spaces.slice(item.startToken, item.endToken).some(space => /[\r\n]/.test(space))).slice(0, 2);
  const nodes: ReactNode[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const phrase = suggestions.find(item => item.startToken === i);
    if (i) nodes.push(spaces[i - 1] ?? ' ');
    if (!phrase) { nodes.push(<span className="lb-token" key={i}>{renderWord(tokens[i], i)}</span>); continue; }
    const start = i;
    nodes.push(<span className="lb-phrase-group" key={i}>
      <button type="button" className={'lb-phrase-mark' + (isMarked?.(phrase.phrase) ? ' is-saved' : '')}
        aria-label={`短语释义：${phrase.phrase}`} title={phrase.phrase}
        onClick={event => { event.stopPropagation(); onPhrase(phrase, event.currentTarget); }}
        onContextMenu={event => { event.preventDefault(); event.stopPropagation(); onMarkPhrase(phrase); }} />
      {tokens.slice(start, phrase.endToken + 1).map((token, offset) => <span className="lb-token" key={offset}>{offset > 0 ? spaces[start + offset - 1] : ''}{renderWord(token, start + offset)}</span>)}
    </span>);
    i = phrase.endToken;
  }
  return <span className="lb-interactive-text">{nodes}</span>;
}
