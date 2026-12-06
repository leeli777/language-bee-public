import type { VocabularyEntry } from '@/shared/types';
import { normalizeWord } from '@/shared/words';
import { phraseKey } from './phrases';
import { MAX_BACKUP_BYTES } from './backup-format';
import { MAX_DATE, MAX_REVIEW_INTERVAL, MAX_REVIEW_REPETITIONS } from './review-schedule';
type RecordValue = Record<string, unknown>;
function object(value: unknown): value is RecordValue { return !!value && typeof value === 'object' && !Array.isArray(value); }
function text(value: unknown): value is string { return typeof value === 'string' && value.length <= 20000; }
function number(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value) && value >= 0; }
function date(value: unknown): value is number { return number(value) && value <= MAX_DATE; }
function optionalText(value: unknown) { return value === undefined || text(value); }
function cue(value: unknown): boolean {
  return value === undefined || (object(value) && text(value.id) && text(value.text) && number(value.startTime) && number(value.endTime) && value.endTime >= value.startTime && optionalText(value.translatedText));
}
export function isVocabularyContext(value: unknown): boolean {
  if (!object(value) || !text(value.sourceText) || !text(value.videoTitle) || !text(value.url) || !number(value.timestamp) || !date(value.savedAt) || !optionalText(value.secondaryText) || !cue(value.previousCue) || !cue(value.nextCue)) return false;
  if (value.platform !== 'youtube' && value.platform !== 'netflix') return false;
  try {
    const url = new URL(value.url);
    const domain = value.platform === 'youtube' ? 'youtube.com' : 'netflix.com';
    return url.protocol === 'https:' && !url.username && !url.password && (url.hostname === domain || url.hostname.endsWith('.' + domain));
  } catch { return false; }
}
export function isVocabularyEntry(value: unknown): value is VocabularyEntry {
  if (!object(value) || !text(value.word) || !value.word.trim() || typeof value.key !== 'string' || !value.key || value.key.length > 20009) return false;
  if (value.kind !== undefined && value.kind !== 'word' && value.kind !== 'phrase' && value.kind !== 'sentence') return false;
  const expected = value.kind === 'sentence' ? 'sentence:' + value.word.trim().replace(/\s+/g, ' ').toLowerCase() : value.kind === 'phrase' ? phraseKey(value.word) : normalizeWord(value.word);
  if (value.key !== expected && !((value.kind === undefined || value.kind === 'word') && normalizeWord(value.key) === expected)) return false;
  if (!Array.isArray(value.definitions) || value.definitions.length > 100 || !value.definitions.every(text)) return false;
  if (!Array.isArray(value.contexts) || value.contexts.length > 20 || !value.contexts.every(isVocabularyContext)) return false;
  if (!['pronunciation','partOfSpeech','chineseMeaning'].every(key => optionalText(value[key]))) return false;
  if (value.examples !== undefined && (!Array.isArray(value.examples) || value.examples.length > 100 || !value.examples.every(text))) return false;
  if (!optionalText(value.exampleSource) || !optionalText(value.notes) || !optionalText(value.definitionSource)) return false;
  if (value.marked !== undefined && typeof value.marked !== 'boolean') return false;
  if (value.preferredContext !== undefined && (!number(value.preferredContext) || !Number.isInteger(value.preferredContext) || value.preferredContext >= value.contexts.length)) return false;
  if (value.deletedAt !== undefined && !date(value.deletedAt)) return false;
  if (value.status !== 'learning' && value.status !== 'mastered') return false;
  const r = value.review;
  return new TextEncoder().encode(JSON.stringify(value)).length + 1024 <= MAX_BACKUP_BYTES && date(value.createdAt) && date(value.updatedAt) && object(r) && date(r.dueAt) && number(r.intervalDays) && r.intervalDays <= MAX_REVIEW_INTERVAL && number(r.easeFactor) && r.easeFactor >= 1.3 && r.easeFactor <= 3.2 && number(r.repetitions) && Number.isSafeInteger(r.repetitions) && r.repetitions <= MAX_REVIEW_REPETITIONS;
}
