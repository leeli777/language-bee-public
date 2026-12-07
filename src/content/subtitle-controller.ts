import { EpisodeTranslationJob } from '@/translation/episode-job';
import type { Language, SubtitleAdapter, SubtitleCue, UserPreferences } from '@/shared/types';
import { mayTranslateSubtitles } from '@/shared/preferences';
import { siteEnabled } from '@/shared/site-preferences';
import { buildTranscript, neighboringCues } from './transcript';
import { shouldUseSecondaryFallback } from './secondary-fallback';
import { CueListeningController, cuePracticeUnavailable } from './cue-listening-controller';
import { mediaTime } from './cue-time';

export class SubtitleController {
  private primary: SubtitleCue | null = null;
  private secondary: SubtitleCue | null = null;
  private unsubs: Array<() => void> = [];
  private callback?: (primary: SubtitleCue | null, secondary: SubtitleCue | null) => void;
  private available: Language[] = [];
  private translationEpoch = 0;
  private secondaryNeedsFallback = false;
  private operationEpoch = 0;
  private episodeJob?: EpisodeTranslationJob;
  private episodeCacheKey?: string;
  private episodeCache = new Map<number, string>();
  private translationAllowed() {
    return import.meta.env.FEATURE_AUTO_TRANSLATE && !this.disposed && this.secondaryNeedsFallback && mayTranslateSubtitles(this.prefs) && siteEnabled(this.prefs, this.adapter.platform);
  }
  translationStatus() {
    if (!import.meta.env.FEATURE_AUTO_TRANSLATE) return '';
    if (!this.secondaryNeedsFallback || this.prefs.displayMode === 'english') return '';
    if (!this.prefs.localTranslationEnabled) return '无可用中文字幕：请在插件设置开启“自动翻译中文字幕”。';
    if (!this.transcriptComplete()) return '尚未取得整集英文字幕，暂不能预翻译。';
    const status = this.episodeJob?.progress;
    if (!status) return '正在读取整集翻译缓存…';
    const count = `${status.completed} / ${status.total} 句`;
    switch (status.phase) {
      case 'loading': return '正在读取整集翻译缓存…';
      case 'needs-activation': return '首次使用需下载本地翻译模型；点击“准备整集中文”。字幕不上传。';
      case 'downloading': return `正在准备本地翻译模型 · ${Math.round(status.download * 100)}%`;
      case 'translating': return `整集中文准备中 · ${count} · 完成后播放可避免中文缺失`;
      case 'complete': return `整集中文已就绪 · ${count} · 仅在当前页面保留`;
      case 'error': return `整集翻译暂停 · ${count} · ${status.error} 可在当前页面继续。`;
    }
  }
  canPrepareTranslation() {
    return import.meta.env.FEATURE_AUTO_TRANSLATE && this.translationAllowed() && ['needs-activation', 'error'].includes(this.episodeJob?.progress.phase ?? '');
  }
  prepareTranslation() { return import.meta.env.FEATURE_AUTO_TRANSLATE ? this.episodeJob?.start(true) : undefined; }
  private stopTranslation() {
    if (!import.meta.env.FEATURE_AUTO_TRANSLATE) return;
    this.episodeJob?.stop(); this.episodeJob = undefined;
    this.translatedCues.clear();
  }

  private translatedCues = new Map<string, SubtitleCue>();
  private stopDiscovery?: () => void;
  private discoveryQueued = false;
  private initializing: number | null = null;
  private discoveryDirty = false;
  private disposed = false;

  readonly listening = new CueListeningController(() => this.adapter.getVideoElement(), time => this.adapter.seekTo(time));

  practiceUnavailable(cue: SubtitleCue | null): string | null {
    if (this.prefs.primaryLanguage.split('-')[0] !== 'en') return '请选择英文字幕进行精听。';
    if (cue?.id.startsWith('youtube-native-transcript-')) return 'YouTube 原生逐字稿的时间只用于跳转，不能用于精听。';
    return cuePracticeUnavailable(cue);
  }

  practice(cue: SubtitleCue): boolean {
    if (this.practiceUnavailable(cue)) return false;
    return this.listening.select(cue, this.prefs.subtitleOffset);
  }

  transcriptComplete() {
    const lang = this.match(this.prefs.primaryLanguage);
    return !!lang && (this.adapter.hasCompleteTranscript?.(lang) ?? this.adapter.platform === 'youtube');
  }

