import type { UserPreferences } from './types';

export function hasSpeech(preferences: Pick<UserPreferences, 'dictionarySpeechEnabled'>) {
  return preferences.dictionarySpeechEnabled;
}
