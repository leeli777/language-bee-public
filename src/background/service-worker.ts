import { ensureSpeechDocument } from './local-speech';
import { assertMessageAllowed } from './message-policy';
import { createPreferencesStore } from './preferences';
import { createOnlineAccess } from './online-access';
import { siteEnabled } from '@/shared/site-preferences';
import { type UserPreferences } from '@/shared/types';
import type { Message } from '@/shared/messages';
import { getVocabularyByKey, fillStudyMaterial, updateVocabulary, restoreVocabulary, toggleItem, importVocabulary, deleteVocabulary, enrichVocabulary, gradeVocabulary, vocabularyMarksPage, countVocabulary, saveVocabulary, savePhrase, setVocabularyStatus, toggleVocabularyMark } from '@/storage/vocabulary-db';
import { lookupDictionaryWord } from '@/dictionary/service';
import { lookupLocalWord } from '@/dictionary/local-wordnet';
import { emptyVocabularyProfile, VOCABULARY_PROFILE_KEY, type VocabularyProfile } from '@/vocabulary/assessment';

// Chrome clears session rules on extension update. Also remove the old IDs
// wherever the previous permission is still available during a reload.
void chrome.declarativeNetRequest?.updateSessionRules({ removeRuleIds: [9101, 9102] }).catch(() => {});

const onlineAccess = createOnlineAccess();
const preferences = createPreferencesStore(chrome.storage.local, (previous, next) => {
  onlineAccess.changed(previous, next);
});
const getPreferences = preferences.get;
const setPreferences = preferences.set;
// Discard browsing-derived caches from previous versions. Vocabulary lives in a separate database.
for (const name of ['language-bee-episode-translations', 'language-bee-speech-cache']) {
  indexedDB.deleteDatabase(name);
}
void chrome.storage.local.remove?.("language_bee_translation_state").catch(() => {});

async function getVocabularyProfile(): Promise<VocabularyProfile> {
  const data = await chrome.storage.local.get(VOCABULARY_PROFILE_KEY);
  return { ...emptyVocabularyProfile(), ...(data[VOCABULARY_PROFILE_KEY] ?? {}) };
}

async function setVocabularyProfile(profile: VocabularyProfile) {
  await chrome.storage.local.set({ [VOCABULARY_PROFILE_KEY]: profile });
  return profile;
}

