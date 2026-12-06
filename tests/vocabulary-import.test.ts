import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { beforeEach, expect, it } from 'vitest';
import { parseVocabularyBackup } from '../src/vocabulary/import';
import { importVocabulary, listVocabulary, deleteVocabulary, saveVocabulary, gradeVocabulary } from '../src/storage/vocabulary-db';
const entry = { key: 'hello', word: 'hello', definitions: ['greeting'], contexts: [{ sourceText: 'Hello there', platform: 'youtube', videoTitle: 'Fixture', url: 'https://www.youtube.com/watch?v=fixture', timestamp: 2, savedAt: 1 }], status: 'learning', review: { dueAt: 1, intervalDays: 0, easeFactor: 2.5, repetitions: 0 }, createdAt: 1, updatedAt: 1 };
beforeEach(async () => { const db = await openDB('language-bee', 1); await db.clear('vocabulary'); db.close(); });
it('reads legacy array and versioned backups including phrases', () => {
 const phrase = { ...entry, key: 'phrase:hello there', word: 'hello there', kind: 'phrase' };
 expect(parseVocabularyBackup(JSON.stringify([entry, phrase]))).toEqual([entry, phrase]);
 expect(parseVocabularyBackup(JSON.stringify({format:'language-bee-vocabulary', version:1, entries:[entry]}))).toEqual([entry]);
});
it('rejects malformed fields, unsafe links, conflicting keys and future formats', () => {
 for (const value of [null, {}, [{...entry,key:'wrong'}], [{...entry,review:{...entry.review,dueAt:-1}}], [{...entry,contexts:[{...entry.contexts[0],url:'javascript:alert(1)'}]}], [{...entry,definitions:'oops'}], [entry,entry], {format:'language-bee-vocabulary',version:2,entries:[entry]}]) {
  expect(() => parseVocabularyBackup(JSON.stringify(value))).toThrow();
 }
});
it('restores missing entries, skips existing keys and preserves review progress', async () => {
 await saveVocabulary({word:'hello',language:'en',partOfSpeech:'',definitions:['local']}, entry.contexts[0] as never);
 await gradeVocabulary('hello','good');
 const before=(await listVocabulary())[0];
 expect(await importVocabulary(JSON.stringify([entry,{...entry,key:'world',word:'world'}]))).toEqual({imported:1,skipped:1});
 expect((await listVocabulary()).find(e=>e.key==='hello')).toEqual(before);
 expect(await importVocabulary(JSON.stringify([entry]))).toEqual({imported:0,skipped:1});
});
it('rejects the whole batch without partial writes', async () => {
 await expect(importVocabulary(JSON.stringify([entry,{...entry,key:'bad',review:null}]))).rejects.toThrow();
 expect(await listVocabulary()).toEqual([]);
});

it('restores recoverable trash with its original review state instead of reactivating it', async () => {
 const deleted={...entry,deletedAt:42,marked:false,review:{dueAt:123456,intervalDays:3,easeFactor:2.5,repetitions:2}};
 expect(await importVocabulary(JSON.stringify([deleted]))).toEqual({imported:1,skipped:0});
 expect(await listVocabulary()).toEqual([]);
 expect(await listVocabulary('',true)).toEqual([deleted]);
});
