// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { synthesize } from '../src/speech/kokoro';

const { englishPhones } = vi.hoisted(() => ({ englishPhones: vi.fn(async () => 'a') }));
vi.mock('../src/speech/english-g2p', async importOriginal => ({
  ...await importOriginal<typeof import('../src/speech/english-g2p')>(), englishPhones
}));
vi.mock('onnxruntime-web/wasm', () => ({
  env: { wasm: {} },
  Tensor: class {},
  InferenceSession: { create: async () => ({ run: async () => ({ waveform: { data: new Float32Array(1) } }) }) }
}));

it.each([
  ['af_heart', 'en-us'], ['af_bella', 'en-us'], ['am_michael', 'en-us'], ['bf_emma', 'en-gb']
] as const)('routes %s to %s', async (voice, dialect) => {
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ model: { vocab: { a: 1 } } }) }));
  try {
    const signal = new AbortController().signal;
    await synthesize('word', async () => new ArrayBuffer(1), async () => new Float32Array(512), voice, signal);
    expect(englishPhones).toHaveBeenLastCalledWith('word', dialect, signal);
  } finally { vi.unstubAllGlobals(); }
});

it('skips the weight loader for consecutive warm requests', async () => {
  vi.resetModules();
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ model: { vocab: { a: 1 } } }) }));
  try {
    const { synthesize } = await import('../src/speech/kokoro');
    const readWeights = vi.fn(async () => new ArrayBuffer(1));
    const readVoice = vi.fn(async () => new Float32Array(512));
    const signal = new AbortController().signal;
    await synthesize('word', readWeights, readVoice, 'af_heart', signal);
    await synthesize('word', readWeights, readVoice, 'bf_emma', signal);
    expect(readWeights).toHaveBeenCalledOnce();
    expect(readVoice).toHaveBeenCalledTimes(2);
  } finally { vi.unstubAllGlobals(); }
});
