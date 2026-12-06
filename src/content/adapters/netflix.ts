import { classifyNetflixTrack, netflixLanguage, netflixMovieId, sameNetflixLanguage, selectNetflixTrack, type NetflixTrack } from '../netflix-tracks';
import { sessionKey } from '../session-watch';
import { netflixCoverage, validNetflixCue } from '../netflix-coverage';
import { netflixCueSegments } from '../netflix-cue-segments';
import { parseTTML } from '../subtitle-parsers';
import { BaseAdapter } from './base-adapter';
import type { Language, SubtitleCue, Platform } from '@/shared/types';

interface NetflixTrackInfo extends NetflixTrack {
  urls: string[];
  authoritative: boolean;
  origin: 'player' | 'metadata' | 'video';
}

export class NetflixAdapter extends BaseAdapter {
  platform: Platform = 'netflix';
  private eventCleanups: Array<() => void> = [];
  private completeLanguages = new Set<string>();
  private pending = new Map<string, SubtitleCue[]>();
  private downloads = new Map<string, Promise<SubtitleCue[]>>();
  private attempted = new Set<string>();
  private requests = new Set<() => void>();
  private nextRequest = 0;
  private mediaSession = sessionKey(location.href);
  private get movieId() { return this.mediaSession.match(/^netflix:(\d+)$/)?.[1]; }

  private isCurrent(movieId: unknown = this.movieId) {
    return !!this.movieId && movieId === this.movieId && this.mediaSession === sessionKey(location.href);
  }

  private languageKey(lang: string) {
    const language = netflixLanguage(lang);
    return selectNetflixTrack(this.subtitleTracks.values(), language.split('-')[0])?.language ?? language;
  }

  getCues(lang: string) {
    if (!this.isCurrent()) return [];
    const key = this.languageKey(lang);
    return (this.currentCues.get(key) ?? this.subtitleCache.get(key) ?? []).map(cue => ({ ...cue }));
  }
  hasCompleteTranscript(lang: string) { return this.isCurrent() && this.completeLanguages.has(this.languageKey(lang)); }
  private subtitleTracks: Map<string, NetflixTrackInfo> = new Map();
  private observer: MutationObserver | null = null;
  private awaitingReplacement = false;
  private subtitleCache: Map<string, SubtitleCue[]> = new Map();
  private metadataCandidates: NetflixTrackInfo[] = [];
  private interceptedCandidates = new Map<string, string>();

  constructor() {
    super();
    this.initialize();
  }

  private initialize(): void {
    this.injectMainWorldInterceptor();
    this.setupEventListeners();
    this.findVideoElement();
    this.observeVideoChanges();
  }

  seekTo(time: number): void {
    if (!this.video || !Number.isFinite(time) || time < 0) return;
    // Netflix owns its media timeline; direct currentTime writes can abort playback.
    window.dispatchEvent(new CustomEvent('language-bee-netflix-seek', { detail: { time } }));
  }

  isActive(): boolean {
    return window.location.hostname.includes('netflix.com') && this.video !== null;
  }

  private injectMainWorldInterceptor(): void {
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('injected.js');
    script.onload = () => script.remove();
    (document.head || document.documentElement).appendChild(script);
    console.log('LanguageBee: Injected Netflix interceptor');
  }

  private listen(name: string, handler: EventListener): void {
    window.addEventListener(name, handler);
    this.eventCleanups.push(() => window.removeEventListener(name, handler));
  }

