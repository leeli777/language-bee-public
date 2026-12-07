// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { webcrypto } from 'node:crypto';
import { beforeAll, afterEach, expect, it, vi } from 'vitest';
import { clearSpeechAssets, getAsset, model } from '../src/speech/assets';

const bytes = Uint8Array.from([1, 2, 3]);
let asset: typeof model;
beforeAll(async () => {
  vi.stubGlobal('crypto', webcrypto);
  asset = { ...model, size: bytes.length, sha256: Buffer.from(await webcrypto.subtle.digest('SHA-256', bytes)).toString('hex') };
});
afterEach(async () => {
  await clearSpeechAssets();
  vi.unstubAllGlobals();
  vi.stubGlobal('crypto', webcrypto);
});

function response(payload: Uint8Array, url = 'https://us.aws.cdn.hf.co/file') {
  const result = new Response(payload);
  Object.defineProperty(result, 'url', { value: url });
  return result;
}

it.each([Uint8Array.from([1, 2]), Uint8Array.from([1, 2, 9]), Uint8Array.from([1, 2, 3, 4])])
  ('rejects truncated, tampered or oversized speech data (%s)', async payload => {
    vi.stubGlobal('fetch', vi.fn(async (url: URL) => response(payload, url.href)));
    await expect(getAsset(asset, () => {}, new AbortController().signal)).rejects.toMatchObject({ failure: 'integrity' });
  });

it('downloads from Hugging Face without trying either fallback when the primary succeeds', async () => {
  const fetch = vi.fn(async (_url: URL) => response(bytes));
  vi.stubGlobal('fetch', fetch);
  const onPrimaryFailure = vi.fn();
  const progress = vi.fn();
  expect(new Uint8Array(await getAsset(asset, progress, new AbortController().signal, onPrimaryFailure))).toEqual(bytes);
  expect(fetch.mock.calls.map(([url]) => url.hostname)).toEqual(['huggingface.co']);
  expect(progress).toHaveBeenLastCalledWith(100, 'Hugging Face');
  expect(onPrimaryFailure).not.toHaveBeenCalled();
});

it('reuses verified IndexedDB data and replaces same-size corrupted data', async () => {
  const fetch = vi.fn(async () => response(bytes));
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('Blob', (await import('node:buffer')).Blob);
  const signal = new AbortController().signal;
  await getAsset(asset, () => {}, signal);
  expect(new Uint8Array(await getAsset(asset, () => {}, signal))).toEqual(bytes);
  expect(fetch).toHaveBeenCalledOnce();
  const { openDB } = await import('idb');
  const db = await openDB('language-bee-kokoro', 1);
  await db.put('assets', new Blob([Uint8Array.of(0, 0, 0)]), asset.sha256);
  expect(new Uint8Array(await getAsset(asset, () => {}, signal))).toEqual(bytes);
  expect(fetch).toHaveBeenCalledTimes(2);
  db.close();
});

it('aborts the current fetch when its caller cancels', async () => {
  let started!: () => void;
  const start = new Promise<void>(resolve => { started = resolve; });
  vi.stubGlobal('fetch', vi.fn((_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    started();
  })));
  const controller = new AbortController();
  const rejected = expect(getAsset(asset, () => {}, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  await start;
  controller.abort();
  await rejected;
});

it('signals fallback at 20 seconds without bytes and tries both alternatives in order', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    let started!: () => void;
    const start = new Promise<void>(resolve => { started = resolve; });
    const fetch = vi.fn((_url: URL, { signal }: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      started();
    }));
    vi.stubGlobal('fetch', fetch);
    const onPrimaryFailure = vi.fn();
    const result = expect(getAsset(asset, () => {}, new AbortController().signal, onPrimaryFailure)).rejects.toMatchObject({ failure: 'stall' });
    await start;
    await vi.advanceTimersByTimeAsync(19_999);
    expect(onPrimaryFailure).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onPrimaryFailure).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(fetch.mock.calls.map(([url]) => url.hostname)).toEqual(['huggingface.co', 'modelscope.cn', 'hf-mirror.com']);
    await result;
  } finally { vi.useRealTimers(); }
});

