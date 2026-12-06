import { parseVTT } from '../subtitle-parsers';
import type { SubtitleAdapter, SubtitleCue, Language, Platform } from '@/shared/types';
import { resolveCueTransition } from '@/content/cue-transition';
import { mediaTime } from '../cue-time';

export abstract class BaseAdapter implements SubtitleAdapter {
  abstract platform: Platform;
  protected video: HTMLVideoElement | null = null;
  protected subtitleCallbacks: Map<string, (cue: SubtitleCue | null) => void> = new Map();
  protected timeUpdateCallbacks: Set<(time: number) => void> = new Set();
  protected currentCues: Map<string, SubtitleCue[]> = new Map();
  protected activeCueIndices: Map<string, number> = new Map();
  protected subtitleOffset: number = 0;
  protected sessionEpoch = 0;
  private languageListeners = new Set<() => void>();
  // Only uninterrupted native observations can establish an estimated end.
  private openLiveCues = new Map<string, SubtitleCue>();

  getCues(lang: string): SubtitleCue[] {
    return (this.currentCues.get(lang) ?? []).map(cue => ({ ...cue }));
  }

  abstract isActive(): boolean;
  abstract getAvailableLanguages(): Promise<Language[]>;
  abstract fetchSubtitles(lang: string): Promise<SubtitleCue[]>;

  onSubtitleLanguagesChanged(callback: () => void) {
    this.languageListeners.add(callback);
    return () => { this.languageListeners.delete(callback); };
  }

  protected notifySubtitleLanguagesChanged() {
    this.languageListeners.forEach(callback => callback());
  }

  protected setCues(lang: string, cues: SubtitleCue[]) {
    const wasVisible = (this.activeCueIndices.get(lang) ?? -1) >= 0;
    this.currentCues.set(lang, cues);
    const open = this.openLiveCues.get(lang);
    if (open && !cues.includes(open)) this.openLiveCues.delete(lang);
    this.activeCueIndices.set(lang, -1);
    this.handleTimeUpdate();
    if (wasVisible && this.activeCueIndices.get(lang) === -1) this.subtitleCallbacks.get(lang)?.(null);
  }

  getVideoElement(): HTMLVideoElement | null {
    return this.video;
  }

  getCurrentTime(): number {
    return this.video?.currentTime ?? 0;
  }

  setSubtitleOffset(offset: number): void {
    this.subtitleOffset = offset;
  }

  getSubtitleOffset(): number {
    return this.subtitleOffset;
  }

  subscribeToSubtitles(
    lang: string,
    callback: (cue: SubtitleCue | null) => void
  ): () => void {
    this.subtitleCallbacks.set(lang, callback);
    const epoch = this.sessionEpoch;

    this.fetchSubtitles(lang).then((cues) => {
      if (epoch !== this.sessionEpoch || this.subtitleCallbacks.get(lang) !== callback) return;
      // Native interception may publish cues while the fallback fetch is in
      // flight. An empty response must not erase those cues or their index.
      if (cues.length === 0 && this.currentCues.get(lang)?.length) return;
      this.setCues(lang, cues);
    }).catch(() => {
      if (epoch === this.sessionEpoch && this.subtitleCallbacks.get(lang) === callback && !this.currentCues.get(lang)?.length) callback(null);
    });

    return () => {
      if (this.subtitleCallbacks.get(lang) !== callback) return;
      this.subtitleCallbacks.delete(lang);
      this.currentCues.delete(lang);
      this.activeCueIndices.delete(lang);
      this.openLiveCues.delete(lang);
    };
  }

  onTimeUpdate(callback: (time: number) => void): () => void {
    this.timeUpdateCallbacks.add(callback);
    return () => {
      this.timeUpdateCallbacks.delete(callback);
    };
  }

  protected setupVideoListeners(): void {
    if (!this.video) return;

    this.video.addEventListener('timeupdate', this.handleTimeUpdate);
    this.video.addEventListener('seeking', this.handleSeeking);
  }

  protected cleanupVideoListeners(): void {
    if (!this.video) return;

    this.video.removeEventListener('timeupdate', this.handleTimeUpdate);
    this.video.removeEventListener('seeking', this.handleSeeking);
  }

  protected publishLiveCue(lang: string, cue: SubtitleCue): void {
    if (!cue.text.trim() || !Number.isFinite(cue.startTime) ||
        !Number.isFinite(cue.endTime) || cue.endTime <= cue.startTime || this.video?.seeking) return;

    const newLanguage = !this.currentCues.has(lang);
    const cues = this.currentCues.get(lang) ?? [];
    const duplicate = cues.find(existing =>
      Math.abs(existing.startTime - cue.startTime) < 0.25 && liveCueText(existing.text) === liveCueText(cue.text)
    );
    const active = cues[this.activeCueIndices.get(lang) ?? -1];
    const next = duplicate ?? cue;
    const previous = this.openLiveCues.get(lang);
    if (previous && previous !== next && cue.startTime > previous.startTime) {
      previous.endTime = cue.startTime;
      previous.endTimeEstimated = false;
    }
    this.openLiveCues.delete(lang);
    if (next.endTimeEstimated) this.openLiveCues.set(lang, next);

    if (!duplicate) {
      cues.push(next);
      cues.sort((a, b) => a.startTime - b.startTime);
      this.currentCues.set(lang, cues);
    }
    const index = cues.indexOf(next);
    this.activeCueIndices.set(lang, index);
    if (newLanguage) this.notifySubtitleLanguagesChanged();
    if (active === next) return;
    this.subtitleCallbacks.get(lang)?.(next);
  }

