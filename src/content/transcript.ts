import type { SubtitleCue, VocabContext } from '@/shared/types';

export interface TranscriptRow extends SubtitleCue { secondaryText?: string; }

export function buildTranscript(primary: SubtitleCue[], secondary: SubtitleCue[]): TranscriptRow[] {
  return primary.map(cue => ({
    ...cue,
    secondaryText: secondary.filter(other =>
      other.startTime < cue.endTime && other.endTime > cue.startTime
    ).map(other => other.text).filter((text, index, all) => all.indexOf(text) === index).join('\n') || undefined
  }));
}

export function searchTranscript(rows: TranscriptRow[], query: string): TranscriptRow[] {
  const q = query.trim().toLocaleLowerCase();
  return q ? rows.filter(row => `${row.text}\n${row.secondaryText ?? ''}`.toLocaleLowerCase().includes(q)) : rows;
}

export function neighboringCues(cues: SubtitleCue[], current: SubtitleCue): Pick<VocabContext, 'previousCue' | 'nextCue'> {
  const index = cues.findIndex(cue => cue.id === current.id && cue.startTime === current.startTime);
  if (index < 0) return {};
  return {
    previousCue: cues[index - 1] ? { ...cues[index - 1] } : undefined,
    nextCue: cues[index + 1] ? { ...cues[index + 1] } : undefined
  };
}

/** Rows are in timeline order. During gaps the last started row remains current. */
export function latestStartedRow(rows: TranscriptRow[], time: number): number {
  let start = 0;
  let end = rows.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (rows[middle].startTime <= time) start = middle + 1;
    else end = middle;
  }
  return start - 1;
}