it('classifies HTTP 429 as rate-limit', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 429 }));
  await expect(getAsset(asset, () => {}, new AbortController().signal)).rejects.toMatchObject({ failure: 'rate-limit' });
});

it('classifies an enforced connect-src violation as CSP', async () => {
  vi.stubGlobal('fetch', async (url: URL) => {
    const event = Object.assign(new Event('securitypolicyviolation'), { effectiveDirective: 'connect-src', blockedURI: url.href });
    dispatchEvent(event);
    throw new TypeError('Failed to fetch');
  });
  await expect(getAsset(asset, () => {}, new AbortController().signal)).rejects.toMatchObject({ failure: 'csp' });
});

it('classifies exceeded IndexedDB quota', async () => {
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
    throw new DOMException('Disk full', 'QuotaExceededError');
  });
  try {
    vi.stubGlobal('fetch', async () => response(bytes));
    await expect(getAsset(asset, () => {}, new AbortController().signal)).rejects.toMatchObject({ failure: 'quota' });
  } finally { put.mockRestore(); }
});

it('rejects a redirect to an unrelated host despite valid bytes', async () => {
  const result = new Response(bytes);
  Object.defineProperty(result, 'url', { value: 'https://hf.co.example.com/file' });
  vi.stubGlobal('fetch', async () => result);
  await expect(getAsset(asset, () => {}, new AbortController().signal)).rejects.toMatchObject({ failure: 'integrity' });
});

it('prunes obsolete asset hashes on a new document but keeps current hashes', async () => {
  const { openDB } = await import('idb');
  const db = await openDB('language-bee-kokoro', 1);
  try {
    await db.put('assets', new Blob(), 'retired-hash');
    await db.put('assets', new Blob(), model.sha256);
    vi.resetModules();
    const next = await import('../src/speech/assets');
    vi.stubGlobal('fetch', async () => response(bytes));
    await next.getAsset(asset, () => {}, new AbortController().signal);
    expect(await db.getAllKeys('assets')).toEqual([asset.sha256, model.sha256].sort());
  } finally { db.close(); }
});

it.each([
  ['network failure', () => { throw new TypeError('Failed to fetch'); }],
  ['hash mismatch', () => response(Uint8Array.of(1, 2, 9))],
  ['partial body', () => response(Uint8Array.of(1, 2))],
  ['HTTP 206', () => new Response(Uint8Array.of(1, 2), { status: 206 })]
])('restarts the entire file after Hugging Face %s', async (_reason, primary) => {
  const fetch = vi.fn(async (url: URL) => {
    if (url.hostname === 'huggingface.co') return primary();
    expect(onPrimaryFailure).toHaveBeenCalledOnce();
    expect(url.pathname).toContain('/resolve/342bdb72ac003fa6ea7de2526a2bcece78cd6575/');
    return response(bytes, 'https://cdn-lfs-cn-1.modelscope.cn/file');
  });
  vi.stubGlobal('fetch', fetch);
  const progress = vi.fn();
  const onPrimaryFailure = vi.fn();
  expect(new Uint8Array(await getAsset(asset, progress, new AbortController().signal, onPrimaryFailure))).toEqual(bytes);
  expect(fetch.mock.calls.map(([url]) => url.hostname)).toEqual(['huggingface.co', 'modelscope.cn']);
  expect(progress.mock.calls.filter(([percent]) => percent === 0)).toEqual([[0, 'Hugging Face'], [0, 'ModelScope']]);
  expect(progress).toHaveBeenLastCalledWith(100, 'ModelScope');
});

it('leaves the cache empty when all sources return corrupt bytes', async () => {
  vi.stubGlobal('fetch', async (url: URL) => response(Uint8Array.of(1, 2, 9), url.href));
  await expect(getAsset(asset, () => {}, new AbortController().signal)).rejects.toMatchObject({ failure: 'integrity' });
  const { openDB } = await import('idb');
  const db = await openDB('language-bee-kokoro', 1);
  try {
    expect(await db.getAllKeys('assets')).toEqual([]);
  } finally { db.close(); }
});
