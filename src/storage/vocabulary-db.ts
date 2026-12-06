import { addContext } from '@/vocabulary/contexts';
import { completeExamples } from '@/dictionary/study-quality';
import { parseVocabularyBackup } from '@/vocabulary/import';
import { dbPromise } from './database';
import { isVocabularyEntry } from '@/vocabulary/entry-validation';
export { listVocabulary, countVocabulary, vocabularyMarksPage } from './vocabulary-reader';
import type { DictionaryEntry, VocabContext, VocabularyEntry } from '@/shared/types';
import { normalizeWord } from '@/shared/words';
import { nextReviewState, type ReviewGrade } from '@/vocabulary/review-schedule';
import { mergeVocabularyEnrichment } from '@/vocabulary/enrichment';
import { createPhraseEntry, phraseKey } from '@/vocabulary/phrases';

export const normalizeVocabularyWord = normalizeWord;

export async function savePhrase(phrase: string, context: VocabContext) {
  const key = phraseKey(phrase);
  const db = await dbPromise;
  const tx = db.transaction('vocabulary', 'readwrite');
  const existing = await tx.store.get(key);
  const entry = { ...createPhraseEntry(phrase, context, existing, Date.now()), marked: true, deletedAt: undefined };
  await putEntry(tx.store, entry);
  await tx.done;
  return entry;
}

export async function saveVocabulary(dictionary: DictionaryEntry, context: VocabContext) {
  const db = await dbPromise;
  const key = normalizeVocabularyWord(dictionary.word);
  if (!key) throw new Error('empty vocabulary key');
  const tx = db.transaction('vocabulary', 'readwrite');
  const existing = await tx.store.get(key);
  const now = Date.now();
  const next: VocabularyEntry = existing ? {
    ...existing,
    marked: true, deletedAt: undefined,
    exampleSource: existing.exampleSource === 'personal' ? 'personal' : dictionary.exampleSource ?? existing.exampleSource,
    examples: existing.exampleSource === 'personal' ? existing.examples : dictionary.examples?.length ? dictionary.examples : existing.examples,
    definitionSource: existing.definitionSource === 'personal' ? 'personal' : dictionary.definitionSource ?? existing.definitionSource,
    word: dictionary.word,
    pronunciation: dictionary.pronunciation ?? existing.pronunciation,
    partOfSpeech: dictionary.partOfSpeech ?? existing.partOfSpeech,
    definitions: existing.definitionSource === 'personal' ? existing.definitions : dictionary.definitions.length ? dictionary.definitions : existing.definitions,
    chineseMeaning: dictionary.chineseMeaning ?? existing.chineseMeaning,
    ...addContext(existing, context),
    status: 'learning',
    updatedAt: now
  } : {
    key, marked: true,
    examples: dictionary.examples, exampleSource: dictionary.exampleSource, definitionSource: dictionary.definitionSource,
    word: dictionary.word,
    pronunciation: dictionary.pronunciation,
    partOfSpeech: dictionary.partOfSpeech,
    definitions: dictionary.definitions,
    chineseMeaning: dictionary.chineseMeaning,
    contexts: [context],
    status: 'learning',
    review: { dueAt: now, intervalDays: 0, easeFactor: 2.5, repetitions: 0 },
    createdAt: now,
    updatedAt: now
  };
  await putEntry(tx.store, next);
  await tx.done;
  return next;
}
export async function enrichVocabulary(dictionary: DictionaryEntry) {
  const db = await dbPromise;
  const key = normalizeVocabularyWord(dictionary.word);
  if (!key) return null;
  const tx = db.transaction('vocabulary', 'readwrite');
  const existing = await tx.store.get(key);
  const next = mergeVocabularyEnrichment(existing, dictionary);
  if (!next || existing?.deletedAt) { await tx.done; return null; }
  await putEntry(tx.store, next);
  await tx.done;
  return next;
}

