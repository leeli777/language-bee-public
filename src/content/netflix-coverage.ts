import type { SubtitleCue } from '@/shared/types';

export type NetflixCoverage = 'pending' | 'partial' | 'complete';

export function netflixCoverage(cues: SubtitleCue[], duration: number, authoritative: boolean): NetflixCoverage {
  if (!authoritative || !cues.length) return 'partial';
  if (!Number.isFinite(duration) || duration <= 0) return 'pending';

  // A verified native resource defines coverage. Timing is a sanity check,
  // since long stretches with no dialogue can occur anywhere in a title.
  // Allow up to 2% malformed entries without discarding the usable transcript.
  const valid = cues.filter(cue => validNetflixCue(cue, duration));
  const minimumCues = Math.max(duration > 600 ? 3 : 1, Math.ceil(duration / 600));
  if (valid.length < minimumCues || valid.length < cues.length * 0.98) return 'partial';
  return 'complete';
}

export function validNetflixCue(cue: SubtitleCue, duration: number) {
  return !cue.endTimeEstimated && Number.isFinite(cue.startTime) &&
    Number.isFinite(cue.endTime) && cue.startTime >= 0 && cue.startTime < duration &&
    cue.endTime > cue.startTime && cue.endTime <= duration + 30 && cue.text.trim().length > 0;
}
