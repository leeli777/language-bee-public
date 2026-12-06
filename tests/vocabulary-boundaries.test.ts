import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { beforeEach, expect, it } from 'vitest';
import * as vocabulary from '../src/storage/vocabulary-db';
import { prepareVocabularyBackupSet, prepareVocabularyBackups } from '../src/vocabulary/export';
import { parseVocabularyBackup } from '../src/vocabulary/import';
import { nextReviewState } from '../src/vocabulary/review-schedule';
import type { VocabularyEntry, VocabContext } from '../src/shared/types';
const context: VocabContext = { sourceText: 'A test', platform: 'youtube', videoTitle: 'Fixture', url: 'https://www.youtube.com/watch?v=fixture', timestamp: 1, savedAt: 1 };
const sample: VocabularyEntry = { key: 'hello', word: 'hello', definitions: ['Greeting'], contexts: [context], status: 'learning', review: { dueAt: 1, intervalDays: 0, easeFactor: 2.5, repetitions: 0 }, createdAt: 1, updatedAt: 1 };
beforeEach(async () => { await vocabulary.listVocabulary(); const db = await openDB('language-bee', 1); await db.clear('vocabulary'); db.close(); });
it('round trips near-limit sentences and pre-normalizer apostrophe keys without changing identity', async () => {
  await vocabulary.toggleItem('a'.repeat(19995) + '.', 'sentence', context);
  const saved = await vocabulary.listVocabulary();
  const legacy = { ...sample, key: 'don’t', word: 'don’t', notes: 'personal' };
  const files = prepareVocabularyBackups([...saved, legacy], 'test');
  expect(parseVocabularyBackup(files[0].content)).toEqual([...saved, legacy]);
  await vocabulary.importVocabulary(files[0].content);
  expect((await vocabulary.listVocabulary()).find(item => item.key === 'don’t')).toEqual(legacy);
});
it('rejects invalid writes atomically under the same constraints as restore', async () => {
  await vocabulary.saveVocabulary({ word: 'hello', language: 'en', partOfSpeech: 'noun', definitions: ['Greeting'] }, context);
  const before = await vocabulary.listVocabulary();
  await expect(vocabulary.updateVocabulary({ key: 'hello', definitions: ['x'.repeat(20001)] })).rejects.toThrow('未保存');
  await expect(vocabulary.updateVocabulary({ key: 'hello', notes: 'x'.repeat(20001) })).rejects.toThrow('未保存');
  expect(await vocabulary.listVocabulary()).toEqual(before);
  expect(parseVocabularyBackup(prepareVocabularyBackups(before, 'test')[0].content)).toEqual(before);
});
it('rejects extreme imported review parameters and bounds grading of pre-existing corrupt state', () => {
  for (const review of [{ ...sample.review, easeFactor: 1e308 }, { ...sample.review, intervalDays: 1e308 }, { ...sample.review, dueAt: 1e308 }]) {
    expect(() => parseVocabularyBackup(JSON.stringify([{ ...sample, review }]))).toThrow();
    for (const grade of ['again', 'hard', 'good', 'easy'] as const) {
      const next = nextReviewState(review, grade);
      expect(Object.values(next).every(Number.isFinite)).toBe(true);
      expect(Number.isNaN(new Date(next.dueAt).getTime())).toBe(false);
    }
  }
});
it('exports good records and preserves invalid raw state in an explicitly separate rescue file', () => {
  const bad = { ...sample, key: 'broken', word: 'broken', review: { ...sample.review, easeFactor: Infinity } };
  const result = prepareVocabularyBackupSet([sample, bad], 'test');
  expect(result.invalidCount).toBe(1);
  expect(parseVocabularyBackup(result.files[0].content)).toEqual([sample]);
  const raw = JSON.parse(result.files[1].content);
  expect(raw.records[0].review.easeFactor).toEqual({ $number: 'Infinity' });
  expect(() => parseVocabularyBackup(result.files[1].content)).toThrow('格式');
});
it('keeps mark messages bounded and excludes notes, contexts, deleted records; no-op fill does not write', async () => {
  const db = await openDB('language-bee', 1);
  const tx = db.transaction('vocabulary', 'readwrite');
  for (let i = 0; i < 450; i++) tx.store.put({ ...sample, key: `item${String(i).padStart(3,'0')}`, notes: 'n'.repeat(19500), deletedAt: i === 1 ? 1 : undefined });
  await tx.done;
  let after: string | undefined, count = 0;
  do {
    const page = await vocabulary.vocabularyMarksPage(after);
    expect(JSON.stringify(page).length).toBeLessThan(256 * 1024);
    expect(JSON.stringify(page)).not.toContain('notes');
    count += page.marks.length; after = page.next;
  } while (after);
  expect(count).toBe(449); expect(await vocabulary.countVocabulary()).toBe(449);
  await db.put('vocabulary', sample); db.close();
  expect(await vocabulary.fillStudyMaterial('hello', { word: 'hello', language: 'en', partOfSpeech: 'noun', definitions: ['Greeting'] })).toBeNull();
});
