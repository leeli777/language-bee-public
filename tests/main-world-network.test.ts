import { mainWorldSource } from './main-world-source';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
const source = mainWorldSource;
function realm(hostname: string, fetcher: typeof fetch) {
  const win = Object.assign(new EventTarget(), { location: { hostname, href: `https://${hostname}/watch${hostname.includes('netflix') ? '/100' : '?v=A'}`, pathname: hostname.includes('netflix') ? '/watch/100' : '/watch' }, fetch: fetcher });
  class XHR extends EventTarget { open(_method: string, _url: string) {} send() {} }
  runInNewContext(source, { window: win, document: { querySelector: () => null }, XMLHttpRequest: XHR, URL, CustomEvent, TextDecoder, console: { log() {}, warn() {} }, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, AbortSignal, location: win.location });
  return Object.assign(win, { XHR });
}
it('returns media streams immediately without cloning or broadcasting Netflix binary segments', async () => {
  let finish!: () => void;
  const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array([255])); finish = () => controller.close(); } });
  const response = new Response(body, { headers: { 'content-type': 'application/octet-stream' } });
  const clone = vi.spyOn(response, 'clone');
  const win = realm('www.netflix.com', vi.fn(async () => response)); const event = vi.fn();
  win.addEventListener('language-bee-netflix-subtitle', event);
  expect(await win.fetch('https://segment.nflxvideo.net/range/0-65535?o=1')).toBe(response);
  expect(clone).not.toHaveBeenCalled(); expect(event).not.toHaveBeenCalled(); finish();
});
it('reads known subtitle responses asynchronously and broadcasts only after the bounded read', async () => {
  let finish!: () => void;
  const body = new ReadableStream<Uint8Array>({ start(controller) { finish = () => { controller.enqueue(new TextEncoder().encode('WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nSynthetic caption.')); controller.close(); }; } });
  const response = new Response(body, { headers: { 'content-type': 'text/vtt' } });
  const win = realm('www.netflix.com', vi.fn(async () => response)), event = vi.fn();
  win.addEventListener('language-bee-netflix-subtitle', event);
  expect(await win.fetch('https://caption.nflxvideo.net/subtitle?o=1')).toBe(response);
  expect(event).not.toHaveBeenCalled(); finish(); await vi.waitFor(() => expect(event).toHaveBeenCalledOnce());
});
it('rejects a pending YouTube response from a previous generation, even after A → B → A', async () => {
  let resolve!: (response: Response) => void;
  const win = realm('www.youtube.com', vi.fn(() => new Promise<Response>(done => { resolve = done; }))), event = vi.fn();
  win.addEventListener('language-bee-youtube-caption', event);
  const pending = win.fetch('https://www.youtube.com/api/timedtext?v=A&lang=en');
  win.location.href = 'https://www.youtube.com/watch?v=B'; win.dispatchEvent(new Event('yt-navigate-finish'));
  win.location.href = 'https://www.youtube.com/watch?v=A'; win.dispatchEvent(new Event('yt-navigate-finish'));
  const response = new Response('old response'); const clone = vi.spyOn(response, 'clone'); resolve(response);
  expect(await pending).toBe(response); expect(clone).not.toHaveBeenCalled(); expect(event).not.toHaveBeenCalled();
});

it.each(['fetch', 'xhr'])('filters other movie IDs on Netflix playapi via %s', async method => {
  const win = realm('www.netflix.com', vi.fn(async input => Response.json({ movieId: String(input).endsWith('/match') ? 100 : 200 })));
  const event = vi.fn();
  win.addEventListener('language-bee-netflix-metadata', event);
  for (const suffix of ['other', 'match']) {
    const url = 'https://www.netflix.com/playapi/' + suffix;
    if (method === 'fetch') await win.fetch(url);
    else {
      const xhr = new win.XHR();
      xhr.open('GET', url);
      xhr.send();
      Object.assign(xhr, { responseText: JSON.stringify({ movieId: suffix === 'match' ? 100 : 200 }) });
      xhr.dispatchEvent(new Event('load'));
    }
  }
  await vi.waitFor(() => expect(event).toHaveBeenCalledOnce());
  expect(event.mock.calls[0][0].detail.movieId).toBe('100');
});