  protected publishLiveClear(lang: string, time: number): void {
    if (!Number.isFinite(time) || this.video?.seeking) return;
    const open = this.openLiveCues.get(lang);
    if (open) {
      if (time - 0.001 <= open.startTime) return;
      open.endTime = time - 0.001;
      open.endTimeEstimated = false;
      this.openLiveCues.delete(lang);
    }
    const activeIndex = this.activeCueIndices.get(lang) ?? -1;
    if (activeIndex === -1) return;
    this.activeCueIndices.set(lang, -1);
    this.subtitleCallbacks.get(lang)?.(null);
  }

  protected combineOverlaps(_lang: string) { return false; }
  private readonly visibleTexts = new Map<string, string>();

  private handleTimeUpdate = (): void => {
    const currentTime = this.getCurrentTime();
    const adjustedTime = currentTime + this.subtitleOffset;

    this.timeUpdateCallbacks.forEach((callback) => callback(currentTime));

    this.subtitleCallbacks.forEach((callback, lang) => {
      const cues = this.currentCues.get(lang);
      if (!cues || cues.length === 0) return;

      const currentIndex = this.activeCueIndices.get(lang) ?? -1;
      const open = this.openLiveCues.get(lang);
      // Unobserved estimates (e.g. interrupted by a seek) cannot win timeline
      // lookup over a track cue. A currently observed caption remains open.
      const eligible = cues.filter(cue => !cue.endTimeEstimated || cue === open);
      const combine = this.combineOverlaps(lang);
      const transition = resolveCueTransition(eligible, adjustedTime, -1, combine);
      const visible = open && adjustedTime >= open.startTime ? open : transition.cue;
      const index = open && open === visible ? cues.indexOf(open) :
        transition.index >= 0 ? cues.indexOf(eligible[transition.index]) : -1;
      const text = visible?.text ?? '';
      const changed = index !== currentIndex || (combine && text !== (this.visibleTexts.get(lang) ?? ''));
      if (!changed) return;
      this.visibleTexts.set(lang, text);
      this.activeCueIndices.set(lang, index);
      callback(visible);
    });
  };

  private handleSeeking = (): void => {
    this.openLiveCues.clear();
    this.activeCueIndices.forEach((currentIndex, lang) => {
      this.activeCueIndices.set(lang, -1);
      if (currentIndex !== -1) {
        this.subtitleCallbacks.get(lang)?.(null);
      }
    });
  };

  resetSession(): void {
    this.sessionEpoch += 1;
    this.currentCues.clear();
    this.openLiveCues.clear();
    this.activeCueIndices.clear();
    this.visibleTexts.clear();
  }

  destroy(): void {
    this.cleanupVideoListeners();
    this.resetSession();
    this.subtitleCallbacks.clear();
    this.timeUpdateCallbacks.clear();
    this.languageListeners.clear();
    this.video = null;
  }

  protected findCueAtTime(
    cues: SubtitleCue[],
    time: number,
    startIndex: number
  ): SubtitleCue | null {
    const searchStart = Math.max(0, startIndex);

    for (let i = searchStart; i < cues.length; i++) {
      const cue = cues[i];
      if (time >= cue.startTime && time <= cue.endTime) {
        return cue;
      }
      if (cue.startTime > time) {
        break;
      }
    }

    if (startIndex > 0) {
      for (let i = startIndex - 1; i >= 0; i--) {
        const cue = cues[i];
        if (time >= cue.startTime && time <= cue.endTime) {
          return cue;
        }
        if (cue.endTime < time) {
          break;
        }
      }
    }

    return null;
  }

  protected parseVTT(content: string): SubtitleCue[] { return parseVTT(content); }

  seekTo(time: number): void {
    if (this.video) {
      this.video.currentTime = time;
    }
  }

  seekToPreviousCue(lang: string): SubtitleCue | null {
    const cues = this.currentCues.get(lang);
    if (!cues || cues.length === 0) return null;

    const currentTime = this.getCurrentTime() + this.subtitleOffset;
    const currentIndex = this.activeCueIndices.get(lang) ?? -1;

    let targetIndex = currentIndex - 1;
    if (currentIndex >= 0 && currentTime - cues[currentIndex].startTime > 1) {
      targetIndex = currentIndex;
    }

    if (targetIndex < 0) {
      targetIndex = 0;
    }

    const cue = cues[targetIndex];
    this.seekTo(mediaTime(cue.startTime, this.subtitleOffset));
    return cue;
  }

  seekToNextCue(lang: string): SubtitleCue | null {
    const cues = this.currentCues.get(lang);
    if (!cues || cues.length === 0) return null;

    const currentIndex = this.activeCueIndices.get(lang) ?? -1;
    const targetIndex = Math.min(currentIndex + 1, cues.length - 1);

    const cue = cues[targetIndex];
    this.seekTo(mediaTime(cue.startTime, this.subtitleOffset));
    return cue;
  }

  repeatCurrentCue(lang: string): SubtitleCue | null {
    const cues = this.currentCues.get(lang);
    if (!cues || cues.length === 0) return null;

    const currentIndex = this.activeCueIndices.get(lang) ?? 0;
    const cue = cues[Math.max(0, currentIndex)];
    this.seekTo(mediaTime(cue.startTime, this.subtitleOffset));
    return cue;
  }
}

function liveCueText(text: string) {
  return text.normalize('NFC').trim().replace(/\s+/g, ' ');
}
