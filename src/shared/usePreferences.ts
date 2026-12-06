import { useEffect, useState } from 'react';
import { sendMessage, type PreferencesResponse } from './messages';
import { normalizePreferences, PREFERENCES_KEY } from './preferences';
import { DEFAULT_PREFERENCES, type UserPreferences } from './types';
import { applyTheme } from './theme';

export function usePreferences() {
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true, revision = 0;
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[PREFERENCES_KEY]) { revision++; setPreferences(normalizePreferences(changes[PREFERENCES_KEY].newValue)); }
    };
    chrome.storage.onChanged.addListener(changed);
    const initial = revision;
    void sendMessage<PreferencesResponse>({ type: 'GET_PREFERENCES' }).then(result => {
      if (alive && revision === initial) setPreferences(normalizePreferences(result.preferences));
    }).catch(() => { if (alive) setError('设置暂时无法读取，请刷新页面重试。'); });
    return () => { alive = false; chrome.storage.onChanged.removeListener(changed); };
  }, []);
  useEffect(() => { applyTheme(document.documentElement, preferences.theme); }, [preferences.theme]);
  async function patch(value: Partial<UserPreferences>) {
    const result = await sendMessage<PreferencesResponse>({ type: 'SET_PREFERENCES', payload: value });
    setPreferences(normalizePreferences(result.preferences)); setError('');
  }
  return { preferences, patch, error };
}
