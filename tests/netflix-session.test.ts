import { afterEach, describe, expect, it, vi } from 'vitest';
import { mainWorldSource } from './main-world-source';
import { runInNewContext } from 'node:vm';
import { NetflixAdapter } from '../src/content/adapters/netflix';

// Execute the shipped main-world script and real adapter together; only the
// browser/player boundary is simulated. Resetting after the first broadcast
// must not permanently lose track discovery.
const gappedTrack = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nOpening line.\n\n01:00:00.000 --> 01:00:03.000\nFinal line.\n';
const completeTrack = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nOpening line.\n\n00:00:18.000 --> 00:00:20.000\nFinal line.\n';

function setup(full = false, duration = 20, withVideo = true) {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const window = Object.assign(new EventTarget(), {
    location: new URL('https://www.netflix.com/watch/100'),
    fetch: vi.fn(async () => ({ ok: true, text: async () => completeTrack })),
    netflix: { player: { MediaSession: full ? { nested: [{ trackId: 'first-en', urls: [{ url: 'https://fixture.nflxvideo.net/caption.vtt' }] }] } : null }, appContext: { state: { playerApp: { getAPI: () => ({
      videoPlayer: {
        getAllPlayerSessionIds: () => ['current'],
        getVideoPlayerBySessionId: () => player
      }
    }) } } } }
  });
  let tracks: Array<{ trackId: string; bcp47: string; displayName: string; isNoneTrack: boolean; isForcedNarrative?: boolean; trackType?: string; rawTrackType?: string; isSelected?: boolean }> = [{ trackId: 'first-en', bcp47: 'en', displayName: 'English', isNoneTrack: false }];
  let movieId = '100';
  const player = { getMovieId: () => movieId, getTimedTextTrackList: () => tracks, setTimedTextTrack: () => {} };
  const makeVideo = () => Object.assign(new EventTarget(), { duration, currentTime: 0 });
  let video: EventTarget | null = makeVideo();
  const observers: Array<() => void> = [];
  const document = {
    head: { appendChild: () => {} }, body: {},
    createElement: () => ({ remove: () => {} }),
    querySelector: (selector: string) => selector === 'video' ? video : null,
    querySelectorAll: () => []
  };
  class MutationObserver {
    constructor(callback: () => void) { observers.push(callback); }
    observe() {} disconnect() {}
  }
  class XMLHttpRequest { open() {} send() {} }
  vi.stubGlobal('window', window);
  vi.stubGlobal('location', window.location);
  vi.stubGlobal('document', document);
  vi.stubGlobal('MutationObserver', MutationObserver);
  vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => path } });
  const initialVideo = video;
  video = null;
  const adapter = new NetflixAdapter();
  if (withVideo) {
    video = initialVideo;
    observers[0]();
  }
  const originalFetch = window.fetch;
  runInNewContext(mainWorldSource, {
    window, document, XMLHttpRequest, MutationObserver, CustomEvent, console,
    setTimeout, clearTimeout, setInterval, clearInterval, URL, AbortSignal
  });
  return { adapter, window, originalFetch, setMovieId: (id: string) => { movieId = id; }, removeVideo: () => { video = null; observers[0](); }, replaceVideo: () => { video = makeVideo(); observers[0](); return video; }, setTracks: (next: typeof tracks) => { tracks = next; } };
}

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Netflix track discovery after session reset', () => {
  it('keeps initial tracks when the first video appears and signals later replacement', async () => {
    const { adapter, window, replaceVideo } = setup(false, 20, false);
    let changes = 0;
    window.addEventListener('language-bee-session-change', () => { changes += 1; });
    replaceVideo();
    expect(changes).toBe(0);
    const first = adapter.getAvailableLanguages();
    await vi.advanceTimersByTimeAsync(3400);
    expect((await first).map(l => l.code)).toEqual(['en']);
    const replacement = replaceVideo();
    expect(adapter.getVideoElement()).toBe(replacement);
    expect(changes).toBe(1);
  });

  it('receives synchronous player subtitle responses without waiting for timeout', async () => {
    const { adapter } = setup();
    let settled = false;
    void adapter.fetchSubtitles('en').then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(10);
    expect(settled).toBe(true);
  });

  it('keeps the primary language when subscription fetches the active track again', async () => {
    const { adapter } = setup();
    await adapter.fetchSubtitles('en');
    await adapter.fetchSubtitles('en');
    // A secondary-language request removes translation-only tracks, but a
    // repeated primary request must not reclassify the active track that way.
    let responseMode = '';
    const { window } = globalThis;
    window.addEventListener('language-bee-netflix-subtitle-cues', ((event: CustomEvent) => {
      responseMode = event.detail.mode;
    }) as EventListener);
    await adapter.fetchSubtitles('en');
    expect(responseMode).toBe('live');
  });

  it('rediscovers current-player languages after the initial broadcast was cleared', async () => {
    const { adapter, setTracks } = setup();
    expect((await adapter.getAvailableLanguages()).map(l => l.code)).toEqual(['en']);
    adapter.resetSession();
    setTracks([{ trackId: 'second-fr', bcp47: 'fr', displayName: 'French', isNoneTrack: false }]);
    const result = adapter.getAvailableLanguages();
    await vi.advanceTimersByTimeAsync(3400);
    expect((await result).map(l => l.code)).toEqual(['fr']);
  });

  it('retries discovery when the replacement player has no tracks yet', async () => {
    const { adapter, setTracks } = setup();
    adapter.resetSession();
    setTracks([]);
    const result = adapter.getAvailableLanguages();
    await vi.advanceTimersByTimeAsync(600);
    setTracks([{ trackId: 'late-en', bcp47: 'en', displayName: 'English', isNoneTrack: false }]);
    await vi.advanceTimersByTimeAsync(2800);
    expect((await result).map(l => l.code)).toEqual(['en']);
  });
});


