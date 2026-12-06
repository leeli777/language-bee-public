import * as db from '../../src/storage/vocabulary-db';
import { DEFAULT_PREFERENCES } from '../../src/shared/types';
import type { Message } from '../../src/shared/messages';
import fixtures from './fixtures.json';

// An independent HTTP origin owns this database. Never read extension storage here.
const audit = document.querySelector<HTMLPreElement>('#audit')!;
const data = document.querySelector<HTMLPreElement>('#data')!;
const hold = document.querySelector<HTMLInputElement>('#hold')!;
const listeners = new Set<() => void>();
const preferenceListeners = new Set<(changes: object, area: string) => void>();
const prefs = { ...DEFAULT_PREFERENCES, ...JSON.parse(localStorage.getItem('fixture_preferences') || '{}') };
const pending: Array<() => void> = [];
function record(text: string) { audit.textContent += text + '\n'; }
async function inspect() {
  data.textContent = JSON.stringify((await db.listVocabulary('', true)).map(({ key, review, preferredContext, notes, contexts }) =>
    ({ key, review, preferredContext, notes, contexts: contexts.length })), null, 2);
}
function changed() { for (const listener of listeners) listener(); void inspect(); }
async function dispatch(message: Message): Promise<unknown> {
  switch (message.type) {
    case 'OPEN_LOCAL_SPEECH': return { voice: prefs.speechVoice };
    case 'GET_PREFERENCES': return { preferences: { ...prefs } };
    case 'SET_PREFERENCES':
      Object.assign(prefs, message.payload); localStorage.setItem('fixture_preferences', JSON.stringify(prefs));
      preferenceListeners.forEach(fn => fn({ language_bee_preferences: { newValue: { ...prefs } } }, 'local'));
      return { preferences: { ...prefs } };
    case 'GET_VOCABULARY_MARKS': return db.vocabularyMarksPage(message.payload?.after);
    case 'GET_VOCABULARY_COUNT': return { count: await db.countVocabulary() };
    case 'UPDATE_VOCABULARY': {
      if (document.querySelector<HTMLInputElement>('#fail-save')!.checked) throw new Error('模拟保存失败，请重试。');
      return { entry: await db.updateVocabulary(message.payload) };
    }
    case 'GRADE_REVIEW': return { entry: await db.gradeVocabulary(message.payload.key, message.payload.grade) };
    case 'IMPORT_VOCABULARY': return db.importVocabulary(message.payload.json);
    case 'FILL_STUDY_MATERIAL': return { entry: await db.getVocabularyByKey(message.payload.key) };
    case 'DELETE_VOCABULARY': await db.deleteVocabulary(message.payload.key); return { success: true };
    case 'RESTORE_VOCABULARY': await db.restoreVocabulary(message.payload.key); return { success: true };
    case 'SET_VOCAB_STATUS': return { entry: await db.setVocabularyStatus(message.payload.key, message.payload.status) };
    default: throw new Error(`Not supported in isolated fixture: ${message.type}`);
  }
}
Object.defineProperty(window, 'chrome', { configurable: true, value: {
  runtime: {
    id: 'a'.repeat(32), getManifest: () => ({ version: '0.3.0.1', version_name: '0.3.0-beta.1' }),
    connect() {
      let onResult: (result: { type: 'error' }) => void;
      return {
        onMessage: { addListener(listener: typeof onResult) { onResult = listener; } },
        onDisconnect: { addListener() {} },
        disconnect() { record('speech: stopped'); },
        postMessage() {
          if (document.querySelector<HTMLInputElement>('#fail-speech')!.checked) onResult({ type: 'error' });
          else record('speech: started');
        }
      };
    },
    sendMessage(message: Message, callback: (result: unknown) => void) {
      dispatch(message).then(result => {
        if (['UPDATE_VOCABULARY', 'GRADE_REVIEW', 'IMPORT_VOCABULARY', 'DELETE_VOCABULARY', 'RESTORE_VOCABULARY', 'SET_VOCAB_STATUS'].includes(message.type)) changed();
        callback(result);
      }).catch(error => callback({ error: String(error) }));
    },
  },
  storage: { onChanged: {
    addListener(callback: (changes: unknown) => void) {
      preferenceListeners.add(callback);
      const listener = () => callback({ language_bee_vocabulary_revision: {} });
      Object.assign(callback, { fixtureListener: listener }); listeners.add(listener);
    },
    removeListener(callback: ((changes: unknown) => void) & { fixtureListener?: () => void }) { preferenceListeners.delete(callback); if (callback.fixtureListener) listeners.delete(callback.fixtureListener); },
  } },
} });
document.querySelector('#seed')!.addEventListener('click', async () => {
  const result = await db.importVocabulary(JSON.stringify(fixtures)); record(JSON.stringify(result)); changed();
});
document.querySelector('#release')!.addEventListener('click', () => { hold.checked = false; pending.splice(0).forEach(resolve => resolve()); });
void inspect();
void import('../../src/vocabulary/main');
