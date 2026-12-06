import { describe, it, expect } from 'vitest';
import { advanceReview, dueItems, readReviewSession } from '../src/vocabulary/review-session';
import type { VocabularyEntry } from '../src/shared/types';
const entry = (key: string, dueAt = 0): VocabularyEntry => ({ key, word: key, definitions: ['meaning'], contexts: [], status: 'learning', review: { dueAt, repetitions: 0, intervalDays: 0, easeFactor: 2.5 }, createdAt: 0, updatedAt: 0 });
describe('two-action review', () => {
  it('repeats Again after other cards and defers a lone card without a loop', () => {
    const session = { queue: ['a','b','c','d','e'], passed: 0, deferred: [] };
    expect(advanceReview(session, true).queue).toEqual(['b','c','d','a','e']);
    expect(advanceReview({ ...session, queue:['a'] }, true)).toEqual({ queue:[], passed:0, deferred:['a'] });
    expect(advanceReview(session, false)).toEqual({ queue:['b','c','d','e'], passed:1, deferred:[] });
  });
  it('does not quiz empty answers, sentences, mastered or deleted items', () => {
    expect(dueItems([entry('a'), { ...entry('b'), definitions:[] }, { ...entry('c'), kind:'sentence' }, { ...entry('d'), status:'mastered' }, { ...entry('e'), deletedAt:10 }, entry('future',100)], 10).map(v=>v.key)).toEqual(['a']);
    expect(dueItems([entry('future',100)], 100).map(v=>v.key)).toEqual(['future']);
  });
  it('retains unfinished queues across reopening and rejects corrupt state', () => {
    const state = { queue:['a','b'], passed:3, deferred:['c'] };
    expect(readReviewSession(JSON.stringify(state))).toEqual(state);
    expect(readReviewSession('{')).toBeNull();
    expect(readReviewSession('{"queue":[2],"passed":0,"deferred":[]}')).toBeNull();
  });
});
