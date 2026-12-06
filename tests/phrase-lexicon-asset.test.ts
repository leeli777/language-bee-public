import { describe, expect, it } from 'vitest';
import { readFileSync, statSync } from 'node:fs';

const asset = new URL('../public/wordnet/multiword-verbs.json', import.meta.url);
const manifestFile = new URL('../src/manifest.json', import.meta.url);

describe('generated local phrase lexicon', () => {
  it('is deterministic, filtered, useful, and below the footprint budget', () => {
    const payload = JSON.parse(readFileSync(asset, 'utf8')) as {
      version: number;
      phrases: string[];
    };
    expect(payload.version).toBe(1);
    expect(payload.phrases.length).toBeGreaterThan(2_000);
    expect(payload.phrases).toEqual([...payload.phrases].sort());
    expect(new Set(payload.phrases).size).toBe(payload.phrases.length);
    expect(payload.phrases).toContain('figure out');
    expect(payload.phrases).toContain('look up to');
    expect(payload.phrases).toContain('take for granted');
    expect(payload.phrases).not.toContain("make up one's mind");
    expect(payload.phrases.every(phrase => {
      const count = phrase.split(' ').length;
      return count >= 2 && count <= 5;
    })).toBe(true);
    expect(statSync(asset).size).toBeLessThan(100_000);
  });

  it('exposes the lexicon to the Netflix and YouTube content script', () => {
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as {
      web_accessible_resources?: Array<{ resources: string[]; matches: string[] }>;
    };
    const rule = manifest.web_accessible_resources?.find(entry =>
      entry.resources.includes('wordnet/multiword-verbs.json')
    );
    expect(rule?.matches).toEqual(expect.arrayContaining([
      'https://*.netflix.com/*',
      'https://*.youtube.com/*'
    ]));
  });
});
