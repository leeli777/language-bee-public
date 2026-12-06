// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { App } from '../src/content/overlay/App';
import { DEFAULT_PREFERENCES, type SubtitleAdapter } from '../src/shared/types';
import { setExtensionCaptionsActive } from '../src/content/native-captions';
vi.mock('../src/content/overlay/TranscriptPanel', () => ({ TranscriptPanel: () => null }));
vi.mock('../src/content/overlay/SubtitleOverlay', () => ({ SubtitleOverlay: () => null }));
vi.mock('../src/shared/messages', () => ({ sendMessage: async () => ({ preferences: DEFAULT_PREFERENCES }) }));
vi.mock('../src/content/subtitle-controller', () => {
  const state = { cue: null };
  return { SubtitleController: class {
    listening = { subscribe: () => () => {}, getSnapshot: () => state };
    transcriptComplete() { return false; }
    setUpdateCallback() {} async updatePreferences() {} async initialize() { throw new Error('Synthetic initialization failure'); } cleanup() {}
  } };
});
it('restores native captions after initialization failure and keeps them after dismissing the alert', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('chrome', { storage: { onChanged: { addListener: vi.fn(), removeListener: vi.fn() } } });
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  try {
    setExtensionCaptionsActive(true);
    await act(async () => root.render(<App adapter={{ platform: 'netflix' } as SubtitleAdapter} onCaptionVisibility={setExtensionCaptionsActive} />));
    expect(host.querySelector('[role=alert]')?.textContent).toContain('已保留原生字幕');
    expect(document.documentElement.hasAttribute('data-language-bee-captions')).toBe(false);
    await act(async () => { [...host.querySelectorAll('button')].find(node => node.textContent === '关闭提示')!.click(); });
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(document.documentElement.hasAttribute('data-language-bee-captions')).toBe(false);
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});
