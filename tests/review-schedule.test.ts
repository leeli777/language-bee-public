import { describe, expect, it } from 'vitest';
import { nextReviewState } from '../src/vocabulary/review-schedule';

const fresh = { dueAt: 0, intervalDays: 0, easeFactor: 2.5, repetitions: 0 };

describe('review scheduling', () => {
  it('schedules Again for ten minutes', () => {
    const next = nextReviewState(fresh, 'again', 1_000);
    expect(next.dueAt).toBe(1_000 + 10 * 60 * 1000);
    expect(next.repetitions).toBe(0);
  });

  it('uses distinct first intervals for Good and Easy', () => {
    expect(nextReviewState(fresh, 'good', 0).intervalDays).toBe(1);
    expect(nextReviewState(fresh, 'easy', 0).intervalDays).toBe(4);
  });
});
