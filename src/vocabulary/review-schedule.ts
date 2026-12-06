import type { ReviewState } from '@/shared/types';

export const MAX_DATE = 8.64e15;
export const MAX_REVIEW_INTERVAL = 36500; // Cap at a century, well inside JavaScript's date range.
export const MAX_REVIEW_REPETITIONS = 1_000_000;
const clamp = (n: number, low: number, high: number, fallback: number) => Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : fallback;

export type ReviewGrade = 'again' | 'hard' | 'good' | 'easy';

export function nextReviewState(
  review: ReviewState,
  grade: ReviewGrade,
  now = Date.now()
): ReviewState {
  let intervalDays = clamp(review.intervalDays, 0, MAX_REVIEW_INTERVAL, 0);
  let easeFactor = clamp(review.easeFactor, 1.3, 3.2, 2.5);
  let repetitions = Math.floor(clamp(review.repetitions, 0, MAX_REVIEW_REPETITIONS, 0));
  now = clamp(now, 0, MAX_DATE, Date.now());

  if (grade === 'again') {
    repetitions = 0;
    intervalDays = 0;
    easeFactor = Math.max(1.3, easeFactor - 0.2);
  } else if (grade === 'hard') {
    repetitions += 1;
    intervalDays = Math.max(1, intervalDays ? intervalDays * 1.2 : 1);
    easeFactor = Math.max(1.3, easeFactor - 0.15);
  } else if (grade === 'good') {
    repetitions += 1;
    intervalDays = repetitions === 1 ? 1 : repetitions === 2 ? 3 : Math.max(1, intervalDays * easeFactor);
  } else {
    repetitions += 1;
    intervalDays = repetitions === 1 ? 4 : Math.max(4, intervalDays * easeFactor * 1.3);
    easeFactor = Math.min(3.2, easeFactor + 0.15);
  }

  intervalDays = Math.min(MAX_REVIEW_INTERVAL, intervalDays);
  repetitions = Math.min(MAX_REVIEW_REPETITIONS, repetitions);
  const dueAt = Math.min(MAX_DATE, grade === 'again'
    ? now + 10 * 60 * 1000
    : now + Math.round(intervalDays * 24 * 60 * 60 * 1000));

  return { dueAt, intervalDays, easeFactor, repetitions };
}
