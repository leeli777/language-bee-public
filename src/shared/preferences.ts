import { isSpeechVoice } from './local-speech';
import { DEFAULT_PREFERENCES, type UserPreferences } from './types';
import { isTheme } from './theme';
export const PREFERENCES_KEY = 'language_bee_preferences';

/** One migration boundary for old storage, message patches and all UI surfaces. */
export function normalizePreferences(value: unknown): UserPreferences {
  const result = { ...DEFAULT_PREFERENCES };
  if (!value || typeof value !== 'object') return result;
  const input = value as Record<string, unknown>;
  for (const key of Object.keys(result) as Array<keyof UserPreferences>) {
    const candidate = import.meta.env.FEATURE_AUTO_TRANSLATE && key === 'localTranslationEnabled' ? input[key] ?? input['onlineTranslationEnabled'] : input[key];
    if (typeof candidate === typeof result[key] && (typeof candidate !== 'number' || Number.isFinite(candidate))) Object.assign(result, { [key]: candidate });
  }
  if (!['english', 'chinese', 'bilingual'].includes(result.displayMode)) result.displayMode = DEFAULT_PREFERENCES.displayMode;
  if (!isSpeechVoice(result.speechVoice)) result.speechVoice = DEFAULT_PREFERENCES.speechVoice;
  if (!isTheme(result.theme)) result.theme = DEFAULT_PREFERENCES.theme;
  result.fontSize = Math.min(38, Math.max(18, result.fontSize));
  result.playbackSpeed = Math.min(2, Math.max(.25, result.playbackSpeed));
  result.subtitleOffset = Math.min(3, Math.max(-3, result.subtitleOffset));
  return result;
}
export function mayTranslateSubtitles(prefs: UserPreferences) {
  return prefs.localTranslationEnabled && prefs.displayMode !== 'english';
}
