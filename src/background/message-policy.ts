import type { Message } from '@/shared/messages';
import { MAX_BACKUP_BYTES } from '@/vocabulary/backup-format';
import { isVocabularyContext } from '@/vocabulary/entry-validation';
import { sessionKey } from '@/content/session-watch';
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;
const strings = (v: unknown) => Array.isArray(v) && v.length <= 100 && v.every(s => typeof s === 'string' && s.length <= 20000);
const optional = (v: unknown, check: (v: unknown) => boolean) => v === undefined || check(v);
function dictionary(v: unknown) {
  return object(v) && text(v.word, 200) && v.language === 'en' && typeof v.partOfSpeech === 'string' && v.partOfSpeech.length <= 200 && strings(v.definitions) &&
    optional(v.examples, strings) && ['pronunciation', 'chineseMeaning', 'definitionSource', 'exampleSource'].every(k => optional(v[k], x => typeof x === 'string' && x.length <= 20000));
}
const CONTENT_MESSAGES = new Set([
  'GET_PREFERENCES', 'OPEN_LOCAL_SPEECH', 'LOOKUP_WORD', 'LOOKUP_LOCAL_WORD', 'GET_VOCABULARY_MARKS', 'GET_VOCABULARY_PROFILE',
  'SAVE_VOCABULARY', 'SAVE_PHRASE', 'SAVE_SENTENCE', 'TOGGLE_ITEM',
  'TOGGLE_VOCABULARY', 'ENRICH_VOCABULARY', 'FILL_STUDY_MATERIAL', 'SET_PREFERENCES'
]);
/** Check runtime data as well as TypeScript. Platform pages cannot import, grade,
 * delete, or grant network access; their saved context must match their own video. */
export function assertMessageAllowed(value: unknown, sender: { id?: string; url?: string; frameId?: number; tab?: { url?: string } }, extensionId: string): asserts value is Message {
  if (sender.id !== extensionId || !object(value) || typeof value.type !== 'string') throw new Error('MESSAGE_NOT_ALLOWED');
  let url: URL;
  try { url = new URL(sender.url ?? ''); } catch { throw new Error('MESSAGE_NOT_ALLOWED'); }
  // SPA navigation keeps the document URL stale. Only the same-origin top
  // frame may use Chrome's current tab URL for capability checks.
  if (sender.frameId === 0 && sender.tab?.url) {
    let current: URL;
    try { current = new URL(sender.tab.url); } catch { throw new Error('MESSAGE_NOT_ALLOWED'); }
    if (current.origin !== url.origin) throw new Error('MESSAGE_NOT_ALLOWED');
    url = current;
  }
  const extensionPage = url.protocol === 'chrome-extension:' && url.hostname === extensionId && ['/src/vocabulary/index.html', '/src/popup/index.html'].includes(url.pathname);
  const platformHost = url.protocol === 'https:' && /(^|\.)(youtube|netflix)\.com$/.test(url.hostname);
  const platformPage = platformHost && (/^\/watch(?:\/|$)/.test(url.pathname) ||
    (/(^|\.)netflix\.com$/.test(url.hostname) && /^\/[a-z]{2}(?:-[a-z]{2})?\/watch\/\d+\/?$/i.test(url.pathname)));
  const platformRead = platformHost && ['GET_PREFERENCES', 'GET_VOCABULARY_MARKS', 'GET_VOCABULARY_PROFILE'].includes(value.type);
  if (!extensionPage && !platformRead && (!platformPage || !CONTENT_MESSAGES.has(value.type))) throw new Error('MESSAGE_NOT_ALLOWED');
  const p = object(value.payload) ? value.payload : {};
  const sourceUrl = url.href;
  const context = () => isVocabularyContext(p.context) && (extensionPage || sessionKey((p.context as { url: string }).url) === sessionKey(sourceUrl));
  const key = () => text(p.key, 20009);
  let valid = false;
  switch (value.type) {
    case 'CLEAR_LOCAL_SPEECH': valid = extensionPage && url.pathname === '/src/vocabulary/index.html'; break;
    case 'OPEN_LOCAL_SPEECH':
    case 'GET_PREFERENCES': case 'GET_VOCABULARY_COUNT': case 'GET_VOCABULARY_PROFILE': valid = true; break;
    case 'GET_VOCABULARY_MARKS': valid = optional(p.after, x => text(x, 20009)); break;
    case 'LOOKUP_WORD': valid = text(p.word, 200); break;
    case 'LOOKUP_LOCAL_WORD': valid = text(p.word, 200); break;
    case 'SET_PREFERENCES': valid = object(value.payload) && JSON.stringify(p).length <= 20000 && (extensionPage || Object.keys(p).every(k => k === 'showPhraseMarks') && typeof p.showPhraseMarks === 'boolean'); break;
    case 'SET_VOCABULARY_PROFILE': valid = object(p.profile) && JSON.stringify(p.profile).length <= 200000; break;
    case 'IMPORT_VOCABULARY': valid = typeof p.json === 'string' && new TextEncoder().encode(p.json).length <= MAX_BACKUP_BYTES; break;
    case 'SAVE_VOCABULARY': valid = dictionary(p.dictionary) && context(); break;
    case 'ENRICH_VOCABULARY': valid = dictionary(p.dictionary); break;
    case 'SAVE_PHRASE': valid = text(p.phrase, 200) && context(); break;
    case 'SAVE_SENTENCE': valid = context(); break;
    case 'TOGGLE_ITEM': valid = (p.kind === 'phrase' || p.kind === 'sentence') && text(p.text, p.kind === 'phrase' ? 200 : 20000) && context(); break;
    case 'TOGGLE_VOCABULARY': valid = text(p.word, 200) && context(); break;
    case 'FILL_STUDY_MATERIAL': valid = key() && optional(p.localOnly, x => typeof x === 'boolean'); break;
    case 'DELETE_VOCABULARY': case 'RESTORE_VOCABULARY': valid = key(); break;
    case 'SET_VOCAB_STATUS': valid = key() && (p.status === 'learning' || p.status === 'mastered'); break;
    case 'GRADE_REVIEW': valid = key() && ['again', 'hard', 'good', 'easy'].includes(String(p.grade)); break;
    case 'UPDATE_VOCABULARY': valid = key() && optional(p.definitions, strings) && optional(p.examples, strings) && optional(p.notes, x => typeof x === 'string' && x.length <= 20000) && optional(p.preferredContext, x => Number.isInteger(x) && Number(x) >= 0 && Number(x) < 20); break;
  }
  if (!valid) throw new Error('MESSAGE_PAYLOAD_INVALID');
}
