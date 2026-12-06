import type { UserPreferences } from '@/shared/types';

export function createOnlineAccess() {
  let dictionary = new AbortController();
  return {
    snapshot: () => ({ dictionary: dictionary.signal }),
    changed(previous: UserPreferences, next: UserPreferences) {
      if (previous.onlineDictionaryEnabled && !next.onlineDictionaryEnabled ||
          previous.youtubeEnabled && !next.youtubeEnabled ||
          previous.netflixEnabled && !next.netflixEnabled) {
        dictionary.abort();
        dictionary = new AbortController();
      }
    }
  };
}