  transcriptEmptyReason() {
    const video = this.adapter.getVideoElement();
    const player = this.adapter.platform === 'youtube' ? video?.closest('.html5-video-player') : null;
    if (player?.classList.contains('ad-showing')) return 'ad';
    if (video?.paused && !video.played.length) return 'paused';
    const cc = player?.querySelector('.ytp-subtitles-button');
    // YouTube also signals an unavailable CC button by dimming its glyph.
    const ccUnavailable = cc?.matches(':disabled, [aria-disabled=true]') || !!cc?.querySelector('[fill-opacity="0.3"]');
    if (video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
      && !this.match('en') && ccUnavailable) return 'unavailable';
    return 'waiting';
  }

  nativeTranscript() {
    if (this.prefs.primaryLanguage.split('-')[0] !== 'en' || this.prefs.displayMode === 'chinese') return [];
    return this.adapter.getNativeTranscript?.() ?? [];
  }

  transcript(useNativeFallback = false) {
    const lang = this.match(this.prefs.primaryLanguage);
    const secondaryLang = this.match(this.prefs.secondaryLanguage);
    const primary = lang ? this.adapter.getCues(lang) : [];
    const secondary = secondaryLang ? this.adapter.getCues(secondaryLang) : [];
    if (!primary.length && useNativeFallback) return buildTranscript(this.nativeTranscript(), secondary);
    const rows = buildTranscript(primary, secondary);
    if (!import.meta.env.FEATURE_AUTO_TRANSLATE) return rows;
    return rows.map(row => ({
      ...row,
      secondaryText: row.secondaryText ?? this.translatedCues.get(row.id)?.text
    }));
  }

  neighbors(cue: SubtitleCue) {
    const lang = this.match(this.prefs.primaryLanguage);
    const primary = lang ? this.adapter.getCues(lang) : [];
    return neighboringCues(cue.id.startsWith('youtube-native-transcript-') ? this.nativeTranscript() : primary, cue);
  }

  seek(time: number) {
    this.listening.cancel(true);
    this.adapter.seekTo(mediaTime(time, this.prefs.subtitleOffset));
  }

  constructor(private adapter: SubtitleAdapter, private prefs: UserPreferences) {}

  setUpdateCallback(cb: (primary: SubtitleCue | null, secondary: SubtitleCue | null) => void) {
    this.callback = cb;
  }

  private match(code: string) {
    return this.available.find(l => l.code === code)?.code
      ?? this.available.find(l => l.code.split('-')[0] === code.split('-')[0])?.code
      ?? null;
  }

