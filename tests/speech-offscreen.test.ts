// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { LOCAL_SPEECH_PORT } from '../src/shared/local-speech';

const { getAsset, downloadAllowed } = vi.hoisted(() => ({ getAsset: vi.fn(), downloadAllowed: vi.fn(async () => true) }));
vi.mock('../src/speech/assets', () => ({
  getAsset, downloadAllowed, model: 'model', voiceAsset: () => 'voice', SpeechDownloadError: Error
}));
vi.mock('../src/speech/kokoro', () => ({
  synthesize: vi.fn(async (_text, loadModel) => { await loadModel(); return []; }), encodeWav: () => new ArrayBuffer(0)
}));

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetModules(); });

it('starts the next request after aborting the superseded download', async () => {
  vi.useFakeTimers();
  let connect!: (port: unknown) => void;
  vi.stubGlobal('chrome', { runtime: { id: 'bee', onConnect: { addListener: (fn: typeof connect) => { connect = fn; } } } });
  let started!: () => void;
  const start = new Promise<void>(resolve => { started = resolve; });
  let aborted = false;
  getAsset.mockImplementationOnce((_asset, _progress, signal: AbortSignal) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => { aborted = true; reject(signal.reason); }, { once: true });
    started();
  }));
  getAsset.mockRejectedValueOnce(new Error('test download stops here'));
  await import('../src/speech/offscreen');
  function request(text: string) {
    let receive!: (request: unknown) => void;
    const port = {
      sender: { id: 'bee' }, name: LOCAL_SPEECH_PORT,
      onDisconnect: { addListener: vi.fn() }, disconnect: vi.fn(),
      onMessage: { addListener: (fn: typeof receive) => { receive = fn; }, removeListener: vi.fn() },
      postMessage: vi.fn()
    };
    connect(port);
    receive({ text, voice: 'af_heart' });
    return port;
  }
  const first = request('first');
  await start;
  const second = request('second');
  await vi.waitFor(() => expect(second.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'download-error' })));
  expect(first.disconnect).toHaveBeenCalledOnce();
  expect(aborted).toBe(true);
  expect(getAsset).toHaveBeenCalledTimes(2);
});
