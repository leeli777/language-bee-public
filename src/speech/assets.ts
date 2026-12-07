import { openDB, type DBSchema } from 'idb';
import type { SpeechVoice } from '@/shared/local-speech';

const revision = '1939ad2a8e416c0acfeecc08a694d14ef25f2231';
const repository = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const hfCdn = ['us.aws.cdn.hf.co', 'cdn-lfs.huggingface.co'];
const sources = [
  {
    name: 'Hugging Face',
    base: `https://huggingface.co/${repository}/resolve/${revision}/`,
    hosts: ['huggingface.co', ...hfCdn]
  },
  {
    name: 'ModelScope',
    base: `https://modelscope.cn/models/${repository}/resolve/342bdb72ac003fa6ea7de2526a2bcece78cd6575/`,
    hosts: ['modelscope.cn', 'cdn-lfs-cn-1.modelscope.cn']
  },
  {
    name: 'hf-mirror',
    base: `https://hf-mirror.com/${repository}/resolve/${revision}/`,
    hosts: ['hf-mirror.com', ...hfCdn]
  }
] as const;
type DownloadSource = typeof sources[number];
type Progress = (percent: number, source: DownloadSource['name']) => void;
export const model = {
  path: 'onnx/model_quantized.onnx',
  size: 92_361_116,
  sha256: 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478'
};
const voiceHashes: Record<SpeechVoice, string> = {
  af_heart: 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b',
  af_bella: 'f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b',
  bf_emma: '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73',
  am_michael: '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1'
};

interface SpeechCache extends DBSchema {
  assets: { key: string; value: Blob };
  settings: { key: string; value: boolean };
}

const cache = openDB<SpeechCache>('language-bee-kokoro', 1, {
  upgrade(db) {
    db.createObjectStore('assets');
    db.createObjectStore('settings');
  }
});
const consentKey = 'download-consent';
export async function downloadAllowed() {
  return (await cache).get('settings', consentKey);
}
export async function allowDownload() {
  await (await cache).put('settings', true, consentKey);
  void navigator.storage?.persist?.().catch(() => {});
}

export function voiceAsset(voice: SpeechVoice) {
  return { path: `voices/${voice}.bin`, size: 522_240, sha256: voiceHashes[voice] };
}

export type DownloadFailure = 'offline' | 'network' | 'rate-limit' | 'csp' | 'quota' | 'integrity' | 'stall';
export class SpeechDownloadError extends Error {
  constructor(readonly failure: DownloadFailure) { super(failure); }
}

export async function clearSpeechAssets() {
  const tx = (await cache).transaction(['assets', 'settings'], 'readwrite');
  await Promise.all([tx.objectStore('assets').clear(), tx.objectStore('settings').delete(consentKey), tx.done]);
}

const currentHashes = new Set([model.sha256, ...Object.values(voiceHashes)]);
let cleanup: Promise<void> | undefined;
async function pruneOldAssets() {
  const tx = (await cache).transaction('assets', 'readwrite');
  for (const key of await tx.store.getAllKeys()) if (!currentHashes.has(key)) await tx.store.delete(key);
  await tx.done;
}

async function verified(bytes: ArrayBuffer, asset: typeof model) {
  if (bytes.byteLength !== asset.size) return false;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  return hash === asset.sha256;
}

export async function getAsset(asset: typeof model, progress: Progress, signal: AbortSignal, onPrimaryFailure?: () => void): Promise<ArrayBuffer> {
  cleanup ??= pruneOldAssets().catch(error => { cleanup = undefined; throw error; });
  await cleanup;
  const db = await cache;
  const cached = await db.get('assets', asset.sha256);
  signal.throwIfAborted();
  if (cached) {
    const bytes = await cached.arrayBuffer().catch(() => undefined);
    if (bytes && await verified(bytes, asset)) {
      signal.throwIfAborted();
      return bytes;
    }
    signal.throwIfAborted();
    await db.delete('assets', asset.sha256);
  }

  let failure = new SpeechDownloadError('network');
  for (const source of sources) {
    signal.throwIfAborted();
    if (navigator.onLine === false) throw new SpeechDownloadError('offline');
    let buffer: ArrayBuffer;
    try {
      buffer = await downloadFrom(source, asset, progress, signal);
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof SpeechDownloadError) || error.failure === 'offline') throw error;
      failure = error;
      if (source === sources[0]) onPrimaryFailure?.();
      console.warn(`Kokoro download: ${source.name} (${error.failure})`);
      continue;
    }
    signal.throwIfAborted();
    try {
      await db.put('assets', new Blob([buffer]), asset.sha256);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'QuotaExceededError') throw new SpeechDownloadError('quota');
      throw error;
    }
    signal.throwIfAborted();
    progress(100, source.name);
    return buffer;
  }
  throw failure;
}

async function downloadFrom(source: DownloadSource, asset: typeof model, progress: Progress, signal: AbortSignal) {
  const controller = new AbortController();
  const stop = () => controller.abort(signal.reason);
  const stall = () => controller.abort(new SpeechDownloadError('stall'));
  let timer = setTimeout(stall, 20_000);
  const onViolation = (event: SecurityPolicyViolationEvent) => {
    if (event.effectiveDirective === 'connect-src' &&
        source.hosts.some(host => event.blockedURI === `https://${host}` || event.blockedURI.startsWith(`https://${host}/`))) controller.abort(new SpeechDownloadError('csp'));
  };
  signal.addEventListener('abort', stop, { once: true });
  globalThis.addEventListener('securitypolicyviolation', onViolation);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    progress(0, source.name);
    const response = await fetch(new URL(asset.path, source.base), {
      credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: controller.signal
    });
    reader = response.body?.getReader();
    if (response.status === 429) throw new SpeechDownloadError('rate-limit');
    if (response.status !== 200 || !reader) throw new SpeechDownloadError('network');
    const final = new URL(response.url);
    if (final.protocol !== 'https:' || !source.hosts.some(host => final.host === host)) {
      throw new SpeechDownloadError('integrity');
    }
    const buffer = new ArrayBuffer(asset.size);
    const output = new Uint8Array(buffer);
    let bytes = 0;
    let reported = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value.byteLength) continue;
      clearTimeout(timer);
      timer = setTimeout(stall, 20_000);
      if (bytes + value.byteLength > output.length) throw new SpeechDownloadError('integrity');
      output.set(value, bytes);
      bytes += value.byteLength;
      const percent = Math.min(99, Math.floor(bytes * 100 / output.length));
      if (percent > reported) {
        reported = percent;
        progress(percent, source.name);
      }
    }
    clearTimeout(timer);
    if (bytes !== asset.size || !await verified(buffer, asset)) throw new SpeechDownloadError('integrity');
    controller.signal.throwIfAborted();
    return buffer;
  } catch (error) {
    if (controller.signal.aborted) throw controller.signal.reason;
    if (error instanceof SpeechDownloadError) throw error;
    throw new SpeechDownloadError(navigator.onLine === false ? 'offline' : 'network');
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    globalThis.removeEventListener('securitypolicyviolation', onViolation);
    controller.abort();
    await reader?.cancel().catch(() => {});
    reader?.releaseLock();
  }
}
