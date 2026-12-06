import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { beforeEach, describe, expect, it } from 'vitest';
import { deleteVocabulary, enrichVocabulary, gradeVocabulary, listVocabulary, saveVocabulary, setVocabularyStatus, toggleVocabularyMark } from '../src/storage/vocabulary-db';
import type { DictionaryEntry, VocabContext } from '../src/shared/types';
const dictionary: DictionaryEntry = { word: 'test', language: 'en', partOfSpeech: 'noun', definitions: ['a trial'] };
const context: VocabContext = { sourceText: 'A test', platform: 'youtube', videoTitle: 'Fixture', url: 'https://www.youtube.com/watch?v=fixture', timestamp: 1, savedAt: 1 };
beforeEach(async () => { const db = await openDB('language-bee', 1); await db.clear('vocabulary'); db.close(); });
describe('atomic vocabulary updates', () => {
  it('retains both contexts when saves overlap', async () => {
    await Promise.all([saveVocabulary(dictionary, context), saveVocabulary(dictionary, { ...context, timestamp: 5 })]);
    expect((await listVocabulary())[0].contexts).toHaveLength(2);
  });
  it('preserves a concurrent grade while adding context', async () => {
    await saveVocabulary(dictionary, context);
    await Promise.all([gradeVocabulary('test', 'good'), saveVocabulary(dictionary, { ...context, timestamp: 5 })]);
    const entry = (await listVocabulary())[0];
    expect(entry.review.repetitions).toBe(1);
    expect(entry.contexts).toHaveLength(2);
  });
  it('serializes two toggles instead of losing one', async () => {
    await Promise.all([toggleVocabularyMark('test', context), toggleVocabularyMark('test', context)]);
    expect((await listVocabulary())[0]).toMatchObject({ key: 'test', marked: false });
  });
  it('does not revive an entry deleted during enrichment', async () => {
    await saveVocabulary(dictionary, context);
    await Promise.all([enrichVocabulary({ ...dictionary, definitions: ['updated'] }), deleteVocabulary('test')]);
    expect(await listVocabulary()).toEqual([]);
  });
  it('keeps enrichment when status changes overlap', async () => {
    await saveVocabulary(dictionary, context);
    await Promise.all([enrichVocabulary({ ...dictionary, chineseMeaning: '测试' }), setVocabularyStatus('test', 'mastered')]);
    expect((await listVocabulary())[0]).toMatchObject({status:'mastered', chineseMeaning:'测试'});
  });
});

import { fillStudyMaterial, restoreVocabulary, savePhrase, toggleItem, updateVocabulary } from '../src/storage/vocabulary-db';
import { serializeVocabularyBackup } from '../src/vocabulary/export';
import { parseVocabularyBackup } from '../src/vocabulary/import';
it('unmarking and restoring deletion preserve learning history', async () => {
  await saveVocabulary(dictionary, context);
  await gradeVocabulary('test', 'good');
  const before = (await listVocabulary())[0];
  await toggleVocabularyMark('test', context);
  expect((await listVocabulary())[0]).toMatchObject({ marked:false, review:before.review, contexts:before.contexts, definitions:before.definitions });
  await deleteVocabulary('test');
  expect(await listVocabulary()).toEqual([]);
  await restoreVocabulary('test');
  expect((await listVocabulary())[0].review).toEqual(before.review);
});
it('personal study edits survive background enrichment and later saves', async () => {
  await saveVocabulary(dictionary, context);
  await updateVocabulary({key:'test',definitions:['my meaning'],examples:['My example.'],notes:'Note'});
  await enrichVocabulary({...dictionary,examples:['Remote example.']});
  await saveVocabulary(dictionary,{...context,timestamp:9});
  expect((await listVocabulary())[0]).toMatchObject({definitions:['my meaning'],examples:['My example.'],notes:'Note'});
});
it('replaces dictionary fragments while respecting deliberately cleared personal material', async () => {
  await saveVocabulary({...dictionary, examples:['a test'], exampleSource:'Princeton WordNet'}, context);
  await fillStudyMaterial('test',{...dictionary,examples:['This is a test.'],exampleSource:'Language Bee'});
  expect((await listVocabulary())[0].examples).toEqual(['This is a test.']);
  await updateVocabulary({key:'test',definitions:[],examples:[]});
  await fillStudyMaterial('test',{...dictionary,examples:['This is a test.']});
  expect((await listVocabulary())[0]).toMatchObject({definitions:[],examples:[],definitionSource:'personal',exampleSource:'personal'});
});
it('fills a saved phrase and round-trips sentence, examples, selected context and notes', async () => {
  await savePhrase('make sense',context);
  await fillStudyMaterial('phrase:make sense',{...dictionary,word:'make sense',examples:['It makes sense.'],definitionSource:'WordNet'});
  await toggleItem(context.sourceText,'sentence',context);
  await updateVocabulary({key:'phrase:make sense',notes:'Remember',preferredContext:0});
  const saved = await listVocabulary();
  expect(saved.find(v=>v.kind==='phrase')).toMatchObject({examples:['It makes sense.'],definitions:['a trial']});
  const restored = parseVocabularyBackup(serializeVocabularyBackup(saved,'0.2.0'));
  expect(restored).toEqual(JSON.parse(JSON.stringify(saved)));
  await toggleItem(context.sourceText,'sentence',context);
  expect((await listVocabulary()).find(v=>v.kind==='sentence')?.marked).toBe(false);
});
it('preserves a selected context when the 20-context history rolls forward',async()=>{
 for(let i=0;i<20;i++)await saveVocabulary(dictionary,{...context,timestamp:i});
 await updateVocabulary({key:'test',preferredContext:0});
 await saveVocabulary(dictionary,{...context,timestamp:30});
 const item=(await listVocabulary())[0];
 expect(item.contexts).toHaveLength(20);
 expect(item.contexts[item.preferredContext!].timestamp).toBe(0);
});