  private setupEventListeners(): void {
    this.listen('language-bee-netflix-metadata', ((event: CustomEvent) => {
      const { data, movieId } = event.detail;
      if (!this.isCurrent(movieId)) return;
      const responseId = netflixMovieId(data);
      if (responseId && responseId !== movieId) return;
      const root = data?.result ?? data;
      const raw = this.findNestedProperty(root?.video ?? root, 'timedtexttracks') ??
        this.findNestedProperty(root?.video ?? root, 'timedTextTracks') ??
        this.findNestedProperty(root?.video ?? root, 'textTracks') ??
        this.findNestedProperty(root?.video ?? root, 'text_tracks') ??
        this.findNestedProperty(root?.video ?? root, 'subtitles');
      if (!Array.isArray(raw)) return;
      const tracks = raw.flatMap(item => {
        const track = item && classifyNetflixTrack(item);
        return track ? [{ ...track, urls: this.extractSubtitleUrls(item), authoritative: !!responseId, origin: 'metadata' as const }] : [];
      });
      if (responseId) this.addTracks(tracks);
      else this.metadataCandidates = tracks;
    }) as EventListener);

    this.listen('language-bee-netflix-subtitle', ((event: CustomEvent) => {
      const { url, data, movieId } = event.detail;
      if (!this.isCurrent(movieId) || typeof data !== 'string') return;
      if (!this.acceptIntercept(url, data)) {
        this.interceptedCandidates.set(url, data);
        if (this.interceptedCandidates.size > 4) this.interceptedCandidates.delete(this.interceptedCandidates.keys().next().value!);
      }
    }) as EventListener);

    this.listen('language-bee-netflix-player-tracks', ((event: CustomEvent) => {
      if (!this.isCurrent(event.detail.movieId)) return;
      this.addTracks(event.detail.tracks.flatMap((track: NetflixTrack) => [{
        ...track, urls: [], authoritative: true, origin: 'player'
      }]), true);
    }) as EventListener);

    this.listen('language-bee-netflix-live-cue', ((event: CustomEvent) => {
      if (!this.isCurrent(event.detail.movieId)) return;
      const lang = this.languageKey(event.detail.language);
      if (!lang || this.completeLanguages.has(lang)) return;
      this.publishLiveCue(lang, { ...event.detail.cue, sourceSession: this.mediaSession });
      this.subtitleCache.set(lang, this.currentCues.get(lang) ?? []);
    }) as EventListener);

    this.listen('language-bee-netflix-live-clear', ((event: CustomEvent) => {
      if (!this.isCurrent(event.detail.movieId)) return;
      const lang = this.languageKey(event.detail.language);
      if (!this.completeLanguages.has(lang)) this.publishLiveClear(lang, event.detail.time);
    }) as EventListener);
  }

  private acceptIntercept(url: string, data: string) {
    let matched = false;
    for (const language of this.trackSelection().keys()) {
      const track = selectNetflixTrack(this.subtitleTracks.values(), language);
      if (this.boundResources(track).has(url)) {
        matched = true;
        this.storeTrack(language, this.parseTrack(data), true);
      }
    }
    return matched;
  }

  private addTracks(tracks: NetflixTrackInfo[], replacePlayer = false) {
    const before = this.trackSelection();
    if (replacePlayer) {
      for (const [key, track] of this.subtitleTracks) {
        if (track.origin === 'player') this.subtitleTracks.delete(key);
      }
    }
    for (const track of tracks) {
      const key = JSON.stringify([track.origin, track.language, track.trackId, track.type, track.trackId ? '' : track.label]);
      const previous = this.subtitleTracks.get(key);
      this.subtitleTracks.set(key, { ...track, urls: [...new Set([...(previous?.urls ?? []), ...track.urls])] });
    }
    const after = this.trackSelection();
    for (const [lang, selection] of before) {
      if (selection !== after.get(lang)) {
        const inUse = this.currentCues.has(lang) || this.downloads.has(lang) || this.subtitleCallbacks.has(lang);
        this.completeLanguages.delete(lang);
        this.pending.delete(lang);
        this.subtitleCache.delete(lang);
        this.setCues(lang, []);
        if (inUse && after.has(lang)) {
          this.downloads.delete(lang);
          void this.fetchSubtitles(lang).catch(() => {});
        }
      }
    }
    for (const [url, data] of this.interceptedCandidates) {
      if (this.acceptIntercept(url, data)) this.interceptedCandidates.delete(url);
    }
    if (before.size !== after.size || [...after].some(([lang, selection]) => before.get(lang) !== selection)) {
      this.notifySubtitleLanguagesChanged();
    }
  }

  private trackSelection() {
    return new Map(this.selectedTracks().map(track =>
      [track.language, JSON.stringify([track.trackId, track.type, track.trackId ? '' : track.label])]));
  }

  private selectedTracks() {
    const bases = new Set([...this.subtitleTracks.values()].map(track => track.language.split('-')[0]));
    return [...bases].map(base => selectNetflixTrack(this.subtitleTracks.values(), base)!);
  }

