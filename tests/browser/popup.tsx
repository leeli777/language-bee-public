import { createRoot } from 'react-dom/client';
import { Popup } from '../../src/popup/Popup';
import { DEFAULT_PREFERENCES } from '../../src/shared/types';
import type { Message } from '../../src/shared/messages';
import '../../src/popup/styles.css';
// Independent local fixture. Settings and entry counts are synthetic.
const prefs = { ...DEFAULT_PREFERENCES, ...JSON.parse(localStorage.getItem('fixture_preferences') || '{}') };
const listeners = new Set<(changes: object, area: string) => void>();
Object.defineProperty(window, 'chrome', { configurable: true, value: { runtime: { id: 'bee-fixture',
  getManifest: () => ({ version: '0.3.0.1', version_name: '0.3.0-beta.1' }), openOptionsPage: () => {},
  sendMessage(message: Message, callback: (value: unknown) => void) {
    if (message.type === 'GET_PREFERENCES') callback({ preferences: { ...prefs } });
    if (message.type === 'GET_VOCABULARY_COUNT') callback({ count: 0 });
    if (message.type === 'SET_PREFERENCES') { Object.assign(prefs, message.payload); listeners.forEach(fn => fn({ language_bee_preferences: { newValue: { ...prefs } } }, 'local')); callback({ preferences: { ...prefs } }); }
  },
}, storage: { onChanged: { addListener: (fn: (changes: object, area: string) => void) => listeners.add(fn), removeListener: (fn: (changes: object, area: string) => void) => listeners.delete(fn) } } } });
createRoot(document.getElementById('root')!).render(<Popup/>);
