import { expect, it } from 'vitest';
import { placeLookup } from '../src/content/overlay/lookup-placement';
const rect = (left: number, top: number, width = 50, height = 24) => ({ left, top, width, right: left + width, bottom: top + height });
it('puts transcript lookup beside the selected word', () => {
  const anchor = rect(1100, 350);
  const result = placeLookup(anchor, { width: 1440, height: 900 }, 500);
  expect(result.left + result.width).toBeLessThan(anchor.left);
  expect(result.top + result.maxHeight).toBeLessThanOrEqual(888);
  expect(result.maxHeight).toBeLessThanOrEqual(420);
});
it('uses space below a top-edge word on a narrow screen', () => {
  const anchor = rect(100, 20);
  const result = placeLookup(anchor, { width: 375, height: 600 });
  expect(result.top).toBeGreaterThan(anchor.bottom);
  expect(result.left).toBeGreaterThanOrEqual(12);
  expect(result.left + result.width).toBeLessThanOrEqual(363);
});
it('keeps a long definition above bottom-edge subtitles and bounds its scroll area', () => {
  const anchor = rect(120, 430);
  const result = placeLookup(anchor, { width: 375, height: 480 }, 1600);
  expect(result.top).toBeGreaterThanOrEqual(12);
  expect(result.top + result.maxHeight).toBeLessThan(anchor.top);
});
it('does not impose an overflowing minimum height in a short viewport', () => {
  const result = placeLookup(rect(150, 50), { width: 320, height: 140 }, 800);
  expect(result.top + result.maxHeight).toBeLessThanOrEqual(128);
});