  private extractSubtitleUrls(track: Record<string, unknown>): string[] {
    const urls: string[] = [];

    // Try ttDownloadables structure
    const ttDownloadables = track.ttDownloadables as Record<string, unknown>;
    if (ttDownloadables) {
      const formats = ['imsc1.1', 'webvtt-lssdh-ios8', 'simplesdh', 'dfxp-ls-sdh', 'nflx-cmisc', 'webvtt'];
      for (const format of formats) {
        const formatData = ttDownloadables[format] as Record<string, unknown>;
        if (formatData?.downloadUrls && typeof formatData.downloadUrls === 'object') urls.push(...Object.values(formatData.downloadUrls).filter((value): value is string => typeof value === 'string'));
        if (Array.isArray(formatData?.urls)) urls.push(...(formatData.urls as Array<{ url: string }>).map(item => item.url).filter(Boolean));
        if (Array.isArray(formatData?.downloadables)) {
          const downloadables = formatData.downloadables as Array<{ urls?: Array<{ url: string }> | Record<string, string> }>;
          for (const dl of downloadables) {
            if (Array.isArray(dl.urls) && dl.urls[0]?.url) {
              urls.push(dl.urls[0].url);
            } else if (dl.urls && typeof dl.urls === 'object') {
              const urlValues = Object.values(dl.urls);
              if (urlValues.length > 0 && typeof urlValues[0] === 'string') {
                urls.push(urlValues[0]);
              }
            }
          }
        }
        // Also try direct url property
        if (formatData?.url && typeof formatData.url === 'string') {
          urls.push(formatData.url);
        }
      }
    }

    // Try direct url property on track
    if (track.url && typeof track.url === 'string') {
      urls.push(track.url);
    }

    // Try webvtt property
    if (track.webvtt && typeof track.webvtt === 'object') {
      const webvtt = track.webvtt as Record<string, unknown>;
      if (webvtt.url && typeof webvtt.url === 'string') {
        urls.push(webvtt.url);
      }
    }

    return urls;
  }

  private findNestedProperty(obj: Record<string, unknown>, key: string): unknown {
    if (!obj || typeof obj !== 'object') return;
    if (obj[key] !== undefined) return obj[key];

    for (const value of Object.values(obj)) {
      if (value && typeof value === 'object') {
        const result = this.findNestedProperty(value as Record<string, unknown>, key);
        if (result !== undefined) return result;
      }
    }
    return undefined;
  }

  private findVideoElement(): void {
    this.video = document.querySelector('video');
    if (this.video) {
      this.setupVideoListeners();
      console.log('LanguageBee: Found Netflix video element');
    }
  }

  private observeVideoChanges(): void {
    this.observer = new MutationObserver(() => {
      const newVideo = document.querySelector('video');
      if (!newVideo && this.video) {
        this.cleanupVideoListeners();
        this.video = null;
        this.awaitingReplacement = true;
        window.dispatchEvent(new CustomEvent('language-bee-session-change'));
      }
      if (newVideo && newVideo !== this.video) {
        const replacingVideo = this.video !== null || this.awaitingReplacement;
        this.awaitingReplacement = false;
        this.cleanupVideoListeners();
        this.video = newVideo as HTMLVideoElement;
        this.setupVideoListeners();
        // The controller must rebind after capture state is reset. Netflix can
        // replace the video well after the URL change has already been handled.
        // The first video needs no reset: it may arrive after track discovery.
        if (replacingVideo) {
          window.dispatchEvent(new CustomEvent('language-bee-session-change'));
        }
        console.log('LanguageBee: Netflix video element changed');
      }
    });

    this.observer.observe(document.body, { childList: true, subtree: true });
  }

  protected setupVideoListeners() {
    super.setupVideoListeners();
    this.video?.addEventListener('loadedmetadata', this.recheckCoverage);
    this.video?.addEventListener('durationchange', this.recheckCoverage);
  }

  protected cleanupVideoListeners() {
    this.video?.removeEventListener('loadedmetadata', this.recheckCoverage);
    this.video?.removeEventListener('durationchange', this.recheckCoverage);
    super.cleanupVideoListeners();
  }

  private recheckCoverage = () => {
    if (!this.isCurrent()) return;
    for (const [lang, cues] of [...this.pending]) this.storeTrack(lang, cues, true);
  };

