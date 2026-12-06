import { describe, expect, it } from 'vitest';
import {
  createAssessment,
  makeAssessmentRound,
  rankBand,
  scoreAssessmentRound,
  shouldHighlightLikelyUnknown,
  type VocabularyProfile
} from '../src/vocabulary/assessment';

describe('vocabulary familiarity assessment', () => {
  it('builds a five-word adaptive round', () => {
    const state = makeAssessmentRound(createAssessment('test-seed'));
    expect(state.round).toHaveLength(5);
    expect(state.round.every(item => item.band === 2)).toBe(true);
  });

  it('moves the lower familiarity bound upward after a known round', () => {
    const state = makeAssessmentRound(createAssessment('known-seed'));
    const ratings = Object.fromEntries(state.round.map(item => [item.word, 'known' as const]));
    const result = scoreAssessmentRound(state, ratings);
    expect(result.state.lowerBand).toBe(2);
    expect(result.state.currentBand).toBeGreaterThan(2);
  });

  it('highlights higher-band words but never mastered words', () => {
    const profile: VocabularyProfile = {
      status: 'complete',
      lowerBand: 3,
      upperBand: 4,
      highlightBand: 4,
      label: 'test',
      roundsCompleted: 4,
      testedAt: Date.now()
    };

    expect(rankBand('ephemeral')).not.toBeNull();
    expect(shouldHighlightLikelyUnknown({
      word: 'ephemeral',
      displayWord: 'ephemeral',
      tokenIndex: 0,
      profile
    })).toBe(true);

    expect(shouldHighlightLikelyUnknown({
      word: 'ephemeral',
      displayWord: 'ephemeral',
      tokenIndex: 0,
      profile,
      savedStatus: 'mastered'
    })).toBe(false);
  });
});
