import { expect, it } from 'vitest';
import { studyExamples } from '../src/vocabulary/study-material';
import type { VocabularyEntry, VocabContext } from '../src/shared/types';
const item = { word: 'gloating', definitions: ['Taking pleasure in success.'], contexts: [] } as unknown as VocabularyEntry;
const context = (sourceText: string) => ({ sourceText } as VocabContext);
it('uses saved examples first and labels video-only examples without modifying saved material', () => {
  const saved = { ...item, examples: ['He was gloating over his victory.'], exampleSource: 'personal', contexts: [context("You're gloating.")] };
  expect(studyExamples(saved)).toEqual({ examples: saved.examples, source: '个人编辑' });
  const video = { ...item, contexts: [context("You're gloating.")] };
  expect(studyExamples(video)).toEqual({ examples: ["You're gloating."], source: '视频原句（非词典例句）' });
  expect(video.examples).toBeUndefined();
});
it('does not turn an incomplete or unrelated subtitle fragment into an example', () => {
  for (const sourceText of ['gloating', 'gloating over', 'He was gloating...', 'Hello there.']) {
    expect(studyExamples({ ...item, contexts: [context(sourceText)] }).examples).toEqual([]);
  }
  expect(studyExamples({ ...item, word: 'art', contexts: [context('We enjoyed the party.')] }).examples).toEqual([]);
});
