import { describe, expect, it } from 'vitest';
import { serializeVocabularyBackup, serializeVocabularyAnki, serializeVocabularyCsv, serializeVocabularyJson } from '../src/vocabulary/export';
import type { VocabularyEntry } from '../src/shared/types';

const item: VocabularyEntry = {
  key: 'quote',
  word: 'quote',
  definitions: ['say "hello"', 'line two'],
  contexts: [{
    sourceText: 'Hello,\nworld',
    secondaryText: '你好\t世界',
    platform: 'youtube',
    videoTitle: 'Demo',
    url: 'https://www.youtube.com/watch?v=demo',
    timestamp: 65,
    savedAt: 1
  }],
  status: 'learning',
  review: { dueAt: 0, intervalDays: 0, easeFactor: 2.5, repetitions: 0 },
  createdAt: 1,
  updatedAt: 1
};

describe('vocabulary export serializers', () => {
  it('produces parseable JSON', () => {
    expect(JSON.parse(serializeVocabularyJson([item]))[0].word).toBe('quote');
  });

  it('preserves optional neighboring cues without changing older records', () => {
    const context = { ...item.contexts[0], previousCue: { id: 'p', startTime: 60, endTime: 64, text: 'Before' }, nextCue: { id: 'n', startTime: 70, endTime: 72, text: 'After' } };
    const result = JSON.parse(serializeVocabularyJson([item, { ...item, contexts: [context] }]));
    expect(result[0].contexts[0].previousCue).toBeUndefined();
    expect(result[1].contexts[0]).toEqual(context);
  });

  it('exports phrases alongside legacy words without losing identity or context', () => {
    const phrase: VocabularyEntry = { ...item, key: 'phrase:in 2024', word: 'in 2024', kind: 'phrase', definitions: [] };
    const records = JSON.parse(serializeVocabularyJson([item, phrase]));
    expect(records[0].kind).toBeUndefined();
    expect(records[1]).toEqual(phrase);
    expect(serializeVocabularyCsv([phrase])).toContain('in 2024');
    expect(serializeVocabularyAnki([phrase])).toContain('in 2024');
    expect(serializeVocabularyAnki([phrase])).toContain('Hello,<br>world');
  });

  it('escapes CSV quotes and preserves comma-containing context inside a quoted cell', () => {
    const csv = serializeVocabularyCsv([item]);
    expect(csv).toContain('"say ""hello"" | line two"');
    expect(csv).toContain('"Hello,\nworld"');
  });

  it('normalizes tabs and line breaks for Anki TSV', () => {
    const tsv = serializeVocabularyAnki([item]);
    expect(tsv).toContain('Hello,<br>world');
    expect(tsv).toContain('你好 世界');
    expect(tsv).toContain('Demo @ 1:05');
  });
});

it('adds format and app version to new backups while retaining import compatibility', async () => {
  const { parseVocabularyBackup } = await import('../src/vocabulary/import');
  const json = serializeVocabularyBackup([item], '0.2.0');
  expect(JSON.parse(json)).toMatchObject({format:'language-bee-vocabulary',version:1,appVersion:'0.2.0'});
  expect(parseVocabularyBackup(json)).toEqual([item]);
});