describe('complete Netflix subtitle track', () => {
  it('rejects the previous player after the route changes, then accepts the matching episode', async () => {
    const { adapter, window, originalFetch, setMovieId, replaceVideo } = setup(true);
    replaceVideo();
    window.location.pathname = '/watch/200';
    adapter.resetSession();
    expect(await adapter.fetchSubtitles('en')).toEqual([]);
    expect(originalFetch).not.toHaveBeenCalled();
    setMovieId('200');
    expect(await adapter.fetchSubtitles('en')).toHaveLength(2);
  });
  it('clears full transcript on media removal during a route transition', async () => {
    const { adapter, window, replaceVideo, removeVideo } = setup(true);
    replaceVideo();
    await adapter.fetchSubtitles('en');
    let changes = 0;
    window.addEventListener('language-bee-session-change', () => { changes++; adapter.resetSession(); });
    removeVideo();
    expect(adapter.hasCompleteTranscript('en')).toBe(false);
    expect(adapter.getCues('en')).toEqual([]);
    replaceVideo();
    expect(changes).toBe(2);
  });
  it('loads unplayed beginning and end and ignores live DOM overlays afterward', async () => {
    const { adapter, window } = setup(true);
    const cues = await adapter.fetchSubtitles('en');
    expect(cues).toHaveLength(2);
    expect(cues[1].startTime).toBe(18);
    expect(adapter.hasCompleteTranscript('en')).toBe(true);
    window.dispatchEvent(new CustomEvent('language-bee-netflix-live-cue', { detail: { movieId: '100', language: 'en', cue: { id:'live',startTime:1.2,endTime:4,text:'Opening line.' } } }));
    expect(adapter.getCues('en')).toHaveLength(2);
    adapter.resetSession();
    expect(adapter.hasCompleteTranscript('en')).toBe(false);
    expect(adapter.getCues('en')).toEqual([]);
  });
  it('rejects a complete response from an old episode after reset', async () => {
    const { adapter, originalFetch } = setup(true);
    let finish!: (value: unknown) => void;
    originalFetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }) as never);
    const pending = adapter.fetchSubtitles('en');
    adapter.resetSession();
    finish({ ok:true,text:async()=> 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nOld episode.\n' });
    await vi.advanceTimersByTimeAsync(12000);
    expect(await pending).toEqual([]);
    expect(adapter.hasCompleteTranscript('en')).toBe(false);
  });
  it('uses the regular English caption track when a same-language forced track comes first', async () => {
    const { adapter, originalFetch, setTracks, window } = setup(true);
    setTracks([
      { trackId: 'forced-en', bcp47: 'en', displayName: 'Off', isNoneTrack: false, isForcedNarrative: true },
      { trackId: 'first-en', bcp47: 'en', displayName: 'English', isNoneTrack: false, isForcedNarrative: false }
    ]);
    window.netflix.player.MediaSession!.nested.unshift({
      trackId: 'forced-en', urls: [{ url: 'https://fixture.nflxvideo.net/forced.vtt' }]
    });
    adapter.resetSession();
    expect((await adapter.getAvailableLanguages()).map(lang => lang.name)).toEqual(['English']);
    expect(await adapter.fetchSubtitles('en')).toHaveLength(2);
    expect(originalFetch).toHaveBeenCalledExactlyOnceWith('https://fixture.nflxvideo.net/caption.vtt', expect.anything());
    expect(adapter.hasCompleteTranscript('en')).toBe(true);
  });

  it('does not promote a forced-only language to a complete transcript', async () => {
    const { adapter, originalFetch, setTracks } = setup(true);
    setTracks([{ trackId: 'first-en', bcp47: 'en', displayName: 'Off', isNoneTrack: false, isForcedNarrative: true }]);
    adapter.resetSession();
    expect(await adapter.fetchSubtitles('en')).toEqual([]);
    const languages = adapter.getAvailableLanguages();
    await vi.advanceTimersByTimeAsync(3400);
    expect(await languages).toEqual([]);
    expect(originalFetch).not.toHaveBeenCalled();
    expect(adapter.hasCompleteTranscript('en')).toBe(false);
  });

  it('keeps downloadable URLs when a player list refresh arrives', async () => {
    const { adapter, window } = setup();
    window.dispatchEvent(new CustomEvent('language-bee-netflix-metadata', { detail: { movieId: '100', data: { movieId: '100', timedtexttracks:[{ trackId:'first-en',language:'en',ttDownloadables:{'imsc1.1':{downloadUrls:{a:'https://fixture.nflxvideo.net/caption.xml'}}}}] } } }));
    window.dispatchEvent(new CustomEvent('language-bee-netflix-player-tracks', { detail: { movieId: '100', tracks:[{trackId:'first-en',language:'en',label:'English',type:'',active:false}] } }));
    const fetcher = vi.fn(async()=>({ok:true,text:async()=> 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nMetadata track.\n'}));
    vi.stubGlobal('fetch', fetcher);
    expect(await adapter.fetchSubtitles('en')).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledWith('https://fixture.nflxvideo.net/caption.xml',expect.anything());
  });
});


describe('Netflix adapter lifecycle boundaries', () => {
  it('retains a full player response before track discovery', async () => {
    const { adapter } = setup(true);
    adapter.resetSession();
    expect(await adapter.fetchSubtitles('en')).toHaveLength(2);
    expect(adapter.getCues('en')).toHaveLength(2);
    expect(adapter.hasCompleteTranscript('en')).toBe(true);
  });

  it('ignores live events after destruction', () => {
    const { adapter, window } = setup();
    adapter.destroy();
    window.dispatchEvent(new CustomEvent('language-bee-netflix-live-cue', {
      detail: { movieId: '100', language: 'en', cue: { id: 'late', startTime: 1, endTime: 3, text: 'Late cue' } }
    }));
    expect(adapter.getCues('en')).toEqual([]);
  });

  it('does not fall back to the replacement player after an old download fails', async () => {
    const { adapter, window } = setup();
    window.dispatchEvent(new CustomEvent('language-bee-netflix-metadata', {
      detail: { movieId: '100', data: { movieId: '100', timedtexttracks: [{ trackId: 'first-en', language: 'en', url: 'https://fixture.nflxvideo.net/old.vtt' }] } }
    }));
    let reject!: (error: Error) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise((_resolve, fail) => { reject = fail; })));
    const request = vi.fn();
    window.addEventListener('language-bee-netflix-request-subtitles', request);
    const pending = adapter.fetchSubtitles('en');
    adapter.resetSession();
    reject(new Error('Download failed'));
    expect(await pending).toEqual([]);
    expect(request).not.toHaveBeenCalled();
  });
});