export async function deleteVocabulary(key: string) {
  const db = await dbPromise;
  const tx = db.transaction('vocabulary', 'readwrite');
  const entry = await tx.store.get(key);
  if (entry) await tx.store.put({ ...entry, deletedAt: Date.now(), marked: false });
  await tx.done;
}

export async function setVocabularyStatus(key: string, status: 'learning' | 'mastered') {
  const db = await dbPromise;
  const tx = db.transaction('vocabulary', 'readwrite');
  const entry = await tx.store.get(key);
  if (!entry || entry.deletedAt) { await tx.done; return null; }
  const next = { ...entry, status, updatedAt: Date.now() };
  await putEntry(tx.store, next);
  await tx.done;
  return next;
}

export async function gradeVocabulary(
  key: string,
  grade: ReviewGrade
) {
  const db = await dbPromise;
  const tx = db.transaction('vocabulary', 'readwrite');
  const entry = await tx.store.get(key);
  if (!entry || entry.deletedAt) { await tx.done; return null; }

  const now = Date.now();
  const next = {
    ...entry,
    status: 'learning' as const,
    review: nextReviewState(entry.review, grade, now),
    updatedAt: now
  };
  await putEntry(tx.store, next);
  await tx.done;
  return next;
}

export async function getVocabulary(rawWord: string) {
  const db = await dbPromise;
  const key = normalizeVocabularyWord(rawWord);
  return key ? (await db.get('vocabulary', key)) ?? null : null;
}

export async function toggleVocabularyMark(rawWord: string, context: VocabContext) {
  const db = await dbPromise;
  const key = normalizeVocabularyWord(rawWord);
  if (!key) throw new Error('empty vocabulary key');

  const tx = db.transaction('vocabulary', 'readwrite');
  const existing = await tx.store.get(key);

  if (existing && !existing.deletedAt && existing.marked !== false && existing.status === 'learning') {
    await putEntry(tx.store, { ...existing, marked: false, updatedAt: Date.now() });
    await tx.done;
    return { saved: false, key, status: null as null };
  }

  if (existing) {
    const next = {
      ...existing, marked: true, deletedAt: undefined,
      status: 'learning' as const,
      ...addContext(existing, context),
      updatedAt: Date.now()
    };
    await putEntry(tx.store, next);
    await tx.done;
    return { saved: true, key, status: 'learning' as const };
  }

  const now = Date.now();
  const entry: VocabularyEntry = {
    key,
    word: rawWord,
    definitions: [],
    contexts: [context],
    status: 'learning',
    review: { dueAt: now, intervalDays: 0, easeFactor: 2.5, repetitions: 0 },
    createdAt: now,
    updatedAt: now
  };
  await putEntry(tx.store, entry);
  await tx.done;
  return { saved: true, key, status: 'learning' as const };
}

/** Restore missing entries only; never roll back current learning progress. */
export async function importVocabulary(json: string) {
  const entries = parseVocabularyBackup(json);
  const db = await dbPromise;
  const tx = db.transaction('vocabulary', 'readwrite');
  let imported = 0;
  let skipped = 0;
  try {
    for (const entry of entries) {
      if (await tx.store.get(entry.key)) { skipped++; continue; }
      await tx.store.add(entry);
      imported++;
    }
    await tx.done;
    return { imported, skipped };
  } catch (error) {
    try { tx.abort(); } catch { /* Already aborted by IndexedDB. */ }
    await tx.done.catch(() => {});
    throw error;
  }
}

export function sentenceKey(text: string) { return 'sentence:' + text.trim().replace(/\s+/g, ' ').toLowerCase(); }

