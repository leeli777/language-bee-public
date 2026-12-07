import { normalizeCase, parseJSON3, parseTimedText } from '../subtitle-parsers';
import { BaseAdapter } from './base-adapter';
import { parseYouTubeNativeTranscript } from '../youtube-native-transcript';
import type { Language, SubtitleCue, Platform } from '@/shared/types';

interface TrackState { tracks: Map<string, { url: string; rank: number }>; ranks: Map<string, number>; data: Map<string, SubtitleCue[]>; nativeTranscript: SubtitleCue[]; }
const MAX_CAPTION_BYTES = 4 * 1024 * 1024;
const languageCode = (value: unknown): value is string => typeof value === 'string' && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(value);
function currentVideoId(): string | null {
  try { const url = new URL(location.href); return url.pathname === '/watch' ? url.searchParams.get('v') : null; } catch { return null; }
}

/** Native captions are partitioned by video; transport and page events are untrusted inputs. */
export class YouTubeAdapter extends BaseAdapter {
  platform: Platform = 'youtube';
  private videoId = currentVideoId();
  private sessions = new Map<string, TrackState>();
  private observer: MutationObserver;
  private readonly captionListener = (event: Event) => {
    const detail = (event as CustomEvent).detail;
    if (!detail || !languageCode(detail.lang) || typeof detail.data !== 'string' || detail.data.length > MAX_CAPTION_BYTES || typeof detail.url !== 'string') return;
    let url: URL;
    try { url = new URL(detail.url); } catch { return; }
    if (url.protocol !== 'https:' || !(url.hostname === 'youtube.com' || url.hostname.endsWith('.youtube.com')) || url.pathname !== '/api/timedtext' || url.searchParams.get('v') !== currentVideoId()) return;
    if (!currentVideoId()) return;
    const actualLanguage = url.searchParams.get('tlang') || url.searchParams.get('lang');
    if (detail.lang !== actualLanguage) return;
    const state = this.currentState();
    if (!state) return;
    const translated = url.searchParams.has('tlang');
    if (!import.meta.env.FEATURE_AUTO_TRANSLATE && translated) return;
    const rank = translated ? 0 : url.searchParams.get('kind') === 'asr' ? 1 : 2;
    if ((state.ranks.get(detail.lang) ?? -1) > rank) return;
    let cues: SubtitleCue[] = [];
    try { cues = parseJSON3(JSON.parse(detail.data)); }
    catch { if (detail.data.includes('<text')) cues = parseTimedText(detail.data); }
    if (!cues.length) return;
    cues = cues.sort((a, b) => a.startTime - b.startTime).map(cue => ({ ...cue, sourceSession: 'youtube:' + currentVideoId() }));
    const discovered = !state.data.has(detail.lang);
    state.data.set(detail.lang, cues);
    state.ranks.set(detail.lang, rank);
    if (!translated && rank >= (state.tracks.get(detail.lang)?.rank ?? -1)) {
      state.tracks.set(detail.lang, { url: detail.url, rank });
    }
    this.subtitleCallbacks.forEach((_callback, lang) => {
      if (lang === detail.lang || lang.split('-')[0] === detail.lang.split('-')[0]) this.setCues(lang, cues);
    });
    if (discovered) this.notifySubtitleLanguagesChanged();
  };
  private readonly tracksListener = (event: Event) => {
    const detail = (event as CustomEvent).detail;
    if (detail?.videoId === currentVideoId()) this.extractCaptionTracks(detail.data);
  };

  private readonly nativeTranscriptListener = (event: Event) => {
    const detail = (event as CustomEvent).detail;
    const videoId = currentVideoId();
    if (!videoId || detail?.videoId !== videoId || typeof detail.text !== 'string' || detail.text.length > MAX_CAPTION_BYTES) return;
    const state = this.currentState();
    if (!state) return;
    try {
      const cues = parseYouTubeNativeTranscript(JSON.parse(detail.text), videoId);
      if (cues.length) state.nativeTranscript = cues;
    } catch { /* Unknown or invalid panels do not change subtitles. */ }
  };

