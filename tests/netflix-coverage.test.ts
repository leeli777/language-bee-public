import { expect, it } from 'vitest';
import { netflixCoverage } from '../src/content/netflix-coverage';

const cue = (startTime: number, endTime: number) => ({ id: String(startTime), text: 'Dialogue', startTime, endTime });

it.each([0, NaN, Infinity, -1])('keeps an authoritative candidate pending with duration %s', duration => {
  expect(netflixCoverage([cue(0, 10)], duration, true)).toBe('pending');
});

it('recognizes long opening, interior and credits gaps in a verified full resource', () => {
  const cues = [cue(110, 113), cue(115, 119), cue(1300, 1303), cue(1304, 1310), cue(2900, 2902), cue(2915, 2920)];
  expect(netflixCoverage(cues, 3600, true)).toBe('complete');
  expect(netflixCoverage(cues, 3600, false)).toBe('partial');
});

it('rejects empty, malformed, estimated and abnormally sparse tracks', () => {
  for (const cues of [[], [cue(0, Infinity)], [cue(-1, 100)], [cue(900, 910)], [cue(0, 700)],
    [{ ...cue(0, 1), endTimeEstimated: true }], [cue(1, 2), cue(320, 322)]]) {
    expect(netflixCoverage(cues, 800, true)).toBe('partial');
  }
});

it('keeps a long valid cue and tolerates an isolated malformed entry in a full episode', () => {
  const regular = Array.from({ length: 50 }, (_, i) => cue(i * 20, i * 20 + 2));
  expect(netflixCoverage([...regular, cue(1050, 1130), cue(1160, Infinity)], 1200, true)).toBe('complete');
  expect(netflixCoverage([...regular, cue(1050, Infinity), cue(1160, Infinity)], 1200, true)).toBe('partial');
});

it.each([3600, 7200, 10800])('rejects a three-cue track in a %s-second title', duration => {
  expect(netflixCoverage([cue(110, 113), cue(1300, 1303), cue(2900, 2902)], duration, true)).toBe('partial');
});