async function allowedPreferences(sender: chrome.runtime.MessageSender) {
  const prefs = await getPreferences();
  try {
    const host = new URL(sender.url ?? '').hostname;
    if (/(^|\.)youtube\.com$/.test(host) && !siteEnabled(prefs, 'youtube') || /(^|\.)netflix\.com$/.test(host) && !siteEnabled(prefs, 'netflix')) return { ...prefs, onlineDictionaryEnabled: false, ...(import.meta.env.FEATURE_AUTO_TRANSLATE && { localTranslationEnabled: false }) };
  } catch { /* Extension pages do not have a platform origin. */ }
  return prefs;
}
async function lookup(word: string, prefs: UserPreferences, signals: ReturnType<typeof onlineAccess.snapshot>) {
  const local = await lookupLocalWord(word).catch(() => null);
  return lookupDictionaryWord(word, {
    local, onlineDictionary: prefs.onlineDictionaryEnabled,
    dictionarySignal: signals.dictionary
  });
}
async function handle(message: Message, sender: chrome.runtime.MessageSender): Promise<unknown> {
  assertMessageAllowed(message, sender, chrome.runtime.id);
  const signals = onlineAccess.snapshot();
  switch (message.type) {
    case 'FILL_STUDY_MATERIAL': {
      const item = await getVocabularyByKey(message.payload.key);
      if (!item || item.kind === 'sentence') return { entry: null };
      const local = await lookupLocalWord(item.word).catch(() => null);
      let dictionary = local;
      if (!message.payload.localOnly && (!local?.definitions.length || !local.examples?.length)) {
        const online = await lookup(item.word, await allowedPreferences(sender), signals).catch(() => null);
        if (online?.examples?.length || !dictionary) dictionary = online;
      }
      return { entry: dictionary ? await fillStudyMaterial(item.key, dictionary) : null };
    }
    case 'UPDATE_VOCABULARY': return { entry: await updateVocabulary(message.payload) };
    case 'RESTORE_VOCABULARY': await restoreVocabulary(message.payload.key); return { success: true };
    case 'TOGGLE_ITEM': return await toggleItem(message.payload.text, message.payload.kind, message.payload.context);
    case 'SAVE_SENTENCE': return await toggleItem(message.payload.context.sourceText, 'sentence', message.payload.context);
    case 'CLEAR_LOCAL_SPEECH': await ensureSpeechDocument(); return { success: true };
    case 'OPEN_LOCAL_SPEECH': {
      const prefs = await getPreferences();
      if (!prefs.dictionarySpeechEnabled) throw new Error('LOCAL_SPEECH_DISABLED');
      await ensureSpeechDocument();
      return { voice: prefs.speechVoice };
    }
    case 'GET_PREFERENCES': return { preferences: await getPreferences() };
    case 'SET_PREFERENCES': return { preferences: await setPreferences(message.payload) };
    case 'LOOKUP_WORD': {
      const entry = await lookup(message.payload.word, await allowedPreferences(sender), signals);
      return { entry };
    }
    case 'LOOKUP_LOCAL_WORD':
      return { entry: await lookupLocalWord(message.payload.word) };
    case 'SAVE_VOCABULARY':
      return { entry: await saveVocabulary(message.payload.dictionary, message.payload.context) };
    case 'SAVE_PHRASE':
      return { entry: await savePhrase(message.payload.phrase, message.payload.context) };
    case 'ENRICH_VOCABULARY':
      return { entry: await enrichVocabulary(message.payload.dictionary) };
    case 'IMPORT_VOCABULARY':
      return await importVocabulary(message.payload.json);
    case 'GET_VOCABULARY_MARKS': return await vocabularyMarksPage(message.payload?.after);
    case 'GET_VOCABULARY_COUNT': return { count: await countVocabulary() };
    case 'TOGGLE_VOCABULARY':
      return await toggleVocabularyMark(message.payload.word, message.payload.context);
    case 'GET_VOCABULARY_PROFILE':
      return { profile: await getVocabularyProfile() };
    case 'SET_VOCABULARY_PROFILE':
      return { profile: await setVocabularyProfile(message.payload.profile) };
    case 'DELETE_VOCABULARY':
      await deleteVocabulary(message.payload.key);
      return { success: true };
    case 'SET_VOCAB_STATUS':
      return { entry: await setVocabularyStatus(message.payload.key, message.payload.status) };
    case 'GRADE_REVIEW':
      return { entry: await gradeVocabulary(message.payload.key, message.payload.grade) };
  }
}
chrome.runtime.onMessage.addListener((message: Message, sender, sendResponse) => {
  if ((message?.type as string) === 'SPEECH_DOCUMENT_IDLE') return;
  handle(message, sender).then(async result => {
    const mutations = ['SAVE_VOCABULARY', 'SAVE_PHRASE', 'SAVE_SENTENCE', 'TOGGLE_ITEM', 'TOGGLE_VOCABULARY', 'DELETE_VOCABULARY', 'RESTORE_VOCABULARY', 'SET_VOCAB_STATUS', 'GRADE_REVIEW', 'UPDATE_VOCABULARY', 'ENRICH_VOCABULARY', 'FILL_STUDY_MATERIAL', 'IMPORT_VOCABULARY'];
    const unchanged = (message.type === 'FILL_STUDY_MATERIAL' || message.type === 'ENRICH_VOCABULARY') && !(result as { entry?: unknown })?.entry || message.type === 'IMPORT_VOCABULARY' && !(result as { imported: number }).imported;
    if (mutations.includes(message.type) && !unchanged) {
      await chrome.storage.local.set({ language_bee_vocabulary_revision: crypto.randomUUID() }).catch(() => {});
    }
    sendResponse(result);
  }).catch(error => sendResponse({ error: String(error) }));
  return true;
});
