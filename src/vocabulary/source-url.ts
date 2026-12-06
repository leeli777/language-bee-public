import type { VocabContext, VocabularyEntry } from '@/shared/types';
import { preferredContext } from './review-session';
export function contextSourceUrl(context: VocabContext): string {
  const url = new URL(context.url);
  url.searchParams.set(context.platform === 'netflix' ? 'lb_time' : 't', String(Math.max(0, Math.floor(context.timestamp))));
  return url.toString();
}

export function entrySourceUrl(entry: VocabularyEntry) {
  const context = preferredContext(entry);
  if (!context) return undefined;
  try { return contextSourceUrl(context); } catch { return undefined; }
}