it('stores simultaneous full-track lines as one complete cue for display, transcript and translation', async () => {
  const {adapter, originalFetch} = setup(true, 5);
  originalFetch.mockResolvedValueOnce({ok:true,text:async()=>"WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nWELL, I'LL BE\n\n00:00:00.000 --> 00:00:05.000\nA HOG MONKEY'S UNCLE.\n"} as never);
  const cues = await adapter.fetchSubtitles('en');
  expect(cues).toHaveLength(1);
  expect(cues[0].text).toBe("WELL, I'LL BE\nA HOG MONKEY'S UNCLE.");
  expect(adapter.getCues('en')).toEqual(cues);
  expect(adapter.hasCompleteTranscript('en')).toBe(true);
});

it.each(['direct', 'player'])('keeps %s responses with large gaps partial and adds later live cues', async source => {
  const { adapter, originalFetch, window } = setup(true, 3603);
  originalFetch.mockImplementation(async () => ({ ok: true, text: async () => gappedTrack }));
  if (source === 'direct') {
    vi.stubGlobal('fetch', originalFetch);
    window.dispatchEvent(new CustomEvent('language-bee-netflix-metadata', {
      detail: { movieId: '100', data: { movieId: '100', timedtexttracks: [{ trackId: 'first-en', language: 'en', url: 'https://fixture.nflxvideo.net/direct.vtt' }] } }
    }));
  }
  expect(await adapter.fetchSubtitles('en')).toHaveLength(2);
  expect(adapter.hasCompleteTranscript('en')).toBe(false);
  window.dispatchEvent(new CustomEvent('language-bee-netflix-live-cue', {
    detail: { movieId: '100', language: 'en', cue: { id: 'live', startTime: 1200, endTime: 1202, text: 'Inside gap.' } }
  }));
  expect(adapter.getCues('en').map(cue => cue.startTime)).toEqual([1, 1200, 3600]);
  expect(await adapter.fetchSubtitles('en')).toHaveLength(3);
  expect(originalFetch.mock.calls.length).toBe(source === 'direct' ? 3 : 2);
});

