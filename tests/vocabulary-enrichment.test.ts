import { describe, expect, it } from 'vitest';
import { mergeVocabularyEnrichment } from '../src/vocabulary/enrichment';
import type { DictionaryEntry, VocabularyEntry } from '../src/shared/types';

const dictionary: DictionaryEntry = {
  word: 'course',
  language: 'en',
  partOfSpeech: 'noun',
  definitions: ['A series of lessons.'],
  pronunciation: '/kɔːrs/'
};

describe('vocabulary enrichment', () => {
  it('does not create an entry when the user removed it before lookup completed', () => {
    expect(mergeVocabularyEnrichment(undefined, dictionary, 200)).toBeNull();
  });

  it('updates dictionary fields without changing contexts, review state, or status', () => {
    const existing: VocabularyEntry = {
      key: 'course',
      word: 'course',
      definitions: [],
      contexts: [{
        sourceText: 'Take this course.',
        platform: 'youtube',
        videoTitle: 'Test',
        url: 'https://www.youtube.com/watch?v=test',
        timestamp: 12,
        savedAt: 100
      }],
      status: 'learning',
      review: { dueAt: 100, intervalDays: 0, easeFactor: 2.5, repetitions: 0 },
      createdAt: 100,
      updatedAt: 100
    };

    const next = mergeVocabularyEnrichment(existing, dictionary, 200);
    expect(next?.definitions).toEqual(['A series of lessons.']);
    expect(next?.contexts).toEqual(existing.contexts);
    expect(next?.review).toEqual(existing.review);
    expect(next?.status).toBe('learning');
  });
});
