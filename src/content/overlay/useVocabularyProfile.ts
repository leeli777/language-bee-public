import { watchLocalStorage } from '@/shared/extension-context';
import { useEffect, useState } from 'react';
import { sendMessage, type VocabularyProfileResponse } from '@/shared/messages';
import { emptyVocabularyProfile, VOCABULARY_PROFILE_KEY } from '@/vocabulary/assessment';

export function useVocabularyProfile() {
  const [profile, setProfile] = useState(emptyVocabularyProfile);
  useEffect(() => {
    let acceptInitial = true;
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      const change = changes[VOCABULARY_PROFILE_KEY];
      if (area !== 'local' || !change) return;
      acceptInitial = false;
      setProfile({ ...emptyVocabularyProfile(), ...change.newValue });
    };
    const stopWatchingStorage = watchLocalStorage(changed);
    void sendMessage<VocabularyProfileResponse>({ type: 'GET_VOCABULARY_PROFILE' }).then(result => {
      if (acceptInitial) setProfile({ ...emptyVocabularyProfile(), ...result.profile });
    }).catch(() => {});
    return () => {
      acceptInitial = false;
      stopWatchingStorage();
    };
  }, []);
  return profile;
}
