import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PhrasePicker } from '../src/content/overlay/PhrasePicker';
import { PhraseSuggestionButtons } from '../src/content/overlay/PhraseSuggestions';
import type { VocabContext } from '../src/shared/types';

const context: VocabContext = {
  sourceText: 'We figured out the answer.', platform: 'youtube',
  videoTitle: 'Example', url: 'https://www.youtube.com/watch?v=example',
  timestamp: 10, savedAt: 100
};

describe('suggested phrase UI', () => {
  it('preselects the validated picker range', () => {
    const html = renderToStaticMarkup(<PhrasePicker
      context={context}
      initialSelection={{ startToken: 1, endToken: 2 }}
      onClose={() => undefined}
    />);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(2);
    expect(html).toContain('figured out');
  });

  it('keeps the existing manual picker empty when no suggestion is supplied', () => {
    const html = renderToStaticMarkup(<PhrasePicker
      context={context}
      onClose={() => undefined}
    />);
    expect(html).not.toContain('aria-pressed="true"');
    expect(html).toContain('请选择首词。');
  });

  it('renders suggestions as accessible buttons without saving', () => {
    const html = renderToStaticMarkup(<PhraseSuggestionButtons suggestions={[{
      phrase: 'figured out', canonical: 'figure out', startToken: 1, endToken: 2,
      matchKind: 'inflected', source: 'wordnet'
    }]} onSelect={() => undefined} />);
    expect(html).toContain('Suggested phrase: figured out');
    expect(html).toContain('<button');
    expect(html).not.toContain('Saved');
  });
});
