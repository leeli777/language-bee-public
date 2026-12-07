import { createRoot } from 'react-dom/client';
import { App } from '../../src/content/overlay/App';
import { BaseAdapter } from '../../src/content/adapters/base-adapter';
import { DEFAULT_PREFERENCES, type SubtitleCue } from '../../src/shared/types';
import type { Message, VocabularyMark } from '../../src/shared/messages';
import { emptyVocabularyProfile, VOCABULARY_PROFILE_KEY } from '../../src/vocabulary/assessment';
import overlayStyles from '../../src/content/overlay/styles.css?inline';
import { setExtensionCaptionsActive } from '../../src/content/native-captions';

// This origin owns synthetic preferences and vocabulary only. Media state is simulated.
const prefs = { ...DEFAULT_PREFERENCES, ...JSON.parse(localStorage.getItem('fixture_preferences') || '{}') };
const listeners = new Set<(changes: object, area: string) => void>();
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
let playing = true;
let time = 10;
const video = $('video');
const audit = () => { $('#audit').textContent = playing ? '模拟播放中' : '模拟已暂停'; $('#time').textContent = `${time.toFixed(0)} 秒`; };
Object.defineProperties(video, {
  paused: { get: () => !playing }, seeking: { get: () => false },
  currentTime: { get: () => time, set: value => { video.dispatchEvent(new Event('seeking')); time = value; video.dispatchEvent(new Event('timeupdate')); audit(); } },
  pause: { value: () => { playing = false; video.dispatchEvent(new Event('pause')); audit(); } },
  play: { value: async () => { playing = true; video.dispatchEvent(new Event('play')); audit(); } },
});
const vocabularyFixture = localStorage.getItem('fixture_transcript_vocabulary') === 'true';
const marks = new Map<string, VocabularyMark>();
let profile = emptyVocabularyProfile();
const cues: SubtitleCue[] = Array.from({ length: Number(localStorage.getItem('fixture_transcript_length') ?? 170) }, (_, index) => ({
  id: String(index), startTime: index * 5, endTime: index * 5 + 4.9,
  text: `${index + 1}. We figure out the problem together, keeping the words inside the player even when a longer sentence needs another line.${vocabularyFixture ? ' fragile? subtle ephemeral.' : ''}`,
}));
class FixtureAdapter extends BaseAdapter {
  platform = 'youtube' as const;
  constructor() { super(); this.video = video as HTMLVideoElement; this.setupVideoListeners(); }
  isActive() { return true; }
  async getAvailableLanguages() { return [{ code: 'en', name: 'English', nativeName: 'English' }, { code: 'zh-Hans', name: 'Chinese', nativeName: '中文' }]; }
  async fetchSubtitles(lang: string) { return lang === 'en' ? cues : cues.map(cue => ({ ...cue, text: '我们一起弄清问题，让长句和双语字幕始终留在播放器内部，不遮挡下方的视频说明。' })); }
  getCues(lang: string) { return $<HTMLInputElement>('#empty').checked ? [] : super.getCues(lang); }
}
async function dispatch(message: Message): Promise<unknown> {
  if (message.type === 'GET_PREFERENCES') return { preferences: prefs };
  if (message.type === 'GET_VOCABULARY_MARKS') return { marks: [...marks.values()] };
  if (message.type === 'GET_VOCABULARY_PROFILE') return { profile };
  if (message.type === 'SET_VOCABULARY_PROFILE') {
    profile = message.payload.profile;
    listeners.forEach(fn => fn({ [VOCABULARY_PROFILE_KEY]: { newValue: profile } }, 'local'));
    return { profile };
  }
  if (message.type === 'TOGGLE_VOCABULARY') {
    const key = message.payload.word;
    const saved = !marks.get(key)?.marked;
    marks.set(key, { key, status: 'learning', marked: saved });
    listeners.forEach(fn => fn({ language_bee_vocabulary_revision: { newValue: Date.now() } }, 'local'));
    return { key, saved };
  }
  if (message.type === 'SET_PREFERENCES') { Object.assign(prefs, message.payload); listeners.forEach(fn => fn({ language_bee_preferences: { newValue: { ...prefs } } }, 'local')); return { preferences: prefs }; }
  if (message.type === 'LOOKUP_LOCAL_WORD' || message.type === 'LOOKUP_WORD') {
    const mode = $<HTMLSelectElement>('#lookup').value;
    if (mode === 'failure') throw new Error('Synthetic dictionary failure');
    if (mode === 'loading') return new Promise(() => {});
    if (mode === 'empty') return { entry: null };
    return { entry: { word: message.payload.word, language: 'en', partOfSpeech: 'verb', definitions: [mode === 'long' ? 'To understand or solve a problem. '.repeat(100) : 'To understand or solve a problem.'], examples: ['We figure out the problem together.'] } };
  }
  if (message.type === 'SAVE_VOCABULARY' || message.type === 'SAVE_PHRASE') return { entry: {}, success: true };
  return {};
}
Object.defineProperty(window, 'chrome', { configurable: true, value: {
  runtime: { id: 'bee-fixture', getURL: (path: string) => '/' + path, sendMessage(message: Message, callback: (result: unknown) => void) { dispatch(message).then(callback).catch(error => callback({ error: String(error) })); } },
  storage: { local: { get: async () => ({ language_bee_transcript_hint_seen: true }), set: async () => {} }, onChanged: { addListener: (fn: (changes: object, area: string) => void) => listeners.add(fn), removeListener: (fn: (changes: object, area: string) => void) => listeners.delete(fn) } },
} });
const host = document.createElement('div'); host.id = 'language-bee-root';
const shadow = host.attachShadow({ mode: 'open' });
const style = document.createElement('style'); style.textContent = overlayStyles; shadow.append(style);
const mount = document.createElement('div'); shadow.append(mount); document.body.append(host);
document.addEventListener('fullscreenchange', () => (document.fullscreenElement || document.body).append(host));
const adapter = new FixtureAdapter();
createRoot(mount).render(<App adapter={adapter} onCaptionVisibility={setExtensionCaptionsActive}/>);
$('#theater').onclick = () => $('.html5-video-player').classList.toggle('theater');
$('#fullscreen').onclick = () => { void $('.html5-video-player').requestFullscreen(); };
$('#play').onclick = () => { if (playing) (video as HTMLVideoElement).pause(); else void (video as HTMLVideoElement).play(); };
$('#advance').onclick = () => { (video as HTMLVideoElement).currentTime = 420; };
$('#mode').onchange = () => { void dispatch({ type: 'SET_PREFERENCES', payload: { displayMode: $<HTMLSelectElement>('#mode').value as 'english' | 'bilingual' } }); };
const tick = setInterval(() => { if (playing) time += .25; video.dispatchEvent(new Event('timeupdate')); audit(); }, 250);
window.addEventListener('pagehide', () => clearInterval(tick), { once: true });
audit();
