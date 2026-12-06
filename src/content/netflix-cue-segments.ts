import type { SubtitleCue } from '@/shared/types';

/** Netflix positions simultaneous subtitle paragraphs separately. Flatten their
 * active text into non-overlapping intervals before single-cue playback/translation.
 * Do not apply this to YouTube rolling automatic captions. */
export function netflixCueSegments(cues: SubtitleCue[]): SubtitleCue[] {
  const events = new Map<number, { starts: number[]; ends: number[] }>();
  cues.forEach((cue, index) => {
    if (!Number.isFinite(cue.startTime) || !Number.isFinite(cue.endTime) || cue.endTime <= cue.startTime) return;
    for (const [time, kind] of [[cue.startTime, 'starts'], [cue.endTime, 'ends']] as const) {
      const event = events.get(time) ?? { starts: [], ends: [] };
      event[kind].push(index); events.set(time, event);
    }
  });
  const times = [...events.keys()].sort((a,b) => a-b);
  const active = new Set<number>();
  const result: SubtitleCue[] = [];
  for (let i=0; i<times.length-1; i++) {
    const startTime = times[i], endTime = times[i+1];
    const event = events.get(startTime)!;
    event.ends.forEach(index => active.delete(index));
    event.starts.forEach(index => active.add(index));
    const indices = [...active].sort((a,b) => a-b);
    // XML serialization order is not visual reading order. Sort only when all
    // active paragraphs have comparable coordinates; otherwise retain source order.
    const unit = cues[indices[0]]?.layout?.unit;
    if (unit && indices.every(index => cues[index].layout?.unit === unit)) {
      indices.sort((a,b) => cues[a].layout!.y - cues[b].layout!.y || cues[a].layout!.x - cues[b].layout!.x || a-b);
    }
    if (!indices.length) continue;
    const first = cues[indices[0]];
    if (indices.length === 1 && first.startTime === startTime && first.endTime === endTime) {
      result.push({...first}); continue;
    }
    result.push({ ...first, id: 'netflix-segment-' + JSON.stringify([indices.map(index=>cues[index].id), startTime, endTime]),
      startTime, endTime, text: [...new Set(indices.map(index=>cues[index].text))].join('\n') });
  }
  return result;
}
