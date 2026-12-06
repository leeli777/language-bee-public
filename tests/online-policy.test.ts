import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Message } from '../src/shared/messages';
vi.mock('../src/dictionary/local-wordnet', () => ({ lookupLocalWord: async () => ({ word: 'synthetic', language: 'en', partOfSpeech: 'noun', definitions: ['Local definition'] }) }));
let receive: (message: Message, sender: chrome.runtime.MessageSender, reply: (value: any) => void) => void;
const fetcher = vi.fn();
let holdNextRead: (() => Promise<void>) | undefined;
const request = (message: Message, url = `chrome-extension://${'a'.repeat(32)}/src/vocabulary/index.html`) => new Promise<any>(resolve => receive(message, { url, id: 'a'.repeat(32) }, resolve));
beforeEach(async () => {
  vi.resetModules(); fetcher.mockReset(); holdNextRead = undefined;
  const values: Record<string, unknown> = {};
  vi.stubGlobal('fetch', fetcher);
  vi.stubGlobal('chrome', { declarativeNetRequest: { updateSessionRules: vi.fn(async () => {}) }, runtime: { id: 'a'.repeat(32), onMessage: { addListener: (fn: typeof receive) => { receive = fn; } } }, storage: { local: { get: async (key: string) => {
    const snapshot = { [key]: values[key] };
    const hold = holdNextRead; holdNextRead = undefined;
    if (hold) await hold();
    return snapshot;
  }, set: async (patch: Record<string, unknown>) => { Object.assign(values, patch); } } } });
  await import('../src/background/service-worker');
});
afterEach(() => vi.unstubAllGlobals());
it.each([false, true])('keeps lookup offline with local translation set to %s and legacy grants present', async localTranslation => {
  const legacy = { localTranslationEnabled: localTranslation, showChineseMeaning: true, legacyVoiceEnabled: true };
  await request({ type: 'SET_PREFERENCES', payload: legacy });
  expect(await request({ type: 'LOOKUP_WORD', payload: { word: 'synthetic' } })).toEqual({
    entry: { word: 'synthetic', language: 'en', partOfSpeech: 'noun', definitions: ['Local definition'] }
  });
  for (const type of ['TRANSLATE_TEXT', 'GET_TRANSLATION_STATUS', 'SYNTHESIZE_SPEECH', 'CANCEL_SPEECH']) {
    expect(await request({ type } as Message)).toHaveProperty('error');
  }
  expect(fetcher).not.toHaveBeenCalled();
});

it('cleans known legacy session rules where the API is available', () => {
  expect(chrome.declarativeNetRequest.updateSessionRules).toHaveBeenCalledExactlyOnceWith({ removeRuleIds: [9101, 9102] });
});

it('does not publish a vocabulary revision for unchanged material or an all-skipped restore', async () => {
  const dictionary = {word:'synthetic',language:'en',partOfSpeech:'noun',definitions:['Local definition']};
  const context = {platform:'youtube',url:'https://www.youtube.com/watch?v=synthetic',videoTitle:'Fixture',sourceText:'Synthetic source',timestamp:1,savedAt:1};
  const saved = await request({type:'SAVE_VOCABULARY',payload:{dictionary,context}} as Message);
  expect(saved.entry).toBeTruthy();
  const before = await chrome.storage.local.get('language_bee_vocabulary_revision');
  expect(await request({type:'FILL_STUDY_MATERIAL',payload:{key:'synthetic',localOnly:true}})).toEqual({entry:null});
  expect(await chrome.storage.local.get('language_bee_vocabulary_revision')).toEqual(before);
  expect(await request({type:'IMPORT_VOCABULARY',payload:{json:JSON.stringify([saved.entry])}})).toEqual({imported:0,skipped:1});
  expect(await chrome.storage.local.get('language_bee_vocabulary_revision')).toEqual(before);
});
