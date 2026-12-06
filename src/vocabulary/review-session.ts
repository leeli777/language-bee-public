import type { VocabularyEntry } from '@/shared/types';
export interface ReviewSession { queue: string[]; passed: number; deferred: string[]; }
export const studyReady = (item: VocabularyEntry) => item.kind !== 'sentence' &&
  (item.definitions.some(text => text.trim()) ||
    (item.kind === 'phrase' && Boolean(preferredContext(item)?.sourceText.trim())));
export function dueItems(items: VocabularyEntry[], now: number) {
  return items.filter(item => !item.deletedAt && item.status === 'learning' && item.review.dueAt <= now && studyReady(item))
    .sort((a, b) => a.review.dueAt - b.review.dueAt || a.createdAt - b.createdAt);
}
export function advanceReview(session: ReviewSession, again: boolean): ReviewSession {
  const [key, ...rest] = session.queue;
  if (!key) return session;
  if (!again) return { queue: rest, passed: session.passed + 1, deferred: session.deferred.filter(k => k !== key) };
  if (!rest.length) return { ...session, queue: [], deferred: [...new Set([...session.deferred, key])] };
  const queue = [...rest];
  queue.splice(Math.min(3, queue.length), 0, key);
  return { ...session, queue };
}
export function readReviewSession(raw: string | null): ReviewSession | null {
  try {
    const data = JSON.parse(raw ?? 'null');
    return data && Array.isArray(data.queue) && data.queue.every((s: unknown) => typeof s === 'string') &&
      Array.isArray(data.deferred) && data.deferred.every((s: unknown) => typeof s === 'string') && Number.isInteger(data.passed) && data.passed >= 0 ? data : null;
  } catch { return null; }
}
export function preferredContext(item: VocabularyEntry) { return item.contexts[item.preferredContext ?? item.contexts.length - 1]; }