export async function toggleItem(text: string, kind: 'phrase' | 'sentence', context: VocabContext) {
  const key = kind === 'phrase' ? phraseKey(text) : sentenceKey(text);
  if (!text.trim() || text.length > 20000) throw new Error('Invalid expression');
  const db = await dbPromise;
  const tx = db.transaction('vocabulary', 'readwrite');
  const existing = await tx.store.get(key);
  const marked = !existing || !!existing.deletedAt || existing.marked === false;
  const now = Date.now();
  const base = kind === 'phrase' ? createPhraseEntry(text, context, existing, now) : {
    key, kind, word: text.trim(), definitions: [], contexts: [context], status: 'learning' as const,
    review: { dueAt: now, intervalDays: 0, easeFactor: 2.5, repetitions: 0 }, createdAt: now, updatedAt: now
  };
  const next: VocabularyEntry = { ...base, ...existing, marked, status: marked ? 'learning' : existing?.status ?? 'learning', deletedAt: undefined, updatedAt: now };
  if (marked && existing && !existing.contexts.some(c => c.url === context.url && Math.abs(c.timestamp - context.timestamp) < .25)) Object.assign(next, addContext(existing, context));
  await putEntry(tx.store, next); await tx.done;
  return { saved: marked, key, status: next.status };
}

export async function restoreVocabulary(key: string) {
  const db = await dbPromise;
  const tx = db.transaction('vocabulary', 'readwrite');
  const entry = await tx.store.get(key);
  if (entry) await putEntry(tx.store, { ...entry, deletedAt: undefined, marked: true });
  await tx.done;
}

export async function updateVocabulary(patch: { key: string; definitions?: string[]; examples?: string[]; notes?: string; preferredContext?: number }) {
  const db = await dbPromise;
  const tx = db.transaction('vocabulary', 'readwrite');
  const entry = await tx.store.get(patch.key);
  if (!entry || entry.deletedAt) { await tx.done; return null; }
  const next = { ...entry, updatedAt: Date.now() };
  if (patch.definitions !== undefined) { next.definitions = patch.definitions; next.definitionSource = 'personal'; }
  if (patch.examples !== undefined) { next.examples = patch.examples; next.exampleSource = 'personal'; }
  if (patch.notes !== undefined) next.notes = patch.notes;
  if (patch.preferredContext !== undefined && Number.isInteger(patch.preferredContext) && patch.preferredContext >= 0 && patch.preferredContext < entry.contexts.length) next.preferredContext = patch.preferredContext;
  await putEntry(tx.store, next); await tx.done; return next;
}

/** Fill missing study material only; never overwrite personal edits or revive deleted entries. */
export async function fillStudyMaterial(key: string, dictionary: DictionaryEntry) {
  const db = await dbPromise;
  const tx = db.transaction('vocabulary', 'readwrite');
  const entry = await tx.store.get(key);
  if (!entry || entry.deletedAt) { await tx.done; return null; }
  const usableExamples = entry.exampleSource === 'personal' ? entry.examples ?? [] : completeExamples(entry.examples);
  const keepExamples = entry.exampleSource === 'personal' || usableExamples.length > 0;
  const keepDefinitions = entry.definitionSource === 'personal' || entry.definitions.length > 0;
  const next = { ...entry,
    definitions: keepDefinitions ? entry.definitions : dictionary.definitions,
    examples: keepExamples ? usableExamples : dictionary.examples,
    definitionSource: keepDefinitions ? entry.definitionSource : dictionary.definitionSource,
    exampleSource: keepExamples ? entry.exampleSource : dictionary.exampleSource,
    pronunciation: entry.pronunciation ?? dictionary.pronunciation
  };
  if (JSON.stringify(next) === JSON.stringify(entry)) { await tx.done; return null; }
  await putEntry(tx.store, next); await tx.done; return next;
}

export async function getVocabularyByKey(key: string) {
  const db = await dbPromise;
  const entry = await db.get('vocabulary', key);
  return entry && !entry.deletedAt ? entry : null;
}

async function putEntry(store: { put(value: VocabularyEntry): Promise<unknown> }, entry: VocabularyEntry) {
  if (!isVocabularyEntry(entry)) throw new Error('词条内容或复习参数超出范围，未保存。');
  await store.put(entry);
}
