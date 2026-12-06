import { expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { InteractiveText } from '../src/content/overlay/InteractiveText';
vi.mock('../src/content/overlay/usePhraseSuggestions', () => ({
  usePhraseSuggestions: (texts: string[]) => Object.fromEntries(texts.map(text => [text, [{
    phrase: 'GET OUT', canonical: 'get out', startToken: 5, endToken: 6,
  }]])),
}));
function render(text: string) {
  return renderToStaticMarkup(<InteractiveText text={text} marks renderWord={(word) => <button>{word}</button>}
    onPhrase={() => {}} onMarkPhrase={() => {}} />);
}
it('does not place a source line break inside an inline-block phrase', () => {
  for (const newline of ['\n', '\r\n']) {
    const html = render(`NO BENDING. WE NEED TO GET${newline}OUT OF THIS CANYON.`);
    expect(html).not.toContain('lb-phrase-group');
    expect(html).toContain(`</span>${newline}<span`);
    expect(html.indexOf('GET')).toBeLessThan(html.indexOf('OUT'));
  }
});
it('keeps phrase controls for words on the same source line', () => {
  expect(render('NO BENDING. WE NEED TO GET OUT OF THIS CANYON.')).toContain('lb-phrase-group');
});
