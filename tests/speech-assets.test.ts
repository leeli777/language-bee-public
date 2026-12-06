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

function response(payload: Uint8Array) {
  const result = new Response(payload);
  Object.defineProperty(result, 'url', { value: 'https://cdn-lfs-us-1.hf.co/file' });
  return result;
}

it.each([Uint8Array.from([1, 2]), Uint8Array.from([1, 2, 9]), Uint8Array.from([1, 2, 3, 4])])
  ('rejects truncated, tampered or oversized speech data (%s)', async payload => {
    vi.stubGlobal('fetch', vi.fn(async () => response(payload)));
    await expect(getAsset(asset, () => {}, new AbortController().signal)).rejects.toMatchObject({ failure: 'integrity' });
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

it('times out after 20 seconds without bytes', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    let started!: () => void;
    const start = new Promise<void>(resolve => { started = resolve; });
    vi.stubGlobal('fetch', (_url: URL, { signal }: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      started();
    }));
    const result = expect(getAsset(asset, () => {}, new AbortController().signal)).rejects.toMatchObject({ failure: 'stall' });
    await start;
    await vi.advanceTimersByTimeAsync(20_000);
    await result;
  } finally { vi.useRealTimers(); }
});

it('classifies HTTP 429 as rate-limit', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 429 }));
  await expect(getAsset(asset, () => {}, new AbortController().signal)).rejects.toMatchObject({ failure: 'rate-limit' });
});

it('classifies an enforced connect-src violation as CSP', async () => {
  vi.stubGlobal('fetch', async () => {
    const event = Object.assign(new Event('securitypolicyviolation'), { effectiveDirective: 'connect-src' });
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
