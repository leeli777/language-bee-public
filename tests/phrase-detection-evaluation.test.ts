import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { buildPhraseIndex, findPhraseSuggestions } from '../src/vocabulary/local-phrases';
import cases from './fixtures/phrase-detection.json';

const payload = JSON.parse(readFileSync(
  new URL('../public/wordnet/multiword-verbs.json', import.meta.url), 'utf8'
));
const index = buildPhraseIndex(payload);

describe('local phrase quality gate', () => {
  it('meets the approved precision and supported-recall floors', () => {
    let predicted = 0;
    let expected = 0;
    let truePositive = 0;
    for (const sample of cases) {
      const actual = findPhraseSuggestions(sample.text, index).map(item => item.canonical);
      predicted += actual.length;
      expected += sample.expected.length;
      truePositive += actual.filter(item => sample.expected.includes(item)).length;
    }
    const precision = truePositive / Math.max(1, predicted);
    const recall = truePositive / Math.max(1, expected);
    console.info(
      `Local phrase quality: ${truePositive} true positives, ${predicted} predicted, ` +
      `${expected} expected, precision ${precision.toFixed(3)}, recall ${recall.toFixed(3)}`
    );
    expect(precision).toBeGreaterThanOrEqual(0.90);
    expect(recall).toBeGreaterThanOrEqual(0.80);
  });

  it('records 1,000-cue throughput without making wall time a CI gate', () => {
    const inputs = Array.from({ length: 1_000 }, (_, index) => cases[index % cases.length].text);
    const started = performance.now();
    const matches = inputs.reduce(
      (sum, text) => sum + findPhraseSuggestions(text, index).length,
      0
    );
    const elapsedMs = performance.now() - started;
    console.info(`Local phrase benchmark: 1000 cues, ${matches} matches, ${elapsedMs.toFixed(2)} ms`);
    expect(inputs).toHaveLength(1_000);
  });
});