it('tries another direct URL before falling back and accepts a covered track', async () => {
  const { adapter, window } = setup();
  const url = 'https://fixture.nflxvideo.net/';
  const fetcher = vi.fn(async (input: string) => ({
    ok: true, text: async () => input === url + 'partial' ? gappedTrack : completeTrack
  }));
  vi.stubGlobal('fetch', fetcher);
  window.dispatchEvent(new CustomEvent('language-bee-netflix-metadata', {
    detail: { movieId: '100', data: { movieId: '100', timedtexttracks: [{ trackId: 'first-en', language: 'en', url: url + 'partial', webvtt: { url: url + 'complete' } }] } }
  }));
  expect((await adapter.fetchSubtitles('en')).map(cue => cue.startTime)).toEqual([1, 18]);
  expect(adapter.hasCompleteTranscript('en')).toBe(true);
  expect(fetcher.mock.calls.map(([input]) => input)).toEqual([url + 'partial', url + 'complete']);
});

it('rechecks a pending native resource at durationchange without another download', async () => {
  const { adapter, originalFetch } = setup(true, NaN);
  const cues = await adapter.fetchSubtitles('en-US');
  expect(cues).toHaveLength(2);
  expect(cues.every(cue => cue.sourceSession === 'netflix:100')).toBe(true);
  expect(adapter.hasCompleteTranscript('en')).toBe(false);
  Object.defineProperty(adapter.getVideoElement(), 'duration', { value: 20 });
  adapter.getVideoElement()?.dispatchEvent(new Event('durationchange'));
  expect(adapter.hasCompleteTranscript('en-US')).toBe(true);
  expect(originalFetch).toHaveBeenCalledOnce();
});

it('keeps confirmed resources across unbound and wrong-movie metadata, including subtitle intercepts', async () => {
  const { adapter, window } = setup();
  const url = 'https://fixture.nflxvideo.net/correct.vtt';
  const metadata = (movieId: string | undefined, address: string) => window.dispatchEvent(new CustomEvent('language-bee-netflix-metadata', {
    detail: { movieId: '100', data: { movieId, timedtexttracks: [{ trackId: 'first-en', language: 'en', url: address }] } }
  }));
  metadata('100', url);
  metadata(undefined, 'https://fixture.nflxvideo.net/unbound.vtt');
  metadata('200', 'https://fixture.nflxvideo.net/wrong.vtt');
  const intercept = (movieId: string) => window.dispatchEvent(new CustomEvent('language-bee-netflix-subtitle', {
    detail: { movieId, url, data: completeTrack }
  }));
  intercept('200');
  expect(adapter.getCues('en')).toEqual([]);
  intercept('100');
  expect(adapter.getCues('en-US')).toHaveLength(2);
  expect(adapter.hasCompleteTranscript('en')).toBe(true);
});

