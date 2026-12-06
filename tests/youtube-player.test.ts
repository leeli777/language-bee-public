// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchYouTubePlayer, type YouTubeLayout } from '../src/content/youtube-player';

let player: HTMLElement;
let video: HTMLVideoElement;
let stop: () => void;
let latest: YouTubeLayout | null;
let playerRect: DOMRect;
const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }) as DOMRect;
const disconnect = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect = disconnect; });
  vi.stubGlobal('innerWidth', 1440); vi.stubGlobal('innerHeight', 900);
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(fn, 1));
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  document.body.innerHTML = '<ytd-masthead></ytd-masthead><div class="html5-video-player"><video></video><div class="ytp-left-controls"></div><div class="ytp-chrome-bottom"></div></div>';
  player = document.querySelector('.html5-video-player')!;
  video = player.querySelector('video')!;
  playerRect = box(24, 100, 900, 506);
  player.getBoundingClientRect = () => playerRect;
  document.querySelector('ytd-masthead')!.getBoundingClientRect = () => box(0, 0, 1440, 56);
  player.querySelector('.ytp-chrome-bottom')!.getBoundingClientRect = () => box(24, playerRect.bottom - 60, 900, 60);
  latest = null;
  stop = watchYouTubePlayer(() => video, value => { latest = value; });
});
afterEach(() => { stop(); document.body.innerHTML = ''; vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
async function update() { await vi.advanceTimersByTimeAsync(5); }
it('anchors to the player, reserves native controls, and places the panel alongside when space permits', async () => {
  await update();
  expect(latest?.player).toEqual({ left: 24, top: 100, width: 900, height: 506 });
  expect(latest?.controlsClearance).toBe(68);
  expect(latest?.panel.left).toBeGreaterThan(924);
  expect(latest?.control?.host.parentElement).toBe(player.querySelector('.ytp-left-controls'));
});
it('follows scroll and hides when the player leaves the viewport', async () => {
  await update();
  playerRect = box(24, -200, 900, 506);
  document.dispatchEvent(new Event('scroll')); await update();
  expect(latest?.player.top).toBe(-200); expect(latest?.clipTop).toBe(256); expect(latest?.visible).toBe(true);
  playerRect = box(24, -600, 900, 506);
  document.dispatchEvent(new Event('scroll')); await update();
  expect(latest?.visible).toBe(false);
});
it('handles fullscreen geometry and keeps a narrow-window panel within the viewport', async () => {
  vi.stubGlobal('innerWidth', 640); vi.stubGlobal('innerHeight', 480);
  playerRect = box(0, 0, 640, 480);
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: player });
  document.dispatchEvent(new Event('fullscreenchange')); await update();
  expect(latest?.clipTop).toBe(0);
  expect(latest?.panel.top).toBe(12);
  expect(latest!.panel.left + latest!.panel.width).toBeLessThanOrEqual(628);
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
});
it('moves only its own control on replacement and removes observers/control on cleanup', async () => {
  await update(); const control = latest!.control!.host;
  const replacement = document.createElement('div'); replacement.className = 'ytp-left-controls';
  player.querySelector('.ytp-left-controls')!.replaceWith(replacement); await update();
  expect(replacement.firstElementChild).toBe(control);
  stop(); expect(control.isConnected).toBe(false); expect(disconnect).toHaveBeenCalled();
  player.append(document.createElement('div')); await update();
  expect(player.querySelector('.language-bee-control')).toBeNull();
});
it('removes the entry when the video is absent and recovers after player replacement', async () => {
  await update(); const firstControl = latest!.control!.host;
  const old = video; video = null as never; old.remove(); await update();
  expect(latest).toBeNull(); expect(firstControl.isConnected).toBe(false);
  video = document.createElement('video'); player.append(video); await update();
  expect(latest?.control?.host).toBe(firstControl);
});
