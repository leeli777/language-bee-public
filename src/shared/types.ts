import type { SpeechVoice } from './local-speech';
import type { Theme } from './theme';
export type Platform = 'youtube' | 'netflix';
export type DisplayMode = 'bilingual' | 'english' | 'chinese';
export type VocabStatus = 'learning' | 'mastered';

export interface SubtitleCue {
  id: string;
  startTime: number;
  endTime: number;
  endTimeEstimated?: boolean;
  /** Source reading position, used only to order simultaneous Netflix paragraphs. */
  layout?: { x: number; y: number; unit: string };
  text: string;
  translatedText?: string;
  sourceSession?: string;
  overlappingCueIds?: string[];
}
export interface Language { code: string; name: string; nativeName: string; }
export interface DictionaryEntry {
  word: string;
  language: string;
  partOfSpeech: string;
  definitions: string[];
  examples?: string[];
  definitionSource?: string;
  exampleSource?: string;
  pronunciation?: string;
  chineseMeaning?: string;
}
export interface VocabContext {
  sourceText: string;
  previousCue?: SubtitleCue;
  nextCue?: SubtitleCue;
  secondaryText?: string;
  platform: Platform;
  videoTitle: string;
  url: string;
  timestamp: number;
  savedAt: number;
}
export interface ReviewState {
  dueAt: number;
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
}
export interface VocabularyEntry {
  key: string;
  kind?: 'word' | 'phrase' | 'sentence';
  marked?: boolean;
  deletedAt?: number;
  examples?: string[];
  definitionSource?: string;
  exampleSource?: string;
  notes?: string;
  preferredContext?: number;
  word: string;
  pronunciation?: string;
  partOfSpeech?: string;
  definitions: string[];
  chineseMeaning?: string;
  contexts: VocabContext[];
  status: VocabStatus;
  review: ReviewState;
  createdAt: number;
  updatedAt: number;
}
export interface UserPreferences {
  theme: Theme;
  onlineDictionaryEnabled: boolean;
  localTranslationEnabled?: boolean;
  dictionarySpeechEnabled: boolean;
  speechVoice: SpeechVoice;
  setupComplete: boolean;
  youtubeEnabled: boolean;
  netflixEnabled: boolean;
  primaryLanguage: string;
  secondaryLanguage: string;
  displayMode: DisplayMode;
  fontSize: number;
  autoPauseMode: boolean;
  playbackSpeed: number;
  subtitleOffset: number;
  customDictionaryName: string;
  customDictionaryUrlTemplate: string;
  highlightLikelyUnknown: boolean;
  showPhraseMarks: boolean;
}
export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'honey',
  onlineDictionaryEnabled: false,
  ...(import.meta.env.FEATURE_AUTO_TRANSLATE && { localTranslationEnabled: false }),
  dictionarySpeechEnabled: true,
  speechVoice: 'af_heart',
  setupComplete: false,
  youtubeEnabled: true,
  netflixEnabled: false,
  primaryLanguage: 'en',
  secondaryLanguage: 'zh-Hans',
  displayMode: 'bilingual',
  fontSize: 26,
  autoPauseMode: false,
  playbackSpeed: 1,
  subtitleOffset: 0,
  customDictionaryName: '',
  customDictionaryUrlTemplate: '',
  highlightLikelyUnknown: true,
  showPhraseMarks: true
};
export interface SubtitleAdapter {
  platform: Platform;
  isActive(): boolean;
  getAvailableLanguages(): Promise<Language[]>;
  onSubtitleLanguagesChanged?(callback: () => void): () => void;
  fetchSubtitles(lang: string): Promise<SubtitleCue[]>;
  getCues(lang: string): SubtitleCue[];
  getNativeTranscript?(): SubtitleCue[];
  hasCompleteTranscript?(lang: string): boolean;
  subscribeToSubtitles(lang: string, callback: (cue: SubtitleCue | null) => void): () => void;
  getCurrentTime(): number;
  onTimeUpdate(callback: (time: number) => void): () => void;
  getVideoElement(): HTMLVideoElement | null;
  seekTo(time: number): void;
  seekToPreviousCue(lang: string): SubtitleCue | null;
  seekToNextCue(lang: string): SubtitleCue | null;
  repeatCurrentCue(lang: string): SubtitleCue | null;
  setSubtitleOffset(offset: number): void;
  getSubtitleOffset(): number;
  resetSession(): void;
  destroy(): void;
}
