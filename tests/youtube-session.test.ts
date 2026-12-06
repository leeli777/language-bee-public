// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { YouTubeAdapter } from '../src/content/adapters/youtube';
import { SubtitleController } from '../src/content/subtitle-controller';
import { DEFAULT_PREFERENCES } from '../src/shared/types';
let adapter: YouTubeAdapter, controller: SubtitleController, video: HTMLVideoElement;
const observed: Array<string | null> = [];
const navigate = (id: string) => { location.href = 'https://www.youtube.com/watch?v=' + id; };
function caption(id: string, text: string, lang = 'en') {
  window.dispatchEvent(new CustomEvent('language-bee-youtube-caption', { detail: {
    lang, url: `https://www.youtube.com/api/timedtext?v=${id}&lang=${lang}`,
    data: JSON.stringify({ events: [{ tStartMs: 10000, dDurationMs: 3000, segs: [{ utf8: text }] }, { tStartMs: 16000, dDurationMs: 2000, segs: [{ utf8: 'Next cue' }] }] })
  } }));
}
function tick(time = 11) { video.currentTime = time; video.dispatchEvent(new Event('timeupdate')); }
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('location', new URL('https://www.youtube.com/watch?v=A'));
  vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => path } });
  document.body.innerHTML = '<video class="html5-main-video" id="preview"></video><div id="movie_player"><video class="html5-main-video"></video></div>';
  video = document.querySelector('#movie_player video')!;
  video.playbackRate = 1.75;
  adapter = new YouTubeAdapter(); controller = new SubtitleController(adapter, DEFAULT_PREFERENCES);
  observed.length = 0; controller.setUpdateCallback(primary => observed.push(primary?.text ?? null));
});
afterEach(() => { controller.cleanup(); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });
it('discovers English after the startup window and after a Chinese track, without continuous polling', async () => {
  const initializing = controller.initialize(); await vi.runAllTimersAsync(); await initializing;
  expect(vi.getTimerCount()).toBe(0);
  caption('A', '中文先到', 'zh-Hans'); await vi.runAllTimersAsync();
  caption('A', 'Late English'); await vi.runAllTimersAsync(); tick();
  expect(observed).toContain('Late English');
  expect(controller.transcript()[0].text).toBe('Late English');
  expect(vi.getTimerCount()).toBe(0);
  expect(adapter.getVideoElement()).toBe(video);
});
it('keeps new-video captions that precede the navigation-finish reset and rejects old responses', async () => {
  caption('A', 'First'); await controller.initialize();
  navigate('B'); caption('B', 'New before reset'); await controller.resetSession(); await vi.runAllTimersAsync();
  tick(); caption('A', 'Wrong old response');
  expect(controller.transcript()[0].text).toBe('New before reset');
  expect(observed.at(-1)).toBe('New before reset');
  navigate('C'); caption('C', 'Third'); await controller.resetSession();
  caption('B', 'Late second'); expect(controller.transcript()[0].text).toBe('Third');
  navigate('A'); await controller.resetSession(); await vi.runAllTimersAsync();
  expect(controller.transcript()[0].text).toBe('First');
});
it('retains the native playback speed on initial attachment, navigation and unrelated preferences', async () => {
  caption('A', 'Speed'); await controller.initialize(); expect(video.playbackRate).toBe(1.75);
  await controller.resetSession(); expect(video.playbackRate).toBe(1.75);
  await controller.updatePreferences({ ...DEFAULT_PREFERENCES, fontSize: 30 }); expect(video.playbackRate).toBe(1.75);
  await controller.updatePreferences({ ...DEFAULT_PREFERENCES, playbackSpeed: .75 }); expect(video.playbackRate).toBe(.75);
});
it.each([-3, 0, 3])('applies offset %s exactly once to transcript, previous, next and repeat', async offset => {
  caption('A', 'Offset'); await controller.updatePreferences({ ...DEFAULT_PREFERENCES, subtitleOffset: offset }); await controller.initialize();
  tick(10 - offset + .5); controller.repeat(); expect(video.currentTime).toBe(10 - offset);
  controller.seek(10); expect(video.currentTime).toBe(10 - offset);
  tick(10 - offset + .5); controller.next(); expect(video.currentTime).toBe(16 - offset);
  tick(16 - offset + .5); controller.previous(); expect(video.currentTime).toBe(10 - offset);
  tick(16 - offset + 1.5); controller.previous(); expect(video.currentTime).toBe(16 - offset);
});
it('rejects unidentified, mismatched-language and malformed bridge data', async () => {
  caption('A', 'Valid'); await controller.initialize();
  for (const detail of [{ lang: 'en', data: 'x', url: 'https://www.youtube.com/api/timedtext?lang=en' }, { lang: 'en', data: 'x', url: 'https://other.invalid/api/timedtext?v=A&lang=en' }, null]) {
    window.dispatchEvent(new CustomEvent('language-bee-youtube-caption', { detail }));
  }
  expect(controller.transcript()[0].text).toBe('Valid');
});

