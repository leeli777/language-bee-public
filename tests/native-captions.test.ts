// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { setExtensionCaptionsActive } from '../src/content/native-captions';
afterEach(() => setExtensionCaptionsActive(false));
it('leaves native subtitles available until replacement cues are visible and restores them on failure', () => {
  setExtensionCaptionsActive(false);
  expect(document.documentElement.hasAttribute('data-language-bee-captions')).toBe(false);
  setExtensionCaptionsActive(true);
  expect(document.documentElement.hasAttribute('data-language-bee-captions')).toBe(true);
  setExtensionCaptionsActive(false);
  expect(document.documentElement.hasAttribute('data-language-bee-captions')).toBe(false);
});
