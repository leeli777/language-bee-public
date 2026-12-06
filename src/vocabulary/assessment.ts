import { ASSESSMENT_ITEMS, RANKED_BANDS } from './vocabulary-bank';
import { normalizeWord } from '@/shared/words';

export type FamiliarityRating = 'known' | 'uncertain' | 'unknown';

export interface VocabularyProfile {
  status: 'new' | 'complete';
  lowerBand: number | null;
  upperBand: number | null;
  highlightBand: number | null;
  label: string;
  roundsCompleted: number;
  testedAt: number | null;
}

export interface AssessmentRoundItem {
  word: string;
  band: number;
}

export interface AssessmentState {
  roundNumber: number;
  currentBand: number;
  lowerBand: number | null;
  upperBand: number | null;
  seenWords: string[];
  round: AssessmentRoundItem[];
  seed: string;
}

export const VOCABULARY_PROFILE_KEY = 'language_bee_vocabulary_profile';
export const BAND_LABELS = [
  '高频基础词',
  '日常核心词',
  '常用进阶词',
  '中高级常用词',
  '高级表达',
  '低频高级词',
  '学术与精确表达',
  '罕见与专业表达'
] as const;

const MIN_BAND = 0;
const MAX_BAND = RANKED_BANDS.length - 1;
const FUNCTION_WORDS = new Set([
  'a','an','and','are','as','at','be','been','but','by','can','could','did','do','does',
  'for','from','had','has','have','he','her','hers','him','his','i','if','in','into','is',
  'it','its','may','me','might','my','no','nor','not','of','on','or','our','ours','she',
  'should','so','than','that','the','their','theirs','them','then','there','these','they',
  'this','those','to','us','was','we','were','what','when','where','which','who','why',
  'will','with','would','you','your','yours'
]);

const rankMap = new Map<string, number>();
RANKED_BANDS.forEach((words, band) => words.forEach(word => rankMap.set(String(word), band)));
ASSESSMENT_ITEMS.forEach(item => rankMap.set(String(item.word), Number(item.band)));

function clampBand(value: number) {
  return Math.max(MIN_BAND, Math.min(MAX_BAND, Math.round(value)));
}

function stableHash(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export const normalizeLearningWord = normalizeWord;

export function createAssessment(seed = String(Date.now())): AssessmentState {
  return {
    roundNumber: 0,
    currentBand: 2,
    lowerBand: null,
    upperBand: null,
    seenWords: [],
    round: [],
    seed
  };
}

export function makeAssessmentRound(state: AssessmentState): AssessmentState {
  if (state.round.length) return state;
  const band = clampBand(state.currentBand);
  const candidates = ASSESSMENT_ITEMS.filter(item => Number(item.band) === band);
  const offset = candidates.length ? stableHash(state.seed + ':' + band + ':' + state.roundNumber) % candidates.length : 0;
  const ordered = candidates.slice(offset).concat(candidates.slice(0, offset));
  const unseen = ordered.filter(item => !state.seenWords.includes(String(item.word)));
  const selected = unseen.concat(ordered.filter(item => state.seenWords.includes(String(item.word)))).slice(0, 5);
  return {
    ...state,
    currentBand: band,
    round: selected.map(item => ({ word: String(item.word), band: Number(item.band) })),
    seenWords: Array.from(new Set([...state.seenWords, ...selected.map(item => String(item.word))]))
  };
}

export function scoreAssessmentRound(
  state: AssessmentState,
  ratings: Record<string, FamiliarityRating>
): { state: AssessmentState; profile: VocabularyProfile | null } {
  if (state.round.length !== 5) throw new Error('ASSESSMENT_ROUND_INCOMPLETE');

  const score = state.round.reduce((sum, item) => {
    const rating = ratings[item.word];
    return sum + (rating === 'known' ? 1 : rating === 'uncertain' ? 0.5 : 0);
  }, 0);

  const testedBand = clampBand(state.currentBand);
  let lowerBand = state.lowerBand;
  let upperBand = state.upperBand;

  if (score >= 3) lowerBand = lowerBand == null ? testedBand : Math.max(lowerBand, testedBand);
  else upperBand = upperBand == null ? testedBand : Math.min(upperBand, testedBand);

  if (lowerBand != null && upperBand != null && lowerBand >= upperBand) {
    if (score >= 3) upperBand = Math.min(MAX_BAND, lowerBand + 1);
    else lowerBand = Math.max(MIN_BAND, upperBand - 1);
  }

  const roundNumber = state.roundNumber + 1;
  const stableBounds = roundNumber >= 3 && lowerBand != null && upperBand != null && upperBand - lowerBand <= 1;
  const complete = roundNumber >= 5 || stableBounds;

  const nextBand = score >= 4.5
    ? testedBand + 2
    : score >= 3
      ? testedBand + 1
      : score <= 0.5
        ? testedBand - 2
        : testedBand - 1;

  const nextState: AssessmentState = {
    ...state,
    roundNumber,
    currentBand: clampBand(nextBand),
    lowerBand,
    upperBand,
    round: []
  };

  if (!complete) return { state: nextState, profile: null };

  const inferredUpper = upperBand ?? Math.min(MAX_BAND, (lowerBand ?? testedBand) + 1);
  const inferredLower = lowerBand ?? Math.max(MIN_BAND, inferredUpper - 1);
  const highlightBand = Math.min(MAX_BAND, Math.max(MIN_BAND, inferredUpper));

  return {
    state: nextState,
    profile: {
      status: 'complete',
      lowerBand: inferredLower,
      upperBand: inferredUpper,
      highlightBand,
      label: '熟悉范围：' + BAND_LABELS[inferredLower] + ' — ' + BAND_LABELS[inferredUpper],
      roundsCompleted: roundNumber,
      testedAt: Date.now()
    }
  };
}

export function emptyVocabularyProfile(): VocabularyProfile {
  return {
    status: 'new',
    lowerBand: null,
    upperBand: null,
    highlightBand: null,
    label: '尚未测试',
    roundsCompleted: 0,
    testedAt: null
  };
}

export function rankBand(word: string): number | null {
  const normalized = normalizeLearningWord(word);
  return rankMap.has(normalized) ? rankMap.get(normalized)! : null;
}

export function shouldHighlightLikelyUnknown(input: {
  word: string;
  displayWord: string;
  tokenIndex: number;
  profile: VocabularyProfile;
  savedStatus?: 'learning' | 'mastered';
}) {
  if (input.profile.status !== 'complete' || input.profile.highlightBand == null) return false;
  const word = normalizeLearningWord(input.word);
  if (!word || FUNCTION_WORDS.has(word) || input.savedStatus === 'mastered' || input.savedStatus === 'learning') return false;
  if (input.tokenIndex > 0 && /^[A-Z][a-z]/.test(input.displayWord)) return false;
  const band = rankBand(word);
  return band != null && band >= input.profile.highlightBand;
}