  getNativeTranscript() { return this.currentState()?.nativeTranscript ?? []; }

  constructor() {
    super();
    this.findVideo();
    window.addEventListener('language-bee-youtube-caption', this.captionListener);
    window.addEventListener('language-bee-youtube-tracks', this.tracksListener);
    window.addEventListener('language-bee-youtube-transcript-panel', this.nativeTranscriptListener);
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('injected.js');
    script.onload = () => script.remove();
    document.documentElement.append(script);
    this.extractInitialTracks();
    this.observer = new MutationObserver(() => this.findVideo());
    this.observer.observe(document.body, { childList: true, subtree: true });
  }

  private currentState(): TrackState | null {
    const id = currentVideoId();
    if (id !== this.videoId) {
      this.videoId = id;
      super.resetSession();
      this.subtitleCallbacks.forEach(callback => callback(null));
    }
    if (!id) return null;
    let state = this.sessions.get(id);
    if (!state) {
      state = { tracks: new Map(), ranks: new Map(), data: new Map(), nativeTranscript: [] };
      this.sessions.set(id, state);
      if (this.sessions.size > 3) this.sessions.delete(this.sessions.keys().next().value!);
    }
    return state;
  }

  private findVideo() {
    const next = document.querySelector<HTMLVideoElement>('#movie_player video.html5-main-video');
    if (next === this.video) return;
    this.cleanupVideoListeners();
    this.video = next;
    this.setupVideoListeners();
    this.resetSession();
    this.notifySubtitleLanguagesChanged();
  }

  protected combineOverlaps(lang: string) {
    const ranks = this.currentState()?.ranks;
    if (!ranks) return false;
    const rank = ranks.get(lang) ?? [...ranks].find(([code]) => code.split('-')[0] === lang.split('-')[0])?.[1];
    return rank === 2;
  }

