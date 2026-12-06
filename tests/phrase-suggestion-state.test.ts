import { expect, it } from 'vitest';
import { createLatestPhraseBatch } from '../src/content/overlay/usePhraseSuggestions';
import type { PhraseSuggestion } from '../src/vocabulary/local-phrases';

it('rejects an older phrase batch after a newer cue resolves', async () => {
  const pending = new Map<string, (value: PhraseSuggestion[]) => void>();
  const coordinator = createLatestPhraseBatch(text => new Promise(resolve => {
    pending.set(text, resolve);
  }));
  const oldRequest = coordinator.load(['old cue']);
  const newRequest = coordinator.load(['new cue']);
  pending.get('new cue')!([]);
  expect(await newRequest).toEqual({ 'new cue': [] });
  pending.get('old cue')!([]);
  expect(await oldRequest).toBeNull();
});
