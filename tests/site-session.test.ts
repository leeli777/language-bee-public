import { afterEach, expect, it, vi } from 'vitest';
import { normalizePreferences } from '../src/shared/preferences';
import { siteEnabled } from '../src/shared/site-preferences';
import { watchSessions } from '../src/content/session-watch';
afterEach(() => vi.useRealTimers());
it('defaults YouTube on, Netflix on, and preserves explicit choices', () => {
 expect(siteEnabled({},'youtube')).toBe(true);
 expect(siteEnabled({youtubeEnabled:false},'youtube')).toBe(false);
 expect(siteEnabled({youtubeEnabled:false},'netflix')).toBe(true);
 expect(siteEnabled({netflixEnabled:false},'netflix')).toBe(false);
 expect(siteEnabled({netflixEnabled:true},'netflix')).toBe(true);
});
it.each([
  [undefined, true],
  [{ youtubeEnabled: false }, true],
  [{ netflixEnabled: false }, false],
  [{ netflixEnabled: true }, true],
])('normalizes Netflix preference %j to %s', (stored, enabled) => {
  expect(normalizePreferences(stored).netflixEnabled).toBe(enabled);
});
it('detects event and silent history changes once and stops on cleanup', () => {
 vi.useFakeTimers();
 const target=new EventTarget(); let url='https://www.youtube.com/watch?v=one';
 const change=vi.fn();
 const stop=watchSessions(target,()=>url,change);
 url='https://www.youtube.com/watch?v=one&t=12'; vi.advanceTimersByTime(500); expect(change).not.toHaveBeenCalled();
 url='https://www.youtube.com/watch?v=two'; target.dispatchEvent(new Event('yt-navigate-finish')); vi.advanceTimersByTime(500); expect(change).toHaveBeenCalledTimes(1);
 url='https://www.youtube.com/watch?v=three'; vi.advanceTimersByTime(500); expect(change).toHaveBeenCalledTimes(2);
 stop(); url='https://www.youtube.com/watch?v=four'; target.dispatchEvent(new Event('popstate')); vi.advanceTimersByTime(1000); expect(change).toHaveBeenCalledTimes(2);
});
it('rearms monitoring after a cached page returns without accumulating timers', async () => {
 const { watchPageSessions } = await import('../src/content/session-watch');
 vi.useFakeTimers(); const target=new EventTarget(); let url='https://www.netflix.com/watch/1'; const changed=vi.fn();
 const stop=watchPageSessions(target,()=>url,changed);
 target.dispatchEvent(new Event('pagehide')); expect(vi.getTimerCount()).toBe(0);
 target.dispatchEvent(new Event('pageshow')); target.dispatchEvent(new Event('pageshow')); expect(vi.getTimerCount()).toBe(1);
 url='https://www.netflix.com/watch/2'; vi.advanceTimersByTime(500); expect(changed).toHaveBeenCalledTimes(1);
 stop(); expect(vi.getTimerCount()).toBe(0);
});