  async initialize() {
    if (this.disposed) return;
    this.stopDiscovery ??= this.adapter.onSubtitleLanguagesChanged?.(() => this.scheduleDiscovery());
    const epoch = ++this.operationEpoch;
    this.initializing = epoch;
    try {
      let discovered: Language[] = [];
      for (let i = 0; i < 8; i += 1) {
        discovered = await this.adapter.getAvailableLanguages();
        if (epoch !== this.operationEpoch) return;
        if (discovered.length) {
          this.available = discovered;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 300));
      }

      if (epoch !== this.operationEpoch) return;
      await this.bind(epoch);
      if (epoch !== this.operationEpoch) return;
      this.adapter.setSubtitleOffset(this.prefs.subtitleOffset);

    } finally {
      if (this.initializing === epoch) {
        this.initializing = null;
        if (this.discoveryDirty) { this.discoveryDirty = false; this.scheduleDiscovery(); }
      }
    }
  }

  private scheduleDiscovery() {
    if (this.disposed) return;
    if (this.initializing !== null) { this.discoveryDirty = true; return; }
    if (this.discoveryQueued) { this.discoveryDirty = true; return; }
    this.discoveryQueued = true;
    const epoch = this.operationEpoch;
    void Promise.resolve().then(async () => {
      const languages = await this.adapter.getAvailableLanguages();
      if (this.disposed || epoch !== this.operationEpoch) return;
      const previous = [this.match(this.prefs.primaryLanguage), this.match(this.prefs.secondaryLanguage)].join('|');
      this.available = languages;
      const next = [this.match(this.prefs.primaryLanguage), this.match(this.prefs.secondaryLanguage)].join('|');
      if (next !== previous) await this.bind();
      else if (import.meta.env.FEATURE_AUTO_TRANSLATE && this.secondaryNeedsFallback && !this.episodeJob && this.transcriptComplete()) {
        const lang = this.match(this.prefs.primaryLanguage);
        const cue = this.primary ?? (lang && this.adapter.getCues(lang)[0]);
        if (cue) void this.translateSecondary(cue);
      }
      this.callback?.(this.primary, this.secondary);
    }).catch(() => {}).finally(() => {
      this.discoveryQueued = false;
      if (this.discoveryDirty) { this.discoveryDirty = false; this.scheduleDiscovery(); }
    });
  }

  private async bind(epoch = ++this.operationEpoch) {
    this.unsubs.forEach(fn => fn());
    this.unsubs = [];
    this.translationEpoch += 1;
    this.stopTranslation();
    this.primary = null;
    this.secondary = null;
    this.secondaryNeedsFallback = false;

    const primaryLang = this.match(this.prefs.primaryLanguage);
    const secondaryLang = this.match(this.prefs.secondaryLanguage);

    if (primaryLang) {
      // Prime the primary stream first. This matters for Netflix live capture,
      // where the first requested track becomes the active DOM-captured track.
      await this.adapter.fetchSubtitles(primaryLang);
      if (epoch !== this.operationEpoch) return;

      this.unsubs.push(this.adapter.subscribeToSubtitles(primaryLang, cue => {
        this.primary = cue;

        if (!cue) {
          if (this.secondaryNeedsFallback) this.secondary = null;
          this.callback?.(this.primary, this.secondary);
          return;
        }

        if (this.secondaryNeedsFallback) {
          this.secondary = null;
          void this.translateSecondary(cue);
        }

        this.callback?.(this.primary, this.secondary);
      }));
    }

    if (secondaryLang && secondaryLang !== primaryLang) {
      const secondaryProbe = await this.adapter.fetchSubtitles(secondaryLang);
      if (epoch !== this.operationEpoch) return;
      this.secondaryNeedsFallback = import.meta.env.FEATURE_AUTO_TRANSLATE && shouldUseSecondaryFallback(
        primaryLang,
        secondaryLang,
        secondaryProbe.length
      );

      // Keep a subscription even when the initial probe is empty. If a delayed
      // native cue arrives we immediately stop using translated fallback.
      this.unsubs.push(this.adapter.subscribeToSubtitles(secondaryLang, cue => {
        if (cue) {
          this.secondaryNeedsFallback = false;
          this.translationEpoch += 1;
          this.stopTranslation();
          this.secondary = cue;
        } else if (!this.secondaryNeedsFallback) {
          this.secondary = null;
        }

        this.callback?.(this.primary, this.secondary);
      }));

      if (this.secondaryNeedsFallback && this.primary) {
        void this.translateSecondary(this.primary);
      }
    } else if (import.meta.env.FEATURE_AUTO_TRANSLATE) {
      this.secondaryNeedsFallback = Boolean(primaryLang);
      if (this.primary) void this.translateSecondary(this.primary);
    }
    if (this.secondaryNeedsFallback && !this.primary && primaryLang) {
      const time = this.currentTime() + this.prefs.subtitleOffset;
      const next = this.adapter.getCues(primaryLang).find(c => c.endTime >= time);
      if (next) void this.translateSecondary(next);
    }
  }

  private translatedCue(cue: SubtitleCue): SubtitleCue | undefined {
    if (!import.meta.env.FEATURE_AUTO_TRANSLATE) return;
    if (!cue.overlappingCueIds) return this.translatedCues.get(cue.id);
    const lines = cue.overlappingCueIds.map(id => this.translatedCues.get(id)?.text);
    if (lines.some(line => !line)) return;
    const text = lines.join('\n');
    return { ...cue, id: cue.id + '-translated', text, translatedText: text };
  }

  private async translateSecondary(cue: SubtitleCue) {
    if (!import.meta.env.FEATURE_AUTO_TRANSLATE || !this.translationAllowed()) return;
    const cached = this.translatedCue(cue);
    if (cached && this.primary?.id === cue.id) {
      this.secondary = { ...cached, startTime: cue.startTime, endTime: cue.endTime };
      this.callback?.(this.primary, this.secondary);
    }
    if (this.episodeJob || !this.transcriptComplete()) return;
    const lang = this.match(this.prefs.primaryLanguage);
    const cues = lang ? this.adapter.getCues(lang).map(c => ({ ...c })) : [];
    if (!cues.length) return;
    const epoch = this.translationEpoch;
    const job = new EpisodeTranslationJob(cues, this.prefs.primaryLanguage, this.prefs.secondaryLanguage, {
      read: async key => {
        if (key !== this.episodeCacheKey) {
          this.episodeCacheKey = key;
          this.episodeCache.clear();
        }
        return Array.from(this.episodeCache);
      },
      write: async (key, index, text) => {
        if (key === this.episodeCacheKey) this.episodeCache.set(index, text);
      }
    }, () => {
      if (epoch !== this.translationEpoch || !this.translationAllowed()) return;
      for (const [index, text] of job.results) {
        const source = cues[index];
        this.translatedCues.set(source.id, { ...source, id: source.id + '-translated', text, translatedText: text });
      }
      const active = this.primary && this.translatedCue(this.primary);
      if (active && this.primary) this.secondary = { ...active, startTime: this.primary.startTime, endTime: this.primary.endTime };
      this.callback?.(this.primary, this.secondary);
    });
    this.episodeJob = job;
    await job.start();
  }

  async updatePreferences(next: UserPreferences, { preservePlaybackSpeed = false } = {}) {
    const languageChanged =
      next.primaryLanguage !== this.prefs.primaryLanguage ||
      next.secondaryLanguage !== this.prefs.secondaryLanguage;
    const translationChanged = import.meta.env.FEATURE_AUTO_TRANSLATE && (next.displayMode !== this.prefs.displayMode || next.localTranslationEnabled !== this.prefs.localTranslationEnabled || siteEnabled(next, this.adapter.platform) !== siteEnabled(this.prefs, this.adapter.platform));
    const playbackSpeedChanged = next.playbackSpeed !== this.prefs.playbackSpeed;

    if (languageChanged || next.subtitleOffset !== this.prefs.subtitleOffset) this.listening.close();
    if (playbackSpeedChanged) this.listening.cancel(true);
    this.prefs = next;
    if (translationChanged) {
      this.translationEpoch++;
      this.stopTranslation();
      if (this.secondaryNeedsFallback) this.secondary = null;
    }
    this.adapter.setSubtitleOffset(next.subtitleOffset);

    const video = this.adapter.getVideoElement();
    if (video && playbackSpeedChanged && !preservePlaybackSpeed) video.playbackRate = next.playbackSpeed;

    if (languageChanged && this.available.length) {
      await this.bind();
    }

    if (translationChanged && this.primary) void this.translateSecondary(this.primary);
    this.callback?.(this.primary, this.secondary);
  }

  async resetSession() {
    this.listening.close();
    this.operationEpoch += 1;
    this.stopTranslation();
    this.translationEpoch += 1;
    this.unsubs.forEach(fn => fn());
    this.unsubs = [];
    this.primary = null;
    this.secondary = null;
    this.secondaryNeedsFallback = false;
    this.adapter.resetSession();
    this.callback?.(null, null);
    await this.initialize();
  }

  previous() {
    this.listening.cancel(true);
    const lang = this.match(this.prefs.primaryLanguage);
    if (lang) this.adapter.seekToPreviousCue(lang);
  }

  next() {
    this.listening.cancel(true);
    const lang = this.match(this.prefs.primaryLanguage);
    if (lang) this.adapter.seekToNextCue(lang);
  }

  repeat() {
    this.listening.cancel(true);
    const lang = this.match(this.prefs.primaryLanguage);
    if (lang) this.adapter.repeatCurrentCue(lang);
  }

  togglePlay() {
    this.listening.cancel(true);
    const video = this.adapter.getVideoElement();
    if (!video) return;
    if (video.paused) void video.play();
    else video.pause();
  }

  onTimeUpdate(callback: (time: number) => void) {
    return this.adapter.onTimeUpdate(callback);
  }

  currentTime() {
    return this.adapter.getCurrentTime();
  }

  cleanup() {
    this.disposed = true;
    this.stopDiscovery?.(); this.stopDiscovery = undefined;
    this.listening.dispose();
    this.operationEpoch += 1;
    this.stopTranslation();
    this.translationEpoch += 1;
    this.unsubs.forEach(fn => fn());
    this.unsubs = [];
    this.adapter.destroy();
  }
}