it('keeps native captions received while an initial track download resolves empty', async () => {
  window.dispatchEvent(new CustomEvent('language-bee-youtube-tracks', { detail: { videoId: 'A', data: { videoDetails: { videoId: 'A' }, captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: 'en', baseUrl: 'https://www.youtube.com/api/timedtext?v=A&lang=en' }] } } } } }));
  let resolve!: (response: Response) => void;
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(done => { resolve = done; })));
  const initial = adapter.fetchSubtitles('en');
  caption('A', 'Fresh native captions');
  resolve(new Response(JSON.stringify({ events: [] })));
  expect((await initial)[0].text).toBe('Fresh native captions');
  await controller.initialize(); tick();
  expect(controller.transcript()[0].text).toBe('Fresh native captions');
});

function nativeTranscript(videoId: string, text: string) {
  const targetId = 'PAmodern_transcript_view';
  const marker = {
    panelId: targetId,
    onTap: { innertubeCommand: { watchEndpoint: { videoId, startTimeSeconds: 10 } } },
    item: { timelineItemViewModel: { contentItems: [{ transcriptSegmentViewModel: { simpleText: text } }] } },
  };
  const contents = [{ itemSectionRenderer: { contents: [{ macroMarkersPanelItemViewModel: marker }] } }];
  const data = { content: { engagementPanelSectionListRenderer: {
    content: { sectionListRenderer: { targetId, contents } },
  } } };
  window.dispatchEvent(new CustomEvent('language-bee-youtube-transcript-panel', {
    detail: { videoId, text: JSON.stringify(data) },
  }));
}

it('uses native transcript only when selected, prefers real captions and ignores stale panels across navigation', async () => {
  const initialize = controller.initialize();
  await vi.runAllTimersAsync();
  await initialize;
  nativeTranscript('A', 'Native transcript reading');
  expect(controller.transcript()).toEqual([]);
  expect(controller.transcript(true)[0].text).toBe('Native transcript reading');
  expect(controller.practiceUnavailable(controller.transcript(true)[0])).toBeTruthy();

  caption('A', 'Timedtext priority');
  await vi.runAllTimersAsync();
  expect(controller.transcript(true)[0].text).toBe('Timedtext priority');

  navigate('B');
  const reset = controller.resetSession();
  await vi.runAllTimersAsync();
  await reset;
  nativeTranscript('A', 'Previous video');
  expect(controller.transcript(true)).toEqual([]);
});

it('keeps all manual lines through an ASR response and through the end of the first overlap', async () => {
  const publish = (kind: string, events: unknown[]) => window.dispatchEvent(new CustomEvent('language-bee-youtube-caption', { detail: {
    lang: 'en', url: 'https://www.youtube.com/api/timedtext?v=A&lang=en' + kind,
    data: JSON.stringify({ events })
  } }));
  publish('', [
    { tStartMs: 10000, dDurationMs: 3000, segs: [{ utf8: 'First speaker\nsecond line' }] },
    { tStartMs: 11000, dDurationMs: 5000, segs: [{ utf8: 'Second speaker' }] }
  ]);
  await controller.initialize();
  tick(12);
  expect(observed.at(-1)).toBe('First speaker\nsecond line\nSecond speaker');
  publish('&kind=asr', [{ tStartMs: 11000, dDurationMs: 4000, segs: [{ utf8: 'Rolling ASR' }] }]);
  tick(14);
  expect(observed.at(-1)).toBe('Second speaker');
  video.dispatchEvent(new Event('seeking'));
  tick(12);
  expect(observed.at(-1)).toBe('First speaker\nsecond line\nSecond speaker');
});

it('reads multiline initial metadata containing quoted delimiters and selects manual over later ASR', async () => {
  adapter.destroy();
  const initial = document.createElement('script');
  initial.textContent = 'window["ytInitialPlayerResponse"] = ' + JSON.stringify({
    videoDetails: { videoId: 'A', title: 'A quote: "};"' },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [
      { languageCode: 'en', baseUrl: 'https://www.youtube.com/api/timedtext?v=A&lang=en' },
      { languageCode: 'en', kind: 'asr', baseUrl: 'https://www.youtube.com/api/timedtext?v=A&lang=en&kind=asr' }
    ] } }
  }, null, 2) + ';';
  document.body.append(initial);
  const fetch = vi.fn(async () => new Response(JSON.stringify({ events: [] })));
  vi.stubGlobal('fetch', fetch);
  adapter = new YouTubeAdapter();
  controller = new SubtitleController(adapter, DEFAULT_PREFERENCES);
  await adapter.fetchSubtitles('en');
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0]?.[0].searchParams.has('kind')).toBe(false);
});
