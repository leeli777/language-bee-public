import { describe, expect, it } from 'vitest';
import { resolveCueTransition } from '../src/content/cue-transition';
import type { SubtitleCue } from '../src/shared/types';

const cues: SubtitleCue[] = [
  { id: 'a', startTime: 0, endTime: 2, text: 'hello' },
  { id: 'b', startTime: 4, endTime: 6, text: 'world' }
];

describe('cue transition', () => {
  it('shows the latest rolling automatic cue when timestamps overlap, including after backward seek', () => {
    const rolling = [{ id: 'a', startTime: 0, endTime: 5, text: 'Previous' }, { id: 'b', startTime: 2.5, endTime: 7, text: 'Current' }];
    expect(resolveCueTransition(rolling, 3, 0).cue?.id).toBe('b');
    expect(resolveCueTransition(rolling, 1, 1).cue?.id).toBe('a');
  });
  it('emits a clear transition when playback leaves a cue', () => {
    const result = resolveCueTransition(cues, 2.5, 0);
    expect(result.changed).toBe(true);
    expect(result.index).toBe(-1);
    expect(result.cue).toBeNull();
  });

  it('finds the next cue after a gap', () => {
    const result = resolveCueTransition(cues, 4.2, -1);
    expect(result.changed).toBe(true);
    expect(result.index).toBe(1);
    expect(result.cue?.id).toBe('b');
  });
});

it('preserves overlapping manual lines in source order and keeps their internal line breaks', () => {
  const manual = [
    { id: 'a', startTime: 1, endTime: 4, text: 'First\ncontinued' },
    { id: 'b', startTime: 2, endTime: 6, text: 'Second' }
  ];
  expect(resolveCueTransition(manual, 3, -1, true).cue?.text).toBe('First\ncontinued\nSecond');
  expect(resolveCueTransition(manual, 5, 1, true).cue?.text).toBe('Second');
  expect(resolveCueTransition(manual, 1.5, 1, true).cue?.text).toBe('First\ncontinued');
});
