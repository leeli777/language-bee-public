export interface LocalTranslator {
  translate(text: string, options?: { signal?: AbortSignal }): Promise<string>;
  destroy(): void;
}
interface TranslatorAPI {
  availability(options: { sourceLanguage: string; targetLanguage: string }): Promise<string>;
  create(options: { sourceLanguage: string; targetLanguage: string; signal: AbortSignal; monitor: (monitor: EventTarget) => void }): Promise<LocalTranslator>;
}
function api() {
  const value = (globalThis as typeof globalThis & { Translator?: TranslatorAPI }).Translator;
  if (!value) throw new Error('此浏览器不支持本地翻译，请使用支持 Translator API 的桌面 Chrome。');
  return value;
}
export function localLanguage(code: string) {
  return /^zh-(TW|HK|Hant)/i.test(code) ? 'zh-Hant' : code.split('-')[0];
}
export const localTranslatorProvider = {
  availability: (from: string, to: string) => api().availability({ sourceLanguage: localLanguage(from), targetLanguage: localLanguage(to) }),
  create(from: string, to: string, signal: AbortSignal, progress: (value: number) => void) {
    return api().create({ sourceLanguage: localLanguage(from), targetLanguage: localLanguage(to), signal,
      monitor: monitor => monitor.addEventListener('downloadprogress', event => progress((event as Event & { loaded: number }).loaded)) });
  }
};
