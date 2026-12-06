// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SubtitleOverlay } from '../src/content/overlay/SubtitleOverlay';
import { DEFAULT_PREFERENCES, type DictionaryEntry } from '../src/shared/types';
import { sendMessage } from '../src/shared/messages';

vi.mock('../src/shared/messages', () => ({ sendMessage: vi.fn() }));
vi.mock('../src/shared/ui/SpeakButton', () => ({ SpeakButton: () => null }));
let host: HTMLDivElement, anchor: HTMLButtonElement, root: Root;
let entry: DictionaryEntry | null;
let fail: boolean;
let pending: boolean;
class Media extends EventTarget {
  paused = false; seeking = false; currentTime = 12;
  pause = vi.fn(() => { this.paused = true; });
  play = vi.fn(async () => { this.paused = false; this.dispatchEvent(new Event('play')); });
}
let media: Media;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('chrome', { storage: { onChanged: { addListener: vi.fn(), removeListener: vi.fn() } } });
  entry = { word: 'figure', language: 'en', partOfSpeech: 'verb', definitions: ['To understand or solve a problem.'] };
  fail = false; pending = false; media = new Media();
  vi.mocked(sendMessage).mockImplementation(async message => {
    if (message.type === 'GET_VOCABULARY_MARKS') return { marks: [] };
    if (message.type === 'GET_VOCABULARY_PROFILE') return { profile: {} };
    if (message.type === 'LOOKUP_LOCAL_WORD' || message.type === 'LOOKUP_WORD') {
      if (pending) return new Promise(() => {});
      if (fail) throw new Error('Dictionary unavailable');
      return { entry };
    }
    return {};
  });
  host = document.createElement('div'); document.body.append(host);
  anchor = document.createElement('button'); anchor.textContent = 'figure'; document.body.append(anchor);
  anchor.getBoundingClientRect = () => ({ left: 700, top: 300, right: 750, bottom: 324, width: 50, height: 24 }) as DOMRect;
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); anchor.remove(); vi.clearAllMocks(); vi.unstubAllGlobals(); });
async function open() {
  await act(async () => root.render(<SubtitleOverlay primary={null} secondary={null} prefs={DEFAULT_PREFERENCES} platform="youtube"
    currentTime={() => 12} neighbors={() => ({})} getVideo={() => media as unknown as HTMLVideoElement}
    request={{ text: 'figure', kind: 'word', anchor, context: { sourceText: 'We figure out the problem.', platform: 'youtube', videoTitle: 'Fixture', url: 'https://www.youtube.com/watch?v=fixture', timestamp: 12, savedAt: 0 } }} />));
}
async function click(selector: string) { await act(async () => { host.querySelector(selector)!.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); }
it.each([false, true])('restores only the pause borrowed by lookup (initially paused: %s)', async paused => {
  media.paused = paused; await open();
  expect(media.paused).toBe(true);
  expect(host.querySelector('.lb-brief-definition')?.textContent).toContain('understand');
  await click('[aria-label="关闭释义"]');
  expect(host.querySelector('[role=dialog]')).toBeNull();
  expect(media.play).toHaveBeenCalledTimes(paused ? 0 : 1);
  expect(document.activeElement).toBe(anchor);
});
it('clears on native seek and cannot later resume playback from Escape', async () => {
  await open();
  await act(async () => { media.dispatchEvent(new Event('seeking')); });
  expect(host.querySelector('[role=dialog]')).toBeNull();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(media.play).not.toHaveBeenCalled();
});
it('keeps loading dismissible and bounds a long definition', async () => {
  pending = true; await open(); expect(host.textContent).toContain('正在查词');
  await click('[aria-label="关闭释义"]'); expect(media.play).toHaveBeenCalledOnce();
  pending = false; entry!.definitions = ['A long definition. '.repeat(500)]; await open();
  expect(Number.parseFloat((host.querySelector('.lb-lookup-card') as HTMLElement).style.maxHeight)).toBeLessThanOrEqual(420);
  expect(host.querySelector('[aria-label="关闭释义"]')).not.toBeNull();
});
it('distinguishes an empty result from a failed request and retries within the same borrowed pause', async () => {
  entry = null; await open(); expect(host.textContent).toContain('暂未找到可靠释义');
  fail = true; await open(); expect(host.textContent).toContain('词典暂不可用');
  const retry = [...host.querySelectorAll('button')].find(button => button.textContent === '重试查词')!;
  fail = false; entry = { word: 'figure', language: 'en', partOfSpeech: '', definitions: ['Recovered definition.'] };
  await act(async () => { retry.click(); });
  expect(host.textContent).toContain('Recovered definition.');
  expect(media.play).not.toHaveBeenCalled();
  await click('[aria-label="关闭释义"]'); expect(media.play).toHaveBeenCalledOnce();
});

it('waits for the final word entry and never paints a provisional local definition', async () => {
  let finish!: (result: { entry: DictionaryEntry }) => void;
  const final = new Promise<{ entry: DictionaryEntry }>(resolve => { finish = resolve; });
  const normal = vi.mocked(sendMessage).getMockImplementation()!;
  vi.mocked(sendMessage).mockImplementation(message =>
    message.type === 'LOOKUP_WORD' ? final : normal(message));
  await open();
  expect.soft(host.textContent).toContain('正在查词');
  expect.soft(host.querySelector('.lb-brief-definition')).toBeNull();
  await act(async () => finish({ entry: { ...entry!, definitions: ['Final online definition.'], chineseMeaning: '最终释义' } }));
  expect(host.querySelector('.lb-brief-definition')?.textContent).toContain('Final online definition.');
  expect(host.textContent).toContain('最终释义');
  expect(sendMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'LOOKUP_LOCAL_WORD' }));
});

it('discards a late result after a lookup is closed and reopened', async () => {
  let finish!: (result: { entry: DictionaryEntry }) => void;
  const stale = new Promise<{ entry: DictionaryEntry }>(resolve => { finish = resolve; });
  const normal = vi.mocked(sendMessage).getMockImplementation()!;
  let first = true;
  vi.mocked(sendMessage).mockImplementation(message => {
    if (message.type === 'LOOKUP_WORD' && first) {
      first = false;
      return stale;
    }
    return normal(message);
  });
  await open();
  await click('[aria-label="关闭释义"]');
  await open();
  await act(async () => finish({ entry: { ...entry!, definitions: ['Stale definition.'] } }));
  expect(host.querySelector('.lb-brief-definition')?.textContent).toContain('understand');
});

it('shows a packaged definition once if the complete request fails', async () => {
  const normal = vi.mocked(sendMessage).getMockImplementation()!;
  vi.mocked(sendMessage).mockImplementation(message =>
    message.type === 'LOOKUP_WORD' ? Promise.reject(new Error('Worker lookup failed')) : normal(message));
  await open();
  expect(host.querySelector('.lb-brief-definition')?.textContent).toContain('understand');
  expect(host.textContent).not.toContain('词典暂不可用');
});
