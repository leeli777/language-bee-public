import { DEFAULT_PREFERENCES, type Platform, type UserPreferences } from './types';
export function siteEnabled(preferences: Partial<UserPreferences>, platform: Platform): boolean {
  const key = platform === 'youtube' ? 'youtubeEnabled' : 'netflixEnabled';
  return typeof preferences[key] === 'boolean' ? preferences[key] : DEFAULT_PREFERENCES[key];
}
