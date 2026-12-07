import { extensionContextActive } from './extension-context';
import type { DictionaryEntry, UserPreferences, VocabularyEntry, VocabContext } from './types';

export type Message =
  | { type: 'GET_PREFERENCES' }
  | { type: 'OPEN_LOCAL_SPEECH' | 'CLEAR_LOCAL_SPEECH' }
  | { type: 'FILL_STUDY_MATERIAL'; payload: { key: string; localOnly?: boolean } }
  | { type: 'SAVE_SENTENCE'; payload: { context: VocabContext } }
  | { type: 'TOGGLE_ITEM'; payload: { text: string; kind: 'phrase' | 'sentence'; context: VocabContext } }
  | { type: 'RESTORE_VOCABULARY'; payload: { key: string } }
  | { type: 'UPDATE_VOCABULARY'; payload: { key: string; definitions?: string[]; examples?: string[]; notes?: string; preferredContext?: number } }
  | { type: 'SET_PREFERENCES'; payload: Partial<UserPreferences> }
  | { type: 'LOOKUP_WORD'; payload: { word: string } }
  | { type: 'LOOKUP_LOCAL_WORD'; payload: { word: string } }
  | { type: 'SAVE_VOCABULARY'; payload: { dictionary: DictionaryEntry; context: VocabContext } }
  | { type: 'SAVE_PHRASE'; payload: { phrase: string; context: VocabContext } }
  | { type: 'ENRICH_VOCABULARY'; payload: { dictionary: DictionaryEntry } }
  | { type: 'IMPORT_VOCABULARY'; payload: { json: string } }
  | { type: 'GET_VOCABULARY_MARKS'; payload?: { after?: string } }
  | { type: 'GET_VOCABULARY_COUNT' }
  | { type: 'TOGGLE_VOCABULARY'; payload: { word: string; context: VocabContext } }
  | { type: 'GET_VOCABULARY_PROFILE' }
  | { type: 'SET_VOCABULARY_PROFILE'; payload: { profile: import('@/vocabulary/assessment').VocabularyProfile } }
  | { type: 'DELETE_VOCABULARY'; payload: { key: string } }
  | { type: 'SET_VOCAB_STATUS'; payload: { key: string; status: 'learning' | 'mastered' } }
  | { type: 'GRADE_REVIEW'; payload: { key: string; grade: 'again' | 'hard' | 'good' | 'easy' } };

export function sendMessage<R>(message: Message): Promise<R> {
  return new Promise((resolve, reject) => {
    if (!extensionContextActive()) return reject(new Error('Extension context invalidated.'));
    chrome.runtime.sendMessage(message, response => {
      if (!extensionContextActive()) return reject(new Error('Extension context invalidated.'));
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else if (response?.error) reject(new Error(response.error));
      else resolve(response as R);
    });
  });
}
export interface LookupResponse { entry: DictionaryEntry | null; }
export interface PreferencesResponse { preferences: UserPreferences; }
export type VocabularyMark = Pick<VocabularyEntry, 'key' | 'marked' | 'status'>;
export interface VocabularyMarksResponse { marks: VocabularyMark[]; next?: string; }
export async function readVocabularyMarks() {
  const all: VocabularyMark[] = [];
  let after: string | undefined;
  do {
    const page: VocabularyMarksResponse = await sendMessage({ type: 'GET_VOCABULARY_MARKS', payload: { after } });
    if (page.next && after && page.next <= after) throw new Error('Invalid vocabulary cursor');
    all.push(...page.marks); after = page.next;
  } while (after);
  return all;
}

export interface VocabularyProfileResponse {
  profile: import('@/vocabulary/assessment').VocabularyProfile;
}
