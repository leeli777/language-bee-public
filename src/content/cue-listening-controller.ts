import type { SubtitleCue } from '@/shared/types';
import { mediaTime } from './cue-time';

export type ListeningPhase = 'idle' | 'ready' | 'seeking' | 'playing' | 'waiting' | 'finished' | 'error';
export interface ListeningState {
  phase: ListeningPhase;
  cue: SubtitleCue | null;
  repetitions: number;
  pauseSeconds: number;
  completed: number;
  revealed: boolean;
  error: string | null;
}

export function cuePracticeUnavailable(cue: SubtitleCue | null): string | null {
  if (!cue) return '需要英文字幕。';
  if (cue.endTimeEstimated) return '请等这句字幕结束后，再在逐字稿中选择。';
  if (!Number.isFinite(cue.startTime) || !Number.isFinite(cue.endTime) || cue.endTime <= cue.startTime) {
    return '这句字幕没有可用的播放范围。';
  }
  return null;
}

/** Owns only explicit cue practice; normal player actions always take priority. */
export class CueListeningController {
  private state: ListeningState = {
    phase: 'idle', cue: null, repetitions: 3, pauseSeconds: 1,
    completed: 0, revealed: false, error: null
  };
  private listeners = new Set<() => void>();
  private generation = 0;
  private selectedVideo: HTMLVideoElement | null = null;
  private from = 0;
  private to = 0;
  private cleanupRun: (() => void) | undefined;
  private cleanupSelection?: () => void;

  constructor(private getVideo: () => HTMLVideoElement | null, private seek?: (time: number) => void) {}

  getSnapshot = (): ListeningState => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(patch: Partial<ListeningState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(listener => listener());
  }

  private detach() {
    this.generation++;
    this.cleanupRun?.();
    this.cleanupRun = undefined;
  }

  select(cue: SubtitleCue, offset: number): boolean {
    this.close();
    const video = this.getVideo();
    const reason = cuePracticeUnavailable(cue);
    const from = mediaTime(cue.startTime, offset);
    const to = cue.endTime - offset;
    if (reason || !video || !Number.isFinite(offset) || to <= from) return false;
    this.selectedVideo = video;
    this.from = from;
    this.to = to;
    video.pause();
    this.update({ phase: 'ready', cue: { ...cue }, completed: 0, revealed: false, error: null });
    const nativeAction = () => {
      if (!this.cleanupRun) this.cancel(true);
    };
    video.addEventListener('play', nativeAction);
    video.addEventListener('seeking', nativeAction);
    this.cleanupSelection = () => { video.removeEventListener('play', nativeAction); video.removeEventListener('seeking', nativeAction); };
    return true;
  }

  configure(repetitions: number, pauseSeconds: number) {
    if (this.cleanupRun) return;
    if (!Number.isInteger(repetitions) || repetitions < 1 || repetitions > 5 ||
        !Number.isFinite(pauseSeconds) || pauseSeconds < 0 || pauseSeconds > 5) return;
    this.update({ repetitions, pauseSeconds });
  }

  toggleReveal() { this.update({ revealed: !this.state.revealed }); }

  cancel(clearSelection = false) {
    this.detach();
    if (clearSelection) { this.selectedVideo = null; this.cleanupSelection?.(); this.cleanupSelection = undefined; }
    this.update({
      phase: clearSelection || !this.state.cue ? 'idle' : 'ready',
      ...(clearSelection ? { cue: null, revealed: false, completed: 0 } : {}),
      error: null
    });
  }

  stop() {
    const video = this.selectedVideo;
    this.cancel();
    // Never pause a replacement video because a previous run was stopped.
    if (video && video === this.getVideo()) video.pause();
  }

  close() {
    const video = this.selectedVideo;
    const running = !!this.cleanupRun;
    this.cancel(true);
    if (running && video && video === this.getVideo() && !video.paused) video.pause();
  }

  dispose() { this.close(); this.listeners.clear(); }

