// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { SpeakButton } from '../src/shared/ui/SpeakButton';

afterEach(() => vi.unstubAllGlobals());

function setup(language = 'zh-CN') {
  const host = document.createElement('div');
  const root = createRoot(host);
  const port = { postMessage: vi.fn(), disconnect: vi.fn(), onMessage: { addListener: vi.fn() },
    onDisconnect: { addListener: vi.fn() } };
  const connect = vi.fn(() => port);
  const open = vi.fn((_message, reply) => reply({ voice: 'af_heart' }));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('chrome', { runtime: { id: 'bee-fixture', connect, sendMessage: open }, i18n: { getUILanguage: () => language } });
  return { host, root, port, connect, open, render: (enabled: boolean) =>
    act(async () => root.render(<SpeakButton text="sample" enabled={enabled} />)),
  click: () => act(async () => host.querySelector('button')!.click()) };
}

it('opens local speech only on click and disconnects when disabled', async () => {
  const { host, root, port, open, render, click } = setup();
  try {
    await render(false);
    expect(host.querySelector('button')).toBeNull();
    await render(true);
    expect(open).not.toHaveBeenCalled();
    await click();
    expect(open).toHaveBeenCalledWith({ type: 'OPEN_LOCAL_SPEECH' }, expect.any(Function));
    expect(port.postMessage).toHaveBeenCalledExactlyOnceWith({ text: 'sample', voice: 'af_heart' });
    await render(false);
    expect(port.disconnect).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
  }
});

it('ignores a delayed engine startup after cancellation', async () => {
  const { root, connect, open, render, click } = setup();
  let reply!: (result: unknown) => void;
  open.mockImplementationOnce((_message, resolve) => { reply = resolve; });
  try {
    await render(true);
    await click();
    await click();
    await act(async () => reply({ voice: 'af_heart' }));
    expect(connect).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
  }
});

it.each([
  ['zh-CN', '下载失败或过慢：请开启 VPN 全局模式后重试（分流/规则模式下下载域名可能不走代理）', '重试'],
  ['en-US', 'Download failed or is too slow. Switch your VPN to global mode and retry (split tunneling or rule mode may bypass the proxy for download domains).', 'Retry']
])('shows the VPN hint during fallback and after failure in %s', async (locale, hint, retryLabel) => {
  const { host, root, port, connect, render, click } = setup(locale);
  const retry = () => [...host.querySelectorAll('button')].find(button => button.textContent === retryLabel);
  try {
    await render(true);
    await click();
    const message = port.onMessage.addListener.mock.lastCall![0];
    await act(async () => message({ type: 'progress', asset: 'model', percent: 0, source: 'Hugging Face' }));
    expect(host.textContent).not.toContain(hint);
    await act(async () => {
      message({ type: 'download-fallback' });
      message({ type: 'progress', asset: 'model', percent: 42, source: 'ModelScope' });
    });
    expect(host.querySelector('progress')?.value).toBe(42);
    expect(host.textContent).toContain(hint);
    expect(port.disconnect).not.toHaveBeenCalled();
    expect(retry()).toBeDefined();
    await act(async () => retry()!.click());
    expect(port.disconnect).toHaveBeenCalledOnce();
    expect(connect).toHaveBeenCalledTimes(2);
    expect(host.textContent).not.toContain(hint);

    await act(async () => port.onMessage.addListener.mock.lastCall![0]({ type: 'download-error', failure: 'network' }));
    expect(host.textContent).toContain(hint);
    expect(host.querySelector('progress')).toBeNull();
    expect(retry()).toBeDefined();
  } finally {
    await act(async () => root.unmount());
  }
});
