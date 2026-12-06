import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm';
import { englishPhones, speechDialect } from './english-g2p';
import type { SpeechVoice } from '@/shared/local-speech';

export const SAMPLE_RATE = 24000;
const assets = new URL('/kokoro/', location.href);
env.wasm.numThreads = 1;
env.wasm.proxy = false;
env.wasm.wasmPaths = {
  mjs: new URL('ort-wasm-simd-threaded.mjs', assets).href,
  wasm: new URL('ort-wasm-simd-threaded.wasm', assets).href
};

async function readAsset(name: string) {
  const response = await fetch(new URL(name, assets));
  if (!response.ok) throw new Error('Missing Kokoro asset');
  return response;
}

let loading: ReturnType<typeof load> | undefined;
export async function releaseSession() {
  const current = loading;
  loading = undefined;
  if (current) await (await current).session.release();
}

async function load(model: ArrayBuffer) {
  const [session, tokenizer] = await Promise.all([
    InferenceSession.create(model, { executionProviders: ['wasm'] }),
    readAsset('tokenizer.json').then(async response => (await response.json()).model.vocab as Record<string, number>)
  ]);
  return { session, tokenizer };
}

export async function synthesize(text: string, loadModel: () => Promise<ArrayBuffer>, loadVoice: () => Promise<Float32Array>, voiceId: SpeechVoice, signal: AbortSignal) {
  loading ??= loadModel().then(load).catch(error => { loading = undefined; throw error; });
  const { session, tokenizer } = await loading;
  signal.throwIfAborted();
  const voice = await loadVoice();
  const phones = await englishPhones(text, speechDialect(voiceId), signal);
  const tokens = Array.from(phones).flatMap(phone => Object.hasOwn(tokenizer, phone) ? [tokenizer[phone]] : []);
  if (!tokens.length) throw new Error('No pronounceable text');
  // 510 phoneme slots per inference. Split long imported entries at spaces.
  const samples: Float32Array[] = [];
  for (let start = 0; start < tokens.length;) {
    signal.throwIfAborted();
    let end = Math.min(start + 510, tokens.length);
    if (end < tokens.length) {
      const space = tokens.lastIndexOf(tokenizer[' '], end - 1);
      if (space > start) end = space + 1;
    }
    const ids = BigInt64Array.from([0, ...tokens.slice(start, end), 0].map(BigInt));
    const style = Math.min(end - start, 509) * 256;
    const result = await session.run({
      input_ids: new Tensor('int64', ids, [1, ids.length]),
      style: new Tensor('float32', voice.slice(style, style + 256), [1, 256]),
      speed: new Tensor('float32', [1], [1])
    });
    samples.push(result.waveform.data as Float32Array);
    start = end;
  }
  return samples;
}

export function encodeWav(chunks: Float32Array[]) {
  const bytes = chunks.reduce((total, samples) => total + samples.length * 2, 0);
  const buffer = new ArrayBuffer(44 + bytes);
  const header = new DataView(buffer);
  const ascii = (offset: number, word: string) => [...word].forEach((c, i) => header.setUint8(offset + i, c.charCodeAt(0)));
  ascii(0, 'RIFF');
  header.setUint32(4, bytes + 36, true);
  ascii(8, 'WAVEfmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, SAMPLE_RATE, true);
  header.setUint32(28, SAMPLE_RATE * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  ascii(36, 'data');
  header.setUint32(40, bytes, true);
  let offset = 44;
  for (const samples of chunks) {
    for (const sample of samples) {
      header.setInt16(offset, Math.max(-1, Math.min(1, sample)) * 32767, true);
      offset += 2;
    }
  }
  return buffer;
}