  async getAvailableLanguages(): Promise<Language[]> {
    if (!this.isCurrent()) return [];
    const epoch = this.sessionEpoch;
    if (!this.subtitleTracks.size) await this.waitForTracks(3000);
    if (epoch !== this.sessionEpoch || !this.isCurrent()) return [];
    if (!this.subtitleTracks.size && this.video?.textTracks) {
      this.addTracks(Array.from(this.video.textTracks).flatMap(track => {
        if (!['subtitles', 'captions'].includes(track.kind)) return [];
        const classified = classifyNetflixTrack(track as unknown as Record<string, unknown>);
        return classified ? [{ ...classified, urls: [], authoritative: false, origin: 'video' }] : [];
      }));
    }
    return this.selectedTracks().map(selected => {
      const code = selected.language;
      const candidate = selected.trackId && this.metadataCandidates.find(track => track.trackId === selected.trackId && sameNetflixLanguage(track.language, code));
      const name = selected.label !== code ? selected.label : (candidate && candidate.label) || code;
      return { code, name, nativeName: name };
    });
  }

  private waitForTracks(timeout: number): Promise<void> {
    const epoch = this.sessionEpoch;
    return new Promise(resolve => {
      const start = Date.now();
      const check = () => {
        if (this.sessionEpoch !== epoch || !this.isCurrent()) { resolve(); return; }
        if (this.subtitleTracks.size === 0) {
          window.dispatchEvent(new CustomEvent('language-bee-netflix-request-tracks'));
        }
        if (this.subtitleTracks.size > 0 || Date.now() - start > timeout) {
          resolve();
        } else {
          setTimeout(check, 200);
        }
      };
      check();
    });
  }

  async fetchSubtitles(requested: string): Promise<SubtitleCue[]> {
    if (!this.isCurrent()) return [];
    const lang = this.languageKey(requested);
    if (this.completeLanguages.has(lang) || this.pending.has(lang)) return this.getCues(lang);
    const existing = this.downloads.get(lang);
    if (existing) return existing;
    const pending = this.downloadTrack(lang);
    this.downloads.set(lang, pending);
    try { return await pending; }
    finally { if (this.downloads.get(lang) === pending) this.downloads.delete(lang); }
  }

  private boundResources(track: NetflixTrackInfo | undefined) {
    return new Set([...this.subtitleTracks.values()].filter(candidate => candidate.authoritative &&
      (candidate === track || (!!track?.trackId && candidate.trackId === track.trackId &&
        sameNetflixLanguage(candidate.language, track.language)))).flatMap(candidate => candidate.urls));
  }

  private async downloadTrack(lang: string): Promise<SubtitleCue[]> {
    const epoch = this.sessionEpoch;
    const current = () => epoch === this.sessionEpoch && this.isCurrent();
    const track = selectNetflixTrack(this.subtitleTracks.values(), lang);
    const urls = this.boundResources(track);
    const signal = AbortSignal.timeout(6000);
    for (const url of urls) {
      if (!current() || signal.aborted) break;
      const key = JSON.stringify([lang, track?.trackId, url]);
      if (this.attempted.has(key)) continue;
      // Metadata resources may only be downloaded from Netflix's subtitle CDN.
      try {
        const target = new URL(url);
        if (target.protocol !== 'https:' || !/(^|\.)nflxvideo\.net$/.test(target.hostname)) continue;
        this.attempted.add(key);
        const response = await fetch(url, { signal, redirect: 'error' });
        if (!response.ok) continue;
        const content = await response.text();
        if (!current() || selectNetflixTrack(this.subtitleTracks.values(), lang)?.trackId !== track?.trackId) return [];
        this.storeTrack(lang, this.parseTrack(content), true);
        if (this.completeLanguages.has(lang) || this.pending.has(lang)) return this.getCues(lang);
      } catch { /* Try another native resource or the player. */ }
    }
    if (!current() || selectNetflixTrack(this.subtitleTracks.values(), lang)?.trackId !== track?.trackId) return [];
    await this.requestSubtitlesViaPlayer(lang);
    return current() ? this.getCues(lang) : [];
  }

  private parseTrack(content: string): SubtitleCue[] {
    return content.trimStart().startsWith('<') ? this.parseTTML(content) : this.parseVTT(content);
  }

