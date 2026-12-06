import { addContext } from './contexts';
import type { VocabContext, VocabularyEntry } from '@/shared/types';

export interface PhraseSelection {
  startToken: number;
  endToken: number;
}

export function phraseTokens(text: string): string[] {
  return text.trim().split(/\s+/u).filter(Boolean);
}

function cleanPhrase(raw: string): string {
  const phrase = String(raw || '').replaceAll('’', "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}'-]+$/gu, '').trim().replace(/\s+/gu, ' ');
  const words = phraseTokens(phrase).filter(token => /[\p{L}\p{N}]/u.test(token));
  if (words.length < 2 || words.length > 30 || phrase.length > 200) {
    throw new Error('Select 2–30 words (up to 200 characters).');
  }
  return phrase;
}

export function phraseKey(raw: string): string {
  return 'phrase:' + cleanPhrase(raw).toLowerCase();
}

export function selectedPhrase(text: string, start: number, end: number): string | null {
  const tokens = phraseTokens(text);
  if (!Number.isInteger(start) || !Number.isInteger(end) || Math.min(start, end) < 0 || Math.max(start, end) >= tokens.length) return null;
  try { return cleanPhrase(tokens.slice(Math.min(start, end), Math.max(start, end) + 1).join(' ')); }
  catch { return null; }
}

export function createPhraseEntry(raw: string, context: VocabContext, existing: VocabularyEntry | undefined, now: number): VocabularyEntry {
  const word = cleanPhrase(raw);
  const key = phraseKey(word);
  if (existing && (existing.key !== key || existing.kind !== 'phrase')) throw new Error('Phrase identity mismatch');
  return {
    ...existing, key, word, kind: 'phrase',
    definitions: existing?.definitions ?? [],
    ...addContext(existing, context),
    status: 'learning',
    review: existing?.review ?? { dueAt: now, intervalDays: 0, easeFactor: 2.5, repetitions: 0 },
    createdAt: existing?.createdAt ?? now, updatedAt: now
  };
}
