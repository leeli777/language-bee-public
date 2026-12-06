// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { englishPhones } from '../src/speech/english-g2p';

const { create, run } = vi.hoisted(() => ({ create: vi.fn(), run: vi.fn() }));
vi.mock('onnxruntime-web/wasm', () => ({ InferenceSession: { create }, Tensor: class {} }));
afterEach(() => vi.unstubAllGlobals());

it('uses exact-case entries before lower-case fallback, then consults the silver lexicon and reads digits individually', async () => {
  vi.stubGlobal('fetch', async (url: URL) => ({
    ok: true,
    json: async () => url.pathname.endsWith('gold.json') ?
      { Read: 'ɹɛd', read: 'ɹid', one: 'wʌn', zero: 'zɪɹoʊ' } : { now: { DEFAULT: 'naʊ' } }
  }));
  await expect(englishPhones('Read READ now １０.', 'en-us', new AbortController().signal)).resolves.toBe('ɹɛd ɹid naʊ wʌn zɪɹoʊ.');
  expect(create).not.toHaveBeenCalled();
});

it('reuses US neural OOD output for repeated unknown words with a British voice', async () => {
  vi.stubGlobal('fetch', async (url: URL) => ({
    ok: true,
    json: async () => url.pathname.endsWith('ood.json') ?
      { bos_id: 1, eos_id: 2, start_id: 3, unknown_id: 0, max_steps: 5, graphemes: '....x', phonemes: '....æ' } :
      { colour: 'kʌlə' }
  }));
  create.mockResolvedValue({ run, outputNames: ['logits'] });
  run.mockResolvedValueOnce({ logits: { dims: [1, 5], data: Float32Array.of(0, 0, 0, 0, 1) } })
    .mockResolvedValueOnce({ logits: { dims: [1, 5], data: Float32Array.of(0, 0, 1, 0, 0) } });
  await expect(englishPhones('colour X x', 'en-gb', new AbortController().signal)).resolves.toBe('kʌlə æ æ');
  expect(create).toHaveBeenCalledWith(expect.stringMatching(/\/ood\.onnx$/), { executionProviders: ['wasm'] });
  expect(run).toHaveBeenCalledTimes(2);
});