  private extractInitialTracks() {
    for (const script of document.querySelectorAll('script')) {
      const text = script.textContent || '';
      if (!text.includes('ytInitialPlayerResponse') || text.length > MAX_CAPTION_BYTES) continue;
      for (const assignment of text.matchAll(/(?:\bytInitialPlayerResponse|\["ytInitialPlayerResponse"\])\s*=\s*(?=\{)/g)) {
        const start = assignment.index + assignment[0].length;
        let depth = 0, quoted = false;
        for (let i = start; i < text.length; i++) {
          const char = text[i];
          if (quoted && char === '\\') { i++; continue; }
          if (char === '"') quoted = !quoted;
          if (quoted) continue;
          if (char === '{') depth++;
          if (char === '}' && --depth === 0) {
            try { this.extractCaptionTracks(JSON.parse(text.slice(start, i + 1))); } catch {}
            break;
          }
        }
      }
    }
  }

  private extractCaptionTracks(value: unknown) {
    const data = value as { videoDetails?: { videoId?: string }; captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: Array<{ languageCode?: string; baseUrl?: string; kind?: string }> } } };
    if (!currentVideoId() || data?.videoDetails?.videoId !== currentVideoId()) return;
    const tracks = data.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (!Array.isArray(tracks)) return;
    const state = this.currentState(); if (!state) return;
    let changed = false;
    for (const track of tracks.slice(0, 100)) {
      if (!languageCode(track.languageCode) || typeof track.baseUrl !== 'string') continue;
      try {
        const url = new URL(track.baseUrl);
        if (url.protocol !== 'https:' || !(url.hostname === 'youtube.com' || url.hostname.endsWith('.youtube.com')) || url.pathname !== '/api/timedtext' || url.searchParams.get('v') !== currentVideoId()) continue;
        if (!import.meta.env.FEATURE_AUTO_TRANSLATE && url.searchParams.has('tlang')) continue;
        const rank = track.kind === 'asr' || url.searchParams.get('kind') === 'asr' ? 1 : 2;
        const previous = state.tracks.get(track.languageCode);
        if (previous && previous.rank > rank) continue;
        changed ||= previous?.url !== track.baseUrl;
        state.tracks.set(track.languageCode, { url: track.baseUrl, rank });
      } catch {}
    }
    if (changed) this.notifySubtitleLanguagesChanged();
  }

  isActive() { return location.hostname.endsWith('youtube.com') && this.video !== null; }
  getCues(lang: string) { this.currentState(); return super.getCues(lang); }
  getCurrentTime() { this.currentState(); return super.getCurrentTime(); }

  async getAvailableLanguages(): Promise<Language[]> {
    const state = this.currentState();
    if (!state) return [];
    const codes = new Set([...state.tracks.keys(), ...state.data.keys()]);
    return [...codes].map(code => ({ code, name: this.getLanguageName(code), nativeName: this.getLanguageName(code) }));
  }

  async fetchSubtitles(lang: string): Promise<SubtitleCue[]> {
    const state = this.currentState(); if (!state) return [];
    const cached = state.data.get(lang) ?? [...state.data].find(([code]) => code.split('-')[0] === lang.split('-')[0])?.[1];
    const track = state.tracks.get(lang);
    if (cached?.length && (!track || (state.ranks.get(lang) ?? -1) >= track.rank)) return cached;
    // Unidentified native TextTracks may still belong to the previous SPA video.
    // Leave native captions visible until an identified timedtext resource arrives.
    if (!track) return cached ?? [];
    const epoch = this.sessionEpoch, id = currentVideoId();
    try {
      const request = new URL(track.url); request.searchParams.set('fmt', 'json3');
      const response = await fetch(request, { credentials: 'include', signal: AbortSignal.timeout(6000) });
      if (!response.ok || Number(response.headers.get('content-length') || 0) > MAX_CAPTION_BYTES) return [];
      const text = await response.text();
      if (text.length > MAX_CAPTION_BYTES || epoch !== this.sessionEpoch || id !== currentVideoId()) return [];
      // A native caption response can arrive while this initial download is pending.
      // Its already published data must survive an empty or older direct response.
      const live = state.data.get(lang);
      if (live?.length && (state.ranks.get(lang) ?? -1) >= track.rank) return live;
      let cues: SubtitleCue[];
      try { cues = parseJSON3(JSON.parse(text)); } catch { cues = this.parseVTT(text); }
      cues = cues.sort((a, b) => a.startTime - b.startTime).map(cue => ({ ...cue, sourceSession: 'youtube:' + id }));
      if (!cues.length) return live ?? [];
      state.ranks.set(lang, track.rank);
      state.data.set(lang, cues);
      return cues;
    } catch { return []; }
  }

  private getLanguageName(code: string): string {
    const names: Record<string, string> = {
      en: 'English',
      es: 'Spanish',
      fr: 'French',
      de: 'German',
      it: 'Italian',
      pt: 'Portuguese',
      ja: 'Japanese',
      ko: 'Korean',
      zh: 'Chinese',
      'zh-Hans': 'Chinese (Simplified)',
      'zh-Hant': 'Chinese (Traditional)',
      ru: 'Russian',
      ar: 'Arabic',
      hi: 'Hindi',
    };
    return names[code] || code;
  }

  resetSession() {
    const state = this.currentState();
    super.resetSession();
    // A response for the new video may precede yt-navigate-finish. Keep that video's cache.
    state?.data.forEach((cues, lang) => { if (this.subtitleCallbacks.has(lang)) this.setCues(lang, cues); });
  }

  destroy() {
    this.observer.disconnect();
    window.removeEventListener('language-bee-youtube-caption', this.captionListener);
    window.removeEventListener('language-bee-youtube-tracks', this.tracksListener);
    window.removeEventListener('language-bee-youtube-transcript-panel', this.nativeTranscriptListener);
    super.destroy();
    this.sessions.clear();
  }
}