  private storeTrack(lang: string, cues: SubtitleCue[], authoritative: boolean): void {
    if (!this.isCurrent() || this.completeLanguages.has(lang) || !cues.length) return;
    const duration = this.video?.duration ?? NaN;
    const coverage = netflixCoverage(cues, duration, authoritative);
    if (coverage === 'pending') this.pending.set(lang, cues);
    else if (authoritative) this.pending.delete(lang);
    if (coverage === 'complete') this.completeLanguages.add(lang);
    const accepted = coverage === 'complete' ? cues.filter(cue => validNetflixCue(cue, duration)) : cues;
    const stamped = accepted.map(cue => ({ ...cue, sourceSession: this.mediaSession }));
    const existing = this.currentCues.get(lang) ?? this.subtitleCache.get(lang) ?? [];
    const stored = coverage === 'complete' ? stamped : this.mergeCues(existing, stamped);
    this.subtitleCache.set(lang, stored);
    this.setCues(lang, stored);
    if (coverage === 'complete') this.notifySubtitleLanguagesChanged();
  }

  private mergeCues(existing: SubtitleCue[], incoming: SubtitleCue[]): SubtitleCue[] {
    const normalize = (text: string) => text.normalize('NFC').trim().replace(/\s+/g, ' ');
    const merged = [...existing];
    for (const cue of incoming) {
      const index = merged.findIndex(c => Math.abs(c.startTime - cue.startTime) < 0.25 &&
        (c.endTimeEstimated || cue.endTimeEstimated || Math.abs(c.endTime - cue.endTime) < 0.25) &&
        normalize(c.text) === normalize(cue.text));
      if (index < 0) merged.push(cue);
      else if (cue.text.includes('\n') || merged[index].endTimeEstimated && !cue.endTimeEstimated) merged[index] = cue;
    }
    return merged.sort((a, b) => a.startTime - b.startTime);
  }

  private requestSubtitlesViaPlayer(lang: string): Promise<void> {
    const movieId = this.movieId;
    const requestId = `${this.sessionEpoch}:${++this.nextRequest}`;
    return new Promise(resolve => {
      const finish = () => {
        window.removeEventListener('language-bee-netflix-subtitle-cues', handler);
        clearTimeout(timeout);
        this.requests.delete(finish);
        resolve();
      };
      const handler: EventListener = event => {
        const detail = (event as CustomEvent).detail;
        if (detail.requestId !== requestId || detail.movieId !== movieId || !this.isCurrent(movieId)) return;
        finish();
        if (detail.mode === 'full') {
          const cues = typeof detail.data === 'string' ? this.parseTrack(detail.data) : netflixCueSegments(detail.cues ?? []);
          const selected = selectNetflixTrack(this.subtitleTracks.values(), lang);
          if (selected?.origin === 'player' && selected.trackId !== detail.trackId) return;
          this.storeTrack(lang, cues, detail.authoritative === true);
          if (!this.completeLanguages.has(lang) && !this.pending.has(lang)) {
            window.dispatchEvent(new CustomEvent('language-bee-netflix-set-capture-lang', {
              detail: { language: lang, incomplete: true, movieId }
            }));
          }
        } else if (detail.mode === 'live') {
          this.storeTrack(lang, detail.cues ?? [], false);
        }
      };
      const timeout = setTimeout(finish, 11000);
      this.requests.add(finish);
      window.addEventListener('language-bee-netflix-subtitle-cues', handler);
      window.dispatchEvent(new CustomEvent('language-bee-netflix-request-subtitles', {
        detail: { language: lang, requestId, movieId }
      }));
    });
  }

  private parseTTML(content: string): SubtitleCue[] { return netflixCueSegments(parseTTML(content)); }

  protected parseVTT(content: string): SubtitleCue[] { return netflixCueSegments(super.parseVTT(content)); }

  resetSession(): void {
    super.resetSession();
    this.completeLanguages.clear();
    this.subtitleTracks.clear();
    this.subtitleCache.clear();
    this.pending.clear();
    this.downloads.clear();
    this.attempted.clear();
    this.metadataCandidates = [];
    this.interceptedCandidates.clear();
    this.requests.forEach(finish => finish());
    this.mediaSession = sessionKey(location.href);
    window.dispatchEvent(new CustomEvent('language-bee-netflix-reset-session'));
  }

  destroy(): void {
    this.requests.forEach(finish => finish());
    this.eventCleanups.splice(0).forEach(cleanup => cleanup());
    super.destroy();
    this.observer?.disconnect();
    this.observer = null;
    this.subtitleTracks.clear();
    this.subtitleCache.clear();
  }
}
