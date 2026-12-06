// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Popup } from '../src/popup/Popup';

const { patch } = vi.hoisted(() => ({ patch: vi.fn() }));
vi.mock('@/shared/usePreferences', () => ({
  usePreferences: () => ({ preferences: { subtitleOffset: 0, localTranslationEnabled: false }, patch })
}));
vi.mock('@/shared/messages', () => ({ sendMessage: async () => ({ count: 0 }) }));

it.each([true, false])('validates downloadable English → Chinese before enabling (create succeeds: %s)', async succeeds => {
  const destroy = vi.fn();
  const create = succeeds ? vi.fn().mockResolvedValue({ destroy }) :
    vi.fn().mockRejectedValue(new DOMException('Unable to create translator', 'NotSupportedError'));
  vi.stubGlobal('Translator', { availability: async () => 'downloadable', create });
  vi.stubGlobal('chrome', { runtime: { getManifest: () => ({ version: '0.3.0.16' }) } });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  patch.mockClear();
  const element = document.createElement('div');
  document.body.append(element);
  const root = createRoot(element);
  try {
    await act(async () => root.render(<Popup />));
    const toggle = element.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    expect(toggle.disabled).toBe(false);
    expect(create).not.toHaveBeenCalled();
    await act(async () => toggle.click());
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ sourceLanguage: 'en', targetLanguage: 'zh' }));
    if (succeeds) {
      expect(destroy).toHaveBeenCalledOnce();
      expect(patch).toHaveBeenCalledWith({ localTranslationEnabled: true });
    } else {
      expect(toggle.disabled).toBe(true);
      expect(toggle.checked).toBe(false);
      expect(element.querySelector('[aria-live]')?.textContent).toContain('翻译服务上限');
      expect(patch).not.toHaveBeenCalled();
    }
  } finally {
    await act(async () => root.unmount());
    element.remove();
    vi.unstubAllGlobals();
  }
});
