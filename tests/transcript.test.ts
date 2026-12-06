import { describe, expect, it } from 'vitest';
import { buildTranscript, neighboringCues, searchTranscript } from '../src/content/transcript';

const english = [
  { id: 'a', startTime: 1, endTime: 3, text: 'First sentence' },
  { id: 'b', startTime: 4, endTime: 6, text: 'Second sentence' },
  { id: 'c', startTime: 7, endTime: 9, text: 'Third sentence' }
];

describe('transcript context', () => {
  it('aligns secondary text by overlap, never by array position or across a gap', () => {
    const rows = buildTranscript(english, [{ id: 'zh', startTime: 4.2, endTime: 5.8, text: '第二句' }]);
    expect(rows.map(r => r.secondaryText)).toEqual([undefined, '第二句', undefined]);
    expect(searchTranscript(rows, ' 第 二 ')).toEqual([]);
    expect(searchTranscript(rows, '第二')).toEqual([rows[1]]);
    expect(searchTranscript(rows, 'FIRST')).toEqual([rows[0]]);
  });
  it('saves independent neighbors and leaves unseen live next cues absent', () => {
    const context = neighboringCues(english, english[1]);
    expect(context.previousCue?.text).toBe('First sentence');
    expect(context.nextCue?.text).toBe('Third sentence');
    context.previousCue!.text = 'edited copy';
    expect(english[0].text).toBe('First sentence');
    expect(neighboringCues(english.slice(0, 2), english[1]).nextCue).toBeUndefined();
    expect(neighboringCues([], english[1])).toEqual({});
  });
});
