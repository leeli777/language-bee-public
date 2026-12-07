export const LOCAL_SPEECH_PORT = 'language-bee-local-speech';
export const LOCAL_SPEECH_DOCUMENT = 'src/speech/index.html';
export const MAX_SPEECH_TEXT = 1000;

export const SPEECH_VOICES = {
  af_heart: 'Heart（美式女声）',
  af_bella: 'Bella（美式女声）',
  bf_emma: 'Emma（英式女声）',
  am_michael: 'Michael（美式男声）'
};
export type SpeechVoice = keyof typeof SPEECH_VOICES;

export function isSpeechVoice(value: unknown): value is SpeechVoice {
  return typeof value === 'string' && Object.hasOwn(SPEECH_VOICES, value);
}

export type SpeechStatus =
  | { type: 'consent' | 'download-fallback' | 'initializing' | 'playing' | 'ended' | 'error' }
  | { type: 'download-error'; failure?: import('@/speech/assets').DownloadFailure }
  | { type: 'progress'; asset: 'model' | 'voice'; percent: number; source: string };
