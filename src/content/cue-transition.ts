import type { SubtitleCue } from '@/shared/types';

export interface CueTransition {
  index: number;
  cue: SubtitleCue | null;
  changed: boolean;
}

export function findCueIndexAtTime(
  cues: SubtitleCue[],
  time: number,
  _startIndex: number
): number {
  // Automatic captions can overlap. Prefer the most recently started active cue.
  let low = 0, high = cues.length;
  while (low < high) { const middle = (low + high) >>> 1; if (cues[middle].startTime <= time) low = middle + 1; else high = middle; }
  for (let index = low - 1; index >= 0; index--) if (time <= cues[index].endTime) return index;
  return -1;
}

export function resolveCueTransition(
  cues: SubtitleCue[],
  time: number,
  currentIndex: number,
  combine = false
): CueTransition {
  const index = findCueIndexAtTime(cues, time, currentIndex);
  let cue = cues[index] ?? null;
  if (combine && cue) {
    const active = cues.slice(0, index + 1).filter(line => time <= line.endTime);
    if (active.length > 1) cue = {
      ...cue,
      id: JSON.stringify(active.map(line => line.id)),
      overlappingCueIds: active.map(line => line.id),
      startTime: active[0].startTime,
      endTime: Math.min(...active.map(line => line.endTime)),
      text: active.map(line => line.text).join('\n')
    };
  }
  return {
    index,
    cue,
    changed: index !== currentIndex
  };
}