it('deduplicates concurrent regional requests and keeps authoritative line breaks when merging pending cues', async () => {
  const { adapter, window, originalFetch } = setup(true, NaN);
  window.dispatchEvent(new CustomEvent('language-bee-netflix-live-cue', { detail: {
    movieId: '100', language: 'en', cue: { id: 'live', startTime: 1, endTime: 3, text: 'Opening line.' }
  } }));
  originalFetch.mockImplementationOnce(async () => ({ ok: true, text: async () => completeTrack.replace('Opening line.', 'Opening\nline.') }));
  await Promise.all([adapter.fetchSubtitles('en'), adapter.fetchSubtitles('en-US')]);
  expect(originalFetch).toHaveBeenCalledOnce();
  expect(adapter.getCues('en').map(cue => cue.text)).toEqual(['Opening\nline.', 'Final line.']);
});

it('ranks active ordinary tracks ahead of primary and assistive ones, independent of player order', async () => {
  const { adapter, setTracks } = setup();
  const tracks = [
    { trackId: 'forced-raw', bcp47: 'en-US', displayName: 'Forced 1', isNoneTrack: false, rawTrackType: 'FORCED_NARRATIVE' },
    { trackId: 'forced-type', bcp47: 'en-US', displayName: 'Forced 2', isNoneTrack: false, trackType: 'FORCED_NARRATIVE' },
    { trackId: 'cc', bcp47: 'en-us', displayName: 'English CC', isNoneTrack: false, trackType: 'ASSISTIVE' },
    { trackId: 'normal', bcp47: 'en-US', displayName: 'English', isNoneTrack: false, trackType: 'PRIMARY' }
  ];
  for (const order of [tracks, [...tracks].reverse()]) {
    setTracks(order);
    adapter.resetSession();
    expect((await adapter.getAvailableLanguages()).map(lang => [lang.code, lang.name])).toEqual([['en-US', 'English']]);
  }
  setTracks(tracks.map(track => ({ ...track, isSelected: track.trackId === 'cc' })));
  adapter.resetSession();
  expect((await adapter.getAvailableLanguages())[0]?.name).toBe('English CC');
});

it('shares regional resources for the active PRIMARY track and rejects a different exact-match track', async () => {
  const { adapter, setTracks, window } = setup();
  setTracks([
    { trackId: 'old-en', bcp47: 'en', displayName: 'English', isNoneTrack: false, trackType: 'PRIMARY' },
    { trackId: 'old-gb', bcp47: 'en-GB', displayName: 'English UK', isNoneTrack: false, trackType: 'PRIMARY' },
    { trackId: 'active-us', bcp47: 'en-US', displayName: 'English US', isNoneTrack: false, trackType: 'PRIMARY', isSelected: true }
  ]);
  adapter.resetSession();
  expect((await adapter.getAvailableLanguages()).map(lang => lang.code)).toEqual(['en-US']);
  const url = 'https://fixture.nflxvideo.net/regional.vtt';
  window.dispatchEvent(new CustomEvent('language-bee-netflix-metadata', { detail: {
    movieId: '100', data: { movieId: '100', timedtexttracks: [
      { trackId: 'active-us', language: 'en-GB', trackType: 'PRIMARY', url }
    ] }
  } }));
  window.dispatchEvent(new CustomEvent('language-bee-netflix-subtitle', { detail: { movieId: '100', url, data: completeTrack } }));
  expect(adapter.getCues('en-GB')).toHaveLength(2);
  expect(adapter.hasCompleteTranscript('en')).toBe(true);
});

it('discovers disabled native subtitle tracks through the textTracks fallback', async () => {
  const { adapter, setTracks } = setup();
  setTracks([]);
  adapter.resetSession();
  Object.defineProperty(adapter.getVideoElement(), 'textTracks', { value: [
    { kind: 'subtitles', language: 'en-GB', mode: 'disabled', label: 'English' },
    { kind: 'metadata', language: 'fr', mode: 'disabled', label: 'French' }
  ] });
  const discovery = adapter.getAvailableLanguages();
  await vi.advanceTimersByTimeAsync(3300);
  expect((await discovery).map(lang => lang.code)).toEqual(['en-GB']);
});

it('deduplicates live text with changed whitespace and near-identical timing', () => {
  const { adapter, window } = setup();
  for (const [i, text] of ['First line\nSecond line', '  First line   Second line  '].entries()) {
    window.dispatchEvent(new CustomEvent('language-bee-netflix-live-cue', { detail: {
      movieId: '100', language: 'en', cue: { id: String(i), startTime: 1 + i * 0.1, endTime: 5, text }
    } }));
  }
  expect(adapter.getCues('en').map(cue => cue.text)).toEqual(['First line\nSecond line']);
});
