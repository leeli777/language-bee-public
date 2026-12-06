import { afterEach, expect, it, vi } from 'vitest';
import { mainWorldSource } from './main-world-source';
import { runInNewContext } from 'node:vm';
import type { SubtitleCue } from '../src/shared/types';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('marks native multiline Netflix captures estimated and reports the observed clear time', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const player = {
    getMovieId: () => '100', getTimedTextTrackList: () => [{ bcp47: 'en', trackId: 'en' }],
    setTimedTextTrack: () => {}
  };
  const window = Object.assign(new EventTarget(), {
    location: new URL('https://www.netflix.com/watch/100'), fetch: vi.fn(),
    netflix: { appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer: {
      getAllPlayerSessionIds: () => ['test'], getVideoPlayerBySessionId: () => player
    } }) } } } }
  });
  let lines = ['First line', 'second line'];
  const video = Object.assign(new EventTarget(), { currentTime: 10, seeking: false });
  const document = {
    body: {},
    querySelector: (selector: string) => selector === 'video' ? video : {},
    createTreeWalker: () => {
      const nodes = lines.map(textContent => ({ textContent }));
      return { nextNode: () => nodes.shift() };
    }
  };
  class MutationObserver { observe() {} disconnect() {} }
  class XMLHttpRequest { open() {} send() {} }
  const captured: SubtitleCue[] = [];
  const clears: number[] = [];
  window.addEventListener('language-bee-netflix-live-cue', event => captured.push((event as CustomEvent).detail.cue));
  window.addEventListener('language-bee-netflix-live-clear', event => clears.push((event as CustomEvent).detail.time));
  runInNewContext(mainWorldSource, {
    window, document, XMLHttpRequest, MutationObserver, CustomEvent, console,
    NodeFilter: { SHOW_TEXT: 4 }, setTimeout, clearTimeout, setInterval, clearInterval, URL
  });
  window.dispatchEvent(new CustomEvent('language-bee-netflix-request-subtitles', { detail: { language: 'en', movieId: '100', requestId: '1' } }));
  await vi.advanceTimersByTimeAsync(2500);
  expect(captured).toHaveLength(1);
  expect(captured[0]).toMatchObject({ startTime: 10, endTime: 14, endTimeEstimated: true, text: 'First line second line' });
  video.currentTime = 15;
  video.seeking = true;
  lines = ['First line', 'second line'];
  await vi.advanceTimersByTimeAsync(250);
  expect(captured).toHaveLength(1);
  video.seeking = false;
  await vi.advanceTimersByTimeAsync(250);
  expect(captured).toHaveLength(2);
  expect(captured[1].text).toBe('First line second line');
  video.currentTime = 17;
  lines = [];
  await vi.advanceTimersByTimeAsync(250);
  expect(clears).toEqual([17]);
  vi.clearAllTimers();
});

it('routes valid Netflix seeks to the current platform player in milliseconds', () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  let player = { seek: vi.fn(), getMovieId: () => '100', getTimedTextTrackList: () => [] };
  const window = Object.assign(new EventTarget(), {
    location: new URL('https://www.netflix.com/watch/100'), fetch: vi.fn(),
    netflix: { appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer: {
      getAllPlayerSessionIds: () => ['test'], getVideoPlayerBySessionId: () => player
    } }) } } } }
  });
  class MutationObserver { observe() {} disconnect() {} }
  class XMLHttpRequest { open() {} send() {} }
  runInNewContext(mainWorldSource, {
    window, document: { body: {}, querySelector: () => null }, XMLHttpRequest, MutationObserver,
    CustomEvent, console, setTimeout, clearTimeout, setInterval, clearInterval, URL
  });
  const request = (time: unknown) => window.dispatchEvent(new CustomEvent('language-bee-netflix-seek', { detail: { time } }));
  request(12.345678);
  expect(player.seek).toHaveBeenCalledWith(12346);
  const old = player;
  player = { seek: vi.fn(), getMovieId: () => '100', getTimedTextTrackList: () => [] };
  request(20);
  expect(player.seek).toHaveBeenCalledWith(20000);
  expect(old.seek).toHaveBeenCalledTimes(1);
  for (const time of [-1, NaN, Infinity, '10', undefined]) request(time);
  expect(player.seek).toHaveBeenCalledTimes(1);
  vi.clearAllTimers();
});