  start() {
    const video = this.getVideo();
    if (!this.state.cue) return;
    if (!video || video !== this.selectedVideo) { this.cancel(true); return; }
    this.detach();
    const run = this.generation;
    const ranges = video.seekable;
    let available = false;
    for (let i = 0; i < ranges.length; i++) {
      if (ranges.start(i) <= this.from && ranges.end(i) >= this.to) available = true;
    }
    if (!available) {
      this.update({ phase: 'error', error: '这句字幕暂时无法跳转，请等视频加载后重试。' });
      return;
    }

    let frame: number | undefined;
    let delay: ReturnType<typeof setTimeout> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    let target: number | null = null;
    let playRequested = false;
    let expectedPauses = 0;
    const active = () => run === this.generation;
    const cancelTimer = () => { if (deadline !== undefined) clearTimeout(deadline); deadline = undefined; };
    const pause = () => {
      if (!video.paused) { expectedPauses++; video.pause(); }
    };
    const fail = (message: string) => {
      if (!active()) return;
      this.detach();
      video.pause();
      this.update({ phase: 'error', error: message });
    };
    const timeout = () => {
      cancelTimer();
      deadline = setTimeout(() => fail('播放启动超时，请重试。'), 5000);
    };
    const interrupted = () => { if (active()) this.cancel(true); };
    const finishSeek = () => {
      if (!active() || target === null) return;
      if (Math.abs(video.currentTime - target) > 0.12 || video.currentTime >= this.to) {
        fail('播放器无法跳转到这句字幕，请尝试其他句子。'); return;
      }
      target = null;
      playRequested = true;
      timeout();
      try {
        void video.play().then(() => {
          if (!active()) return;
          cancelTimer();
          if (video.paused) { fail('播放启动前已被暂停。'); return; }
          this.update({ phase: 'playing' });
          checkTime();
        }, () => fail('播放被阻止，请点击开始重试。'));
      } catch { fail('播放被阻止，请点击开始重试。'); }
    };
    const begin = () => {
      if (!active()) return;
      if (video !== this.getVideo()) { interrupted(); return; }
      // Native properties change before their events reach our listeners.
      if (this.state.phase === 'waiting' && (video.seeking || !video.paused)) {
        interrupted(); return;
      }
      playRequested = false;
      this.update({ phase: 'seeking', error: null });
      pause();
      target = this.from;
      timeout();
      if (Math.abs(video.currentTime - target) < 0.01 && !video.seeking) finishSeek();
      else {
        try { if (this.seek) this.seek(target); else video.currentTime = target; }
        catch { fail('播放器无法跳转到这句字幕。'); }
      }
    };
    const checkTime = () => {
      if (!active()) return;
      if (video !== this.getVideo()) { interrupted(); return; }
      if (this.state.phase !== 'playing') return;
      // currentTime/seeking change before the queued native seeking event.
      // A frame in that window must not count the seek as a completed cue.
      if (video.seeking) { interrupted(); return; }
      if (video.currentTime < this.from - 0.15) { interrupted(); return; }
      if (video.currentTime < this.to) return;
      const completed = this.state.completed + 1;
      if (completed >= this.state.repetitions) {
        this.detach();
        video.pause();
        this.update({ phase: 'finished', completed });
      } else {
        this.update({ phase: 'waiting', completed });
        pause();
        delay = setTimeout(begin, this.state.pauseSeconds * 1000);
      }
    };
    const onSeeking = () => {
      if (target !== null && Math.abs(video.currentTime - target) <= 0.12) return;
      interrupted();
    };
    const onPause = () => {
      if (expectedPauses > 0) { expectedPauses--; return; }
      if (video.paused) interrupted();
    };
    const onPlay = () => { if (!playRequested || this.state.phase === 'waiting') interrupted(); };
    const handlers: Array<[string, EventListener]> = [
      ['seeking', onSeeking], ['seeked', finishSeek], ['pause', onPause], ['play', onPlay],
      ['ratechange', interrupted], ['ended', interrupted], ['error', interrupted], ['timeupdate', checkTime]
    ];
    handlers.forEach(([name, handler]) => video.addEventListener(name, handler));
    this.cleanupRun = () => {
      handlers.forEach(([name, handler]) => video.removeEventListener(name, handler));
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (delay !== undefined) clearTimeout(delay);
      cancelTimer();
    };
    const tick = () => {
      checkTime();
      if (active()) frame = requestAnimationFrame(tick);
    };
    this.update({ completed: 0, error: null });
    begin();
    if (active()) frame = requestAnimationFrame(tick);
  }
}
