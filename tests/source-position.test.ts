// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { restoreSourcePosition } from '../src/content/source-position';
import { contextSourceUrl } from '../src/vocabulary/source-url';
import type { SubtitleAdapter, VocabContext } from '../src/shared/types';
afterEach(() => { vi.useRealTimers(); window.history.replaceState(null, '', '/'); });
it('creates timestamp links for both platforms without altering stored context', () => {
  const context = { platform: 'netflix', url: 'https://www.netflix.com/watch/100', timestamp: 85.5 } as VocabContext;
  expect(contextSourceUrl(context)).toBe('https://www.netflix.com/watch/100?lb_time=85');
  expect(context.url).not.toContain('lb_time');
  expect(contextSourceUrl({ ...context, platform:'youtube',url:'https://www.youtube.com/watch?v=fixture' })).toContain('&t=85');
});
it('waits for media readiness, confirms the seek, then consumes the request', async () => {
  vi.useFakeTimers(); window.history.replaceState(null, '', '/watch/100?lb_time=85');
  const video = { readyState:0,duration:1000,currentTime:0,seeking:false,pause:vi.fn() };
  const seekTo = vi.fn(time => { video.currentTime = time; });
  const stop = restoreSourcePosition({ platform:'netflix',getVideoElement:()=>video,seekTo } as unknown as SubtitleAdapter);
  await vi.advanceTimersByTimeAsync(1000); expect(seekTo).not.toHaveBeenCalled();
  video.readyState = 1; await vi.advanceTimersByTimeAsync(1500);
  expect(seekTo).toHaveBeenCalledTimes(1); expect(seekTo).toHaveBeenCalledWith(85); expect(video.pause).toHaveBeenCalled();
  expect(window.location.search).toBe(''); stop();
});
it('does not seek ordinary links or follow a requested seek into another episode', async () => {
  vi.useFakeTimers(); const seekTo = vi.fn();
  const adapter = { platform:'netflix', getVideoElement:()=>({readyState:1,duration:1000,currentTime:0}), seekTo } as unknown as SubtitleAdapter;
  restoreSourcePosition(adapter); await vi.advanceTimersByTimeAsync(1000); expect(seekTo).not.toHaveBeenCalled();
  window.history.replaceState(null, '', '/watch/100?lb_time=85'); restoreSourcePosition(adapter);
  window.history.replaceState(null, '', '/watch/200'); await vi.advanceTimersByTimeAsync(1000); expect(seekTo).not.toHaveBeenCalled();
});
