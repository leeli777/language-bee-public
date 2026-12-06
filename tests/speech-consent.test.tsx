// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { SpeakButton } from '../src/shared/ui/SpeakButton';

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const host = document.createElement('div');
  const root = createRoot(host);
  const port = { postMessage: vi.fn(), disconnect: vi.fn(), onMessage: { addListener: vi.fn() },
    onDisconnect: { addListener: vi.fn() } };
  const connect = vi.fn(() => port);
  const open = vi.fn((_message, reply) => reply({ voice: 'af_heart' }));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('chrome', { runtime: { connect, sendMessage: open } });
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
