// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { YouTubeAdapter } from '../src/content/adapters/youtube';
it('advertises only real tracks and never silently invents a Chinese translation request', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('location', new URL('https://www.youtube.com/watch?v=current'));
  vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => path } });
  const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
  const adapter = new YouTubeAdapter();
  try {
    window.dispatchEvent(new CustomEvent('language-bee-youtube-caption', { detail: { lang: 'en', url: 'https://www.youtube.com/api/timedtext?v=current&lang=en', data: JSON.stringify({ events: [{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: 'Synthetic sentence' }] }] }) } }));
    expect((await adapter.getAvailableLanguages()).map(language => language.code)).toEqual(['en']);
    const missing = adapter.fetchSubtitles('zh-Hans');
    await vi.runAllTimersAsync();
    expect(await missing).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  } finally { adapter.destroy(); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); }
});
