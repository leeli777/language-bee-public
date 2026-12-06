import type { SubtitleAdapter } from '@/shared/types';

/** A vocabulary link explicitly requests a single seek; normal playback URLs do nothing. */
export function restoreSourcePosition(adapter: SubtitleAdapter) {
  if (adapter.platform !== 'netflix') return () => {};
  const url = new URL(window.location.href);
  const raw = url.searchParams.get('lb_time');
  const time = raw === null || !raw.trim() ? NaN : Number(raw);
  if (!Number.isFinite(time) || time < 0) return () => {};
  let attempts = 0;
  const timer = window.setInterval(() => {
    if (window.location.pathname !== url.pathname || ++attempts > 40) { clearInterval(timer); return; }
    const video = adapter.getVideoElement();
    if (!video || video.readyState < 1 || !Number.isFinite(video.duration) || time >= video.duration) return;
    if (Math.abs(video.currentTime - time) < 1) {
      video.pause();
      const current = new URL(window.location.href);
      current.searchParams.delete('lb_time');
      window.history.replaceState(window.history.state, '', current);
      clearInterval(timer);
      return;
    }
    // Give the native asynchronous seek time to settle before retrying.
    if (!video.seeking && attempts % 4 === 1) { video.pause(); adapter.seekTo(time); }
  }, 250);
  return () => clearInterval(timer);
}
